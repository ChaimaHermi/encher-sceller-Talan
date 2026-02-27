import hre from "hardhat";

async function main() {
  const startingPriceEth = process.env.DEPLOY_STARTING_PRICE || "0.01";
  const durationDays = process.env.DEPLOY_DURATION_DAYS || "7";

  const startingPrice = hre.ethers.parseEther(startingPriceEth);
  const durationSeconds = parseInt(durationDays, 10) * 24 * 60 * 60;

  const SealedAuction = await hre.ethers.getContractFactory("SealedAuction");
  const contract = await SealedAuction.deploy(startingPrice, durationSeconds);
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  console.log(JSON.stringify({ address }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
