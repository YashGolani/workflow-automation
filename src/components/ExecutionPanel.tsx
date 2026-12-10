import { useEffect, useMemo, useState } from "react";
import type { Execution, ExecutionTask } from "../types";
import { formatDuration, formatTime } from "../utils";
import { StatusBadge } from "./StatusBadge";

function RunningDuration({ task }: { task: ExecutionTask }) {
  const [now, setNow] = useState(() => Date.now());
  const isRunning = task.status === "running" && Boolean(task.startedAt);

  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [isRunning, task.startedAt]);

  const duration =
    task.duration != null
      ? task.duration
      : isRunning && task.startedAt
        ? Math.max(0, now - Date.parse(task.startedAt))
        : null;

  return <span>Duration: {formatDuration(duration)}</span>;
}

export function ExecutionPanel({
  execution,
  latestExecution,
  pipelineExecutions,
  highlightedTaskId,
  busy,
  onSelectExecution,
  onCancelExecution,
}: {
  execution: Execution | null;
  latestExecution: Execution | null;
  pipelineExecutions: Execution[];
  highlightedTaskId: string | null;
  busy: boolean;
  onSelectExecution: (executionId: string) => void;
  onCancelExecution: (executionId: string) => void;
}) {
  const finishedTasks =
    execution?.tasks.filter((task) =>
      ["succeeded", "failed", "skipped"].includes(task.status),
    ).length || 0;

  const progress = execution?.tasks.length
    ? Math.round((finishedTasks / execution.tasks.length) * 100)
    : 0;

  const failedTasks = useMemo(
    () => execution?.tasks.filter((task) => task.status === "failed") || [],
    [execution],
  );
  const skippedCount = useMemo(
    () =>
      execution?.tasks.filter((task) => task.status === "skipped").length || 0,
    [execution],
  );

  const canCancel =
    execution?.status === "queued" || execution?.status === "running";

  return (
    <div className="execution-box">
      <div className="execution-title">
        <div>
          <h3>
            {execution && latestExecution && execution.id === latestExecution.id
              ? "Latest execution"
              : "Execution inspection"}
          </h3>
          <small>
            {execution
              ? `Run ${execution.id.slice(0, 8)} · Started ${formatTime(execution.startedAt || execution.createdAt)}`
              : "This pipeline has not been executed yet."}
          </small>
        </div>
        <div className="execution-controls">
          {pipelineExecutions.length > 1 && (
            <select
              aria-label="Select execution run"
              className="execution-select"
              value={execution?.id || ""}
              onChange={(event) => onSelectExecution(event.target.value)}
            >
              {pipelineExecutions.map((run, index) => (
                <option key={run.id} value={run.id}>
                  {index === 0 ? "Latest · " : ""}
                  {run.id.slice(0, 8)} ({run.status}) ·{" "}
                  {new Date(run.createdAt).toLocaleTimeString()}
                </option>
              ))}
            </select>
          )}
          {canCancel && execution && (
            <button
              type="button"
              className="button secondary cancel-run-btn"
              disabled={busy}
              onClick={() => onCancelExecution(execution.id)}
            >
              Cancel run
            </button>
          )}
          {execution && <StatusBadge value={execution.status} />}
        </div>
      </div>

      {execution && (
        <>
          {(execution.status === "failed" || execution.status === "cancelled") &&
            failedTasks.length > 0 && (
              <div className="execution-failure-summary" role="alert">
                <strong>
                  {execution.status === "cancelled"
                    ? "Execution cancelled"
                    : "Execution failed"}{" "}
                  ({failedTasks.length}{" "}
                  {failedTasks.length === 1 ? "task" : "tasks"} failed
                  {skippedCount > 0
                    ? `, ${skippedCount} dependent ${skippedCount === 1 ? "task" : "tasks"} skipped`
                    : ""}
                  )
                </strong>
                <span>
                  {failedTasks
                    .map((t) => `${t.name}: ${t.error || "Unknown error"}`)
                    .join(" · ")}
                </span>
              </div>
            )}

          <div className="progress-track">
            <div
              className={
                execution.status === "failed" ||
                execution.status === "cancelled"
                  ? "failed"
                  : ""
              }
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="progress-caption">
            <span>
              {finishedTasks} of {execution.tasks.length} tasks finished
            </span>
            <span>{progress}%</span>
          </div>

          <div className="execution-tasks">
            {execution.tasks.map((task) => (
              <div
                id={`task-row-${task.id}`}
                className={`execution-task ${highlightedTaskId === task.id ? "highlighted" : ""}`}
                key={task.id}
              >
                <div className={`task-state state-${task.status}`}>
                  {task.status === "succeeded"
                    ? "✓"
                    : task.status === "failed"
                      ? "!"
                      : task.status === "skipped"
                        ? "-"
                        : task.status === "running"
                          ? "↻"
                          : "·"}
                </div>
                <div className="execution-task-main">
                  <div className="task-title">
                    <b>{task.name}</b>
                    <StatusBadge value={task.status} />
                  </div>
                  <small>
                    {task.id}{" "}
                    {task.dependsOn.length
                      ? `· depends on ${task.dependsOn.join(", ")}`
                      : "· no dependencies"}
                  </small>
                  {task.error && <div className="error-text">{task.error}</div>}
                  <div className="task-timing">
                    <span>Started: {formatTime(task.startedAt)}</span>
                    <RunningDuration task={task} />
                    <span>Finished: {formatTime(task.completedAt)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="execution-footer">
            <span>Created {formatTime(execution.createdAt)}</span>
            <span>
              {execution.completedAt
                ? `Completed ${formatTime(execution.completedAt)}`
                : "Execution in progress"}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
