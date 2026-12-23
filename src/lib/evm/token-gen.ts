/** Generates a plain OpenZeppelin 5 ERC-20 from a few options. */

export interface TokenOptions {
  name: string;
  symbol: string;
  /** Whole tokens minted to the owner at deploy. */
  initialSupply: string;
  decimals: number;
  mintable: boolean;
  burnable: boolean;
  pausable: boolean;
  permit: boolean;
  /** Maximum total supply in whole tokens, or empty for no cap. */
  cap: string;
}

export const DEFAULT_TOKEN: TokenOptions = { name: "My Token", symbol: "MTK", initialSupply: "1000000", decimals: 18, mintable: true, burnable: true, pausable: false, permit: false, cap: "" };

export function tokenProblems(o: TokenOptions): string[] {
  const p: string[] = [];
  if (!o.name.trim()) p.push("Give the token a name.");
  if (o.name.length > 60 || /["\\\n\r]/.test(o.name)) p.push("The name can't contain quotes or backslashes, and must be under 60 characters.");
  if (!/^[A-Za-z0-9]{1,11}$/.test(o.symbol)) p.push("The symbol should be 1 to 11 letters or digits.");
  if (!/^\d{1,30}$/.test(o.initialSupply)) p.push("Initial supply must be a whole number.");
  if (!Number.isInteger(o.decimals) || o.decimals < 0 || o.decimals > 18) p.push("Decimals must be between 0 and 18.");
  if (o.cap && !/^\d{1,30}$/.test(o.cap)) p.push("The cap must be a whole number, or empty for no cap.");
  if (o.cap && /^\d+$/.test(o.cap) && /^\d+$/.test(o.initialSupply) && BigInt(o.initialSupply) > BigInt(o.cap)) p.push("The initial supply is above the cap.");
  return p;
}

const ident = (s: string) => {
  const w = s.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join("");
  return /^[A-Za-z]/.test(w) ? w : `Token${w}`;
};

export function tokenContractName(o: TokenOptions) {
  return ident(o.name) || "MyToken";
}

export function generateToken(o: TokenOptions): string {
  const name = tokenContractName(o);
  const bases = ["ERC20"];
  const imports = [`import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";`];
  const add = (b: string, path: string) => {
    bases.push(b);
    imports.push(`import {${b}} from "@openzeppelin/contracts/${path}";`);
  };
  if (o.burnable) add("ERC20Burnable", "token/ERC20/extensions/ERC20Burnable.sol");
  if (o.cap) add("ERC20Capped", "token/ERC20/extensions/ERC20Capped.sol");
  if (o.pausable) add("ERC20Pausable", "token/ERC20/extensions/ERC20Pausable.sol");
  if (o.permit) add("ERC20Permit", "token/ERC20/extensions/ERC20Permit.sol");
  const owned = o.mintable || o.pausable;
  if (owned) add("Ownable", "access/Ownable.sol");

  const ctor = [`ERC20("${o.name}", "${o.symbol}")`];
  if (o.cap) ctor.push(`ERC20Capped(${o.cap} * 10 ** ${o.decimals})`);
  if (o.permit) ctor.push(`ERC20Permit("${o.name}")`);
  if (owned) ctor.push("Ownable(initialOwner)");

  const overrides: string[] = [];
  const needsUpdate = o.cap || o.pausable;
  if (needsUpdate) {
    const list = [o.cap ? "ERC20Capped" : null, o.pausable ? "ERC20Pausable" : null].filter(Boolean);
    overrides.push(`    function _update(address from, address to, uint256 value) internal override(ERC20, ${list.join(", ")}) {\n        super._update(from, to, value);\n    }`);
  }

  const fns: string[] = [];
  if (o.decimals !== 18) fns.push(`    function decimals() public pure override returns (uint8) {\n        return ${o.decimals};\n    }`);
  if (o.pausable) fns.push(`    function pause() public onlyOwner {\n        _pause();\n    }\n\n    function unpause() public onlyOwner {\n        _unpause();\n    }`);
  if (o.mintable) fns.push(`    function mint(address to, uint256 amount) public onlyOwner {\n        _mint(to, amount);\n    }`);

  const mintLine = o.initialSupply !== "0" ? `        _mint(initialOwner, ${o.initialSupply} * 10 ** ${o.decimals});\n` : "";
  const body = [
    `    constructor(address initialOwner)\n        ${ctor.join("\n        ")}\n    {\n${mintLine}    }`,
    ...fns,
    ...overrides,
  ].join("\n\n");
  return `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

${imports.join("\n")}

contract ${name} is ${bases.join(", ")} {
${body}
}
`;
}
