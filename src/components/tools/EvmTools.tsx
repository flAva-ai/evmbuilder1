"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import { useState } from "react";
import { EvmDocs } from "./EvmDocs";
import { EvmGas } from "./EvmGas";
import { Monitor } from "./Monitor";
import { useInteractStore } from "@/lib/evm/interact-store";
import { EvmApprovals } from "./EvmApprovals";
import { EvmMultisend } from "./EvmMultisend";
import { EvmMultichain } from "./EvmMultichain";
import { EvmSafe } from "./EvmSafe";
import { EvmStorage } from "./EvmStorage";
import { EvmTests } from "./EvmTests";
import { EvmDapp, EvmGithub } from "./EvmShip";
import { EvmLaunchers } from "./EvmLaunchers";
import { EvmToken } from "./EvmToken";
import { EvmUpgrade } from "./EvmUpgrade";
import { EvmVerify } from "./EvmVerify";
import { peekToolsNotice, peekToolsWhere } from "@/lib/evm/tools-notice";
import { Note, SubTabs } from "./parts";

type Id = "tests" | "docs" | "gas" | "verify" | "multichain" | "safe" | "monitor" | "upgrade" | "storage" | "token" | "launchers" | "multisend" | "approvals" | "dapp" | "github";
const TABS: { id: Id; label: string }[] = [
  { id: "tests", label: "Tests" },
  { id: "docs", label: "Docs" },
  { id: "gas", label: "Gas and size" },
  { id: "verify", label: "Verify" },
  { id: "multichain", label: "Multi-chain" },
  { id: "safe", label: "Safe handoff" },
  { id: "monitor", label: "Monitor" },
  { id: "upgrade", label: "Upgrade" },
  { id: "storage", label: "Storage layout" },
  { id: "token", label: "Token launcher" },
  { id: "launchers", label: "NFT, vesting, airdrop" },
  { id: "multisend", label: "Multisend" },
  { id: "approvals", label: "Approvals" },
  { id: "dapp", label: "dApp front end" },
  { id: "github", label: "GitHub" },
];

/** `blocked` is why the other tools can't run (errors or no contract yet); the token launcher still works. */
export function EvmTools({ code, contractName, blocked }: { code: string; contractName: string; blocked?: string }) {
  const deployedAddress = useInteractStore((s) => s.address);
  const [tab, setTab] = useState<Id>(() => (peekToolsNotice() ? (peekToolsWhere().split(":")[0] as Id) : blocked ? "token" : "tests"));
  const tabs = blocked ? TABS.filter((t) => t.id === "token" || t.id === "launchers" || t.id === "multisend" || t.id === "approvals") : TABS;
  return (
    <div className="space-y-4" data-testid="evm-tools">
      {blocked && <Note testid="tools-blocked">{blocked} The other tools need a contract that compiles.</Note>}
      <SubTabs tabs={tabs} value={blocked && tab !== "launchers" && tab !== "multisend" && tab !== "approvals" ? "token" : tab} onChange={setTab} />
      {tab === "tests" && <EvmTests code={code} contractName={contractName} />}
      {tab === "docs" && <EvmDocs code={code} contractName={contractName} />}
      {tab === "gas" && <EvmGas code={code} contractName={contractName} />}
      {tab === "multichain" && <EvmMultichain code={code} contractName={contractName} />}
      {tab === "safe" && <EvmSafe />}
      {tab === "monitor" && <Monitor family="evm" defaultTarget={deployedAddress ?? ""} />}
      {tab === "storage" && <EvmStorage code={code} contractName={contractName} />}
      {tab === "upgrade" && <EvmUpgrade code={code} contractName={contractName} />}
      {tab === "token" && <EvmToken />}
      {tab === "launchers" && <EvmLaunchers />}
      {tab === "multisend" && <EvmMultisend />}
      {tab === "approvals" && <EvmApprovals />}
      {tab === "dapp" && <EvmDapp code={code} contractName={contractName} />}
      {tab === "github" && <EvmGithub code={code} contractName={contractName} />}
      {tab === "verify" && <EvmVerify code={code} contractName={contractName} />}
      {/* Only on tabs that never ask for a signature. */}
      {!blocked && ["tests", "docs", "gas", "storage", "dapp", "github", "verify"].includes(tab) && <AdSlot placement="after-action" afterAction />}
    </div>
  );
}
