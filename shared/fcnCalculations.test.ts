import { describe, expect, it } from 'vitest';
import {
  addMonthsClamped,
  computeGaugePercent,
  computeMonthlyCouponAmount,
  evaluateCouponAlerts,
  evaluateNote,
  evaluateStock,
  generateMonthlyCoupons,
} from './fcnCalculations.ts';
import type { FixedCouponNote, StockQuote, UnderlyingStock } from './types.ts';

function makeStock(overrides: Partial<UnderlyingStock> = {}): UnderlyingStock {
  return {
    id: 'stk-1',
    ticker: 'NVDA',
    strikePrice: 100,
    knockOutPrice: 120,
    ...overrides,
  };
}

function makeQuote(ticker: string, price: number): StockQuote {
  return {
    ticker,
    price,
    previousClose: price,
    change: 0,
    changePercent: 0,
    fetchedAt: '2026-12-24T00:00:00.000Z',
  };
}

function makeNote(overrides: Partial<FixedCouponNote> = {}): FixedCouponNote {
  return {
    id: 'note-1',
    name: 'Test FCN',
    notional: 120000,
    currency: 'USD',
    annualCouponRate: 12,
    tradeDate: '2026-01-15',
    maturityDate: '2027-01-15',
    nonCallMonths: 1,
    status: 'ACTIVE',
    stocks: [
      makeStock({ id: 's1', ticker: 'NVDA', strikePrice: 100, knockOutPrice: 120 }),
      makeStock({ id: 's2', ticker: 'MSFT', strikePrice: 300, knockOutPrice: 400 }),
    ],
    coupons: generateMonthlyCoupons('2026-02-15', 12),
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z',
    ...overrides,
  };
}

describe('Date & 12-Month Coupon Schedule Generation', () => {
  it('clamps month-end dates properly across shorter months and leap years', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-01-31', 3)).toBe('2026-04-30');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29'); // leap year
  });

  it('generates 12 sequential monthly coupon dates', () => {
    const coupons = generateMonthlyCoupons('2026-01-31', 12, 1000);
    expect(coupons).toHaveLength(12);
    expect(coupons[0]).toMatchObject({ monthIndex: 1, distributionDate: '2026-01-31', amount: 1000, paid: false });
    expect(coupons[1].distributionDate).toBe('2026-02-28');
    expect(coupons[11]).toMatchObject({ monthIndex: 12, distributionDate: '2026-12-31' });
  });

  it('computes monthly coupon amount accurately', () => {
    expect(computeMonthlyCouponAmount(120000, 12)).toBe(1200);
    expect(computeMonthlyCouponAmount(200000, 14.4)).toBe(2400);
  });
});

describe('Stock Barrier Evaluation', () => {
  it('classifies BELOW_STRIKE, IN_RANGE, and ABOVE_KO including exact boundaries', () => {
    const stock = makeStock({ strikePrice: 100, knockOutPrice: 120 });

    expect(evaluateStock(stock, makeQuote('NVDA', 99.99)).status).toBe('BELOW_STRIKE');
    expect(evaluateStock(stock, makeQuote('NVDA', 100)).status).toBe('IN_RANGE');
    expect(evaluateStock(stock, makeQuote('NVDA', 110)).status).toBe('IN_RANGE');
    expect(evaluateStock(stock, makeQuote('NVDA', 120)).status).toBe('ABOVE_KO');
    expect(evaluateStock(stock, makeQuote('NVDA', 135)).status).toBe('ABOVE_KO');
    expect(evaluateStock(stock, null).status).toBe('UNKNOWN');
  });

  it('prioritizes manual price override over live quote', () => {
    const stock = makeStock({ strikePrice: 100, knockOutPrice: 120, manualPrice: 90 });
    const ev = evaluateStock(stock, makeQuote('NVDA', 130));
    expect(ev.effectivePrice).toBe(90);
    expect(ev.priceSource).toBe('MANUAL');
    expect(ev.status).toBe('BELOW_STRIKE');
    expect(ev.pctToStrike).toBeCloseTo(-10, 5);
  });

  it('positions gauge at 25% for strike and 75% for knock-out', () => {
    expect(computeGaugePercent(100, 100, 120)).toBe(25);
    expect(computeGaugePercent(110, 100, 120)).toBe(50);
    expect(computeGaugePercent(120, 100, 120)).toBe(75);
    expect(computeGaugePercent(10, 100, 120)).toBe(2); // clamped lower bound
    expect(computeGaugePercent(500, 100, 120)).toBe(98); // clamped upper bound
  });
});

