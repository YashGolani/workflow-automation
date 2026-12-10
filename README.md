# FlowPilot - Local Workflow Automation

FlowPilot is a local workflow orchestration system that allows users to define, execute, and monitor pipelines represented as Directed Acyclic Graphs (DAGs).

Each pipeline consists of tasks connected through dependencies. Independent tasks can execute concurrently, while dependent tasks are scheduled only after their prerequisites complete successfully.

The application provides a visual interface for creating pipelines, triggering executions, and monitoring task-level progress, execution timings, and failures in real time.

## Features

- **Pipeline management:** Create, view, update, and delete pipelines.
- **DAG validation:** Detect duplicate task IDs, missing dependencies, duplicate dependencies, self-dependencies, and circular dependencies.
- **Dependency-aware scheduling:** Execute tasks only after all their dependencies have completed successfully.
- **Parallel execution:** Run independent tasks concurrently, with a global limit of four active tasks across the local process.
- **Failure handling:** Mark dependent tasks as skipped when a prerequisite fails, while allowing independent branches to continue.
- **Execution cancellation:** Cancel active pipeline executions.
- **Live updates:** Receive task and execution state changes through Socket.IO without manually refreshing the UI.
- **Execution inspection:** View task status, start and completion timestamps, duration, and failure details.
- **Execution recovery:** Detect interrupted executions after a server restart and mark previously running tasks as failed, while allowing eligible independent work to continue.
- **Duplicate execution protection:** Prevent multiple active executions of the same pipeline.

## Architecture

The application consists of three main layers:

| Layer                       | Responsibility                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| React + TypeScript frontend | Pipeline creation, DAG visualization, execution controls, and status monitoring                |
| Express API + Socket.IO     | HTTP endpoints, execution requests, and real-time event delivery                               |
| Execution engine            | DAG scheduling, dependency resolution, concurrency control, cancellation, and failure handling |
| JSON persistence            | Stores pipeline definitions and execution state locally                                        |

### Execution lifecycle

1. The user creates a pipeline with tasks and dependencies.
2. The server validates the graph and rejects invalid DAG definitions.
3. The user triggers an execution from the UI.
4. The execution engine identifies tasks whose dependencies have succeeded.
5. Eligible tasks are scheduled subject to the global concurrency limit.
6. Task state changes are persisted and broadcast through Socket.IO.
7. Failed tasks cause their dependent tasks to be skipped, while independent branches continue.
8. The execution completes when all tasks reach a terminal state.

## Requirements

- Node.js 18.18 or newer
- npm

## Getting Started

Install dependencies:

```bash
npm install
```

Start the application:

```bash
npm run dev
```

Open the frontend at:

http://localhost:5173

The Express API and Socket.IO server run at:

http://localhost:4000

## Running Tests

Run the automated test suite:

```bash
npm test
```

The tests cover DAG validation, dependency scheduling, concurrency limits, failure handling, execution cancellation, recovery behavior, and API behavior.

## API Reference

| Method | Endpoint                        | Purpose                             |
| ------ | ------------------------------- | ----------------------------------- |
| GET    | `/api/pipelines`                | List pipelines and latest execution |
| POST   | `/api/pipelines`                | Create a pipeline                   |
| GET    | `/api/pipelines/:id`            | Get pipeline details                |
| PUT    | `/api/pipelines/:id`            | Update a pipeline                   |
| DELETE | `/api/pipelines/:id`            | Delete a pipeline when idle         |
| POST   | `/api/pipelines/:id/execute`    | Start a pipeline execution          |
| POST   | `/api/executions/:id/cancel`    | Cancel an active execution          |
| GET    | `/api/executions/:id`           | Inspect an execution                |
| GET    | `/api/pipelines/:id/executions` | List pipeline executions            |

## Engineering Decisions and Trade-offs

- **Global concurrency control:** A shared concurrency limit prevents active pipeline executions from overwhelming the local process.
- **Dependency-aware execution:** Tasks are scheduled based on graph readiness rather than sequential execution.
- **Socket.IO updates:** The frontend receives execution events instead of repeatedly polling the API.
- **JSON persistence:** Keeps the application self-contained and easy to run locally without requiring an external database.
- **Single-process design:** The persistence and scheduling model is intentionally scoped to one local server process.

## Limitations and Future Improvements

- Tasks currently simulate work using timers. The execution engine can be extended with real task handlers.
- JSON file persistence is intended for a single local process. A production deployment would benefit from a transactional database.
- Exactly-once side effects cannot be guaranteed for real task handlers. Production handlers should be idempotent and use durable queue and lease semantics.
- Production deployments would also require stronger execution isolation, authentication, and operational monitoring.

## Project Scope

FlowPilot is designed as a local demonstration of dependency-aware workflow orchestration, concurrent task scheduling, failure handling, persistence, and real-time execution monitoring.
