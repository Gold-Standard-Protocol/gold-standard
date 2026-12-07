/**
 * Calldata for paying out a token the timelock itself holds, such as the USDC that sales of
 * borrowed GSUSD send it as the protocol's share (docs/MAINNET.md, "The protocol's share of a
 * sale"): the timelock calls token.transfer(recipient, amount) on itself being the holder.
 *
 * No contract of the protocol is involved, so the GoldGovernance wrapper has no helper for it
 * and both transactions go to the timelock, by the conventions of lib/feeExemptionProposal.ts:
 *
 *   1. the proposer Safe calls timelock.schedule(token, 0, data, predecessor, salt, delay);
 *   2. once the delay has passed, and within the timelock's grace period after that, the
 *      executor Safe calls timelock.execute(token, 0, data, predecessor, salt).
 *
 * Value 0, no predecessor, the delay the timelock's own getMinDelay(), and a salt that is
 * keccak256(abi.encode("timelock-token-withdrawal", token, recipient, amount, memo)), so the
 * same request always maps to the same operation id and a reprint finds it on chain. The memo
 * is required: it is what keeps two withdrawals of the same amount to the same place apart.
 */
import { AbiCoder, Contract, Interface, ZeroAddress, ZeroHash, formatUnits, getAddress, keccak256 } from "ethers";
import type { Provider } from "ethers";
import type { SafeTransaction } from "./feeExemptionProposal";
import { readGracePeriod } from "./gracePeriod";

export interface TokenWithdrawal {
  timelock: string;
  token: string;
  recipient: string;
  /** In the token's own base units. */
  amount: bigint;
  memo: string;
}

const SALT_DOMAIN = "timelock-token-withdrawal";

