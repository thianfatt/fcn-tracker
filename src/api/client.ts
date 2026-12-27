import type {
  FixedCouponNote,
  NoteCreateInput,
  NoteUpdateInput,
  StockQuote,
} from '../../shared/types.ts';
import {
  addMonthsClamped,
  computeMonthlyCouponAmount,
  generateMonthlyCoupons,
  getLocalTodayIso,
} from '../../shared/fcnCalculations.ts';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

const LOCAL_NOTES_KEY = 'fcn_tracker_notes_v1';

interface StaticPricesFile {
  updatedAt?: string;
  source?: string;
  quotes?: Record<string, StockQuote>;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fcn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLocalNotes(): FixedCouponNote[] {
  try {
    const raw = localStorage.getItem(LOCAL_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FixedCouponNote[]) : [];
  } catch {
    return [];
  }
}

function writeLocalNotes(notes: FixedCouponNote[]): void {
  localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(notes));
}

function normalizeNoteInput(raw: Partial<NoteCreateInput>): NoteCreateInput {
  const name = String(raw.name ?? '').trim();
  if (!name) throw new Error('Note name is required.');
  const notional = Number(raw.notional);
  if (!Number.isFinite(notional) || notional <= 0) {
    throw new Error('Notional amount must be a positive number.');
  }
  const annualCouponRate = Number(raw.annualCouponRate ?? 0);
  if (!Number.isFinite(annualCouponRate) || annualCouponRate < 0 || annualCouponRate > 200) {
    throw new Error('Annual coupon rate must be between 0% and 200%.');
  }
  if (!Array.isArray(raw.stocks) || raw.stocks.length === 0) {
    throw new Error('At least one underlying stock is required.');
  }
  const stocks = raw.stocks.map((s) => {
    const ticker = String(s.ticker ?? '').trim().toUpperCase();
    const strikePrice = Number(s.strikePrice);
    const knockOutPrice = Number(s.knockOutPrice);
    if (!ticker) throw new Error('Every stock must have a ticker symbol.');
    if (!Number.isFinite(strikePrice) || strikePrice <= 0) {
      throw new Error(`Stock "${ticker}" must have a positive strike price.`);
    }
    if (!Number.isFinite(knockOutPrice) || knockOutPrice < strikePrice) {
      throw new Error(`Stock "${ticker}" knock-out price must be >= strike price.`);
    }
    return {
      id: s.id && String(s.id).trim() ? String(s.id).trim() : makeId(),
      ticker,
      name: s.name ? String(s.name).trim() : undefined,
      initialPrice:
        s.initialPrice != null && Number.isFinite(Number(s.initialPrice)) && Number(s.initialPrice) > 0
          ? Number(s.initialPrice)
          : null,
      strikePrice,
      knockOutPrice,
      manualPrice:
        s.manualPrice != null && Number.isFinite(Number(s.manualPrice)) && Number(s.manualPrice) > 0
          ? Number(s.manualPrice)
          : null,
    };
  });

  if (!Array.isArray(raw.coupons) || raw.coupons.length === 0) {
    throw new Error('At least one coupon distribution date is required.');
  }

  const coupons = raw.coupons
    .map((c, idx) => ({
      monthIndex: idx + 1,
      distributionDate: String(c.distributionDate ?? '').trim(),
      observationDate: c.observationDate ? String(c.observationDate).trim() : undefined,
      amount:
        c.amount != null && Number.isFinite(Number(c.amount)) && Number(c.amount) >= 0
          ? Math.round(Number(c.amount) * 100) / 100
          : null,
      paid: Boolean(c.paid),
      paidAt: c.paid ? (c.paidAt ?? new Date().toISOString()) : null,
    }))
    .sort((a, b) => a.distributionDate.localeCompare(b.distributionDate))
    .map((c, idx) => ({ ...c, monthIndex: idx + 1 }));

  return {
    name,
    issuer: raw.issuer ? String(raw.issuer).trim() : undefined,
    isin: raw.isin ? String(raw.isin).trim().toUpperCase() : undefined,
    notional: Math.round(notional * 100) / 100,
    currency: (raw.currency ?? 'USD') as FixedCouponNote['currency'],
    annualCouponRate: Math.round(annualCouponRate * 1000) / 1000,
    tradeDate: String(raw.tradeDate ?? getLocalTodayIso()),
    maturityDate: String(
      raw.maturityDate ?? coupons[coupons.length - 1].distributionDate
    ),
    nonCallMonths: Number.isInteger(raw.nonCallMonths) ? raw.nonCallMonths! : 1,
    status: raw.status ?? 'ACTIVE',
    knockedOutDate: raw.knockedOutDate ?? null,
    stocks,
    coupons,
    notes: raw.notes ? String(raw.notes).trim() : undefined,
  };
}

