import hre from "hardhat";

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploiement avec le compte:", deployer.address);

  // Paramètres de l'enchère
  const startingPrice = hre.ethers.parseEther("0.01"); // 0.01 ETH prix minimum
  const durationSeconds = 7 * 24 * 60 * 60; // 7 jours

  const SealedAuction = await hre.ethers.getContractFactory("SealedAuction");
  const contract = await SealedAuction.deploy(startingPrice, durationSeconds);

  await contract.waitForDeployment();
  const address = await contract.getAddress();

  console.log("----------------------------------------");
  console.log("SealedAuction deploye avec succes !");
  console.log("Adresse du contrat:", address);
  console.log("Vendeur (seller):", deployer.address);
  console.log("Prix de depart:", hre.ethers.formatEther(startingPrice), "ETH");
  console.log("Duree:", durationSeconds / 86400, "jours");
  console.log("----------------------------------------");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
