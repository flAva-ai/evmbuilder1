import { parse } from "@solidity-parser/parser";

/**
 * Generates starter tests for a compiled contract: Hardhat (TypeScript, ethers v6) and Foundry (Solidity).
 * What it can know comes from the ABI plus the Solidity syntax tree (which modifiers guard a function, which events it emits).
 * Calls whose sample arguments the contract refuses are skipped at run time and say so, rather than failing.
 */

export interface AbiParam {
  name?: string;
  type: string;
  internalType?: string;
  components?: AbiParam[];
}
export interface AbiEntry {
  type: string;
  name?: string;
  stateMutability?: string;
  inputs?: AbiParam[];
  outputs?: AbiParam[];
}

export interface TestFile {
  path: string;
  content: string;
}
export interface GeneratedTests {
  files: TestFile[];
  /** What was recognised, in plain words, for the UI. */
  detected: string[];
  /** Counts of generated cases per framework. */
  counts: { hardhat: number; foundry: number };
}

export interface FnInfo {
  name: string;
  sig: string;
  inputs: AbiParam[];
  mutability: string;
  restricted: string | null;
  emits: string[];
}

const sigOf = (p: AbiParam): string => (p.type.startsWith("tuple") ? `(${(p.components ?? []).map(sigOf).join(",")})${p.type.slice(5)}` : p.type);
export const signature = (name: string, inputs: AbiParam[]) => `${name}(${inputs.map(sigOf).join(",")})`;

/** Modifier and emit facts per function name, from the syntax tree. Never throws: tests still generate from the ABI alone. */
function sourceFacts(source: string, contractName: string): Map<string, { modifiers: string[]; emits: string[] }> {
  const out = new Map<string, { modifiers: string[]; emits: string[] }>();
  try {
    type Fn = { type: string; name?: string | null; body?: unknown; modifiers?: { name: string }[] };
    type Contract = { type: string; name: string; subNodes: Fn[] };
    const ast = parse(source, { tolerant: true });
    for (const node of ast.children as unknown as Contract[]) {
      if (node.type !== "ContractDefinition" || node.name !== contractName) continue;
      for (const sub of node.subNodes) {
        if (sub.type !== "FunctionDefinition" || !sub.name || out.has(sub.name)) continue;
        const emits: string[] = [];
        const walk = (n: unknown) => {
          if (!n || typeof n !== "object") return;
          if (Array.isArray(n)) return n.forEach(walk);
          const o = n as { type?: string; eventCall?: { expression?: { name?: string } } } & Record<string, unknown>;
          if (o.type === "EmitStatement" && o.eventCall?.expression?.name) emits.push(o.eventCall.expression.name);
          for (const k of Object.keys(o)) if (k !== "loc" && k !== "range") walk(o[k]);
        };
        walk(sub.body);
        out.set(sub.name, { modifiers: (sub.modifiers ?? []).map((m) => m.name), emits: [...new Set(emits)] });
      }
    }
  } catch {
    /* tolerate unparsable source */
  }
  return out;
}

export const has = (abi: AbiEntry[], name: string, kind = "function") => abi.some((e) => e.type === kind && e.name === name);
export const hasErr = (abi: AbiEntry[], name: string) => has(abi, name, "error");

/* ------------------------------ sample values ------------------------------ */

type Lang = "ts" | "sol";
const ADDR_OWNER = /owner|admin|authority|treasury|beneficiary|recipient|governor|manager/i;

