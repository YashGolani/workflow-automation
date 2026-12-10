import { memo, useMemo } from "react";
import { buildDagLayout, DAG_NODE_HEIGHT, DAG_NODE_WIDTH } from "../dag";
import type { ExecutionTask, TaskDefinition, TaskStatus } from "../types";
import { formatDuration } from "../utils";
import { StatusBadge } from "./StatusBadge";

export const DagGraph = memo(function DagGraph({
  tasks,
  executionTasks,
  highlightedTaskId,
  onSelectTask,
}: {
  tasks: TaskDefinition[];
  executionTasks?: ExecutionTask[];
  highlightedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
}) {
  const statusById = useMemo(() => {
    if (!executionTasks?.length) return undefined;
    return new Map<string, { status: TaskStatus; duration: number | null }>(
      executionTasks.map((t) => [t.id, { status: t.status, duration: t.duration }]),
    );
  }, [executionTasks]);

  const layout = useMemo(
    () => buildDagLayout(executionTasks?.length ? executionTasks : tasks, statusById),
    [tasks, executionTasks, statusById],
  );

  if (!layout.nodes.length) return null;

  return (
    <div className="dag-scroll">
      <div
        className="dag-canvas"
        style={{ width: `${layout.width}px`, height: `${layout.height}px` }}
      >
        <svg
          className="dag-edges"
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          aria-hidden="true"
        >
          <defs>
            <marker
              id="dag-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#b7bdd0" />
            </marker>
            <marker
              id="dag-arrow-succeeded"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#35bd88" />
            </marker>
            <marker
              id="dag-arrow-failed"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#e06c66" />
            </marker>
          </defs>
          {layout.edges.map((edge) => {
            const edgeTone =
              edge.status === "succeeded"
                ? "succeeded"
                : edge.status === "failed" || edge.status === "skipped"
                  ? "failed"
                  : "default";
            const marker =
              edgeTone === "succeeded"
                ? "url(#dag-arrow-succeeded)"
                : edgeTone === "failed"
                  ? "url(#dag-arrow-failed)"
                  : "url(#dag-arrow)";
            return (
              <path
                key={`${edge.from}->${edge.to}`}
                d={edge.path}
                className={`dag-edge dag-edge-${edgeTone}`}
                markerEnd={marker}
              />
            );
          })}
        </svg>

        {layout.nodes.map((node) => (
          <button
            key={node.id}
            type="button"
            className={`dag-node ${node.status ? `dag-node-${node.status}` : ""} ${highlightedTaskId === node.id ? "highlighted" : ""}`}
            style={{
              left: `${node.x}px`,
              top: `${node.y}px`,
              width: `${DAG_NODE_WIDTH}px`,
              height: `${DAG_NODE_HEIGHT}px`,
            }}
            onClick={() => onSelectTask(node.id)}
            title={`${node.name} (${node.id})`}
          >
            <div className="dag-node-top">
              <span className="dag-node-stage">Stage {node.stage + 1}</span>
              {node.status && <StatusBadge value={node.status} />}
            </div>
            <strong className="dag-node-title">{node.name}</strong>
            <small className="dag-node-meta">
              {node.duration != null ? formatDuration(node.duration) : node.id}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
});
