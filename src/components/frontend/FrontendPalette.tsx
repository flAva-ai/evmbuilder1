"use client";
import { FileText, PanelsTopLeft, Server, Puzzle, Anchor, Wrench, Braces } from "lucide-react";
import type { DragEvent, ReactNode } from "react";
import { useFrontendFlowStore } from "@/lib/frontend/store";
import { ACCENT } from "@/components/frontend/nodes/NodeShell";
import { DRAG_MIME } from "./FrontendCanvas";
import type { FrontendNodeType } from "@/types/frontend";

const ink = (c: string) => `color-mix(in srgb, ${c}, var(--text-primary) var(--ink-mix))`;

const GROUPS: { title: string; items: { type: FrontendNodeType; label: string; hint: string; icon: ReactNode }[] }[] = [
  {
    title: "Routes",
    items: [
      { type: "page", label: "Page", hint: "app/…/page.tsx", icon: <FileText size={15} /> },
      { type: "layout", label: "Layout", hint: "app/…/layout.tsx · metadata", icon: <PanelsTopLeft size={15} /> },
      { type: "api", label: "API route", hint: "app/api/…/route.ts", icon: <Server size={15} /> },
    ],
  },
  {
    title: "Building blocks",
    items: [
      { type: "component", label: "Component", hint: "Typed props, state, JSX", icon: <Puzzle size={15} /> },
      { type: "hook", label: "Hook", hint: "hooks/useThing.ts", icon: <Anchor size={15} /> },
      { type: "utility", label: "Utility", hint: "Typed function in lib/", icon: <Wrench size={15} /> },
      { type: "type", label: "Type", hint: "interface · alias · enum", icon: <Braces size={15} /> },
    ],
  },
];

export function FrontendPalette() {
  const addNode = useFrontendFlowStore((s) => s.addNode);
  const onDragStart = (e: DragEvent, type: FrontendNodeType) => {
    e.dataTransfer.setData(DRAG_MIME, type);
    e.dataTransfer.effectAllowed = "copy";
  };
  return (
    <aside className="lg:w-[208px] shrink-0 lg:border-r border-b lg:border-b-0 border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto lg:overflow-y-auto thin-scroll p-2 lg:p-3 flex lg:block gap-3" aria-label="Node palette">
      {GROUPS.map((g) => (
        <div key={g.title} className="lg:mb-4 shrink-0">
          <div className="text-[9.5px] uppercase tracking-wider text-[var(--text-tertiary)] mb-1.5 px-1">{g.title}</div>
          <div className="flex lg:block lg:space-y-1.5 gap-1.5">
            {g.items.map((it) => (
              <button
                key={it.type}
                type="button"
                draggable
                data-testid={`add-${it.type}`}
                onDragStart={(e) => onDragStart(e, it.type)}
                onClick={() => addNode(it.type)}
                className="lg:w-full flex items-center gap-2.5 text-left rounded-lg shrink-0 border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-2 hover:border-[var(--border-strong)] transition-colors"
              >
                <span className="flex items-center justify-center w-7 h-7 rounded-md shrink-0" style={{ background: `${ACCENT[it.type]}1a`, color: ink(ACCENT[it.type]) }}>
                  {it.icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-[var(--text-primary)] leading-tight">{it.label}</span>
                  <span className="hidden lg:block text-[10px] text-[var(--text-tertiary)] truncate">{it.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="hidden lg:block text-[10px] leading-snug text-[var(--text-tertiary)] px-1">
        Click or drag to add. Connect right handle → left handle: the first node imports the second.
      </p>
    </aside>
  );
}
