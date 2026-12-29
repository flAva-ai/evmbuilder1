import { useFlowStore } from "@/lib/flow-store";
import { defaultSolData } from "@/lib/solana/defaults";
import type { FlowNodeType } from "@/types/flow";
import type { TourId } from "./tour-store";

export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** CSS selector of what to point at. Missing target = centred card. */
  target?: string;
  placement?: "right" | "left" | "top" | "bottom";
  /** Don't move on by itself when `done` turns true (the welcome step); Next simply becomes available. */
  manual?: boolean;
  /** An action step: true once the person has done it. Next stays disabled until then. */
  done?: () => boolean;
  /** "Do it for me": performs the action so nobody gets stuck. */
  assist?: { label: string; run: () => void };
  /** Extra line shown in a hint colour (what to look for). */
  tip?: string;
  /** A link shown on the last step. */
  link?: { label: string; href: string };
}

const flow = () => useFlowStore.getState();
const has = (type: FlowNodeType) => flow().nodes.some((n) => n.type === type);
const first = (type: FlowNodeType) => flow().nodes.find((n) => n.type === type);
const exists = (sel: string) => typeof document !== "undefined" && !!document.querySelector(sel);
const click = (sel: string) => (document.querySelector(sel) as HTMLElement | null)?.click();
const nodeSel = (type: FlowNodeType) => `.react-flow__node-${type}`;
const connected = (from: FlowNodeType, to: FlowNodeType) => {
  const { nodes, edges } = flow();
  const a = nodes.filter((n) => n.type === from).map((n) => n.id);
  const b = nodes.filter((n) => n.type === to).map((n) => n.id);
  return edges.some((e) => a.includes(e.source) && b.includes(e.target));
};
function connect(from: FlowNodeType, to: FlowNodeType) {
  const { nodes, onConnect } = flow();
  const a = nodes.find((n) => n.type === from);
  const b = nodes.find((n) => n.type === to);
  if (a && b) onConnect({ source: a.id, target: b.id, sourceHandle: null, targetHandle: null });
}
function add(type: FlowNodeType) {
  if (!has(type)) flow().addNodeAuto(type);
}
function renamed(type: FlowNodeType, fallback: string) {
  const n = first(type);
  return !!n && (n.data as { name?: string }).name !== fallback;
}
function rename(type: FlowNodeType, name: string) {
  const n = first(type);
  if (n) flow().updateNodeData(n.id, { name });
}
const freshCanvas = () => {
  flow().loadFlow({ title: "My first contract", nodes: [], edges: [], deployTarget: null });
};