function sample(p: AbiParam, lang: Lang, ctor: boolean): string {
  const t = p.type;
  const n = (p.name ?? "").toLowerCase();
  if (t.endsWith("]")) {
    const inner = sample({ ...p, type: t.replace(/\[\d*\]$/, "") }, lang, ctor);
    return lang === "ts" ? `[${inner}]` : "/* array */";
  }
  if (t === "tuple") return lang === "ts" ? `[${(p.components ?? []).map((c) => sample(c, lang, ctor)).join(", ")}]` : "/* tuple */";
  if (t === "address") {
    const who = ADDR_OWNER.test(n) && ctor ? (lang === "ts" ? "owner.address" : "owner") : lang === "ts" ? "alice.address" : "alice";
    const typed = p.internalType?.match(/^(?:contract|interface)\s+([A-Za-z_][\w.]*)$/);
    return lang === "sol" && typed ? `${typed[1].split(".").pop()}(${who})` : who;
  }
  if (t === "bool") return "true";
  if (t === "string") {
    if (/symbol/.test(n)) return '"TST"';
    if (/uri|url/.test(n)) return '"ipfs://test/"';
    if (/name/.test(n)) return '"Test"';
    return '"test"';
  }
  if (t === "bytes") return lang === "ts" ? '"0x1234"' : 'hex"1234"';
  const bn = t.match(/^bytes(\d+)$/);
  if (bn) return lang === "ts" ? `ethers.zeroPadValue("0x01", ${bn[1]})` : `bytes${bn[1]}(uint${Number(bn[1]) * 8}(1))`;
  const un = t.match(/^u?int(\d*)$/);
  if (un) {
    if (/decimals/.test(n)) return lang === "ts" ? "18n" : "18";
    let v: { ts: string; sol: string } = { ts: "1n", sol: "1" };
    if (ctor && /release|unlock|deadline|expir|until|finish|close|(^|[a-z])end(time|at)?$/i.test(n)) v = { ts: "now + 3600n", sol: "block.timestamp + 3600" };
    else if (ctor && /^(start|begin|open)/i.test(n)) v = { ts: "now + 60n", sol: "block.timestamp + 60" };
    else if (ctor && /supply|initial|cap|total/.test(n)) v = { ts: 'ethers.parseEther("1000000")', sol: "1_000_000 ether" };
    else if (/duration|period|lock|delay|interval|seconds|time/.test(n)) v = { ts: "3600n", sol: "3600" };
    else if (/price|fee|cost|min/.test(n)) v = { ts: "1n", sol: "1" };
    else if (/bps|percent|rate/.test(n)) v = { ts: "100n", sol: "100" };
    else if (/^(id|index|proposal\w*|token\w*)$/.test(n) || /id$/.test(n)) v = { ts: "0n", sol: "0" };
    const width = un[1] || "256";
    if (lang === "sol" && width !== "256" && v.sol.includes("block.timestamp")) return `uint${width}(${v.sol})`;
    return lang === "ts" ? v.ts : v.sol;
  }
  return lang === "ts" ? "0" : "0";
}

const tsArgs = (inputs: AbiParam[], ctor = false) => inputs.map((i) => sample(i, "ts", ctor)).join(", ");
export const solArgs = (inputs: AbiParam[], ctor = false) => inputs.map((i) => sample(i, "sol", ctor)).join(", ");
export const unsupportedInSol = (inputs: AbiParam[]) => inputs.some((i) => i.type.includes("[") || i.type === "tuple");

export function describeFns(abi: AbiEntry[], source: string, contractName: string): FnInfo[] {
  const facts = sourceFacts(source, contractName);
  const hasOwnable = has(abi, "owner") && has(abi, "transferOwnership");
  return abi
    .filter((e) => e.type === "function" && e.name)
    .map((e) => {
      const f = facts.get(e.name!);
      const restrictedBy = f?.modifiers.find((m) => /^only/i.test(m)) ?? null;
      let restricted: string | null = null;
      if (restrictedBy) {
        if (/^onlyOwner$/i.test(restrictedBy) && hasOwnable && hasErr(abi, "OwnableUnauthorizedAccount")) restricted = "OwnableUnauthorizedAccount";
        else if (/^onlyRole$/i.test(restrictedBy) && hasErr(abi, "AccessControlUnauthorizedAccount")) restricted = "AccessControlUnauthorizedAccount";
        else restricted = "";
      }
      return {
        name: e.name!,
        sig: signature(e.name!, e.inputs ?? []),
        inputs: e.inputs ?? [],
        mutability: e.stateMutability ?? "nonpayable",
        restricted,
        emits: (f?.emits ?? []).filter((ev) => has(abi, ev, "event")),
      };
    });
}

/* ------------------------------ Hardhat (TypeScript) ------------------------------ */

