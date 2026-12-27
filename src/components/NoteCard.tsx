import { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { FixedCouponNote, NoteEvaluation } from '../../shared/types.ts';
import {
  diffIsoDays,
  formatCurrency,
  formatNumber,
  formatSignedPercent,
  getCouponAmount,
} from '../../shared/fcnCalculations.ts';
import { StockGaugeBar } from './StockGaugeBar.tsx';

interface NoteCardProps {
  evaluation: NoteEvaluation;
  todayIso: string;
  onEdit: (note: FixedCouponNote) => void;
  onDelete: (noteId: string) => void;
  onToggleCouponPaid: (noteId: string, distributionDate: string, nextPaid: boolean) => void;
  onUpdateNoteStatus: (note: FixedCouponNote, nextStatus: FixedCouponNote['status']) => void;
  onSetManualPrice: (note: FixedCouponNote, stockId: string, manualPrice: number | null) => void;
}

export function NoteCard({
  evaluation,
  todayIso,
  onEdit,
  onDelete,
  onToggleCouponPaid,
  onUpdateNoteStatus,
  onSetManualPrice,
}: NoteCardProps) {
  const {
    note,
    stockEvaluations,
    basketStatus,
    monthlyCouponAmount,
    paidCount,
    totalCouponCount,
    nextCoupon,
    daysUntilNextCoupon,
    dueTodayCoupons,
    overdueCoupons,
  } = evaluation;

  const [couponsExpanded, setCouponsExpanded] = useState(
    dueTodayCoupons.length > 0 || overdueCoupons.length > 0
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<string>('');

  function renderNoteBadge() {
    if (note.status === 'KNOCKED_OUT') {
      return (
        <span className="badge badge-ko">
          <Award size={12} />
          Knocked Out{note.knockedOutDate ? ` · ${note.knockedOutDate}` : ''}
        </span>
      );
    }
    if (note.status === 'MATURED') {
      return <span className="badge badge-neutral">Matured</span>;
    }
    if (basketStatus === 'BELOW_STRIKE') {
      return (
        <span className="badge badge-strike">
          <AlertTriangle size={12} />
          Below Strike ({evaluation.belowStrikeCount}/{stockEvaluations.length})
        </span>
      );
    }
    if (basketStatus === 'ALL_ABOVE_KO') {
      return (
        <span className="badge badge-ko">
          <CheckCircle2 size={12} />
          Autocall Ready (All ≥ KO)
        </span>
      );
    }
    if (basketStatus === 'ON_TRACK') {
      return <span className="badge badge-range">On Track</span>;
    }
    return <span className="badge badge-neutral">Awaiting Quotes</span>;
  }

  function startEditPrice(stockId: string, currentPrice: number | null) {
    setEditingStockId(stockId);
    setManualDraft(currentPrice != null ? String(currentPrice) : '');
  }

  function commitManualPrice(stockId: string) {
    const trimmed = manualDraft.trim();
    if (!trimmed) {
      onSetManualPrice(note, stockId, null);
    } else {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) {
        onSetManualPrice(note, stockId, parsed);
      }
    }
    setEditingStockId(null);
  }

  return (
    <article
      className={`note-card ${note.status !== 'ACTIVE' ? 'note-closed' : ''}`}
      data-note-id={note.id}
    >
      <div className="note-card-header">
        <div className="note-title-block">
          <div className="note-title-row">
            <h2 className="note-name">{note.name}</h2>
            {renderNoteBadge()}
            {dueTodayCoupons.length > 0 && note.status === 'ACTIVE' && (
              <span className="badge badge-warn">Coupon Due Today</span>
            )}
          </div>
          <div className="note-meta-line">
            {note.issuer && <span>{note.issuer}</span>}
            {note.issuer && note.isin && <span className="meta-sep">·</span>}
            {note.isin && <span className="mono">{note.isin}</span>}
            {(note.issuer || note.isin) && <span className="meta-sep">·</span>}
            <span className="mono">
              {note.tradeDate} → {note.maturityDate}
            </span>
            <span className="meta-sep">·</span>
            <span>NC{note.nonCallMonths}M</span>
          </div>
        </div>

        <div className="note-metrics-actions">
          <div className="note-kpi-inline">
            <div className="kpi-item">
              <span className="kpi-label">Notional</span>
              <span className="kpi-val mono">{formatCurrency(note.notional, note.currency)}</span>
            </div>
            <div className="kpi-item">
              <span className="kpi-label">Coupon p.a.</span>
              <span className="kpi-val mono">{note.annualCouponRate.toFixed(2)}%</span>
            </div>
            <div className="kpi-item">
              <span className="kpi-label">Monthly</span>
              <span className="kpi-val mono">
                {formatCurrency(monthlyCouponAmount, note.currency)}
              </span>
            </div>
          </div>

          <div className="note-actions">
            {note.status === 'ACTIVE' ? (
              <button
                type="button"
                className="btn btn-sm"
                title="Mark this note as Knocked Out (stops future coupon notifications)"
                onClick={() => onUpdateNoteStatus(note, 'KNOCKED_OUT')}
              >
                <Award size={13} />
                Mark KO
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                title="Reactivate note"
                onClick={() => onUpdateNoteStatus(note, 'ACTIVE')}
              >
                <RotateCcw size={13} />
                Reactivate
              </button>
            )}
            <button
              type="button"
              className="btn btn-icon btn-sm btn-ghost"
              aria-label={`Edit ${note.name}`}
              title="Edit note"
              onClick={() => onEdit(note)}
            >
              <Edit3 size={14} />
            </button>
            {confirmDelete ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: 'var(--strike-bar)',
                    borderColor: 'var(--strike-bar)',
                    color: '#fff',
                  }}
                  onClick={() => onDelete(note.id)}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  className="btn btn-icon btn-sm btn-ghost"
                  aria-label="Cancel delete"
                  onClick={() => setConfirmDelete(false)}
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-icon btn-sm btn-danger-ghost"
                aria-label={`Delete ${note.name}`}
                title="Delete note"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Underlying Stocks Table */}
      <div className="stocks-table-wrap">
        <table className="stocks-table">
          <thead>
            <tr>
              <th>Underlying Stock</th>
              <th className="num">Market Price</th>
              <th className="num">Strike</th>
              <th className="num">Knock-Out</th>
              <th>Barrier Position</th>
              <th className="num">vs Strike</th>
              <th className="num">vs KO</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {stockEvaluations.map((ev) => {
              const { stock, quote, effectivePrice, priceSource, status } = ev;
              const isEditing = editingStockId === stock.id;
              const displayName = stock.name || quote?.shortName || '';

              return (
                <tr key={stock.id}>
                  <td>
                    <div className="ticker-cell">
                      <div className="ticker-row">
                        <span className="ticker-symbol mono">{stock.ticker}</span>
                        {ev.isWorstOf && stockEvaluations.length > 1 && (
                          <span
                            className={`worst-tag ${status === 'BELOW_STRIKE' ? 'breached' : ''}`}
                          >
                            Worst-Of
                          </span>
                        )}
                      </div>
                      {displayName && <span className="ticker-name">{displayName}</span>}
                    </div>
                  </td>

                  <td className="num">
                    {isEditing ? (
                      <div className="inline-price-editor">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          className="inline-price-input"
                          value={manualDraft}
                          placeholder="Live"
                          aria-label={`Manual price for ${stock.ticker}`}
                          autoFocus
                          onChange={(e) => setManualDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitManualPrice(stock.id);
                            if (e.key === 'Escape') setEditingStockId(null);
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-icon btn-sm btn-primary"
                          title="Save manual price"
                          onClick={() => commitManualPrice(stock.id)}
                        >
                          <Check size={12} />
                        </button>
                        {stock.manualPrice != null && (
                          <button
                            type="button"
                            className="btn btn-icon btn-sm"
                            title="Clear manual override and use live quote"
                            onClick={() => {
                              onSetManualPrice(note, stock.id, null);
                              setEditingStockId(null);
                            }}
                          >
                            <RotateCcw size={12} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-icon btn-sm btn-ghost"
                          title="Cancel"
                          onClick={() => setEditingStockId(null)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <div className="price-cell">
                        <div>
                          {effectivePrice !== null ? (
                            <>
                              <span className="price-main mono">
                                {formatNumber(effectivePrice)}
                              </span>
                              {priceSource === 'MANUAL' ? (
                                <span className="price-sub">
                                  <span className="manual-tag">Manual</span>
                                </span>
                              ) : (
                                quote?.changePercent != null && (
                                  <span
                                    className={`price-sub mono ${
                                      quote.changePercent >= 0 ? 'change-up' : 'change-down'
                                    }`}
                                  >
                                    {formatSignedPercent(quote.changePercent, 2)}
                                  </span>
                                )
                              )}
                            </>
                          ) : (
                            <span
                              style={{ fontSize: 12, color: 'var(--text-muted)' }}
                              title={quote?.error || 'Live price unavailable'}
                            >
                              Unavailable
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-icon btn-sm btn-ghost"
                          style={{ width: 24, height: 24 }}
                          title="Set or override manual price"
                          aria-label={`Set manual price for ${stock.ticker}`}
                          onClick={() => startEditPrice(stock.id, effectivePrice)}
                        >
                          <Pencil size={11} />
                        </button>
                      </div>
                    )}
                  </td>

                  <td className="num mono">{formatNumber(stock.strikePrice)}</td>
                  <td className="num mono">{formatNumber(stock.knockOutPrice)}</td>

                  <td className="gauge-cell">
                    <StockGaugeBar evaluation={ev} />
                  </td>

                  <td className="num mono">
                    {ev.pctToStrike != null ? (
                      <span className={ev.pctToStrike < 0 ? 'change-down' : 'change-up'}>
                        {formatSignedPercent(ev.pctToStrike, 1)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>

                  <td className="num mono">
                    {ev.pctToKnockOut != null ? (
                      <span className={ev.pctToKnockOut >= 0 ? 'change-up' : ''}>
                        {formatSignedPercent(ev.pctToKnockOut, 1)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>

                  <td>
                    {status === 'ABOVE_KO' && (
                      <span className="badge badge-ko">Above KO</span>
                    )}
                    {status === 'IN_RANGE' && (
                      <span className="badge badge-range">In Range</span>
                    )}
                    {status === 'BELOW_STRIKE' && (
                      <span className="badge badge-strike">Below Strike</span>
                    )}
                    {status === 'UNKNOWN' && (
                      <span className="badge badge-neutral">No Price</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer & Expandable 12-Month Coupon Schedule */}
      <div className="note-footer">
        <div className="note-footer-left">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={14} />
            <strong>
              {paidCount}/{totalCouponCount}
            </strong>{' '}
            coupons paid
          </span>

          {note.status === 'ACTIVE' && nextCoupon && daysUntilNextCoupon !== null && (
            <>
              <span className="meta-sep">·</span>
              <span>
                Next distribution:{' '}
                <strong className="mono">{nextCoupon.distributionDate}</strong> (
                {daysUntilNextCoupon === 0
                  ? 'Today'
                  : daysUntilNextCoupon === 1
                    ? 'Tomorrow'
                    : `in ${daysUntilNextCoupon}d`}
                )
              </span>
            </>
          )}

          {note.notes && (
            <>
              <span className="meta-sep">·</span>
              <span style={{ color: 'var(--text-muted)' }}>{note.notes}</span>
            </>
          )}
        </div>

        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setCouponsExpanded((v) => !v)}
          aria-expanded={couponsExpanded}
        >
          {couponsExpanded ? 'Hide' : 'Show'} 12-Month Schedule
          {couponsExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {couponsExpanded && (
        <div className="coupon-drawer">
          <div className="coupon-grid">
            {note.coupons.map((coupon) => {
              const days = diffIsoDays(todayIso, coupon.distributionDate);
              const isDueToday = !coupon.paid && note.status === 'ACTIVE' && days === 0;
              const isOverdue = !coupon.paid && note.status === 'ACTIVE' && days < 0;
              const amount = getCouponAmount(note, coupon);

              return (
                <div
                  key={`${coupon.monthIndex}:${coupon.distributionDate}`}
                  className={`coupon-tile ${
                    coupon.paid
                      ? 'paid'
                      : isDueToday
                        ? 'due-today'
                        : isOverdue
                          ? 'overdue'
                          : ''
                  }`}
                >
                  <div className="coupon-tile-top">
                    <span className="coupon-month">Month {coupon.monthIndex}</span>
                    {isDueToday && <span className="badge badge-warn">Due Today</span>}
                    {isOverdue && <span className="badge badge-strike">Overdue</span>}
                  </div>
                  <div className="coupon-date mono">{coupon.distributionDate}</div>
                  {coupon.observationDate && (
                    <div
                      className="mono"
                      style={{ fontSize: 11, color: 'var(--text-muted)' }}
                    >
                      Obs {coupon.observationDate}
                    </div>
                  )}
                  <div className="coupon-tile-bottom">
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                      {formatCurrency(amount, note.currency)}
                    </span>
                    <button
                      type="button"
                      className={`coupon-check-btn ${coupon.paid ? 'paid' : ''}`}
                      onClick={() =>
                        onToggleCouponPaid(note.id, coupon.distributionDate, !coupon.paid)
                      }
                    >
                      <Check size={11} />
                      {coupon.paid ? 'Paid' : 'Mark Paid'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
