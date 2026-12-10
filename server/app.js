import express from "express";
import cors from "cors";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { randomUUID } from "node:crypto";
import { getState, saveState } from "./store.js";
import { validatePipeline } from "./graph.js";
import {
  cancelExecution,
  createExecution,
  getEngineStats,
  hasActiveExecution,
  recoverExecutions
} from "./engine.js";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(dirname, "..", "dist");

function normalizeTasks(tasks) {
  return tasks.map(task => ({
    id: task.id.trim(),
    name: task.name.trim(),
    dependsOn: (task.dependsOn || []).map(dep => dep.trim()),
    durationMs: Number(task.durationMs ?? 1200),
    shouldFail: Boolean(task.shouldFail)
  }));
}

export function createAppServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });

  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Invalid JSON payload." });
    }
    return next(err);
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.floor(process.uptime()),
      ...getEngineStats()
    });
  });

  app.get("/api/pipelines", (_req, res) => {
    const { pipelines, executions } = getState();
    const latestByPipeline = new Map();

    // Executions are newest-first, so the first one per pipeline is the latest.
    for (const execution of executions) {
      if (!latestByPipeline.has(execution.pipelineId)) {
        latestByPipeline.set(execution.pipelineId, execution);
      }
    }

    res.json(pipelines.map(pipeline => ({
      ...pipeline,
      latestExecution: latestByPipeline.get(pipeline.id) || null
    })));
  });

  app.post("/api/pipelines", (req, res) => {
    const errors = validatePipeline(req.body);
    if (errors.length) return res.status(400).json({ errors });

    const now = new Date().toISOString();
    const pipeline = {
      id: randomUUID(),
      name: req.body.name.trim(),
      description: typeof req.body.description === "string" ? req.body.description.trim() : "",
      tasks: normalizeTasks(req.body.tasks),
      createdAt: now,
      updatedAt: now
    };
    getState().pipelines.unshift(pipeline);
    saveState();
    io.emit("pipelines:update", pipeline);
    res.status(201).json(pipeline);
  });

  app.put("/api/pipelines/:id", (req, res) => {
    const errors = validatePipeline(req.body);
    if (errors.length) return res.status(400).json({ errors });

    const pipeline = getState().pipelines.find(item => item.id === req.params.id);
    if (!pipeline) return res.status(404).json({ error: "Pipeline not found." });

    Object.assign(pipeline, {
      name: req.body.name.trim(),
      description: typeof req.body.description === "string" ? req.body.description.trim() : "",
      tasks: normalizeTasks(req.body.tasks),
      updatedAt: new Date().toISOString()
    });
    saveState();
    io.emit("pipelines:update", pipeline);
    res.json(pipeline);
  });

  app.delete("/api/pipelines/:id", (req, res) => {
    const state = getState();
    const index = state.pipelines.findIndex(item => item.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: "Pipeline not found." });

    if (hasActiveExecution(req.params.id)) {
      return res.status(409).json({ error: "Cannot delete a pipeline while an execution is active." });
    }

    const [removed] = state.pipelines.splice(index, 1);
    state.executions = state.executions.filter(item => item.pipelineId !== removed.id);
    saveState();
    io.emit("pipelines:delete", { id: removed.id });
    res.status(204).end();
  });

  app.get("/api/pipelines/:id", (req, res) => {
    const pipeline = getState().pipelines.find(item => item.id === req.params.id);
    if (!pipeline) return res.status(404).json({ error: "Pipeline not found." });
    res.json(pipeline);
  });

  app.post("/api/pipelines/:id/execute", (req, res) => {
    const pipeline = getState().pipelines.find(item => item.id === req.params.id);
    if (!pipeline) return res.status(404).json({ error: "Pipeline not found." });

    const errors = validatePipeline(pipeline);
    if (errors.length) return res.status(400).json({ errors });

    if (hasActiveExecution(pipeline.id)) {
      return res.status(409).json({ error: "This pipeline already has an active execution." });
    }

    res.status(202).json(createExecution(pipeline, io));
  });

  app.post("/api/executions/:id/cancel", (req, res) => {
    const existing = getState().executions.find(item => item.id === req.params.id);
    if (!existing) return res.status(404).json({ error: "Execution not found." });

    const cancelled = cancelExecution(req.params.id, io);
    if (!cancelled) {
      return res.status(409).json({ error: "Execution is already finished." });
    }
    res.json(cancelled);
  });

  app.get("/api/executions/:id", (req, res) => {
    const execution = getState().executions.find(item => item.id === req.params.id);
    if (!execution) return res.status(404).json({ error: "Execution not found." });
    res.json(execution);
  });

  app.get("/api/pipelines/:id/executions", (req, res) => {
    const pipeline = getState().pipelines.find(item => item.id === req.params.id);
    if (!pipeline) return res.status(404).json({ error: "Pipeline not found." });
    res.json(getState().executions.filter(item => item.pipelineId === req.params.id));
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  io.on("connection", socket => {
    socket.emit("connected", { ok: true });
  });

  const indexHtml = path.join(distDir, "index.html");
  if (fs.existsSync(indexHtml)) {
    app.use(
      "/assets",
      express.static(path.join(distDir, "assets"), {
        maxAge: "1y",
        immutable: true
      })
    );
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith("index.html")) {
            res.setHeader("Cache-Control", "no-cache");
          }
        }
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path.startsWith("/socket.io/")) {
        return next();
      }
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  app.use((err, _req, res, _next) => {
    console.error("Unhandled server error:", err);
    res.status(500).json({ error: "Internal server error." });
  });

  // Recover persisted runs before accepting new work.
  recoverExecutions(io);

  return { app, server, io };
}
