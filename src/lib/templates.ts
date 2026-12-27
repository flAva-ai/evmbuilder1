import type {
  ContractNodeData,
  EventNodeData,
  FlowEdge,
  FlowNode,
  FunctionNodeData,
  MappingNodeData,
  ModifierNodeData,
  StructNodeData,
  VariableNodeData,
} from "@/types/flow";
import { EXTRA_TEMPLATES } from "./templates-extra";
import { isSolType } from "@/lib/solana/defaults";
import { solanaLayout, solEstimateHeight } from "@/lib/solana/layout";

let counter = 0;
function id(prefix: string) {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}`;
}
function row(name: string, type: string) {
  return { id: id("row"), name, type };
}
function eventRow(name: string, type: string, indexed = false) {
  return { id: id("row"), name, type, indexed };
}

export interface Template {
  key: string;
  title: string;
  description: string;
  build: () => { nodes: FlowNode[]; edges: FlowEdge[] };
}

/* ------------------------------------------------------------------ */
/* 1. Staking Token                                                    */
/* ------------------------------------------------------------------ */

function buildStakingToken() {
  const contractId = id("contract");
  const varId = id("variable");
  const mappingId = id("mapping");
  const eventId = id("event");
  const modifierId = id("modifier");
  const fnId = id("function");
  const ctorId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 220 },
      data: {
        label: "Contract",
        name: "StakingToken",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "ERC20, Ownable",
        baseConstructorCalls: 'ERC20("StakingToken", "STK") Ownable(msg.sender)',
      } satisfies ContractNodeData,
    },
    {
      id: varId,
      type: "variable",
      position: { x: 420, y: 40 },
      data: {
        label: "Variable",
        name: "lockPeriod",
        varType: "uint256",
        visibility: "public",
        mutability: "constant",
        initialValue: "30 days",
      } satisfies VariableNodeData,
    },
    {
      id: mappingId,
      type: "mapping",
      position: { x: 420, y: 180 },
      data: {
        label: "Mapping",
        name: "unlockTime",
        keyType: "address",
        valueType: "uint256",
        visibility: "public",
      } satisfies MappingNodeData,
    },
    {
      id: eventId,
      type: "event",
      position: { x: 420, y: 320 },
      data: {
        label: "Event",
        name: "Staked",
        params: [eventRow("user", "address", true), eventRow("amount", "uint256")],
      } satisfies EventNodeData,
    },
    {
      id: modifierId,
      type: "modifier",
      position: { x: 420, y: 460 },
      data: {
        label: "Modifier",
        name: "unlocked",
        params: [],
        body: 'require(block.timestamp >= unlockTime[msg.sender], "Still locked");\n_;',
      } satisfies ModifierNodeData,
    },
    {
      id: fnId,
      type: "function",
      position: { x: 800, y: 200 },
      data: {
        label: "Function",
        name: "stake",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("amount", "uint256")],
        returns: [],
        body: "_transfer(msg.sender, address(this), amount);\nunlockTime[msg.sender] = block.timestamp + lockPeriod;\nemit Staked(msg.sender, amount);",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 800, y: 40 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "nonpayable",
        params: [row("initialSupply", "uint256")],
        returns: [],
        body: "_mint(msg.sender, initialSupply);",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    { id: id("edge"), source: contractId, target: varId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: mappingId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: eventId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: modifierId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: fnId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: ctorId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: modifierId, target: fnId, style: { strokeWidth: 2, strokeDasharray: "4 3" } },
  ];

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 2. Mintable ERC20 Token                                             */
/* ------------------------------------------------------------------ */

function buildErc20Token() {
  const contractId = id("contract");
  const ctorId = id("function");
  const mintId = id("function");
  const burnId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 160 },
      data: {
        label: "Contract",
        name: "MyToken",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "ERC20, Ownable",
        baseConstructorCalls: 'ERC20("MyToken", "MTK") Ownable(msg.sender)',
      } satisfies ContractNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 420, y: 20 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "nonpayable",
        params: [row("initialSupply", "uint256")],
        returns: [],
        body: "_mint(msg.sender, initialSupply);",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: mintId,
      type: "function",
      position: { x: 420, y: 180 },
      data: {
        label: "Function",
        name: "mint",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("to", "address"), row("amount", "uint256")],
        returns: [],
        body: "_mint(to, amount);",
        extraModifiers: "onlyOwner",
      } satisfies FunctionNodeData,
    },
    {
      id: burnId,
      type: "function",
      position: { x: 420, y: 340 },
      data: {
        label: "Function",
        name: "burn",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("amount", "uint256")],
        returns: [],
        body: "_burn(msg.sender, amount);",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    { id: id("edge"), source: contractId, target: ctorId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: mintId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: burnId, style: { strokeWidth: 2 } },
  ];

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 3. NFT Collection (ERC721)                                          */
/* ------------------------------------------------------------------ */

function buildNftCollection() {
  const contractId = id("contract");
  const varId = id("variable");
  const ctorId = id("function");
  const mintId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 160 },
      data: {
        label: "Contract",
        name: "MyNFT",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "ERC721, Ownable",
        baseConstructorCalls: 'ERC721("MyNFT", "MNFT") Ownable(msg.sender)',
      } satisfies ContractNodeData,
    },
    {
      id: varId,
      type: "variable",
      position: { x: 420, y: 20 },
      data: {
        label: "Variable",
        name: "nextTokenId",
        varType: "uint256",
        visibility: "public",
        mutability: "mutable",
        initialValue: "0",
      } satisfies VariableNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 420, y: 160 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: "// nextTokenId starts at 0",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: mintId,
      type: "function",
      position: { x: 420, y: 300 },
      data: {
        label: "Function",
        name: "mint",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("to", "address")],
        returns: [],
        body: "_safeMint(to, nextTokenId);\nnextTokenId++;",
        extraModifiers: "onlyOwner",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    { id: id("edge"), source: contractId, target: varId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: ctorId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: mintId, style: { strokeWidth: 2 } },
  ];

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 4. Simple Voting                                                    */
/* ------------------------------------------------------------------ */

function buildSimpleVoting() {
  const contractId = id("contract");
  const structId = id("struct");
  const proposalsVarId = id("variable");
  const hasVotedId = id("mapping");
  const eventId = id("event");
  const ctorId = id("function");
  const addProposalId = id("function");
  const voteId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 220 },
      data: {
        label: "Contract",
        name: "SimpleVoting",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "Ownable",
        baseConstructorCalls: "Ownable(msg.sender)",
      } satisfies ContractNodeData,
    },
    {
      id: structId,
      type: "struct",
      position: { x: 420, y: 20 },
      data: {
        label: "Struct",
        name: "Proposal",
        fields: [
          { id: id("row"), name: "description", type: "string" },
          { id: id("row"), name: "voteCount", type: "uint256" },
        ],
      } satisfies StructNodeData,
    },
    {
      id: proposalsVarId,
      type: "variable",
      position: { x: 420, y: 160 },
      data: {
        label: "Variable",
        name: "proposals",
        varType: "Proposal[]",
        visibility: "public",
        mutability: "mutable",
        initialValue: "",
      } satisfies VariableNodeData,
    },
    {
      id: hasVotedId,
      type: "mapping",
      position: { x: 420, y: 280 },
      data: {
        label: "Mapping",
        name: "hasVoted",
        keyType: "address",
        valueType: "bool",
        visibility: "public",
      } satisfies MappingNodeData,
    },
    {
      id: eventId,
      type: "event",
      position: { x: 420, y: 400 },
      data: {
        label: "Event",
        name: "Voted",
        params: [eventRow("voter", "address", true), eventRow("proposalId", "uint256")],
      } satisfies EventNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 800, y: 20 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: "// nothing else to initialize",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: addProposalId,
      type: "function",
      position: { x: 800, y: 160 },
      data: {
        label: "Function",
        name: "addProposal",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("description", "string")],
        returns: [],
        body: "proposals.push(Proposal({ description: description, voteCount: 0 }));",
        extraModifiers: "onlyOwner",
      } satisfies FunctionNodeData,
    },
    {
      id: voteId,
      type: "function",
      position: { x: 800, y: 320 },
      data: {
        label: "Function",
        name: "vote",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [row("proposalId", "uint256")],
        returns: [],
        body: 'require(!hasVoted[msg.sender], "Already voted");\nhasVoted[msg.sender] = true;\nproposals[proposalId].voteCount++;\nemit Voted(msg.sender, proposalId);',
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    { id: id("edge"), source: contractId, target: structId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: proposalsVarId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: hasVotedId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: eventId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: ctorId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: addProposalId, style: { strokeWidth: 2 } },
    { id: id("edge"), source: contractId, target: voteId, style: { strokeWidth: 2 } },
  ];

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 5. Escrow                                                           */
/* ------------------------------------------------------------------ */

function buildEscrow() {
  const contractId = id("contract");
  const buyerId = id("variable");
  const sellerId = id("variable");
  const arbiterId = id("variable");
  const amountId = id("variable");
  const releasedId = id("variable");
  const eventId = id("event");
  const ctorId = id("function");
  const releaseId = id("function");
  const refundId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 260 },
      data: {
        label: "Contract",
        name: "SimpleEscrow",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "",
        baseConstructorCalls: "",
      } satisfies ContractNodeData,
    },
    {
      id: buyerId,
      type: "variable",
      position: { x: 420, y: 0 },
      data: { label: "Variable", name: "buyer", varType: "address", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: sellerId,
      type: "variable",
      position: { x: 420, y: 100 },
      data: { label: "Variable", name: "seller", varType: "address", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: arbiterId,
      type: "variable",
      position: { x: 420, y: 200 },
      data: { label: "Variable", name: "arbiter", varType: "address", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: amountId,
      type: "variable",
      position: { x: 420, y: 300 },
      data: { label: "Variable", name: "amount", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: releasedId,
      type: "variable",
      position: { x: 420, y: 400 },
      data: { label: "Variable", name: "released", varType: "bool", visibility: "public", mutability: "mutable", initialValue: "false" } satisfies VariableNodeData,
    },
    {
      id: eventId,
      type: "event",
      position: { x: 420, y: 500 },
      data: {
        label: "Event",
        name: "Released",
        params: [eventRow("to", "address", true), eventRow("amount", "uint256")],
      } satisfies EventNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 800, y: 120 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "payable",
        params: [row("seller_", "address"), row("arbiter_", "address")],
        returns: [],
        body: "buyer = msg.sender;\nseller = seller_;\narbiter = arbiter_;\namount = msg.value;",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: releaseId,
      type: "function",
      position: { x: 800, y: 300 },
      data: {
        label: "Function",
        name: "release",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: 'require(msg.sender == arbiter, "Only arbiter");\nrequire(!released, "Already released");\nreleased = true;\npayable(seller).transfer(amount);\nemit Released(seller, amount);',
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: refundId,
      type: "function",
      position: { x: 800, y: 460 },
      data: {
        label: "Function",
        name: "refundBuyer",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: 'require(msg.sender == arbiter, "Only arbiter");\nrequire(!released, "Already released");\nreleased = true;\npayable(buyer).transfer(amount);\nemit Released(buyer, amount);',
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    buyerId, sellerId, arbiterId, amountId, releasedId, eventId, ctorId, releaseId, refundId,
  ].map((target) => ({
    id: id("edge"),
    source: contractId,
    target,
    style: { strokeWidth: 2 },
  }));

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 6. ETH Vesting Wallet                                               */
/* ------------------------------------------------------------------ */

function buildVestingWallet() {
  const contractId = id("contract");
  const beneficiaryId = id("variable");
  const startId = id("variable");
  const durationId = id("variable");
  const releasedId = id("variable");
  const eventId = id("event");
  const ctorId = id("function");
  const vestedAmountId = id("function");
  const releasableId = id("function");
  const releaseId = id("function");

  const nodes: FlowNode[] = [
    {
      id: contractId,
      type: "contract",
      position: { x: 40, y: 260 },
      data: {
        label: "Contract",
        name: "EthVestingWallet",
        license: "MIT",
        pragma: "^0.8.24",
        inherits: "",
        baseConstructorCalls: "",
      } satisfies ContractNodeData,
    },
    {
      id: beneficiaryId,
      type: "variable",
      position: { x: 420, y: 0 },
      data: { label: "Variable", name: "beneficiary", varType: "address", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: startId,
      type: "variable",
      position: { x: 420, y: 100 },
      data: { label: "Variable", name: "start", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: durationId,
      type: "variable",
      position: { x: 420, y: 200 },
      data: { label: "Variable", name: "duration", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData,
    },
    {
      id: releasedId,
      type: "variable",
      position: { x: 420, y: 300 },
      data: { label: "Variable", name: "released", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "0" } satisfies VariableNodeData,
    },
    {
      id: eventId,
      type: "event",
      position: { x: 420, y: 400 },
      data: {
        label: "Event",
        name: "EthReleased",
        params: [eventRow("amount", "uint256")],
      } satisfies EventNodeData,
    },
    {
      id: ctorId,
      type: "function",
      position: { x: 800, y: 20 },
      data: {
        label: "Function",
        name: "constructor",
        isConstructor: true,
        visibility: "public",
        stateMutability: "payable",
        params: [row("beneficiary_", "address"), row("durationSeconds", "uint256")],
        returns: [],
        body: "beneficiary = beneficiary_;\nstart = block.timestamp;\nduration = durationSeconds;",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: vestedAmountId,
      type: "function",
      position: { x: 800, y: 180 },
      data: {
        label: "Function",
        name: "vestedAmount",
        isConstructor: false,
        visibility: "public",
        stateMutability: "view",
        params: [],
        returns: [row("", "uint256")],
        body: "if (block.timestamp < start) return 0;\nif (block.timestamp >= start + duration) return address(this).balance + released;\nreturn ((address(this).balance + released) * (block.timestamp - start)) / duration;",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: releasableId,
      type: "function",
      position: { x: 800, y: 340 },
      data: {
        label: "Function",
        name: "releasable",
        isConstructor: false,
        visibility: "public",
        stateMutability: "view",
        params: [],
        returns: [row("", "uint256")],
        body: "return vestedAmount() - released;",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
    {
      id: releaseId,
      type: "function",
      position: { x: 800, y: 480 },
      data: {
        label: "Function",
        name: "release",
        isConstructor: false,
        visibility: "external",
        stateMutability: "nonpayable",
        params: [],
        returns: [],
        body: "uint256 amount = releasable();\nreleased += amount;\npayable(beneficiary).transfer(amount);\nemit EthReleased(amount);",
        extraModifiers: "",
      } satisfies FunctionNodeData,
    },
  ];

  const edges: FlowEdge[] = [
    beneficiaryId, startId, durationId, releasedId, eventId, ctorId, vestedAmountId, releasableId, releaseId,
  ].map((target) => ({
    id: id("edge"),
    source: contractId,
    target,
    style: { strokeWidth: 2 },
  }));

  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/*  7. Multisig Wallet                                                 */
/* ------------------------------------------------------------------ */

function buildMultisig() {
  const cId = id("contract");
  const ownersMap = id("mapping");
  const reqVar    = id("variable");
  const txStruct  = id("struct");
  const txsVar    = id("variable");
  const ownerMod  = id("modifier");
  const confirmedMap = id("mapping");
  const ctorFn    = id("function");
  const receiveFn = id("function");
  const submitFn  = id("function");
  const confirmFn = id("function");
  const executeFn = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "MultisigWallet", license: "MIT", pragma: "^0.8.24", inherits: "", baseConstructorCalls: "" } satisfies ContractNodeData },
    { id: confirmedMap, type: "mapping", position: { x: 420, y: 520 },
      data: { label: "Mapping", name: "isConfirmed", keyType: "uint256", valueType: "mapping(address => bool)", visibility: "public",
        docs: "Which owners have confirmed which transaction, so nobody can confirm twice." } satisfies MappingNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 0 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_owners","address[]"), row("_required","uint256")], returns: [], extraModifiers: "",
        body: 'require(_owners.length > 0, "Owners required");\nrequire(_required > 0 && _required <= _owners.length, "Invalid confirmation count");\nfor (uint256 i = 0; i < _owners.length; i++) {\n    address owner = _owners[i];\n    require(owner != address(0), "Zero address owner");\n    require(!isOwner[owner], "Duplicate owner");\n    isOwner[owner] = true;\n}\nrequired = _required;' } satisfies FunctionNodeData },
    { id: receiveFn, type: "function", position: { x: 800, y: 200 },
      data: { label: "Function", name: "", isConstructor: false, special: "receive", visibility: "external", stateMutability: "payable",
        params: [], returns: [], extraModifiers: "", body: '', docs: "Lets the wallet receive native AVAX." } satisfies FunctionNodeData },
    { id: ownersMap, type: "mapping", position: { x: 420, y: 40 },
      data: { label: "Mapping", name: "isOwner", keyType: "address", valueType: "bool", visibility: "public" } satisfies MappingNodeData },
    { id: reqVar, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "required", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: txStruct, type: "struct", position: { x: 420, y: 360 },
      data: { label: "Struct", name: "Transaction", fields: [row("to","address"), row("value","uint256"), row("data","bytes"), row("executed","bool"), row("confirmations","uint256")] } satisfies StructNodeData },
    { id: txsVar, type: "variable", position: { x: 420, y: 600 },
      data: { label: "Variable", name: "transactions", varType: "Transaction[]", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: ownerMod, type: "modifier", position: { x: 800, y: 40 },
      data: { label: "Modifier", name: "onlyOwner", params: [], body: 'require(isOwner[msg.sender], "Not owner");\n_;' } satisfies ModifierNodeData },
    { id: submitFn, type: "function", position: { x: 800, y: 240 },
      data: { label: "Function", name: "submitTransaction", isConstructor: false, visibility: "public", stateMutability: "nonpayable",
        params: [row("to","address"), row("value","uint256"), row("data","bytes")], returns: [row("","uint256")], extraModifiers: "onlyOwner",
        body: 'transactions.push(Transaction({ to: to, value: value, data: data, executed: false, confirmations: 0 }));\nreturn transactions.length - 1;' } satisfies FunctionNodeData },
    { id: confirmFn, type: "function", position: { x: 800, y: 480 },
      data: { label: "Function", name: "confirmTransaction", isConstructor: false, visibility: "public", stateMutability: "nonpayable",
        params: [row("txIndex","uint256")], returns: [], extraModifiers: "onlyOwner",
        body: 'Transaction storage txn = transactions[txIndex];\nrequire(!txn.executed, "Already executed");\nrequire(!isConfirmed[txIndex][msg.sender], "Already confirmed");\nisConfirmed[txIndex][msg.sender] = true;\ntxn.confirmations += 1;' } satisfies FunctionNodeData },
    { id: executeFn, type: "function", position: { x: 800, y: 680 },
      data: { label: "Function", name: "executeTransaction", isConstructor: false, visibility: "public", stateMutability: "nonpayable",
        params: [row("txIndex","uint256")], returns: [], extraModifiers: "onlyOwner",
        body: 'Transaction storage txn = transactions[txIndex];\nrequire(txn.confirmations >= required, "Not enough confirmations");\nrequire(!txn.executed, "Already executed");\ntxn.executed = true;\n(bool success,) = txn.to.call{value: txn.value}(txn.data);\nrequire(success, "Transaction failed");' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [ownersMap, reqVar, txStruct, txsVar, confirmedMap, ownerMod, ctorFn, receiveFn, submitFn, confirmFn, executeFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/*  8. ERC20 Crowdsale / ICO                                          */
/* ------------------------------------------------------------------ */

function buildCrowdsale() {
  const cId      = id("contract");
  const tokenVar = id("variable");
  const rateVar  = id("variable");
  const capVar   = id("variable");
  const raisedVar = id("variable");
  const buyEvent = id("event");
  const ctorFn   = id("function");
  const buyFn    = id("function");
  const withdrawFn = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "Crowdsale", license: "MIT", pragma: "^0.8.24", inherits: "Ownable", baseConstructorCalls: "Ownable(msg.sender)" } satisfies ContractNodeData },
    { id: tokenVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "token", varType: "IERC20", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: rateVar, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "rate", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: capVar, type: "variable", position: { x: 420, y: 360 },
      data: { label: "Variable", name: "hardCap", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: raisedVar, type: "variable", position: { x: 420, y: 520 },
      data: { label: "Variable", name: "weiRaised", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "0" } satisfies VariableNodeData },
    { id: buyEvent, type: "event", position: { x: 420, y: 680 },
      data: { label: "Event", name: "TokensPurchased", params: [eventRow("buyer","address",true), eventRow("value","uint256",false), eventRow("amount","uint256",false)] } satisfies EventNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 0 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_token","IERC20"), row("_rate","uint256"), row("_hardCap","uint256")], returns: [], extraModifiers: "",
        body: 'require(_rate > 0, "Rate must be > 0");\nrequire(_hardCap > 0, "Hard cap must be > 0");\ntoken = _token;\nrate = _rate;\nhardCap = _hardCap;' } satisfies FunctionNodeData },
    { id: buyFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "buyTokens", isConstructor: false, visibility: "external", stateMutability: "payable",
        params: [], returns: [], extraModifiers: "",
        body: 'require(weiRaised + msg.value <= hardCap, "Hard cap reached");\nuint256 tokens = msg.value * rate;\nweiRaised += msg.value;\ntoken.transfer(msg.sender, tokens);\nemit TokensPurchased(msg.sender, msg.value, tokens);' } satisfies FunctionNodeData },
    { id: withdrawFn, type: "function", position: { x: 800, y: 280 },
      data: { label: "Function", name: "withdrawFunds", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner",
        body: 'payable(owner()).transfer(address(this).balance);' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [tokenVar, rateVar, capVar, raisedVar, buyEvent, ctorFn, buyFn, withdrawFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/*  9. ERC1155 Multi-Token                                            */
/* ------------------------------------------------------------------ */

function buildMultiToken() {
  const cId       = id("contract");
  const uriVar    = id("variable");
  const ctorFn    = id("function");
  const mintFn    = id("function");
  const batchFn   = id("function");
  const burnFn    = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "MultiToken", license: "MIT", pragma: "^0.8.24", inherits: "ERC1155, Ownable", baseConstructorCalls: 'ERC1155("https://api.example.com/token/{id}.json") Ownable(msg.sender)' } satisfies ContractNodeData },
    { id: uriVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "baseURI", varType: "string", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_uri","string")], returns: [], extraModifiers: "", body: 'baseURI = _uri;' } satisfies FunctionNodeData },
    { id: mintFn, type: "function", position: { x: 800, y: 220 },
      data: { label: "Function", name: "mint", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("to","address"), row("id","uint256"), row("amount","uint256")], returns: [], extraModifiers: "onlyOwner",
        body: '_mint(to, id, amount, "");' } satisfies FunctionNodeData },
    { id: batchFn, type: "function", position: { x: 800, y: 420 },
      data: { label: "Function", name: "mintBatch", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("to","address"), row("ids","uint256[]"), row("amounts","uint256[]")], returns: [], extraModifiers: "onlyOwner",
        body: '_mintBatch(to, ids, amounts, "");' } satisfies FunctionNodeData },
    { id: burnFn, type: "function", position: { x: 800, y: 620 },
      data: { label: "Function", name: "burn", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("id","uint256"), row("amount","uint256")], returns: [], extraModifiers: "",
        body: '_burn(msg.sender, id, amount);' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [uriVar, ctorFn, mintFn, batchFn, burnFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 10. DAO Governor                                                    */
/* ------------------------------------------------------------------ */

function buildDAO() {
  const cId        = id("contract");
  const govToken   = id("variable");
  const periodVar  = id("variable");
  const quorumVar  = id("variable");
  const propStruct = id("struct");
  const propsVar   = id("variable");
  const votedMap   = id("mapping");
  const ctorFn     = id("function");
  const proposeFn  = id("function");
  const voteFn     = id("function");
  const executeFn  = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "SimpleDAO", license: "MIT", pragma: "^0.8.24", inherits: "Ownable", baseConstructorCalls: "Ownable(msg.sender)" } satisfies ContractNodeData },
    { id: govToken, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "governanceToken", varType: "IERC20", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: periodVar, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "votingPeriod", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "3 days" } satisfies VariableNodeData },
    { id: quorumVar, type: "variable", position: { x: 420, y: 360 },
      data: { label: "Variable", name: "quorumVotes", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "100e18" } satisfies VariableNodeData },
    { id: propStruct, type: "struct", position: { x: 420, y: 520 },
      data: { label: "Struct", name: "Proposal", fields: [row("description","string"), row("voteEnd","uint256"), row("forVotes","uint256"), row("againstVotes","uint256"), row("executed","bool")] } satisfies StructNodeData },
    { id: propsVar, type: "variable", position: { x: 420, y: 760 },
      data: { label: "Variable", name: "proposals", varType: "Proposal[]", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: votedMap, type: "mapping", position: { x: 420, y: 900 },
      data: { label: "Mapping", name: "hasVoted", keyType: "uint256", valueType: "mapping(address => bool)", visibility: "public" } satisfies MappingNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 0 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_governanceToken","IERC20")], returns: [], extraModifiers: "",
        body: 'governanceToken = _governanceToken;' } satisfies FunctionNodeData },
    { id: proposeFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "propose", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("description","string")], returns: [row("proposalId","uint256")], extraModifiers: "",
        body: 'proposals.push(Proposal({ description: description, voteEnd: block.timestamp + votingPeriod, forVotes: 0, againstVotes: 0, executed: false }));\nreturn proposals.length - 1;' } satisfies FunctionNodeData },
    { id: voteFn, type: "function", position: { x: 800, y: 280 },
      data: { label: "Function", name: "castVote", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("proposalId","uint256"), row("support","bool")], returns: [], extraModifiers: "",
        body: 'Proposal storage p = proposals[proposalId];\nrequire(block.timestamp < p.voteEnd, "Voting ended");\nrequire(!hasVoted[proposalId][msg.sender], "Already voted");\nuint256 weight = governanceToken.balanceOf(msg.sender);\nrequire(weight > 0, "No voting power");\nhasVoted[proposalId][msg.sender] = true;\nif (support) { p.forVotes += weight; } else { p.againstVotes += weight; }' } satisfies FunctionNodeData },
    { id: executeFn, type: "function", position: { x: 800, y: 520 },
      data: { label: "Function", name: "execute", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("proposalId","uint256")], returns: [], extraModifiers: "",
        body: 'Proposal storage p = proposals[proposalId];\nrequire(block.timestamp >= p.voteEnd, "Voting not ended");\nrequire(!p.executed, "Already executed");\nrequire(p.forVotes >= quorumVotes, "Quorum not reached");\nrequire(p.forVotes > p.againstVotes, "Vote defeated");\np.executed = true;' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [govToken, periodVar, quorumVar, propStruct, propsVar, votedMap, ctorFn, proposeFn, voteFn, executeFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 11. Yield Farm                                                      */
/* ------------------------------------------------------------------ */

function buildYieldFarm() {
  const cId          = id("contract");
  const stakingToken = id("variable");
  const rewardToken  = id("variable");
  const rewardRate   = id("variable");
  const balances     = id("mapping");
  const rewards      = id("mapping");
  const stakedEvent  = id("event");
  const withdrawEvent = id("event");
  const rewardPaidEvent = id("event");
  const lastUpdated  = id("mapping");
  const ctorFn       = id("function");
  const accrueFn     = id("function");
  const stakeFn      = id("function");
  const withdrawFn   = id("function");
  const earnedFn     = id("function");
  const claimFn      = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "YieldFarm", license: "MIT", pragma: "^0.8.24", inherits: "Ownable, ReentrancyGuard", baseConstructorCalls: "Ownable(msg.sender)" } satisfies ContractNodeData },
    { id: stakingToken, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "stakingToken", varType: "IERC20", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: rewardToken, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "rewardToken", varType: "IERC20", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: rewardRate, type: "variable", position: { x: 420, y: 360 },
      data: { label: "Variable", name: "rewardRate", varType: "uint256", visibility: "public", mutability: "constant", initialValue: "1e9",
        docs: "Reward tokens earned per staked token per second, scaled by 1e18." } satisfies VariableNodeData },
    { id: balances, type: "mapping", position: { x: 420, y: 520 },
      data: { label: "Mapping", name: "stakedBalance", keyType: "address", valueType: "uint256", visibility: "public" } satisfies MappingNodeData },
    { id: rewards, type: "mapping", position: { x: 420, y: 680 },
      data: { label: "Mapping", name: "pendingRewards", keyType: "address", valueType: "uint256", visibility: "public" } satisfies MappingNodeData },
    { id: stakedEvent, type: "event", position: { x: 420, y: 840 },
      data: { label: "Event", name: "Staked", params: [eventRow("user","address",true), eventRow("amount","uint256",false)] } satisfies EventNodeData },
    { id: withdrawEvent, type: "event", position: { x: 420, y: 980 },
      data: { label: "Event", name: "Withdrawn", params: [eventRow("user","address",true), eventRow("amount","uint256",false)] } satisfies EventNodeData },
    { id: rewardPaidEvent, type: "event", position: { x: 420, y: 1120 },
      data: { label: "Event", name: "RewardPaid", params: [eventRow("user","address",true), eventRow("amount","uint256",false)] } satisfies EventNodeData },
    { id: lastUpdated, type: "mapping", position: { x: 420, y: 1260 },
      data: { label: "Mapping", name: "lastUpdated", keyType: "address", valueType: "uint256", visibility: "public" } satisfies MappingNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 0 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_stakingToken","IERC20"), row("_rewardToken","IERC20")], returns: [], extraModifiers: "",
        body: 'stakingToken = _stakingToken;\nrewardToken = _rewardToken;' } satisfies FunctionNodeData },
    // Rewards accrue with time: settle what an account has earned so far, then restart its clock.
    { id: accrueFn, type: "function", position: { x: 800, y: 220 },
      data: { label: "Function", name: "_accrue", isConstructor: false, visibility: "internal", stateMutability: "nonpayable",
        params: [row("account","address")], returns: [], extraModifiers: "",
        body: 'pendingRewards[account] = earned(account);\nlastUpdated[account] = block.timestamp;' } satisfies FunctionNodeData },
    { id: stakeFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "stake", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("amount","uint256")], returns: [], extraModifiers: "nonReentrant",
        body: 'require(amount > 0, "Cannot stake 0");\n_accrue(msg.sender);\nstakedBalance[msg.sender] += amount;\nstakingToken.transferFrom(msg.sender, address(this), amount);\nemit Staked(msg.sender, amount);' } satisfies FunctionNodeData },
    { id: withdrawFn, type: "function", position: { x: 800, y: 260 },
      data: { label: "Function", name: "withdraw", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("amount","uint256")], returns: [], extraModifiers: "nonReentrant",
        body: 'require(stakedBalance[msg.sender] >= amount, "Insufficient balance");\n_accrue(msg.sender);\nstakedBalance[msg.sender] -= amount;\nstakingToken.transfer(msg.sender, amount);\nemit Withdrawn(msg.sender, amount);' } satisfies FunctionNodeData },
    { id: earnedFn, type: "function", position: { x: 800, y: 480 },
      data: { label: "Function", name: "earned", isConstructor: false, visibility: "public", stateMutability: "view",
        params: [row("account","address")], returns: [row("","uint256")], extraModifiers: "",
        body: 'uint256 elapsed = block.timestamp - lastUpdated[account];\nreturn pendingRewards[account] + (stakedBalance[account] * rewardRate * elapsed) / 1e18;' } satisfies FunctionNodeData },
    { id: claimFn, type: "function", position: { x: 800, y: 660 },
      data: { label: "Function", name: "claimReward", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "nonReentrant",
        body: '_accrue(msg.sender);\nuint256 reward = pendingRewards[msg.sender];\nrequire(reward > 0, "Nothing to claim");\npendingRewards[msg.sender] = 0;\nrewardToken.transfer(msg.sender, reward);\nemit RewardPaid(msg.sender, reward);' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [stakingToken, rewardToken, rewardRate, balances, rewards, lastUpdated, stakedEvent, withdrawEvent, rewardPaidEvent, ctorFn, accrueFn, stakeFn, withdrawFn, earnedFn, claimFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 12. NFT Marketplace                                                 */
/* ------------------------------------------------------------------ */

function buildNFTMarketplace() {
  const cId          = id("contract");
  const feeVar       = id("variable");
  const listStruct   = id("struct");
  const listingsMap  = id("mapping");
  const listedEvent  = id("event");
  const soldEvent    = id("event");
  const listFn       = id("function");
  const buyFn        = id("function");
  const cancelFn     = id("function");
  const setFeeFn     = id("function");
  const withdrawFeesFn = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "NFTMarketplace", license: "MIT", pragma: "^0.8.24", inherits: "Ownable, ReentrancyGuard", baseConstructorCalls: "Ownable(msg.sender)" } satisfies ContractNodeData },
    { id: feeVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "platformFeeBps", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "250" } satisfies VariableNodeData },
    { id: listStruct, type: "struct", position: { x: 420, y: 200 },
      data: { label: "Struct", name: "Listing", fields: [row("seller","address"), row("nftContract","address"), row("tokenId","uint256"), row("price","uint256"), row("active","bool")] } satisfies StructNodeData },
    { id: listingsMap, type: "mapping", position: { x: 420, y: 460 },
      data: { label: "Mapping", name: "listings", keyType: "uint256", valueType: "Listing", visibility: "public" } satisfies MappingNodeData },
    { id: listedEvent, type: "event", position: { x: 420, y: 620 },
      data: { label: "Event", name: "ItemListed", params: [eventRow("listingId","uint256",true), eventRow("seller","address",true), eventRow("price","uint256",false)] } satisfies EventNodeData },
    { id: soldEvent, type: "event", position: { x: 420, y: 780 },
      data: { label: "Event", name: "ItemSold", params: [eventRow("listingId","uint256",true), eventRow("buyer","address",true), eventRow("price","uint256",false)] } satisfies EventNodeData },
    { id: listFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "listItem", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("nftContract","address"), row("tokenId","uint256"), row("price","uint256")], returns: [row("listingId","uint256")], extraModifiers: "",
        body: 'require(price > 0, "Price must be > 0");\nuint256 listingId = uint256(keccak256(abi.encodePacked(nftContract, tokenId, msg.sender)));\nlistings[listingId] = Listing({ seller: msg.sender, nftContract: nftContract, tokenId: tokenId, price: price, active: true });\nIERC721(nftContract).transferFrom(msg.sender, address(this), tokenId);\nemit ItemListed(listingId, msg.sender, price);\nreturn listingId;' } satisfies FunctionNodeData },
    { id: buyFn, type: "function", position: { x: 800, y: 300 },
      data: { label: "Function", name: "buyItem", isConstructor: false, visibility: "external", stateMutability: "payable",
        params: [row("listingId","uint256")], returns: [], extraModifiers: "nonReentrant",
        body: 'Listing storage listing = listings[listingId];\nrequire(listing.active, "Not active");\nrequire(msg.value == listing.price, "Wrong price");\nlisting.active = false;\nuint256 fee = msg.value * platformFeeBps / 10000;\npayable(listing.seller).transfer(msg.value - fee);\nIERC721(listing.nftContract).transferFrom(address(this), msg.sender, listing.tokenId);\nemit ItemSold(listingId, msg.sender, listing.price);' } satisfies FunctionNodeData },
    { id: cancelFn, type: "function", position: { x: 800, y: 560 },
      data: { label: "Function", name: "cancelListing", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("listingId","uint256")], returns: [], extraModifiers: "",
        body: 'Listing storage listing = listings[listingId];\nrequire(listing.seller == msg.sender, "Not seller");\nrequire(listing.active, "Not active");\nlisting.active = false;\nIERC721(listing.nftContract).transferFrom(address(this), msg.sender, listing.tokenId);' } satisfies FunctionNodeData },
    { id: setFeeFn, type: "function", position: { x: 800, y: 820 },
      data: { label: "Function", name: "setPlatformFee", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("newFeeBps","uint256")], returns: [], extraModifiers: "onlyOwner",
        body: 'require(newFeeBps <= 1000, "Fee above 10%");\nplatformFeeBps = newFeeBps;',
        docs: "Fee in basis points (250 = 2.5%). Applies to sales made after the change." } satisfies FunctionNodeData },
    { id: withdrawFeesFn, type: "function", position: { x: 800, y: 1080 },
      data: { label: "Function", name: "withdrawFees", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner nonReentrant",
        body: 'uint256 amount = address(this).balance;\nrequire(amount > 0, "No fees to withdraw");\n(bool ok, ) = payable(owner()).call{value: amount}("");\nrequire(ok, "Withdraw failed");',
        docs: "Sale proceeds are forwarded to sellers immediately, so the balance held here is all platform fees." } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [feeVar, listStruct, listingsMap, listedEvent, soldEvent, listFn, buyFn, cancelFn, setFeeFn, withdrawFeesFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 13. Token Timelock                                                  */
/* ------------------------------------------------------------------ */

function buildTokenTimelock() {
  const cId         = id("contract");
  const tokenVar    = id("variable");
  const benefVar    = id("variable");
  const releaseVar  = id("variable");
  const releasedVar = id("variable");
  const releaseEvent = id("event");
  const ctorFn      = id("function");
  const releaseFn   = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "TokenTimelock", license: "MIT", pragma: "^0.8.24", inherits: "", baseConstructorCalls: "" } satisfies ContractNodeData },
    { id: tokenVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "token", varType: "IERC20", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: benefVar, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "beneficiary", varType: "address", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: releaseVar, type: "variable", position: { x: 420, y: 360 },
      data: { label: "Variable", name: "releaseTime", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: releasedVar, type: "variable", position: { x: 420, y: 520 },
      data: { label: "Variable", name: "released", varType: "bool", visibility: "public", mutability: "mutable", initialValue: "false" } satisfies VariableNodeData },
    { id: releaseEvent, type: "event", position: { x: 420, y: 680 },
      data: { label: "Event", name: "TokensReleased", params: [eventRow("beneficiary","address",true), eventRow("amount","uint256",false)] } satisfies EventNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_token","address"), row("_beneficiary","address"), row("_releaseTime","uint256")], returns: [], extraModifiers: "",
        body: 'require(_releaseTime > block.timestamp, "Release time must be in future");\ntoken = IERC20(_token);\nbeneficiary = _beneficiary;\nreleaseTime = _releaseTime;' } satisfies FunctionNodeData },
    { id: releaseFn, type: "function", position: { x: 800, y: 280 },
      data: { label: "Function", name: "release", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "",
        body: 'require(block.timestamp >= releaseTime, "Tokens not yet unlocked");\nrequire(!released, "Already released");\nreleased = true;\nuint256 amount = token.balanceOf(address(this));\nrequire(amount > 0, "No tokens to release");\ntoken.transfer(beneficiary, amount);\nemit TokensReleased(beneficiary, amount);' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [tokenVar, benefVar, releaseVar, releasedVar, releaseEvent, ctorFn, releaseFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 14. Pausable ERC20                                                  */
/* ------------------------------------------------------------------ */

function buildPausableToken() {
  const cId      = id("contract");
  const ctorFn   = id("function");
  const mintFn   = id("function");
  const updateFn = id("function");
  const pauseFn  = id("function");
  const unpauseFn = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "PausableToken", license: "MIT", pragma: "^0.8.24", inherits: "ERC20, Ownable, Pausable", baseConstructorCalls: 'ERC20("PausableToken","PTKN") Ownable(msg.sender)' } satisfies ContractNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("initialSupply","uint256")], returns: [], extraModifiers: "", body: '_mint(msg.sender, initialSupply);' } satisfies FunctionNodeData },
    { id: mintFn, type: "function", position: { x: 800, y: 220 },
      data: { label: "Function", name: "mint", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("to","address"), row("amount","uint256")], returns: [], extraModifiers: "onlyOwner",
        body: '_mint(to, amount);' } satisfies FunctionNodeData },
    // OpenZeppelin v5 routes every mint, burn and transfer through _update, so
    // guarding it with whenNotPaused is what actually halts all token movement.
    { id: updateFn, type: "function", position: { x: 800, y: 300 },
      data: { label: "Function", name: "_update", isConstructor: false, visibility: "internal", stateMutability: "nonpayable",
        params: [row("from","address"), row("to","address"), row("value","uint256")], returns: [], extraModifiers: "override whenNotPaused",
        body: 'super._update(from, to, value);',
        docs: "Every transfer, mint and burn passes through here, so pausing blocks them all." } satisfies FunctionNodeData },
    { id: pauseFn, type: "function", position: { x: 800, y: 400 },
      data: { label: "Function", name: "pause", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner", body: '_pause();' } satisfies FunctionNodeData },
    { id: unpauseFn, type: "function", position: { x: 800, y: 560 },
      data: { label: "Function", name: "unpause", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner", body: '_unpause();' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [ctorFn, mintFn, updateFn, pauseFn, unpauseFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 15. Dutch Auction                                                   */
/* ------------------------------------------------------------------ */

function buildDutchAuction() {
  const cId        = id("contract");
  const startPrice = id("variable");
  const endPrice   = id("variable");
  const duration   = id("variable");
  const startAt    = id("variable");
  const nftVar     = id("variable");
  const nftIdVar   = id("variable");
  const soldVar    = id("variable");
  const soldEvent  = id("event");
  const ctorFn     = id("function");
  const priceFn    = id("function");
  const buyFn      = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "DutchAuction", license: "MIT", pragma: "^0.8.24", inherits: "Ownable", baseConstructorCalls: "Ownable(msg.sender)",
        docs: "The deployer owns the NFT being sold and must approve this contract for nftId before anyone calls buy()." } satisfies ContractNodeData },
    { id: startPrice, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "startingPrice", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: endPrice, type: "variable", position: { x: 420, y: 200 },
      data: { label: "Variable", name: "reservePrice", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: duration, type: "variable", position: { x: 420, y: 360 },
      data: { label: "Variable", name: "duration", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: startAt, type: "variable", position: { x: 420, y: 520 },
      data: { label: "Variable", name: "startAt", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "block.timestamp" } satisfies VariableNodeData },
    { id: nftVar, type: "variable", position: { x: 420, y: 680 },
      data: { label: "Variable", name: "nft", varType: "IERC721", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: nftIdVar, type: "variable", position: { x: 420, y: 840 },
      data: { label: "Variable", name: "nftId", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: soldVar, type: "variable", position: { x: 420, y: 1000 },
      data: { label: "Variable", name: "sold", varType: "bool", visibility: "public", mutability: "mutable", initialValue: "false" } satisfies VariableNodeData },
    { id: soldEvent, type: "event", position: { x: 420, y: 1160 },
      data: { label: "Event", name: "AuctionEnded", params: [eventRow("winner","address",true), eventRow("price","uint256",false)] } satisfies EventNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 0 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_startingPrice","uint256"), row("_reservePrice","uint256"), row("_duration","uint256"), row("_nft","IERC721"), row("_nftId","uint256")],
        returns: [], extraModifiers: "",
        body: 'require(_startingPrice >= _reservePrice, "Start price below reserve");\nrequire(_duration > 0, "Duration must be > 0");\nstartingPrice = _startingPrice;\nreservePrice = _reservePrice;\nduration = _duration;\nnft = _nft;\nnftId = _nftId;' } satisfies FunctionNodeData },
    { id: priceFn, type: "function", position: { x: 800, y: 40 },
      data: { label: "Function", name: "getPrice", isConstructor: false, visibility: "public", stateMutability: "view",
        params: [], returns: [row("","uint256")], extraModifiers: "",
        body: 'uint256 elapsed = block.timestamp - startAt;\nif (elapsed >= duration) return reservePrice;\nuint256 discount = (startingPrice - reservePrice) * elapsed / duration;\nreturn startingPrice - discount;' } satisfies FunctionNodeData },
    { id: buyFn, type: "function", position: { x: 800, y: 260 },
      data: { label: "Function", name: "buy", isConstructor: false, visibility: "external", stateMutability: "payable",
        params: [], returns: [], extraModifiers: "",
        body: 'require(!sold, "Auction ended");\nuint256 price = getPrice();\nrequire(msg.value >= price, "ETH < price");\nsold = true;\nif (msg.value - price > 0) payable(msg.sender).transfer(msg.value - price);\nnft.transferFrom(owner(), msg.sender, nftId);\npayable(owner()).transfer(price);\nemit AuctionEnded(msg.sender, price);' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [startPrice, endPrice, duration, startAt, nftVar, nftIdVar, soldVar, soldEvent, ctorFn, priceFn, buyFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 16. Role-Based Access Control                                       */
/* ------------------------------------------------------------------ */

function buildAccessControl() {
  const cId         = id("contract");
  const adminVar    = id("variable");
  const rolesMap    = id("mapping");
  const grantEvent  = id("event");
  const revokeEvent = id("event");
  const onlyAdminMod = id("modifier");
  const ctorFn      = id("function");
  const grantFn     = id("function");
  const revokeFn    = id("function");
  const hasRoleFn   = id("function");

  const nodes: FlowNode[] = [
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "RoleManager", license: "MIT", pragma: "^0.8.24", inherits: "", baseConstructorCalls: "" } satisfies ContractNodeData },
    { id: adminVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "admin", varType: "address", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: rolesMap, type: "mapping", position: { x: 420, y: 200 },
      data: { label: "Mapping", name: "roles", keyType: "bytes32", valueType: "mapping(address => bool)", visibility: "private" } satisfies MappingNodeData },
    { id: grantEvent, type: "event", position: { x: 420, y: 360 },
      data: { label: "Event", name: "RoleGranted", params: [eventRow("role","bytes32",true), eventRow("account","address",true)] } satisfies EventNodeData },
    { id: revokeEvent, type: "event", position: { x: 420, y: 520 },
      data: { label: "Event", name: "RoleRevoked", params: [eventRow("role","bytes32",true), eventRow("account","address",true)] } satisfies EventNodeData },
    { id: onlyAdminMod, type: "modifier", position: { x: 800, y: 40 },
      data: { label: "Modifier", name: "onlyAdmin", params: [], body: 'require(msg.sender == admin, "Not admin");\n_;' } satisfies ModifierNodeData },
    { id: ctorFn, type: "function", position: { x: 800, y: 180 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "", body: 'admin = msg.sender;' } satisfies FunctionNodeData },
    { id: grantFn, type: "function", position: { x: 800, y: 220 },
      data: { label: "Function", name: "grantRole", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("role","bytes32"), row("account","address")], returns: [], extraModifiers: "onlyAdmin",
        body: 'roles[role][account] = true;\nemit RoleGranted(role, account);' } satisfies FunctionNodeData },
    { id: revokeFn, type: "function", position: { x: 800, y: 420 },
      data: { label: "Function", name: "revokeRole", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("role","bytes32"), row("account","address")], returns: [], extraModifiers: "onlyAdmin",
        body: 'roles[role][account] = false;\nemit RoleRevoked(role, account);' } satisfies FunctionNodeData },
    { id: hasRoleFn, type: "function", position: { x: 800, y: 620 },
      data: { label: "Function", name: "hasRole", isConstructor: false, visibility: "public", stateMutability: "view",
        params: [row("role","bytes32"), row("account","address")], returns: [row("","bool")], extraModifiers: "",
        body: 'return roles[role][account];' } satisfies FunctionNodeData },
  ];
  const edges: FlowEdge[] = [adminVar, rolesMap, grantEvent, revokeEvent, onlyAdminMod, ctorFn, grantFn, revokeFn, hasRoleFn]
    .map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

/* ------------------------------------------------------------------ */
/* 17. Real Estate RWA — Fractional Property Token                    */
/* ------------------------------------------------------------------ */

function buildRealEstateRWA() {
  const cId = id("contract");

  // State
  const ownerVar        = id("variable");
  const propertyIdVar   = id("variable");
  const totalSharesVar  = id("variable");
  const sharesIssuedVar = id("variable");
  const assetValueVar   = id("variable");
  const metadataVar     = id("variable");
  const whitelistMap    = id("mapping");
  const frozenMap       = id("mapping");
  const balancesMap     = id("mapping");
  const pausedVar       = id("variable");

  // Struct
  const propStruct = id("struct");

  // Events
  const mintEvent      = id("event");
  const transferEvent  = id("event");
  const freezeEvent    = id("event");
  const pauseEvent     = id("event");
  const whitelistEvent = id("event");

  // Modifiers
  const onlyOwnerMod    = id("modifier");
  const whenNotPausedMod = id("modifier");
  const onlyWhitelistedMod = id("modifier");

  // Functions
  const ctorFn       = id("function");
  const whitelistFn  = id("function");
  const mintFn       = id("function");
  const transferFn   = id("function");
  const freezeFn     = id("function");
  const pauseFn      = id("function");
  const unpauseFn    = id("function");
  const balanceOfFn  = id("function");
  const seizeSharesFn = id("function");

  const nodes: FlowNode[] = [
    // Contract
    { id: cId, type: "contract", position: { x: 40, y: 40 },
      data: { label: "Contract", name: "RealEstateToken", license: "MIT", pragma: "^0.8.24",
        inherits: "", baseConstructorCalls: "" } satisfies ContractNodeData },

    // ── State variables ──────────────────────────────────────────────
    { id: ownerVar, type: "variable", position: { x: 420, y: 0 },
      data: { label: "Variable", name: "owner", varType: "address", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    // Solidity can't store a string as immutable, so propertyId is a plain
    // state variable that is only ever written in the constructor.
    { id: propertyIdVar, type: "variable", position: { x: 420, y: 40 },
      data: { label: "Variable", name: "propertyId", varType: "string", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: totalSharesVar, type: "variable", position: { x: 420, y: 180 },
      data: { label: "Variable", name: "totalShares", varType: "uint256", visibility: "public", mutability: "immutable", initialValue: "" } satisfies VariableNodeData },
    { id: sharesIssuedVar, type: "variable", position: { x: 420, y: 250 },
      data: { label: "Variable", name: "sharesIssued", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: assetValueVar, type: "variable", position: { x: 420, y: 320 },
      data: { label: "Variable", name: "assetValueUSD", varType: "uint256", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: metadataVar, type: "variable", position: { x: 420, y: 460 },
      data: { label: "Variable", name: "legalDocumentURI", varType: "string", visibility: "public", mutability: "mutable", initialValue: "" } satisfies VariableNodeData },
    { id: pausedVar, type: "variable", position: { x: 420, y: 600 },
      data: { label: "Variable", name: "paused", varType: "bool", visibility: "public", mutability: "mutable", initialValue: "false" } satisfies VariableNodeData },

    // ── Mappings ─────────────────────────────────────────────────────
    { id: balancesMap, type: "mapping", position: { x: 420, y: 740 },
      data: { label: "Mapping", name: "shares", keyType: "address", valueType: "uint256", visibility: "public" } satisfies MappingNodeData },
    { id: whitelistMap, type: "mapping", position: { x: 420, y: 900 },
      data: { label: "Mapping", name: "whitelisted", keyType: "address", valueType: "bool", visibility: "public" } satisfies MappingNodeData },
    { id: frozenMap, type: "mapping", position: { x: 420, y: 1060 },
      data: { label: "Mapping", name: "frozen", keyType: "address", valueType: "bool", visibility: "public" } satisfies MappingNodeData },

    // ── Struct ───────────────────────────────────────────────────────
    { id: propStruct, type: "struct", position: { x: 420, y: 1220 },
      data: { label: "Struct", name: "PropertyDetails", fields: [
        row("streetAddress", "string"),
        row("country",       "string"),
        row("sqMeters",      "uint256"),
        row("yearBuilt",     "uint256"),
        row("verified",      "bool"),
      ] } satisfies StructNodeData },

    // ── Events ───────────────────────────────────────────────────────
    { id: mintEvent, type: "event", position: { x: 420, y: 1480 },
      data: { label: "Event", name: "SharesMinted", params: [
        eventRow("to",     "address", true),
        eventRow("amount", "uint256", false),
      ] } satisfies EventNodeData },
    { id: transferEvent, type: "event", position: { x: 420, y: 1620 },
      data: { label: "Event", name: "SharesTransferred", params: [
        eventRow("from",   "address", true),
        eventRow("to",     "address", true),
        eventRow("amount", "uint256", false),
      ] } satisfies EventNodeData },
    { id: freezeEvent, type: "event", position: { x: 420, y: 1760 },
      data: { label: "Event", name: "AccountFrozen", params: [
        eventRow("account", "address", true),
        eventRow("frozen",  "bool",    false),
      ] } satisfies EventNodeData },
    { id: pauseEvent, type: "event", position: { x: 420, y: 1900 },
      data: { label: "Event", name: "ContractPaused", params: [
        eventRow("paused", "bool", false),
      ] } satisfies EventNodeData },
    { id: whitelistEvent, type: "event", position: { x: 420, y: 2040 },
      data: { label: "Event", name: "InvestorWhitelisted", params: [
        eventRow("investor", "address", true),
        eventRow("status",   "bool",    false),
      ] } satisfies EventNodeData },

    // ── Modifiers ────────────────────────────────────────────────────
    { id: onlyOwnerMod, type: "modifier", position: { x: 800, y: 40 },
      data: { label: "Modifier", name: "onlyOwner", params: [],
        body: 'require(msg.sender == owner, "Not owner");\n_;' } satisfies ModifierNodeData },
    { id: whenNotPausedMod, type: "modifier", position: { x: 800, y: 220 },
      data: { label: "Modifier", name: "whenNotPaused", params: [],
        body: 'require(!paused, "Contract is paused");\n_;' } satisfies ModifierNodeData },
    { id: onlyWhitelistedMod, type: "modifier", position: { x: 800, y: 400 },
      data: { label: "Modifier", name: "onlyWhitelisted", params: [],
        body: 'require(whitelisted[msg.sender], "Not a whitelisted investor");\n_;' } satisfies ModifierNodeData },

    // ── Functions ────────────────────────────────────────────────────
    { id: ctorFn, type: "function", position: { x: 800, y: 580 },
      data: { label: "Function", name: "constructor", isConstructor: true, visibility: "public", stateMutability: "nonpayable",
        params: [row("_propertyId","string"), row("_totalShares","uint256"), row("_assetValueUSD","uint256"), row("_legalDocumentURI","string")],
        returns: [], extraModifiers: "",
        body: 'owner = msg.sender;\npropertyId = _propertyId;\ntotalShares = _totalShares;\nassetValueUSD = _assetValueUSD;\nlegalDocumentURI = _legalDocumentURI;\n// Whitelist deployer by default\nwhitelisted[msg.sender] = true;' } satisfies FunctionNodeData },

    { id: whitelistFn, type: "function", position: { x: 800, y: 840 },
      data: { label: "Function", name: "setWhitelisted", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("investor","address"), row("status","bool")],
        returns: [], extraModifiers: "onlyOwner",
        body: 'whitelisted[investor] = status;\nemit InvestorWhitelisted(investor, status);' } satisfies FunctionNodeData },

    { id: mintFn, type: "function", position: { x: 800, y: 1040 },
      data: { label: "Function", name: "mintShares", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("to","address"), row("amount","uint256")],
        returns: [], extraModifiers: "onlyOwner",
        body: 'require(whitelisted[to], "Recipient not whitelisted");\nrequire(!frozen[to], "Recipient account is frozen");\nrequire(sharesIssued + amount <= totalShares, "Exceeds total shares");\nsharesIssued += amount;\nshares[to] += amount;\nemit SharesMinted(to, amount);' } satisfies FunctionNodeData },

    { id: transferFn, type: "function", position: { x: 800, y: 1260 },
      data: { label: "Function", name: "transferShares", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("to","address"), row("amount","uint256")],
        returns: [], extraModifiers: "whenNotPaused onlyWhitelisted",
        body: 'require(whitelisted[to], "Recipient not whitelisted");\nrequire(!frozen[msg.sender], "Sender account is frozen");\nrequire(!frozen[to], "Recipient account is frozen");\nrequire(shares[msg.sender] >= amount, "Insufficient shares");\nshares[msg.sender] -= amount;\nshares[to] += amount;\nemit SharesTransferred(msg.sender, to, amount);' } satisfies FunctionNodeData },

    { id: freezeFn, type: "function", position: { x: 800, y: 1500 },
      data: { label: "Function", name: "setFrozen", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("account","address"), row("isFrozen","bool")],
        returns: [], extraModifiers: "onlyOwner",
        body: 'frozen[account] = isFrozen;\nemit AccountFrozen(account, isFrozen);' } satisfies FunctionNodeData },

    { id: seizeSharesFn, type: "function", position: { x: 800, y: 1700 },
      data: { label: "Function", name: "seizeShares", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [row("from","address"), row("to","address"), row("amount","uint256")],
        returns: [], extraModifiers: "onlyOwner",
        body: 'require(frozen[from], "Account must be frozen to seize");\nrequire(shares[from] >= amount, "Insufficient shares to seize");\nshares[from] -= amount;\nshares[to] += amount;\nemit SharesTransferred(from, to, amount);' } satisfies FunctionNodeData },

    { id: pauseFn, type: "function", position: { x: 800, y: 1900 },
      data: { label: "Function", name: "pause", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner",
        body: 'paused = true;\nemit ContractPaused(true);' } satisfies FunctionNodeData },

    { id: unpauseFn, type: "function", position: { x: 800, y: 2060 },
      data: { label: "Function", name: "unpause", isConstructor: false, visibility: "external", stateMutability: "nonpayable",
        params: [], returns: [], extraModifiers: "onlyOwner",
        body: 'paused = false;\nemit ContractPaused(false);' } satisfies FunctionNodeData },

    { id: balanceOfFn, type: "function", position: { x: 800, y: 2220 },
      data: { label: "Function", name: "shareValueUSD", isConstructor: false, visibility: "public", stateMutability: "view",
        params: [row("investor","address")], returns: [row("","uint256")], extraModifiers: "",
        body: 'if (totalShares == 0) return 0;\nreturn (shares[investor] * assetValueUSD) / totalShares;' } satisfies FunctionNodeData },
  ];

  const memberIds = [
    ownerVar, propertyIdVar, totalSharesVar, sharesIssuedVar, assetValueVar, metadataVar, pausedVar,
    balancesMap, whitelistMap, frozenMap,
    propStruct,
    mintEvent, transferEvent, freezeEvent, pauseEvent, whitelistEvent,
    onlyOwnerMod, whenNotPausedMod, onlyWhitelistedMod,
    ctorFn, whitelistFn, mintFn, transferFn, freezeFn, seizeSharesFn, pauseFn, unpauseFn, balanceOfFn,
  ];

  const edges: FlowEdge[] = memberIds.map((t) => ({ id: id("e"), source: cId, target: t, style: { strokeWidth: 2 } }));
  return { nodes, edges };
}

export const BUILTIN_TEMPLATES: Template[] = [
  { key: "staking-token",    title: "Staking Token",          description: "ERC20 token where holders lock tokens for 30 days to stake",                     build: buildStakingToken },
  { key: "erc20-token",      title: "ERC20 Token",            description: "Simple mintable & burnable token, owner-controlled minting",                     build: buildErc20Token },
  { key: "nft-collection",   title: "NFT Collection",         description: "ERC721 collection with sequential owner-only minting",                           build: buildNftCollection },
  { key: "simple-voting",    title: "Simple Voting",          description: "Owner-created proposals, one vote per address",                                  build: buildSimpleVoting },
  { key: "escrow",           title: "Escrow",                 description: "Buyer/seller/arbiter escrow releasing or refunding ETH",                         build: buildEscrow },
  { key: "vesting-wallet",   title: "ETH Vesting Wallet",     description: "Linear ETH vesting to a beneficiary over a fixed duration",                     build: buildVestingWallet },
  { key: "multisig-wallet",  title: "Multisig Wallet",        description: "M-of-N multi-signature wallet — submit, confirm, then execute transactions",     build: buildMultisig },
  { key: "crowdsale",        title: "ERC20 Crowdsale",        description: "ICO contract selling tokens for ETH at a fixed rate with a hard cap",            build: buildCrowdsale },
  { key: "multi-token",      title: "ERC1155 Multi-Token",    description: "Fungible and non-fungible tokens in one contract with batch mint support",       build: buildMultiToken },
  { key: "dao",              title: "DAO Governor",           description: "On-chain governance — propose, vote with token weight, execute passed proposals", build: buildDAO },
  { key: "yield-farm",       title: "Yield Farm",             description: "Stake one token, earn another — deposit, withdraw, and claim rewards",           build: buildYieldFarm },
  { key: "nft-marketplace",  title: "NFT Marketplace",        description: "List ERC721s for sale, buy with ETH, cancel listings, with platform fee",       build: buildNFTMarketplace },
  { key: "token-timelock",   title: "Token Timelock",         description: "Lock ERC20 tokens for a beneficiary until a timestamp then release all at once", build: buildTokenTimelock },
  { key: "pausable-token",   title: "Pausable Token",         description: "ERC20 with an emergency pause switch that halts all transfers instantly",        build: buildPausableToken },
  { key: "dutch-auction",    title: "Dutch Auction",          description: "NFT auction where price falls over time until someone buys at the current rate",  build: buildDutchAuction },
  { key: "access-control",   title: "Role-Based Access",      description: "Grant and revoke arbitrary roles per address — lightweight RBAC from scratch",   build: buildAccessControl },
  { key: "real-estate-rwa",  title: "Real Estate RWA",        description: "Fractional property token — whitelisted investors, freeze/seize, pause, legal doc URI", build: buildRealEstateRWA },
];

/** The hand-built templates first, then the ones generated from Solidity sources (scripts/template-sources.ts). */
export const TEMPLATES: Template[] = [...BUILTIN_TEMPLATES, ...EXTRA_TEMPLATES];

/* ------------------------------------------------------------------ */
/* Auto-layout                                                         */
/* ------------------------------------------------------------------ */

/**
 * Rendered size of each node type at zoom 1. These were measured in the real
 * browser (every template and import example) rather than guessed — body and
 * code areas have a fixed number of rows, so heights only depend on how many
 * parameter / field rows a node has.
 */
const NODE_WIDTH: Record<string, number> = {
  contract: 270,
  variable: 240,
  mapping: 250,
  event: 270,
  struct: 260,
  modifier: 260,
  function: 290,
  custom: 330,
  note: 260,
};

/** Height of a list editor with k rows: nothing extra when empty, 7px for the first row, 26px after. */
const listRows = (k: number) => (k > 0 ? 26 * k - 19 : 0);

function estimateHeight(node: FlowNode): number {
  const d = node.data as unknown as Record<string, unknown>;
  const rows = (key: string) => (Array.isArray(d[key]) ? (d[key] as unknown[]).length : 0);
  const SAFETY = 8; // font differences between browsers can wrap a line of hint text
  switch (node.type) {
    case "contract": {
      const kind = (d.kind as string) ?? "contract";
      return (kind === "library" ? 330 : kind === "interface" ? 380 : 431) + SAFETY;
    }
    case "variable":
      return 282 + SAFETY;
    case "mapping":
      return 231 + SAFETY;
    case "struct":
      return 171 + listRows(rows("fields")) + SAFETY;
    case "event":
      return 171 + listRows(rows("params")) + SAFETY;
    case "modifier":
      return 390 + listRows(rows("params")) + SAFETY;
    case "function": {
      const special = d.special as string | undefined;
      const body = d.noBody ? 0 : 104;
      if (special === "receive") return 349 + SAFETY;
      if (special === "fallback") return 349 + 52 + SAFETY;
      if (d.isConstructor) return 334 + body + listRows(rows("params")) + SAFETY;
      return 446 + body + listRows(rows("params")) + listRows(rows("returns")) + SAFETY;
    }
    case "custom":
      return 358 + SAFETY;
    default:
      return 180;
  }
}

/** Measured size from React Flow when the node has been rendered, otherwise the estimate. */
function heightOf(node: FlowNode): number {
  if (isSolType(node.type)) return typeof node.height === "number" && node.height > 0 ? node.height : solEstimateHeight(node);
  return typeof node.height === "number" && node.height > 0 ? node.height : estimateHeight(node);
}
function widthOf(node: FlowNode): number {
  if (typeof node.width === "number" && node.width > 0) return node.width;
  return NODE_WIDTH[node.type as string] ?? 280;
}

export { estimateHeight, heightOf };

const STATE_TYPES = new Set(["variable", "struct", "mapping", "event", "custom"]);
const LOGIC_TYPES = new Set(["function", "modifier"]);

/**
 * Re-positions nodes so they never overlap.
 *
 * - Contracts sit in a left column; each contract's block is as tall as its
 *   tallest column, so several contracts stack cleanly.
 * - State members (variables, structs, mappings, events, custom code) fill
 *   grid columns to the right of their contract, logic (functions, modifiers)
 *   fills the columns after that. Members keep their node order, so imported
 *   code reads top-to-bottom, left-to-right like the source.
 * - File-level Custom nodes (imports, enums, errors…) go in a column further left.
 * - Anything unconnected lands in a row underneath.
 */
export function autoLayout(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  if (nodes.some((n) => isSolType(n.type))) return solanaLayout(nodes, edges);
  const GAP = 28; // vertical space between stacked nodes
  const COL_GAP = 50; // horizontal space between columns
  const BLOCK_GAP = 80; // vertical space between contracts
  const ROWS_PER_COLUMN = 6;
  const CONTRACT_X = 40;
  const FILE_X = -400;

  const positions = new Map<string, { x: number; y: number }>();
  const isCustomOf = (n: FlowNode, scope: string) =>
    n.type === "custom" && ((n.data as { scope?: string }).scope ?? "member") === scope;

  // File-level custom nodes (header / file scope).
  let fileY = 40;
  for (const n of nodes) {
    if (isCustomOf(n, "header") || isCustomOf(n, "file")) {
      positions.set(n.id, { x: FILE_X, y: fileY });
      fileY += heightOf(n) + GAP;
    }
  }

  // Fills columns of ROWS_PER_COLUMN nodes; each column is as wide as its widest node.
  const stackColumns = (
    members: FlowNode[],
    x0: number,
    y0: number
  ): { width: number; height: number } => {
    const columns = Math.ceil(members.length / ROWS_PER_COLUMN);
    let x = x0;
    let tallest = 0;
    for (let c = 0; c < columns; c++) {
      let y = y0;
      let colWidth = 0;
      for (const n of members.slice(c * ROWS_PER_COLUMN, (c + 1) * ROWS_PER_COLUMN)) {
        positions.set(n.id, { x, y });
        y += heightOf(n) + GAP;
        colWidth = Math.max(colWidth, widthOf(n));
      }
      tallest = Math.max(tallest, y - y0 - GAP);
      x += colWidth + COL_GAP;
    }
    return { width: x - x0, height: tallest };
  };

  let blockY = 40;
  for (const contract of nodes.filter((n) => n.type === "contract")) {
    const memberIds = new Set(
      edges.filter((e) => e.source === contract.id).map((e) => e.target)
    );
    const members = nodes.filter(
      (n) => memberIds.has(n.id) && !positions.has(n.id) && n.type !== "note"
    );

    const state = members.filter((n) => STATE_TYPES.has(n.type as string));
    const logic = members.filter((n) => LOGIC_TYPES.has(n.type as string));

    positions.set(contract.id, { x: CONTRACT_X, y: blockY });

    const stateX = CONTRACT_X + widthOf(contract) + 110;
    const stateBox = stackColumns(state, stateX, blockY);
    const logicBox = stackColumns(logic, stateX + stateBox.width, blockY);

    const height = Math.max(heightOf(contract), stateBox.height, logicBox.height);
    blockY += height + BLOCK_GAP;
  }

  // Anything still unplaced goes in a row below.
  let orphanX = CONTRACT_X;
  for (const n of nodes) {
    if (positions.has(n.id)) continue;
    positions.set(n.id, { x: orphanX, y: blockY });
    orphanX += widthOf(n) + COL_GAP;
  }

  return nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position }));
}