function hardhatTests(abi: AbiEntry[], fns: FnInfo[], name: string, detected: string[]): { content: string; count: number } {
  const ctor = abi.find((e) => e.type === "constructor");
  const ctorInputs = ctor?.inputs ?? [];
  const payableCtor = ctor?.stateMutability === "payable";
  let count = 0;
  const L: string[] = [];
  const it = (title: string, body: string[]) => {
    count++;
    L.push(`  it(${JSON.stringify(title)}, async function () {`, ...body.map((b) => `    ${b}`), "  });", "");
  };

  L.push(
    `import { expect } from "chai";`,
    `import { ethers } from "hardhat";`,
    `import type { Contract, Signer } from "ethers";`,
    `import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";`,
    "",
    "/*",
    ` * Starter tests for ${name}, generated by Flava from the contract's ABI and source.`,
    " * Calls use sample arguments. If the contract refuses them (for example it needs earlier setup),",
    " * the test is reported as skipped with the reason instead of failing: edit the arguments to cover it.",
    " */",
    `describe(${JSON.stringify(name)}, function () {`,
    "  async function deploy() {",
    "    const [owner, alice, bob] = await ethers.getSigners();",
    "    const now = BigInt((await ethers.provider.getBlock(\"latest\"))!.timestamp);",
    "    void now;",
    `    const factory = await ethers.getContractFactory(${JSON.stringify(name)});`,
    `    const c = (await factory.deploy(${[tsArgs(ctorInputs, true), payableCtor ? "{ value: 1n }" : ""].filter(Boolean).join(", ")})) as unknown as Contract;`,
    "    await c.waitForDeployment();",
    "    return { c, owner, alice, bob };",
    "  }",
    "",
    "  /** True when the call would succeed with these arguments; otherwise says why and returns false. */",
    "  async function works(c: Contract, signer: Signer, sig: string, args: unknown[], overrides: object = {}) {",
    "    try {",
    "      await c.connect(signer).getFunction(sig).staticCall(...args, overrides);",
    "      return true;",
    "    } catch (e) {",
    "      console.log(`      (skipped ${sig}: ${(e as Error).message.split(\"\\n\")[0].slice(0, 120)})`);",
    "      return false;",
    "    }",
    "  }",
    "",
  );

  it("deploys with code at its address", [
    "const { c } = await loadFixture(deploy);",
    "expect(await ethers.provider.getCode(await c.getAddress())).to.not.equal(\"0x\");",
  ]);

  const views = fns.filter((f) => f.mutability === "view" || f.mutability === "pure");
  const writes = fns.filter((f) => f.mutability !== "view" && f.mutability !== "pure");
  const noArgViews = views.filter((f) => f.inputs.length === 0);
  if (noArgViews.length) {
    L.push("  describe(\"read functions\", function () {");
    for (const f of noArgViews) {
      count++;
      L.push(`    it(${JSON.stringify(`${f.name}() can be read`)}, async function () {`, "      const { c } = await loadFixture(deploy);", `      expect(await c.getFunction(${JSON.stringify(f.sig)})()).to.not.be.undefined;`, "    });", "");
    }
    L.push("  });", "");
  }

  const isOwnable = has(abi, "owner") && has(abi, "transferOwnership");
  if (isOwnable) {
    detected.push("Ownable (owner and transferOwnership)");
    L.push("  describe(\"ownership\", function () {");
    count += 3;
    L.push(
      "    it(\"starts owned by the deployer\", async function () {",
      "      const { c, owner } = await loadFixture(deploy);",
      "      expect(await c.owner()).to.equal(owner.address);",
      "    });",
      "",
      "    it(\"only the owner can transfer ownership\", async function () {",
      "      const { c, alice } = await loadFixture(deploy);",
      hasErr(abi, "OwnableUnauthorizedAccount")
        ? "      await expect(c.connect(alice).transferOwnership(alice.address)).to.be.revertedWithCustomError(c, \"OwnableUnauthorizedAccount\").withArgs(alice.address);"
        : "      await expect(c.connect(alice).transferOwnership(alice.address)).to.be.reverted;",
      "    });",
      "",
      "    it(\"the owner can hand ownership to someone else\", async function () {",
      "      const { c, alice } = await loadFixture(deploy);",
      "      await c.transferOwnership(alice.address);",
      "      expect(await c.owner()).to.equal(alice.address);",
      "    });",
      "  });",
      "",
    );
  }

  if (has(abi, "paused") && has(abi, "pause") && has(abi, "unpause")) {
    detected.push("Pausable");
    count += 1;
    L.push(
      "  it(\"can be paused and unpaused by the owner\", async function () {",
      "    const { c, owner } = await loadFixture(deploy);",
      "    expect(await c.paused()).to.equal(false);",
      "    if (!(await works(c, owner, \"pause()\", []))) return this.skip();",
      "    await c.pause();",
      "    expect(await c.paused()).to.equal(true);",
      "    await c.unpause();",
      "    expect(await c.paused()).to.equal(false);",
      "  });",
      "",
    );
  }

  const erc20 = ["totalSupply", "balanceOf", "transfer", "approve", "allowance", "transferFrom"].every((n) => has(abi, n));
  if (erc20) {
    detected.push("ERC-20 token");
    L.push("  describe(\"ERC-20 behaviour\", function () {");
    count += 4;
    L.push(
      "    it(\"balances add up to the total supply\", async function () {",
      "      const { c, owner, alice, bob } = await loadFixture(deploy);",
      "      const sum = (await c.balanceOf(owner.address)) + (await c.balanceOf(alice.address)) + (await c.balanceOf(bob.address));",
      "      expect(sum).to.equal(await c.totalSupply());",
      "    });",
      "",
      "    it(\"transfer moves tokens and emits Transfer\", async function () {",
      "      const { c, owner, alice } = await loadFixture(deploy);",
      "      if ((await c.balanceOf(owner.address)) === 0n) return this.skip();",
      "      await expect(c.transfer(alice.address, 1n)).to.emit(c, \"Transfer\").withArgs(owner.address, alice.address, 1n);",
      "      expect(await c.balanceOf(alice.address)).to.equal(1n);",
      "    });",
      "",
      "    it(\"cannot transfer more than the balance\", async function () {",
      "      const { c, alice, bob } = await loadFixture(deploy);",
      "      await expect(c.connect(alice).transfer(bob.address, 1n)).to.be.reverted;",
      "    });",
      "",
      "    it(\"approve and transferFrom work together\", async function () {",
      "      const { c, owner, alice, bob } = await loadFixture(deploy);",
      "      if ((await c.balanceOf(owner.address)) === 0n) return this.skip();",
      "      await c.approve(alice.address, 5n);",
      "      expect(await c.allowance(owner.address, alice.address)).to.equal(5n);",
      "      await c.connect(alice).transferFrom(owner.address, bob.address, 3n);",
      "      expect(await c.balanceOf(bob.address)).to.equal(3n);",
      "      expect(await c.allowance(owner.address, alice.address)).to.equal(2n);",
      "    });",
    );
    L.push("  });", "");
  }

  if (has(abi, "supportsInterface") && has(abi, "ownerOf") && has(abi, "tokenURI")) {
    detected.push("ERC-721 NFT");
    count += 1;
    L.push("  it(\"advertises ERC-721 through ERC-165\", async function () {", "    const { c } = await loadFixture(deploy);", "    expect(await c.supportsInterface(\"0x80ac58cd\")).to.equal(true);", "  });", "");
  }

  const restrictedFns = writes.filter((f) => f.restricted !== null && !(isOwnable && f.name === "transferOwnership"));
  if (restrictedFns.length) {
    L.push("  describe(\"access control\", function () {");
    for (const f of restrictedFns) {
      count++;
      const call = `c.connect(alice).getFunction(${JSON.stringify(f.sig)})(${[tsArgs(f.inputs), f.mutability === "payable" ? "{ value: 1n }" : ""].filter(Boolean).join(", ")})`;
      L.push(
        `    it(${JSON.stringify(`${f.name}() rejects accounts that are not allowed`)}, async function () {`,
        "      const { c, alice } = await loadFixture(deploy);",
        f.restricted ? `      await expect(${call}).to.be.revertedWithCustomError(c, ${JSON.stringify(f.restricted)});` : `      await expect(${call}).to.be.reverted;`,
        "    });",
        "",
      );
    }
    L.push("  });", "");
  }

  const generic = writes.filter((f) => !(isOwnable && ["transferOwnership", "renounceOwnership"].includes(f.name)) && !["pause", "unpause"].includes(f.name) && !(erc20 && ["transfer", "approve", "transferFrom"].includes(f.name)));
  if (generic.length) {
    L.push("  describe(\"state changes\", function () {");
    for (const f of generic) {
      count++;
      const args = tsArgs(f.inputs);
      const ov = f.mutability === "payable" ? "{ value: 1n }" : "";
      const argList = `[${args}]`;
      const callArgs = [args, ov].filter(Boolean).join(", ");
      const body = [
        "      const { c, owner, alice, bob } = await loadFixture(deploy);",
        "      void alice; void bob;",
        `      if (!(await works(c, owner, ${JSON.stringify(f.sig)}, ${argList}${ov ? `, ${ov}` : ""}))) return this.skip();`,
        `      const tx = c.getFunction(${JSON.stringify(f.sig)})(${callArgs});`,
        ...(f.emits.length ? f.emits.map((ev) => `      await expect(tx).to.emit(c, ${JSON.stringify(ev)});`) : ["      await expect(tx).to.not.be.reverted;"]),
      ];
      L.push(`    it(${JSON.stringify(`${f.name}() works with sample arguments${f.emits.length ? ` and emits ${f.emits.join(", ")}` : ""}`)}, async function () {`, ...body, "    });", "");
    }
    L.push("  });", "");
  }

  const argViews = views.filter((f) => f.inputs.length > 0);
  if (argViews.length) {
    L.push("  describe(\"lookups\", function () {");
    for (const f of argViews) {
      count++;
      L.push(
        `    it(${JSON.stringify(`${f.name}(...) answers for sample arguments`)}, async function () {`,
        "      const { c, owner, alice, bob } = await loadFixture(deploy);",
        "      void alice; void bob;",
        `      if (!(await works(c, owner, ${JSON.stringify(f.sig)}, [${tsArgs(f.inputs)}]))) return this.skip();`,
        `      expect(await c.getFunction(${JSON.stringify(f.sig)})(${tsArgs(f.inputs)})).to.not.be.undefined;`,
        "    });",
        "",
      );
    }
    L.push("  });", "");
  }

  while (L[L.length - 1] === "") L.pop();
  L.push("});", "");
  return { content: L.join("\n"), count };
}

