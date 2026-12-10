export type TaskStatus = "pending" | "running" | "succeeded" | "failed" | "skipped";
export type TaskDefinition = {
  id: string; name: string; dependsOn: string[]; durationMs: number; shouldFail?: boolean;
};
export type Pipeline = {
  id: string; name: string; description: string; tasks: TaskDefinition[];
  createdAt: string; updatedAt: string; latestExecution?: Execution | null;
};
export type ExecutionTask = TaskDefinition & {
  status: TaskStatus; startedAt: string | null; completedAt: string | null;
  duration: number | null; error: string | null;
};
export type Execution = {
  id: string; pipelineId: string; pipelineName: string; status: string;
  createdAt: string; updatedAt?: string; startedAt: string | null; completedAt: string | null;
  tasks: ExecutionTask[];
};
