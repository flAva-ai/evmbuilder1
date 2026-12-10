import type { CanvasOp, GraphSummaryNode } from "@/types/flow";

function randDelay(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function findExistingContract(nodes: GraphSummaryNode[]) {
  return nodes.find((n) => n.type === "contract");
}

interface Scenario {
  match: (text: string) => boolean;
  reply: string;
  /** Builds ops given the id to use as the contract parent, and whether that contract already existed. */
  buildOps: (contractParentId: string, contractExists: boolean) => CanvasOp[];
}

const SCENARIOS: Scenario[] = [
  {
    match: (t) => t.includes("staking") || (t.includes("lock") && t.includes("token")),
    reply:
      "Added a staking token contract: a lock period constant, an unlock-time mapping, a Staked event, an `unlocked` modifier, and a `stake` function that transfers tokens into the contract and starts the lock. Take a look at the Code tab to see it compiled.",
    buildOps: (parentId, exists) => {
      const ops: CanvasOp[] = [];
      if (!exists) {
        ops.push({
          op: "add_node",
          tempId: "contract",
          nodeType: "contract",
          data: {
            name: "StakingToken",
            license: "MIT",
            pragma: "^0.8.24",
            inherits: "ERC20, Ownable",
            baseConstructorCalls: 'ERC20("StakingToken", "STK") Ownable(msg.sender)',
          },
        });
      }
      const cid = exists ? parentId : "contract";
      ops.push(
        {
          op: "add_node",
          tempId: "lockPeriod",
          nodeType: "variable",
          parentId: cid,
          data: {
            name: "lockPeriod",
            varType: "uint256",
            visibility: "public",
            mutability: "constant",
            initialValue: "30 days",
          },
        },
        {
          op: "add_node",
          tempId: "unlockTime",
          nodeType: "mapping",
          parentId: cid,
          data: { name: "unlockTime", keyType: "address", valueType: "uint256", visibility: "public" },
        },
        {
          op: "add_node",
          tempId: "stakedEvent",
          nodeType: "event",
          parentId: cid,
          data: {
            name: "Staked",
            params: [
              { id: "p1", name: "user", type: "address", indexed: true },
              { id: "p2", name: "amount", type: "uint256", indexed: false },
            ],
          },
        },
        {
          op: "add_node",
          tempId: "unlockedMod",
          nodeType: "modifier",
          parentId: cid,
          data: {
            name: "unlocked",
            params: [],
            body: 'require(block.timestamp >= unlockTime[msg.sender], "Still locked");\n_;',
          },
        },
        {
          op: "add_node",
          tempId: "stakeFn",
          nodeType: "function",
          parentId: cid,
          data: {
            name: "stake",
            isConstructor: false,
            visibility: "external",
            stateMutability: "nonpayable",
            params: [{ id: "p1", name: "amount", type: "uint256" }],
            returns: [],
            body: "_transfer(msg.sender, address(this), amount);\nunlockTime[msg.sender] = block.timestamp + lockPeriod;\nemit Staked(msg.sender, amount);",
            extraModifiers: "",
          },
        },
        { op: "add_edge", source: "unlockedMod", target: "stakeFn" },
        {
          op: "add_node",
          tempId: "unstakeFn",
          nodeType: "function",
          parentId: cid,
          data: {
            name: "unstake",
            isConstructor: false,
            visibility: "external",
            stateMutability: "nonpayable",
            params: [{ id: "p1", name: "amount", type: "uint256" }],
            returns: [],
            body: 'require(block.timestamp >= unlockTime[msg.sender], "Tokens still locked");\n_transfer(address(this), msg.sender, amount);\ndelete unlockTime[msg.sender];',
            extraModifiers: "",
          },
        }
      );
      return ops;
    },
  },
  {
    match: (t) => t.includes("withdraw") && (t.includes("reentran") || t.includes("guard")),
    reply:
      "Added a `withdraw` function with a `noReentrancy` modifier guarding it — a simple reentrancy-lock pattern using a boolean flag, applied before the balance transfer.",
    buildOps: (parentId, exists) => {
      const ops: CanvasOp[] = [];
      if (!exists) {
        ops.push({
          op: "add_node",
          tempId: "contract",
          nodeType: "contract",
          data: { name: "MyContract", license: "MIT", pragma: "^0.8.24", inherits: "", baseConstructorCalls: "" },
        });
      }
      const cid = exists ? parentId : "contract";
      ops.push(
        {
          op: "add_node",
          tempId: "lockedVar",
          nodeType: "variable",
          parentId: cid,
          data: { name: "_locked", varType: "bool", visibility: "private", mutability: "mutable", initialValue: "false" },
        },
        {
          op: "add_node",
          tempId: "guardMod",
          nodeType: "modifier",
          parentId: cid,
          data: {
            name: "noReentrancy",
            params: [],
            body: 'require(!_locked, "Reentrant call blocked");\n_locked = true;\n_;\n_locked = false;',
          },
        },
        {
          op: "add_node",
          tempId: "withdrawFn",
          nodeType: "function",
          parentId: cid,
          data: {
            name: "withdraw",
            isConstructor: false,
            visibility: "external",
            stateMutability: "nonpayable",
            params: [{ id: "p1", name: "amount", type: "uint256" }],
            returns: [],
            body: 'require(address(this).balance >= amount, "Insufficient balance");\npayable(msg.sender).transfer(amount);',
            extraModifiers: "",
          },
        },
        { op: "add_edge", source: "guardMod", target: "withdrawFn" }
      );
      return ops;
    },
  },
  {
    match: (t) => t.includes("event") && (t.includes("transfer") || (t.includes("indexed") && t.includes("from"))),
    reply:
      "Added a `Transfer` event with `from` and `to` as indexed parameters, plus a plain `amount` value — the standard pattern for making transfers filterable/searchable on-chain.",
    buildOps: (parentId, exists) => {
      const ops: CanvasOp[] = [];
      if (!exists) {
        ops.push({
          op: "add_node",
          tempId: "contract",
          nodeType: "contract",
          data: { name: "MyContract", license: "MIT", pragma: "^0.8.24", inherits: "", baseConstructorCalls: "" },
        });
      }
      const cid = exists ? parentId : "contract";
      ops.push({
        op: "add_node",
        tempId: "transferEvent",
        nodeType: "event",
        parentId: cid,
        data: {
          name: "Transfer",
          params: [
            { id: "p1", name: "from", type: "address", indexed: true },
            { id: "p2", name: "to", type: "address", indexed: true },
            { id: "p3", name: "amount", type: "uint256", indexed: false },
          ],
        },
      });
      return ops;
    },
  },
];

export interface MockAssistantResult {
  reply: string;
  ops: CanvasOp[];
  delayMs: number;
}

const GENERIC_REPLIES = [
  "Got it — I can build that out on the canvas. For this walkthrough, try one of the quick suggestions above, or describe a contract feature like \"add a staking function\" or \"add a Transfer event\".",
  "I can add nodes for that. Try phrasing it as a concrete feature — e.g. \"add an onlyOwner mint function\" — and I'll wire it into the graph.",
];

export function getMockAssistantResponse(
  userText: string,
  graphNodes: GraphSummaryNode[]
): MockAssistantResult {
  const lower = userText.toLowerCase();
  const existing = findExistingContract(graphNodes);

  for (const scenario of SCENARIOS) {
    if (scenario.match(lower)) {
      return {
        reply: scenario.reply,
        ops: scenario.buildOps(existing?.id ?? "", !!existing),
        delayMs: randDelay(1000, 1800),
      };
    }
  }

  return {
    reply: GENERIC_REPLIES[Math.floor(Math.random() * GENERIC_REPLIES.length)],
    ops: [],
    delayMs: randDelay(500, 900),
  };
}
