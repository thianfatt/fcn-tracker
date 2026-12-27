import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NotesStore, ValidationError } from './notesStore.ts';
import { generateMonthlyCoupons } from '../../shared/fcnCalculations.ts';

const tempDirs: string[] = [];

async function makeTempStore(): Promise<NotesStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fcn-store-test-'));
  tempDirs.push(dir);
  return new NotesStore(path.join(dir, 'notes.json'));
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('NotesStore', () => {
  it('supports full CRUD lifecycle and persists to disk', async () => {
    const store = await makeTempStore();
    expect(await store.list()).toEqual([]);

    const created = await store.create({
      name: 'Tech FCN #1',
      issuer: 'UBS',
      notional: 100000,
      currency: 'USD',
      annualCouponRate: 12.5,
      tradeDate: '2026-01-10',
      maturityDate: '2027-01-10',
      nonCallMonths: 1,
      status: 'ACTIVE',
      stocks: [
        { id: 's1', ticker: 'nvda', strikePrice: 95, knockOutPrice: 135 },
        { id: 's2', ticker: 'aapl', strikePrice: 180, knockOutPrice: 230 },
      ],
      coupons: generateMonthlyCoupons('2026-02-10', 12),
    });

    expect(created.id).toBeTruthy();
    expect(created.stocks[0].ticker).toBe('NVDA');
    expect(created.coupons).toHaveLength(12);

    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe('Tech FCN #1');

    const updated = await store.update(created.id, {
      status: 'KNOCKED_OUT',
      knockedOutDate: '2026-06-10',
    });
    expect(updated?.status).toBe('KNOCKED_OUT');
    expect(updated?.knockedOutDate).toBe('2026-06-10');

    const deleted = await store.delete(created.id);
    expect(deleted).toBe(true);
    expect(await store.list()).toEqual([]);
  });

  it('rejects invalid strike > knock-out price', async () => {
    const store = await makeTempStore();
    await expect(
      store.create({
        name: 'Bad Barrier FCN',
        notional: 50000,
        currency: 'USD',
        annualCouponRate: 10,
        tradeDate: '2026-01-01',
        maturityDate: '2027-01-01',
        nonCallMonths: 1,
        status: 'ACTIVE',
        stocks: [{ id: 's1', ticker: 'AAPL', strikePrice: 250, knockOutPrice: 200 }],
        coupons: generateMonthlyCoupons('2026-02-01', 12),
      })
    ).rejects.toThrow(ValidationError);
  });

  it('seeds sample portfolio with a coupon due on todayIso', async () => {
    const store = await makeTempStore();
    const seeded = await store.seed('2026-12-24');
    expect(seeded.length).toBe(3);
    const hasDueToday = seeded.some((n) =>
      n.coupons.some((c) => !c.paid && c.distributionDate === '2026-12-24')
    );
    expect(hasDueToday).toBe(true);
  });
});
