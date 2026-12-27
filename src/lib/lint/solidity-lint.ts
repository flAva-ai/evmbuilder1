import { parse } from "@solidity-parser/parser";
import { buildReport, lineSnippet, type LintFinding, type LintReport, type RuleInfo, type Severity } from "./types";

/* A rule-based reader for Solidity. It is a first pass that costs nothing to run, not a replacement for an
 * audit: it looks for well-known patterns and will miss logic errors and report a few false positives. */

export const SOLIDITY_RULES: RuleInfo[] = [
  { id: "tx-origin", title: "tx.origin used for authorization" },
  { id: "reentrancy", title: "State changed after an external call" },
  { id: "unchecked-call", title: "Result of a low-level call ignored" },
  { id: "delegatecall", title: "delegatecall" },
  { id: "selfdestruct", title: "selfdestruct" },
  { id: "access-control", title: "Privileged function anyone can call" },
  { id: "weak-randomness", title: "Block data used as randomness" },
  { id: "timestamp", title: "block.timestamp in a condition" },
  { id: "old-compiler", title: "Compiler older than 0.8 (no overflow checks)" },
  { id: "floating-pragma", title: "Floating pragma" },
  { id: "send-transfer", title: "send / transfer forward only 2300 gas" },
  { id: "divide-before-multiply", title: "Division before multiplication" },
  { id: "unbounded-loop", title: "Loop over an array that can grow" },
  { id: "ecrecover", title: "ecrecover without a zero-address check" },
  { id: "inline-assembly", title: "Inline assembly" },
  { id: "unchecked-erc20", title: "ERC-20 transfer result ignored" },
  { id: "strict-balance", title: "Strict equality on the contract balance" },
  { id: "msg-value-loop", title: "msg.value used inside a loop" },
  { id: "signature-replay", title: "Signature checked but never marked used" },
  { id: "arbitrary-send", title: "Ether sent to an address the caller chooses" },
  { id: "shadowing", title: "Local variable hides a state variable" },
  { id: "unprotected-implementation", title: "Upgradeable implementation can be initialized by anyone" },
  { id: "centralization", title: "Owner can mint without limit" },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const isNode = (v: unknown): v is Node => !!v && typeof v === "object" && typeof (v as Node).type === "string";

/** Depth-first walk of every AST node below (and including) `node`; `visit` returns false to skip a subtree. */
function walk(node: unknown, visit: (n: Node, parent: Node | null) => boolean | void, parent: Node | null = null) {
  if (Array.isArray(node)) {
    for (const c of node) walk(c, visit, parent);
    return;
  }
  if (!isNode(node)) return;
  if (visit(node, parent) === false) return;
  for (const [k, v] of Object.entries(node)) {
    if (k === "loc" || k === "range") continue;
    if (v && typeof v === "object") walk(v, visit, node);
  }
}

const lineOf = (n: Node): number | undefined => n?.loc?.start?.line;
const startOf = (n: Node): number => (Array.isArray(n?.range) ? n.range[0] : 0);

const ASSIGN_OPS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "|=", "&=", "^=", "<<=", ">>="]);

/** The variable at the root of `a[b].c` style expressions. */
function rootName(e: Node): string | null {
  let cur = e;
  for (let i = 0; i < 20 && cur; i++) {
    if (cur.type === "Identifier") return cur.name;
    if (cur.type === "IndexAccess") cur = cur.base;
    else if (cur.type === "MemberAccess") cur = cur.expression;
    else if (cur.type === "TupleExpression" && cur.components?.length === 1) cur = cur.components[0];
    else return null;
  }
  return null;
}

/** The call's target when `e` is `x.name(...)` or `x.name{...}(...)`. */
function memberCall(e: Node): { member: string; target: Node; args: Node[] } | null {
  if (e?.type !== "FunctionCall") return null;
  let callee = e.expression;
  if (callee?.type === "NameValueExpression") callee = callee.expression;
  if (callee?.type !== "MemberAccess") return null;
  return { member: callee.memberName, target: callee.expression, args: e.arguments ?? [] };
}

const TOKEN_CALLS = new Set(["transferFrom", "safeTransfer", "safeTransferFrom", "transferAndCall", "mint", "burn"]);

