import type { TaskDefinition, TaskStatus } from "./types";

export type DagNode = {
  id: string;
  name: string;
  dependsOn: string[];
  stage: number;
  lane: number;
  x: number;
  y: number;
  status?: TaskStatus;
  duration?: number | null;
};

export type DagEdge = {
  from: string;
  to: string;
  path: string;
  status?: TaskStatus;
};

export type DagLayout = {
  nodes: DagNode[];
  edges: DagEdge[];
  width: number;
  height: number;
  stageCount: number;
};

const NODE_WIDTH = 176;
const NODE_HEIGHT = 66;
const STAGE_GAP = 64;
const LANE_GAP = 18;
const PADDING_X = 20;
const PADDING_Y = 20;

export function buildDagLayout(
  tasks: TaskDefinition[],
  statusById?: Map<string, { status: TaskStatus; duration: number | null }>,
): DagLayout {
  if (!tasks.length) {
    return { nodes: [], edges: [], width: 320, height: 120, stageCount: 0 };
  }

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();

  const getStage = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);

    const task = byId.get(id);
    let maxParent = -1;
    if (task) {
      for (const dep of task.dependsOn) {
        if (byId.has(dep)) {
          maxParent = Math.max(maxParent, getStage(dep));
        }
      }
    }

    visiting.delete(id);
    const stage = maxParent + 1;
    memo.set(id, stage);
    return stage;
  };

  const stages = new Map<number, TaskDefinition[]>();
  let maxStage = 0;

  for (const task of tasks) {
    const stage = getStage(task.id);
    maxStage = Math.max(maxStage, stage);
    const list = stages.get(stage) || [];
    list.push(task);
    stages.set(stage, list);
  }

  let maxLanes = 1;
  const nodes: DagNode[] = [];
  const nodeById = new Map<string, DagNode>();

  for (let stage = 0; stage <= maxStage; stage++) {
    const laneTasks = stages.get(stage) || [];
    maxLanes = Math.max(maxLanes, laneTasks.length);
  }

  const totalHeight =
    PADDING_Y * 2 + maxLanes * NODE_HEIGHT + Math.max(0, maxLanes - 1) * LANE_GAP;

  for (let stage = 0; stage <= maxStage; stage++) {
    const laneTasks = stages.get(stage) || [];
    const colHeight =
      laneTasks.length * NODE_HEIGHT + Math.max(0, laneTasks.length - 1) * LANE_GAP;
    const offsetY = Math.round((totalHeight - colHeight) / 2);

    laneTasks.forEach((task, lane) => {
      const x = PADDING_X + stage * (NODE_WIDTH + STAGE_GAP);
      const y = offsetY + lane * (NODE_HEIGHT + LANE_GAP);
      const live = statusById?.get(task.id);

      const node: DagNode = {
        id: task.id,
        name: task.name,
        dependsOn: task.dependsOn,
        stage,
        lane,
        x,
        y,
        status: live?.status,
        duration: live?.duration ?? null,
      };
      nodes.push(node);
      nodeById.set(task.id, node);
    });
  }

  const edges: DagEdge[] = [];
  for (const task of tasks) {
    const target = nodeById.get(task.id);
    if (!target) continue;

    for (const depId of task.dependsOn) {
      const source = nodeById.get(depId);
      if (!source) continue;

      const x1 = source.x + NODE_WIDTH;
      const y1 = source.y + NODE_HEIGHT / 2;
      const x2 = target.x;
      const y2 = target.y + NODE_HEIGHT / 2;
      const dx = Math.max(28, Math.abs(x2 - x1) * 0.5);

      const path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      edges.push({
        from: depId,
        to: task.id,
        path,
        status: source.status,
      });
    }
  }

  const stageCount = maxStage + 1;
  const width =
    PADDING_X * 2 + stageCount * NODE_WIDTH + Math.max(0, stageCount - 1) * STAGE_GAP;

  return {
    nodes,
    edges,
    width,
    height: totalHeight,
    stageCount,
  };
}

export const DAG_NODE_WIDTH = NODE_WIDTH;
export const DAG_NODE_HEIGHT = NODE_HEIGHT;
