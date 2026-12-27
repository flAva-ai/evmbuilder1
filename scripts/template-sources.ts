/**
 * Solidity sources for the extra templates. `npm run gen:templates` imports each one with the same importer the Import dialog
 * uses and writes src/lib/templates-extra.ts (ready-made canvas graphs, so the app doesn't ship the parser for templates).
 */
export interface TemplateSource {
  key: string;
  title: string;
  description: string;
  code: string;
}

export const TEMPLATE_SOURCES: TemplateSource[] = [
  {
    key: "payment-splitter",
    title: "Payment Splitter",
    description: "Split incoming ETH between payees by shares; each payee collects their own part",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract PaymentSplitter is ReentrancyGuard {
    uint256 public totalShares;
    uint256 public totalReleased;
    mapping(address => uint256) public shares;
    mapping(address => uint256) public released;
    address[] public payees;

    event PayeeAdded(address indexed account, uint256 shares);
    event PaymentReceived(address indexed from, uint256 amount);
    event PaymentReleased(address indexed to, uint256 amount);

    error LengthMismatch();
    error NoPayees();
    error ZeroAddress();
    error ZeroShares();
    error AlreadyPayee(address account);
    error NoSharesFor(address account);
    error NothingDue(address account);
    error TransferFailed();

    constructor(address[] memory accounts, uint256[] memory sharesList) {
        if (accounts.length != sharesList.length) revert LengthMismatch();
        if (accounts.length == 0) revert NoPayees();
        for (uint256 i = 0; i < accounts.length; i++) {
            address account = accounts[i];
            uint256 s = sharesList[i];
            if (account == address(0)) revert ZeroAddress();
            if (s == 0) revert ZeroShares();
            if (shares[account] != 0) revert AlreadyPayee(account);
            payees.push(account);
            shares[account] = s;
            totalShares += s;
            emit PayeeAdded(account, s);
        }
    }

    receive() external payable {
        emit PaymentReceived(msg.sender, msg.value);
    }

    function payeeCount() external view returns (uint256) {
        return payees.length;
    }

    function pending(address account) public view returns (uint256) {
        uint256 totalReceived = address(this).balance + totalReleased;
        return (totalReceived * shares[account]) / totalShares - released[account];
    }

    /// Each payee collects their own share (nobody can push money to an address they don't control).
    function release() external nonReentrant {
        address account = msg.sender;
        if (shares[account] == 0) revert NoSharesFor(account);
        uint256 payment = pending(account);
        if (payment == 0) revert NothingDue(account);
        released[account] += payment;
        totalReleased += payment;
        (bool ok, ) = account.call{value: payment}("");
        if (!ok) revert TransferFailed();
        emit PaymentReleased(account, payment);
    }
}
`,
  },
  {
    key: "crowdfunding",
    title: "Crowdfunding",
    description: "All-or-nothing campaign: reach the goal by the deadline or backers get refunds",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract Crowdfunding is ReentrancyGuard {
    address public immutable creator;
    uint256 public immutable goal;
    uint256 public immutable deadline;
    uint256 public raised;
    bool public withdrawn;
    mapping(address => uint256) public pledged;

    event Pledged(address indexed backer, uint256 amount);
    event Withdrawn(address indexed creator, uint256 amount);
    event Refunded(address indexed backer, uint256 amount);

    error CampaignEnded();
    error CampaignRunning();
    error GoalNotReached();
    error GoalReached();
    error NotCreator();
    error AlreadyWithdrawn();
    error NothingToRefund();
    error ZeroAmount();
    error BadSetup();
    error TransferFailed();

    constructor(uint256 goalWei, uint256 durationDays) {
        if (goalWei == 0 || durationDays == 0) revert BadSetup();
        creator = msg.sender;
        goal = goalWei;
        deadline = block.timestamp + durationDays * 1 days;
    }

    function pledge() external payable {
        if (block.timestamp >= deadline) revert CampaignEnded();
        if (msg.value == 0) revert ZeroAmount();
        pledged[msg.sender] += msg.value;
        raised += msg.value;
        emit Pledged(msg.sender, msg.value);
    }

    function withdraw() external nonReentrant {
        if (msg.sender != creator) revert NotCreator();
        if (block.timestamp < deadline) revert CampaignRunning();
        if (raised < goal) revert GoalNotReached();
        if (withdrawn) revert AlreadyWithdrawn();
        withdrawn = true;
        uint256 amount = address(this).balance;
        (bool ok, ) = creator.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(creator, amount);
    }

    function refund() external nonReentrant {
        if (block.timestamp < deadline) revert CampaignRunning();
        if (raised >= goal) revert GoalReached();
        uint256 amount = pledged[msg.sender];
        if (amount == 0) revert NothingToRefund();
        pledged[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Refunded(msg.sender, amount);
    }
}
`,
  },
  {
    key: "subscription",
    title: "Subscription",
    description: "Pay a fixed ETH price to subscribe for a period; the owner withdraws the revenue",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract Subscription is Ownable {
    uint256 public price;
    uint256 public immutable period;
    mapping(address => uint256) public expiresAt;

    event Subscribed(address indexed subscriber, uint256 paidUntil);
    event PriceChanged(uint256 newPrice);
    event Withdrawn(address indexed to, uint256 amount);

    error WrongPayment(uint256 expected, uint256 sent);
    error BadSetup();
    error TransferFailed();

    constructor(address initialOwner, uint256 priceWei, uint256 periodDays) Ownable(initialOwner) {
        if (priceWei == 0 || periodDays == 0) revert BadSetup();
        price = priceWei;
        period = periodDays * 1 days;
    }

    function isActive(address account) public view returns (bool) {
        return expiresAt[account] > block.timestamp;
    }

    /// Pay once per period. Paying early extends from the current expiry.
    function subscribe() external payable {
        if (msg.value != price) revert WrongPayment(price, msg.value);
        uint256 start = expiresAt[msg.sender] > block.timestamp ? expiresAt[msg.sender] : block.timestamp;
        expiresAt[msg.sender] = start + period;
        emit Subscribed(msg.sender, expiresAt[msg.sender]);
    }

    function setPrice(uint256 newPrice) external onlyOwner {
        if (newPrice == 0) revert BadSetup();
        price = newPrice;
        emit PriceChanged(newPrice);
    }

    function withdraw(address payable to) external onlyOwner {
        uint256 amount = address(this).balance;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(to, amount);
    }
}
`,
  },
  {
    key: "token-faucet",
    title: "Token Faucet",
    description: "Hands out a fixed amount of an ERC-20 to each address once per cooldown",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract TokenFaucet is Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    uint256 public dripAmount;
    uint256 public cooldown;
    mapping(address => uint256) public lastClaim;

    event Dripped(address indexed to, uint256 amount);
    event SettingsChanged(uint256 dripAmount, uint256 cooldown);

    error TooSoon(uint256 availableAt);
    error FaucetEmpty();
    error ZeroAddress();

    constructor(address initialOwner, IERC20 tokenAddress, uint256 dripAmountUnits, uint256 cooldownSeconds) Ownable(initialOwner) {
        if (address(tokenAddress) == address(0)) revert ZeroAddress();
        token = tokenAddress;
        dripAmount = dripAmountUnits;
        cooldown = cooldownSeconds;
    }

    function nextClaimAt(address account) public view returns (uint256) {
        uint256 last = lastClaim[account];
        return last == 0 ? 0 : last + cooldown;
    }

    function drip() external {
        uint256 availableAt = nextClaimAt(msg.sender);
        if (block.timestamp < availableAt) revert TooSoon(availableAt);
        if (token.balanceOf(address(this)) < dripAmount) revert FaucetEmpty();
        lastClaim[msg.sender] = block.timestamp;
        token.safeTransfer(msg.sender, dripAmount);
        emit Dripped(msg.sender, dripAmount);
    }

    function setSettings(uint256 dripAmountUnits, uint256 cooldownSeconds) external onlyOwner {
        dripAmount = dripAmountUnits;
        cooldown = cooldownSeconds;
        emit SettingsChanged(dripAmountUnits, cooldownSeconds);
    }

    function sweep(address to) external onlyOwner {
        token.safeTransfer(to, token.balanceOf(address(this)));
    }
}
`,
  },
  {
    key: "soulbound-badge",
    title: "Soulbound Badge",
    description: "Non-transferable ERC-721 badges the owner awards (and can revoke)",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract SoulboundBadge is ERC721, Ownable {
    uint256 private _nextTokenId;
    string private _baseTokenURI;

    error Soulbound();

    constructor(address initialOwner, string memory baseURI) ERC721("Badge", "BADGE") Ownable(initialOwner) {
        _baseTokenURI = baseURI;
    }

    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }

    function award(address to) external onlyOwner returns (uint256 tokenId) {
        tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
    }

    function revoke(uint256 tokenId) external onlyOwner {
        _burn(tokenId);
    }

    /// Minting (from == 0) and burning (to == 0) are allowed; moving a badge between holders is not.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) revert Soulbound();
        return super._update(to, tokenId, auth);
    }
}
`,
  },
  {
    key: "english-auction",
    title: "English Auction",
    description: "Ascending-bid ETH auction for an NFT with pull-based refunds for outbid bidders",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract EnglishAuction is ReentrancyGuard {
    IERC721 public immutable nft;
    uint256 public immutable tokenId;
    address public immutable seller;
    uint256 public immutable endTime;
    uint256 public immutable minIncrement;
    address public highestBidder;
    uint256 public highestBid;
    bool public started;
    bool public settled;
    mapping(address => uint256) public refunds;

    event Started(uint256 reserve, uint256 endTime);
    event Bid(address indexed bidder, uint256 amount);
    event Settled(address indexed winner, uint256 amount);
    event Refunded(address indexed bidder, uint256 amount);

    error NotSeller();
    error NotStarted();
    error AlreadyStarted();
    error Ended();
    error StillRunning();
    error AlreadySettled();
    error BidTooLow(uint256 minimum);
    error NothingToRefund();
    error TransferFailed();

    constructor(IERC721 nftAddress, uint256 nftId, uint256 durationHours, uint256 minIncrementWei) {
        nft = nftAddress;
        tokenId = nftId;
        seller = msg.sender;
        endTime = block.timestamp + durationHours * 1 hours;
        minIncrement = minIncrementWei;
    }

    /// The seller approves this contract for the token, then calls start with the opening (reserve) price.
    function start(uint256 reserve) external {
        if (msg.sender != seller) revert NotSeller();
        if (started) revert AlreadyStarted();
        started = true;
        highestBid = reserve;
        nft.transferFrom(seller, address(this), tokenId);
        emit Started(reserve, endTime);
    }

    function bid() external payable {
        if (!started) revert NotStarted();
        if (block.timestamp >= endTime) revert Ended();
        uint256 minimum = highestBidder == address(0) ? highestBid : highestBid + minIncrement;
        if (msg.value < minimum) revert BidTooLow(minimum);
        if (highestBidder != address(0)) refunds[highestBidder] += highestBid;
        highestBidder = msg.sender;
        highestBid = msg.value;
        emit Bid(msg.sender, msg.value);
    }

    function withdrawRefund() external nonReentrant {
        uint256 amount = refunds[msg.sender];
        if (amount == 0) revert NothingToRefund();
        refunds[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Refunded(msg.sender, amount);
    }

    function settle() external nonReentrant {
        if (!started) revert NotStarted();
        if (block.timestamp < endTime) revert StillRunning();
        if (settled) revert AlreadySettled();
        settled = true;
        if (highestBidder == address(0)) {
            nft.transferFrom(address(this), seller, tokenId);
        } else {
            nft.transferFrom(address(this), highestBidder, tokenId);
            (bool ok, ) = seller.call{value: highestBid}("");
            if (!ok) revert TransferFailed();
        }
        emit Settled(highestBidder, highestBid);
    }
}
`,
  },
  {
    key: "timelock-queue",
    title: "Timelock Queue",
    description: "Queue admin actions, wait a delay, then anyone can see them coming before they execute",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract TimelockQueue {
    uint256 public constant GRACE_PERIOD = 14 days;
    uint256 public immutable delay;
    address public admin;
    mapping(bytes32 => uint256) public eta;

    event Queued(bytes32 indexed id, address indexed target, uint256 value, bytes data, uint256 eta);
    event Executed(bytes32 indexed id, address indexed target, uint256 value, bytes data);
    event Cancelled(bytes32 indexed id);
    event AdminChanged(address indexed newAdmin);

    error NotAdmin();
    error DelayTooShort();
    error AlreadyQueued(bytes32 id);
    error NotQueued(bytes32 id);
    error NotReady(uint256 eta);
    error Expired();
    error CallFailed();

    constructor(address initialAdmin, uint256 delaySeconds) {
        if (delaySeconds < 1 hours) revert DelayTooShort();
        admin = initialAdmin;
        delay = delaySeconds;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    receive() external payable {}

    function idOf(address target, uint256 value, bytes calldata data, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(target, value, data, salt));
    }

    function queue(address target, uint256 value, bytes calldata data, bytes32 salt) external onlyAdmin returns (bytes32 id) {
        id = idOf(target, value, data, salt);
        if (eta[id] != 0) revert AlreadyQueued(id);
        eta[id] = block.timestamp + delay;
        emit Queued(id, target, value, data, eta[id]);
    }

    function execute(address target, uint256 value, bytes calldata data, bytes32 salt) external payable onlyAdmin returns (bytes memory result) {
        bytes32 id = idOf(target, value, data, salt);
        uint256 when_ = eta[id];
        if (when_ == 0) revert NotQueued(id);
        if (block.timestamp < when_) revert NotReady(when_);
        if (block.timestamp > when_ + GRACE_PERIOD) revert Expired();
        delete eta[id];
        bool ok;
        (ok, result) = target.call{value: value}(data);
        if (!ok) revert CallFailed();
        emit Executed(id, target, value, data);
    }

    function cancel(bytes32 id) external onlyAdmin {
        if (eta[id] == 0) revert NotQueued(id);
        delete eta[id];
        emit Cancelled(id);
    }

    /// Changing the admin also goes through the queue: call this from an executed action.
    function setAdmin(address newAdmin) external {
        if (msg.sender != address(this)) revert NotAdmin();
        admin = newAdmin;
        emit AdminChanged(newAdmin);
    }
}
`,
  },
  {
    key: "tip-jar",
    title: "Tip Jar",
    description: "Accept tips with a short message, keep a public wall, owner withdraws",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract TipJar is Ownable {
    struct Tip {
        address from;
        uint256 amount;
        uint256 at;
        string message;
    }

    Tip[] public tips;
    uint256 public totalTipped;
    uint256 public constant MAX_MESSAGE = 140;

    event Tipped(address indexed from, uint256 amount, string message);
    event Withdrawn(address indexed to, uint256 amount);

    error ZeroTip();
    error MessageTooLong();
    error TransferFailed();

    constructor(address initialOwner) Ownable(initialOwner) {}

    receive() external payable {
        _record("");
    }

    function tip(string calldata message) external payable {
        if (bytes(message).length > MAX_MESSAGE) revert MessageTooLong();
        _record(message);
    }

    function tipCount() external view returns (uint256) {
        return tips.length;
    }

    function _record(string memory message) internal {
        if (msg.value == 0) revert ZeroTip();
        tips.push(Tip(msg.sender, msg.value, block.timestamp, message));
        totalTipped += msg.value;
        emit Tipped(msg.sender, msg.value, message);
    }

    function withdraw(address payable to) external onlyOwner {
        uint256 amount = address(this).balance;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(to, amount);
    }
}
`,
  },
  {
    key: "erc4626-vault",
    title: "ERC-4626 Vault",
    description: "Standard tokenised vault: deposit an ERC-20, receive shares, redeem them later",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";

contract SimpleVault is ERC4626 {
    constructor(IERC20 asset_) ERC20("Vault Shares", "vSHARE") ERC4626(asset_) {}
}
`,
  },
  {
    key: "governance-token",
    title: "Governance Token",
    description: "ERC-20 with voting power, delegation and permit, ready to plug into a Governor",
    code: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract GovToken is ERC20, ERC20Permit, ERC20Votes, Ownable {
    constructor(address initialOwner) ERC20("Gov Token", "GOV") ERC20Permit("Gov Token") Ownable(initialOwner) {
        _mint(initialOwner, 1_000_000 * 10 ** decimals());
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
`,
  },
];
