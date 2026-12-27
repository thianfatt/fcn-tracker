import type { CouponAlert } from '../../shared/types.ts';
import type { BrowserPermissionState } from '../hooks/useCouponNotifications.ts';
import { formatCurrency } from '../../shared/fcnCalculations.ts';
import { Icon } from './Icon.tsx';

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
  return (
    <div className="md-section-stack" id="notifications-panel">
      {/* Notification Preferences Card */}
      <section className="md-card-outlined md-settings-card" aria-label="Notification Settings">
        <div className="md-settings-card-header">
          <div>
            <h2 className="md-title-medium" style={{ margin: 0 }}>
              Reminder Preferences
            </h2>
            <p className="md-body-small md-text-muted" style={{ margin: '4px 0 0' }}>
              Receive alerts on unpaid monthly coupon distribution dates.
            </p>
          </div>
          <button
            id="btn-test-notification"
            type="button"
            className="md-btn md-btn-outlined has-leading-icon"
            onClick={onSendTest}
          >
            <Icon name="send" size={18} />
            Send Test Alert
          </button>
        </div>

        <div className="md-list-item">
          <div className="md-list-item-leading">
            <div className="md-list-avatar is-secondary">
              <Icon name="notifications" size={20} />
            </div>
            <div className="md-list-item-text">
              <span className="md-body-large">Browser Notifications</span>
              <span className="md-body-small md-text-muted">
                Push desktop or mobile alerts when a coupon is due
              </span>
            </div>
          </div>
          <div className="md-list-item-trailing">
            {permission === 'granted' ? (
              <span className="md-badge md-badge-tertiary">
                <Icon name="check_circle" size={18} />
                Enabled
              </span>
            ) : permission === 'denied' ? (
              <span className="md-badge md-badge-error">Blocked in Browser</span>
            ) : permission === 'unsupported' ? (
              <span className="md-badge md-badge-neutral">In-App Only</span>
            ) : (
              <button
                id="btn-enable-browser-notifs"
                type="button"
                className="md-btn md-btn-filled has-leading-icon"
                onClick={() => void onRequestPermission()}
              >
                <Icon name="notifications_active" size={18} />
                Enable Alerts
              </button>
            )}
          </div>
        </div>

        <div className="md-list-item">
          <div className="md-list-item-leading">
            <div className="md-list-avatar is-secondary">
              <Icon name="schedule" size={20} />
            </div>
            <div className="md-list-item-text">
              <label htmlFor="select-lead-days" className="md-body-large">
                Advance Reminder Window
              </label>
              <span className="md-body-small md-text-muted">
                How early upcoming distributions appear in your alert queue
              </span>
            </div>
          </div>
          <div className="md-list-item-trailing md-select-trailing">
            <select
              id="select-lead-days"
              className="md-select md-input-compact"
              value={leadDays}
              onChange={(e) => onChangeLeadDays(Number(e.target.value))}
            >
              <option value={0}>Distribution date only</option>
              <option value={1}>1 day before + on date</option>
              <option value={3}>3 days before + on date</option>
            </select>
          </div>
        </div>
      </section>

      {/* Active Alerts List */}
      {alerts.length === 0 ? (
        <section className="md-empty-state" aria-label="No Coupon Alerts">
          <div className="md-empty-icon-circle">
            <Icon name="notifications_off" size={48} />
          </div>
          <h2 className="md-title-medium" style={{ margin: 0 }}>
            All caught up
          </h2>
          <p className="md-body-medium md-empty-description">
            No coupons are due today, overdue, or within your configured reminder window.
          </p>
          <div className="md-empty-actions">
            <button
              type="button"
              className="md-btn md-btn-tonal has-leading-icon"
              onClick={onSendTest}
            >
              <Icon name="send" size={18} />
              Send Test Alert
            </button>
          </div>
        </section>
      ) : (
        <section className="md-card-outlined md-settings-card" aria-label="Active Coupon Alerts">
          <div className="md-settings-card-header">
            <h2 className="md-title-medium" style={{ margin: 0 }}>
              Active Alerts ({alerts.length})
            </h2>
          </div>

          {alerts.map((alert) => {
            const isDueToday = alert.kind === 'DUE_TODAY';
            const isOverdue = alert.kind === 'OVERDUE_UNPAID';

            return (
              <div
                key={alert.id}
                className={`md-list-item${
                  isDueToday ? ' is-due-today' : isOverdue ? ' is-overdue' : ''
                }`}
              >
                <div className="md-list-item-leading">
                  <div
                    className={`md-list-avatar${
                      isOverdue ? ' is-error' : isDueToday ? '' : ' is-secondary'
                    }`}
                  >
                    <Icon
                      name={
                        isOverdue
                          ? 'priority_high'
                          : isDueToday
                            ? 'notifications_active'
                            : 'event_upcoming'
                      }
                      filled={isDueToday}
                      size={20}
                    />
                  </div>
                  <div className="md-list-item-text">
                    <div className="md-body-large" style={{ fontWeight: 500 }}>
                      {alert.noteName}
                    </div>
                    <div className="md-body-small md-text-muted tabular-nums">
                      Month {alert.monthIndex}/{alert.totalMonths} · {alert.distributionDate} ·{' '}
                      {formatCurrency(alert.amount, alert.currency)}
                    </div>
                  </div>
                </div>

                <div className="md-list-item-trailing">
                  <span
                    className={`md-badge ${
                      isDueToday
                        ? 'md-badge-primary'
                        : isOverdue
                          ? 'md-badge-error'
                          : 'md-badge-secondary'
                    }`}
                  >
                    {isDueToday
                      ? 'Due Today'
                      : isOverdue
                        ? `${Math.abs(alert.daysUntil)}d Overdue`
                        : `In ${alert.daysUntil}d`}
                  </span>

                  <button
                    type="button"
                    className="md-btn md-btn-tonal has-leading-icon"
                    onClick={() => onMarkCouponPaid(alert.noteId, alert.distributionDate)}
                  >
                    <Icon name="check" size={18} />
                    Mark Paid
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