const tokenInterface = new Interface([
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address owner) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

const timelockInterface = new Interface([
  "function schedule(address target, uint256 value, bytes data, bytes32 predecessor, bytes32 salt, uint256 delay)",
  "function execute(address target, uint256 value, bytes payload, bytes32 predecessor, bytes32 salt) payable",
  "function cancel(bytes32 id)",
  "function hashOperation(address target, uint256 value, bytes data, bytes32 predecessor, bytes32 salt) view returns (bytes32)",
  "function getMinDelay() view returns (uint256)",
  "function getOperationState(bytes32 id) view returns (uint8)",
  "function getTimestamp(bytes32 id) view returns (uint256)",
  "function GRACE_PERIOD() view returns (uint256)",
]);

/** Refuses a request no Safe should sign: it would revert two days later, or pay the wrong place. */
export function assertWithdrawalShape(w: TokenWithdrawal): void {
  const [timelock, token, recipient] = [getAddress(w.timelock), getAddress(w.token), getAddress(w.recipient)];
  if (timelock === ZeroAddress || token === ZeroAddress) throw new Error("timelock and token must not be the zero address");
  if (recipient === ZeroAddress) throw new Error("the recipient must not be the zero address");
  if (recipient === timelock) throw new Error("the recipient is the timelock itself: nothing would move");
  if (recipient === token) throw new Error("the recipient is the token contract: the funds would be lost");
  if (w.amount <= 0n) throw new Error("the amount must be above zero");
  if (w.memo.trim() === "") throw new Error("a memo is required: it keeps otherwise identical withdrawals apart");
}

/** The call the timelock makes on the token. */
export function encodeTransfer(w: TokenWithdrawal): string {
  return tokenInterface.encodeFunctionData("transfer", [w.recipient, w.amount]);
}

export function withdrawalSalt(w: Pick<TokenWithdrawal, "token" | "recipient" | "amount" | "memo">): string {
  return keccak256(AbiCoder.defaultAbiCoder().encode(["string", "address", "address", "uint256", "string"], [SALT_DOMAIN, w.token, w.recipient, w.amount, w.memo]));
}

/** TimelockController.hashOperation, computed locally. */
export function withdrawalOperationId(w: TokenWithdrawal): string {
  return keccak256(AbiCoder.defaultAbiCoder().encode(["address", "uint256", "bytes", "bytes32", "bytes32"], [w.token, 0n, encodeTransfer(w), ZeroHash, withdrawalSalt(w)]));
}

const innerCallText = (w: TokenWithdrawal): string => `token.transfer(to ${getAddress(w.recipient)}, amount ${w.amount})`;

/** What the proposer Safe signs. `delay` is the timelock's getMinDelay(). */
export function encodeWithdrawalSchedule(w: TokenWithdrawal, delay: bigint): SafeTransaction {
  assertWithdrawalShape(w);
  if (delay < 0n) throw new Error("delay must not be negative");
  const salt = withdrawalSalt(w);
  return {
    to: getAddress(w.timelock),
    value: "0",
    data: timelockInterface.encodeFunctionData("schedule", [w.token, 0n, encodeTransfer(w), ZeroHash, salt, delay]),
    decoded: `TimelockController.schedule(target ${getAddress(w.token)}, value 0, data ${innerCallText(w)}, predecessor ${ZeroHash}, salt ${salt}, delay ${delay})`,
  };
}

/** What the executor Safe signs once the delay has passed: the same target, data, predecessor and salt. */
export function encodeWithdrawalExecute(w: TokenWithdrawal): SafeTransaction {
  assertWithdrawalShape(w);
  const salt = withdrawalSalt(w);
  return {
    to: getAddress(w.timelock),
    value: "0",
    data: timelockInterface.encodeFunctionData("execute", [w.token, 0n, encodeTransfer(w), ZeroHash, salt]),
    decoded: `TimelockController.execute(target ${getAddress(w.token)}, value 0, payload ${innerCallText(w)}, predecessor ${ZeroHash}, salt ${salt})`,
  };
}

/** What the proposer Safe signs to withdraw the operation, or to clear one the timelock has expired. */
export function encodeWithdrawalCancel(w: TokenWithdrawal): SafeTransaction {
  const id = withdrawalOperationId(w);
  return { to: getAddress(w.timelock), value: "0", data: timelockInterface.encodeFunctionData("cancel", [id]), decoded: `TimelockController.cancel(id ${id})` };
}

export type WithdrawalState = "unset" | "waiting" | "ready" | "done";
const STATES: readonly WithdrawalState[] = ["unset", "waiting", "ready", "done"];

export interface WithdrawalReading {
  operationId: string;
  state: WithdrawalState;
  delay: bigint;
  gracePeriod: bigint | undefined;
  /** Unix seconds from which a scheduled operation executes; absent while unset or once done. */
  readyAt: number | undefined;
  /** Ready for longer than the grace period: the timelock refuses it and only a cancel clears it. */
  expired: boolean;
  chainTime: number;
  /** What the timelock holds of the token now, in base units. */
  held: bigint;
  decimals: number;
  symbol: string;
}

/** Reads the timelock and the token; throws when the timelock's operation id differs from the local one. */
export async function readWithdrawal(provider: Provider, w: TokenWithdrawal): Promise<WithdrawalReading> {
  assertWithdrawalShape(w);
  if ((await provider.getCode(w.token)) === "0x") throw new Error(`${w.token} holds no code on this chain: it is not a token.`);
  const timelock = new Contract(w.timelock, timelockInterface, provider);
  const token = new Contract(w.token, tokenInterface, provider);
  const local = withdrawalOperationId(w);
  const onChain = String(await timelock.hashOperation(w.token, 0n, encodeTransfer(w), ZeroHash, withdrawalSalt(w)));
  if (onChain.toLowerCase() !== local.toLowerCase()) throw new Error(`The timelock computes operation id ${onChain}, the printer ${local}; nothing is printed.`);
  const [delay, stateIndex, timestamp, held, decimals, symbol, head] = await Promise.all([
    timelock.getMinDelay() as Promise<bigint>,
    timelock.getOperationState(local) as Promise<bigint>,
    timelock.getTimestamp(local) as Promise<bigint>,
    token.balanceOf(w.timelock) as Promise<bigint>,
    token.decimals() as Promise<bigint>,
    token.symbol() as Promise<string>,
    provider.getBlock("latest"),
  ]);
  if (!head) throw new Error("The endpoint returned no latest block.");
  const state = STATES[Number(stateIndex)];
  if (state === undefined) throw new Error(`Unknown timelock operation state ${stateIndex}.`);
  const gracePeriod = await readGracePeriod(async () => BigInt(await timelock.GRACE_PERIOD()));
  const readyAt = state === "waiting" || state === "ready" ? Number(timestamp) : undefined;
  const expired = readyAt !== undefined && gracePeriod !== undefined && BigInt(head.timestamp) - BigInt(readyAt) > gracePeriod;
  return { operationId: local, state, delay, gracePeriod, readyAt, expired, chainTime: head.timestamp, held, decimals: Number(decimals), symbol };
}

/** "1,250.5 USDC" style figure for the printer; exact, no rounding. */
export function tokenFigure(amount: bigint, reading: Pick<WithdrawalReading, "decimals" | "symbol">): string {
  return `${formatUnits(amount, reading.decimals)} ${reading.symbol}`;
}
