export function validatePipeline(input) {
  const errors = [];

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return ["Pipeline must be an object."];
  }

  if (typeof input.name !== "string" || !input.name.trim()) {
    errors.push("Pipeline name is required.");
  }

  if (input.description !== undefined && typeof input.description !== "string") {
    errors.push("Pipeline description must be a string.");
  }

  if (!Array.isArray(input.tasks) || input.tasks.length === 0) {
    errors.push("Add at least one task.");
    return [...new Set(errors)];
  }

  const ids = new Set();
  const normalizedIds = [];

  for (const task of input.tasks) {
    if (!task || typeof task !== "object" || Array.isArray(task)) {
      errors.push("Every task must be an object.");
      normalizedIds.push(null);
      continue;
    }

    const rawId = typeof task.id === "string" ? task.id.trim() : "";
    if (!rawId) {
      errors.push("Every task needs a non-empty string id.");
      normalizedIds.push(null);
    } else if (ids.has(rawId)) {
      errors.push(`Duplicate task id: ${rawId}`);
      normalizedIds.push(null);
    } else {
      ids.add(rawId);
      normalizedIds.push(rawId);
    }

    if (typeof task.name !== "string" || !task.name.trim()) {
      errors.push(`Task ${rawId || "(unknown)"} needs a name.`);
    }

    if (task.dependsOn !== undefined && !Array.isArray(task.dependsOn)) {
      errors.push(`dependsOn for ${rawId || "(unknown)"} must be an array.`);
    }

    if (task.durationMs !== undefined) {
      const invalidType =
        task.durationMs === null ||
        task.durationMs === "" ||
        typeof task.durationMs === "boolean" ||
        typeof task.durationMs === "object";
      const numericDuration = Number(task.durationMs);
      if (invalidType || !Number.isFinite(numericDuration) || numericDuration < 0) {
        errors.push(`durationMs for ${rawId || "(unknown)"} must be a non-negative number.`);
      }
    }
  }

  const indegree = new Map();
  const children = new Map();

  for (const id of ids) {
    indegree.set(id, 0);
    children.set(id, []);
  }

  for (let i = 0; i < input.tasks.length; i++) {
    const task = input.tasks[i];
    const taskId = normalizedIds[i];
    if (!task || !taskId) continue;

    const dependencies = task.dependsOn ?? [];
    if (!Array.isArray(dependencies)) continue;

    const seenDependencies = new Set();

    for (const rawDependency of dependencies) {
      const dependency = typeof rawDependency === "string" ? rawDependency.trim() : "";
      if (!dependency || !ids.has(dependency)) {
        errors.push(`Task ${taskId} depends on unknown task ${String(rawDependency)}.`);
        continue;
      }

      if (dependency === taskId) {
        errors.push(`Task ${taskId} cannot depend on itself.`);
        continue;
      }

      if (seenDependencies.has(dependency)) {
        errors.push(`Task ${taskId} has duplicate dependency ${dependency}.`);
        continue;
      }

      seenDependencies.add(dependency);
      indegree.set(taskId, indegree.get(taskId) + 1);
      children.get(dependency).push(taskId);
    }
  }

  // Kahn's algorithm detects cycles in O(V + E).
  if (ids.size === input.tasks.length) {
    const queue = [];
    for (const [id, degree] of indegree) {
      if (degree === 0) queue.push(id);
    }

    let head = 0;
    let visited = 0;

    while (head < queue.length) {
      const id = queue[head++];
      visited++;

      for (const child of children.get(id)) {
        const nextDegree = indegree.get(child) - 1;
        indegree.set(child, nextDegree);
        if (nextDegree === 0) queue.push(child);
      }
    }

    if (visited !== input.tasks.length) {
      errors.push("The task dependencies contain a cycle.");
    }
  }

  return [...new Set(errors)];
}
