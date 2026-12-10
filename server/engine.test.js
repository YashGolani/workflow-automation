import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "flowpilot-tests-"));
process.env.FLOWPILOT_DATA_DIR = testDataDir;

const { getState, saveState } = await import("./store.js");
const { createExecution, cancelExecution, recoverExecutions, hasActiveExecution } = await import("./engine.js");

after(() => fs.rmSync(testDataDir, { recursive: true, force: true }));

function waitForExecution(id, timeoutMs = 5000) {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const poll = () => {
      const execution = getState().executions.find(item => item.id === id);
      if (execution && ["completed", "failed"].includes(execution.status)) {
        resolve(execution);
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`Execution ${id} did not finish in time.`));
        return;
      }
      setTimeout(poll, 10);
    };
    poll();
  });
}

test("runs independent tasks concurrently with a global limit of four", async () => {
  let maxRunning = 0;
  const io = {
    emit(event, execution) {
      if (event !== "execution:update") return;
      const running = execution.tasks.filter(task => task.status === "running").length;
      maxRunning = Math.max(maxRunning, running);
    }
  };

  const pipeline = {
    id: "parallel-test",
    name: "Parallel test",
    tasks: Array.from({ length: 7 }, (_, index) => ({
      id: `task-${index}`,
      name: `Task ${index}`,
      dependsOn: [],
      durationMs: 100
    }))
  };

  const execution = createExecution(pipeline, io);
  assert.equal(hasActiveExecution(pipeline.id), true);
  const result = await waitForExecution(execution.id);

  assert.equal(result.status, "completed");
  assert.equal(result.tasks.filter(task => task.status === "succeeded").length, 7);
  assert.equal(maxRunning, 4);
  assert.equal(hasActiveExecution(pipeline.id), false);
});

test("shares the concurrency limit fairly across pipeline executions", async () => {
  const io = { emit() {} };

  const makePipeline = id => ({
    id,
    name: id,
    tasks: Array.from({ length: 3 }, (_, index) => ({
      id: `${id}-${index}`,
      name: `${id} task ${index}`,
      dependsOn: [],
      durationMs: 120
    }))
  });

  const first = createExecution(makePipeline("pipeline-one"), io);
  const second = createExecution(makePipeline("pipeline-two"), io);
  const [firstResult, secondResult] = await Promise.all([
    waitForExecution(first.id),
    waitForExecution(second.id)
  ]);

  assert.equal(firstResult.status, "completed");
  assert.equal(secondResult.status, "completed");

  const intervals = [...firstResult.tasks, ...secondResult.tasks].flatMap(task => [
    { time: Date.parse(task.startedAt), delta: 1 },
    { time: Date.parse(task.completedAt), delta: -1 }
  ]).sort((a, b) => a.time - b.time || a.delta - b.delta);

  let running = 0;
  let maxConcurrent = 0;
  for (const interval of intervals) {
    running += interval.delta;
    maxConcurrent = Math.max(maxConcurrent, running);
  }
  assert.equal(maxConcurrent, 4);
});

test("skips failed dependencies but continues independent branches", async () => {
  const io = { emit() {} };
  const pipeline = {
    id: "failure-test",
    name: "Failure test",
    tasks: [
      { id: "downstream", name: "Downstream", dependsOn: ["blocked"], durationMs: 100 },
      { id: "blocked", name: "Blocked", dependsOn: ["will-fail"], durationMs: 100 },
      { id: "will-fail", name: "Will fail", dependsOn: [], durationMs: 100, shouldFail: true },
      { id: "independent", name: "Independent", dependsOn: [], durationMs: 100 },
      { id: "after-independent", name: "After independent", dependsOn: ["independent"], durationMs: 100 }
    ]
  };

  const execution = createExecution(pipeline, io);
  const result = await waitForExecution(execution.id);

  const statusById = Object.fromEntries(result.tasks.map(task => [task.id, task.status]));
  assert.equal(result.status, "failed");
  assert.equal(statusById["will-fail"], "failed");
  assert.equal(statusById.blocked, "skipped");
  assert.equal(statusById.downstream, "skipped");
  assert.equal(statusById.independent, "succeeded");
  assert.equal(statusById["after-independent"], "succeeded");
});

test("marks interrupted tasks failed after restart and continues safe branches", async () => {
  const now = new Date().toISOString();
  const interrupted = {
    id: "recovery-test",
    pipelineId: "recovery-pipeline",
    pipelineName: "Recovery test",
    status: "running",
    createdAt: now,
    startedAt: now,
    completedAt: null,
    tasks: [
      { id: "interrupted", name: "Interrupted", dependsOn: [], durationMs: 100, status: "running", startedAt: now, completedAt: null, duration: null, error: null },
      { id: "dependent", name: "Dependent", dependsOn: ["interrupted"], durationMs: 100, status: "pending", startedAt: null, completedAt: null, duration: null, error: null },
      { id: "independent", name: "Independent", dependsOn: [], durationMs: 100, status: "pending", startedAt: null, completedAt: null, duration: null, error: null }
    ]
  };

  getState().executions.unshift(interrupted);
  saveState();
  recoverExecutions({ emit() {} });

  const result = await waitForExecution(interrupted.id);
  const statusById = Object.fromEntries(result.tasks.map(task => [task.id, task.status]));

  assert.equal(result.status, "failed");
  assert.equal(statusById.interrupted, "failed");
  assert.equal(statusById.dependent, "skipped");
  assert.equal(statusById.independent, "succeeded");
});

test("fails gracefully without hanging when an execution references a missing dependency", async () => {
  const pipeline = {
    id: "missing-dep-pipeline",
    name: "Missing dep pipeline",
    tasks: [
      { id: "broken", name: "Broken task", dependsOn: ["ghost"], durationMs: 100 },
      { id: "downstream", name: "Downstream task", dependsOn: ["broken"], durationMs: 100 },
      { id: "ok", name: "OK task", dependsOn: [], durationMs: 100 }
    ]
  };

  const execution = createExecution(pipeline, { emit() {} });
  const result = await waitForExecution(execution.id);
  const statusById = Object.fromEntries(result.tasks.map(task => [task.id, task.status]));

  assert.equal(result.status, "failed");
  assert.equal(statusById.broken, "failed");
  assert.equal(statusById.downstream, "skipped");
  assert.equal(statusById.ok, "succeeded");
});

test("cancels an active execution and releases concurrency slots", async () => {
  const io = { emit() {} };
  const pipeline = {
    id: "cancel-test",
    name: "Cancel test",
    tasks: [
      { id: "slow", name: "Slow task", dependsOn: [], durationMs: 5000 },
      { id: "after", name: "After slow", dependsOn: ["slow"], durationMs: 100 }
    ]
  };

  const execution = createExecution(pipeline, io);
  await new Promise(resolve => setTimeout(resolve, 30));

  const cancelled = cancelExecution(execution.id, io);
  assert.ok(cancelled);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(hasActiveExecution(pipeline.id), false);

  const byId = Object.fromEntries(cancelled.tasks.map(t => [t.id, t]));
  assert.equal(byId.slow.status, "failed");
  assert.ok(byId.slow.error.includes("cancelled"));
  assert.equal(byId.after.status, "skipped");
});
