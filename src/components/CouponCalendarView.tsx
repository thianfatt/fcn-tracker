import { Check } from 'lucide-react';
import type { FixedCouponNote } from '../../shared/types.ts';
import {
  diffIsoDays,
  formatCurrency,
  getCouponAmount,
} from '../../shared/fcnCalculations.ts';

interface CouponCalendarViewProps {
  notes: FixedCouponNote[];
  todayIso: string;
  onTogglePaid: (noteId: string, distributionDate: string, nextPaid: boolean) => void;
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
      <div className="empty-state">
        <h2>No coupon distributions scheduled</h2>
        <p>Add a Fixed Coupon Note to view its 12-month coupon distribution schedule here.</p>
      </div>
    );
  }

  return (
    <section className="calendar-section" aria-label="12-Month Coupon Distribution Schedule">
      {Array.from(grouped.entries()).map(([monthKey, monthRows]) => {
        const totalsByCcy = new Map<string, number>();
        for (const r of monthRows) {
          totalsByCcy.set(r.currency, (totalsByCcy.get(r.currency) ?? 0) + r.amount);
        }
        const totalsLabel = Array.from(totalsByCcy.entries())
          .map(([ccy, amt]) => formatCurrency(amt, ccy))
          .join(' · ');

        return (
          <div key={monthKey} className="calendar-month-card">
            <div className="calendar-month-header">
              <span className="calendar-month-title">{formatMonthHeading(monthKey)}</span>
              <span className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                {totalsLabel}
              </span>
            </div>

            {monthRows.map((row) => {
              const isDueToday = !row.paid && row.daysUntil === 0;
              const isOverdue = !row.paid && row.daysUntil < 0;

              return (
                <div
                  key={`${row.noteId}:${row.distributionDate}:${row.monthIndex}`}
                  className="calendar-row"
                  style={
                    isDueToday
                      ? { background: 'var(--warn-bg)' }
                      : isOverdue
                        ? { background: 'var(--strike-bg)' }
                        : undefined
                  }
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontWeight: 700, minWidth: 96 }}>
                      {row.distributionDate}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600 }}>{row.noteName}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Month {row.monthIndex} of {row.totalMonths}
                        {row.issuer ? ` · ${row.issuer}` : ''}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {isDueToday && <span className="badge badge-warn">Due Today</span>}
                    {isOverdue && (
                      <span className="badge badge-strike">
                        {Math.abs(row.daysUntil)}d Overdue
                      </span>
                    )}
                    {!row.paid && row.daysUntil > 0 && (
                      <span className="badge badge-neutral">In {row.daysUntil}d</span>
                    )}

                    <span className="mono" style={{ fontWeight: 700, minWidth: 100, textAlign: 'right' }}>
                      {formatCurrency(row.amount, row.currency)}
                    </span>

                    <button
                      type="button"
                      className={`coupon-check-btn ${row.paid ? 'paid' : ''}`}
                      onClick={() => onTogglePaid(row.noteId, row.distributionDate, !row.paid)}
                    >
                      <Check size={12} />
                      {row.paid ? 'Paid' : 'Mark Paid'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