/* ------------------------------ Foundry (Solidity) ------------------------------ */

function foundryTests(abi: AbiEntry[], fns: FnInfo[], name: string, importPath: string): { content: string; count: number } {
  const ctor = abi.find((e) => e.type === "constructor");
  const ctorInputs = ctor?.inputs ?? [];
  const canDeploy = !unsupportedInSol(ctorInputs);
  const payableCtor = ctor?.stateMutability === "payable";
  let count = 0;
  const L: string[] = [];
  const isOwnable = has(abi, "owner") && has(abi, "transferOwnership");
  const erc20 = ["totalSupply", "balanceOf", "transfer", "approve", "allowance", "transferFrom"].every((n) => has(abi, n));
  const hasReceive = abi.some((e) => e.type === "receive");
  void hasReceive;

  L.push(
    "// SPDX-License-Identifier: MIT",
    "pragma solidity ^0.8.20;",
    "",
    `import {Test} from "forge-std/Test.sol";`,
    `import "${importPath}";`,
    "",
    `/// Starter tests for ${name}, generated by Flava from the contract's ABI and source.`,
    "/// Calls use sample arguments; if the contract refuses them the test is skipped, not failed.",
    `contract ${name}Test is Test {`,
    `    ${name} internal c;`,
    "    address internal owner;",
    "    address internal alice = makeAddr(\"alice\");",
    "    address internal bob = makeAddr(\"bob\");",
    "",
    "    receive() external payable {}",
    "",
    "    function setUp() public {",
    "        owner = address(this);",
    ...(canDeploy ? [`        c = new ${name}${payableCtor ? "{value: 1}" : ""}(${solArgs(ctorInputs, true)});`] : [`        // The constructor takes arrays or structs: create the contract here, then delete the line below.`, "        vm.skip(true);"]),
    "    }",
    "",
  );

  const used = new Set<string>();
  const test = (rawTitle: string, body: string[]) => {
    count++;
    let title = rawTitle;
    for (let i = 2; used.has(title); i++) title = `${rawTitle}_${i}`; // overloaded functions share a name
    used.add(title);
    L.push(`    function test_${title}() public {`, ...body.map((b) => `        ${b}`), "    }", "");
  };
  test("deploys", ["assertGt(address(c).code.length, 0);"]);

  const views = fns.filter((f) => f.mutability === "view" || f.mutability === "pure");
  const writes = fns.filter((f) => f.mutability !== "view" && f.mutability !== "pure");

  for (const f of views.filter((x) => x.inputs.length === 0)) {
    test(`read_${f.name}`, [`c.${f.name}();`]);
  }

  if (isOwnable) {
    test("owner_is_deployer", ["assertEq(c.owner(), owner);"]);
    test("only_owner_transfers_ownership", [
      hasErr(abi, "OwnableUnauthorizedAccount") ? "vm.expectRevert(abi.encodeWithSelector(bytes4(keccak256(\"OwnableUnauthorizedAccount(address)\")), alice));" : "vm.expectRevert();",
      "vm.prank(alice);",
      "c.transferOwnership(alice);",
    ]);
    test("owner_can_hand_over_ownership", ["c.transferOwnership(alice);", "assertEq(c.owner(), alice);"]);
  }
  if (has(abi, "paused") && has(abi, "pause") && has(abi, "unpause")) {
    test("pause_and_unpause", ["assertFalse(c.paused());", "c.pause();", "assertTrue(c.paused());", "c.unpause();", "assertFalse(c.paused());"]);
  }
  if (erc20) {
    test("transfer_moves_tokens", ["if (c.balanceOf(owner) == 0) vm.skip(true);", "c.transfer(alice, 1);", "assertEq(c.balanceOf(alice), 1);"]);
    test("cannot_transfer_more_than_balance", ["vm.expectRevert();", "vm.prank(alice);", "c.transfer(bob, 1);"]);
    test("approve_and_transfer_from", [
      "if (c.balanceOf(owner) == 0) vm.skip(true);",
      "c.approve(alice, 5);",
      "assertEq(c.allowance(owner, alice), 5);",
      "vm.prank(alice);",
      "c.transferFrom(owner, bob, 3);",
      "assertEq(c.balanceOf(bob), 3);",
    ]);
  }

  for (const f of writes.filter((x) => x.restricted !== null && !(isOwnable && x.name === "transferOwnership"))) {
    if (unsupportedInSol(f.inputs)) continue;
    const call = `c.${f.name}${f.mutability === "payable" ? "{value: 1}" : ""}(${solArgs(f.inputs)});`;
    test(`${f.name}_rejects_outsiders`, [f.restricted ? `vm.expectRevert(abi.encodeWithSelector(bytes4(keccak256("${f.restricted}(address)")), alice));` : "vm.expectRevert();", "vm.prank(alice);", call]);
  }

  const skipGeneric = new Set([...(isOwnable ? ["transferOwnership", "renounceOwnership"] : []), "pause", "unpause", ...(erc20 ? ["transfer", "approve", "transferFrom"] : [])]);
  for (const f of writes.filter((x) => !skipGeneric.has(x.name) && !unsupportedInSol(x.inputs))) {
    const sig = f.sig;
    const value = f.mutability === "payable" ? "{value: 1}" : "";
    test(`${f.name}_with_sample_arguments`, [
      `(bool ok, ) = address(c).call${value}(abi.encodeWithSignature("${sig}"${f.inputs.length ? ", " + solArgs(f.inputs) : ""}));`,
      "if (!ok) vm.skip(true); // the contract refused the sample arguments: adjust them to test this function",
    ]);
  }

  while (L[L.length - 1] === "") L.pop();
  L.push("}", "");
  return { content: L.join("\n"), count };
}

