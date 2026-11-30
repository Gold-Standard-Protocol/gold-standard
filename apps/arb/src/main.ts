import { readFile } from 'node:fs/promises';

import { createPublicClient, createWalletClient, getAddress, http, isAddress } from 'viem';
import type { Account, Address, PublicClient } from 'viem';

import { TradeError, executeTrade, loadAccount, quoteCandidates, readCosts, readFunds, readMarket } from './chain';
import { parseArbConfig } from './config';
import { describeTrade, formatUsd6 } from './format';
import { createLedgerStore, ledgerFor, remainingUsd6, utcDay, withFailure, withTrade } from './ledger';
import { buyLimitUsd6, candidateSizes, chooseTrade, profitUsd6, sellLimitUsd6, usd6ToGsusd } from './strategy';
import type { Funds } from './strategy';
import { createPrintingSender, createTelegramSender } from './telegram';
import { createJsonLogger, describeError } from './text';

// The bot's bootstrap and loop: the only place process.env is read. It trades one pool, the
// GSUSD pool on Uniswap v3, from one wallet, by one rule (strategy.ts): sell GSUSD when the
// pool pays more than a dollar for it, buy when the pool sells it for less, and only when the
// gap covers fees, gas and the minimum profit. It never trades with itself and never trades
// to move the price. Without ARB_EXECUTE=true it sends nothing and prints what it would do.
// The RPC URL, the bot token and the key are never logged.

const MAINNET = 1;
const LOCAL_FORK = 31337;
/** Executions that may fail in a row before the bot stops trading until it is started again. */
const MAX_FAILURES = 3;
const EXPLORER = 'https://etherscan.io/tx/';

const log = createJsonLogger((line) => process.stdout.write(line));
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const readAddresses = async (file: string): Promise<{ gsusd: Address; vault: Address }> => {
  const snapshot = JSON.parse(await readFile(file, 'utf8')) as { chainId?: unknown; addresses?: Record<string, unknown> };
  if (Number(snapshot.chainId) !== MAINNET) throw new Error('the deployment snapshot is not the mainnet one');
  const pick = (key: string): Address => {
    const value = snapshot.addresses?.[key];
    if (typeof value !== 'string' || !isAddress(value)) throw new Error(`the deployment snapshot lacks an address for: ${key}`);
    return getAddress(value);
  };
  return { gsusd: pick('stablecoin'), vault: pick('vault') };
};

