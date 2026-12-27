export type Currency = 'USD' | 'SGD' | 'HKD' | 'EUR' | 'GBP' | 'AUD' | 'JPY';

export type NoteStatus = 'ACTIVE' | 'KNOCKED_OUT' | 'MATURED';

export type StockBarrierStatus = 'ABOVE_KO' | 'IN_RANGE' | 'BELOW_STRIKE' | 'UNKNOWN';

export type BasketStatus = 'ALL_ABOVE_KO' | 'BELOW_STRIKE' | 'ON_TRACK' | 'NO_DATA';

export type AlertKind = 'DUE_TODAY' | 'UPCOMING_SOON' | 'OVERDUE_UNPAID';

export interface UnderlyingStock {
  id: string;
  ticker: string;
  name?: string;
  initialPrice?: number | null;
  strikePrice: number;
  knockOutPrice: number;
  manualPrice?: number | null;
}

export interface CouponScheduleItem {
  monthIndex: number;
  distributionDate: string; // YYYY-MM-DD
  observationDate?: string; // Optional YYYY-MM-DD
  amount?: number | null;   // Optional override; defaults to notional * annualCouponRate / 100 / 12
  paid: boolean;
  paidAt?: string | null;
}

export interface FixedCouponNote {
  id: string;
  name: string;
  issuer?: string;
  isin?: string;
  notional: number;
  currency: Currency;
  annualCouponRate: number;
  tradeDate: string;
  maturityDate: string;
  nonCallMonths: number;
  status: NoteStatus;
  knockedOutDate?: string | null;
  stocks: UnderlyingStock[];
  coupons: CouponScheduleItem[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type NoteCreateInput = Omit<FixedCouponNote, 'id' | 'createdAt' | 'updatedAt'>;
export type NoteUpdateInput = Partial<NoteCreateInput>;

export interface StockQuote {
  ticker: string;
  price: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  currency?: string;
  shortName?: string;
  exchangeName?: string;
  marketTime?: string | null;
  fetchedAt: string;
  error?: string;
}

export interface StockEvaluation {
  stock: UnderlyingStock;
  quote: StockQuote | null;
  effectivePrice: number | null;
  priceSource: 'MANUAL' | 'LIVE' | 'NONE';
  status: StockBarrierStatus;
  pctToStrike: number | null;
  pctToKnockOut: number | null;
  pctOfInitial: number | null;
  gaugePercent: number | null; // 0..100 where Strike = 25 and KO = 75
  isWorstOf: boolean;
}

export interface NoteEvaluation {
  note: FixedCouponNote;
  stockEvaluations: StockEvaluation[];
  worstOfTicker: string | null;
  basketStatus: BasketStatus;
  aboveKoCount: number;
  belowStrikeCount: number;
  inRangeCount: number;
  missingPriceCount: number;
  monthlyCouponAmount: number;
  paidCount: number;
  totalCouponCount: number;
  paidAmount: number;
  remainingAmount: number;
  dueTodayCoupons: CouponScheduleItem[];
  overdueCoupons: CouponScheduleItem[];
  nextCoupon: CouponScheduleItem | null;
  daysUntilNextCoupon: number | null;
}

export interface CouponAlert {
  id: string; // `${noteId}:${distributionDate}`
  noteId: string;
  noteName: string;
  currency: Currency;
  monthIndex: number;
  totalMonths: number;
  distributionDate: string;
  amount: number;
  daysUntil: number;
  kind: AlertKind;
}
