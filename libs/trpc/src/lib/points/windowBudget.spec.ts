import { createWindowBudget, UNLIMITED_BUDGET } from './windowBudget';

describe('createWindowBudget', () => {
  it('allows its limit per window and starts again when the window is over', () => {
    let now = 1_000_000;
    const budget = createWindowBudget(3, 60_000, () => now);
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, true]);
    expect(budget.take()).toBe(false);
    now += 59_999;
    expect(budget.take()).toBe(false);
    now += 1;
    expect(budget.take()).toBe(true);
  });

  it('does not count a refused take', () => {
    let now = 5;
    const budget = createWindowBudget(1, 1_000, () => now);
    expect(budget.take()).toBe(true);
    for (let i = 0; i < 10; i += 1) expect(budget.take()).toBe(false);
    now += 1_000;
    expect(budget.take()).toBe(true);
  });

  it('has an unlimited form for operator work', () => {
    for (let i = 0; i < 1_000; i += 1) expect(UNLIMITED_BUDGET.take()).toBe(true);
  });
});
