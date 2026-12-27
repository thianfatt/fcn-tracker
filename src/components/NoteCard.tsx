import { useState } from 'react';
import type { FixedCouponNote, NoteEvaluation, StockEvaluation } from '../../shared/types.ts';
import {
  diffIsoDays,
  formatCurrency,
  formatNumber,
  formatSignedPercent,
  getCouponAmount,
} from '../../shared/fcnCalculations.ts';
import { StockGaugeBar } from './StockGaugeBar.tsx';
import { Icon } from './Icon.tsx';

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
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<string>('');

  function renderNoteBadge() {
    if (note.status === 'KNOCKED_OUT') {
      return (
        <span className="md-badge md-badge-tertiary">
          <Icon name="verified" size={18} />
          Knocked Out{note.knockedOutDate ? ` · ${note.knockedOutDate}` : ''}
        </span>
      );
    }
    if (note.status === 'MATURED') {
      return <span className="md-badge md-badge-neutral">Matured</span>;
    }
    if (basketStatus === 'BELOW_STRIKE') {
      return (
        <span className="md-badge md-badge-error">
          <Icon name="warning" size={18} />
          Below Strike ({evaluation.belowStrikeCount}/{stockEvaluations.length})
        </span>
      );
    }
    if (basketStatus === 'ALL_ABOVE_KO') {
      return (
        <span className="md-badge md-badge-tertiary">
          <Icon name="check_circle" size={18} />
          Autocall Ready (All ≥ KO)
        </span>
      );
    }
    if (basketStatus === 'ON_TRACK') {
      return <span className="md-badge md-badge-secondary">On Track</span>;
    }
    return <span className="md-badge md-badge-neutral">Awaiting Quotes</span>;
  }

  function renderStockStatusBadge(status: StockEvaluation['status']) {
    if (status === 'ABOVE_KO') {
      return <span className="md-badge md-badge-tertiary">Above KO</span>;
    }
    if (status === 'IN_RANGE') {
      return <span className="md-badge md-badge-secondary">In Range</span>;
    }
    if (status === 'BELOW_STRIKE') {
      return <span className="md-badge md-badge-error">Below Strike</span>;
    }
    return <span className="md-badge md-badge-neutral">No Price</span>;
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

  function renderPriceControl(ev: StockEvaluation) {
    const { stock, quote, effectivePrice, priceSource } = ev;
    const isEditing = editingStockId === stock.id;

    if (isEditing) {
      return (
        <div className="md-inline-price-editor">
          <input
            type="number"
            step="any"
            min="0"
            className="md-inline-price-input tabular-nums"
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
            className="md-icon-btn is-tonal"
            title="Save manual price"
            aria-label={`Save manual price for ${stock.ticker}`}
            onClick={() => commitManualPrice(stock.id)}
          >
            <Icon name="check" size={20} />
          </button>
          {stock.manualPrice != null && (
            <button
              type="button"
              className="md-icon-btn"
              title="Clear manual override and use live quote"
              aria-label={`Clear manual price for ${stock.ticker}`}
              onClick={() => {
                onSetManualPrice(note, stock.id, null);
                setEditingStockId(null);
              }}
            >
              <Icon name="restart_alt" size={20} />
            </button>
          )}
          <button
            type="button"
            className="md-icon-btn"
            title="Cancel"
            aria-label="Cancel price edit"
            onClick={() => setEditingStockId(null)}
          >
            <Icon name="close" size={20} />
          </button>
        </div>
      );
    }

    return (
      <div className="md-price-display">
        <div className="md-price-stack">
          {effectivePrice !== null ? (
            <>
              <span className="md-title-small tabular-nums">{formatNumber(effectivePrice)}</span>
              {priceSource === 'MANUAL' ? (
                <span className="md-badge md-badge-primary">Manual</span>
              ) : (
                quote?.changePercent != null && (
                  <span
                    className={`md-label-small tabular-nums ${
                      quote.changePercent >= 0 ? 'md-text-positive' : 'md-text-negative'
                    }`}
                  >
                    {formatSignedPercent(quote.changePercent, 2)}
                  </span>
                )
              )}
            </>
          ) : (
            <span
              className="md-body-small md-text-muted"
              title={quote?.error || 'Live price unavailable'}
            >
              Unavailable
            </span>
          )}
        </div>
        <button
          type="button"
          className="md-icon-btn"
          title="Set or override manual price"
          aria-label={`Set manual price for ${stock.ticker}`}
          onClick={() => startEditPrice(stock.id, effectivePrice)}
        >
          <Icon name="edit" size={18} />
        </button>
      </div>
    );
  }

  return (
    <>
      <article
        className={`md-card-outlined md-note-card${note.status !== 'ACTIVE' ? ' is-closed' : ''}`}
        data-note-id={note.id}
      >
        {/* Header */}
        <div className="md-note-header">
          <div className="md-note-title-col">
            <div className="md-note-title-row">
              <h2 className="md-title-medium md-note-name">{note.name}</h2>
              {renderNoteBadge()}
              {dueTodayCoupons.length > 0 && note.status === 'ACTIVE' && (
                <span className="md-badge md-badge-primary">Coupon Due Today</span>
              )}
            </div>
            <div className="md-body-small md-note-meta">
              {note.issuer && <span>{note.issuer}</span>}
              {note.issuer && note.isin && <span aria-hidden="true">·</span>}
              {note.isin && <span className="tabular-nums">{note.isin}</span>}
              {(note.issuer || note.isin) && <span aria-hidden="true">·</span>}
              <span className="tabular-nums">
                {note.tradeDate} → {note.maturityDate}
              </span>
              <span aria-hidden="true">·</span>
              <span>NC{note.nonCallMonths}M</span>
            </div>
          </div>

          <div className="md-note-right-col">
            <div className="md-note-kpis">
              <div className="md-note-kpi-item">
                <span className="md-label-small md-note-kpi-label">Notional</span>
                <span className="md-title-small md-note-kpi-val tabular-nums">
                  {formatCurrency(note.notional, note.currency)}
                </span>
              </div>
              <div className="md-note-kpi-item">
                <span className="md-label-small md-note-kpi-label">Coupon p.a.</span>
                <span className="md-title-small md-note-kpi-val tabular-nums">
                  {note.annualCouponRate.toFixed(2)}%
                </span>
              </div>
              <div className="md-note-kpi-item">
                <span className="md-label-small md-note-kpi-label">Monthly</span>
                <span className="md-title-small md-note-kpi-val tabular-nums">
                  {formatCurrency(monthlyCouponAmount, note.currency)}
                </span>
              </div>
            </div>

            <div className="md-note-actions">
              {note.status === 'ACTIVE' ? (
                <button
                  type="button"
                  className="md-btn md-btn-tonal has-leading-icon"
                  title="Mark this note as Knocked Out (stops future coupon notifications)"
                  onClick={() => onUpdateNoteStatus(note, 'KNOCKED_OUT')}
                >
                  <Icon name="verified" size={18} />
                  Mark KO
                </button>
              ) : (
                <button
                  type="button"
                  className="md-btn md-btn-outlined has-leading-icon"
                  title="Reactivate note"
                  onClick={() => onUpdateNoteStatus(note, 'ACTIVE')}
                >
                  <Icon name="restart_alt" size={18} />
                  Reactivate
                </button>
              )}

              <button
                type="button"
                className="md-icon-btn"
                aria-label={`Edit ${note.name}`}
                title="Edit note"
                onClick={() => onEdit(note)}
              >
                <Icon name="edit" size={20} />
              </button>

              <button
                type="button"
                className="md-icon-btn is-danger"
                aria-label={`Delete ${note.name}`}
                title="Delete note"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Icon name="delete" size={20} />
              </button>
            </div>
          </div>
        </div>

        {/* Underlying Stocks — Desktop Data Table (>= 840px) */}
        <div className="md-stocks-desktop">
          <table className="md-stocks-table">
            <thead>
              <tr>
                <th className="md-label-medium">Underlying Stock</th>
                <th className="md-label-medium is-num">Market Price</th>
                <th className="md-label-medium is-num">Strike</th>
                <th className="md-label-medium is-num">Knock-Out</th>
                <th className="md-label-medium">Barrier Position</th>
                <th className="md-label-medium is-num">vs Strike</th>
                <th className="md-label-medium is-num">vs KO</th>
                <th className="md-label-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {stockEvaluations.map((ev) => {
                const { stock, quote, status } = ev;
                const displayName = stock.name || quote?.shortName || '';

                return (
                  <tr key={stock.id}>
                    <td>
                      <div className="md-ticker-block">
                        <div className="md-ticker-row">
                          <span className="md-title-small tabular-nums">{stock.ticker}</span>
                          {ev.isWorstOf && stockEvaluations.length > 1 && (
                            <span
                              className={`md-badge ${
                                status === 'BELOW_STRIKE' ? 'md-badge-error' : 'md-badge-neutral'
                              }`}
                            >
                              Worst-Of
                            </span>
                          )}
                        </div>
                        {displayName && (
                          <span className="md-body-small md-ticker-name">{displayName}</span>
                        )}
                      </div>
                    </td>

                    <td className="is-num">{renderPriceControl(ev)}</td>

                    <td className="is-num md-body-medium tabular-nums">
                      {formatNumber(stock.strikePrice)}
                    </td>
                    <td className="is-num md-body-medium tabular-nums">
                      {formatNumber(stock.knockOutPrice)}
                    </td>

                    <td className="md-gauge-cell">
                      <StockGaugeBar evaluation={ev} />
                    </td>

                    <td className="is-num md-body-medium tabular-nums">
                      {ev.pctToStrike != null ? (
                        <span
                          className={
                            ev.pctToStrike < 0 ? 'md-text-negative' : 'md-text-positive'
                          }
                        >
                          {formatSignedPercent(ev.pctToStrike, 1)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="is-num md-body-medium tabular-nums">
                      {ev.pctToKnockOut != null ? (
                        <span className={ev.pctToKnockOut >= 0 ? 'md-text-positive' : ''}>
                          {formatSignedPercent(ev.pctToKnockOut, 1)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td>{renderStockStatusBadge(status)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Underlying Stocks — Mobile / Tablet Stacked List (< 840px) */}
        <div className="md-stocks-mobile">
          {stockEvaluations.map((ev) => {
            const { stock, quote, status } = ev;
            const displayName = stock.name || quote?.shortName || '';

            return (
              <div key={stock.id} className="md-stock-mobile-item">
                <div className="md-stock-mobile-top">
                  <div className="md-ticker-block">
                    <div className="md-ticker-row">
                      <span className="md-title-medium tabular-nums">{stock.ticker}</span>
                      {ev.isWorstOf && stockEvaluations.length > 1 && (
                        <span
                          className={`md-badge ${
                            status === 'BELOW_STRIKE' ? 'md-badge-error' : 'md-badge-neutral'
                          }`}
                        >
                          Worst-Of
                        </span>
                      )}
                      {renderStockStatusBadge(status)}
                    </div>
                    {displayName && (
                      <span className="md-body-small md-ticker-name">{displayName}</span>
                    )}
                  </div>
                  {renderPriceControl(ev)}
                </div>

                <StockGaugeBar evaluation={ev} />

                <div className="md-stock-mobile-metrics">
                  <div className="md-stock-metric-box">
                    <span className="md-label-small md-text-muted">Strike / vs Strike</span>
                    <span className="md-body-medium tabular-nums">
                      {formatNumber(stock.strikePrice)}{' '}
                      {ev.pctToStrike != null && (
                        <span
                          className={
                            ev.pctToStrike < 0 ? 'md-text-negative' : 'md-text-positive'
                          }
                        >
                          ({formatSignedPercent(ev.pctToStrike, 1)})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="md-stock-metric-box">
                    <span className="md-label-small md-text-muted">Knock-Out / vs KO</span>
                    <span className="md-body-medium tabular-nums">
                      {formatNumber(stock.knockOutPrice)}{' '}
                      {ev.pctToKnockOut != null && (
                        <span className={ev.pctToKnockOut >= 0 ? 'md-text-positive' : ''}>
                          ({formatSignedPercent(ev.pctToKnockOut, 1)})
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer & Expandable 12-Month Coupon Schedule */}
        <div className="md-note-footer">
          <div className="md-note-footer-info md-body-small">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Icon name="calendar_month" size={18} />
              <strong className="tabular-nums">
                {paidCount}/{totalCouponCount}
              </strong>{' '}
              coupons paid
            </span>

            {note.status === 'ACTIVE' && nextCoupon && daysUntilNextCoupon !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Next:{' '}
                  <strong className="tabular-nums">{nextCoupon.distributionDate}</strong> (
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
                <span aria-hidden="true">·</span>
                <span>{note.notes}</span>
              </>
            )}
          </div>

          <button
            type="button"
            className="md-btn md-btn-text"
            onClick={() => setCouponsExpanded((v) => !v)}
            aria-expanded={couponsExpanded}
          >
            {couponsExpanded ? 'Hide' : 'Show'} 12-Month Schedule
            <Icon name={couponsExpanded ? 'expand_less' : 'expand_more'} size={18} />
          </button>
        </div>

        {couponsExpanded && (
          <div className="md-coupon-drawer">
            <div className="md-coupon-grid">
              {note.coupons.map((coupon) => {
                const days = diffIsoDays(todayIso, coupon.distributionDate);
                const isDueToday = !coupon.paid && note.status === 'ACTIVE' && days === 0;
                const isOverdue = !coupon.paid && note.status === 'ACTIVE' && days < 0;
                const amount = getCouponAmount(note, coupon);

                return (
                  <div
                    key={`${coupon.monthIndex}:${coupon.distributionDate}`}
                    className={`md-coupon-tile${
                      coupon.paid
                        ? ' is-paid'
                        : isDueToday
                          ? ' is-due-today'
                          : isOverdue
                            ? ' is-overdue'
                            : ''
                    }`}
                  >
                    <div className="md-coupon-tile-row">
                      <span className="md-label-medium">Month {coupon.monthIndex}</span>
                      {isDueToday && <span className="md-badge md-badge-primary">Due Today</span>}
                      {isOverdue && <span className="md-badge md-badge-error">Overdue</span>}
                      {coupon.paid && <span className="md-badge md-badge-tertiary">Paid</span>}
                    </div>
                    <div className="md-title-small tabular-nums">{coupon.distributionDate}</div>
                    {coupon.observationDate && (
                      <div className="md-body-small md-text-muted tabular-nums">
                        Obs {coupon.observationDate}
                      </div>
                    )}
                    <div className="md-coupon-tile-row" style={{ marginTop: 4 }}>
                      <span className="md-label-large tabular-nums">
                        {formatCurrency(amount, note.currency)}
                      </span>
                      <button
                        type="button"
                        className={`md-btn ${
                          coupon.paid ? 'md-btn-tonal' : 'md-btn-outlined'
                        } has-leading-icon`}
                        onClick={() =>
                          onToggleCouponPaid(note.id, coupon.distributionDate, !coupon.paid)
                        }
                      >
                        <Icon name={coupon.paid ? 'check' : 'task_alt'} size={18} />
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

      {/* M3 Delete Confirmation Dialog */}
      {confirmDeleteOpen && (
        <div
          className="md-scrim"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`delete-title-${note.id}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmDeleteOpen(false);
          }}
        >
          <div className="md-confirm-dialog">
            <div className="md-confirm-icon">
              <Icon name="delete_forever" size={24} />
            </div>
            <h3
              id={`delete-title-${note.id}`}
              className="md-headline-small"
              style={{ margin: 0, textAlign: 'center' }}
            >
              Delete Fixed Coupon Note?
            </h3>
            <p className="md-body-medium md-text-muted" style={{ margin: 0, textAlign: 'center' }}>
              Remove “{note.name}” and its coupon schedule from your portfolio? This action cannot
              be undone.
            </p>
            <div className="md-confirm-actions">
              <button
                type="button"
                className="md-btn md-btn-text"
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="md-btn md-btn-destructive"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  onDelete(note.id);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
