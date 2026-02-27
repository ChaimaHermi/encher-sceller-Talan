/**
 * @file deploy.js
 * @description Deploy script for AuctionFactory contract
 * 
 * Usage:
 *   npx hardhat run scripts/deploy.js --network sepolia
 *   npx hardhat run scripts/deploy.js --network localhost
 */

const hre = require("hardhat");

async function main() {
  console.log("🚀 Starting deployment...\n");
  
  // Get deployer account
  const [deployer] = await hre.ethers.getSigners();
  console.log("📍 Deploying contracts with account:", deployer.address);
  
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("💰 Account balance:", hre.ethers.formatEther(balance), "ETH\n");

  // Deploy AuctionFactory
  console.log("📦 Deploying AuctionFactory...");
  const AuctionFactory = await hre.ethers.getContractFactory("AuctionFactory");
  const factory = await AuctionFactory.deploy();
  await factory.waitForDeployment();
  
  const factoryAddress = await factory.getAddress();
  console.log("✅ AuctionFactory deployed to:", factoryAddress);
  
  // Get deployment transaction details
  const deployTx = factory.deploymentTransaction();
  if (deployTx) {
    const receipt = await deployTx.wait();
    console.log("⛽ Gas used:", receipt.gasUsed.toString());
    console.log("🔗 Transaction hash:", deployTx.hash);
  }
  
  console.log("\n" + "=".repeat(60));
  console.log("📋 DEPLOYMENT SUMMARY");
  console.log("=".repeat(60));
  console.log("Network:        ", hre.network.name);
  console.log("AuctionFactory: ", factoryAddress);
  console.log("=".repeat(60));
  
  // Save deployment info to a file for frontend configuration
  const fs = require("fs");
  const deploymentInfo = {
    network: hre.network.name,
    chainId: hre.network.config.chainId,
    auctionFactory: factoryAddress,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
  };
  
  const deploymentsDir = "./deployments";
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir);
  }
  
  fs.writeFileSync(
    `${deploymentsDir}/${hre.network.name}.json`,
    JSON.stringify(deploymentInfo, null, 2)
  );
  console.log(`\n📄 Deployment info saved to ${deploymentsDir}/${hre.network.name}.json`);
  
  // Verify on Etherscan if not localhost
  if (hre.network.name === "sepolia" && process.env.ETHERSCAN_API_KEY) {
    console.log("\n⏳ Waiting for block confirmations before verification...");
    await deployTx?.wait(5); // Wait for 5 confirmations
    
    console.log("🔍 Verifying contract on Etherscan...");
    try {
      await hre.run("verify:verify", {
        address: factoryAddress,
        constructorArguments: [],
      });
      console.log("✅ Contract verified on Etherscan!");
    } catch (error) {
      if (error.message.includes("Already Verified")) {
        console.log("ℹ️  Contract already verified");
      } else {
        console.log("⚠️  Verification failed:", error.message);
      }
    }
  }
  
  console.log("\n🎉 Deployment complete!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌ Deployment failed:", error);
    process.exit(1);
  });
