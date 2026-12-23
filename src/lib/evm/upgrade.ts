import { parse } from "@solidity-parser/parser";
import type { Abi } from "viem";

export const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" as const;
export const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103" as const;

export const UUPS_ABI = [
  { type: "function", name: "upgradeToAndCall", stateMutability: "payable", inputs: [{ name: "newImplementation", type: "address" }, { name: "data", type: "bytes" }], outputs: [] },
  { type: "function", name: "proxiableUUID", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "transferOwnership", stateMutability: "nonpayable", inputs: [{ name: "newOwner", type: "address" }], outputs: [] },
] as const satisfies Abi;

export const PROXY_ADMIN_ABI = [
  { type: "function", name: "upgradeAndCall", stateMutability: "payable", inputs: [{ name: "proxy", type: "address" }, { name: "implementation", type: "address" }, { name: "data", type: "bytes" }], outputs: [] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "transferOwnership", stateMutability: "nonpayable", inputs: [{ name: "newOwner", type: "address" }], outputs: [] },
] as const satisfies Abi;

export type ProxyKind = "uups" | "transparent" | "none";

/** Reads the last 20 bytes of a 32-byte storage word as an address ("" if zero). */
export function slotAddress(word: string | undefined | null): string {
  if (!word) return "";
  const hex = word.replace(/^0x/, "").padStart(64, "0").slice(-40);
  return /^0+$/.test(hex) ? "" : `0x${hex}`;
}

/** An EIP-1967 admin slot means a Transparent proxy; an implementation with no admin is UUPS (or a Beacon-less ERC1967 proxy). */
export function classifyProxy(implWord: string | null, adminWord: string | null): { kind: ProxyKind; implementation: string; admin: string } {
  const implementation = slotAddress(implWord);
  const admin = slotAddress(adminWord);
  if (!implementation) return { kind: "none", implementation, admin };
  return { kind: admin ? "transparent" : "uups", implementation, admin };
}

/* ---------------- readiness check ---------------- */

export interface ReadinessItem {
  level: "problem" | "warning" | "ok";
  text: string;
}
export interface Readiness {
  items: ReadinessItem[];
  /** True when nothing blocks using the code behind a proxy. */
  ready: boolean;
  style: "uups" | "transparent" | "none";
}

interface Node {
  type: string;
  [k: string]: unknown;
}

function walk(n: unknown, visit: (n: Node) => void) {
  if (Array.isArray(n)) return n.forEach((x) => walk(x, visit));
  if (n && typeof n === "object") {
    const o = n as Node;
    if (typeof o.type === "string") visit(o);
    for (const [k, v] of Object.entries(o)) if (k !== "loc" && k !== "range" && v && typeof v === "object") walk(v, visit);
  }
}

