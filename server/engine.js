import { randomUUID } from "node:crypto";
import { getState, saveState } from "./store.js";

const MAX_CONCURRENT_TASKS = 4;
const MAX_TASK_DURATION_MS = 15_000;
let activeTaskCount = 0;
const activePumps = new Set();
const activeExecutions = new Map();
const activePipelineExecutionCounts = new Map();
const activeTimers = new Map();

function timerKey(executionId, taskId) {
  return `${executionId}:${taskId}`;
}

function emitExecution(io, execution) {
  // Send an immutable snapshot so later mutations cannot affect queued events.
  io.emit("execution:update", structuredClone(execution));
}

function isTerminal(task) {
  return task.status === "succeeded" ||
    task.status === "failed" ||
    task.status === "skipped";
}

function isExecutionActive(execution) {
  return execution.status === "queued" || execution.status === "running";
}

function decrementPipelineCount(pipelineId) {
  const remaining = (activePipelineExecutionCounts.get(pipelineId) || 1) - 1;
  if (remaining > 0) activePipelineExecutionCounts.set(pipelineId, remaining);
  else activePipelineExecutionCounts.delete(pipelineId);
}

export function hasActiveExecution(pipelineId) {
  return (activePipelineExecutionCounts.get(pipelineId) || 0) > 0;
}

export function getEngineStats() {
  return {
    activeExecutions: activeExecutions.size,
    activeTasks: activeTaskCount,
    maxConcurrentTasks: MAX_CONCURRENT_TASKS
  };
}

export function createExecution(pipeline, io) {
  const now = new Date().toISOString();
  const execution = {
    id: randomUUID(),
    pipelineId: pipeline.id,
    pipelineName: pipeline.name,
    status: "queued",
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
    tasks: pipeline.tasks.map(task => ({
      id: task.id,
      name: task.name,
      dependsOn: [...(task.dependsOn || [])],
      durationMs: Number(task.durationMs ?? 1200),
      shouldFail: Boolean(task.shouldFail),
      status: "pending",
      startedAt: null,
      completedAt: null,
      duration: null,
      error: null
    }))
  };

  getState().executions.unshift(execution);
  activeExecutions.set(execution.id, execution);
  activePipelineExecutionCounts.set(
    execution.pipelineId,
    (activePipelineExecutionCounts.get(execution.pipelineId) || 0) + 1
  );
  saveState();
  emitExecution(io, execution);

  queueMicrotask(() => pumpAll(io));
  return execution;
}

export function cancelExecution(executionId, io) {
  const execution = activeExecutions.get(executionId);
  if (!execution || !isExecutionActive(execution)) return null;

  const now = new Date().toISOString();

  for (const task of execution.tasks) {
    if (task.status === "running") {
      const key = timerKey(execution.id, task.id);
      const handle = activeTimers.get(key);
      if (handle) {
        clearTimeout(handle);
        activeTimers.delete(key);
      }
      activeTaskCount = Math.max(0, activeTaskCount - 1);
      task.status = "failed";
      task.completedAt = now;
      task.duration = task.startedAt
        ? Math.max(0, Date.parse(now) - Date.parse(task.startedAt))
        : null;
      task.error = "Task cancelled by user.";
    } else if (task.status === "pending") {
      task.status = "skipped";
      task.completedAt = now;
      task.error = "Skipped because execution was cancelled.";
    }
  }

  execution.status = "cancelled";
  execution.completedAt = now;
  execution.updatedAt = now;

  activeExecutions.delete(execution.id);
  decrementPipelineCount(execution.pipelineId);
  saveState();
  emitExecution(io, execution);

  queueMicrotask(() => pumpAll(io));
  return execution;
}

function skipBlockedTasks(execution, tasksById) {
  const children = new Map(execution.tasks.map(task => [task.id, []]));
  let changed = false;

  for (const task of execution.tasks) {
    for (const dependencyId of task.dependsOn) {
      if (!tasksById.has(dependencyId)) {
        if (task.status === "pending") {
          task.status = "failed";
          task.error = `Task "${task.name}" depends on missing task "${dependencyId}".`;
          task.completedAt = new Date().toISOString();
          changed = true;
        }
        continue;
      }
      children.get(dependencyId)?.push(task);
    }
  }

  // Propagate failures through the DAG in O(V + E), including when a child
  // appears before its parent in the submitted task array.
  const queue = execution.tasks.filter(task =>
    task.status === "failed" || task.status === "skipped"
  );
  let head = 0;

  while (head < queue.length) {
    const failedTask = queue[head++];

    for (const child of children.get(failedTask.id) || []) {
      if (child.status !== "pending") continue;

      child.status = "skipped";
      child.error = "Skipped because a dependency did not succeed.";
      child.completedAt = new Date().toISOString();
      queue.push(child);
      changed = true;
    }
  }

  return changed;
}

