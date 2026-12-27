import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CouponScheduleItem,
  Currency,
  FixedCouponNote,
  NoteCreateInput,
  NoteStatus,
  NoteUpdateInput,
  UnderlyingStock,
} from '../../shared/types.ts';
import {
  addMonthsClamped,
  computeMonthlyCouponAmount,
  generateMonthlyCoupons,
  getLocalTodayIso,
} from '../../shared/fcnCalculations.ts';

const VALID_CURRENCIES: Set<string> = new Set([
  'USD',
  'SGD',
  'HKD',
  'EUR',
  'GBP',
  'AUD',
  'JPY',
]);

const VALID_STATUSES: Set<string> = new Set(['ACTIVE', 'KNOCKED_OUT', 'MATURED']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function normalizeStock(raw: Partial<UnderlyingStock>, index: number): UnderlyingStock {
  const ticker = String(raw.ticker ?? '').trim().toUpperCase();
  if (!ticker) {
    throw new ValidationError(`Stock #${index + 1} is missing a ticker symbol.`);
  }
  const strikePrice = Number(raw.strikePrice);
  const knockOutPrice = Number(raw.knockOutPrice);
  if (!Number.isFinite(strikePrice) || strikePrice <= 0) {
    throw new ValidationError(`Stock "${ticker}" must have a positive strike price.`);
  }
  if (!Number.isFinite(knockOutPrice) || knockOutPrice <= 0) {
    throw new ValidationError(`Stock "${ticker}" must have a positive knock-out price.`);
  }
  if (knockOutPrice < strikePrice) {
    throw new ValidationError(
      `Stock "${ticker}" knock-out price (${knockOutPrice}) must be greater than or equal to strike price (${strikePrice}).`
    );
  }

  let initialPrice: number | null = null;
  if (raw.initialPrice != null && raw.initialPrice !== ('' as unknown)) {
    const parsed = Number(raw.initialPrice);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new ValidationError(`Stock "${ticker}" initial price must be a positive number.`);
    }
    initialPrice = parsed;
  }

  let manualPrice: number | null = null;
  if (raw.manualPrice != null && raw.manualPrice !== ('' as unknown)) {
    const parsed = Number(raw.manualPrice);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new ValidationError(`Stock "${ticker}" manual price must be a positive number.`);
    }
    manualPrice = parsed;
  }

  return {
    id: raw.id && String(raw.id).trim() ? String(raw.id).trim() : crypto.randomUUID(),
    ticker,
    name: raw.name ? String(raw.name).trim() : undefined,
    initialPrice,
    strikePrice,
    knockOutPrice,
    manualPrice,
  };
}

function normalizeCoupon(raw: Partial<CouponScheduleItem>, index: number): CouponScheduleItem {
  const distributionDate = String(raw.distributionDate ?? '').trim();
  if (!ISO_DATE_RE.test(distributionDate)) {
    throw new ValidationError(
      `Coupon #${index + 1} must have a valid YYYY-MM-DD distribution date.`
    );
  }

  let observationDate: string | undefined;
  if (raw.observationDate && String(raw.observationDate).trim()) {
    const obs = String(raw.observationDate).trim();
    if (!ISO_DATE_RE.test(obs)) {
      throw new ValidationError(
        `Coupon #${index + 1} observation date must be YYYY-MM-DD.`
      );
    }
    observationDate = obs;
  }

  let amount: number | null = null;
  if (raw.amount != null && raw.amount !== ('' as unknown)) {
    const parsed = Number(raw.amount);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new ValidationError(`Coupon #${index + 1} amount must be a non-negative number.`);
    }
    amount = Math.round(parsed * 100) / 100;
  }

  const paid = Boolean(raw.paid);
  return {
    monthIndex: Number.isInteger(raw.monthIndex) && raw.monthIndex! > 0 ? raw.monthIndex! : index + 1,
    distributionDate,
    observationDate,
    amount,
    paid,
    paidAt: paid ? (raw.paidAt ? String(raw.paidAt) : new Date().toISOString()) : null,
  };
}

