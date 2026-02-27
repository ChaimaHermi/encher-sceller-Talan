/**
 * @file hardhat.config.js
 * @description Hardhat configuration for Sealed-Bid Auction contract
 * 
 * Configuration includes:
 * - Solidity compiler settings with optimizer
 * - Sepolia testnet configuration via Alchemy/Infura
 * - Gas reporter for deployment cost estimation
 * - Network timeout settings for reliable deployments
 */

require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

// Validate required environment variables for deployment
const PRIVATE_KEY = process.env.PRIVATE_KEY || "";
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || "";
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  // Solidity compiler configuration
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200, // Optimize for average number of function calls
      },
      viaIR: true, // Enable intermediate representation for better optimization
      evmVersion: "paris", // Target EVM version for Sepolia compatibility
    },
  },

  // Network configurations
  networks: {
    // Local development network (Hardhat's built-in)
    hardhat: {
      chainId: 31337,
      allowUnlimitedContractSize: false,
      gas: "auto",
      gasPrice: "auto",
    },

    // Local Hardhat node (for persistent local testing)
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
      timeout: 60000,
    },

    // Ethereum Sepolia Testnet
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
      chainId: 11155111,
      timeout: 120000, // 2 minutes timeout for slow RPCs
      gasPrice: "auto",
      // Confirmations to wait before considering deployment complete
      confirmations: 2,
    },
  },

  // Etherscan verification configuration
  etherscan: {
    apiKey: {
      sepolia: ETHERSCAN_API_KEY,
    },
  },

  // Gas reporter configuration for cost estimation
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    currency: "USD",
    gasPrice: 30, // Gwei
    coinmarketcap: process.env.COINMARKETCAP_API_KEY || "",
    outputFile: "gas-report.txt",
    noColors: true,
    excludeContracts: [],
  },

  // Path configurations
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },

  // Mocha test configuration
  mocha: {
    timeout: 120000, // 2 minutes for tests (time manipulation can be slow)
  },
};
