import { useMemo, useState } from 'react';
import { Calendar, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  CouponScheduleItem,
  Currency,
  FixedCouponNote,
  NoteCreateInput,
} from '../../shared/types.ts';
import {
  addMonthsClamped,
  computeMonthlyCouponAmount,
  formatCurrency,
  generateMonthlyCoupons,
  getLocalTodayIso,
} from '../../shared/fcnCalculations.ts';
import { fetchQuotes } from '../api/client.ts';

interface NoteFormModalProps {
  initialNote?: FixedCouponNote | null;
  onClose: () => void;
  onSave: (input: NoteCreateInput, existingId?: string) => Promise<void>;
}

interface StockDraft {
  id: string;
  ticker: string;
  name: string;
  initialPrice: string;
  strikePrice: string;
  knockOutPrice: string;
  manualPrice: number | null;
}

const CURRENCIES: Currency[] = ['USD', 'SGD', 'HKD', 'EUR', 'GBP', 'AUD', 'JPY'];

function makeEmptyStock(): StockDraft {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `stk-${Date.now()}-${Math.random()}`,
    ticker: '',
    name: '',
    initialPrice: '',
    strikePrice: '',
    knockOutPrice: '',
    manualPrice: null,
  };
}

export function NoteFormModal({ initialNote, onClose, onSave }: NoteFormModalProps) {
  const today = getLocalTodayIso();
  const defaultFirstCoupon = addMonthsClamped(today, 1);

  const [name, setName] = useState(initialNote?.name ?? '');
  const [issuer, setIssuer] = useState(initialNote?.issuer ?? '');
  const [isin, setIsin] = useState(initialNote?.isin ?? '');
  const [currency, setCurrency] = useState<Currency>(initialNote?.currency ?? 'USD');
  const [notional, setNotional] = useState(
    initialNote ? String(initialNote.notional) : '100000'
  );
  const [annualCouponRate, setAnnualCouponRate] = useState(
    initialNote ? String(initialNote.annualCouponRate) : '12.0'
  );
  const [tradeDate, setTradeDate] = useState(initialNote?.tradeDate ?? today);
  const [nonCallMonths, setNonCallMonths] = useState(
    initialNote ? String(initialNote.nonCallMonths) : '1'
  );
  const [notesMemo, setNotesMemo] = useState(initialNote?.notes ?? '');

  const [stocks, setStocks] = useState<StockDraft[]>(() => {
    if (initialNote && initialNote.stocks.length > 0) {
      return initialNote.stocks.map((s) => ({
        id: s.id,
        ticker: s.ticker,
        name: s.name ?? '',
        initialPrice: s.initialPrice != null ? String(s.initialPrice) : '',
        strikePrice: String(s.strikePrice),
        knockOutPrice: String(s.knockOutPrice),
        manualPrice: s.manualPrice ?? null,
      }));
    }
    return [makeEmptyStock(), makeEmptyStock()];
  });

  const [firstCouponDate, setFirstCouponDate] = useState(
    initialNote?.coupons?.[0]?.distributionDate ?? defaultFirstCoupon
  );
  const [coupons, setCoupons] = useState<CouponScheduleItem[]>(() => {
    if (initialNote && initialNote.coupons.length > 0) {
      return initialNote.coupons.map((c) => ({ ...c }));
    }
    return generateMonthlyCoupons(defaultFirstCoupon, 12);
  });

  const [lookupBusyId, setLookupBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const estimatedMonthly = useMemo(() => {
    const n = Number(notional);
    const r = Number(annualCouponRate);
    return computeMonthlyCouponAmount(n, r);
  }, [notional, annualCouponRate]);

  function handleGenerate12Dates() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstCouponDate)) {
      setError('Please pick a valid first coupon distribution date.');
      return;
    }
    setError(null);
    const next = generateMonthlyCoupons(firstCouponDate, 12);
    // Preserve paid flags if editing an existing note with same month index
    setCoupons((prev) =>
      next.map((item, idx) => ({
        ...item,
        paid: prev[idx]?.paid ?? false,
        paidAt: prev[idx]?.paidAt ?? null,
      }))
    );
  }

  function updateStock(id: string, patch: Partial<StockDraft>) {
    setStocks((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  async function handleLookupTicker(stock: StockDraft) {
    const symbol = stock.ticker.trim().toUpperCase();
    if (!symbol) return;
    setLookupBusyId(stock.id);
    setError(null);
    try {
      const { quotes } = await fetchQuotes([symbol], true);
      const q = quotes[symbol];
      if (!q || q.price == null) {
        setError(q?.error || `Could not fetch quote for ${symbol}. You can still enter levels manually.`);
      } else {
        const price = q.price;
        updateStock(stock.id, {
          ticker: symbol,
          name: stock.name || q.shortName || '',
          initialPrice: stock.initialPrice || price.toFixed(2),
          strikePrice: stock.strikePrice || (price * 0.8).toFixed(2),
          knockOutPrice: stock.knockOutPrice || (price * 1.05).toFixed(2),
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ticker lookup failed.');
    } finally {
      setLookupBusyId(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedStocks = stocks.filter((s) => s.ticker.trim().length > 0);
    if (trimmedStocks.length === 0) {
      setError('Add at least one underlying stock with a ticker symbol.');
      return;
    }

    const sortedCoupons = [...coupons]
      .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.distributionDate))
      .sort((a, b) => a.distributionDate.localeCompare(b.distributionDate))
      .map((c, idx) => ({ ...c, monthIndex: idx + 1 }));

    if (sortedCoupons.length === 0) {
      setError('Please generate or enter at least one coupon distribution date.');
      return;
    }

    const payload: NoteCreateInput = {
      name: name.trim(),
      issuer: issuer.trim() || undefined,
      isin: isin.trim().toUpperCase() || undefined,
      notional: Number(notional),
      currency,
      annualCouponRate: Number(annualCouponRate),
      tradeDate,
      maturityDate: sortedCoupons[sortedCoupons.length - 1].distributionDate,
      nonCallMonths: Number(nonCallMonths) || 0,
      status: initialNote?.status ?? 'ACTIVE',
      knockedOutDate: initialNote?.knockedOutDate ?? null,
      stocks: trimmedStocks.map((s) => ({
        id: s.id,
        ticker: s.ticker.trim().toUpperCase(),
        name: s.name.trim() || undefined,
        initialPrice: s.initialPrice.trim() ? Number(s.initialPrice) : null,
        strikePrice: Number(s.strikePrice),
        knockOutPrice: Number(s.knockOutPrice),
        manualPrice: s.manualPrice,
      })),
      coupons: sortedCoupons,
      notes: notesMemo.trim() || undefined,
    };

    setSubmitting(true);
    try {
      await onSave(payload, initialNote?.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save Fixed Coupon Note.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="modal-dialog" onSubmit={handleSubmit} id="note-form">
        <div className="modal-header">
          <h2 className="modal-title" id="note-modal-title">
            {initialNote ? 'Edit Fixed Coupon Note' : 'New Fixed Coupon Note'}
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close modal"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="form-error">{error}</div>}

          {/* Note Terms */}
          <section className="form-section">
            <h3 className="form-section-title">Note Details</h3>
            <div className="form-grid">
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="field-name">Note Name *</label>
                <input
                  id="field-name"
                  type="text"
                  required
                  placeholder="e.g. US Mega-Cap Tech FCN"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="field-issuer">Issuer / Bank</label>
                <input
                  id="field-issuer"
                  type="text"
                  placeholder="e.g. UBS, DBS, Julius Baer"
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="field-currency">Currency *</label>
                <select
                  id="field-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="field-notional">Notional Principal *</label>
                <input
                  id="field-notional"
                  type="number"
                  step="any"
                  min="1"
                  required
                  className="mono"
                  value={notional}
                  onChange={(e) => setNotional(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="field-rate">
                  Annual Coupon Rate (%)*{' '}
                  <span className="mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                    ({formatCurrency(estimatedMonthly, currency)}/mo)
                  </span>
                </label>
                <input
                  id="field-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  max="200"
                  required
                  className="mono"
                  value={annualCouponRate}
                  onChange={(e) => setAnnualCouponRate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="field-trade-date">Trade / Issue Date *</label>
                <input
                  id="field-trade-date"
                  type="date"
                  required
                  className="mono"
                  value={tradeDate}
                  onChange={(e) => setTradeDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="field-noncall">Non-Call Period (Months)</label>
                <input
                  id="field-noncall"
                  type="number"
                  min="0"
                  max="12"
                  className="mono"
                  value={nonCallMonths}
                  onChange={(e) => setNonCallMonths(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="field-isin">ISIN / Reference ID</label>
                <input
                  id="field-isin"
                  type="text"
                  className="mono"
                  placeholder="Optional"
                  value={isin}
                  onChange={(e) => setIsin(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* Underlying Basket */}
          <section className="form-section">
            <div className="form-section-header">
              <h3 className="form-section-title">
                Underlying Stock Basket (Yahoo Finance Tickers)
              </h3>
              <button
                type="button"
                id="btn-add-stock-row"
                className="btn btn-sm"
                onClick={() => setStocks((prev) => [...prev, makeEmptyStock()])}
              >
                <Plus size={13} />
                Add Stock
              </button>
            </div>

            {stocks.map((stock, idx) => (
              <div key={stock.id} className="stock-editor-row">
                <div className="field">
                  <label>Ticker #{idx + 1} *</label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <input
                      type="text"
                      required
                      className="mono"
                      placeholder="NVDA / 0700.HK"
                      title="Yahoo Finance symbol, e.g. NVDA, 0700.HK, D05.SI"
                      value={stock.ticker}
                      onChange={(e) =>
                        updateStock(stock.id, { ticker: e.target.value.toUpperCase() })
                      }
                      style={{ flex: 1, minWidth: 0, fontSize: 12 }}
                    />
                    <button
                      type="button"
                      className="btn btn-icon"
                      title="Lookup price on Yahoo Finance and pre-fill 80% Strike / 105% KO"
                      disabled={!stock.ticker.trim() || lookupBusyId === stock.id}
                      onClick={() => void handleLookupTicker(stock)}
                    >
                      <Search size={14} />
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label>Company Name</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={stock.name}
                    onChange={(e) => updateStock(stock.id, { name: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Initial Price</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="mono"
                    placeholder="Optional"
                    value={stock.initialPrice}
                    onChange={(e) => updateStock(stock.id, { initialPrice: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Strike Price *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    required
                    className="mono"
                    placeholder="95.00"
                    value={stock.strikePrice}
                    onChange={(e) => updateStock(stock.id, { strikePrice: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Knock-Out Price *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    required
                    className="mono"
                    placeholder="135.00"
                    value={stock.knockOutPrice}
                    onChange={(e) => updateStock(stock.id, { knockOutPrice: e.target.value })}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-icon btn-danger-ghost"
                  aria-label={`Remove stock #${idx + 1}`}
                  disabled={stocks.length <= 1}
                  onClick={() =>
                    setStocks((prev) => prev.filter((item) => item.id !== stock.id))
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </section>

          {/* 12-Month Fixed Coupon Distribution Dates */}
          <section className="form-section">
            <div className="form-section-header" style={{ flexWrap: 'wrap' }}>
              <h3 className="form-section-title">12-Month Coupon Distribution Dates</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  id="field-first-coupon-date"
                  type="date"
                  className="mono"
                  value={firstCouponDate}
                  onChange={(e) => setFirstCouponDate(e.target.value)}
                  style={{
                    height: 30,
                    padding: '0 8px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <button
                  type="button"
                  id="btn-generate-coupons"
                  className="btn btn-sm"
                  onClick={handleGenerate12Dates}
                >
                  <Calendar size={12} />
                  Generate 12 Monthly Dates
                </button>
              </div>
            </div>

            <div className="coupon-editor-grid">
              {coupons.map((coupon, idx) => (
                <div key={idx} className="coupon-editor-cell">
                  <label
                    htmlFor={`coupon-date-${idx}`}
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>Month {idx + 1}</span>
                    {coupon.paid && <span style={{ color: 'var(--ko-text)' }}>Paid</span>}
                  </label>
                  <input
                    id={`coupon-date-${idx}`}
                    type="date"
                    required
                    className="mono"
                    value={coupon.distributionDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCoupons((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, distributionDate: val } : c))
                      );
                    }}
                    style={{
                      height: 32,
                      padding: '0 8px',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 5,
                      background: '#fff',
                      fontSize: 12,
                    }}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="form-section">
            <div className="field">
              <label htmlFor="field-memo">Memo / Term Sheet Notes</label>
              <textarea
                id="field-memo"
                rows={2}
                placeholder="Optional notes on observation dates, memory features, or settlement terms..."
                value={notesMemo}
                onChange={(e) => setNotesMemo(e.target.value)}
              />
            </div>
          </section>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Notifications automatically alert on each unpaid distribution date.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              id="btn-save-note"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Saving...' : initialNote ? 'Save Changes' : 'Create FCN'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