const isMsgSender = (n: Node) =>
  (n?.type === "MemberAccess" && n.memberName === "sender" && n.expression?.type === "Identifier" && n.expression.name === "msg") ||
  (n?.type === "FunctionCall" && n.expression?.type === "Identifier" && n.expression.name === "_msgSender");
const isTxOrigin = (n: Node) => n?.type === "MemberAccess" && n.memberName === "origin" && n.expression?.type === "Identifier" && n.expression.name === "tx";
const isBlockMember = (n: Node, ...names: string[]) =>
  n?.type === "MemberAccess" && n.expression?.type === "Identifier" && n.expression.name === "block" && names.includes(n.memberName);

function containsNode(root: Node, pred: (n: Node) => boolean): boolean {
  let hit = false;
  walk(root, (n) => {
    if (hit) return false;
    if (pred(n)) hit = true;
  });
  return hit;
}

/** Conditions of require/assert/if/while/ternary inside a body: where authorization and time checks happen. */
function conditionsIn(body: Node): Node[] {
  const out: Node[] = [];
  walk(body, (n) => {
    if (n.type === "IfStatement" || n.type === "WhileStatement" || n.type === "DoWhileStatement") out.push(n.condition);
    if (n.type === "Conditional") out.push(n.condition);
    if (n.type === "ForStatement" && n.conditionExpression) out.push(n.conditionExpression);
    if (n.type === "FunctionCall" && n.expression?.type === "Identifier" && ["require", "assert"].includes(n.expression.name) && n.arguments?.[0]) out.push(n.arguments[0]);
  });
  return out;
}

// Names that suggest an administrator's job. Case-sensitive on purpose: the word must end where a new
// camelCase word starts, so "settle" doesn't match "set".
const ADMIN_NAME = /^(set|update|change|mint|pause|unpause|upgrade|selfdestruct|kill|destroy|shutdown|emergency|sweep|rescue|recover|grant|revoke|initialize|init|configure|setup|authorize|whitelist|blacklist|freeze|unfreeze|transferOwnership|renounceOwnership|withdrawAll|drain)(?![a-z])/;
const USER_NAME = /^(withdraw|burn|claim|redeem)(?![a-z])/;
const GUARD_MODIFIER = /only|auth|restricted|role|admin|owner|governance|guardian|operator|whenInitialized|initializer|reinitializer/i;

