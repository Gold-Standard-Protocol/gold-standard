# Points program: operator sheet

Points are a record of participation. They have no monetary value, cannot be transferred,
sold or redeemed, and give no right or entitlement of any kind. No token exists and no token
is promised. The rates can change and the program can end at any time. Nothing in the
code, the copy or this document says what points may lead to, because they lead to nothing
beyond the number itself.

The program is computed beside the Gold Standard Usage Ledger
([`USAGE_LEDGER.md`](USAGE_LEDGER.md)), not inside it. The ledger stays what it was: an
unweighted record of its figures per address, published in address order. Points are a
second set of figures, kept on the same record, accrued in the same indexing pass from the
same balances over the same seconds, with a weight per activity applied. No ledger figure
is derived from a points figure, and the ledger's page, API answers, export and
download carry no points. The decision to run the program is recorded in
[`TOKEN_POLICY.md`](TOKEN_POLICY.md) section 2 (revision of 1 December 2026).

The program has no switch of its own. It is on whenever the ledger is on, and a deployment
that sets none of the ledger's variables has no points queue, worker, Redis connection or
RPC call.

## 1. What is scored

The API computes every score from the on-chain events the ledger already reads: those of
the GoldVault and the StabilityPool and, when the ledger's liquidity dimension is
configured, of one Uniswap v3 pool and its position manager. `USAGE_LEDGER.md` sections 1.1
to 1.3 say exactly which balance counts in each dimension, and the same balances count
here. Redis holds the result as a cache with a cursor. If the cache is lost, the next run
recomputes every score from `GOLD_VAULT_DEPLOY_BLOCK` and arrives at the same numbers.

| Activity | Rate |
| --- | --- |
| Liquidity in the configured Uniswap v3 pool, in range | 5 points per dollar per day, valued at the peg |
| The pool's dollar token alone, waiting below the price of GSUSD and no lower than $0.994 | 3 points per dollar per day, valued at the peg |
| Stability pool deposit | 2 points per GSUSD deposited per day |
| Borrowing | 1 point per GSUSD of vault debt principal per day |

All of them are time weighted and counted by the second, from `LEDGER_START_TIMESTAMP` until
the optional `LEDGER_POINTS_END_TIMESTAMP` (section 2). Before referrals (section 1.2),
points are the balance times the rate times the days it was held: 1,000 GSUSD of debt held
for one day is 1,000 points, 1,000 GSUSD in the stability pool for one day is 2,000 points
1,000 dollars of in-range liquidity for one day is 5,000 points and 1,000 dollars waiting
below the price for one day is 3,000 points. The rates are the same
on every day of the program.

The program starts where the ledger starts. Points count from the first recorded second,
so usage that the ledger recorded before the program was introduced is scored as well, once
the rebuild described in section 4 has run. Activity before `LEDGER_START_TIMESTAMP` is
replayed so that balances are right at the start, and earns nothing.

While the liquidity dimension is off, liquidity earns nothing and the page shows nothing
about it.

### 1.1 How a score is accrued

Each address record carries five accumulators beside its ledger figures: points from
borrowing, from the pool, from liquidity in range, from liquidity waiting below the price, and
the part of those four that accrued after
the wallet's referral binding. They grow in the one function that grows the ledger figures
(`settle` in `libs/trpc/src/lib/ledger/account.ts`), which the indexer calls before every
change of a balance. Over an interval at a constant balance the accrual is

```
balance x weight x (t1 - t0)
```

with both times held to the program: a time before the start counts as the start, and a
time after the end counts as the end (`programSeconds` in
`libs/trpc/src/lib/points/programClock.ts`). The weight is the rate per day, and the stored
figure is divided by the 86,400 seconds of a day when it is shown. The formula is additive,
so a score does not depend on how the indexer happens to cut the time into intervals.

### 1.2 Referrals

