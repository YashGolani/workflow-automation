import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.FLOWPILOT_DATA_DIR
  ? path.resolve(process.env.FLOWPILOT_DATA_DIR)
  : path.join(dirname, "..", "data");
const dataFile = path.join(dataDir, "store.json");
const MAX_STORED_EXECUTIONS = 200;

const initial = {
  pipelines: [
    {
      id: "demo-pipeline",
      name: "Daily data processing",
      description: "A sample workflow showing parallel and dependent tasks.",
      tasks: [
        { id: "fetch-users", name: "Fetch users", dependsOn: [], durationMs: 1800 },
        { id: "fetch-orders", name: "Fetch orders", dependsOn: [], durationMs: 2400 },
        { id: "normalize-users", name: "Normalize users", dependsOn: ["fetch-users"], durationMs: 1500 },
        { id: "normalize-orders", name: "Normalize orders", dependsOn: ["fetch-orders"], durationMs: 1700 },
        { id: "build-report", name: "Build report", dependsOn: ["normalize-users", "normalize-orders"], durationMs: 2000 }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ],
  executions: []
};

fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(dataFile)) {
  fs.writeFileSync(dataFile, JSON.stringify(initial, null, 2));
}

let state;
try {
  const parsed = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  state = {
    pipelines: Array.isArray(parsed?.pipelines) ? parsed.pipelines : structuredClone(initial.pipelines),
    executions: Array.isArray(parsed?.executions) ? parsed.executions : []
  };
} catch {
  state = structuredClone(initial);
  fs.writeFileSync(dataFile, JSON.stringify(state, null, 2));
}

function pruneTerminalExecutions() {
  if (state.executions.length <= MAX_STORED_EXECUTIONS) return;

  const active = [];
  const terminal = [];
  for (const execution of state.executions) {
    if (execution.status === "queued" || execution.status === "running") {
      active.push(execution);
    } else {
      terminal.push(execution);
    }
  }

  const remainingCapacity = Math.max(0, MAX_STORED_EXECUTIONS - active.length);
  if (terminal.length > remainingCapacity) {
    const keptTerminal = terminal.slice(0, remainingCapacity);
    const keptIds = new Set([...active, ...keptTerminal].map(item => item.id));
    state.executions = state.executions.filter(item => keptIds.has(item.id));
  }
}

export function getState() {
  return state;
}

export function saveState() {
  pruneTerminalExecutions();
  const temp = `${dataFile}.${process.pid}.tmp`;
  const payload = JSON.stringify(state, null, 2);
  fs.writeFileSync(temp, payload);
  try {
    fs.renameSync(temp, dataFile);
  } catch (err) {
    // Windows file watchers or indexers can briefly lock the target file.
    if (err && (err.code === "EPERM" || err.code === "EBUSY")) {
      fs.writeFileSync(dataFile, payload);
      fs.rmSync(temp, { force: true });
    } else {
      fs.rmSync(temp, { force: true });
      throw err;
    }
  }
}