export function lintSolidity(source: string): LintReport {
  let ast: Node;
  try {
    ast = parse(source, { loc: true, range: true, tolerant: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message.split("\n")[0] : "The code couldn't be read.";
    return buildReport("solidity", [], SOLIDITY_RULES, msg);
  }

  const findings: LintFinding[] = [];
  const add = (rule: string, severity: Severity, node: Node, title: string, description: string, recommendation: string, scope?: string) => {
    const line = lineOf(node);
    findings.push({ id: `${rule}:${scope ?? ""}:${line ?? 0}`, rule, severity, title, description, recommendation, line, snippet: lineSnippet(source, line), scope });
  };

  /* ---- file level ---- */
  for (const p of ast.children.filter((c: Node) => c.type === "PragmaDirective" && c.name === "solidity")) {
    const v = String(p.value ?? "").trim();
    if (/[\^~>]/.test(v)) {
      add("floating-pragma", "info", p, "Floating pragma", `The compiler version is a range (${v}), so the contract can be built with a different version than the one you tested.`, "Pin the pragma to the exact version you compiled and tested with, for example pragma solidity 0.8.28;.");
    }
    const exact = /^[\^~]?\s*0\.(\d+)\.\d+$/.exec(v);
    if (exact && Number(exact[1]) < 8) {
      add("old-compiler", "medium", p, "Compiler older than 0.8", `Solidity ${v} doesn't check arithmetic for overflow and underflow.`, "Move to 0.8 or later, or use SafeMath on every arithmetic operation.");
    }
  }

  const contracts: Node[] = ast.children.filter((c: Node) => c.type === "ContractDefinition");

  // State variables typed as an NFT (ERC-721/1155): their transferFrom returns nothing, so there is no result to ignore.
  const nftVars = new Set<string>();
  for (const ct of contracts) for (const sn of ct.subNodes ?? []) if (sn.type === "StateVariableDeclaration") for (const v of sn.variables) if (/721|1155/.test(String(v.typeName?.namePath ?? ""))) nftVars.add(v.name);

  // State variable names by contract, so a write in a derived contract to a parent's variable is still seen.
  const stateVarsOf = (c: Node): Set<string> => {
    const out = new Set<string>();
    const seen = new Set<string>();
    const visit = (ct: Node) => {
      if (!ct || seen.has(ct.name)) return;
      seen.add(ct.name);
      for (const sn of ct.subNodes) if (sn.type === "StateVariableDeclaration") for (const v of sn.variables) if (!v.isDeclaredConst && !v.isImmutable) out.add(v.name);
      for (const b of ct.baseContracts ?? []) visit(contracts.find((x) => x.name === b.baseName.namePath));
    };
    visit(c);
    return out;
  };

  for (const contract of contracts) {
    if (contract.kind === "interface") continue;
    const stateVars = stateVarsOf(contract);

    const analyse = (fn: Node, label: string) => {
      const body = fn.body;
      if (!body) return;
      const isCtor = fn.isConstructor;
      const mods: string[] = (fn.modifiers ?? []).map((m: Node) => m.name);
      const nonReentrant = mods.some((m) => /nonReentrant|noReentrancy|lock/i.test(m));
      const scope = `${contract.name}.${label}`;

      /* ---- single pass over the body ---- */
      const conds = conditionsIn(body);
      const inCond = new Set<Node>();
      for (const c of conds) walk(c, (x) => void inCond.add(x));
      const externalCalls: { node: Node; kind: "eth" | "token"; start: number }[] = [];
      const stateWrites: { node: Node; name: string; start: number }[] = [];

      walk(body, (n, parent) => {
        // tx.origin
        if (isTxOrigin(n)) {
          const authz = inCond.has(n);
          add("tx-origin", authz ? "high" : "medium", n, "tx.origin used for authorization", authz ? "A check on tx.origin can be passed by a malicious contract that the owner is tricked into calling." : "tx.origin is the wallet that started the whole transaction, not the caller. Using it for anything but logging is unsafe.", "Use msg.sender to identify the caller.", scope);
        }
        // block data
        if (isBlockMember(n, "difficulty", "prevrandao", "coinbase") || (n.type === "FunctionCall" && n.expression?.type === "Identifier" && n.expression.name === "blockhash")) {
          add("weak-randomness", "medium", n, "Block data used as randomness", "Validators and other contracts can predict or influence block values, so they are not safe sources of randomness.", "Use a verifiable random function (for example Chainlink VRF) or a commit-reveal scheme.", scope);
        }
        if (inCond.has(n) && (isBlockMember(n, "timestamp") || (n.type === "Identifier" && n.name === "now" && parent?.type !== "MemberAccess"))) {
          add("timestamp", "low", n, "block.timestamp in a condition", "A block producer can move the timestamp by several seconds, which matters for anything that depends on exact timing.", "Don't rely on the timestamp for tight windows or randomness. Seconds of drift should never change who wins.", scope);
        }
        if (n.type === "AssemblyBlock" || n.type === "InlineAssemblyStatement") {
          add("inline-assembly", "info", n, "Inline assembly", "Assembly skips the compiler's safety checks: bounds, overflow, type and memory-safety.", "Keep assembly small, document it, and have it reviewed by someone who knows the EVM.", scope);
        }
        if (n.type === "FunctionCall" && n.expression?.type === "Identifier") {
          if (n.expression.name === "selfdestruct" || n.expression.name === "suicide") {
            add("selfdestruct", "medium", n, "selfdestruct", "selfdestruct removes the contract (and is deprecated since Cancun, where it no longer deletes code in most cases). A path to it that isn't tightly restricted can destroy a user's funds.", "Remove it, or restrict it to a multisig and document it.", scope);
          }
          if (n.expression.name === "ecrecover") {
            const guarded = /address\(\s*(0|0x0+)\s*\)/.test(source.slice(fn.range?.[0] ?? 0, (fn.range?.[1] ?? 0) + 1));
            if (!guarded) add("ecrecover", "medium", n, "ecrecover without a zero-address check", "ecrecover returns the zero address for an invalid signature. If that address matters, a bad signature can look valid.", "Reject a zero result, or use OpenZeppelin's ECDSA.recover, which reverts.", scope);
          }
        }

        const call = memberCall(n);
        if (call) {
          if (call.member === "delegatecall") {
            add("delegatecall", "medium", n, "delegatecall", "delegatecall runs another contract's code with this contract's storage. If the target can be chosen by a caller, it can take over the contract.", "Only delegatecall to a fixed, trusted address. Prefer a standard proxy pattern from OpenZeppelin.", scope);
          }
          if ((call.member === "send" && call.args.length === 1) || (call.member === "transfer" && call.args.length === 1)) {
            add("send-transfer", "low", n, "send / transfer forward only 2300 gas", "The 2300 gas stipend can be too small for a receiving contract, and gas costs can change, so payouts may start failing.", "Use call{value: amount}(\"\") and check the result, with reentrancy protection.", scope);
          }
          if (call.member === "call" || call.member === "send" || (call.member === "transfer" && call.args.length === 1)) externalCalls.push({ node: n, kind: "eth", start: startOf(n) });
          else if (call.member === "delegatecall" || call.member === "staticcall") {
            /* not a state-changing reentrancy path worth reporting here */
          } else if (TOKEN_CALLS.has(call.member) || (call.member === "transfer" && call.args.length === 2)) {
            externalCalls.push({ node: n, kind: "token", start: startOf(n) });
          }
        }

        // state writes
        if (n.type === "BinaryOperation" && ASSIGN_OPS.has(n.operator)) {
          const name = rootName(n.left);
          if (name && stateVars.has(name)) stateWrites.push({ node: n, name, start: startOf(n) });
        } else if (n.type === "UnaryOperation" && ["++", "--", "delete"].includes(n.operator)) {
          const name = rootName(n.subExpression);
          if (name && stateVars.has(name)) stateWrites.push({ node: n, name, start: startOf(n) });
        } else if (call && (call.member === "push" || call.member === "pop")) {
          const name = rootName(call.target);
          if (name && stateVars.has(name)) stateWrites.push({ node: n, name, start: startOf(n) });
        }

        // division before multiplication
        if (n.type === "BinaryOperation" && n.operator === "*") {
          const unwrap = (e: Node): Node => (e?.type === "TupleExpression" && e.components?.length === 1 ? unwrap(e.components[0]) : e);
          const l = unwrap(n.left);
          const r = unwrap(n.right);
          if ((l?.type === "BinaryOperation" && l.operator === "/") || (r?.type === "BinaryOperation" && r.operator === "/")) {
            add("divide-before-multiply", "low", n, "Division before multiplication", "Integer division rounds down, so dividing first throws away precision that the multiplication can't recover.", "Multiply first, then divide: (a * b) / c.", scope);
          }
        }

        // ERC-20 transfer whose result is ignored (tokens like USDT return nothing, others return false instead of reverting)
        if (n.type === "ExpressionStatement") {
          const c2 = memberCall(n.expression);
          if (c2 && !nftVars.has(rootName(c2.target) ?? "") && ((c2.member === "transfer" && c2.args.length === 2) || (c2.member === "transferFrom" && c2.args.length === 3))) {
            add("unchecked-erc20", "medium", n, "ERC-20 transfer result ignored", `${c2.member} returns a bool that isn't checked. A token that returns false instead of reverting would leave your accounting wrong.`, "Use OpenZeppelin's SafeERC20 (safeTransfer / safeTransferFrom).", scope);
          }
        }
        // balance == x can be broken by anyone sending ether
        if (n.type === "BinaryOperation" && (n.operator === "==" || n.operator === "!=") && inCond.has(n)) {
          const isBal = (e: Node) => e?.type === "MemberAccess" && e.memberName === "balance" && e.expression?.type === "FunctionCall" && e.expression.expression?.name === "address";
          if (isBal(n.left) || isBal(n.right)) add("strict-balance", "low", n, "Strict equality on the contract balance", "Anyone can force ether into a contract (selfdestruct, coinbase), so a check that the balance equals an exact amount can be broken.", "Compare with >= or <=, or track deposits in your own variable.", scope);
        }
        // msg.value inside a loop is counted every pass
        if ((n.type === "ForStatement" || n.type === "WhileStatement" || n.type === "DoWhileStatement") && containsNode(n.body, (x) => x.type === "MemberAccess" && x.memberName === "value" && x.expression?.type === "Identifier" && x.expression.name === "msg")) {
          add("msg-value-loop", "medium", n, "msg.value used inside a loop", "msg.value is the same on every pass, so the same payment can be counted once per iteration.", "Read msg.value once, and subtract what each iteration uses.", scope);
        }
        // unbounded loops over state arrays
        if (n.type === "ForStatement" || n.type === "WhileStatement") {
          const cond = n.type === "ForStatement" ? n.conditionExpression : n.condition;
          if (cond && containsNode(cond, (x) => x.type === "MemberAccess" && x.memberName === "length" && stateVars.has(rootName(x.expression) ?? ""))) {
            add("unbounded-loop", "low", n, "Loop over an array that can grow", "If the array can grow without limit, the loop can eventually cost more gas than a block allows and the function stops working.", "Bound the loop, paginate it, or use a pull pattern so each user handles their own entry.", scope);
          }
        }

        // ignored low-level result
        if (n.type === "ExpressionStatement") {
          const c = memberCall(n.expression);
          if (c && ["call", "send", "delegatecall", "staticcall"].includes(c.member)) {
            add("unchecked-call", "medium", n, "Result of a low-level call ignored", `The return value of .${c.member}() isn't checked, so a failed call is treated as a success and execution carries on.`, "Capture the success flag and revert on failure: (bool ok, ) = target.call(...); require(ok);", scope);
          }
        }
      });

      /* ---- reentrancy: a write after an external call ---- */
      if (!nonReentrant && !isCtor && externalCalls.length && stateWrites.length) {
        const firstCall = externalCalls.reduce((a, b) => (a.start <= b.start ? a : b));
        const after = stateWrites.find((w) => w.start > firstCall.start);
        if (after) {
          add(
            "reentrancy",
            firstCall.kind === "eth" ? "high" : "medium",
            after.node,
            "State changed after an external call",
            `${after.name} is written after an external call at line ${lineOf(firstCall.node)}. The receiver can call back in before this update, while the old state is still in place.`,
            "Apply checks-effects-interactions: update state first, then make the call. Add OpenZeppelin's nonReentrant as a second layer.",
            scope,
          );
        }
      }

      /* ---- signature replay: a signature is verified but no state is recorded ---- */
      if (!isCtor && containsNode(body, (x) => (x.type === "FunctionCall" && x.expression?.type === "Identifier" && x.expression.name === "ecrecover") || (memberCall(x)?.member === "recover" && memberCall(x)?.target?.name === "ECDSA")) && !stateWrites.length) {
        add("signature-replay", "medium", fn, "Signature checked but never marked used", "The function verifies a signature but writes no state, so the same signature can be submitted again and again.", "Include a nonce or deadline in the signed message and record each one as used (a mapping or incrementing counter).", scope);
      }

      /* ---- ether sent to a caller-chosen address with no guard ---- */
      const paramNames = new Set<string>((fn.parameters ?? []).map((p: Node) => p.name).filter(Boolean));
      const guarded = mods.some((m) => GUARD_MODIFIER.test(m) && !/nonReentrant/i.test(m)) || conds.some((c) => containsNode(c, (x) => isMsgSender(x)));
      if (!guarded && !isCtor && (fn.visibility === "public" || fn.visibility === "external" || fn.visibility === "default")) {
        walk(body, (n) => {
          const c = memberCall(n);
          if (c && (c.member === "call" || c.member === "send" || c.member === "transfer") && n.expression?.type !== "x") {
            const tgt = c.target?.type === "FunctionCall" && c.target.expression?.name === "payable" ? c.target.arguments?.[0] : c.target;
            const withValue = n.expression?.type === "NameValueExpression" || c.member !== "call";
            if (withValue && tgt?.type === "Identifier" && paramNames.has(tgt.name) && (c.member !== "transfer" || c.args.length === 1)) {
              add("arbitrary-send", "high", n, "Ether sent to an address the caller chooses", `${tgt.name} is a parameter, and nothing restricts who may call ${fn.name}. Anyone can send the contract's ether to themselves.`, "Send only to msg.sender after reducing their recorded balance, or restrict the function.", scope);
            }
          }
        });
      }

      /* ---- locals that hide state variables ---- */
      const locals: Node[] = [...(fn.parameters ?? [])];
      walk(body, (n) => {
        if (n.type === "VariableDeclarationStatement") for (const v of n.variables ?? []) if (v) locals.push(v);
      });
      for (const v of locals) if (v?.name && stateVars.has(v.name)) add("shadowing", "low", v, `${v.name} hides a state variable`, `A local variable called ${v.name} has the same name as a state variable, so ${v.name} inside ${fn.name ?? "the function"} no longer means the stored value.`, "Rename the local, for example with a leading underscore.", scope);

      /* ---- access control ---- */
      const external = fn.visibility === "public" || fn.visibility === "external" || fn.visibility === "default";
      const changesState = !["view", "pure"].includes(fn.stateMutability ?? "");
      if (external && changesState && !isCtor && !fn.isReceiveEther && !fn.isFallback && fn.name) {
        const guardedByModifier = mods.some((m) => GUARD_MODIFIER.test(m) && !/nonReentrant/i.test(m));
        const checksSender = conds.some((c) => containsNode(c, (x) => isMsgSender(x))) || containsNode(body, (x) => x.type === "FunctionCall" && x.expression?.type === "Identifier" && /^_?(check|only|require|enforce)[A-Z_]?\w*$/i.test(x.expression.name));
        const mentionsSender = containsNode(body, (x) => isMsgSender(x));
        if (!guardedByModifier && !checksSender) {
          if (ADMIN_NAME.test(fn.name)) {
            const initLike = /^(initialize|init|setup)/i.test(fn.name);
            add("access-control", "high", fn, `${fn.name} can be called by anyone`, initLike ? "An initializer with no guard can be called by anyone, who can then become the owner." : `${fn.name} changes contract state and has no access control, so any address can call it.`, initLike ? "Use OpenZeppelin's Initializable (initializer modifier) and call it once at deployment." : "Restrict it with onlyOwner, AccessControl roles, or an explicit require on msg.sender.", scope);
          } else if (USER_NAME.test(fn.name) && !mentionsSender) {
            add("access-control", "medium", fn, `${fn.name} never looks at msg.sender`, `${fn.name} moves value or state but doesn't refer to the caller, so it may act on someone else's balance.`, "Make sure the function only touches the caller's own funds, or restrict it.", scope);
          }
        }
      }
    };

    {
      const baseNames: string[] = (contract.baseContracts ?? []).map((b: Node) => b.baseName.namePath);
      if (baseNames.some((b) => /^Initializable$|Upgradeable$/.test(b)) && contract.kind === "contract") {
        const ctor = contract.subNodes.find((x: Node) => x.type === "FunctionDefinition" && x.isConstructor);
        if (!ctor || !JSON.stringify(ctor.body ?? {}).includes("_disableInitializers")) {
          add("unprotected-implementation", "medium", ctor ?? contract, "Upgradeable implementation can be initialized by anyone", "The bare implementation contract isn't locked, so anyone can call initialize on it directly and take ownership of it.", "Add constructor() { _disableInitializers(); } to the implementation.", contract.name);
        }
      }
      const mintFn = contract.subNodes.find((x: Node) => x.type === "FunctionDefinition" && /^mint/i.test(x.name ?? "") && (x.modifiers ?? []).some((m: Node) => /owner|admin|role|minter/i.test(m.name)));
      if (mintFn && !baseNames.some((b) => /Capped/.test(b)) && !/cap|maxSupply|MAX_SUPPLY/i.test(source)) {
        add("centralization", "info", mintFn, "Owner can mint without limit", "The owner can create any amount of tokens at any time, which holders have to trust them not to do.", "Add a supply cap (ERC20Capped), or hand minting to a multisig or timelock and say so in your docs.", contract.name);
      }
    }

    for (const sub of contract.subNodes) {
      if (sub.type === "FunctionDefinition") analyse(sub, sub.isConstructor ? "constructor" : sub.isReceiveEther ? "receive" : sub.isFallback ? "fallback" : sub.name ?? "function");
    }
  }

  return buildReport("solidity", findings, SOLIDITY_RULES);
}
