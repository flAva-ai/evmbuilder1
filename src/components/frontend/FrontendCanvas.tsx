"use client";
import { useCallback, useEffect, useRef, type DragEvent } from "react";
import ReactFlow, {
  Background, Controls, MiniMap, BackgroundVariant, useReactFlow,
  type Connection, type EdgeChange, type NodeChange,
  addEdge, applyNodeChanges, applyEdgeChanges,
} from "reactflow";
import { Sparkles } from "lucide-react";

import { useFrontendFlowStore, loadSavedFlow, saveFlow } from "@/lib/frontend/store";
import { canConnect } from "@/lib/frontend/compiler";
import { ACCENT } from "./nodes/NodeShell";
import { PageNode } from "./nodes/PageNode";
import { LayoutNode } from "./nodes/LayoutNode";
import { ComponentNode } from "./nodes/ComponentNode";
import { HookNode } from "./nodes/HookNode";
import { UtilityNode } from "./nodes/UtilityNode";
import { TypeNode } from "./nodes/TypeNode";
import { ApiNode } from "./nodes/ApiNode";
import type { FlowNode, FlowEdge, FrontendNodeType } from "@/types/frontend";

const NODE_TYPES = {
  page: PageNode, layout: LayoutNode, component: ComponentNode,
  hook: HookNode, utility: UtilityNode, type: TypeNode, api: ApiNode,
};

export const DRAG_MIME = "application/x-ffb-node";

export function FrontendCanvas({ hidden = false }: { hidden?: boolean }) {
  const nodes = useFrontendFlowStore((s) => s.nodes);
  const edges = useFrontendFlowStore((s) => s.edges);
  const setNodes = useFrontendFlowStore((s) => s.setNodes);
  const setEdges = useFrontendFlowStore((s) => s.setEdges);
  const addNode = useFrontendFlowStore((s) => s.addNode);
  const loadStarter = useFrontendFlowStore((s) => s.loadStarter);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const hydrated = useRef(false);

  // Restore the last canvas once, then autosave every change.
  useEffect(() => {
    const saved = loadSavedFlow();
    if (saved && saved.nodes.length) {
      setNodes(saved.nodes);
      setEdges(saved.edges);
      setTimeout(() => fitView({ padding: 0.2 }), 50);
    }
    hydrated.current = true;
  }, [setNodes, setEdges, fitView]);
  useEffect(() => {
    if (!hydrated.current) return;
    const t = setTimeout(() => saveFlow(nodes, edges), 300);
    return () => clearTimeout(t);
  }, [nodes, edges]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setNodes(applyNodeChanges(changes, nodes as Parameters<typeof applyNodeChanges>[1]) as FlowNode[]),
    [nodes, setNodes]
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => setEdges(applyEdgeChanges(changes, edges) as FlowEdge[]),
    [edges, setEdges]
  );
  const isValid = useCallback(
    (c: Connection | FlowEdge) => {
      const from = nodes.find((n) => n.id === c.source);
      const to = nodes.find((n) => n.id === c.target);
      return !!from && !!to && from.id !== to.id && canConnect(from.type, to.type);
    },
    [nodes]
  );
  const onConnect = useCallback(
    (c: Connection) => {
      if (!isValid(c)) return;
      setEdges(addEdge({ ...c, type: "default" }, edges) as FlowEdge[]);
    },
    [edges, setEdges, isValid]
  );

  const onDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes(DRAG_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
  };
  const onDrop = (e: DragEvent) => {
    const type = e.dataTransfer.getData(DRAG_MIME) as FrontendNodeType;
    if (!type) return;
    e.preventDefault();
    addNode(type, screenToFlowPosition({ x: e.clientX - 120, y: e.clientY - 20 }));
  };

  return (
    <div className={`${hidden ? "hidden lg:block" : ""} flex-1 relative min-h-0`} onDragOver={onDragOver} onDrop={onDrop} data-testid="canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValid}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.2}
        maxZoom={1.5}
        deleteKeyCode={["Backspace", "Delete"]}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--border-hairline)" />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeColor={(n) => ACCENT[n.type ?? ""] ?? "#6b7280"} maskColor="var(--minimap-mask)" />
      </ReactFlow>

      {nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center max-w-xs pointer-events-auto">
            <p className="text-sm font-medium text-[var(--text-primary)]">Canvas is empty</p>
            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-3">
              Click or drag a node from the left. Draw a line from one node&apos;s right handle to another&apos;s left handle to make it import that file.
            </p>
            <button
              type="button"
              data-testid="load-starter"
              onClick={() => { loadStarter(); setTimeout(() => fitView({ padding: 0.2 }), 50); }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent-brand)] text-white hover:opacity-90"
            >
              <Sparkles size={13} /> Start from an example
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
