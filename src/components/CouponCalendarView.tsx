import type { FixedCouponNote } from '../../shared/types.ts';
import {
  diffIsoDays,
  formatCurrency,
  getCouponAmount,
} from '../../shared/fcnCalculations.ts';
import { Icon } from './Icon.tsx';

interface CouponCalendarViewProps {
  notes: FixedCouponNote[];
  todayIso: string;
  onTogglePaid: (noteId: string, distributionDate: string, nextPaid: boolean) => void;
  onAddNote?: () => void;
}

interface CalendarRow {
  noteId: string;
  noteName: string;
  issuer?: string;
  currency: string;
  noteStatus: FixedCouponNote['status'];
  monthIndex: number;
  totalMonths: number;
  distributionDate: string;
  amount: number;
  paid: boolean;
  daysUntil: number;
}

function formatMonthHeading(yyyyMm: string): string {
  const [year, month] = yyyyMm.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return dt.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function CouponCalendarView({
  notes,
  todayIso,
  onTogglePaid,
  onAddNote,
}: CouponCalendarViewProps) {
  const rows: CalendarRow[] = [];

  for (const note of notes) {
    for (const coupon of note.coupons) {
      // Skip future unpaid coupons on knocked-out notes
      if (note.status === 'KNOCKED_OUT' && !coupon.paid) continue;
      rows.push({
        noteId: note.id,
        noteName: note.name,
        issuer: note.issuer,
        currency: note.currency,
        noteStatus: note.status,
        monthIndex: coupon.monthIndex,
        totalMonths: note.coupons.length,
        distributionDate: coupon.distributionDate,
        amount: getCouponAmount(note, coupon),
        paid: coupon.paid,
        daysUntil: diffIsoDays(todayIso, coupon.distributionDate),
      });
    }
  }

  rows.sort((a, b) => a.distributionDate.localeCompare(b.distributionDate));

  const grouped = new Map<string, CalendarRow[]>();
  for (const row of rows) {
    const key = row.distributionDate.slice(0, 7);
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  if (grouped.size === 0) {
    return (
      <section className="md-empty-state" aria-label="Empty Coupon Calendar">
        <div className="md-empty-icon-circle">
          <Icon name="calendar_month" size={48} />
        </div>
        <h2 className="md-title-medium" style={{ margin: 0 }}>
          No coupon distributions scheduled
        </h2>
        <p className="md-body-medium md-empty-description">
          Add a Fixed Coupon Note to view its 12-month coupon distribution schedule here.
        </p>
        {onAddNote && (
          <div className="md-empty-actions">
            <button
              type="button"
              className="md-btn md-btn-filled has-leading-icon"
              onClick={onAddNote}
            >
              <Icon name="add" size={18} />
              Add FCN
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="md-calendar-list" aria-label="12-Month Coupon Distribution Schedule">
      {Array.from(grouped.entries()).map(([monthKey, monthRows]) => {
        const totalsByCcy = new Map<string, number>();
        for (const r of monthRows) {
          totalsByCcy.set(r.currency, (totalsByCcy.get(r.currency) ?? 0) + r.amount);
        }
        const totalsLabel = Array.from(totalsByCcy.entries())
          .map(([ccy, amt]) => formatCurrency(amt, ccy))
          .join(' · ');

        return (
          <article key={monthKey} className="md-card-outlined md-calendar-month">
            <div className="md-calendar-month-header">
              <span className="md-title-medium">{formatMonthHeading(monthKey)}</span>
              <span className="md-title-small tabular-nums">{totalsLabel}</span>
            </div>

            {monthRows.map((row) => {
              const isDueToday = !row.paid && row.daysUntil === 0;
              const isOverdue = !row.paid && row.daysUntil < 0;

              return (
                <div
                  key={`${row.noteId}:${row.distributionDate}:${row.monthIndex}`}
                  className={`md-list-item${
                    isDueToday ? ' is-due-today' : isOverdue ? ' is-overdue' : ''
                  }`}
                >
                  <div className="md-list-item-leading">
                    <div
                      className={`md-list-avatar${
                        row.paid
                          ? ' is-tertiary'
                          : isOverdue
                            ? ' is-error'
                            : isDueToday
                              ? ''
                              : ' is-secondary'
                      }`}
                    >
                      <Icon
                        name={
                          row.paid
                            ? 'check_circle'
                            : isOverdue
                              ? 'priority_high'
                              : isDueToday
                                ? 'notifications_active'
                                : 'event'
                        }
                        filled={row.paid || isDueToday}
                        size={20}
                      />
                    </div>
                    <div className="md-list-item-text">
                      <div className="md-body-large" style={{ fontWeight: 500 }}>
                        {row.noteName}
                      </div>
                      <div className="md-body-small md-text-muted tabular-nums">
                        {row.distributionDate} · Month {row.monthIndex} of {row.totalMonths}
                        {row.issuer ? ` · ${row.issuer}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="md-list-item-trailing">
                    {isDueToday && <span className="md-badge md-badge-primary">Due Today</span>}
                    {isOverdue && (
                      <span className="md-badge md-badge-error">
                        {Math.abs(row.daysUntil)}d Overdue
                      </span>
                    )}
                    {!row.paid && row.daysUntil > 0 && (
                      <span className="md-badge md-badge-neutral">In {row.daysUntil}d</span>
                    )}

                    <span className="md-title-small tabular-nums">
                      {formatCurrency(row.amount, row.currency)}
                    </span>

                    <button
                      type="button"
                      className={`md-btn ${
                        row.paid ? 'md-btn-tonal' : 'md-btn-outlined'
                      } has-leading-icon`}
                      onClick={() => onTogglePaid(row.noteId, row.distributionDate, !row.paid)}
                    >
                      <Icon name={row.paid ? 'check' : 'task_alt'} size={18} />
                      {row.paid ? 'Paid' : 'Mark Paid'}
                    </button>
                  </div>
                </div>
              );
            })}
          </article>
        );
      })}
    </section>
  );
}
