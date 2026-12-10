import test from "node:test";
import assert from "node:assert/strict";
import { validatePipeline } from "./graph.js";

const valid = {
  name: "Example",
  tasks: [
    { id: "a", name: "Task A", dependsOn: [] },
    { id: "b", name: "Task B", dependsOn: ["a"] },
    { id: "c", name: "Task C", dependsOn: ["a"] }
  ]
};

test("accepts a valid DAG with parallel branches", () => {
  assert.deepEqual(validatePipeline(valid), []);
});

test("rejects duplicate task IDs", () => {
  const pipeline = {
    name: "Duplicate",
    tasks: [
      { id: "a", name: "A", dependsOn: [] },
      { id: "a", name: "B", dependsOn: [] }
    ]
  };
  assert.ok(validatePipeline(pipeline).some(message => message.includes("Duplicate")));
});

test("rejects unknown dependencies", () => {
  const pipeline = {
    name: "Unknown dependency",
    tasks: [{ id: "a", name: "A", dependsOn: ["missing"] }]
  };
  assert.ok(validatePipeline(pipeline).some(message => message.includes("unknown task")));
});

test("rejects cyclic dependencies", () => {
  const pipeline = {
    name: "Cycle",
    tasks: [
      { id: "a", name: "A", dependsOn: ["b"] },
      { id: "b", name: "B", dependsOn: ["a"] }
    ]
  };
  assert.ok(validatePipeline(pipeline).some(message => message.includes("cycle")));
});

test("rejects duplicate dependencies", () => {
  const pipeline = {
    name: "Duplicate dependency",
    tasks: [
      { id: "a", name: "A", dependsOn: [] },
      { id: "b", name: "B", dependsOn: ["a", "a"] }
    ]
  };
  assert.ok(validatePipeline(pipeline).some(message => message.includes("duplicate dependency")));
});

test("rejects self-dependencies and invalid durations", () => {
  const selfDep = {
    name: "Self dependency",
    tasks: [{ id: "a", name: "A", dependsOn: ["a"], durationMs: null }]
  };
  const errors = validatePipeline(selfDep);
  assert.ok(errors.some(message => message.includes("depend on itself")));
  assert.ok(errors.some(message => message.includes("non-negative number")));
});