A referral link is `/points?ref=<address>`. The referred wallet signs one message with its
wallet (no transaction, no gas) and the API stores the binding in Redis. Smart contract
wallets such as a Safe can sign; the API checks their signature on chain (ERC-1271).

- A wallet cannot refer itself, and two wallets cannot refer each other: the second of the
  pair is refused in the same atomic step that stores a binding.
- A wallet binds once and the binding cannot change.
- The referrer earns 10% of the points the referred wallet earns after the binding time,
  on top of its own.
- The referred wallet earns a 5% bonus on the points it earns itself after the binding
  time.
- A signed message is accepted for 24 hours and names the chain and the vault, so it
  cannot be reused on another network or deployment.
- The binding time is set ahead of everything the index has settled, so a rebuild
  reproduces the same split between points before and after the binding.
- From the program end on (section 2), a new binding is refused with the reason `ended`.
  Bindings made before the end stay as they are.

The two rates are applied when a score is read, not when it is accrued.

The bindings are the only state of the program, and of the ledger's key scope, that cannot
be recomputed from the chain. Losing Redis loses them and nothing else. Section 6 describes
how to restore them from the journal.

A binding costs nothing to make, so the store is protected against being filled:

- The API limits confirmations per client and per IPv6 /48 (section 8).
- At 40,000 stored bindings every run logs `Points referral store holds ...`.
- From 45,000 stored bindings a run removes the unconfirmed ones: bindings of wallets that
  have no ledger record (they never borrowed, deposited or held a tracked liquidity
  position) and that are more than one hour old. It logs how many it removed. A wallet with
  a record always keeps its binding. Below 45,000 nothing is ever removed, and nothing is
  removed while the ledger is marked incomplete.

A wallet whose unconfirmed binding was removed sees the prompt again on its next visit with
a referral link and can confirm again. This is the one case in which a wallet can bind a
second time, and it had earned no points under the first binding.

## 2. Environment variables

The program reads the ledger's variables (`USAGE_LEDGER.md` section 2) and adds one.

| Variable | Meaning |
| --- | --- |
| `LEDGER_START_TIMESTAMP` | The ledger's start, and so the program's: points count from it. |
| `LEDGER_POINTS_END_TIMESTAMP` | Optional. Unix seconds after which no points accrue, for the wallet, for its referral bonus and for its referrer alike. Must be after `LEDGER_START_TIMESTAMP` and at most 4102444800. Unset or blank: the program has no end. A malformed value leaves the whole ledger dormant with a line that names the variable. |

With an end set, the ledger figures keep counting after it: the end stops points and
nothing else. The index keeps running, so the API never marks the standings `final`. From
the end on the leaderboard answers `ended: true`, every score stays exactly what it was at
the end, and a new referral binding is refused. Setting, moving or
removing the end recomputes everything from the deploy block (section 4).

The dapp page is included in a build by the one build variable the ledger page used,
`VITE_LEDGER_ENABLED=true`.

## 3. Changing the schedule

Every schedule number is a named constant in one file:
`libs/trpc/src/lib/points/programConfig.ts`. The dapp has no copy of them; it shows what
the API sends.

| Constant | Meaning |
| --- | --- |
| `BORROW_POINTS_PER_GSUSD_DAY` | Points per GSUSD of debt per day |
| `POOL_POINTS_PER_GSUSD_DAY` | Points per GSUSD in the pool per day |
| `LIQUIDITY_POINTS_PER_DOLLAR_DAY` | Points per dollar of in-range liquidity, valued at the peg, per day |
| `WAITING_POINTS_PER_DOLLAR_DAY` | Points per dollar of liquidity waiting below the price, valued at the peg, per day |
| `REFERRER_SHARE_BPS` | The referrer's share, in basis points |
| `REFERRED_BONUS_BPS` | The referred wallet's bonus, in basis points |
| `LEADERBOARD_SIZE` | Rows on the leaderboard |

