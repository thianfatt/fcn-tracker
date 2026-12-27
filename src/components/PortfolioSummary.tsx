import type { NoteEvaluation } from '../../shared/types.ts';
import { formatCurrency } from '../../shared/fcnCalculations.ts';
import { Icon } from './Icon.tsx';

interface PortfolioSummaryProps {
  evaluations: NoteEvaluation[];
}

function groupTotalsByCurrency(items: Array<{ currency: string; amount: number }>): string[] {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item.currency, (map.get(item.currency) ?? 0) + item.amount);
  }
  return Array.from(map.entries()).map(([currency, total]) => formatCurrency(total, currency));
}

export function PortfolioSummary({ evaluations }: PortfolioSummaryProps) {
  const active = evaluations.filter((e) => e.note.status === 'ACTIVE');

  const notionalTotals = groupTotalsByCurrency(
    active.map((e) => ({ currency: e.note.currency, amount: e.note.notional }))
  );

  const paidTotals = groupTotalsByCurrency(
    evaluations
      .filter((e) => e.paidAmount > 0)
      .map((e) => ({ currency: e.note.currency, amount: e.paidAmount }))
  );

  const belowStrikeNotes = active.filter((e) => e.basketStatus === 'BELOW_STRIKE').length;
  const autocallReadyNotes = active.filter((e) => e.basketStatus === 'ALL_ABOVE_KO').length;
  const onTrackNotes = active.filter((e) => e.basketStatus === 'ON_TRACK').length;

  // Find earliest upcoming unpaid coupon across all active notes
  let soonest: {
    date: string;
    daysUntil: number;
    noteName: string;
    amount: number;
    currency: string;
  } | null = null;

  for (const ev of active) {
    if (ev.nextCoupon && ev.daysUntilNextCoupon !== null) {
      if (!soonest || ev.nextCoupon.distributionDate < soonest.date) {
        const amt =
          ev.nextCoupon.amount != null ? ev.nextCoupon.amount : ev.monthlyCouponAmount;
        soonest = {
          date: ev.nextCoupon.distributionDate,
          daysUntil: ev.daysUntilNextCoupon,
          noteName: ev.note.name,
          amount: amt,
          currency: ev.note.currency,
        };
      }
    }
  }

  return (
    <section className="md-summary-grid" aria-label="Portfolio Summary">
      <div className="md-card-elevated md-kpi-card">
        <div className="md-kpi-header">
          <span className="md-label-medium">Active Notional</span>
          <Icon name="account_balance_wallet" size={20} />
        </div>
        <div className="md-headline-small md-kpi-value tabular-nums">
          {notionalTotals.length > 0 ? notionalTotals[0] : '—'}
        </div>
        <div className="md-body-small md-kpi-sub">
          {notionalTotals.length > 1 && (
            <span className="tabular-nums">+ {notionalTotals.slice(1).join(' · ')}</span>
          )}
          <span>
            {active.length} active note{active.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      <div className="md-card-elevated md-kpi-card">
        <div className="md-kpi-header">
          <span className="md-label-medium">Next Coupon Distribution</span>
          <Icon name="event" size={20} />
        </div>
        <div className="md-headline-small md-kpi-value tabular-nums">
          {soonest ? soonest.date : 'None scheduled'}
        </div>
        <div className="md-body-small md-kpi-sub">
          {soonest ? (
            <>
              <span
                className={
                  soonest.daysUntil === 0
                    ? 'md-badge md-badge-primary'
                    : 'md-badge md-badge-secondary tabular-nums'
                }
              >
                {soonest.daysUntil === 0
                  ? 'Due Today'
                  : soonest.daysUntil === 1
                    ? 'Tomorrow'
                    : `In ${soonest.daysUntil}d`}
              </span>
              <span className="tabular-nums">
                {formatCurrency(soonest.amount, soonest.currency)}
              </span>
            </>
          ) : (
            <span>Add an active FCN to track dates</span>
          )}
        </div>
      </div>

      <div className="md-card-elevated md-kpi-card">
        <div className="md-kpi-header">
          <span className="md-label-medium">Barrier Monitor</span>
          <Icon name="monitoring" size={20} />
        </div>
        <div className="md-kpi-value" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
          {belowStrikeNotes > 0 ? (
            <span className="md-badge md-badge-error">
              <Icon name="warning" size={18} />
              {belowStrikeNotes} Below Strike
            </span>
          ) : (
            <span className="md-badge md-badge-secondary">0 Below Strike</span>
          )}
          {autocallReadyNotes > 0 && (
            <span className="md-badge md-badge-tertiary">
              <Icon name="check_circle" size={18} />
              {autocallReadyNotes} Above KO
            </span>
          )}
        </div>
        <div className="md-body-small md-kpi-sub">
          <span>{onTrackNotes} on track within corridor</span>
        </div>
      </div>

      <div className="md-card-elevated md-kpi-card">
        <div className="md-kpi-header">
          <span className="md-label-medium">Coupons Collected</span>
          <Icon name="payments" size={20} />
        </div>
        <div className="md-headline-small md-kpi-value tabular-nums">
          {paidTotals.length > 0 ? paidTotals[0] : formatCurrency(0, 'USD')}
        </div>
        <div className="md-body-small md-kpi-sub">
          {paidTotals.length > 1 ? (
            <span className="tabular-nums">+ {paidTotals.slice(1).join(' · ')}</span>
          ) : (
            <span>
              {evaluations.reduce((sum, e) => sum + e.paidCount, 0)} distributions received
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