export function generateEvmTests(input: { abi: AbiEntry[]; contractName: string; source: string }): GeneratedTests {
  const { abi, contractName: name, source } = input;
  const fns = describeFns(abi, source, name);
  const detected: string[] = [];
  const hh = hardhatTests(abi, fns, name, detected);
  const fd = foundryTests(abi, fns, name, `../contracts/${name}.sol`);
  const restricted = fns.filter((f) => f.restricted !== null).length;
  if (restricted) detected.push(`${restricted} access-restricted function${restricted === 1 ? "" : "s"}`);
  const emitting = fns.filter((f) => f.emits.length).length;
  if (emitting) detected.push(`${emitting} function${emitting === 1 ? "" : "s"} that emit events`);
  return {
    files: [
      { path: `test/${name}.test.ts`, content: hh.content },
      { path: `test/${name}.t.sol`, content: fd.content },
    ],
    detected,
    counts: { hardhat: hh.count, foundry: fd.count },
  };
}

/** Foundry settings that sit beside the Hardhat project (`forge install foundry-rs/forge-std` once). */
export function foundryConfigFiles(solcVersion: string): TestFile[] {
  return [
    {
      path: "foundry.toml",
      content: `[profile.default]\nsrc = "contracts"\ntest = "test"\nout = "out"\nlibs = ["node_modules", "lib"]\nsolc_version = "${solcVersion}"\nevm_version = "cancun"\noptimizer = true\noptimizer_runs = 200\nremappings = ["@openzeppelin/contracts/=node_modules/@openzeppelin/contracts/", "forge-std/=lib/forge-std/src/"]\n`,
    },
  ];
}
