/**
 * Give the local end-to-end chain (apps/dapp-e2e) the outside market the dapp's "pay with
 * USDC" flows buy GSUSD on: a mock USDC with six decimals, a GSUSD/USDC Uniswap v3 pool at
 * the 0.05% tier initialised at one dollar, one full-range position from the liquidity
 * wallet, and USDC in the test wallet. The token and the fee are written into
 * deployments/e2e.json under config.usdcMarket for the bootstrap and the dapp. Refuses to
 * run anywhere but e2e: on a real chain the market is whatever its liquidity providers make.
 *
 *   LP_ADDRESS=0x90F7... E2E_WALLET=0x7099... npx hardhat run scripts/seed-e2e-usdc-market.ts --network e2e
 *
 * Env:
 *   LP_ADDRESS    required; an unlocked node account that already holds a vault (seed-testnet-dex.ts)
 *   E2E_WALLET    required; receives FUND_USDC
 *   MARKET_DEPTH  GSUSD, and the same number of USDC, in the position (default 20000)
 *   FUND_USDC     USDC minted to the test wallet (default 10000)
 */
import { ethers, network } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describeError } from "./lib/redact";

const POOL_FEE = 500;
const TICK_SPACING = 10;
const MAX_TICK = 887272;
const USDC_DECIMALS = 6;
const Q96 = 2n ** 96n;
const ORACLE_PRICE_SCALE = 10n ** 8n;
/** The extra debt is backed at 300%, so the suite's price moves never reach this vault. */
const COLLATERAL_MULTIPLE = 3n;

/**
 * A fixed gas limit for the vault calls. On a vault that already carries debt the node's
 * estimator overshoots the 2^24 a transaction may use (the registry hook behaves differently
 * with the gas it is given, which a bisecting estimator reads as "needs more").
 */
const VAULT_GAS = { gasLimit: 2_000_000n };

const FACTORY_ABI = [
  "function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)",
  "function createPool(address tokenA, address tokenB, uint24 fee) returns (address pool)",
];
const POOL_ABI = ["function initialize(uint160 sqrtPriceX96)", "function liquidity() view returns (uint128)"];
const POSITION_MANAGER_ABI = [
  "function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
];

/**
 * sqrtPriceX96 for one GSUSD (18 decimals) to one USDC (6 decimals). The price Uniswap
 * stores is token1 per token0 in raw units: 1e-12 when GSUSD is token0, 1e12 when USDC is.
 * Both square roots are exact: 1e-6 and 1e6.
 */
function sqrtPriceX96AtPar(gsusdIsToken0: boolean): bigint {
  return gsusdIsToken0 ? Q96 / 10n ** 6n : Q96 * 10n ** 6n;
}