Edit the file, run the tests (`npx nx test trpc`), build and restart the API.

Be aware of what a change does. Scores are always computed from the start, so a change to
a weight applies to the whole history, not only from the day of the change. A change to
either referral rate also applies to the whole history, at once and without a
recomputation. There is no mechanism for a schedule that changes from a given date onward;
that would need new code.

## 4. How a weight change triggers a rebuild

The ledger's stored state carries a fingerprint of everything a stored figure depends on
(`ledgerFingerprint` in `libs/trpc/src/lib/ledger/meta.ts`). The four weights, the
lowest price waiting liquidity may reach and the program end are part of it, beside the deployment, the start and the tracking limits. When the API starts with a fingerprint that
differs from the stored one, the next index run logs

```
Usage ledger index was computed under another configuration; recomputing the whole ledger from the deploy block ...
```

drops the recomputable keys and replays every event from `GOLD_VAULT_DEPLOY_BLOCK`. The
referral bindings are kept. Until the replay has caught up, the points API and the ledger
API both answer `unavailable` and the ledger's download answers that it is being
recomputed. The replay needs an RPC endpoint with historical state, as every rebuild does.

This is also how the program reached a deployment that was already running the ledger: the
release that introduced points changed the fingerprint, so the first run after the upgrade
recomputed the ledger with the points accumulators filled in from the first recorded
second. The ledger figures come out of that replay exactly as they were. The release of 27
December 2026, which records and scores liquidity waiting below the price, does the same: the
earlier figures come out unchanged and the new one is filled in from the first recorded second.

The two referral rates and the leaderboard size are not in the fingerprint. They are
applied when a score is read, so a change to them takes effect at the next index run with
no replay.

To force a rebuild by hand, delete the ledger's meta key (`USAGE_LEDGER.md` section 5).

## 5. What the index writes

Keys, all under `<namespace>:ledger:v1:<chain id>:<vault address, lowercase>`, beside the
ledger's own three:

| Key | Content | Recomputable |
| --- | --- | --- |
| `:accounts` | The ledger's record per address, which also carries the five points accumulators | yes |
| `:leaderboard` | The top 100 scores and the participant count, as of the index block | yes |
| `:refincome` | Per referrer: the post-binding points of its referred wallets, and their count | yes |
| `:referrals` | Per referred wallet: its referrer and the binding time | no |

The recomputable keys have the ledger's seven day expiry, which every run renews.
`:referrals` has no expiry, and a rebuild keeps it.

At the end of every run that reached its target and passed the ledger's comparison with
the chain, the index settles every record to the index time in memory, applies the referral
rates, sorts the totals and writes the leaderboard and the changed referrer income in the
same atomic commit as the ledger's fresh time stamp. The readers answer from nothing else,
so the leaderboard, an account answer and the ledger are always as of the same block.

## 6. What a lost Redis costs, and restoring the bindings

A lost Redis costs the referral bindings and nothing else. Scores recompute from the
chain. Without its binding a wallet keeps all of its own points and loses the referral
bonus, and its referrer loses the share; a wallet could also bind again, possibly to
another referrer.

Every accepted binding is written to the API log as one JSON line, so the journal holds a
copy:

```json
{"event":"points.referral.bound","chainId":1,"vault":"0x...","wallet":"0x...","referrer":"0x...","boundAt":1800000000,"issuedAt":1799999990,"signature":"0x..."}
```

The line carries the signature, so each binding can be checked independently against the
message format in `libs/models/src/lib/pointsReferral.ts`. Restore with the script that
ships with the API. It reads journal text on standard input and takes nothing in a line on
trust:

- it parses each line against a schema and ignores everything that is not a binding line;
- it skips a line that names another chain or another vault than the API environment;
- it rebuilds the signed message from the line's own fields and verifies the signature,
  locally for an ordinary wallet and on chain (ERC-1271) for a contract wallet;
