# Sealed-Bid Auction Smart Contract

A production-ready sealed-bid auction implementation using Solidity with commit-reveal scheme, on-chain escrow, and comprehensive security protections.

## Features

- **Commit-Reveal Scheme**: Bids are hidden until the reveal phase prevents front-running
- **On-Chain Escrow**: ETH deposits required at commit time prevent fake bidding
- **Reserve Price**: Seller protection with configurable minimum bid
- **Reentrancy Protection**: OpenZeppelin ReentrancyGuard + checks-effects-interactions
- **Pull Withdrawals**: Secure refund pattern for losing bidders
- **Deadline Enforcement**: Strict phase control via block timestamps

## Project Structure

```
blockchain/
├── contracts/
│   └── SealedBidAuction.sol    # Main auction contract
├── scripts/
│   └── deploy.js               # Deployment script
├── test/
│   └── SealedBidAuction.test.js # Comprehensive test suite
├── .env.example                 # Environment configuration template
├── hardhat.config.js           # Hardhat configuration
├── package.json                # Dependencies
├── SECURITY.md                 # Security analysis document
└── README.md                   # This file
```

## Prerequisites

- Node.js >= 18.0.0
- npm or yarn
- An Ethereum wallet with Sepolia testnet ETH
- Alchemy or Infura API key

## Installation

```bash
# Navigate to blockchain directory
cd blockchain

# Install dependencies
npm install
```

## Configuration

1. Copy the environment template:
```bash
cp .env.example .env
```

2. Edit `.env` with your values:
```env
PRIVATE_KEY=your_wallet_private_key_here
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/your-api-key
ETHERSCAN_API_KEY=your_etherscan_api_key_here  # Optional
```

## Compilation

```bash
npm run compile
```

## Testing

Run the full test suite:
```bash
npm run test
```

Run with gas reporting:
```bash
REPORT_GAS=true npm run test
```

## Deployment

### Local Network

1. Start local Hardhat node:
```bash
npm run node
```

2. In another terminal, deploy:
```bash
npm run deploy:localhost
```

### Sepolia Testnet

1. Get Sepolia ETH from a faucet (e.g., https://sepoliafaucet.com/)

2. Deploy to Sepolia:
```bash
npm run deploy:sepolia
```

Or manually:
```bash
npx hardhat run scripts/deploy.js --network sepolia
```

## Contract Usage

### Auction Lifecycle

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│  COMMIT PHASE   │ ──► │  REVEAL PHASE   │ ──► │   FINALIZED     │
│                 │     │                 │     │                 │
│ • commitBid()   │     │ • revealBid()   │     │ • finalizeAuction()
│ • Deposit ETH   │     │ • Show amount   │     │ • withdraw()    │
│ • Submit hash   │     │ • Submit secret │     │ • sellerWithdraw()
└─────────────────┘     └─────────────────┘     └─────────────────┘
```

### Creating a Commitment (Off-chain)

```javascript
const ethers = require('ethers');

// Generate a random secret
const secret = ethers.keccak256(ethers.toUtf8Bytes("my-unique-secret-phrase"));

// Create commitment
const bidAmount = ethers.parseEther("1.5"); // Your bid in ETH
const bidderAddress = "0xYourAddress";

const commitment = ethers.keccak256(
  ethers.solidityPacked(
    ["address", "uint256", "bytes32"],
    [bidderAddress, bidAmount, secret]
  )
);
```

### Interacting with the Contract

```javascript
// 1. Commit (during commit phase)
// Send ETH >= your intended bid
await auction.commitBid(commitment, { value: ethers.parseEther("2.0") });

// 2. Reveal (during reveal phase)
await auction.revealBid(bidAmount, secret);

// 3. Finalize (after reveal deadline)
await auction.finalizeAuction();

// 4. Withdraw (if you lost or had excess deposit)
await auction.withdraw();

// 5. Seller withdraw (if reserve met)
await auction.sellerWithdraw();
```

## Constructor Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `_reservePrice` | uint256 | Minimum acceptable bid in wei |
| `_commitDuration` | uint256 | Commit phase duration in seconds |
| `_revealDuration` | uint256 | Reveal phase duration in seconds |

Example deployment:
```javascript
const auction = await SealedBidAuction.deploy(
  ethers.parseEther("0.5"),  // 0.5 ETH reserve
  3600,                       // 1 hour commit phase
  1800                        // 30 min reveal phase
);
```

## Security Considerations

See [SECURITY.md](./SECURITY.md) for detailed security analysis including:
- Commit-reveal cryptographic guarantees
- Escrow mechanism protections
- Potential attack vectors and mitigations
- Gas optimization strategies

## Gas Estimates

| Function | Estimated Gas |
|----------|--------------|
| `commitBid` | ~65,000 |
| `revealBid` | ~45,000 |
| `finalizeAuction` | ~35,000 |
| `withdraw` | ~30,000 |

## Contract Verification

After deploying to Sepolia, verify on Etherscan:

```bash
npx hardhat verify --network sepolia DEPLOYED_ADDRESS "RESERVE_PRICE" "COMMIT_DURATION" "REVEAL_DURATION"
```

## Development

### Run Specific Tests
```bash
npx hardhat test --grep "should allow bidder to commit"
```

### Generate Coverage Report
```bash
npm run coverage
```

### Clean Build Artifacts
```bash
npm run clean
```

## License

MIT

## Disclaimer

This contract is provided as-is for educational purposes. Before deploying to mainnet:
1. Conduct a professional security audit
2. Test extensively on testnets
3. Consider bug bounty programs
4. Implement proper key management
