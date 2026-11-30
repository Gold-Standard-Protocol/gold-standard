# Arbitrage bot

Keeps the GSUSD pool on Uniswap v3 near one dollar by trading the gap, from one wallet,
on your own machine. It is a plain program with one fixed rule; nothing in it decides
anything by judgment.

- **GSUSD above a dollar in the pool:** it sells GSUSD for USDC. If the wallet holds too
  little GSUSD and has a vault, it mints the shortfall first.
- **GSUSD below a dollar in the pool:** it buys GSUSD with USDC, but only as much as the
  wallet's vault owes beyond the GSUSD it already holds.
- **Otherwise:** it does nothing. A trade is made only when the gap pays for the pool fee,
  the vault's mint fee, gas and the minimum profit you set.

It never trades with itself and never trades to make volume. Every trade is a real swap
against the pool that moves the price back toward a dollar.

## What it counts as profit

A GSUSD is counted as one dollar, because the wallet owes GSUSD on its vault and each
GSUSD it holds settles a dollar of that debt. The bot therefore buys only up to the debt
the wallet does not already cover: a wallet with no vault debt, or one that already holds
as much GSUSD as it owes, buys nothing however cheap GSUSD is. Selling above a dollar and
buying back below it is where the dollars are actually earned; a price that moves one way
and stays there leaves the wallet holding more of one token, not a realised gain.

It does not repay the vault and does not swap at the Gold Stability Reserve. With the
reserve's spread and daily limit at launch, that route cannot pay inside the pool's range.

## What can go wrong

- **The key is on your machine.** Anyone who reads the key file controls the wallet. Use
  a new wallet that holds only the float, never an owner key of a Safe.
- **GSUSD stays off a dollar.** The bot keeps selling (and minting, down to the ratio
  floor) or keeps buying (until the USDC is spent), up to the daily cap each day.
- **A minted position is a loan.** It accrues the stability fee and can be liquidated if
  gold falls far enough. The ratio floor (200% by default) is the margin.
- **Others see the trade first.** Each swap carries a minimum output, so a trade that
  would land at a loss reverts and costs only its gas.
- **The machine sleeps or goes offline.** The bot simply stops; nothing is left half done
  beyond a mint whose sale did not follow, which the next pass sells.

## Set up

1. Create a new wallet for the bot and write its private key (`0x` and 64 hex digits)
   into a file only you can read:

   ```sh
   mkdir -p ~/.gsusd-arb && chmod 700 ~/.gsusd-arb
   # put the key in ~/.gsusd-arb/bot.key yourself, then:
   chmod 600 ~/.gsusd-arb/bot.key
   ```

2. Fund that wallet: a little ETH for gas and some USDC, and open a vault from it in the
   app with at least the minimum debt. The vault is what lets it mint to sell above a
   dollar and what makes buying below a dollar worth a dollar. Keep the minted GSUSD
   somewhere else (the pool, another wallet): GSUSD left in the bot's wallet is sold
   first above a dollar, and while it covers the debt the bot buys nothing.

3. Write the settings into `~/.gsusd-arb/arb.env`:

   ```ini
   ARB_RPC_URL=https://<your mainnet endpoint>
   ARB_DEPLOYMENT_FILE=/path/to/repo/contracts/deployments/mainnet.json
   ARB_STATE_FILE=/Users/<you>/.gsusd-arb/state.json
   ARB_MARKET_POOL=0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99
   ARB_KEY_FILE=/Users/<you>/.gsusd-arb/bot.key
   ARB_EXECUTE=false
   ```

4. Build and run:

   ```sh
   npx nx build arb
   set -a; source ~/.gsusd-arb/arb.env; set +a
   node dist/apps/arb/main.js
   ```

Leave `ARB_EXECUTE=false` for a few days. Each pass prints one line with every quote and
what each would earn; a line starting `WOULD` is a trade it would have made. Set
`ARB_EXECUTE=true` when the lines look right.

## Settings

| Variable | Value |
| --- | --- |
| `ARB_RPC_URL` | An https mainnet endpoint. Treat it as a secret if it carries a key |
| `ARB_DEPLOYMENT_FILE` | `contracts/deployments/mainnet.json` of this repository |
| `ARB_STATE_FILE` | Where the day's volume is remembered, so a restart does not lift the daily cap |
| `ARB_MARKET_POOL` | The GSUSD/USDC pool, `0xf153226e4e7C5e2E269Bd2668509cfcC6b003c99` |
| `ARB_EXECUTE` | `true` to send trades. Default `false`: print only |
| `ARB_KEY_FILE` | The key file. Needed to execute; with print only it is used just to read the wallet's balances |
| `ARB_ADDRESS` | Optional, print only: a wallet to read balances of when there is no key file. With neither, a wallet with USDC for one full trade and a vault with room for one is assumed |
| `ARB_MAX_TRADE_USD` | Default `100`. The most one trade may be |
| `ARB_MAX_DAY_USD` | Default `300`. The most it may trade in one UTC day, counting trades that failed |
| `ARB_MIN_PROFIT_USD` | Default `0.50`, above zero. The least a trade must be expected to earn after fees and gas |
| `ARB_SMALLEST_TRADE_USD` | Default `5`. Sizes below it are not considered |
| `ARB_SLIPPAGE_PPM` | Default `1000` (0.1%). How far below the quote a swap may land, and never below what still earns the minimum profit |
| `ARB_MINT_RATIO_FLOOR` | Default `2000000` (200%), at least `1500000`. A mint may not take the vault below it |
| `ARB_MAX_GAS_GWEI` | Default `5`. Above it the bot waits, and no transaction is sent priced above it |
| `ARB_POLL_SECONDS` | Default `60` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Optional, both or neither. Every trade and every failure is sent there; without them they are printed |

Three failed executions in a row stop the bot from trading until it is started again. So
does one transaction that was sent and did not confirm within five minutes, because it may
still land: check the wallet first. Starting the bot again is your acknowledgement. Run one
copy only; two would share the state file and the wallet's nonce.

## Rehearsal

`tools/fork-rehearsal.mjs` runs the built bot against a local fork of mainnet with
Hardhat's published test keys: at the peg, print only, a sale above a dollar, a purchase
below it, the daily cap, a wallet whose debt is already covered, a trade that cannot be
sent, a sale that mints first and the ratio floor. The steps are at the top of the file.
