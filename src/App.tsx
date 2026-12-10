import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api } from "./api";
import { DagGraph } from "./components/DagGraph";
import { ExecutionPanel } from "./components/ExecutionPanel";
import { NoticeBanner } from "./components/NoticeBanner";
import { PipelineBuilder } from "./components/PipelineBuilder";
import { StatusBadge } from "./components/StatusBadge";
import type { Execution, Pipeline, TaskDefinition } from "./types";
import {
  type DraftTask,
  errorDetails,
  executionTimestamp,
  formatTime,
  mergeExecutionList,
  nextDraftKey,
  type NoticeState,
  starterTasks,
  stripDraftKeys,
  toDraftTasks,
  validateDraft,
} from "./utils";

export default function App() {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [executionsByPipeline, setExecutionsByPipeline] = useState<
    Record<string, Execution[]>
  >({});
  const [selectedId, setSelectedId] = useState("");
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(
    null,
  );
  const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(
    null,
  );
  const [view, setView] = useState<"overview" | "builder">("overview");
  const [editingPipelineId, setEditingPipelineId] = useState<string | null>(
    null,
  );
  const [name, setName] = useState("New workflow");
  const [description, setDescription] = useState("");
  const [tasks, setTasks] = useState<DraftTask[]>(() =>
    toDraftTasks(starterTasks),
  );
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [filter, setFilter] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);

  const runLock = useRef(false);
  const saveLock = useRef(false);
  const deleteLock = useRef(false);
  const cancelLock = useRef(false);

  const validationErrors = useMemo(
    () => validateDraft(name, tasks),
    [name, tasks],
  );

  const current = useMemo(
    () => pipelines.find((item) => item.id === selectedId) || null,
    [pipelines, selectedId],
  );

  const pipelineExecutions = useMemo(() => {
    if (!current) return [];
    const history = executionsByPipeline[current.id] || [];
    if (!current.latestExecution) return history;
    return mergeExecutionList(history, current.latestExecution);
  }, [current, executionsByPipeline]);

  const execution = useMemo(() => {
    if (!pipelineExecutions.length) return current?.latestExecution || null;
    if (selectedExecutionId) {
      const found = pipelineExecutions.find(
        (item) => item.id === selectedExecutionId,
      );
      if (found) return found;
    }
    return pipelineExecutions[0] || current?.latestExecution || null;
  }, [pipelineExecutions, selectedExecutionId, current]);

  const latestExecution = current?.latestExecution || null;
  const isLatestActive =
    latestExecution?.status === "queued" ||
    latestExecution?.status === "running";

  const refreshPipelines = useCallback(async () => {
    try {
      const result = await api.pipelines();
      setPipelines((previous) => {
        const previousById = new Map(
          previous.map((pipeline) => [pipeline.id, pipeline]),
        );
        const incomingIds = new Set(result.map((pipeline) => pipeline.id));

        const merged = result.map((incoming) => {
          const existing = previousById.get(incoming.id);
          if (!existing) return incoming;

          return {
            ...incoming,
            ...(existing.updatedAt > incoming.updatedAt ? existing : {}),
            latestExecution:
              existing.latestExecution &&
              (!incoming.latestExecution ||
                executionTimestamp(existing.latestExecution) >
                  executionTimestamp(incoming.latestExecution))
                ? existing.latestExecution
                : incoming.latestExecution || null,
          };
        });

        return [
          ...merged,
          ...previous.filter((pipeline) => !incomingIds.has(pipeline.id)),
        ];
      });
      setSelectedId((previous) => {
        if (previous && result.some((item) => item.id === previous)) {
          return previous;
        }
        return result[0]?.id || "";
      });
    } catch (error) {
      setNotice({
        type: "error",
        title: "Request failed",
        details: errorDetails(error),
      });
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    api
      .pipelineExecutions(selectedId)
      .then((history) => {
        if (cancelled) return;
        setExecutionsByPipeline((previous) => {
          const existing = previous[selectedId] || [];
          let merged = [...history];
          for (const item of existing) {
            merged = mergeExecutionList(merged, item);
          }
          merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          return { ...previous, [selectedId]: merged };
        });
      })
      .catch(() => {
        // Keep cached executions if history lookup fails transiently.
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    const socket = io(import.meta.env.VITE_API_URL || window.location.origin, {
      transports: ["websocket", "polling"],
    });

    const onConnect = () => {
      setSocketConnected(true);
      void refreshPipelines();
    };
    const onDisconnect = () => setSocketConnected(false);

    const onPipelineChange = (updated: Pipeline) => {
      setPipelines((previous) => {
        const existing = previous.find((item) => item.id === updated.id);
        const next = {
          ...updated,
          latestExecution: existing?.latestExecution || null,
        };
        return existing
          ? previous.map((item) => (item.id === updated.id ? next : item))
          : [next, ...previous];
      });
    };

    const onPipelineDelete = ({ id }: { id: string }) => {
      setPipelines((previous) => {
        const remaining = previous.filter((item) => item.id !== id);
        setSelectedId((prevSelected) =>
          prevSelected === id ? remaining[0]?.id || "" : prevSelected,
        );
        return remaining;
      });
      setExecutionsByPipeline((previous) => {
        if (!(id in previous)) return previous;
        const copy = { ...previous };
        delete copy[id];
        return copy;
      });
    };

    const onExecutionUpdate = (updated: Execution) => {
      setPipelines((previous) =>
        previous.map((pipeline) => {
          if (pipeline.id !== updated.pipelineId) return pipeline;
          const currentLatest = pipeline.latestExecution;
          if (
            currentLatest &&
            currentLatest.id === updated.id &&
            executionTimestamp(currentLatest) > executionTimestamp(updated)
          ) {
            return pipeline;
          }
          return { ...pipeline, latestExecution: updated };
        }),
      );

      setExecutionsByPipeline((previous) => ({
        ...previous,
        [updated.pipelineId]: mergeExecutionList(
          previous[updated.pipelineId] || [],
          updated,
        ),
      }));
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onDisconnect);
    socket.on("pipelines:update", onPipelineChange);
    socket.on("pipelines:delete", onPipelineDelete);
    socket.on("execution:update", onExecutionUpdate);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onDisconnect);
      socket.off("pipelines:update", onPipelineChange);
      socket.off("pipelines:delete", onPipelineDelete);
      socket.off("execution:update", onExecutionUpdate);
      socket.disconnect();
    };
  }, [refreshPipelines]);

  const openCreateBuilder = useCallback(() => {
    setEditingPipelineId(null);
    setView("builder");
    setName("New workflow");
    setDescription("");
    setTasks(toDraftTasks(starterTasks));
    setNotice(null);
  }, []);

  const openEditBuilder = useCallback((pipeline: Pipeline) => {
    setEditingPipelineId(pipeline.id);
    setView("builder");
    setName(pipeline.name);
    setDescription(pipeline.description || "");
    setTasks(toDraftTasks(pipeline.tasks));
    setNotice(null);
  }, []);

  const selectPipeline = useCallback((pipeline: Pipeline) => {
    setSelectedId(pipeline.id);
    setSelectedExecutionId(null);
    setHighlightedTaskId(null);
    setConfirmDeleteId(null);
  }, []);

  const handleDagSelectTask = useCallback((taskId: string) => {
    setHighlightedTaskId(taskId);
    document.getElementById(`task-row-${taskId}`)?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, []);

  async function runPipeline(id: string) {
    if (runLock.current) return;
    runLock.current = true;
    setBusy(true);
    setNotice(null);

    try {
      const result = await api.execute(id);
      setSelectedExecutionId(result.id);
      setPipelines((previous) =>
        previous.map((pipeline) => {
          if (pipeline.id !== id) return pipeline;
          if (pipeline.latestExecution?.id === result.id) return pipeline;
          return { ...pipeline, latestExecution: result };
        }),
      );
      setExecutionsByPipeline((previous) => ({
        ...previous,
        [id]: mergeExecutionList(previous[id] || [], result),
      }));
      setNotice({ type: "success", title: "Execution queued." });
    } catch (error) {
      setNotice({
        type: "error",
        title: "Request failed",
        details: errorDetails(error),
      });
    } finally {
      runLock.current = false;
      setBusy(false);
    }
  }

  async function cancelActiveExecution(executionId: string) {
    if (cancelLock.current) return;
    cancelLock.current = true;
    setBusy(true);
    setNotice(null);

    try {
      const cancelled = await api.cancelExecution(executionId);
      setPipelines((previous) =>
        previous.map((pipeline) =>
          pipeline.id === cancelled.pipelineId
            ? { ...pipeline, latestExecution: cancelled }
            : pipeline,
        ),
      );
      setExecutionsByPipeline((previous) => ({
        ...previous,
        [cancelled.pipelineId]: mergeExecutionList(
          previous[cancelled.pipelineId] || [],
          cancelled,
        ),
      }));
      setNotice({ type: "success", title: "Execution cancelled." });
    } catch (error) {
      setNotice({
        type: "error",
        title: "Cancel failed",
        details: errorDetails(error),
      });
    } finally {
      cancelLock.current = false;
      setBusy(false);
    }
  }

  async function deletePipeline(id: string) {
    if (deleteLock.current) return;
    deleteLock.current = true;
    setBusy(true);
    setNotice(null);

    try {
      await api.deletePipeline(id);
      setConfirmDeleteId(null);
      setPipelines((previous) => {
        const remaining = previous.filter((item) => item.id !== id);
        setSelectedId((prevSelected) =>
          prevSelected === id ? remaining[0]?.id || "" : prevSelected,
        );
        return remaining;
      });
      setNotice({ type: "success", title: "Pipeline deleted." });
    } catch (error) {
      setNotice({
        type: "error",
        title: "Delete failed",
        details: errorDetails(error),
      });
    } finally {
      deleteLock.current = false;
      setBusy(false);
    }
  }

  const addTask = useCallback(() => {
    const id = `task-${Math.random().toString(36).slice(2, 7)}`;
    setTasks((previous) => [
      ...previous,
      {
        _key: nextDraftKey(),
        id,
        name: "New task",
        dependsOn: [],
        durationMs: 1200,
      },
    ]);
  }, []);

  const updateTask = useCallback(
    (index: number, patch: Partial<TaskDefinition>) => {
      setTasks((previous) =>
        previous.map((task, i) => (i === index ? { ...task, ...patch } : task)),
      );
    },
    [],
  );

  const updateTaskId = useCallback((index: number, nextId: string) => {
    setTasks((previous) => {
      const target = previous[index];
      if (!target) return previous;
      const oldId = target.id.trim();
      const trimmedNewId = nextId.trim();
      const oldIdWasUnique =
        Boolean(oldId) &&
        previous.filter((item) => item.id.trim() === oldId).length === 1;

      return previous.map((task, i) => {
        if (i === index) return { ...task, id: nextId };
        if (oldIdWasUnique && trimmedNewId && task.dependsOn.includes(oldId)) {
          return {
            ...task,
            dependsOn: task.dependsOn.map((dep) =>
              dep === oldId ? trimmedNewId : dep,
            ),
          };
        }
        return task;
      });
    });
  }, []);

  const removeTask = useCallback((index: number) => {
    setTasks((previous) => {
      const removedId = previous[index]?.id.trim();
      return previous
        .filter((_, i) => i !== index)
        .map((item) => ({
          ...item,
          dependsOn: item.dependsOn.filter((id) => id !== removedId),
        }));
    });
  }, []);

  async function savePipeline() {
    if (saveLock.current) return;
    if (validationErrors.length) {
      setNotice({
        type: "error",
        title: "Fix the pipeline configuration",
        details: validationErrors,
      });
      return;
    }
    saveLock.current = true;
    setBusy(true);
    setNotice(null);

    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        tasks: stripDraftKeys(tasks),
      };
      const saved = editingPipelineId
        ? await api.updatePipeline(editingPipelineId, payload)
        : await api.createPipeline(payload);

      setPipelines((previous) => {
        const existing = previous.find((item) => item.id === saved.id);
        const merged = {
          ...saved,
          latestExecution: existing?.latestExecution || null,
        };
        if (editingPipelineId) {
          return previous.map((item) => (item.id === saved.id ? merged : item));
        }
        return [merged, ...previous.filter((item) => item.id !== saved.id)];
      });
      setSelectedId(saved.id);
      setEditingPipelineId(null);
      setView("overview");
      setNotice({
        type: "success",
        title: editingPipelineId ? "Pipeline updated." : "Pipeline created.",
      });
    } catch (error) {
      setNotice({
        type: "error",
        title: "Request failed",
        details: errorDetails(error),
      });
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  }

  const visiblePipelines = useMemo(
    () =>
      pipelines.filter((pipeline) =>
        pipeline.name.toLowerCase().includes(filter.toLowerCase()),
      ),
    [pipelines, filter],
  );

  const activeExecutionCount = useMemo(
    () =>
      pipelines.filter(
        (p) =>
          p.latestExecution?.status === "running" ||
          p.latestExecution?.status === "queued",
      ).length,
    [pipelines],
  );

  const finishedInInspected =
    execution?.tasks.filter((task) =>
      ["succeeded", "failed", "skipped"].includes(task.status),
    ).length || 0;
  const inspectedProgress = execution?.tasks.length
    ? Math.round((finishedInInspected / execution.tasks.length) * 100)
    : 0;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">F</div>
          <div>
            <b>FlowPilot</b>
            <small>WORKFLOW AUTOMATION</small>
          </div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <button
          className={`nav-item ${view === "overview" ? "active" : ""}`}
          onClick={() => setView("overview")}
        >
          ▦ <span>All pipelines</span>
        </button>
        <button
          className={`nav-item ${view === "builder" ? "active" : ""}`}
          onClick={openCreateBuilder}
        >
          + <span>Create pipeline</span>
        </button>
        <div className="sidebar-bottom">
          <span
            className={`live-dot ${socketConnected ? "" : "offline"}`}
          ></span>{" "}
          {socketConnected
            ? "Local engine online"
            : "Reconnecting to engine..."}
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <span className="crumb">Workspace</span>
            <span className="slash">/</span>
            {view === "builder"
              ? editingPipelineId
                ? "Edit pipeline"
                : "New pipeline"
              : "Pipelines"}
          </div>
          <span className={`live-pill ${socketConnected ? "" : "offline"}`}>
            <i /> {socketConnected ? "Realtime updates" : "Reconnecting..."}
          </span>
        </header>

        {view === "builder" ? (
          <section className="content">
            {notice && (
              <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
            )}
            <PipelineBuilder
              isEditing={Boolean(editingPipelineId)}
              name={name}
              description={description}
              tasks={tasks}
              validationErrors={validationErrors}
              busy={busy}
              onNameChange={setName}
              onDescriptionChange={setDescription}
              onAddTask={addTask}
              onUpdateTask={updateTask}
              onUpdateTaskId={updateTaskId}
              onRemoveTask={removeTask}
              onCancel={() => {
                setEditingPipelineId(null);
                setView("overview");
              }}
              onSave={savePipeline}
            />
          </section>
        ) : (
          <section className="content">
            <div className="page-heading">
              <div>
                <p className="eyebrow">WORKSPACE OVERVIEW</p>
                <h1>Your pipelines</h1>
                <p className="subheading">
                  Create, execute, and monitor your automated workflows.
                </p>
              </div>
              <button className="button primary" onClick={openCreateBuilder}>
                + New pipeline
              </button>
            </div>
            {notice && (
              <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
            )}
            <div className="stats-grid">
              <div className="stat-card">
                <span>Total pipelines</span>
                <strong>{pipelines.length}</strong>
                <small>Saved workflows</small>
              </div>
              <div className="stat-card">
                <span>Active runs</span>
                <strong>{activeExecutionCount}</strong>
                <small>
                  {pipelines.filter((item) => item.latestExecution).length} with
                  run history
                </small>
              </div>
              <div className="stat-card">
                <span>Tasks in inspected run</span>
                <strong>{execution?.tasks.length || 0}</strong>
                <small>
                  {execution
                    ? `${inspectedProgress}% complete`
                    : "No execution selected"}
                </small>
              </div>
            </div>
            <div className="workspace-grid">
              <div className="panel pipeline-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Pipelines</h2>
                    <p>{pipelines.length} workflows in this workspace</p>
                  </div>
                  <input
                    className="search"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    placeholder="Search pipelines..."
                  />
                </div>
                {visiblePipelines.length === 0 ? (
                  <div className="empty">
                    No pipelines found. Create your first workflow.
                  </div>
                ) : (
                  <div className="pipeline-list">
                    {visiblePipelines.map((pipeline) => (
                      <button
                        key={pipeline.id}
                        className={`pipeline-row ${selectedId === pipeline.id ? "selected" : ""}`}
                        onClick={() => selectPipeline(pipeline)}
                      >
                        <div className="pipeline-icon">⌘</div>
                        <div className="pipeline-info">
                          <b>{pipeline.name}</b>
                          <small>
                            {pipeline.tasks.length} tasks · Updated{" "}
                            {new Date(pipeline.updatedAt).toLocaleDateString()}
                          </small>
                        </div>
                        <StatusBadge
                          value={pipeline.latestExecution?.status || "not run"}
                        />
                        <span className="chevron">›</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="panel detail-panel">
                {!current ? (
                  <div className="empty">
                    Select a pipeline to inspect its execution.
                  </div>
                ) : (
                  <>
                    <div className="detail-heading">
                      <div>
                        <p className="eyebrow">PIPELINE DETAILS</p>
                        <h2>{current.name}</h2>
                        <p>
                          {current.description || "No description provided."}
                        </p>
                      </div>
                      <div className="detail-actions">
                        <button
                          type="button"
                          className="button secondary"
                          disabled={busy}
                          onClick={() => openEditBuilder(current)}
                        >
                          Edit
                        </button>
                        {confirmDeleteId === current.id ? (
                          <>
                            <button
                              type="button"
                              className="button danger-btn"
                              disabled={busy || isLatestActive}
                              onClick={() => deletePipeline(current.id)}
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={busy || isLatestActive}
                            title={
                              isLatestActive
                                ? "Wait for the active execution to finish before deleting."
                                : "Delete pipeline"
                            }
                            onClick={() => setConfirmDeleteId(current.id)}
                          >
                            Delete
                          </button>
                        )}
                        <button
                          type="button"
                          className="button primary run-button"
                          disabled={busy || isLatestActive}
                          onClick={() => runPipeline(current.id)}
                        >
                          {isLatestActive ? "Running..." : "Run pipeline"}
                        </button>
                      </div>
                    </div>
                    <div className="detail-meta">
                      <span>{current.tasks.length} tasks</span>
                      <span>·</span>
                      <span>Updated {formatTime(current.updatedAt)}</span>
                      {pipelineExecutions.length > 0 && (
                        <>
                          <span>·</span>
                          <span>{pipelineExecutions.length} recorded runs</span>
                        </>
                      )}
                    </div>

                    <div className="definition-box">
                      <div className="section-subhead">
                        <div>
                          <h3>Task dependency graph</h3>
                          <p>
                            {execution
                              ? "Live stage layout synced with the selected execution. Click a task to highlight details."
                              : "Tasks grouped by parallel execution stage."}
                          </p>
                        </div>
                      </div>
                      <DagGraph
                        tasks={current.tasks}
                        executionTasks={execution?.tasks}
                        highlightedTaskId={highlightedTaskId}
                        onSelectTask={handleDagSelectTask}
                      />
                    </div>

                    <ExecutionPanel
                      execution={execution}
                      latestExecution={latestExecution}
                      pipelineExecutions={pipelineExecutions}
                      highlightedTaskId={highlightedTaskId}
                      busy={busy}
                      onSelectExecution={setSelectedExecutionId}
                      onCancelExecution={cancelActiveExecution}
                    />
                  </>
                )}
              </div>
            </div>
          </section>
        )}
        <footer>
          FlowPilot <span>·</span> Local workflow orchestration
        </footer>
      </main>
    </div>
  );
}
