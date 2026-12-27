import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Check, Send } from 'lucide-react';
import type { CouponAlert } from '../../shared/types.ts';
import type { BrowserPermissionState } from '../hooks/useCouponNotifications.ts';
import { formatCurrency } from '../../shared/fcnCalculations.ts';

interface NotificationCenterProps {
  alerts: CouponAlert[];
  permission: BrowserPermissionState;
  leadDays: number;
  onChangeLeadDays: (days: number) => void;
  onRequestPermission: () => Promise<BrowserPermissionState>;
  onSendTest: () => void;
  onMarkCouponPaid: (noteId: string, distributionDate: string) => void;
}

export function NotificationCenter({
  alerts,
  permission,
  leadDays,
  onChangeLeadDays,
  onRequestPermission,
  onSendTest,
  onMarkCouponPaid,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const urgentCount = alerts.filter(
    (a) => a.kind === 'DUE_TODAY' || a.kind === 'OVERDUE_UNPAID'
  ).length;
  const badgeCount = urgentCount > 0 ? urgentCount : alerts.length;

  return (
    <div className="popover-anchor" ref={anchorRef}>
      <button
        id="btn-notifications"
        type="button"
        className="btn btn-icon"
        aria-label="Coupon notifications"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="Coupon Distribution Notifications"
      >
        {urgentCount > 0 ? <BellRing size={16} /> : <Bell size={16} />}
        {badgeCount > 0 && <span className="notif-dot">{badgeCount}</span>}
      </button>

      {open && (
        <div className="popover-panel" id="notifications-popover" role="dialog" aria-label="Coupon Notifications">
          <div className="popover-header">
            <span className="popover-title">Coupon Notifications</span>
            <button
              id="btn-test-notification"
              type="button"
              className="btn btn-sm"
              onClick={onSendTest}
            >
              <Send size={12} />
              Test Alert
            </button>
          </div>

          <div className="popover-settings">
            <div className="setting-row">
              <span>Browser Notifications</span>
              {permission === 'granted' ? (
                <span className="badge badge-ko">Enabled</span>
              ) : permission === 'denied' ? (
                <span className="badge badge-strike">Blocked in Browser</span>
              ) : permission === 'unsupported' ? (
                <span className="badge badge-neutral">In-App Only</span>
              ) : (
                <button
                  id="btn-enable-browser-notifs"
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void onRequestPermission()}
                >
                  Enable
                </button>
              )}
            </div>

            <div className="setting-row">
              <label htmlFor="select-lead-days">Advance Reminder</label>
              <select
                id="select-lead-days"
                value={leadDays}
                onChange={(e) => onChangeLeadDays(Number(e.target.value))}
                style={{
                  height: 28,
                  padding: '0 8px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  background: '#fff',
                  fontSize: 12,
                }}
              >
                <option value={0}>Distribution date only</option>
                <option value={1}>1 day before + on date</option>
                <option value={3}>3 days before + on date</option>
              </select>
            </div>
          </div>

          <div className="popover-body">
            {alerts.length === 0 ? (
              <div
                style={{
                  padding: '24px 12px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 13,
                }}
              >
                No coupons due today or within your reminder window.
              </div>
            ) : (
              alerts.map((alert) => (
                <div key={alert.id} className={`notif-item ${alert.kind}`}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>{alert.noteName}</strong>
                    <span
                      className={`badge ${
                        alert.kind === 'DUE_TODAY'
                          ? 'badge-warn'
                          : alert.kind === 'OVERDUE_UNPAID'
                            ? 'badge-strike'
                            : 'badge-range'
                      }`}
                    >
                      {alert.kind === 'DUE_TODAY'
                        ? 'Due Today'
                        : alert.kind === 'OVERDUE_UNPAID'
                          ? `${Math.abs(alert.daysUntil)}d overdue`
                          : `In ${alert.daysUntil}d`}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span className="mono">
                      M{alert.monthIndex}/{alert.totalMonths} · {alert.distributionDate} ·{' '}
                      <strong>{formatCurrency(alert.amount, alert.currency)}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onMarkCouponPaid(alert.noteId, alert.distributionDate)}
                    >
                      <Check size={12} />
                      Mark Paid
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
