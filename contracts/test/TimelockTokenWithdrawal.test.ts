import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import {
  TokenWithdrawal,
  assertWithdrawalShape,
  encodeWithdrawalCancel,
  encodeWithdrawalExecute,
  encodeWithdrawalSchedule,
  readWithdrawal,
  tokenFigure,
  withdrawalOperationId,
  withdrawalSalt,
} from "../scripts/lib/timelockTokenWithdrawal";

type HardhatEthersSigner = Awaited<ReturnType<typeof ethers.getSigners>>[number];

/**
 * The calldata that pays out a token the timelock holds (scripts/print-timelock-withdrawal.ts),
 * proven against the real ExpiringTimelockController: a proposer that submits exactly the
 * schedule bytes and an executor that submits exactly the execute bytes 48 hours later move the
 * token, and nobody else and nothing earlier does.
 */
describe("Timelock token withdrawal calldata (scripts/print-timelock-withdrawal.ts)", function () {
  const MIN_DELAY = 48 * 60 * 60;
  const GRACE = 7 * 24 * 60 * 60;
  const HELD = 1_250_500_000n;

  let proposer: HardhatEthersSigner;
  let executor: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;
  let recipient: HardhatEthersSigner;
  let timelockAddress: string;
  let tokenAddress: string;
  let withdrawal: TokenWithdrawal;

  const balance = async (owner: string): Promise<bigint> => (await ethers.getContractAt("MockERC20", tokenAddress)).balanceOf(owner);
  const submit = (signer: HardhatEthersSigner, tx: { to: string; data: string }) => signer.sendTransaction({ to: tx.to, data: tx.data });

  beforeEach(async function () {
    [, proposer, executor, stranger, recipient] = await ethers.getSigners();
    const timelock = await (await ethers.getContractFactory("ExpiringTimelockController")).deploy(MIN_DELAY, [proposer.address], [executor.address], ethers.ZeroAddress);
    const usdc = await (await ethers.getContractFactory("MockERC20")).deploy("USD Coin", "USDC", 6);
    timelockAddress = await timelock.getAddress();
    tokenAddress = await usdc.getAddress();
    await usdc.mint(timelockAddress, HELD);
    withdrawal = { timelock: timelockAddress, token: tokenAddress, recipient: recipient.address, amount: 1_000_000_000n, memo: "2027-Q1 fees" };
  });

  it("computes the operation id the timelock computes and reads what the timelock holds", async function () {
    const reading = await readWithdrawal(ethers.provider, withdrawal);
    expect(reading.operationId).to.equal(withdrawalOperationId(withdrawal));
    expect(reading.state).to.equal("unset");
    expect(reading.delay).to.equal(BigInt(MIN_DELAY));
    expect(reading.gracePeriod).to.equal(BigInt(GRACE));
    expect(reading.held).to.equal(HELD);
    expect(tokenFigure(withdrawal.amount, reading)).to.equal("1000.0 USDC");
  });

  it("moves the token only through the proposer's schedule and the executor's execute after the delay", async function () {
    const schedule = encodeWithdrawalSchedule(withdrawal, BigInt(MIN_DELAY));
    const execute = encodeWithdrawalExecute(withdrawal);
    expect(schedule.to).to.equal(timelockAddress);
    expect(schedule.value).to.equal("0");

    await expect(submit(stranger, schedule)).to.be.reverted;
    await expect(submit(executor, schedule)).to.be.reverted;
    await submit(proposer, schedule);
    expect((await readWithdrawal(ethers.provider, withdrawal)).state).to.equal("waiting");

    await expect(submit(executor, execute)).to.be.reverted;
    await time.increase(MIN_DELAY - 60);
    await expect(submit(executor, execute)).to.be.reverted;
    await time.increase(61);
    expect((await readWithdrawal(ethers.provider, withdrawal)).state).to.equal("ready");
    await expect(submit(stranger, execute)).to.be.reverted;

    await submit(executor, execute);
    expect(await balance(recipient.address)).to.equal(withdrawal.amount);
    expect(await balance(timelockAddress)).to.equal(HELD - withdrawal.amount);
    expect((await readWithdrawal(ethers.provider, withdrawal)).state).to.equal("done");
    await expect(submit(executor, execute)).to.be.reverted;
  });

  it("reports an operation left past the grace period as expired, and the proposer's cancel clears it", async function () {
    await submit(proposer, encodeWithdrawalSchedule(withdrawal, BigInt(MIN_DELAY)));
    await time.increase(MIN_DELAY + GRACE + 60);
    const reading = await readWithdrawal(ethers.provider, withdrawal);
    expect(reading.expired).to.equal(true);
    await expect(submit(executor, encodeWithdrawalExecute(withdrawal))).to.be.reverted;
    await expect(submit(stranger, encodeWithdrawalCancel(withdrawal))).to.be.reverted;
    await submit(proposer, encodeWithdrawalCancel(withdrawal));
    expect((await readWithdrawal(ethers.provider, withdrawal)).state).to.equal("unset");
    expect(await balance(timelockAddress)).to.equal(HELD);
  });

  it("keeps two withdrawals apart by the memo, the amount, the recipient and the token", function () {
    const salts = new Set([
      withdrawalSalt(withdrawal),
      withdrawalSalt({ ...withdrawal, memo: "2027-Q2 fees" }),
      withdrawalSalt({ ...withdrawal, amount: withdrawal.amount + 1n }),
      withdrawalSalt({ ...withdrawal, recipient: stranger.address }),
      withdrawalSalt({ ...withdrawal, token: timelockAddress }),
    ]);
    expect(salts.size).to.equal(5);
  });

  it("refuses a request no Safe should sign", function () {
    expect(() => assertWithdrawalShape({ ...withdrawal, recipient: ethers.ZeroAddress })).to.throw("zero address");
    expect(() => assertWithdrawalShape({ ...withdrawal, recipient: timelockAddress })).to.throw("nothing would move");
    expect(() => assertWithdrawalShape({ ...withdrawal, recipient: tokenAddress })).to.throw("would be lost");
    expect(() => assertWithdrawalShape({ ...withdrawal, amount: 0n })).to.throw("above zero");
    expect(() => assertWithdrawalShape({ ...withdrawal, memo: "  " })).to.throw("memo is required");
  });
});