/** Static checks for code that will run behind a proxy: constructors, immutables, initial values, selfdestruct, delegatecall. */
export function checkUpgradeReadiness(source: string, contractName: string): Readiness {
  const items: ReadinessItem[] = [];
  let ast: Node;
  try {
    ast = parse(source, { tolerant: true }) as unknown as Node;
  } catch {
    return { items: [{ level: "problem", text: "The code couldn't be read, so it can't be checked." }], ready: false, style: "none" };
  }
  const contracts = ((ast.children as Node[]) ?? []).filter((c) => c.type === "ContractDefinition" && c.kind === "contract");
  const target = contracts.find((c) => c.name === contractName);
  if (!target) return { items: [{ level: "problem", text: `Contract ${contractName} wasn't found.` }], ready: false, style: "none" };

  const bases = ((target.baseContracts as { baseName: { namePath: string } }[]) ?? []).map((b) => b.baseName.namePath);
  const hasInitializable = bases.some((b) => /^Initializable$|Upgradeable$/.test(b)) || /Initializable/.test(source);
  const uups = bases.includes("UUPSUpgradeable");
  const usesPlainOz = /from\s+["']@openzeppelin\/contracts\//.test(source) || /import\s+["']@openzeppelin\/contracts\//.test(source);
  const usesUpgradeableOz = /@openzeppelin\/contracts-upgradeable\//.test(source);

  let ctorBody = false;
  let ctorDisables = false;
  let immutables = 0;
  let inits = 0;
  let selfdestruct = false;
  let delegatecall = false;
  let initializerFn = false;
  walk(target.subNodes, (n) => {
    if (n.type === "FunctionDefinition") {
      const body = n.body as Node | null;
      if (n.isConstructor) {
        if (body && ((body.statements as unknown[]) ?? []).length > 0) ctorBody = true;
        if (/_disableInitializers/.test(JSON.stringify(body ?? {}))) ctorDisables = true;
      }
      if (((n.modifiers as { name: string }[]) ?? []).some((m) => m.name === "initializer" || m.name === "reinitializer")) initializerFn = true;
    }
    if (n.type === "StateVariableDeclaration") {
      for (const v of (n.variables as Node[]) ?? []) {
        if (v.isDeclaredConst) continue;
        if (v.isImmutable) immutables++;
        else if (n.initialValue || v.expression) inits++;
      }
    }
    if (n.type === "FunctionCall") {
      const e = n.expression as Node;
      if (e?.type === "Identifier" && (e.name === "selfdestruct" || e.name === "suicide")) selfdestruct = true;
      if (e?.type === "MemberAccess" && e.memberName === "delegatecall") delegatecall = true;
    }
  });

  if (ctorBody && !ctorDisables) items.push({ level: "problem", text: "The constructor does setup work. A proxy never runs it, so that setup is lost. Move it into an initialize function marked `initializer`." });
  if (immutables) items.push({ level: "problem", text: `${immutables} immutable variable${immutables > 1 ? "s" : ""}: they live in the implementation's code, not the proxy's storage, so each upgrade resets them. Use normal storage set in initialize.` });
  if (inits) items.push({ level: "problem", text: `${inits} state variable${inits > 1 ? "s have" : " has"} an initial value (like \`uint x = 5;\`). Behind a proxy that value is never set; assign it in initialize.` });
  if (selfdestruct) items.push({ level: "problem", text: "Uses selfdestruct. If it ever runs on the implementation, every proxy pointing at it breaks." });
  if (delegatecall) items.push({ level: "warning", text: "Uses delegatecall. A call into untrusted code could overwrite or destroy the implementation." });
  if (usesPlainOz && !usesUpgradeableOz) items.push({ level: "problem", text: "Imports OpenZeppelin's regular contracts. Their constructors don't run behind a proxy. Use @openzeppelin/contracts-upgradeable and the __Name_init functions." });
  if (!hasInitializable) items.push({ level: "problem", text: "Doesn't inherit Initializable, so there is no safe one-time initialize." });
  else if (!initializerFn) items.push({ level: "warning", text: "No function marked `initializer` was found. The proxy needs one to set the starting state." });
  if (hasInitializable && !ctorDisables) items.push({ level: "warning", text: "Add a constructor with `_disableInitializers();` (marked /// @custom:oz-upgrades-unsafe-allow constructor) so nobody can initialize the bare implementation." });
  if (!uups) items.push({ level: "warning", text: "Doesn't inherit UUPSUpgradeable, so use a Transparent proxy (it keeps the upgrade logic in a separate ProxyAdmin) or add UUPSUpgradeable with an owner-only _authorizeUpgrade." });
  if (uups && !/_authorizeUpgrade/.test(source)) items.push({ level: "problem", text: "UUPSUpgradeable needs an `_authorizeUpgrade` function, and it must be restricted (for example onlyOwner)." });
  const style: Readiness["style"] = uups ? "uups" : hasInitializable ? "transparent" : "none";
  if (!items.some((i) => i.level === "problem")) items.push({ level: "ok", text: "No blocking problems found. Storage layout changes between versions still need care: only add variables at the end." });
  return { items, ready: !items.some((i) => i.level === "problem"), style };
}

export const UUPS_EXAMPLE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {ERC20Upgradeable} from "@openzeppelin/contracts-upgradeable/token/ERC20/ERC20Upgradeable.sol";

/// @custom:oz-upgrades-unsafe-allow constructor
contract MyUpgradeableToken is Initializable, ERC20Upgradeable, OwnableUpgradeable, UUPSUpgradeable {
    constructor() {
        _disableInitializers();
    }

    function initialize(address initialOwner) public initializer {
        __ERC20_init("MyToken", "MTK");
        __Ownable_init(initialOwner);
    }

    function mint(address to, uint256 amount) public onlyOwner {
        _mint(to, amount);
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}
}
`;

export const PROXY_WRAPPERS = {
  uups: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
contract FlavaUUPSProxy is ERC1967Proxy {
    constructor(address implementation, bytes memory data) payable ERC1967Proxy(implementation, data) {}
}
`,
  transparent: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {TransparentUpgradeableProxy} from "@openzeppelin/contracts/proxy/transparent/TransparentUpgradeableProxy.sol";
contract FlavaTransparentProxy is TransparentUpgradeableProxy {
    constructor(address logic, address initialOwner, bytes memory data) payable TransparentUpgradeableProxy(logic, initialOwner, data) {}
}
`,
} as const;