const main = async (): Promise<void> => {
  const config = parseArbConfig(process.env);
  const client = createPublicClient({ transport: http(config.rpcUrl, { timeout: 20_000, retryCount: 2 }) }) as PublicClient;
  const chainId = await client.getChainId();
  if (chainId !== (config.fork ? LOCAL_FORK : MAINNET)) throw new Error(`the RPC endpoint is on chain ${chainId}, not the one this bot is set up for`);

  const addresses = await readAddresses(config.deploymentFile);
  const market = await readMarket(client, config.marketPool, addresses.gsusd, addresses.vault);

  const account: Account | undefined = config.keyFile === undefined ? undefined : await loadAccount(config.keyFile);
  const owner: Address | undefined = account?.address ?? config.address;
  const wallet = account === undefined ? undefined : createWalletClient({ account, transport: http(config.rpcUrl, { timeout: 20_000 }) });

  const send = config.telegram === undefined ? createPrintingSender((text) => process.stdout.write(text)) : createTelegramSender(config.telegram);
  /** A message that could not be delivered is logged and never stops the loop. */
  const tell = async (text: string, ring: boolean): Promise<void> => {
    try {
      await send({ text, ring });
    } catch (error) {
      log.error('arb.delivery-failed', { reason: describeError(error) });
    }
  };

  const store = createLedgerStore(config.stateFile);
  // Starting the bot again is the owner's acknowledgement of an earlier halt.
  let ledger = { ...ledgerFor(await store.load(), utcDay(new Date())), failures: 0 };
  await store.save(ledger);

  log.info('arb.started', { chainId, execute: config.execute, wallet: owner ?? null, pool: market.pool, fee: market.fee });
  await tell(
    [
      `Arbitrage bot started, ${config.execute ? 'EXECUTING trades' : 'print only'}.`,
      `Wallet ${owner ?? 'none (balances assumed)'}.`,
      `Caps: ${formatUsd6(config.maxTradeUsd6)} USD a trade, ${formatUsd6(config.maxDayUsd6)} USD a day, minimum profit ${formatUsd6(config.minProfitUsd6)} USD.`,
    ].join('\n'),
    false
  );

  let halted = false;
  const tick = async (): Promise<void> => {
    ledger = ledgerFor(ledger, utcDay(new Date()));
    if (halted) return;

    const block = await client.getBlock();
    const costs = await readCosts(client, market, owner, block.timestamp);
    if (costs.gasPriceWei > BigInt(config.maxGasGwei) * 10n ** 9n) {
      log.info('arb.gas-too-high', { gasPriceWei: costs.gasPriceWei });
      return;
    }

    // With no wallet to read, the trial assumes one that holds a full trade of USDC and has a
    // vault with room to mint a full trade and debt enough for a full purchase to settle.
    const funds: Funds =
      owner === undefined
        ? { gsusd: 0n, usdc: config.maxTradeUsd6, mintable: usd6ToGsusd(config.maxTradeUsd6) * 2n, debt: usd6ToGsusd(config.maxTradeUsd6) }
        : await readFunds(client, market, owner, config.ratioFloorPpm);
    const caps = { maxTradeUsd6: config.maxTradeUsd6, dayRemainingUsd6: remainingUsd6(ledger, config.maxDayUsd6), smallestTradeUsd6: config.smallestTradeUsd6 };
    const candidates = await quoteCandidates(
      client,
      market,
      funds,
      candidateSizes(sellLimitUsd6(funds, caps, costs.originationFeeBps), caps.smallestTradeUsd6),
      candidateSizes(buyLimitUsd6(funds, caps), caps.smallestTradeUsd6),
      costs.originationFeeBps
    );
    const trade = chooseTrade(candidates, costs, config.minProfitUsd6, config.slippagePpm);
    const bestProfit = candidates.reduce<bigint | null>((best, candidate) => {
      const profit = profitUsd6(candidate, costs);
      return best === null || profit > best ? profit : best;
    }, null);
    log.info('arb.checked', {
      block: block.number,
      candidates: candidates.length,
      bestProfitUsd: bestProfit === null ? null : formatUsd6(bestProfit),
      quotes: candidates.map((candidate) => `${describeTrade({ ...candidate, profitUsd6: 0n, volumeUsd6: 0n, minOut: 0n })}: ${formatUsd6(profitUsd6(candidate, costs))}`),
      gasGwei: Number(costs.gasPriceWei / 10n ** 7n) / 100,
      dayRemainingUsd: formatUsd6(caps.dayRemainingUsd6),
      trade: trade === undefined ? null : describeTrade(trade),
    });
    if (trade === undefined) return;

    if (!config.execute || wallet === undefined || account === undefined) {
      process.stdout.write(`WOULD ${describeTrade(trade)}, expecting ${formatUsd6(trade.profitUsd6)} USD after fees and gas.\n`);
      return;
    }

    // The volume counts toward the day whether or not the trade lands, so a trade that keeps
    // failing cannot be retried without limit.
    ledger = { ...ledger, volumeUsd6: ledger.volumeUsd6 + trade.volumeUsd6 };
    await store.save(ledger);
    try {
      const done = await executeTrade(client, wallet, account, market, trade, BigInt(config.maxGasGwei) * 10n ** 9n);
      ledger = withTrade({ ...ledger, volumeUsd6: ledger.volumeUsd6 - trade.volumeUsd6 }, trade.volumeUsd6);
      await store.save(ledger);
      log.info('arb.traded', { trade: describeTrade(trade), swap: done.swap, received: done.received, expectedProfitUsd: formatUsd6(trade.profitUsd6) });
      await tell(
        [
          `TRADE: ${describeTrade(trade)}.`,
          `Expected ${formatUsd6(trade.profitUsd6)} USD after fees and gas.`,
          `${EXPLORER}${done.swap}`,
          `Today: ${ledger.trades} trade${ledger.trades === 1 ? '' : 's'}, ${formatUsd6(ledger.volumeUsd6)} of ${formatUsd6(config.maxDayUsd6)} USD.`,
        ].join('\n'),
        false
      );
    } catch (error) {
      ledger = withFailure(ledger);
      await store.save(ledger);
      const pending = error instanceof TradeError && error.pending;
      const minted = error instanceof TradeError && error.minted;
      halted = pending || ledger.failures >= MAX_FAILURES;
      log.error('arb.trade-failed', { trade: describeTrade(trade), failures: ledger.failures, pending, minted, reason: describeError(error) });
      await tell(
        [
          `FAILED: ${describeTrade(trade)}.`,
          describeError(error),
          ...(minted ? ['The mint went through, so the vault owes more and the wallet holds GSUSD it has not sold. The next pass sells it only if the gap is still there.'] : []),
          pending
            ? 'A transaction was sent and has not confirmed. It may still land. The bot has stopped trading: check the wallet, then start it again.'
            : halted
              ? `That is ${MAX_FAILURES} failures in a row. The bot has stopped trading until it is started again.`
              : `Failure ${ledger.failures} of ${MAX_FAILURES} before the bot stops.`,
        ].join('\n'),
        true
      );
    }
  };

  for (;;) {
    try {
      await tick();
    } catch (error) {
      log.error('arb.tick-failed', { reason: describeError(error) });
    }
    if (process.env['ARB_ONCE'] === 'true') return;
    await sleep(config.pollSeconds * 1000);
  }
};

main().catch((error) => {
  log.error('arb.stopped', { reason: describeError(error) });
  process.exitCode = 1;
});