describe('Note Worst-Of & Basket Evaluation', () => {
  it('marks basket ALL_ABOVE_KO only when every stock is >= knock-out', () => {
    const note = makeNote();
    const quotes = {
      NVDA: makeQuote('NVDA', 125),
      MSFT: makeQuote('MSFT', 405),
    };
    const ev = evaluateNote(note, quotes, '2026-03-01');
    expect(ev.basketStatus).toBe('ALL_ABOVE_KO');
    expect(ev.aboveKoCount).toBe(2);
    expect(ev.belowStrikeCount).toBe(0);
  });

  it('marks basket BELOW_STRIKE when any stock is below strike and identifies worst-of', () => {
    const note = makeNote();
    const quotes = {
      NVDA: makeQuote('NVDA', 130), // +30% vs strike (Above KO)
      MSFT: makeQuote('MSFT', 270), // -10% vs strike (Below Strike)
    };
    const ev = evaluateNote(note, quotes, '2026-03-01');
    expect(ev.basketStatus).toBe('BELOW_STRIKE');
    expect(ev.worstOfTicker).toBe('MSFT');
    expect(ev.stockEvaluations.find((s) => s.stock.ticker === 'MSFT')?.isWorstOf).toBe(true);
  });

  it('marks basket ON_TRACK when all stocks are >= strike and at least one is < KO', () => {
    const note = makeNote();
    const quotes = {
      NVDA: makeQuote('NVDA', 125), // Above KO
      MSFT: makeQuote('MSFT', 350), // In Range
    };
    const ev = evaluateNote(note, quotes, '2026-03-01');
    expect(ev.basketStatus).toBe('ON_TRACK');
    expect(ev.worstOfTicker).toBe('MSFT');
  });
});

describe('Coupon Distribution Alerts', () => {
  it('detects DUE_TODAY, OVERDUE_UNPAID, and UPCOMING_SOON within leadDays', () => {
    const coupons = [
      { monthIndex: 1, distributionDate: '2026-11-24', paid: true, paidAt: '2026-11-24T00:00:00Z' },
      { monthIndex: 2, distributionDate: '2026-12-20', paid: false, paidAt: null }, // overdue
      { monthIndex: 3, distributionDate: '2026-12-24', paid: false, paidAt: null }, // today
      { monthIndex: 4, distributionDate: '2026-12-26', paid: false, paidAt: null }, // in 2 days
      { monthIndex: 5, distributionDate: '2027-01-24', paid: false, paidAt: null }, // far
    ];
    const activeNote = makeNote({ id: 'n-active', coupons });
    const koNote = makeNote({ id: 'n-ko', status: 'KNOCKED_OUT', coupons });

    const alertsLead0 = evaluateCouponAlerts([activeNote, koNote], '2026-12-24', 0);
    expect(alertsLead0.map((a) => `${a.kind}:${a.distributionDate}`)).toEqual([
      'DUE_TODAY:2026-12-24',
      'OVERDUE_UNPAID:2026-12-20',
    ]);

    const alertsLead3 = evaluateCouponAlerts([activeNote, koNote], '2026-12-24', 3);
    expect(alertsLead3.map((a) => `${a.kind}:${a.distributionDate}`)).toEqual([
      'DUE_TODAY:2026-12-24',
      'OVERDUE_UNPAID:2026-12-20',
      'UPCOMING_SOON:2026-12-26',
    ]);
  });
});
