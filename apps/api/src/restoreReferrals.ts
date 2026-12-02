import { runReferralRestore } from '@goldstandard/trpc/ledger-export';

/**
 * Restores referral bindings from the API journal on standard input (docs/POINTS.md
 * section 6). It reads the same environment as the API and starts no server, queue or
 * worker. Exit code 0 when the run finished, 1 when it could not run or stopped early.
 */
const main = async (): Promise<number> => {
  const report = await runReferralRestore(process.stdin, (line) => console.warn(line));
  if (report === undefined) {
    console.error('The usage ledger, which the points program runs on, is not configured in this environment, so nothing was restored.');
    return 1;
  }
  console.info(JSON.stringify({ event: 'points.referral.restore', ...report }));
  return 0;
};

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
