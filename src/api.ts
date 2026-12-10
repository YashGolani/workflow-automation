import type { Execution, Pipeline } from "./types";

let pipelinesRequest: Promise<Pipeline[]> | null = null;
const API_BASE_URL = import.meta.env.VITE_API_URL || "";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${url}`, {
    ...options,
    headers: {
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...options?.headers,
    },
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null
        ? payload.errors?.join("\n") || payload.error || "Request failed"
        : payload || "Request failed";
    throw new Error(message);
  }

  return payload as T;
}

function getPipelines(): Promise<Pipeline[]> {
  // React StrictMode may start the same mount effect twice in development.
  // Share the in-flight GET rather than sending duplicate requests.
  if (!pipelinesRequest) {
    pipelinesRequest = request<Pipeline[]>("/api/pipelines").finally(() => {
      pipelinesRequest = null;
    });
  }

  return pipelinesRequest;
}

export const api = {
  pipelines: getPipelines,
  pipeline: (id: string) => request<Pipeline>(`/api/pipelines/${id}`),
  createPipeline: (body: Partial<Pipeline>) =>
    request<Pipeline>("/api/pipelines", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePipeline: (id: string, body: Partial<Pipeline>) =>
    request<Pipeline>(`/api/pipelines/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deletePipeline: (id: string) =>
    request<void>(`/api/pipelines/${id}`, { method: "DELETE" }),
  execute: (id: string) =>
    request<Execution>(`/api/pipelines/${id}/execute`, { method: "POST" }),
  cancelExecution: (id: string) =>
    request<Execution>(`/api/executions/${id}/cancel`, { method: "POST" }),
  pipelineExecutions: (id: string) =>
    request<Execution[]>(`/api/pipelines/${id}/executions`),
  execution: (id: string) => request<Execution>(`/api/executions/${id}`),
};
