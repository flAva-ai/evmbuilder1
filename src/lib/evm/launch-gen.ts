/** Generators for the "Launchers" tools: NFT collection, vesting wallet and Merkle airdrop (OpenZeppelin 5). */

const ident = (s: string, fallback: string) => {
  const w = s.replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join("");
  return /^[A-Za-z]/.test(w) ? w : w ? `C${w}` : fallback;
};
const safeText = (s: string) => !/["\\\n\r]/.test(s);

/* ------------------------------ NFT collection ------------------------------ */

export interface NftOptions {
  name: string;
  symbol: string;
  /** Hard limit on tokens. */
  maxSupply: string;
  /** Price per token in the chain's native coin, as a decimal ("0.05"). "0" is free. */
  mintPrice: string;
  /** Most tokens one address may mint in the public sale; 0 = no limit. */
  maxPerWallet: string;
  baseUri: string;
  /** Royalty in basis points (500 = 5%). */
  royaltyBps: string;
  burnable: boolean;
  enumerable: boolean;
}

export const DEFAULT_NFT: NftOptions = { name: "My Collection", symbol: "MYNFT", maxSupply: "1000", mintPrice: "0.01", maxPerWallet: "5", baseUri: "ipfs://YOUR_CID/", royaltyBps: "500", burnable: true, enumerable: false };

/** "0.05" → "50000000000000000" without floating point. */
export function etherToWei(v: string): string {
  const [w, f = ""] = v.split(".");
  return (BigInt(w || "0") * BigInt(10) ** BigInt(18) + BigInt((f + "0".repeat(18)).slice(0, 18))).toString();
}

export function nftProblems(o: NftOptions): string[] {
  const p: string[] = [];
  if (!o.name.trim() || o.name.length > 60 || !safeText(o.name)) p.push("Give the collection a name without quotes or backslashes (under 60 characters).");
  if (!/^[A-Za-z0-9]{1,11}$/.test(o.symbol)) p.push("The symbol should be 1 to 11 letters or digits.");
  if (!/^[1-9]\d{0,8}$/.test(o.maxSupply)) p.push("Maximum supply must be a whole number of at least 1.");
  if (!/^\d{1,9}(\.\d{1,18})?$/.test(o.mintPrice)) p.push("The mint price is a number like 0.05 (use 0 for free).");
  if (!/^\d{1,9}$/.test(o.maxPerWallet)) p.push("Max per wallet is a whole number (0 for no limit).");
  if (o.baseUri && (!safeText(o.baseUri) || o.baseUri.length > 200)) p.push("The base URI can't contain quotes or backslashes.");
  if (!/^\d{1,4}$/.test(o.royaltyBps) || Number(o.royaltyBps) > 1000) p.push("Royalty is in basis points, 0 to 1000 (500 = 5%).");
  return p;
}

export const nftContractName = (o: NftOptions) => ident(o.name, "MyCollection");

export function generateNft(o: NftOptions): string {
  const name = nftContractName(o);
  const bases = ["ERC721", ...(o.enumerable ? ["ERC721Enumerable"] : []), ...(o.burnable ? ["ERC721Burnable"] : []), "ERC2981", "Ownable"];
  const imports = [
    `import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";`,
    ...(o.enumerable ? [`import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";`] : []),
    ...(o.burnable ? [`import {ERC721Burnable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Burnable.sol";`] : []),
    `import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";`,
    `import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";`,
  ];
  const limit = o.maxPerWallet !== "0" ? `        require(publicMinted[msg.sender] + quantity <= MAX_PER_WALLET, "Wallet limit reached");\n` : "";
  const track = o.maxPerWallet !== "0" ? `        publicMinted[msg.sender] += quantity;\n` : "";
  const overrides = o.enumerable
    ? `
    function _update(address to, uint256 tokenId, address auth) internal override(ERC721, ERC721Enumerable) returns (address) {
        return super._update(to, tokenId, auth);
    }

    function _increaseBalance(address account, uint128 value) internal override(ERC721, ERC721Enumerable) {
        super._increaseBalance(account, value);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721, ERC721Enumerable, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }`
    : `
    function supportsInterface(bytes4 interfaceId) public view override(ERC721, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }`;
  return `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

${imports.join("\n")}

contract ${name} is ${bases.join(", ")} {
    uint256 public constant MAX_SUPPLY = ${o.maxSupply};
${o.maxPerWallet !== "0" ? `    uint256 public constant MAX_PER_WALLET = ${o.maxPerWallet};\n` : ""}
    uint256 public mintPrice = ${etherToWei(o.mintPrice)};
    uint256 public totalMinted;
    bool public saleOpen;
    string private _baseTokenURI;
${o.maxPerWallet !== "0" ? "    mapping(address => uint256) public publicMinted;\n" : ""}
    constructor(address initialOwner) ERC721("${o.name}", "${o.symbol}") Ownable(initialOwner) {
        _baseTokenURI = "${o.baseUri}";
        _setDefaultRoyalty(initialOwner, ${o.royaltyBps});
    }

    /// @notice Public mint. Send exactly mintPrice * quantity.
    function mint(uint256 quantity) external payable {
        require(saleOpen, "Sale is closed");
        require(quantity > 0, "Quantity is zero");
        require(totalMinted + quantity <= MAX_SUPPLY, "Sold out");
        require(msg.value == mintPrice * quantity, "Wrong payment");
${limit}${track}        _mintBatch(msg.sender, quantity);
    }

    /// @notice Owner mint, for the team or giveaways. Ignores the price and the wallet limit.
    function ownerMint(address to, uint256 quantity) external onlyOwner {
        require(quantity > 0, "Quantity is zero");
        require(totalMinted + quantity <= MAX_SUPPLY, "Sold out");
        _mintBatch(to, quantity);
    }

    function setSaleOpen(bool open) external onlyOwner {
        saleOpen = open;
    }

    function setMintPrice(uint256 newPrice) external onlyOwner {
        mintPrice = newPrice;
    }

    function setBaseURI(string calldata newBaseUri) external onlyOwner {
        _baseTokenURI = newBaseUri;
    }

    function setDefaultRoyalty(address receiver, uint96 feeNumerator) external onlyOwner {
        _setDefaultRoyalty(receiver, feeNumerator);
    }

    /// @notice Sends the sale proceeds to the owner.
    function withdraw() external onlyOwner {
        (bool ok, ) = payable(owner()).call{value: address(this).balance}("");
        require(ok, "Withdraw failed");
    }

    function _mintBatch(address to, uint256 quantity) private {
        uint256 first = totalMinted;
        totalMinted = first + quantity;
        for (uint256 i = 0; i < quantity; i++) {
            _safeMint(to, first + i + 1);
        }
    }

    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }
${overrides}
}
`;
}

/* ------------------------------ vesting ------------------------------ */

export interface VestingOptions {
  name: string;
  cliff: boolean;
}
export const DEFAULT_VESTING: VestingOptions = { name: "Team Vesting", cliff: true };

export function vestingProblems(o: VestingOptions): string[] {
  return !o.name.trim() || o.name.length > 60 || /["\\\n\r]/.test(o.name) ? ["Give the contract a name without quotes."] : [];
}
export const vestingContractName = (o: VestingOptions) => ident(o.name, "TeamVesting");

export function generateVesting(o: VestingOptions): string {
  const name = vestingContractName(o);
  return o.cliff
    ? `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";
import {VestingWalletCliff} from "@openzeppelin/contracts/finance/VestingWalletCliff.sol";

/// @notice Holds native coin and any ERC-20 sent to it and releases it to the beneficiary over time.
/// Nothing unlocks before the cliff; after it, the amount vested so far is released at once, then linearly until the end.
contract ${name} is VestingWallet, VestingWalletCliff {
    constructor(address beneficiary, uint64 startTimestamp, uint64 durationSeconds, uint64 cliffSeconds)
        VestingWallet(beneficiary, startTimestamp, durationSeconds)
        VestingWalletCliff(cliffSeconds)
    {}

    function _vestingSchedule(uint256 totalAllocation, uint64 timestamp)
        internal
        view
        override(VestingWallet, VestingWalletCliff)
        returns (uint256)
    {
        return super._vestingSchedule(totalAllocation, timestamp);
    }
}
`
    : `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VestingWallet} from "@openzeppelin/contracts/finance/VestingWallet.sol";

/// @notice Holds native coin and any ERC-20 sent to it and releases it to the beneficiary linearly over time.
contract ${name} is VestingWallet {
    constructor(address beneficiary, uint64 startTimestamp, uint64 durationSeconds)
        VestingWallet(beneficiary, startTimestamp, durationSeconds)
    {}
}
`;
}

/** Turns calendar choices into the constructor numbers. Months are 30 days. */
export function vestingArgs(startIso: string, durationMonths: number, cliffMonths: number) {
  const start = Math.floor(new Date(startIso).getTime() / 1000);
  if (!Number.isFinite(start)) return null;
  const month = 30 * 24 * 3600;
  return { startTimestamp: start, durationSeconds: Math.round(durationMonths * month), cliffSeconds: Math.round(cliffMonths * month) };
}

/* ------------------------------ Merkle airdrop ------------------------------ */

export interface AirdropOptions {
  name: string;
  /** Owner can recover unclaimed tokens after the claim window closes. */
  sweepable: boolean;
}
export const DEFAULT_AIRDROP: AirdropOptions = { name: "Airdrop", sweepable: true };
export const airdropProblems = (o: AirdropOptions) => vestingProblems({ name: o.name, cliff: false });
export const airdropContractName = (o: AirdropOptions) => ident(o.name, "Airdrop");

export function generateAirdrop(o: AirdropOptions): string {
  const name = airdropContractName(o);
  return `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Pays tokens to a list of addresses. Only the Merkle root of the list is stored; each person proves their
/// own entry when claiming. Fund the contract with the total, then share each address's proof.
contract ${name} is Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    bytes32 public immutable merkleRoot;
    uint256 public immutable claimDeadline;
    mapping(address => bool) public claimed;

    event Claimed(address indexed account, uint256 amount);

    constructor(IERC20 token_, bytes32 merkleRoot_, uint256 claimDeadline_, address initialOwner) Ownable(initialOwner) {
        token = token_;
        merkleRoot = merkleRoot_;
        claimDeadline = claimDeadline_;
    }

    function claim(address account, uint256 amount, bytes32[] calldata proof) external {
        require(block.timestamp <= claimDeadline, "Claim period is over");
        require(!claimed[account], "Already claimed");
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(account, amount))));
        require(MerkleProof.verifyCalldata(proof, merkleRoot, leaf), "Invalid proof");
        claimed[account] = true;
        token.safeTransfer(account, amount);
        emit Claimed(account, amount);
    }
${o.sweepable ? `
    /// @notice After the claim period, the owner takes back whatever was not claimed.
    function sweep(address to) external onlyOwner {
        require(block.timestamp > claimDeadline, "Claim period is not over");
        token.safeTransfer(to, token.balanceOf(address(this)));
    }
` : ""}}
`;
}
