// Rehearses the bot against a local fork of mainnet: real pool, real vault, play money.
//
//   cd contracts && npx hardhat node --fork <mainnet RPC> --fork-block-number <head - 3> --port 8547
//   npx nx build arb && node apps/arb/tools/fork-rehearsal.mjs
//
// It moves the GSUSD pool price with a second wallet and runs the built bot once per
// scenario, checking what the bot's wallet holds before and after. The keys are Hardhat's
// published test keys and work only on the fork.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTestClient, createWalletClient, http, parseAbi, publicActions } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const RPC = process.env.FORK_RPC_URL ?? 'http://127.0.0.1:8547';
const BOT_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const TRADER_KEY = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';
const GSUSD = '0x24C3597eF975bdB565fd146f61438Ef14e15601D';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const PAXG = '0x45804880De22913dAFE09f4980848ECE6EcbAf78';
const VAULT = '0x9BDd28CEF1DFf26ce2401aD2A33eb521afa32146';
const POOL = '0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99';
const POSITIONS = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
const ROUTER = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
// The PAXG/USDC pool: on the fork it stands in for a holder of both tokens.
const DONOR = '0x5aE13BAAEF0620FdaE1D355495Dc51a17adb4082';

const abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function deposit(address token, uint256 amount)',
  'function mint(uint256 amount)',
  'function getVaultCurrentDebt(address user) view returns (uint256)',
  'struct MintParams { address token0; address token1; uint24 fee; int24 tickLower; int24 tickUpper; uint256 amount0Desired; uint256 amount1Desired; uint256 amount0Min; uint256 amount1Min; address recipient; uint256 deadline; }',
  'function mint(MintParams params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'struct SwapParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }',
  'function exactInputSingle(SwapParams params) payable returns (uint256 amountOut)',
]);

const chain = { ...hardhat, rpcUrls: { default: { http: [RPC] } } };
const test = createTestClient({ chain, mode: 'hardhat', transport: http(RPC, { timeout: 120_000 }) }).extend(publicActions);
const bot = privateKeyToAccount(BOT_KEY);
const trader = privateKeyToAccount(TRADER_KEY);
const walletOf = (account) => createWalletClient({ account, chain, transport: http(RPC, { timeout: 120_000 }) });

const write = async (account, address, functionName, args) => {
  const hash = await walletOf(account).writeContract({ address, abi, functionName, args, gas: 3_000_000n });
  const receipt = await test.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`${functionName} reverted`);
};
const balance = (token, who) => test.readContract({ address: token, abi, functionName: 'balanceOf', args: [who] });
const debtOf = (who) => test.readContract({ address: VAULT, abi, functionName: 'getVaultCurrentDebt', args: [who] });
const swap = (account, tokenIn, tokenOut, amountIn) =>
  write(account, ROUTER, 'exactInputSingle', [{ tokenIn, tokenOut, fee: 500, recipient: account.address, amountIn, amountOutMinimum: 0n, sqrtPriceLimitX96: 0n }]);

const give = async (token, to, amount) => {
  await test.impersonateAccount({ address: DONOR });
  await test.setBalance({ address: DONOR, value: 10n ** 18n });
  const hash = await test.request({ method: 'eth_sendTransaction', params: [{ from: DONOR, to: token, gas: '0x30d40', data: (await import('viem')).encodeFunctionData({ abi, functionName: 'transfer', args: [to, amount] }) }] });
  await test.waitForTransactionReceipt({ hash });
  await test.stopImpersonatingAccount({ address: DONOR });
};

const dir = mkdtempSync(join(tmpdir(), 'arb-rehearsal-'));
const keyFile = join(dir, 'bot.key');
writeFileSync(keyFile, `${BOT_KEY}\n`);
chmodSync(keyFile, 0o600);