function buildStaticSampleNotes(todayIso: string): FixedCouponNote[] {
  const now = new Date().toISOString();
  const firstCoupon = addMonthsClamped(todayIso, -3);
  const trade = addMonthsClamped(firstCoupon, -1);
  const coupons = generateMonthlyCoupons(
    firstCoupon,
    12,
    computeMonthlyCouponAmount(100000, 14.4)
  ).map((c, idx) => (idx < 3 ? { ...c, paid: true, paidAt: `${c.distributionDate}T09:00:00Z` } : c));

  return [
    {
      id: makeId(),
      name: 'Sample US Tech FCN',
      issuer: 'Demo Issuer',
      notional: 100000,
      currency: 'USD',
      annualCouponRate: 14.4,
      tradeDate: trade,
      maturityDate: coupons[coupons.length - 1].distributionDate,
      nonCallMonths: 1,
      status: 'ACTIVE',
      knockedOutDate: null,
      stocks: [
        { id: makeId(), ticker: 'NVDA', name: 'NVIDIA Corporation', initialPrice: 140, strikePrice: 112, knockOutPrice: 147, manualPrice: null },
        { id: makeId(), ticker: 'MSFT', name: 'Microsoft Corp', initialPrice: 450, strikePrice: 360, knockOutPrice: 472.5, manualPrice: null },
        { id: makeId(), ticker: 'GOOGL', name: 'Alphabet Inc.', initialPrice: 280, strikePrice: 224, knockOutPrice: 294, manualPrice: null },
      ],
      coupons,
      notes: 'Demo note stored locally on your device.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export async function fetchNotes(): Promise<FixedCouponNote[]> {
  if (IS_STATIC_MODE) {
    return readLocalNotes();
  }
  const data = await requestJson<{ notes: FixedCouponNote[] }>('/api/notes');
  return data.notes;
}

export async function createNote(input: NoteCreateInput): Promise<FixedCouponNote> {
  if (IS_STATIC_MODE) {
    const validated = normalizeNoteInput(input);
    const now = new Date().toISOString();
    const created: FixedCouponNote = {
      ...validated,
      id: makeId(),
      createdAt: now,
      updatedAt: now,
    };
    const next = [created, ...readLocalNotes()];
    writeLocalNotes(next);
    return created;
  }
  const data = await requestJson<{ note: FixedCouponNote }>('/api/notes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.note;
}

export async function updateNote(id: string, patch: NoteUpdateInput): Promise<FixedCouponNote> {
  if (IS_STATIC_MODE) {
    const notes = readLocalNotes();
    const idx = notes.findIndex((n) => n.id === id);
    if (idx === -1) throw new Error('Note not found.');
    const existing = notes[idx];
    const validated = normalizeNoteInput({ ...existing, ...patch });
    const updated: FixedCouponNote = {
      ...validated,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    notes[idx] = updated;
    writeLocalNotes(notes);
    return updated;
  }
  const data = await requestJson<{ note: FixedCouponNote }>(
    `/api/notes/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
  return data.note;
}

export async function deleteNote(id: string): Promise<void> {
  if (IS_STATIC_MODE) {
    const next = readLocalNotes().filter((n) => n.id !== id);
    writeLocalNotes(next);
    return;
  }
  await requestJson<{ deleted: boolean }>(`/api/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function seedSampleNotes(todayIso: string): Promise<FixedCouponNote[]> {
  if (IS_STATIC_MODE) {
    const samples = buildStaticSampleNotes(todayIso);
    const merged = [...samples, ...readLocalNotes()];
    writeLocalNotes(merged);
    return merged;
  }
  const data = await requestJson<{ notes: FixedCouponNote[] }>('/api/notes/seed', {
    method: 'POST',
    body: JSON.stringify({ todayIso }),
  });
  return data.notes;
}

export async function importNotes(
  notes: Partial<NoteCreateInput>[],
  replace: boolean = false
): Promise<FixedCouponNote[]> {
  if (IS_STATIC_MODE) {
    if (!Array.isArray(notes) || notes.length === 0) {
      throw new Error('Import file must contain a non-empty array of notes.');
    }
    const now = new Date().toISOString();
    const validated: FixedCouponNote[] = notes.map((raw) => ({
      ...normalizeNoteInput(raw),
      id: makeId(),
      createdAt: now,
      updatedAt: now,
    }));
    const existing = replace ? [] : readLocalNotes();
    const merged = [...validated, ...existing];
    writeLocalNotes(merged);
    return merged;
  }
  const data = await requestJson<{ notes: FixedCouponNote[] }>('/api/notes/import', {
    method: 'POST',
    body: JSON.stringify({ notes, replace }),
  });
  return data.notes;
}

export async function fetchQuotes(
  tickers: string[],
  force: boolean = false
): Promise<{ quotes: Record<string, StockQuote>; fetchedAt: string }> {
  const unique = Array.from(
    new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))
  );
  if (unique.length === 0) {
    return { quotes: {}, fetchedAt: new Date().toISOString() };
  }

  if (IS_STATIC_MODE) {
    const base = import.meta.env.BASE_URL || './';
    const url = `${base}prices.json${force ? `?t=${Date.now()}` : ''}`;
    const res = await fetch(url, { cache: force ? 'no-store' : 'default' });
    if (!res.ok) {
      throw new Error(`Could not load daily close prices (${res.status}).`);
    }
    const data = (await res.json()) as StaticPricesFile;
    const allQuotes = data.quotes ?? {};
    const fetchedAt = data.updatedAt ?? new Date().toISOString();

    const filtered: Record<string, StockQuote> = {};
    for (const ticker of unique) {
      if (allQuotes[ticker]) {
        filtered[ticker] = allQuotes[ticker];
      } else {
        filtered[ticker] = {
          ticker,
          price: null,
          previousClose: null,
          change: null,
          changePercent: null,
          fetchedAt,
          error: 'Add ticker to tickers.json for daily close prices, or enter a manual price',
        };
      }
    }
    return { quotes: filtered, fetchedAt };
  }

  const params = new URLSearchParams({ tickers: unique.join(',') });
  if (force) params.set('force', 'true');
  return requestJson<{ quotes: Record<string, StockQuote>; fetchedAt: string }>(
    `/api/quotes?${params.toString()}`
  );
}