export function validateNoteCreateInput(raw: Partial<NoteCreateInput>): NoteCreateInput {
  const name = String(raw.name ?? '').trim();
  if (!name) {
    throw new ValidationError('Note name is required.');
  }

  const notional = Number(raw.notional);
  if (!Number.isFinite(notional) || notional <= 0) {
    throw new ValidationError('Notional amount must be a positive number.');
  }

  const currency = String(raw.currency ?? 'USD').trim().toUpperCase();
  if (!VALID_CURRENCIES.has(currency)) {
    throw new ValidationError(`Unsupported currency "${currency}".`);
  }

  const annualCouponRate = Number(raw.annualCouponRate);
  if (!Number.isFinite(annualCouponRate) || annualCouponRate < 0 || annualCouponRate > 200) {
    throw new ValidationError('Annual coupon rate must be between 0% and 200%.');
  }

  const tradeDate = String(raw.tradeDate ?? '').trim();
  const maturityDate = String(raw.maturityDate ?? '').trim();
  if (!ISO_DATE_RE.test(tradeDate)) {
    throw new ValidationError('Trade date must be a valid YYYY-MM-DD date.');
  }
  if (!ISO_DATE_RE.test(maturityDate)) {
    throw new ValidationError('Maturity date must be a valid YYYY-MM-DD date.');
  }

  const nonCallMonths = raw.nonCallMonths != null ? Number(raw.nonCallMonths) : 1;
  if (!Number.isInteger(nonCallMonths) || nonCallMonths < 0 || nonCallMonths > 24) {
    throw new ValidationError('Non-call period must be an integer between 0 and 24 months.');
  }

  const status = String(raw.status ?? 'ACTIVE').trim().toUpperCase();
  if (!VALID_STATUSES.has(status)) {
    throw new ValidationError(`Invalid note status "${status}".`);
  }

  if (!Array.isArray(raw.stocks) || raw.stocks.length === 0) {
    throw new ValidationError('At least one underlying stock is required.');
  }
  const stocks = raw.stocks.map((s, idx) => normalizeStock(s, idx));

  if (!Array.isArray(raw.coupons) || raw.coupons.length === 0) {
    throw new ValidationError('At least one coupon distribution date is required.');
  }
  const coupons = raw.coupons
    .map((c, idx) => normalizeCoupon(c, idx))
    .sort((a, b) => a.distributionDate.localeCompare(b.distributionDate))
    .map((c, idx) => ({ ...c, monthIndex: idx + 1 }));

  let knockedOutDate: string | null = null;
  if (raw.knockedOutDate && String(raw.knockedOutDate).trim()) {
    const ko = String(raw.knockedOutDate).trim();
    if (!ISO_DATE_RE.test(ko)) {
      throw new ValidationError('Knocked-out date must be YYYY-MM-DD.');
    }
    knockedOutDate = ko;
  }

  return {
    name,
    issuer: raw.issuer ? String(raw.issuer).trim() : undefined,
    isin: raw.isin ? String(raw.isin).trim().toUpperCase() : undefined,
    notional: Math.round(notional * 100) / 100,
    currency: currency as Currency,
    annualCouponRate: Math.round(annualCouponRate * 1000) / 1000,
    tradeDate,
    maturityDate,
    nonCallMonths,
    status: status as NoteStatus,
    knockedOutDate,
    stocks,
    coupons,
    notes: raw.notes ? String(raw.notes).trim() : undefined,
  };
}