const evm: TourStep[] = [
  {
    id: "welcome",
    title: "Build and deploy your first contract",
    body: "In about five minutes you will build a small smart contract by hand, read the code Flava writes for it, and see where you deploy it. Nothing here costs real money. You can leave at any time with Skip.",
    tip: "This tour starts from an empty canvas. If you already have something on yours, the button below clears it first.",
    manual: true,
    done: () => flow().nodes.length === 0,
    assist: { label: "Clear the canvas and start", run: freshCanvas },
  },
  {
    id: "add-contract",
    title: "1. Add the Contract node",
    body: "Every contract starts with one Contract node. Click Contract in the left panel. (You can also drag it onto the canvas.)",
    target: '[data-tour="palette-contract"]',
    placement: "right",
    done: () => has("contract"),
    assist: { label: "Do it for me", run: () => add("contract") },
  },
  {
    id: "name-contract",
    title: "2. Give it a name",
    body: "This node is the contract itself. Click its Name field and type a new name, for example MyToken. Names must start with a capital letter and have no spaces.",
    target: nodeSel("contract"),
    placement: "right",
    done: () => renamed("contract", "MyContract"),
    assist: { label: "Do it for me", run: () => rename("contract", "MyToken") },
  },
  {
    id: "add-variable",
    title: "3. Add a Variable",
    body: "Variables are the data your contract remembers on the blockchain, such as a number or an owner. Click Variable in the left panel.",
    target: '[data-tour="palette-variable"]',
    placement: "right",
    done: () => has("variable"),
    assist: { label: "Do it for me", run: () => add("variable") },
  },
  {
    id: "add-function",
    title: "4. Add a Function",
    body: "Functions are the actions people can take, such as 'transfer' or 'set the number'. Click Function in the left panel.",
    target: '[data-tour="palette-function"]',
    placement: "right",
    done: () => has("function"),
    assist: { label: "Do it for me", run: () => add("function") },
  },
  {
    id: "connect",
    title: "5. Connect them to the contract",
    body: "A node only becomes part of the contract when it is wired to it. Drag from the small dot on the right edge of the Contract node to the dot on the left edge of the Variable, then do the same for the Function.",
    target: nodeSel("contract"),
    placement: "right",
    tip: "A line appears when it works. Invalid connections are ignored.",
    done: () => connected("contract", "variable") && connected("contract", "function"),
    assist: { label: "Connect them for me", run: () => { connect("contract", "variable"); connect("contract", "function"); } },
  },
  {
    id: "edit-function",
    title: "6. Make the function do something",
    body: "Click into the Function node. Change its name (for example setValue), add a parameter if you like, and write what it does in the body. Everything you type becomes Solidity.",
    target: nodeSel("function"),
    placement: "left",
    tip: "Not sure what to write? Leave it. You can still read and deploy the contract.",
  },
  {
    id: "open-code",
    title: "7. See the code Flava wrote",
    body: "Click the Code tab. Your nodes have been turned into real Solidity as you built.",
    target: '[data-tour="tab-code"]',
    placement: "bottom",
    done: () => exists('[data-tour="code-view"]'),
    assist: { label: "Open it for me", run: () => click('[data-tour="tab-code"]') },
  },
  {
    id: "read-code",
    title: "This is a real contract",
    body: "You can copy it, download it, or take the whole project as a zip. If a node has a problem, an explanation appears here and the Code tab shows a dot. Next to 'Compiled code' you will find Lint (a quick safety check) and Audit (an AI review). Run Lint before you deploy anything.",
    target: '[data-tour="code-view"]',
    placement: "left",
  },
  {
    id: "wallet",
    title: "8. Connect a wallet",
    body: "To deploy you need a wallet such as MetaMask or Core. Click Connect wallet and choose a test network (Avalanche Fuji is the default). Free test coins are available from the network's faucet: search '<network> faucet'.",
    target: '[data-tour="wallet"]',
    placement: "bottom",
    tip: "Never use a wallet that holds real money while you are learning. Flava never asks for your seed phrase.",
  },
  {
    id: "open-deploy",
    title: "9. Open the Deploy tab",
    body: "Switch to Deploy to send the contract to the network.",
    target: '[data-tour="codetab-deploy"]',
    placement: "bottom",
    done: () => exists('[data-tour="deploy-panel"]'),
    assist: { label: "Open it for me", run: () => { if (!exists('[data-tour="code-view"]')) click('[data-tour="tab-code"]'); setTimeout(() => click('[data-tour="codetab-deploy"]'), 150); } },
  },
  {
    id: "deploy",
    title: "10. Deploy",
    body: "Check the network name at the top, then press Simulate first: Flava runs the deploy without sending it and tells you if it would fail. When it looks good, press Deploy and confirm in your wallet. You get the contract's address and an explorer link, and you can download the ABI.",
    target: '[data-tour="deploy-panel"]',
    placement: "left",
    tip: "Mainnet asks for an extra confirmation. Do your first deploy on a test network.",
  },
  {
    id: "next",
    title: "You built and deployed a contract",
    body: "After deploying, use Interact to call your functions, the Tools tab for tests, gas and size, verification, upgrades, token and NFT launchers, a ready-made website and more. The guide explains each tool step by step. Sign in (Flows menu) to save your work and see your deployments on the dashboard.",
    link: { label: "Open the guide", href: "/guide" },
  },
];

