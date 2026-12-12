// Verifies the Sepolia deployment on Etherscan through hardhat-verify (Etherscan API v2), using the addresses and
// constructor arguments hardhat-deploy recorded in deployments/sepolia. hardhat-deploy's own etherscan-verify task
// only speaks the retired v1 API. Already verified contracts are reported and skipped, so reruns are safe.
import hre from "hardhat";

const CONTRACTS = ["ChipFaucet", "DiceTable"] as const;

async function main() {
  if (hre.network.name !== "sepolia") throw new Error(`run with --network sepolia, not ${hre.network.name}`);
  for (const name of CONTRACTS) {
    const deployment = await hre.deployments.get(name);
    if (!deployment.args) throw new Error(`${name}: deployments/sepolia has no constructor arguments`);
    console.log(`verifying ${name} at ${deployment.address}`);
    await hre.run("verify:verify", {
      address: deployment.address,
      constructorArguments: deployment.args,
      contract: `contracts/${name}.sol:${name}`,
    });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
