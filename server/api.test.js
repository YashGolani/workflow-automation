import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io as createClient } from "socket.io-client";

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "flowpilot-api-tests-"));
process.env.FLOWPILOT_DATA_DIR = testDataDir;

const { createAppServer } = await import("./app.js");
const { server, io } = createAppServer();

let baseUrl = "";

before(async () => {
  await new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  io.close();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

test("rejects malformed JSON and invalid pipeline definitions", async () => {
  const badJson = await fetch(`${baseUrl}/api/pipelines`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{bad-json"
  });
  assert.equal(badJson.status, 400);

  const cyclic = await fetch(`${baseUrl}/api/pipelines`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Cyclic",
      tasks: [
        { id: "a", name: "A", dependsOn: ["b"] },
        { id: "b", name: "B", dependsOn: ["a"] }
      ]
    })
  });
  assert.equal(cyclic.status, 400);
  const cyclicBody = await cyclic.json();
  assert.ok(cyclicBody.errors.some(err => err.includes("cycle")));
});

test("creates, updates, executes with live Socket.IO updates, and deletes a pipeline", async () => {
  const socket = createClient(baseUrl, { transports: ["websocket"] });
  const receivedUpdates = [];

  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });

  socket.on("execution:update", execution => {
    receivedUpdates.push(execution);
  });

  const createRes = await fetch(`${baseUrl}/api/pipelines`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "  API Pipeline  ",
      description: "End-to-end test",
      tasks: [
        { id: " step-1 ", name: "Step 1", dependsOn: [], durationMs: 100 },
        { id: "step-2", name: "Step 2", dependsOn: ["step-1"], durationMs: 100, shouldFail: true },
        { id: "step-3", name: "Step 3", dependsOn: ["step-2"], durationMs: 100 }
      ]
    })
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.name, "API Pipeline");
  assert.equal(created.tasks[0].id, "step-1");

  const updateRes = await fetch(`${baseUrl}/api/pipelines/${created.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "API Pipeline Updated",
      description: "Updated",
      tasks: created.tasks
    })
  });
  assert.equal(updateRes.status, 200);
  const updated = await updateRes.json();
  assert.equal(updated.name, "API Pipeline Updated");

  const execRes = await fetch(`${baseUrl}/api/pipelines/${created.id}/execute`, {
    method: "POST"
  });
  assert.equal(execRes.status, 202);
  const queued = await execRes.json();
  assert.equal(queued.status, "queued");

  // Second concurrent execution of same pipeline is rejected with 409.
  const dupExecRes = await fetch(`${baseUrl}/api/pipelines/${created.id}/execute`, {
    method: "POST"
  });
  assert.equal(dupExecRes.status, 409);

  // Deleting while active is rejected with 409.
  const activeDeleteRes = await fetch(`${baseUrl}/api/pipelines/${created.id}`, {
    method: "DELETE"
  });
  assert.equal(activeDeleteRes.status, 409);

  const finalUpdate = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Socket.IO completion")), 5000);
    const check = () => {
      const done = receivedUpdates.find(
        item => item.id === queued.id && ["completed", "failed"].includes(item.status)
      );
      if (done) {
        clearTimeout(timer);
        resolve(done);
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });

  socket.disconnect();

  assert.equal(finalUpdate.status, "failed");
  const byId = Object.fromEntries(finalUpdate.tasks.map(t => [t.id, t]));
  assert.equal(byId["step-1"].status, "succeeded");
  assert.equal(byId["step-2"].status, "failed");
  assert.ok(byId["step-2"].error.includes("simulated failure"));
  assert.equal(byId["step-3"].status, "skipped");
  assert.ok(byId["step-1"].duration >= 0);

  const historyRes = await fetch(`${baseUrl}/api/pipelines/${created.id}/executions`);
  assert.equal(historyRes.status, 200);
  const history = await historyRes.json();
  assert.equal(history.length, 1);

  const deleteRes = await fetch(`${baseUrl}/api/pipelines/${created.id}`, {
    method: "DELETE"
  });
  assert.equal(deleteRes.status, 204);

  const missingRes = await fetch(`${baseUrl}/api/pipelines/${created.id}`);
  assert.equal(missingRes.status, 404);

  // Unknown API route returns JSON 404 and security headers are present.
  const unknownApi = await fetch(`${baseUrl}/api/non-existent`);
  assert.equal(unknownApi.status, 404);
  assert.equal(unknownApi.headers.get("x-content-type-options"), "nosniff");
  assert.equal(unknownApi.headers.get("x-frame-options"), "DENY");
  const unknownBody = await unknownApi.json();
  assert.equal(unknownBody.error, "API endpoint not found.");
});

test("supports cancelling an active execution via API", async () => {
  const createRes = await fetch(`${baseUrl}/api/pipelines`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Cancelable Pipeline",
      tasks: [
        { id: "long-1", name: "Long 1", dependsOn: [], durationMs: 5000 },
        { id: "long-2", name: "Long 2", dependsOn: ["long-1"], durationMs: 100 }
      ]
    })
  });
  assert.equal(createRes.status, 201);
  const pipeline = await createRes.json();

  const execRes = await fetch(`${baseUrl}/api/pipelines/${pipeline.id}/execute`, {
    method: "POST"
  });
  assert.equal(execRes.status, 202);
  const execution = await execRes.json();

  await new Promise(resolve => setTimeout(resolve, 30));

  const cancelRes = await fetch(`${baseUrl}/api/executions/${execution.id}/cancel`, {
    method: "POST"
  });
  assert.equal(cancelRes.status, 200);
  const cancelled = await cancelRes.json();
  assert.equal(cancelled.status, "cancelled");

  // Cancelling again returns 409 because it is already finished.
  const secondCancel = await fetch(`${baseUrl}/api/executions/${execution.id}/cancel`, {
    method: "POST"
  });
  assert.equal(secondCancel.status, 409);

  const deleteRes = await fetch(`${baseUrl}/api/pipelines/${pipeline.id}`, {
    method: "DELETE"
  });
  assert.equal(deleteRes.status, 204);
});