const sol: TourStep[] = [
  {
    id: "welcome",
    title: "Build and deploy your first Solana program",
    body: "In about five minutes you will build a small Anchor program by hand, read the Rust Flava writes for it, and see how it gets deployed to devnet (Solana's free test network). You can leave at any time with Skip.",
    tip: "This tour starts from an empty canvas. If you already have something on yours, the button below clears it first.",
    manual: true,
    done: () => flow().nodes.length === 0,
    assist: { label: "Clear the canvas and start", run: freshCanvas },
  },
  {
    id: "add-program",
    title: "1. Add the Program node",
    body: "Every Solana program starts with a Program node. Click Program in the left panel.",
    target: '[data-tour="palette-sol-program"]',
    placement: "right",
    done: () => has("sol-program"),
    assist: { label: "Do it for me", run: () => add("sol-program") },
  },
  {
    id: "name-program",
    title: "2. Name your program",
    body: "Click the Name field on the Program node and type a new name in lower_snake_case, for example my_counter. The Program ID is generated for you; it becomes real when you deploy.",
    target: nodeSel("sol-program"),
    placement: "right",
    done: () => renamed("sol-program", (defaultSolData("sol-program") as { name: string }).name),
    assist: { label: "Do it for me", run: () => rename("sol-program", "my_counter") },
  },
  {
    id: "add-instruction",
    title: "3. Add an Instruction",
    body: "Instructions are the actions people can call on your program, like 'initialize' or 'increment'. Click Instruction in the left panel.",
    target: '[data-tour="palette-sol-instruction"]',
    placement: "right",
    done: () => has("sol-instruction"),
    assist: { label: "Do it for me", run: () => add("sol-instruction") },
  },
  {
    id: "add-account",
    title: "4. Add an Account",
    body: "On Solana, data lives in accounts. An Account node describes what you store, such as a counter. Click Account in the left panel.",
    target: '[data-tour="palette-sol-account"]',
    placement: "right",
    done: () => has("sol-account"),
    assist: { label: "Do it for me", run: () => add("sol-account") },
  },
  {
    id: "connect",
    title: "5. Connect them to the program",
    body: "Drag from the dot on the right edge of the Program node to the dot on the left edge of the Instruction, then do the same for the Account.",
    target: nodeSel("sol-program"),
    placement: "right",
    tip: "A line appears when it works. Invalid connections are ignored.",
    done: () => connected("sol-program", "sol-instruction") && connected("sol-program", "sol-account"),
    assist: { label: "Connect them for me", run: () => { connect("sol-program", "sol-instruction"); connect("sol-program", "sol-account"); } },
  },
  {
    id: "edit-instruction",
    title: "6. Say what the instruction does",
    body: "Click into the Instruction node. Rename it, add arguments, choose which accounts it needs (the signer who pays is already there), and write the Rust that runs in the body.",
    target: nodeSel("sol-instruction"),
    placement: "left",
    tip: "Not sure? Leave the defaults. The program still builds.",
  },
  {
    id: "open-code",
    title: "7. See the Anchor code",
    body: "Click the Code tab. Flava writes lib.rs, the IDL (the program's description for apps) and the rest of an Anchor project.",
    target: '[data-tour="soltab-code"]',
    placement: "bottom",
    done: () => exists('[data-tour="code-view"]'),
    assist: { label: "Open it for me", run: () => click('[data-tour="soltab-code"]') },
  },
  {
    id: "read-code",
    title: "This is a real Anchor project",
    body: "Use the file tabs to read each file, Copy or Download one, or take the whole project as a zip. The Lint tab checks for common Solana mistakes such as a missing signer check. Run it before you deploy.",
    target: '[data-tour="code-view"]',
    placement: "left",
  },
  {
    id: "open-deploy",
    title: "8. Open the Deploy tab",
    body: "Switch to Deploy to get your program onto devnet.",
    target: '[data-tour="soltab-deploy"]',
    placement: "bottom",
    done: () => exists('[data-tour="deploy-panel"]'),
    assist: { label: "Open it for me", run: () => click('[data-tour="soltab-deploy"]') },
  },
  {
    id: "deploy",
    title: "9. Build, then deploy",
    body: "Deploying takes three things: a compiled program (the .so file), a wallet with a little devnet SOL (free from a faucet), and a keypair for the program. If 'Build it for me' appears, press it to compile without installing anything; otherwise run `anchor build` on your machine and choose the file. Check the cost summary, then deploy and approve each step in your wallet.",
    target: '[data-tour="deploy-panel"]',
    placement: "left",
    tip: "Stay on devnet while you learn. Keep the upgrade authority's key safe: it controls the program.",
  },
  {
    id: "next",
    title: "You built a Solana program",
    body: "After deploying, Inspect looks up accounts, transactions and PDAs, and Tools has tests, size and cost, authority management, monitoring, a token launcher and a website generator. The guide explains each tool step by step.",
    link: { label: "Open the guide", href: "/guide" },
  },
];

export const TOUR_STEPS: Record<TourId, TourStep[]> = { evm, solana: sol };
