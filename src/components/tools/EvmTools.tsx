"use client";

import { useState } from "react";
import { EvmGas } from "./EvmGas";
import { Monitor } from "./Monitor";
import { useInteractStore } from "@/lib/evm/interact-store";
import { EvmMultichain } from "./EvmMultichain";
import { EvmSafe } from "./EvmSafe";
import { EvmTests } from "./EvmTests";
import { EvmDapp, EvmGithub } from "./EvmShip";
import { EvmToken } from "./EvmToken";
import { EvmUpgrade } from "./EvmUpgrade";
import { EvmVerify } from "./EvmVerify";
import { peekToolsNotice } from "@/lib/evm/tools-notice";
import { Note, SubTabs } from "./parts";

type Id = "tests" | "gas" | "verify" | "multichain" | "safe" | "monitor" | "upgrade" | "token" | "dapp" | "github";
const TABS: { id: Id; label: string }[] = [
  { id: "tests", label: "Tests" },
  { id: "gas", label: "Gas and size" },
  { id: "verify", label: "Verify" },
  { id: "multichain", label: "Multi-chain" },
  { id: "safe", label: "Safe handoff" },
  { id: "monitor", label: "Monitor" },
  { id: "upgrade", label: "Upgrade" },
  { id: "token", label: "Token launcher" },
  { id: "dapp", label: "dApp front end" },
  { id: "github", label: "GitHub" },
];

/** `blocked` is why the other tools can't run (errors or no contract yet); the token launcher still works. */
export function EvmTools({ code, contractName, blocked }: { code: string; contractName: string; blocked?: string }) {
  const deployedAddress = useInteractStore((s) => s.address);
  const [tab, setTab] = useState<Id>(blocked || peekToolsNotice() ? "token" : "tests");
  const tabs = blocked ? TABS.filter((t) => t.id === "token") : TABS;
  return (
    <div className="space-y-4" data-testid="evm-tools">
      {blocked && <Note testid="tools-blocked">{blocked} The other tools need a contract that compiles.</Note>}
      <SubTabs tabs={tabs} value={blocked ? "token" : tab} onChange={setTab} />
      {tab === "tests" && <EvmTests code={code} contractName={contractName} />}
      {tab === "gas" && <EvmGas code={code} contractName={contractName} />}
      {tab === "multichain" && <EvmMultichain code={code} contractName={contractName} />}
      {tab === "safe" && <EvmSafe />}
      {tab === "monitor" && <Monitor family="evm" defaultTarget={deployedAddress ?? ""} />}
      {tab === "upgrade" && <EvmUpgrade code={code} contractName={contractName} />}
      {tab === "token" && <EvmToken />}
      {tab === "dapp" && <EvmDapp code={code} contractName={contractName} />}
      {tab === "github" && <EvmGithub code={code} contractName={contractName} />}
      {tab === "verify" && <EvmVerify code={code} contractName={contractName} />}
    </div>
  );
}
