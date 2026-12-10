import type { TaskDefinition } from "../types";
import { type DraftTask, wouldCreateCycle } from "../utils";

type PipelineBuilderProps = {
  isEditing: boolean;
  name: string;
  description: string;
  tasks: DraftTask[];
  validationErrors: string[];
  busy: boolean;
  onNameChange: (name: string) => void;
  onDescriptionChange: (description: string) => void;
  onAddTask: () => void;
  onUpdateTask: (index: number, patch: Partial<TaskDefinition>) => void;
  onUpdateTaskId: (index: number, nextId: string) => void;
  onRemoveTask: (index: number) => void;
  onCancel: () => void;
  onSave: () => void;
};

export function PipelineBuilder({
  isEditing,
  name,
  description,
  tasks,
  validationErrors,
  busy,
  onNameChange,
  onDescriptionChange,
  onAddTask,
  onUpdateTask,
  onUpdateTaskId,
  onRemoveTask,
  onCancel,
  onSave,
}: PipelineBuilderProps) {
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">PIPELINE DESIGNER</p>
          <h1>{isEditing ? "Edit pipeline" : "Create a pipeline"}</h1>
          <p className="subheading">
            Define tasks and dependencies. Independent tasks run concurrently.
          </p>
        </div>
        <button className="button secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div className="panel form-panel">
        <label>
          Pipeline name
          <input
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </label>
        <label>
          Description
          <input
            value={description}
            onChange={(event) => onDescriptionChange(event.target.value)}
            placeholder="What does this workflow do?"
          />
        </label>
        <div className="section-line">
          <div>
            <h3>Tasks</h3>
            <p>Each task has a unique ID and can depend on other tasks.</p>
          </div>
          <button className="button secondary" type="button" onClick={onAddTask}>
            + Add task
          </button>
        </div>
        <div className="task-editor">
          {tasks.map((task, index) => (
            <div className="task-edit-row" key={task._key}>
              <div className="task-number">
                {String(index + 1).padStart(2, "0")}
              </div>
              <div className="task-fields">
                <div className="field-grid">
                  <label>
                    Task name
                    <input
                      value={task.name}
                      onChange={(event) =>
                        onUpdateTask(index, { name: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Task ID
                    <input
                      value={task.id}
                      onChange={(event) =>
                        onUpdateTaskId(index, event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Duration (ms)
                    <input
                      type="number"
                      min="0"
                      value={task.durationMs}
                      onChange={(event) =>
                        onUpdateTask(index, {
                          durationMs: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
                <div className="dependency-picker">
                  <span className="field-label">Depends on</span>
                  {tasks.filter((other) => other._key !== task._key).length ===
                  0 ? (
                    <p className="hint">
                      Add another task to create a dependency.
                    </p>
                  ) : (
                    <div className="dependency-options">
                      {tasks
                        .filter((other) => other._key !== task._key)
                        .map((other) => {
                          const otherId = other.id.trim();
                          const checked =
                            Boolean(otherId) &&
                            task.dependsOn.includes(otherId);
                          const createsCycle =
                            Boolean(otherId) &&
                            !checked &&
                            wouldCreateCycle(tasks, task.id, otherId);
                          return (
                            <label
                              className="dependency-option"
                              key={other._key}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!otherId || createsCycle}
                                title={
                                  createsCycle
                                    ? "This dependency would create a cycle."
                                    : undefined
                                }
                                onChange={(event) =>
                                  onUpdateTask(index, {
                                    dependsOn: event.target.checked
                                      ? [...task.dependsOn, otherId]
                                      : task.dependsOn.filter(
                                          (id) => id !== otherId,
                                        ),
                                  })
                                }
                              />
                              <span>{other.name || "(unnamed)"}</span>
                              <small>
                                {createsCycle
                                  ? "Would create cycle"
                                  : otherId || "missing id"}
                              </small>
                            </label>
                          );
                        })}
                    </div>
                  )}
                </div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={!!task.shouldFail}
                    onChange={(event) =>
                      onUpdateTask(index, {
                        shouldFail: event.target.checked,
                      })
                    }
                  />{" "}
                  Simulate failure (for testing)
                </label>
              </div>
              <button
                type="button"
                className="icon-button danger"
                aria-label={`Remove ${task.name || "task"}`}
                title="Remove task"
                onClick={() => onRemoveTask(index)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        {validationErrors.length > 0 && (
          <div className="validation-panel" role="alert">
            <strong>Some details need attention</strong>
            <ul>
              {validationErrors.map((message, index) => (
                <li key={`${index}-${message}`}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="form-footer">
          <span className="hint">
            Maximum 4 tasks execute at the same time.
          </span>
          <button
            type="button"
            className="button primary"
            disabled={busy || validationErrors.length > 0}
            onClick={onSave}
          >
            {busy
              ? "Saving..."
              : isEditing
                ? "Save changes"
                : "Create pipeline"}
          </button>
        </div>
      </div>
    </>
  );
}
