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

function parseParts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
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

function formatDateTile(iso: string): { weekday: string; day: number; month: string } {
  const [y, m, d] = parseParts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    month: dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
    day: d,
  };
}

function sumByCurrency(rows: CalendarRow[]): string {
  const totals = new Map<string, number>();
  for (const r of rows) {
    totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.amount);
  }
  return Array.from(totals.entries())
    .map(([ccy, amt]) => formatCurrency(amt, ccy))
    .join(' · ');
}

function pluralCoupons(n: number): string {
  return `${n} coupon${n === 1 ? '' : 's'}`;
}

interface CouponRowProps {
  row: CalendarRow;
  showMonth: boolean;
  onTogglePaid: CouponCalendarViewProps['onTogglePaid'];
}

function CouponRow({ row, showMonth, onTogglePaid }: CouponRowProps) {
  const isDueToday = !row.paid && row.daysUntil === 0;
  const isOverdue = !row.paid && row.daysUntil < 0;
  const tile = formatDateTile(row.distributionDate);

  const tone = row.paid ? 'is-paid' : isOverdue ? 'is-overdue' : isDueToday ? 'is-today' : '';

  let badge: { cls: string; label: string };
  if (row.paid) badge = { cls: 'md-badge-tertiary', label: 'Paid' };
  else if (isOverdue) badge = { cls: 'md-badge-error', label: `${Math.abs(row.daysUntil)}d overdue` };
  else if (isDueToday) badge = { cls: 'md-badge-primary', label: 'Due today' };
  else badge = { cls: 'md-badge-neutral', label: `In ${row.daysUntil}d` };

  return (
    <li className={`md-cal-row ${tone}`.trim()}>
      <div className="md-cal-date" aria-label={row.distributionDate}>
        <span className="md-label-small">{showMonth ? tile.month : tile.weekday}</span>
        <span className="md-title-large tabular-nums">{tile.day}</span>
      </div>

      <div className="md-cal-body">
        <span className="md-body-large md-cal-name">{row.noteName}</span>
        <span className="md-body-small md-text-muted md-cal-meta">
          Coupon {row.monthIndex} of {row.totalMonths}
          {row.issuer ? ` · ${row.issuer}` : ''}
        </span>
        <span className={`md-badge ${badge.cls} md-cal-badge`}>{badge.label}</span>
      </div>

      <div className="md-cal-trailing">
        <span className="md-title-medium tabular-nums">
          {formatCurrency(row.amount, row.currency)}
        </span>
        <button
          type="button"
          className={`md-btn ${row.paid ? 'md-btn-tonal' : 'md-btn-outlined'} has-leading-icon`}
          aria-pressed={row.paid}
          aria-label={`${row.paid ? 'Mark as unpaid' : 'Mark as paid'}: ${row.noteName}, ${row.distributionDate}`}
          onClick={() => onTogglePaid(row.noteId, row.distributionDate, !row.paid)}
        >
          <Icon name={row.paid ? 'check' : 'task_alt'} size={18} />
          {row.paid ? 'Paid' : 'Mark paid'}
        </button>
      </div>
    </li>
  );
}

export function CouponCalendarView({
  notes,
  todayIso,
  onTogglePaid,
  onAddNote,
}: CouponCalendarViewProps) {
  const rows: CalendarRow[] = [];
  let hiddenPaidCount = 0;

  for (const note of notes) {
    for (const coupon of note.coupons) {
      // Skip future unpaid coupons on knocked-out notes
      if (note.status === 'KNOCKED_OUT' && !coupon.paid) continue;
      const daysUntil = diffIsoDays(todayIso, coupon.distributionDate);
      // Hide coupons already marked paid whose distribution date has passed
      if (coupon.paid && daysUntil < 0) {
        hiddenPaidCount += 1;
        continue;
      }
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
        daysUntil,
      });
    }
  }

  rows.sort((a, b) => a.distributionDate.localeCompare(b.distributionDate));

  const attention = rows.filter((r) => !r.paid && r.daysUntil <= 0);
  const upcoming = rows.filter((r) => r.paid || r.daysUntil > 0);

  const grouped = new Map<string, CalendarRow[]>();
  for (const row of upcoming) {
    const key = row.distributionDate.slice(0, 7);
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  if (rows.length === 0) {
    const allPaid = hiddenPaidCount > 0;
    return (
      <section className="md-empty-state" aria-label="Empty Coupon Calendar">
        <div className="md-empty-icon-circle">
          <Icon name={allPaid ? 'task_alt' : 'calendar_month'} size={48} />
        </div>
        <h2 className="md-title-medium" style={{ margin: 0 }}>
          {allPaid ? 'All caught up' : 'No coupon distributions scheduled'}
        </h2>
        <p className="md-body-medium md-empty-description">
          {allPaid
            ? 'Every past coupon has been marked paid and there are no upcoming distributions.'
            : 'Add a Fixed Coupon Note to view its coupon distribution schedule here.'}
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

  const unpaidUpcoming = upcoming.filter((r) => !r.paid);

  return (
    <section className="md-cal-list" aria-label="Coupon Distribution Schedule">
      <div className="md-cal-summary">
        <span className="md-title-small">
          {pluralCoupons(unpaidUpcoming.length)} upcoming
          {attention.length > 0 && ` · ${attention.length} need attention`}
        </span>
        {unpaidUpcoming.length > 0 && (
          <span className="md-body-medium md-text-muted tabular-nums">
            {sumByCurrency(unpaidUpcoming)} expected
          </span>
        )}
      </div>

      {attention.length > 0 && (
        <article className="md-card-outlined md-cal-group is-attention">
          <header className="md-cal-group-header">
            <span className="md-cal-group-title">
              <Icon name="warning" size={20} filled />
              <span className="md-title-medium">Needs attention</span>
            </span>
            <span className="md-body-medium tabular-nums">
              {pluralCoupons(attention.length)} · {sumByCurrency(attention)}
            </span>
          </header>
          <ul className="md-cal-rows">
            {attention.map((row) => (
              <CouponRow
                key={`${row.noteId}:${row.distributionDate}:${row.monthIndex}`}
                row={row}
                showMonth
                onTogglePaid={onTogglePaid}
              />
            ))}
          </ul>
        </article>
      )}

      {Array.from(grouped.entries()).map(([monthKey, monthRows]) => (
        <article key={monthKey} className="md-card-outlined md-cal-group">
          <header className="md-cal-group-header">
            <span className="md-title-medium">{formatMonthHeading(monthKey)}</span>
            <span className="md-body-medium md-text-muted tabular-nums">
              {pluralCoupons(monthRows.length)} · {sumByCurrency(monthRows)}
            </span>
          </header>
          <ul className="md-cal-rows">
            {monthRows.map((row) => (
              <CouponRow
                key={`${row.noteId}:${row.distributionDate}:${row.monthIndex}`}
                row={row}
                showMonth={false}
                onTogglePaid={onTogglePaid}
              />
            ))}
          </ul>
        </article>
      ))}

      {hiddenPaidCount > 0 && (
        <p className="md-body-small md-text-muted md-cal-footnote">
          {pluralCoupons(hiddenPaidCount)} already paid in the past are hidden.
        </p>
      )}
    </section>
  );
}
