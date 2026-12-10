# FlowPilot - Local Workflow Automation

FlowPilot is a local workflow orchestration system that allows users to define, execute, and monitor task pipelines represented as Directed Acyclic Graphs (DAGs).

Tasks can execute concurrently when independent, while dependencies determine execution order. The system handles task failures, manages execution concurrency, and provides real-time status updates through Socket.IO.

## 1. Getting Started

### Prerequisites

- Node.js 18.18 or newer
- npm

### Installation

Clone the repository:

```bash
git clone https://github.com/YashGolani/workflow-automation.git
cd workflow-automation
```

Install dependencies:

```bash
npm install
```

### Run the application

Start the frontend and backend together:

```bash
npm run dev
```

Open the application:

- Frontend: http://localhost:5173
- Backend API: http://localhost:4000

### Run tests

```bash
npm test
```

### Production build

```bash
npm run build
```

## 2. How It Works

A pipeline is represented as a directed acyclic graph. Each node represents a task, and each directed edge represents a dependency.

The execution engine:

1. Validates the pipeline before execution.
2. Identifies tasks whose dependencies have completed successfully.
3. Schedules eligible tasks while respecting the global concurrency limit.
4. Updates task states as execution progresses.
5. Marks dependent tasks as skipped when a prerequisite fails.
6. Allows independent branches to continue executing.
7. Broadcasts execution updates to connected clients through Socket.IO.

## 3. Engineering Trade-offs

### DAG-based execution

**Decision:** Represent pipelines as directed acyclic graphs.

**Reasoning:** A DAG naturally models task dependencies and allows independent tasks to run in parallel without requiring a fixed sequential execution order.

**Trade-off:** Graph validation and dependency tracking introduce additional complexity compared with a simple sequential task runner.

### Global concurrency limit

**Decision:** Limit execution to four concurrent tasks across the local process.

**Reasoning:** Prevents multiple pipelines from starting an unlimited number of tasks simultaneously and provides predictable resource usage.

**Trade-off:** Tasks may wait even when their individual pipelines have available work. The limit is also scoped to one server process.

### Socket.IO for real-time updates

**Decision:** Use Socket.IO instead of periodically polling the API.

**Reasoning:** Task state changes can be pushed to connected clients as they occur, reducing unnecessary API requests and improving UI responsiveness.

**Trade-off:** Requires a persistent connection and additional connection lifecycle handling, including reconnection and state synchronization.

### JSON file persistence

**Decision:** Use local JSON file storage instead of introducing an external database.

**Reasoning:** Keeps the project easy to install and run locally without additional infrastructure.

**Trade-off:** JSON file persistence is suitable for a single-process demonstration but does not provide transactional guarantees or safe multi-instance coordination.

### Failure handling

**Decision:** Skip tasks whose dependencies have failed, while continuing independent branches.

**Reasoning:** A failure in one branch should not unnecessarily prevent unrelated work from completing.

**Trade-off:** The execution engine must track task states and dependency outcomes carefully to determine which tasks remain eligible to run.

### Simulated task execution

**Decision:** Use timer-based task execution for the current implementation.

**Reasoning:** Allows the scheduling engine, concurrency behavior, dependency resolution, and failure scenarios to be demonstrated without requiring external services or infrastructure.

**Trade-off:** The current implementation demonstrates orchestration behavior rather than executing real-world jobs. Real task handlers would require additional execution isolation, timeout handling, retries, and security controls.

## 4. Failure and Recovery Behavior

- Invalid DAG definitions are rejected before execution.
- Tasks start only after all dependencies succeed.
- Failed prerequisites cause dependent tasks to be skipped.
- Independent branches continue where possible.
- Active executions can be cancelled.
- Interrupted running tasks are marked as failed after a server restart, and eligible independent work can continue.

## 5. API Overview

| Method | Endpoint                        | Description              |
| ------ | ------------------------------- | ------------------------ |
| GET    | `/api/pipelines`                | List pipelines           |
| POST   | `/api/pipelines`                | Create a pipeline        |
| GET    | `/api/pipelines/:id`            | Get pipeline details     |
| PUT    | `/api/pipelines/:id`            | Update a pipeline        |
| DELETE | `/api/pipelines/:id`            | Delete an idle pipeline  |
| POST   | `/api/pipelines/:id/execute`    | Execute a pipeline       |
| GET    | `/api/executions/:id`           | Get execution details    |
| POST   | `/api/executions/:id/cancel`    | Cancel an execution      |
| GET    | `/api/pipelines/:id/executions` | List pipeline executions |

## 6. Current Limitations

- Task execution is simulated using timers.
- JSON persistence is intended for a single local process.
- Exactly-once execution of external side effects is not guaranteed.
- The concurrency limit applies to one running server instance.

### Potential Production Improvements

- Introduce a transactional database for durable state management.
- Use a distributed queue and worker architecture for multi-instance execution.
- Implement retries, task timeouts, and configurable execution policies.
- Isolate real task handlers and restrict their permissions.
- Add authentication, structured logging, and execution metrics.

## 7. Project Scope

FlowPilot focuses on demonstrating dependency-aware scheduling, parallel task execution, concurrency management, failure handling, persistence, and real-time execution monitoring in a locally runnable application.
