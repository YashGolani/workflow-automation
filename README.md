# FlowPilot - Local Workflow Automation

A local workflow orchestrator. Define a directed acyclic graph (DAG) of tasks, execute independent tasks concurrently, respect dependencies, inspect task timing and errors, and receive live updates over Socket.IO.

## Requirements

- Node.js 18.18 or newer
- npm

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. The Express API and Socket.IO server run on http://localhost:4000.

Run automated validation tests with:

```bash
npm test
```

## Features

- Create pipelines with task IDs, names, durations, and dependencies.
- Validate missing dependencies, duplicate IDs, duplicate dependencies, self-dependencies, and cycles.
- Execute up to four tasks concurrently across the local process.
- Start a task only after all its dependencies succeed.
- Skip dependent tasks when a prerequisite fails while allowing independent branches to continue.
- Stream execution state changes through Socket.IO.
- Inspect task states, timestamps, duration, and failure details.
- Recover interrupted executions after a server restart by marking interrupted running tasks as failed and continuing independent work.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/pipelines` | List pipelines and latest execution |
| POST | `/api/pipelines` | Create a pipeline |
| GET | `/api/pipelines/:id` | Get pipeline details |
| PUT | `/api/pipelines/:id` | Update a pipeline |
| DELETE | `/api/pipelines/:id` | Delete a pipeline (when idle) |
| POST | `/api/pipelines/:id/execute` | Queue a pipeline execution |
| POST | `/api/executions/:id/cancel` | Cancel an active execution |
| GET | `/api/executions/:id` | Inspect an execution |
| GET | `/api/pipelines/:id/executions` | List executions for a pipeline |

## Execution behavior

- Clicking Run pipeline makes one POST request.
- Task state changes are delivered over Socket.IO. They do not trigger pipeline list or execution detail requests.
- Pipeline create/update events include the changed pipeline record and are merged locally.
- The server prevents a second active execution of the same pipeline.
- A global concurrency limit of four tasks applies across all active pipeline executions.

## Limitations

- Tasks currently simulate work using timers. Replace the task timer in `server/engine.js` with real task handlers for production use.
- JSON file persistence is intended for a single local process, not multiple server instances.
- The local executor cannot guarantee exactly-once side effects for real tasks. Production task handlers should be idempotent and use durable queue/lease semantics.