- it holds the binding time to the range the API could have written for the signed issue
  time (the signature covers the issue time, not the binding time), so an edited line
  cannot backdate a binding by more than a day;
- it skips a line bound at or after the program end (`after-program-end`), which the API
  would have refused;
- it writes through the same atomic step as a live binding, which never replaces an
  existing binding, refuses two wallets that refer each other and keeps the 50,000 cap.

```bash
npx nx run api:build-restore        # writes dist/apps/api-restore/restoreReferrals.js
set -a; . /etc/gsusd/api.env; set +a
journalctl -u gsusd-api -o cat --no-pager | node dist/apps/api-restore/restoreReferrals.js
```

The script starts no server, queue or worker. It prints one line per skipped binding with
the wallet and the reason, and ends with one JSON line of counts (`restored`, `existing`,
`skipped` by reason). Exit code 1 means it could not run or stopped early; running it again
is safe. A contract wallet whose owners changed since it signed no longer verifies and is
skipped.

Afterwards force a rebuild (`USAGE_LEDGER.md` section 5). A restored binding lies in the
past, and the records were settled past it without it; only a replay credits the bonus and
the referrer's share for the time since the binding.

Keep the journal for as long as the program runs; a journal that has rotated away cannot
restore anything. A Redis with persistence (AOF or snapshots) and a backup makes this
procedure a last resort. Do not write bindings into Redis by hand: that skips every check
above.

## 7. Exporting the standings

The leaderboard holds 100 rows. The export script that ships with the API writes every
wallet with points: its rank and its points by source, the same figures the API answers
for that wallet. It reads the API environment, only reads Redis, starts no server, queue or
worker and makes no RPC call.

```bash
npx nx run api:build-standings      # writes dist/apps/api-standings/exportStandings.js
set -a; . /etc/gsusd/api.env; set +a
node dist/apps/api-standings/exportStandings.js > standings.json
node dist/apps/api-standings/exportStandings.js --csv > standings.csv
```

The JSON carries the chain, the vault, the start, the end (or `null`), the index block and
time, `final` (always `false`, section 2), `incomplete` (the address cap or the position
cap was reached), the participant count and one row per wallet. The CSV has the columns
`rank,address,borrow,pool,liquidity,referralBonus,referralIncome,total`; `liquidity` is
zero for every wallet while the liquidity dimension is off. Wallets with exactly equal
points share a rank and the next rank skips past them.

Exit code 1 means nothing was written: the ledger is not configured, the index holds no
finished state for this configuration, or the state moved during the read (run it again).

Take an export before any change of schedule, because the rebuild that follows replaces
every score. The export does not contain the referral bindings. They stay in Redis under
`:referrals` and in the journal (section 6).

This export is separate from the ledger's own (`USAGE_LEDGER.md` section 7), which is
unchanged: unweighted figures per address, in address order, with no rank.

## 8. Limits

The ledger's limits apply to the index (`USAGE_LEDGER.md` section 6). The program adds
these, in `libs/trpc/src/lib/points/limits.ts`:

| Limit | Value | Constant |
| --- | --- | --- |
| Stored referral bindings | 50,000 | `MAX_REFERRAL_BINDINGS` |
| Stored bindings from which every run warns | 40,000 | `REFERRAL_WARN_AT` |
| Stored bindings from which unconfirmed ones are removed | 45,000 | `REFERRAL_PRUNE_AT` |
| Age before an unconfirmed binding can be removed | 1 hour | `REFERRAL_UNCONFIRMED_GRACE_SECONDS` |
| Age of a signed referral message | 24 hours | `REFERRAL_MAX_AGE_SECONDS` |
| Signer clock ahead of the API | 5 minutes | `REFERRAL_MAX_FUTURE_SKEW_SECONDS` |
| Signature length | 1,300 bytes | `REFERRAL_MAX_SIGNATURE_BYTES` |
| Referral confirmations per client (an IPv4 address or an IPv6 /64) | 10 per hour | `REFERRAL_BIND_PER_CLIENT_PER_HOUR` |
| Referral confirmations per IPv6 /48 | 160 per hour | `REFERRAL_BIND_PER_SITE_PER_HOUR` |
| Signature checks through the RPC endpoint (contract wallets), per API process | 60 per minute | `REFERRAL_CHAIN_VERIFICATIONS_PER_MINUTE` |
| How long one leaderboard answer is shared between callers | 5 seconds | `POINTS_MEMO_MS` |
| tRPC request body | 1 KiB | `MAX_REQUEST_BODY_BYTES` in `libs/trpc/src/lib/trpc.ts` |
| tRPC request body of `pointsRouter.bindReferral` while the ledger is on | 4 KiB | `MAX_LARGE_REQUEST_BODY_BYTES` in the same file |