/** Runs the built bot for one pass and returns what it printed. */
const runBot = (extra = {}) =>
  execFileSync('node', ['dist/apps/arb/main.js'], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      ARB_RPC_URL: RPC,
      ARB_FORK: 'true',
      ARB_ONCE: 'true',
      ARB_DEPLOYMENT_FILE: 'contracts/deployments/mainnet.json',
      ARB_STATE_FILE: join(dir, 'state.json'),
      ARB_MARKET_POOL: POOL,
      ARB_KEY_FILE: keyFile,
      ARB_EXECUTE: 'true',
      ARB_MAX_TRADE_USD: '100',
      ARB_MAX_DAY_USD: '300',
      ARB_MIN_PROFIT_USD: '0.01',
      ...extra,
    },
  });

const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}\n`);
  if (!ok) process.stdout.write(`${out}\n`);
};
const usd = (v) => (Number(v) / 1e6).toFixed(4);
const gs = (v) => (Number(v / 10n ** 12n) / 1e6).toFixed(4);
const snapshot = async () => ({ usdc: await balance(USDC, bot.address), gsusd: await balance(GSUSD, bot.address), debt: await debtOf(bot.address), nonce: await test.getTransactionCount({ address: bot.address }) });

// The fork is put back as it was found, so the rehearsal can be run again on the same node.
const pristine = await test.snapshot();
let out = '';
try {
await test.setNextBlockBaseFeePerGas({ baseFeePerGas: 10_000_000n });
for (const account of [bot, trader]) await test.setBalance({ address: account.address, value: 10n ** 19n });
await give(USDC, trader.address, 20_000_000_000n);
await give(PAXG, trader.address, 3n * 10n ** 18n);
await write(trader, USDC, 'approve', [ROUTER, 2n ** 255n]);
await write(trader, GSUSD, 'approve', [ROUTER, 2n ** 255n]);

// The live pool is small, and the fork prices gas several times above mainnet, so the trader
// first deepens the pool in the range the project's own position uses. A gap then pays for
// its gas at the sizes the scenarios trade.
await write(trader, PAXG, 'approve', [VAULT, 3n * 10n ** 18n]);
await write(trader, VAULT, 'deposit', [PAXG, 3n * 10n ** 18n]);
await write(trader, VAULT, 'mint', [6_000n * 10n ** 18n]);
await write(trader, USDC, 'approve', [POSITIONS, 2n ** 255n]);
await write(trader, GSUSD, 'approve', [POSITIONS, 2n ** 255n]);
await write(trader, POSITIONS, 'mint', [
  { token0: GSUSD, token1: USDC, fee: 500, tickLower: -276420, tickUpper: -276220, amount0Desired: 3_000n * 10n ** 18n, amount1Desired: 3_000_000_000n, amount0Min: 0n, amount1Min: 0n, recipient: trader.address, deadline: 2n ** 40n },
]);

// The bot's wallet: USDC, and a vault that owes 1,000 GSUSD it no longer holds.
await give(USDC, bot.address, 300_000_000n);
await give(PAXG, bot.address, 10n ** 18n);
await write(bot, PAXG, 'approve', [VAULT, 10n ** 18n]);
await write(bot, VAULT, 'deposit', [PAXG, 10n ** 18n]);
await write(bot, VAULT, 'mint', [1_000n * 10n ** 18n]);
await write(bot, GSUSD, 'transfer', [trader.address, await balance(GSUSD, bot.address)]);

// 1. At the peg the bot leaves the pool alone.
let before = await snapshot();
out = runBot();
let after = await snapshot();
check('at the peg it sends nothing', after.nonce === before.nonce && out.includes('"trade":null'));

// 2. GSUSD above a dollar and the bot holds some: print only first, then for real.
await swap(trader, USDC, GSUSD, 2_800_000_000n);
await write(trader, GSUSD, 'transfer', [bot.address, 200n * 10n ** 18n]);
before = await snapshot();
out = runBot({ ARB_EXECUTE: 'false' });
after = await snapshot();
check('print only: names the sale and sends nothing', after.nonce === before.nonce && out.includes('WOULD sell'));
out = runBot();
after = await snapshot();
const sold = before.gsusd - after.gsusd;
const got = after.usdc - before.usdc;
check('premium: sells GSUSD for more than a dollar each', sold > 0n && got * 10n ** 12n > sold && after.debt - before.debt < 10n ** 16n /* the stability fee of a few blocks, no mint */, `sold ${gs(sold)} GSUSD for ${usd(got)} USDC`);

// 3. GSUSD below a dollar: the trader sells into the pool, the bot buys.
await swap(trader, GSUSD, USDC, 5_400n * 10n ** 18n);
before = await snapshot();
out = runBot();
after = await snapshot();
const paid = before.usdc - after.usdc;
const bought = after.gsusd - before.gsusd;
check('discount: buys GSUSD for less than a dollar each', paid > 0n && bought > paid * 10n ** 12n, `paid ${usd(paid)} USDC for ${gs(bought)} GSUSD`);

// 4. The daily cap: with the day's volume used up, the same gap is left alone.
before = await snapshot();
out = runBot({ ARB_MAX_DAY_USD: '100', ARB_MAX_TRADE_USD: '100' });
after = await snapshot();
check('daily cap: nothing more once the day is used up', after.nonce === before.nonce, out.match(/"dayRemainingUsd":"[^"]*"/)?.[0]);

// 5. Still below a dollar, but the wallet now holds GSUSD enough to cover its whole debt:
// more GSUSD would settle nothing, so it buys none.
await write(trader, GSUSD, 'transfer', [bot.address, 1_000n * 10n ** 18n]);
before = await snapshot();
out = runBot({ ARB_STATE_FILE: join(dir, 'state-covered.json') });
after = await snapshot();
check('debt already covered: buys nothing however cheap', after.nonce === before.nonce && after.gsusd >= after.debt, `holds ${gs(after.gsusd)} GSUSD against ${gs(after.debt)} owed`);

// 6. GSUSD above a dollar, the bot holds none but has a vault: it mints and sells.
await write(bot, GSUSD, 'transfer', [trader.address, await balance(GSUSD, bot.address)]);
await swap(trader, USDC, GSUSD, 5_400_000_000n);
// A trade that cannot be sent (no ETH for gas) is reported as a failure and counted.
await test.setBalance({ address: bot.address, value: 0n });
before = await snapshot();
out = runBot({ ARB_STATE_FILE: join(dir, 'state-fail.json'), ARB_MAX_TRADE_USD: '1000', ARB_MAX_DAY_USD: '1000' });
after = await snapshot();
const failed = JSON.parse(readFileSync(join(dir, 'state-fail.json'), 'utf8'));
check('a trade that cannot be sent: reported, counted, nothing moved', after.nonce === before.nonce && after.debt === before.debt && out.includes('FAILED: sell') && failed.failures === 1, `failures ${failed.failures}`);
await test.setBalance({ address: bot.address, value: 10n ** 19n });

before = await snapshot();
out = runBot({ ARB_STATE_FILE: join(dir, 'state2.json'), ARB_MAX_TRADE_USD: '1000', ARB_MAX_DAY_USD: '1000' });
after = await snapshot();
const minted = after.debt - before.debt;
const earned = after.usdc - before.usdc;
check('premium with an empty wallet: mints, sells and comes out ahead', minted > 0n && earned * 10n ** 12n > minted && out.includes('minting'), `debt up ${gs(minted)} GSUSD, USDC up ${usd(earned)}`);

// 7. The ratio floor: a floor above the vault's ratio allows no mint, so nothing is sold.
before = await snapshot();
out = runBot({ ARB_STATE_FILE: join(dir, 'state3.json'), ARB_MAX_TRADE_USD: '1000', ARB_MAX_DAY_USD: '1000', ARB_MINT_RATIO_FLOOR: '9000000' });
after = await snapshot();
check('ratio floor: no mint below the floor', after.debt === before.debt && after.gsusd === before.gsusd, gs(after.gsusd) + ' GSUSD held');

} finally {
  await test.revert({ id: pristine });
}
process.stdout.write(`${results.filter(Boolean).length} of ${results.length} passed\n`);
process.exitCode = results.every(Boolean) ? 0 : 1;
