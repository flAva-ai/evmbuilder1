"use client";

import { useEffect, useMemo, useState } from "react";
import { ReactFlowProvider } from "reactflow";
import { NodePalette } from "@/components/panels/NodePalette";
import { TopBar } from "@/components/panels/TopBar";
import { FlowCanvas } from "@/components/flow/FlowCanvas";
import { EmptyCanvasState } from "@/components/flow/EmptyCanvasState";
import { ViewTabs, type MainView } from "@/components/panels/ViewTabs";
import { CodeView } from "@/components/panels/CodeView";
import { AuthGate } from "@/components/auth/AuthGate";
import { EmailLinkHandler } from "@/components/auth/EmailLinkHandler";
import { QuotaNotice } from "@/components/auth/QuotaNotice";
import { ImportDialog } from "@/components/import/ImportDialog";
import { TourFromUrl, TourOverlay } from "@/components/tour/TourOverlay";
import { GuideBanner } from "@/components/guide/GuideBanner";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { useFlowStore } from "@/lib/flow-store";
import { useWalletFamily } from "@/lib/auth-store";
import { SolanaWorkspace } from "@/components/solana/SolanaWorkspace";
import { useDemoStore } from "@/lib/demo-store";
import { compileToSolidity } from "@/lib/compiler";

function Workspace() {
  const nodes = useFlowStore((s) => s.nodes);
  const edges = useFlowStore((s) => s.edges);
  const nodeCount = nodes.length;
  const hydrateDemo = useDemoStore((s) => s.hydrate);

  useEffect(() => {
    hydrateDemo();
  }, [hydrateDemo]);

  const [paletteMobileOpen, setPaletteMobileOpen] = useState(false);
  const [assistantMobileOpen, setAssistantMobileOpen] = useState(false);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [assistantCollapsed, setAssistantCollapsed] = useState(false);
  const [mainView, setMainView] = useState<MainView>("canvas");

  const hasCodeIssue = useMemo(
    () => nodeCount > 0 && compileToSolidity(nodes, edges).errors.length > 0,
    [nodes, edges, nodeCount]
  );

  return (
    <ReactFlowProvider>
      <div className="flex h-[100dvh] w-full overflow-hidden">
        <NodePalette
          mobileOpen={paletteMobileOpen}
          onCloseMobile={() => setPaletteMobileOpen(false)}
          collapsed={paletteCollapsed}
          onToggleCollapsed={() => setPaletteCollapsed((c) => !c)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <GuideBanner />
          <TopBar
            onOpenPalette={() => setPaletteMobileOpen(true)}
            onOpenAssistant={() => setAssistantMobileOpen(true)}
          />
          <ViewTabs value={mainView} onChange={setMainView} hasCodeIssue={hasCodeIssue} />

          <div className="relative flex-1 min-h-0" data-tour="canvas">
            {mainView === "canvas" ? (
              <>
                <FlowCanvas />
                {nodeCount === 0 && <EmptyCanvasState />}
              </>
            ) : (
              <CodeView />
            )}
          </div>
        </div>

        <AssistantPanel
          mobileOpen={assistantMobileOpen}
          onCloseMobile={() => setAssistantMobileOpen(false)}
          collapsed={assistantCollapsed}
          onToggleCollapsed={() => setAssistantCollapsed((c) => !c)}
        />
      </div>
      <ImportDialog onImported={() => setMainView("canvas")} />
    </ReactFlowProvider>
  );
}

function Builder() {
  return useWalletFamily() === "solana" ? <SolanaWorkspace /> : <Workspace />;
}

export default function Home() {
  return (
    <>
      <EmailLinkHandler />
      <TourFromUrl />
      <AuthGate>
        <Builder />
        <TourOverlay />
        <QuotaNotice />
      </AuthGate>
    </>
  );
}