/** Runs one step and names it when it fails: a bare revert says nothing about which call it was. */
async function step<T>(label: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw new Error(`${label}: ${describeError(error)}`);
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}.`);
  return ethers.getAddress(value);
}

async function main() {
  if (network.name !== "e2e") {
    throw new Error(`Refusing on ${network.name}: this seeds a test market for the local end-to-end chain only.`);
  }
  const snapPath = resolve(__dirname, "../deployments/e2e.json");
  const snap = JSON.parse(readFileSync(snapPath, "utf8"));
  const uniswap = snap.config.uniswap;
  if (!uniswap) throw new Error("Run deploy-e2e-dex.ts first: the snapshot has no Uniswap deployment.");

  const lp = await ethers.getSigner(required("LP_ADDRESS"));
  const wallet = required("E2E_WALLET");
  const depth = process.env.MARKET_DEPTH ?? "20000";
  const gsusdDepth = ethers.parseUnits(depth, 18);
  const usdcDepth = ethers.parseUnits(depth, USDC_DECIMALS);

  const usdc = await (await ethers.getContractFactory("MockERC20", lp)).deploy("USD Coin", "USDC", USDC_DECIMALS);
  await usdc.waitForDeployment();
  const usdcAddr = await usdc.getAddress();
  const gsusdAddr: string = snap.addresses.stablecoin;
  const paxgAddr: string = snap.config.paxgToken;

  // The GSUSD side comes from the liquidity wallet's own vault, as the PAXG pool's did.
  const oracle = await ethers.getContractAt("GoldOracle", snap.addresses.oracle, lp);
  const [price8, ok] = await oracle.getValidatedPrice(paxgAddr);
  if (!ok || price8 === 0n) throw new Error("The oracle has no validated PAXG price.");
  const vault = await ethers.getContractAt("GoldVault", snap.addresses.vault, lp);
  const paxg = await ethers.getContractAt("MockERC20", paxgAddr, lp);
  const gsusd = await ethers.getContractAt("GoldStablecoin", gsusdAddr, lp);
  // The origination fee comes out of what the minter receives, so the mint is grossed up.
  const feeBps = BigInt(await vault.originationFeeBps());
  const mintAmount = (gsusdDepth * 10_000n) / (10_000n - feeBps) + 1n;
  const collateral = (mintAmount * COLLATERAL_MULTIPLE * ORACLE_PRICE_SCALE) / price8 + 1n;
  await step("minting test PAXG", async () => (await paxg.mint(lp.address, collateral)).wait());
  await step("approving the vault", async () => (await paxg.approve(snap.addresses.vault, collateral)).wait());
  await step("depositing collateral", async () => (await vault.deposit(paxgAddr, collateral, VAULT_GAS)).wait());
  await step("minting GSUSD", async () => (await vault.mint(mintAmount, VAULT_GAS)).wait());
  await step("minting test USDC", async () => (await usdc.mint(lp.address, usdcDepth)).wait());

  const gsusdIsToken0 = gsusdAddr.toLowerCase() < usdcAddr.toLowerCase();
  const token0 = gsusdIsToken0 ? gsusdAddr : usdcAddr;
  const token1 = gsusdIsToken0 ? usdcAddr : gsusdAddr;
  const factory = new ethers.Contract(uniswap.factory, FACTORY_ABI, lp);
  await step("creating the pool", async () => (await factory.createPool(token0, token1, POOL_FEE)).wait());
  const poolAddr: string = await factory.getPool(token0, token1, POOL_FEE);
  const pool = new ethers.Contract(poolAddr, POOL_ABI, lp);
  await step("initialising the pool", async () => (await pool.initialize(sqrtPriceX96AtPar(gsusdIsToken0))).wait());

  await (await gsusd.approve(uniswap.positionManager, gsusdDepth)).wait();
  await (await usdc.approve(uniswap.positionManager, usdcDepth)).wait();
  const usable = Math.floor(MAX_TICK / TICK_SPACING) * TICK_SPACING;
  const positionManager = new ethers.Contract(uniswap.positionManager, POSITION_MANAGER_ABI, lp);
  await step("minting the position", async () =>
    (await positionManager.mint({
      token0,
      token1,
      fee: POOL_FEE,
      tickLower: -usable,
      tickUpper: usable,
      amount0Desired: gsusdIsToken0 ? gsusdDepth : usdcDepth,
      amount1Desired: gsusdIsToken0 ? usdcDepth : gsusdDepth,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: lp.address,
      // The node's own clock, which the suite moves; this machine's may be behind it.
      deadline: BigInt(((await ethers.provider.getBlock("latest"))?.timestamp ?? 0) + 20 * 60),
    })).wait()
  );

  const fund = ethers.parseUnits(process.env.FUND_USDC ?? "10000", USDC_DECIMALS);
  await (await usdc.mint(wallet, fund)).wait();

  snap.config.usdcMarket = { token: usdcAddr, pool: poolAddr, poolFee: POOL_FEE };
  writeFileSync(snapPath, JSON.stringify(snap, null, 2) + "\n");

  console.log(`USDC (mock)      ${usdcAddr}`);
  console.log(`GSUSD/USDC pool  ${poolAddr} (fee ${POOL_FEE}, liquidity ${await pool.liquidity()})`);
  console.log(`Position         ${depth} GSUSD + ${depth} USDC, full range, from ${lp.address}`);
  console.log(`Test wallet      ${ethers.formatUnits(await usdc.balanceOf(wallet), USDC_DECIMALS)} USDC`);
}

main().catch((error) => {
  console.error(describeError(error));
  process.exit(1);
});
