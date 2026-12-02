/** A fixed-window allowance: `limit` takes per window, counted in this process. */
export interface WindowBudget {
  /** True, and one unit spent, while the current window has room. */
  take(): boolean;
}

export const createWindowBudget = (limit: number, windowMs: number, now: () => number = Date.now): WindowBudget => {
  let windowStart = 0;
  let count = 0;
  return {
    take: () => {
      const at = now();
      if (at - windowStart >= windowMs) {
        windowStart = at;
        count = 0;
      }
      if (count >= limit) return false;
      count += 1;
      return true;
    },
  };
};

/** For work that is not rate limited: a restore run by an operator. */
export const UNLIMITED_BUDGET: WindowBudget = { take: () => true };
