import type { Execution, TaskDefinition } from "./types";

export type DraftTask = TaskDefinition & { _key: string };

export type NoticeState = {
  type: "success" | "error";
  title: string;
  details?: string[];
};

export const starterTasks: TaskDefinition[] = [
  {
    id: "task-a",
    name: "Collect source data",
    dependsOn: [],
    durationMs: 1800,
  },
  {
    id: "task-b",
    name: "Load customer records",
    dependsOn: [],
    durationMs: 2400,
  },
  {
    id: "task-c",
    name: "Transform source data",
    dependsOn: ["task-a"],
    durationMs: 1500,
  },
  {
    id: "task-d",
    name: "Generate output",
    dependsOn: ["task-b", "task-c"],
    durationMs: 1600,
  },
];

let keyCounter = 0;
export const nextDraftKey = () => `draft-${++keyCounter}`;

export function toDraftTasks(source: TaskDefinition[]): DraftTask[] {
  return source.map((task) => ({
    ...task,
    dependsOn: [...(task.dependsOn || [])],
    _key: nextDraftKey(),
  }));
}

export function stripDraftKeys(tasks: DraftTask[]): TaskDefinition[] {
  return tasks.map(({ _key: _, ...task }) => ({
    ...task,
    id: task.id.trim(),
    name: task.name.trim(),
    dependsOn: task.dependsOn.map((dep) => dep.trim()),
  }));
}

export const formatTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : "-";

export const formatDuration = (ms?: number | null) =>
  ms == null ? "-" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

export function executionTimestamp(execution?: Execution | null): string {
  return execution?.updatedAt || execution?.createdAt || "";
}

export function mergeExecutionList(
  existing: Execution[],
  incoming: Execution,
): Execution[] {
  const index = existing.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [incoming, ...existing];

  const current = existing[index];
  if (executionTimestamp(current) > executionTimestamp(incoming)) {
    return existing;
  }
  return existing.map((item, i) => (i === index ? incoming : item));
}

export function errorDetails(error: unknown): string[] {
  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";
  return message
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function validateDraft(name: string, tasks: TaskDefinition[]): string[] {
  const errors: string[] = [];
  if (!name.trim()) errors.push("Pipeline name is required.");
  if (!tasks.length) errors.push("Add at least one task.");

  const ids = new Set<string>();
  const trimmedIds = tasks.map((task) => task.id.trim());

  tasks.forEach((task, index) => {
    const id = trimmedIds[index];
    if (!id) errors.push("Every task needs an ID.");
    else if (ids.has(id)) errors.push(`Duplicate task ID: ${id}`);
    else ids.add(id);

    if (!task.name.trim()) {
      errors.push(`Task ${id || "(unnamed)"} needs a name.`);
    }
    if (!Number.isFinite(task.durationMs) || task.durationMs < 0) {
      errors.push(
        `Duration for ${task.name.trim() || id || "(unnamed)"} must be zero or greater.`,
      );
    }
  });

  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  ids.forEach((id) => {
    indegree.set(id, 0);
    children.set(id, []);
  });

  tasks.forEach((task, index) => {
    const id = trimmedIds[index];
    if (!id) return;
    const seen = new Set<string>();

    for (const rawDep of task.dependsOn || []) {
      const dependency = rawDep.trim();
      if (!ids.has(dependency)) {
        errors.push(`Task ${id} depends on missing task ${dependency}.`);
      } else if (dependency === id) {
        errors.push(`Task ${id} cannot depend on itself.`);
      } else if (seen.has(dependency)) {
        errors.push(`Task ${id} has duplicate dependency ${dependency}.`);
      } else {
        seen.add(dependency);
        indegree.set(id, (indegree.get(id) || 0) + 1);
        children.get(dependency)?.push(id);
      }
    }
  });

  if (ids.size === tasks.length) {
    const queue = [...indegree]
      .filter(([, degree]) => degree === 0)
      .map(([id]) => id);
    let head = 0;
    let visited = 0;
    while (head < queue.length) {
      const id = queue[head++];
      visited++;
      for (const child of children.get(id) || []) {
        const degree = (indegree.get(child) || 0) - 1;
        indegree.set(child, degree);
        if (degree === 0) queue.push(child);
      }
    }
    if (visited !== tasks.length) {
      errors.push(
        "The task dependencies contain a cycle. Remove one or more dependencies to make the workflow executable.",
      );
    }
  }

  return [...new Set(errors)];
}

export function wouldCreateCycle(
  tasks: TaskDefinition[],
  taskId: string,
  dependencyId: string,
): boolean {
  const normalizedTarget = taskId.trim();
  const byId = new Map(tasks.map((task) => [task.id.trim(), task]));
  const pending = [dependencyId.trim()];
  const visited = new Set<string>();

  while (pending.length) {
    const currentId = pending.pop()!;
    if (currentId === normalizedTarget) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const current = byId.get(currentId);
    if (current) pending.push(...current.dependsOn);
  }
  return false;
}
