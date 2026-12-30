/** The first-time-user walkthrough. Plain language; names match the labels in the app. */
export type GuideFamily = "both" | "evm" | "solana";

export interface GuideStep {
  id: string;
  title: string;
  family: GuideFamily;
  /** Where to find it in the app. */
  where: string;
  /** One or two sentences: what it does and why you'd want it. */
  what: string;
  steps: string[];
  /** Something to be careful about. */
  careful?: string;
  /** Needs a signed-in account / Pro. */
  needs?: string;
}

export interface GuideSection {
  id: string;
  title: string;
  intro: string;
  items: GuideStep[];
}

export const GUIDE: GuideSection[] = [
  {
    id: "start",
    title: "1. Your first contract",
    intro: "Do these in order the first time. It takes about ten minutes and costs nothing, because you will use a test network.",
    items: [
      {
        id: "pick-chain", title: "Choose EVM or Solana", family: "both", where: "The first screen / chain picker",
        what: "EVM covers Avalanche, Ethereum, Base, Arbitrum, Optimism, Polygon, BNB, Linea and Scroll. Solana uses Anchor programs. Flava builds different code for each.",
        steps: ["Pick the family you want. You can switch later from the same place.", "If you are new to both, pick EVM on Fuji (Avalanche's test network): it is the quickest to try."],
      },
      {
        id: "wallet", title: "Get a wallet (only when you want to deploy)", family: "both", where: "Start screen → Sign in with email, then later the Deploy tab",
        what: "A wallet is an account you control that holds funds and signs deployments. You do not need one to build, read the generated code, use templates or take the tour: sign in with your email for that. You need one only to put a contract or program on a network.",
        steps: ["EVM chains: install MetaMask or Core (core.app), create a wallet, and write the recovery phrase on paper. Solana: install Phantom or Solflare.", "Test networks use free test coins. For Avalanche Fuji, get free test AVAX from the Core faucet (faucet.avax.network). For Solana devnet, use the Solana faucet or the airdrop button in your wallet.", "In Flava, open the Deploy tab and press Connect wallet when you are ready."],
        careful: "Never share your recovery phrase with anyone, including Flava. Nobody legitimate will ever ask for it. Flava can't create or hold a wallet for you.",
      },
      {
        id: "template", title: "Start from a template", family: "both", where: "Top bar → Templates",
        what: "A template is a ready-made flow (a token, an NFT collection, a crowdfund, an escrow…). It is the fastest way to see what Flava does.",
        steps: ["Open Templates and pick one, for example ERC20 Token (EVM) or Counter (Solana).", "The blocks appear on the Canvas. Each block is a piece of the contract. Click one to change its settings.", "Rename the flow by clicking its title at the top left."],
      },
      {
        id: "read-code", title: "Read the code Flava wrote", family: "both", where: "Canvas / Code tabs",
        what: "Every change you make on the canvas is turned into real code you can read, copy or download.",
        steps: ["Click the Code tab. On EVM you see the Solidity; on Solana you see lib.rs, the IDL and the project files.", "Use Copy or Download to take the code with you. It is yours: there is no lock-in."],
      },
      {
        id: "check", title: "Check it before you deploy", family: "both", where: "Code tab → Lint (and Audit on EVM)",
        what: "Lint is a fast, built-in check for common mistakes (missing access control, unsafe calls, missing signer checks). Audit asks the AI assistant to review the contract.",
        steps: ["Open Lint and read anything marked high or medium first.", "Click a finding to see what it means and how to fix it.", "Fix it on the canvas, or in the code, and run Lint again."],
        careful: "Lint and Audit catch common problems. They do not prove a contract is safe. Have contracts that hold real money reviewed by a person.",
      },
      {
        id: "connect-wallet", title: "Connect a wallet and get test coins", family: "both", where: "Top right → Connect wallet",
        what: "Deploying needs a wallet (MetaMask, Core, Phantom…) with a little test currency for fees.",
        steps: ["Connect your wallet and choose a test network: Fuji for Avalanche, Sepolia for Ethereum, Devnet for Solana.", "Get free test coins from the network's faucet (search '<network name> faucet').", "Never use a wallet that holds real money until you are comfortable."],
        careful: "Flava never asks for your seed phrase or private key. If anything does, stop.",
      },
      {
        id: "deploy", title: "Deploy", family: "both", where: "Deploy tab",
        what: "Sends your contract or program to the network. The wallet asks you to confirm.",
        steps: ["Open Deploy and check the network name shown.", "On EVM, Flava first simulates the deploy and tells you if it would fail, before the wallet asks you to sign.", "Press Deploy and confirm in your wallet. You get an address and an explorer link.", "On EVM you can download the ABI. On Solana, 'Build it for me' compiles for you if your server has a build service; otherwise choose a .so file you built with anchor build."],
        careful: "Mainnet deploys use real money and ask for an extra confirmation. Do the whole thing on a test network first.",
      },
      {
        id: "interact", title: "Try your deployed contract", family: "evm", where: "Interact tab",
        what: "Call the contract's functions from the page: read values, or send transactions.",
        steps: ["Open Interact. Your new address is filled in.", "Reads (blue) are free. Writes ask your wallet to sign.", "Use the Transaction tab to paste any transaction hash and see it explained in plain words."],
      },
    ],
  },
  {
    id: "bring",
    title: "2. Use code you already have",
    intro: "You do not have to start from blocks.",
    items: [
      {
        id: "import", title: "Import", family: "both", where: "Top bar → Import",
        what: "Paste existing Solidity (EVM) or an Anchor lib.rs (Solana), or drop a .sol file onto the window. Flava turns it into blocks where it can, and keeps the rest as custom code, copied exactly.",
        steps: ["Click Import and paste or upload.", "Read the preview: it lists what became blocks and what was kept as custom code.", "Confirm to place it on the canvas."],
      },
      {
        id: "flows", title: "Save and organise flows", family: "both", where: "Top bar → Flows",
        what: "Signed-in accounts can save flows online and open them on any device.",
        steps: ["Open Flows and choose Save.", "Open or delete saved flows from the same menu.", "Flows → 'Share a copy with a team…' shares the canvas with a team (see Teams below)."],
        needs: "A signed-in account (wallet sign-in, free).",
      },
    ],
  },
  {
    id: "evm-tools",
    title: "3. EVM tools",
    intro: "Open a contract's Tools tab. Each tool is one sub-tab.",
    items: [
      { id: "evm-tests", title: "Tests", family: "evm", where: "Tools → Tests", what: "Generates Foundry tests for your contract, including fuzz and invariant tests that throw random inputs at it.", steps: ["Open Tests and read the generated files.", "Download the project zip: it includes test/<Name>.t.sol, .fuzz.t.sol and .invariant.t.sol.", "Run them on your machine with `forge test`."], careful: "Generated tests are a starting point. Add cases for your own rules." },
      { id: "evm-docs", title: "Docs", family: "evm", where: "Tools → Docs", what: "Writes a Markdown reference for the contract: functions, events, roles, state variables.", steps: ["Open Docs.", "Fill in any 'Not described yet' notes you want to explain.", "Copy or download the Markdown into your repo."] },
      { id: "evm-gas", title: "Gas and size", family: "evm", where: "Tools → Gas and size", what: "Shows how much each function costs and whether the contract fits the 24 KB size limit.", steps: ["Open the tab and press Analyse.", "Look for functions with high cost and for a size warning.", "Change the contract and run it again to compare."] },
      { id: "evm-verify", title: "Verify", family: "evm", where: "Tools → Verify", what: "Publishes your source code on the block explorer so people can read it.", steps: ["Deploy first.", "Open Verify, pick the explorer, and paste your explorer API key if asked.", "Press Verify and wait for the confirmation."], careful: "Your explorer key is used for that one request and is not stored." },
      { id: "evm-multichain", title: "Multi-chain", family: "evm", where: "Tools → Multi-chain", what: "Deploys the same contract to several chains at the same address, using the standard CREATE2 factory. The address depends on your salt, the code and the arguments, not on your wallet or the chain.", steps: ["Press Compile, then choose a salt (any text). The address that will be used on every chain is shown.", "Tick the chains and press Check chains to see which are ready (a chain without the factory is skipped; one that already has code at that address is left alone).", "Tick the confirmation and press Deploy. The wallet asks you to switch network and sign once per chain."], careful: "Use the same salt, code and arguments if you want the same address everywhere. Changing any of them changes the address." },
      { id: "evm-safe", title: "Safe handoff", family: "evm", where: "Tools → Safe handoff", what: "Puts a contract under a Safe multisig so no single key can change it. Flava checks the Safe really exists on this network first.", steps: ["Enter your Safe's address and read the Safe info it shows (owners and how many signatures are needed).", "Either send the ownership transfer from your wallet (if you own the contract), or download the transaction file to import into the Safe app.", "For contracts that need the new owner to accept, finish by accepting from the Safe."], careful: "A Safe has a different address on each chain unless it was created identically. Check it on this network, and use a Safe that needs more than one signature." },
      { id: "evm-monitor", title: "Monitor", family: "evm", where: "Tools → Monitor (or the dashboard's Watch button)", what: "Sends an alert to Slack, Discord or your own web address when something happens: events, ownership or upgrade changes, or a balance crossing a limit.", steps: ["Choose what to watch and paste your webhook address (https only).", "Use 'Check now' to send a test alert.", "Pause or delete a monitor any time."], needs: "A signed-in account. Free plans can run 3 monitors, Pro 50." },
      { id: "evm-upgrade", title: "Upgrade", family: "evm", where: "Tools → Upgrade", what: "A proxy keeps your contract's address and data fixed while the code behind it can be replaced. This tool checks your contract is ready, deploys a proxy, and later upgrades it.", steps: ["Read the readiness checks and fix any problems.", "Deploy the implementation and a proxy for it.", "To upgrade later, enter the new implementation address (and a setup call if needed) and press Upgrade.", "Use Transfer to hand control to a Safe."], careful: "Run Storage layout on old vs new code before every upgrade." },
      { id: "evm-storage", title: "Storage layout", family: "evm", where: "Tools → Storage layout", what: "Compares the old and new version of a contract and tells you if an upgrade would scramble existing data.", steps: ["On the old version, press Save as baseline (it is remembered in your browser).", "Paste the new version and press Compare.", "Read the verdict: Problems must be fixed; Warnings need a look; appended variables are fine."], careful: "Never upgrade a live proxy while this says 'problem'." },
      { id: "evm-token", title: "Token launcher", family: "evm", where: "Tools → Token launcher", what: "Builds a standard token (name, symbol, supply, optional features) and puts it on the canvas.", steps: ["Fill in the form.", "Press 'Put on canvas'.", "Then lint, deploy and verify as usual."] },
      { id: "evm-launchers", title: "NFT, vesting, airdrop", family: "evm", where: "Tools → NFT, vesting, airdrop", what: "Three launchers: an NFT collection, a vesting schedule for team tokens, and a Merkle-proof airdrop from a CSV.", steps: ["Pick one and fill in its form.", "For airdrops, paste a CSV of address,amount; Flava builds the Merkle tree and the claim file.", "Put it on the canvas, then deploy."] },
      { id: "evm-multisend", title: "Multisend", family: "evm", where: "Tools → Multisend", what: "Pays many addresses from one CSV, in batches, in ETH/AVAX or an ERC-20.", steps: ["Connect your wallet and press Deploy to put the small sender contract on your chain (once per chain).", "Paste a CSV (address,amount). Problems are listed line by line.", "For tokens, approve first. Then Send: each batch is simulated, then confirmed in your wallet."], careful: "Check the total. Sends cannot be undone." },
      { id: "evm-dapp", title: "dApp front end", family: "evm", where: "Tools → dApp front end", what: "Generates a Next.js website that talks to your contract. It can publish it on Vercel for you.", steps: ["Choose options and preview the files.", "Download the zip, or use 'Publish on Vercel' and paste a Vercel token.", "Open the live link."], careful: "The Vercel token is used for that one request and not stored. Create a short-lived token." },
      { id: "evm-github", title: "GitHub", family: "evm", where: "Tools → GitHub", what: "Creates a GitHub repository containing the whole project.", steps: ["Paste a GitHub token with repo permission.", "Choose the repository name and visibility.", "Press Create; open the link."], careful: "Use a token you can delete afterwards." },
    ],
  },
  {
    id: "solana-tools",
    title: "4. Solana tools",
    intro: "Solana has Deploy, Inspect, Tools and Wallet & costs tabs next to Canvas and Code.",
    items: [
      { id: "sol-deploy", title: "Deploy a program", family: "solana", where: "Deploy tab", what: "Uploads your compiled program (.so) and sets it up on devnet or testnet.", steps: ["Get a .so: either press 'Build it for me' (if available) or run `anchor build` locally.", "Choose a keypair file or generate one. The program id must match the one in the code.", "Check the cost summary, then press Deploy and approve each step."], careful: "The upgrade authority controls the program. Keep its key safe." },
      { id: "sol-inspect", title: "Inspect", family: "solana", where: "Inspect tab", what: "Looks up an account, a transaction or a PDA (a derived address) and explains it.", steps: ["Choose Account, Transaction or PDA.", "Paste the address or signature (for a PDA, the program id and seeds).", "Read the decoded result."] },
      { id: "sol-tests", title: "Tests", family: "solana", where: "Tools → Tests", what: "Generates TypeScript tests for your program.", steps: ["Open the tab and read the files.", "Download the project and run `anchor test`."] },
      { id: "sol-size", title: "Size and cost", family: "solana", where: "Tools → Size and cost", what: "Estimates account sizes and the SOL needed for rent and deployment.", steps: ["Open the tab.", "Compare account sizes and the total deploy cost.", "Fund your wallet with that much plus a margin."] },
      { id: "sol-authority", title: "Authority", family: "solana", where: "Tools → Authority", what: "Reads who can upgrade a program, and lets you transfer that power, make the program permanent, or close it.", steps: ["Enter the program id.", "Read the current authority and size.", "Choose an action and approve it in your wallet."], careful: "Making a program immutable and closing it cannot be undone." },
      { id: "sol-monitor", title: "Monitor", family: "solana", where: "Tools → Monitor", what: "Alerts for program upgrades, balance changes or failed activity.", steps: ["Pick what to watch and add a webhook address.", "Press 'Check now' to test it."], needs: "A signed-in account." },
      { id: "sol-token", title: "Token launcher", family: "solana", where: "Tools → Token launcher", what: "Creates an SPL token (name, symbol, decimals, supply).", steps: ["Fill in the form and review the cost.", "Approve in your wallet."] },
      { id: "sol-dapp", title: "dApp front end and GitHub", family: "solana", where: "Tools → dApp front end / GitHub", what: "Same as on EVM: a ready website for your program and a GitHub repo for the project.", steps: ["Generate the files, or publish on Vercel.", "Use the GitHub tab to create a repository."] },
      { id: "sol-wallet", title: "Wallet & costs", family: "solana", where: "Wallet & costs tab", what: "Shows your balance and an estimate of what running your program will cost.", steps: ["Connect your wallet.", "Read the estimates before you deploy."] },
    ],
  },
  {
    id: "account",
    title: "5. Your account, dashboard and team",
    intro: "These need a free sign-in (a wallet signature — no password, no email).",
    items: [
      { id: "signin", title: "Sign in", family: "both", where: "Flows menu → Sign in", what: "Signing a message with your wallet proves it is you. It costs nothing and sends no transaction.", steps: ["Open the Flows menu and choose Sign in.", "Pick EVM or Solana wallet and approve the signature."] },
      { id: "dashboard", title: "Your deployments", family: "both", where: "Flows menu → Your deployments (/dashboard)", what: "A list of everything you deployed, with live data: balance, owner, token details, upgrade authority.", steps: ["Deploy while signed in and it appears automatically; or add one by hand.", "Press Refresh for the latest numbers.", "Press 'Watch this' to get alerts about it."] },
      { id: "teams", title: "Teams", family: "both", where: "Flows menu → Teams (/teams)", what: "Share flows and deployment records with colleagues. Roles: admin, editor, viewer.", steps: ["Create a team (Pro) or paste an invitation to join one (free).", "Admins create single-use invitation links and choose the role.", "Share a copy of a flow from the Flows menu, or share a deployment from the team page.", "The activity list shows who did what."], careful: "Send an invitation link only to the person you mean. Each works once and expires after 7 days." },
      { id: "plans", title: "Plans and limits", family: "both", where: "Pricing page", what: "Free accounts have monthly allowances (compiles, AI help, builds) and small limits on monitors and saved deployments. Pro raises them.", steps: ["Open Pricing to see current limits.", "Your usage meter in the Flows menu shows what you have left."] },
    ],
  },
  {
    id: "safety",
    title: "6. Staying safe",
    intro: "A few habits that prevent most losses.",
    items: [
      {
        id: "habits", title: "Before you use real money", family: "both", where: "Always",
        what: "Everything here is a tool, not a guarantee.",
        steps: ["Practise on a test network first.", "Run Lint, read the generated code, run the tests.", "Have someone experienced review anything that will hold other people's money.", "Keep admin keys in a hardware wallet or a Safe.", "Never paste a seed phrase or private key into any website, including this one."],
      },
    ],
  },
];

export const GUIDE_STEP_COUNT = GUIDE.reduce((n, s) => n + s.items.length, 0);
