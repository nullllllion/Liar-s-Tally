import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";
import * as fs from "fs";
import * as path from "path";

// Live Sepolia registry entries (docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia).
const SEPOLIA_CUSDT = {
  wrapper: "0x4E7B06D78965594eB5EF5414c357ca21E1554491",
  underlying: "0xa7dA08FafDC9097Cc0E7D4f113A61e31d7e8e9b0",
};
const DRIP = 100_000_000n; // 100 cUSDT per faucet drip

/**
 * Deploys the faucet and the game. On Sepolia it reuses the official cUSDTMock. Locally it deploys mocks of the same
 * shape. Addresses are merged into web/src/config/deployments.json (keyed by chain id) for the frontend and bots.
 */
const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;
  const chainId = Number(await hre.getChainId());

  let underlying = SEPOLIA_CUSDT.underlying;
  let token = SEPOLIA_CUSDT.wrapper;
  if (chainId !== 11155111) {
    underlying = (await deploy("MockUSDT", { from: deployer, log: true })).address;
    token = (await deploy("MockConfidentialUSDT", { from: deployer, args: [underlying], log: true })).address;
  }

  const faucet = await deploy("ChipFaucet", { from: deployer, args: [underlying, token, DRIP], log: true });
  const game = await deploy("DiceTable", { from: deployer, args: [token], log: true });

  const out = {
    chainId,
    game: game.address,
    token,
    underlying,
    faucet: faucet.address,
    deployBlock: game.receipt?.blockNumber ?? 0,
  };
  const file = path.join(__dirname, "../../web/src/config/deployments.json");
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[String(chainId)] = out;
  fs.writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
  console.log("deployments written", out);
};

export default func;
func.id = "deploy_dice_table";
func.tags = ["DiceTable"];