export function createSampleNotes(todayIso: string = getLocalTodayIso()): FixedCouponNote[] {
  const now = new Date().toISOString();

  // Note 1: Coupon #4 is due TODAY so notification banner & browser notification can be seen right away
  const note1FirstCoupon = addMonthsClamped(todayIso, -3);
  const note1Trade = addMonthsClamped(note1FirstCoupon, -1);
  const note1Coupons = generateMonthlyCoupons(
    note1FirstCoupon,
    12,
    computeMonthlyCouponAmount(200000, 14.4)
  ).map((c, idx) =>
    idx < 3 ? { ...c, paid: true, paidAt: `${c.distributionDate}T09:00:00.000Z` } : c
  );

  // Note 2: Global Semis FCN with next coupon upcoming in ~10 days
  const note2Anchor = addMonthsClamped(todayIso, -1);
  const note2DateObj = new Date(`${note2Anchor}T00:00:00Z`);
  note2DateObj.setUTCDate(Math.min(28, note2DateObj.getUTCDate() + 10));
  const note2FirstCoupon = note2DateObj.toISOString().slice(0, 10);
  const note2Trade = addMonthsClamped(note2FirstCoupon, -1);
  const note2Coupons = generateMonthlyCoupons(
    note2FirstCoupon,
    12,
    computeMonthlyCouponAmount(150000, 16.8)
  ).map((c, idx) =>
    idx < 1 ? { ...c, paid: true, paidAt: `${c.distributionDate}T09:00:00.000Z` } : c
  );

  // Note 3: Asia SGD FCN with HK & SG tickers, 5 coupons already collected
  const note3FirstCoupon = addMonthsClamped(todayIso, -5);
  const note3DateObj = new Date(`${note3FirstCoupon}T00:00:00Z`);
  note3DateObj.setUTCDate(Math.max(1, Math.min(26, note3DateObj.getUTCDate() + 2)));
  const note3AdjustedFirst = note3DateObj.toISOString().slice(0, 10);
  const note3Trade = addMonthsClamped(note3AdjustedFirst, -1);
  const note3Coupons = generateMonthlyCoupons(
    note3AdjustedFirst,
    12,
    computeMonthlyCouponAmount(100000, 11.4)
  ).map((c, idx) =>
    idx < 5 ? { ...c, paid: true, paidAt: `${c.distributionDate}T09:00:00.000Z` } : c
  );

  return [
    {
      id: crypto.randomUUID(),
      name: 'US AI & Cloud Leaders FCN',
      issuer: 'UBS',
      isin: 'XS2918442019',
      notional: 200000,
      currency: 'USD',
      annualCouponRate: 14.4,
      tradeDate: note1Trade,
      maturityDate: note1Coupons[note1Coupons.length - 1].distributionDate,
      nonCallMonths: 1,
      status: 'ACTIVE',
      knockedOutDate: null,
      stocks: [
        {
          id: crypto.randomUUID(),
          ticker: 'NVDA',
          name: 'NVIDIA Corp.',
          initialPrice: 130.0,
          strikePrice: 97.5,
          knockOutPrice: 136.5,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: 'MSFT',
          name: 'Microsoft Corp.',
          initialPrice: 420.0,
          strikePrice: 336.0,
          knockOutPrice: 441.0,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: 'AMZN',
          name: 'Amazon.com Inc.',
          initialPrice: 190.0,
          strikePrice: 152.0,
          knockOutPrice: 199.5,
          manualPrice: null,
        },
      ],
      coupons: note1Coupons,
      notes: 'Monthly autocall observation from Month 1; physical settlement on worst-of at maturity.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      name: 'Semiconductor Basket FCN',
      issuer: 'Julius Baer',
      isin: 'CH1349821104',
      notional: 150000,
      currency: 'USD',
      annualCouponRate: 16.8,
      tradeDate: note2Trade,
      maturityDate: note2Coupons[note2Coupons.length - 1].distributionDate,
      nonCallMonths: 2,
      status: 'ACTIVE',
      knockedOutDate: null,
      stocks: [
        {
          id: crypto.randomUUID(),
          ticker: 'TSM',
          name: 'Taiwan Semiconductor',
          initialPrice: 185.0,
          strikePrice: 148.0,
          knockOutPrice: 194.25,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: 'AVGO',
          name: 'Broadcom Inc.',
          initialPrice: 175.0,
          strikePrice: 140.0,
          knockOutPrice: 183.75,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: 'AMD',
          name: 'Advanced Micro Devices',
          initialPrice: 160.0,
          strikePrice: 128.0,
          knockOutPrice: 168.0,
          manualPrice: null,
        },
      ],
      coupons: note2Coupons,
      notes: 'Higher yield semiconductor basket; 2-month non-call period.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      name: 'Asia Blue-Chip FCN',
      issuer: 'DBS Private Bank',
      isin: 'SG9999021845',
      notional: 100000,
      currency: 'SGD',
      annualCouponRate: 11.4,
      tradeDate: note3Trade,
      maturityDate: note3Coupons[note3Coupons.length - 1].distributionDate,
      nonCallMonths: 1,
      status: 'ACTIVE',
      knockedOutDate: null,
      stocks: [
        {
          id: crypto.randomUUID(),
          ticker: 'D05.SI',
          name: 'DBS Group Holdings',
          initialPrice: 38.0,
          strikePrice: 32.3,
          knockOutPrice: 39.9,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: '0700.HK',
          name: 'Tencent Holdings',
          initialPrice: 410.0,
          strikePrice: 328.0,
          knockOutPrice: 430.5,
          manualPrice: null,
        },
        {
          id: crypto.randomUUID(),
          ticker: '9988.HK',
          name: 'Alibaba Group',
          initialPrice: 95.0,
          strikePrice: 76.0,
          knockOutPrice: 99.75,
          manualPrice: null,
        },
      ],
      coupons: note3Coupons,
      notes: 'SGD-denominated quanto FCN across SGX and HKEX leaders.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export class NotesStore {
  private readonly filePath: string;

  constructor(filePath: string = path.join(process.cwd(), 'data', 'notes.json')) {
    this.filePath = filePath;
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
  }

  async list(): Promise<FixedCouponNote[]> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as FixedCouponNote[];
      }
      if (parsed && Array.isArray(parsed.notes)) {
        return parsed.notes as FixedCouponNote[];
      }
      return [];
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  private async saveAll(notes: FixedCouponNote[]): Promise<void> {
    await this.ensureDir();
    const tmpPath = `${this.filePath}.${crypto.randomUUID()}.tmp`;
    const payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), notes }, null, 2);
    await fs.writeFile(tmpPath, payload, 'utf-8');
    await fs.rename(tmpPath, this.filePath);
  }

  async create(input: Partial<NoteCreateInput>): Promise<FixedCouponNote> {
    const validated = validateNoteCreateInput(input);
    const notes = await this.list();
    const now = new Date().toISOString();
    const created: FixedCouponNote = {
      ...validated,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    notes.unshift(created);
    await this.saveAll(notes);
    return created;
  }

  async update(id: string, patch: NoteUpdateInput): Promise<FixedCouponNote | null> {
    const notes = await this.list();
    const index = notes.findIndex((n) => n.id === id);
    if (index === -1) return null;

    const existing = notes[index];
    const merged: Partial<NoteCreateInput> = {
      ...existing,
      ...patch,
    };
    const validated = validateNoteCreateInput(merged);
    const updated: FixedCouponNote = {
      ...validated,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    notes[index] = updated;
    await this.saveAll(notes);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const notes = await this.list();
    const next = notes.filter((n) => n.id !== id);
    if (next.length === notes.length) return false;
    await this.saveAll(next);
    return true;
  }

  async seed(todayIso?: string): Promise<FixedCouponNote[]> {
    const existing = await this.list();
    const samples = createSampleNotes(todayIso);
    const merged = [...samples, ...existing];
    await this.saveAll(merged);
    return merged;
  }

  async importNotes(rawNotes: Partial<NoteCreateInput>[], replace: boolean = false): Promise<FixedCouponNote[]> {
    if (!Array.isArray(rawNotes) || rawNotes.length === 0) {
      throw new ValidationError('Import payload must contain a non-empty array of notes.');
    }
    const now = new Date().toISOString();
    const validatedNotes: FixedCouponNote[] = rawNotes.map((raw) => ({
      ...validateNoteCreateInput(raw),
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    }));

    const existing = replace ? [] : await this.list();
    const merged = [...validatedNotes, ...existing];
    await this.saveAll(merged);
    return merged;
  }
}
