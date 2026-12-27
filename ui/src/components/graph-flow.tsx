import { useEffect, useMemo } from "react";
import { Background, Handle, Position, ReactFlow, useNodesState, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { canWire, layout, statusOf, type NodeStatus } from "@/lib/graph-layout";
import { cn } from "@/lib/utils";
import type { RecipeGraph, RecipeNode, RecipeOp } from "@/lib/recipe-types";
import type { StageView } from "@/lib/types";

/**
 * Every step and every wire (ADR 0045), behind "show all steps": where a wire is drawn or cut.
 * The simple line of steps (`step-list.tsx`) is what a person sees first.
 */
const RING: Record<NodeStatus, string> = {
  off: "border-dashed border-border opacity-45",
  pending: "border-border",
  running: "border-primary shadow-[0_0_0_3px] shadow-primary/25",
  done: "border-success/70",
  reused: "border-success/40",
  failed: "border-destructive",
  skipped: "border-border opacity-60",
};
type StageData = { node: RecipeNode; stage: StageView | undefined; open: boolean };

function StageNode({ data }: NodeProps<Node<StageData>>) {
  const { node, stage, open } = data;
  const status = statusOf(node, stage);
  return (
    <div data-node={node.id} data-status={status}
         className={cn("h-full w-full rounded-lg border bg-card px-2.5 py-1.5 text-left", RING[status], open && "ring-1 ring-primary")}>
      <Handle type="target" position={Position.Top} />
      <p className="flex items-center justify-between text-xs font-medium">
        {node.id}
        <span className="text-[10px] font-normal text-muted-foreground">
          {status === "running" && stage !== undefined ? `${stage.completed}/${stage.units}` : status === "pending" ? "" : status}
        </span>
      </p>
      <p className="mono truncate text-[10px] text-muted-foreground">{node.pure ? "the studio" : node.tools[0] ?? "off"}</p>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const NODE_TYPES = { stage: StageNode };

export function GraphFlow({ graph, stages, open, onOpen, onOps }: {
  graph: RecipeGraph; stages: Map<string, StageView>; open: string | undefined;
  onOpen: (id: string | undefined) => void; onOps: (ops: RecipeOp[]) => void;
}) {
  const built = useMemo((): Node<StageData>[] => {
    const at = layout(graph);
    return graph.nodes.map((node) => ({
      id: node.id, type: "stage", position: at.get(node.id) ?? { x: 0, y: 0 }, width: 190, height: 52,
      data: { node, stage: stages.get(node.id), open: open === node.id },
    }));
  }, [graph, stages, open]);
  // React Flow keeps the nodes: it measures each one's handles, and a wire is only drawn between
  // measured handles. Handing it fresh objects on every change dropped the measurements, and the wires with them.
  const [nodes, setNodes, onNodesChange] = useNodesState(built);
  useEffect(() => setNodes((was) => built.map((n) => ({ ...was.find((w) => w.id === n.id), ...n }))), [built, setNodes]);
  const edges = useMemo((): Edge[] => graph.wires.map((w) => ({
    id: `${w.from}>${w.to}`, source: w.from, target: w.to, deletable: w.optional,
    animated: stages.get(w.to)?.status === "running",
    ...(w.optional ? { style: { strokeDasharray: "4 3" } } : {}),
  })), [graph, stages]);
  return (
    // Keyed by what runs: another recipe, or a node switched on, is fitted afresh (fitView only runs on mount).
    <ReactFlow
      key={`${graph.id}:${graph.nodes.filter((n) => n.on).map((n) => n.id).join()}`}
      nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={NODE_TYPES} className="dark"
      fitView fitViewOptions={{ nodes: graph.nodes.filter((n) => n.on), padding: 0.1, maxZoom: 1 }} minZoom={0.2}
      nodesDraggable={false} nodesConnectable elementsSelectable
      onNodeClick={(_, n) => onOpen(n.id)} onPaneClick={() => onOpen(undefined)}
      isValidConnection={(c) => canWire(graph, c.source, c.target)}
      onConnect={(c) => onOps([{ op: "wire", from: c.source, to: c.target }])}
      onEdgesDelete={(gone) => onOps(gone.slice(0, 3).map((e) => ({ op: "unwire" as const, from: e.source, to: e.target })))}
    >
      <Background />
    </ReactFlow>
  );
}
