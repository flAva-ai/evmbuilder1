/**
 * Sample sources for the import dialog. Every one of these is checked by the
 * test harness: it must import cleanly, compile on the bundled solc, and
 * regenerate to code with an identical ABI and storage layout.
 */

export interface ImportExample {
  key: string;
  title: string;
  blurb: string;
  code: string;
}

export const IMPORT_EXAMPLES: ImportExample[] = [
  {
    key: "erc20-wizard",
    title: "ERC-20 token",
    blurb: "OpenZeppelin-style: burn, pause, permit, owner mint",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract MyToken is ERC20, ERC20Burnable, ERC20Pausable, Ownable, ERC20Permit {
    constructor(address initialOwner)
        ERC20("MyToken", "MTK")
        Ownable(initialOwner)
        ERC20Permit("MyToken")
    {}

    function pause() public onlyOwner {
        _pause();
    }

    function unpause() public onlyOwner {
        _unpause();
    }

    function mint(address to, uint256 amount) public onlyOwner {
        _mint(to, amount);
    }

    // The following function is an override required by Solidity.

    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Pausable)
    {
        super._update(from, to, value);
    }
}
`,
  },
  {
    key: "nft-wizard",
    title: "NFT collection",
    blurb: "ERC-721 with per-token URIs and an owner-only mint",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract MyNFT is ERC721, ERC721URIStorage, Ownable {
    uint256 private _nextTokenId;

    constructor(address initialOwner)
        ERC721("MyNFT", "MNFT")
        Ownable(initialOwner)
    {}

    function safeMint(address to, string memory uri) public onlyOwner {
        uint256 tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, uri);
    }

    // The following functions are overrides required by Solidity.

    function tokenURI(uint256 tokenId)
        public
        view
        override(ERC721, ERC721URIStorage)
        returns (string memory)
    {
        return super.tokenURI(tokenId);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, ERC721URIStorage)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
`,
  },
  {
    key: "staking-vault",
    title: "Staking vault",
    blurb: "Custom errors, an enum, a struct, modifiers, receive()",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

error NotOwner();
error ZeroAmount();

/// @title StakingVault
/// @notice Stake a token and earn a fixed yearly reward from a funded pool.
contract StakingVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status { Active, Paused }

    struct Position {
        uint256 amount;
        uint256 since;
    }

    IERC20 public immutable token;
    address public immutable owner;
    uint256 public constant REWARD_BPS = 500; // 5% a year
    Status public status = Status.Active;
    uint256 public rewardPool;
    mapping(address => Position) public positions;

    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount, uint256 reward);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier whenActive() {
        require(status == Status.Active, "Paused");
        _;
    }

    constructor(IERC20 token_) {
        token = token_;
        owner = msg.sender;
    }

    /// @notice Stake \`amount\` tokens. Restaking tops up the position.
    function stake(uint256 amount) external nonReentrant whenActive {
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        Position storage p = positions[msg.sender];
        p.amount += amount;
        p.since = block.timestamp;
        emit Staked(msg.sender, amount);
    }

    function unstake() external nonReentrant {
        Position memory p = positions[msg.sender];
        if (p.amount == 0) revert ZeroAmount();
        uint256 reward = _pending(p);
        if (reward > rewardPool) reward = rewardPool;
        rewardPool -= reward;
        delete positions[msg.sender];
        token.safeTransfer(msg.sender, p.amount + reward);
        emit Unstaked(msg.sender, p.amount, reward);
    }

    function fundRewards(uint256 amount) external onlyOwner {
        token.safeTransferFrom(msg.sender, address(this), amount);
        rewardPool += amount;
    }

    function setStatus(Status newStatus) external onlyOwner {
        status = newStatus;
    }

    function _pending(Position memory p) internal view returns (uint256) {
        return (p.amount * REWARD_BPS * (block.timestamp - p.since)) / (10_000 * 365 days);
    }

    receive() external payable {}
}
`,
  },
  {
    key: "flattened",
    title: "Interface, library & contracts",
    blurb: "A flattened-style file: several units, abstract base, override",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IPriceFeed {
    function latestPrice() external view returns (uint256);
}

library FixedPoint {
    function mulDiv(uint256 a, uint256 b, uint256 d) internal pure returns (uint256) {
        return (a * b) / d;
    }
}

abstract contract Admin {
    address public admin;

    event AdminChanged(address indexed previous, address indexed next);

    modifier onlyAdmin() {
        require(msg.sender == admin, "not admin");
        _;
    }

    constructor() {
        admin = msg.sender;
    }

    function name() public view virtual returns (string memory);

    function transferAdmin(address next) external onlyAdmin {
        emit AdminChanged(admin, next);
        admin = next;
    }
}

contract PriceOracle is Admin {
    using FixedPoint for uint256;

    IPriceFeed public feed;
    mapping(address => uint256) public lastQuote;

    constructor(IPriceFeed feed_) {
        feed = feed_;
    }

    function name() public pure override returns (string memory) {
        return "PriceOracle";
    }

    function setFeed(IPriceFeed feed_) external onlyAdmin {
        feed = feed_;
    }

    function quote(uint256 amount) external returns (uint256 value) {
        value = amount.mulDiv(feed.latestPrice(), 1e18);
        lastQuote[msg.sender] = value;
    }
}
`,
  },
];
