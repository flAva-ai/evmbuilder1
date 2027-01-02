"use client";
import { useFrontendFlowStore } from "@/lib/frontend/store";
import type { FrontendNodeData } from "@/types/frontend";
import { useShallow } from "zustand/react/shallow";

/** Returns an updater for one node plus the names of every Type node (type suggestions). */
export function useNode<T extends FrontendNodeData>(id: string) {
  const updateNode = useFrontendFlowStore((s) => s.updateNode);
  const typeNames = useFrontendFlowStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "type").map((n) => String((n.data as { name?: string }).name ?? "")).filter(Boolean))
  );
  const update = (patch: Partial<T>) => updateNode(id, patch as Partial<FrontendNodeData>);
  return { update, typeNames };
}