function completeExecutionIfReady(execution) {
  if (!execution.tasks.every(isTerminal)) return false;

  execution.status = execution.tasks.some(task =>
    task.status === "failed" || task.status === "skipped"
  ) ? "failed" : "completed";
  execution.completedAt = new Date().toISOString();
  return true;
}

function scheduleTask(execution, task, io) {
  task.status = "running";
  task.startedAt = new Date().toISOString();
  if (!execution.startedAt) execution.startedAt = task.startedAt;
  execution.status = "running";
  activeTaskCount++;

  const delay = Math.min(Math.max(Number(task.durationMs) || 0, 20), MAX_TASK_DURATION_MS);
  const key = timerKey(execution.id, task.id);

  const handle = setTimeout(() => {
    activeTimers.delete(key);
    // Ignore stale callbacks if the execution/task was changed during recovery or cancel.
    if (task.status !== "running") return;

    task.completedAt = new Date().toISOString();
    task.duration = Math.max(
      0,
      Date.parse(task.completedAt) - Date.parse(task.startedAt)
    );

    if (task.shouldFail) {
      task.status = "failed";
      task.error = `Task "${task.name}" failed (simulated failure).`;
    } else {
      task.status = "succeeded";
    }

    activeTaskCount = Math.max(0, activeTaskCount - 1);
    pumpAll(io, execution.id);
  }, delay);

  activeTimers.set(key, handle);
}

function pumpExecution(execution, io, hasExternalChange = false) {
  if (!isExecutionActive(execution) || activePumps.has(execution.id)) return;

  activePumps.add(execution.id);
  try {
    let changed = hasExternalChange;

    // Build the lookup once per scheduler pass. Task dependency checks are O(1).
    const tasksById = new Map(execution.tasks.map(task => [task.id, task]));

    if (skipBlockedTasks(execution, tasksById)) changed = true;

    const availableSlots = Math.max(0, MAX_CONCURRENT_TASKS - activeTaskCount);
    let started = 0;

    for (const task of execution.tasks) {
      if (started >= availableSlots) break;
      if (task.status !== "pending") continue;

      const dependenciesReady = task.dependsOn.every(dependencyId =>
        tasksById.get(dependencyId)?.status === "succeeded"
      );

      if (dependenciesReady) {
        scheduleTask(execution, task, io);
        started++;
        changed = true;
      }
    }

    if (completeExecutionIfReady(execution)) changed = true;

    if (!isExecutionActive(execution)) {
      activeExecutions.delete(execution.id);
      decrementPipelineCount(execution.pipelineId);
    }

    if (changed) {
      execution.updatedAt = new Date().toISOString();
      saveState();
      emitExecution(io, execution);
    }
  } finally {
    activePumps.delete(execution.id);
  }
}

function pumpAll(io, changedExecutionId = null) {
  const activeEntries = [...activeExecutions.entries()];

  // Give waiting executions a chance before refilling the execution that just
  // completed a task. This avoids one large pipeline monopolizing all slots.
  for (const [executionId, execution] of activeEntries) {
    if (executionId === changedExecutionId) continue;
    if (activeTaskCount >= MAX_CONCURRENT_TASKS) break;
    if (activeExecutions.has(executionId)) pumpExecution(execution, io);
  }

  if (changedExecutionId) {
    const changedExecution = activeExecutions.get(changedExecutionId);
    if (changedExecution) pumpExecution(changedExecution, io, true);
  }
}

export function recoverExecutions(io) {
  let changed = false;

  for (const execution of getState().executions) {
    if (!isExecutionActive(execution)) continue;
    if (!activeExecutions.has(execution.id)) {
      activeExecutions.set(execution.id, execution);
      activePipelineExecutionCounts.set(
        execution.pipelineId,
        (activePipelineExecutionCounts.get(execution.pipelineId) || 0) + 1
      );
    }

    for (const task of execution.tasks) {
      if (task.status !== "running") continue;

      task.status = "failed";
      task.completedAt = new Date().toISOString();
      task.duration = task.startedAt
        ? Math.max(0, Date.parse(task.completedAt) - Date.parse(task.startedAt))
        : null;
      task.error = "Task was interrupted because the workflow server restarted.";
      execution.updatedAt = new Date().toISOString();
      changed = true;
    }
  }

  if (changed) saveState();

  // Resume queued work and independent branches. Interrupted tasks remain failed,
  // so their dependent tasks are skipped rather than silently rerun.
  queueMicrotask(() => pumpAll(io));
}

export function shutdownEngine() {
  for (const handle of activeTimers.values()) {
    clearTimeout(handle);
  }
  activeTimers.clear();
  activeTaskCount = 0;
  saveState();
}