Only a confirmation that needs the RPC endpoint counts against the 60 per minute: an
ordinary wallet's signature is verified locally, and a request that ends earlier (a wallet
already bound, an expired message) costs none of it. When the allowance is spent a contract
wallet is answered `busy` and can try again a minute later.

The program adds no RPC call to an index run. Each referral confirmation from a contract
wallet costs one `eth_call`, at most 60 per minute. In Redis an address record that has
points carries up to four more decimal strings, and each binding is one short record; the
memory figures in `USAGE_LEDGER.md` section 1.4 were measured before the program and have
not been measured again with it.

## 9. API surface

Three tRPC procedures, always present so that the dapp's types are stable. Each answers
`disabled` while the ledger is off.

| Procedure | Kind | Answers |
| --- | --- | --- |
| `pointsRouter.leaderboard` | query | `disabled`, `unavailable` (with the schedule) or `ok` with the schedule, the index block and time, the participant count and up to 100 rows |
| `pointsRouter.account` | query | `disabled`, `unavailable` or `ok` with the wallet's points by source (borrowing, pool, liquidity in range, liquidity waiting), the balances the index counts and its referral |
| `pointsRouter.bindReferral` | mutation | `bound`, `already-bound` or `rejected` with a reason |

Wallets with exactly equal points share a rank on the leaderboard and the next rank skips
past them; they are listed in address order, so at a tie on row 100 the lower address is
the one shown. The six figures of an account (borrowing, pool, liquidity, waiting, referral
bonus, from referrals) are rounded so that they add up to the total as shown; none moves by more
than a hundredth of a point.

The schedule in a leaderboard answer carries `liquidityPointsPerDollarDay` and
`waitingPointsPerDollarDay`: the rates as strings while the liquidity dimension is on and
`null` while it is off. An account answer always carries `points.liquidity`, `points.waiting`,
`balances.liquidity` and `balances.waiting` (the value at the peg, in dollars with 18 decimals,
of the wallet's positions that are in range, and of those that wait below the price); all are
zero while the dimension is off.

The schedule also carries `endTimestamp` (unix seconds, or `null` for a program with no
end). Beside it, `unavailable` and `ok` carry `ended`: true from the end on by the API
clock. `final` is present in both `ok` answers and is always `false`. The page takes all of
this from the API and compares no clock of its own.

`bindReferral` cannot be sent inside a batch and has its own rate limit beside the general
one. Its rejection reasons are `disabled`, `wrong-chain`, `ended`, `self-referral`,
`invalid-referrer`, `expired`, `bad-signature`, `cycle`, `capacity` and `busy`.

The ledger's two queries and its download are a separate surface and are unchanged
(`USAGE_LEDGER.md` section 8).

## 10. Wording

Everything the program shows or signs keeps to these rules, and a change that needs one of
them relaxed goes to the owner first:

- points are a record of participation, with no monetary value, and cannot be redeemed;
- no token exists and none is promised;
- nothing says or hints what points may lead to;
- the message a wallet signs to confirm a referral carries the first of these in full.
