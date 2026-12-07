/**
 * Print the two Safe transactions that pay out a token the timelock holds, such as the USDC
 * the protocol's share of GSUSD sales sends it (docs/MAINNET.md, "The protocol's share of a
 * sale"): the proposer Safe's schedule call now, the executor Safe's execute call once the
 * delay has passed and within the timelock's grace period after that (48 hours and 7 days at
 * launch; both are read from the chain). Read-only: nothing is sent; paste the output into
 * the Safe Transaction Builder (custom data).
 *
 *   WITHDRAW_TOKEN=<token> WITHDRAW_TO=<recipient> WITHDRAW_AMOUNT=1250.5 WITHDRAW_MEMO="2027-Q1 fees" \
 *     npx hardhat run scripts/print-timelock-withdrawal.ts --network mainnet
 *
 *   WITHDRAW_TOKEN   the token's address (mainnet USDC is 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48)
 *   WITHDRAW_TO      where it is paid
 *   WITHDRAW_AMOUNT  in whole tokens, as a decimal; converted with the token's own decimals
 *   WITHDRAW_MEMO    required label; part of the salt
 *
 * The amount is refused when it is more than the timelock holds now. Run the same command
 * again at any time to see whether the operation is scheduled, ready, executed or expired.
 *
 * Fork rehearsal (against `npx hardhat node --fork <rpc>`): add FORK_OF=<net> to load that
 * network's snapshot, with LOCAL_RPC_URL pointing at the node and --network localhost.
 */
import { ethers, network } from "hardhat";
import { parseUnits } from "ethers";
import { resolve } from "node:path";
import { assertChainMatches, assertTimelockMatchesGovernance, loadSnapshot, parseAddress, resolveSnapshotName } from "./lib/deploymentContext";
import { daysText, hoursText } from "./lib/ceilingProposal";
import type { SafeTransaction } from "./lib/feeExemptionProposal";
import { timelockRoleHolders } from "./lib/feeExemptionProposal";
import {
  TokenWithdrawal,
  encodeWithdrawalCancel,
  encodeWithdrawalExecute,
  encodeWithdrawalSchedule,
  readWithdrawal,
  tokenFigure,
} from "./lib/timelockTokenWithdrawal";
import { describeError } from "./lib/redact";

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

function printTransaction(title: string, tx: SafeTransaction): void {
  console.log(title);
  console.log(`   to:      ${tx.to}`);
  console.log(`   value:   ${tx.value}`);
  console.log(`   data:    ${tx.data}`);
  console.log(`   decoded: ${tx.decoded}\n`);
}

async function signerLine(timelock: string, role: "proposer" | "executor", recorded: readonly string[]): Promise<string> {
  const roleName = role === "proposer" ? "PROPOSER_ROLE" : "EXECUTOR_ROLE";
  const holders = await timelockRoleHolders(ethers.provider, timelock, role, recorded);
  if (holders.length === 0) {
    throw new Error(`None of the snapshot's ${role}s (${recorded.join(", ") || "none recorded"}) holds ${roleName} on the timelock ${timelock}. Nothing is printed.`);
  }
  return `the ${role} Safe ${holders.join(" or ")} (holds the timelock's ${roleName})`;
}

async function main(): Promise<void> {
  const tokenAddress = parseAddress("WITHDRAW_TOKEN", process.env.WITHDRAW_TOKEN);
  const recipient = parseAddress("WITHDRAW_TO", process.env.WITHDRAW_TO);
  const amountText = (process.env.WITHDRAW_AMOUNT ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(amountText)) throw new Error(`WITHDRAW_AMOUNT must be a decimal number of whole tokens, got "${process.env.WITHDRAW_AMOUNT ?? ""}".`);
  const memo = (process.env.WITHDRAW_MEMO ?? "").trim();

  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const forkOf = process.env.FORK_OF?.trim() || undefined;
  const snapName = resolveSnapshotName(network.name, forkOf, chainId);
  const snap = loadSnapshot(resolve(__dirname, "../deployments", `${snapName}.json`));
  assertChainMatches(snap.chainId, chainId, forkOf);
  await assertTimelockMatchesGovernance(snap.addresses.governance, snap.addresses.timelock);

  const decimals = Number(await new ethers.Contract(tokenAddress, ["function decimals() view returns (uint8)"], ethers.provider).decimals());
  const withdrawal: TokenWithdrawal = { timelock: snap.addresses.timelock, token: tokenAddress, recipient, amount: parseUnits(amountText, decimals), memo };
  const reading = await readWithdrawal(ethers.provider, withdrawal);

  console.log(`Pay ${tokenFigure(withdrawal.amount, reading)} from the timelock ${withdrawal.timelock} to ${recipient} on ${snapName}${forkOf ? " (fork)" : ""} (memo "${memo}").`);
  console.log(`The timelock holds ${tokenFigure(reading.held, reading)} now.`);
  console.log(`Operation id: ${reading.operationId} (matches the timelock's hashOperation)\n`);

  if (reading.state === "done") {
    console.log("This operation has already executed. To pay the same amount to the same place again, set WITHDRAW_MEMO to a new label.");
    return;
  }
  if (withdrawal.amount > reading.held) {
    throw new Error(`The timelock holds ${tokenFigure(reading.held, reading)}, less than the ${tokenFigure(withdrawal.amount, reading)} asked for; the transfer would revert. Nothing is printed.`);
  }

  const proposers = snap.governanceSafes.proposers;
  const executors = snap.governanceSafes.executors;
  let scheduleStep = 1;
  if (reading.expired) {
    console.log("This operation was scheduled and has expired: the timelock refuses to execute it and holds its id until it is cancelled.\n");
    printTransaction(`1. Now: ${await signerLine(withdrawal.timelock, "proposer", proposers)} cancels the expired operation:`, encodeWithdrawalCancel(withdrawal));
    scheduleStep = 2;
    printTransaction(`2. After the cancel confirms: ${await signerLine(withdrawal.timelock, "proposer", proposers)} schedules it again:`, encodeWithdrawalSchedule(withdrawal, reading.delay));
  } else if (reading.state === "unset") {
    printTransaction(`1. Now: ${await signerLine(withdrawal.timelock, "proposer", proposers)} schedules it:`, encodeWithdrawalSchedule(withdrawal, reading.delay));
    console.log(`Earliest execution: ${hoursText(reading.delay)} after transaction 1 is mined. Run this command again after it confirms for the exact time.\n`);
  } else {
    const closing = reading.gracePeriod === undefined || reading.readyAt === undefined ? "" : `, until ${iso(reading.readyAt + Number(reading.gracePeriod))}`;
    console.log(`1. Already scheduled. Executable from ${iso(reading.readyAt ?? reading.chainTime)}${closing}.\n`);
  }
  printTransaction(`${scheduleStep + 1}. Then: ${await signerLine(withdrawal.timelock, "executor", executors)} executes it:`, encodeWithdrawalExecute(withdrawal));

  console.log("Check before signing: both transactions go to the timelock with value 0, the Safe's own decoding shows the");
  console.log("token as the target and the recipient and amount of the decoded lines above, and the execute repeats the schedule's salt.");
  if (reading.gracePeriod !== undefined) {
    console.log(`An operation not executed within ${daysText(reading.gracePeriod)} of becoming ready is refused for good; the proposer Safe then cancels it and schedules again.`);
  }
  console.log("The transfer pays out whatever the timelock holds at execution: if it then holds less than the amount, the execute reverts and can be tried again once it holds enough.");
}

main().catch((error) => {
  console.error(describeError(error));
  process.exit(1);
});
