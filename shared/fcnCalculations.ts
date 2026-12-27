import type {
  AlertKind,
  BasketStatus,
  CouponAlert,
  CouponScheduleItem,
  FixedCouponNote,
  NoteEvaluation,
  StockBarrierStatus,
  StockEvaluation,
  StockQuote,
  UnderlyingStock,
} from './types.ts';

const MS_PER_DAY = 86_400_000;

/**
 * Returns local calendar date formatted as YYYY-MM-DD.
 */
export function getLocalTodayIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses an ISO calendar date string (YYYY-MM-DD) into UTC midnight milliseconds.
 */
export function parseIsoDateUtc(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid ISO date string: "${isoDate}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

/**
 * Returns whole-day difference (toIso - fromIso).
 * Positive means toIso is in the future relative to fromIso.
 */
export function diffIsoDays(fromIso: string, toIso: string): number {
  const fromMs = parseIsoDateUtc(fromIso);
  const toMs = parseIsoDateUtc(toIso);
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * Returns the number of days in a given (1-indexed) month of a year.
 */
function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/**
 * Adds months to a YYYY-MM-DD date while preserving the anchor day and clamping
 * to the end of shorter months (e.g., Jan 31 + 1 month -> Feb 28/29).
 */
export function addMonthsClamped(anchorIso: string, monthsToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchorIso.trim());
  if (!match) {
    throw new Error(`Invalid ISO date string: "${anchorIso}"`);
  }
  const startYear = Number(match[1]);
  const startMonth0 = Number(match[2]) - 1;
  const anchorDay = Number(match[3]);

  const totalMonths = startYear * 12 + startMonth0 + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth1 = (totalMonths % 12) + 1;
  const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth1));

  return `${targetYear}-${String(targetMonth1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Generates fixed monthly coupon distribution schedule items (default 12 months).
 */
export function generateMonthlyCoupons(
  firstDistributionDate: string,
  count: number = 12,
  defaultAmount?: number | null
): CouponScheduleItem[] {
  const items: CouponScheduleItem[] = [];
  for (let i = 0; i < count; i++) {
    items.push({
      monthIndex: i + 1,
      distributionDate: addMonthsClamped(firstDistributionDate, i),
      amount: defaultAmount ?? null,
      paid: false,
      paidAt: null,
    });
  }
  return items;
}

/**
 * Standard monthly fixed coupon amount: Notional * (AnnualRate / 100) / 12.
 */
export function computeMonthlyCouponAmount(notional: number, annualCouponRate: number): number {
  if (!Number.isFinite(notional) || !Number.isFinite(annualCouponRate)) {
    return 0;
  }
  return Math.round(((notional * (annualCouponRate / 100)) / 12) * 100) / 100;
}

export function getCouponAmount(
  note: Pick<FixedCouponNote, 'notional' | 'annualCouponRate'>,
  coupon: CouponScheduleItem
): number {
  if (coupon.amount != null && Number.isFinite(coupon.amount) && coupon.amount >= 0) {
    return coupon.amount;
  }
  return computeMonthlyCouponAmount(note.notional, note.annualCouponRate);
}

/**
 * Maps a stock price to a normalized 0..100 gauge position where:
 *   - Strike price is fixed at 25%
 *   - Knock-Out price is fixed at 75%
 *   - Prices below Strike sit in [2%, 25%)
 *   - Prices above Knock-Out sit in [75%, 98%]
 */
export function computeGaugePercent(
  price: number,
  strikePrice: number,
  knockOutPrice: number
): number {
  const span = knockOutPrice - strikePrice;
  if (span <= 0) {
    if (price >= knockOutPrice) return 85;
    if (price < strikePrice) return 15;
    return 50;
  }
  const normalized = (price - strikePrice) / span; // 0 at strike, 1 at KO
  const rawPercent = 25 + normalized * 50;
  return Math.max(2, Math.min(98, rawPercent));
}

export function evaluateStock(
  stock: UnderlyingStock,
  quote?: StockQuote | null
): StockEvaluation {
  const hasManual = stock.manualPrice != null && Number.isFinite(stock.manualPrice) && stock.manualPrice > 0;
  const hasLive = quote?.price != null && Number.isFinite(quote.price) && quote.price > 0;

  const effectivePrice = hasManual ? stock.manualPrice! : hasLive ? quote!.price! : null;
  const priceSource = hasManual ? 'MANUAL' : hasLive ? 'LIVE' : 'NONE';

  let status: StockBarrierStatus = 'UNKNOWN';
  let pctToStrike: number | null = null;
  let pctToKnockOut: number | null = null;
  let pctOfInitial: number | null = null;
  let gaugePercent: number | null = null;

  if (effectivePrice !== null) {
    if (effectivePrice >= stock.knockOutPrice) {
      status = 'ABOVE_KO';
    } else if (effectivePrice < stock.strikePrice) {
      status = 'BELOW_STRIKE';
    } else {
      status = 'IN_RANGE';
    }

    if (stock.strikePrice > 0) {
      pctToStrike = ((effectivePrice - stock.strikePrice) / stock.strikePrice) * 100;
    }
    if (stock.knockOutPrice > 0) {
      pctToKnockOut = ((effectivePrice - stock.knockOutPrice) / stock.knockOutPrice) * 100;
    }
    if (stock.initialPrice != null && stock.initialPrice > 0) {
      pctOfInitial = (effectivePrice / stock.initialPrice) * 100;
    }
    gaugePercent = computeGaugePercent(effectivePrice, stock.strikePrice, stock.knockOutPrice);
  }

  return {
    stock,
    quote: quote ?? null,
    effectivePrice,
    priceSource,
    status,
    pctToStrike,
    pctToKnockOut,
    pctOfInitial,
    gaugePercent,
    isWorstOf: false,
  };
}

export function evaluateNote(
  note: FixedCouponNote,
  quotes: Record<string, StockQuote>,
  todayIso: string
): NoteEvaluation {
  const stockEvaluations = note.stocks.map((stock) => {
    const key = stock.ticker.trim().toUpperCase();
    return evaluateStock(stock, quotes[key] ?? null);
  });

  // Identify worst-performing stock among priced underlyings
  const priced = stockEvaluations.filter((ev) => ev.effectivePrice !== null);
  const allHaveInitial = priced.length > 0 && priced.every((ev) => ev.pctOfInitial !== null);

  let worstOf: StockEvaluation | null = null;
  for (const ev of priced) {
    if (!worstOf) {
      worstOf = ev;
      continue;
    }
    if (allHaveInitial) {
      if ((ev.pctOfInitial ?? Infinity) < (worstOf.pctOfInitial ?? Infinity)) {
        worstOf = ev;
      }
    } else {
      if ((ev.pctToStrike ?? Infinity) < (worstOf.pctToStrike ?? Infinity)) {
        worstOf = ev;
      }
    }
  }

  if (worstOf) {
    worstOf.isWorstOf = true;
  }

  const aboveKoCount = stockEvaluations.filter((e) => e.status === 'ABOVE_KO').length;
  const belowStrikeCount = stockEvaluations.filter((e) => e.status === 'BELOW_STRIKE').length;
  const inRangeCount = stockEvaluations.filter((e) => e.status === 'IN_RANGE').length;
  const missingPriceCount = stockEvaluations.filter((e) => e.status === 'UNKNOWN').length;

  let basketStatus: BasketStatus = 'NO_DATA';
  if (belowStrikeCount > 0) {
    basketStatus = 'BELOW_STRIKE';
  } else if (stockEvaluations.length > 0 && aboveKoCount === stockEvaluations.length) {
    basketStatus = 'ALL_ABOVE_KO';
  } else if (priced.length > 0) {
    basketStatus = 'ON_TRACK';
  }

  const monthlyCouponAmount = computeMonthlyCouponAmount(note.notional, note.annualCouponRate);
  const sortedCoupons = [...note.coupons].sort((a, b) =>
    a.distributionDate.localeCompare(b.distributionDate)
  );

  let paidCount = 0;
  let paidAmount = 0;
  let remainingAmount = 0;
  const dueTodayCoupons: CouponScheduleItem[] = [];
  const overdueCoupons: CouponScheduleItem[] = [];
  let nextCoupon: CouponScheduleItem | null = null;

  for (const coupon of sortedCoupons) {
    const amt = getCouponAmount(note, coupon);
    if (coupon.paid) {
      paidCount += 1;
      paidAmount += amt;
    } else if (note.status === 'ACTIVE') {
      remainingAmount += amt;
      const daysUntil = diffIsoDays(todayIso, coupon.distributionDate);
      if (daysUntil === 0) {
        dueTodayCoupons.push(coupon);
      } else if (daysUntil < 0) {
        overdueCoupons.push(coupon);
      }
      if (daysUntil >= 0 && !nextCoupon) {
        nextCoupon = coupon;
      }
    }
  }

  const daysUntilNextCoupon = nextCoupon
    ? diffIsoDays(todayIso, nextCoupon.distributionDate)
    : null;

  return {
    note,
    stockEvaluations,
    worstOfTicker: worstOf ? worstOf.stock.ticker.toUpperCase() : null,
    basketStatus,
    aboveKoCount,
    belowStrikeCount,
    inRangeCount,
    missingPriceCount,
    monthlyCouponAmount,
    paidCount,
    totalCouponCount: note.coupons.length,
    paidAmount: Math.round(paidAmount * 100) / 100,
    remainingAmount: Math.round(remainingAmount * 100) / 100,
    dueTodayCoupons,
    overdueCoupons,
    nextCoupon,
    daysUntilNextCoupon,
  };
}

const ALERT_KIND_PRIORITY: Record<AlertKind, number> = {
  DUE_TODAY: 0,
  OVERDUE_UNPAID: 1,
  UPCOMING_SOON: 2,
};

/**
 * Evaluates all active FCNs to produce actionable coupon distribution notifications.
 */
export function evaluateCouponAlerts(
  notes: FixedCouponNote[],
  todayIso: string,
  leadDays: number = 0
): CouponAlert[] {
  const alerts: CouponAlert[] = [];

  for (const note of notes) {
    if (note.status !== 'ACTIVE') continue;
    const totalMonths = note.coupons.length;

    for (const coupon of note.coupons) {
      if (coupon.paid) continue;
      const daysUntil = diffIsoDays(todayIso, coupon.distributionDate);
      let kind: AlertKind | null = null;

      if (daysUntil === 0) {
        kind = 'DUE_TODAY';
      } else if (daysUntil < 0) {
        kind = 'OVERDUE_UNPAID';
      } else if (daysUntil > 0 && daysUntil <= leadDays) {
        kind = 'UPCOMING_SOON';
      }

      if (kind) {
        alerts.push({
          id: `${note.id}:${coupon.distributionDate}`,
          noteId: note.id,
          noteName: note.name,
          currency: note.currency,
          monthIndex: coupon.monthIndex,
          totalMonths,
          distributionDate: coupon.distributionDate,
          amount: getCouponAmount(note, coupon),
          daysUntil,
          kind,
        });
      }
    }
  }

  return alerts.sort((a, b) => {
    const pDiff = ALERT_KIND_PRIORITY[a.kind] - ALERT_KIND_PRIORITY[b.kind];
    if (pDiff !== 0) return pDiff;
    if (a.kind === 'OVERDUE_UNPAID') {
      // Most recent overdue first
      return b.distributionDate.localeCompare(a.distributionDate);
    }
    return a.distributionDate.localeCompare(b.distributionDate);
  });
}

export function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: currency === 'JPY' ? 0 : 2,
      maximumFractionDigits: currency === 'JPY' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

export function formatNumber(
  value: number,
  minDecimals: number = 2,
  maxDecimals: number = Math.max(minDecimals, 4)
): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatSignedPercent(value: number, decimals: number = 2): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}
