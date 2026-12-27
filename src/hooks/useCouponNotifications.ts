import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CouponAlert, FixedCouponNote } from '../../shared/types.ts';
import {
  evaluateCouponAlerts,
  formatCurrency,
  getLocalTodayIso,
} from '../../shared/fcnCalculations.ts';

export type BrowserPermissionState = NotificationPermission | 'unsupported';

const LEAD_DAYS_KEY = 'fcn_tracker_lead_days';
const SENT_NOTIFS_KEY = 'fcn_tracker_sent_notifs_v1';

function readLeadDays(): number {
  try {
    const raw = localStorage.getItem(LEAD_DAYS_KEY);
    const parsed = raw ? Number(raw) : 1;
    return [0, 1, 3].includes(parsed) ? parsed : 1;
  } catch {
    return 1;
  }
}

function readSentSet(): Set<string> {
  try {
    const raw = localStorage.getItem(SENT_NOTIFS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function writeSentSet(set: Set<string>): void {
  try {
    // Keep last 200 notification keys so localStorage stays tiny
    const list = Array.from(set).slice(-200);
    localStorage.setItem(SENT_NOTIFS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota issues
  }
}

export interface UseCouponNotificationsResult {
  todayIso: string;
  alerts: CouponAlert[];
  dueTodayCount: number;
  overdueCount: number;
  upcomingSoonCount: number;
  permission: BrowserPermissionState;
  leadDays: number;
  setLeadDays: (days: number) => void;
  requestPermission: () => Promise<BrowserPermissionState>;
  sendTestNotification: () => { browserSent: boolean; title: string; body: string };
}

export function useCouponNotifications(
  notes: FixedCouponNote[],
  onInAppToast?: (title: string, body: string) => void
): UseCouponNotificationsResult {
  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());
  const [leadDays, setLeadDaysState] = useState<number>(() => readLeadDays());
  const [permission, setPermission] = useState<BrowserPermissionState>(() => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      return 'unsupported';
    }
    return Notification.permission;
  });

  // Periodically check calendar date every 15 minutes (catches midnight rollovers when tab stays open)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const next = getLocalTodayIso();
      setTodayIso((prev) => (prev !== next ? next : prev));
    }, 15 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const setLeadDays = useCallback((days: number) => {
    setLeadDaysState(days);
    try {
      localStorage.setItem(LEAD_DAYS_KEY, String(days));
    } catch {
      // ignore
    }
  }, []);

  const alerts = useMemo(
    () => evaluateCouponAlerts(notes, todayIso, leadDays),
    [notes, todayIso, leadDays]
  );

  // Fire browser Notification API alerts once per note+distributionDate+day when permission is granted
  useEffect(() => {
    if (permission !== 'granted' || typeof Notification === 'undefined') return;
    if (alerts.length === 0) return;

    const sent = readSentSet();
    let changed = false;

    for (const alert of alerts) {
      // Only push browser notifications for today or configured upcoming lead window
      if (alert.kind === 'OVERDUE_UNPAID') continue;
      const dedupeKey = `${alert.id}:${todayIso}:${alert.kind}`;
      if (sent.has(dedupeKey)) continue;

      const title =
        alert.kind === 'DUE_TODAY'
          ? `Coupon Due Today — ${alert.noteName}`
          : `Coupon Upcoming (${alert.daysUntil}d) — ${alert.noteName}`;
      const body = `Month ${alert.monthIndex}/${alert.totalMonths}: ${formatCurrency(
        alert.amount,
        alert.currency
      )} scheduled for ${alert.distributionDate}.`;

      try {
        new Notification(title, {
          body,
          tag: alert.id,
        });
        sent.add(dedupeKey);
        changed = true;
      } catch {
        // Browser may block Notification constructor in certain contexts
      }
    }

    if (changed) {
      writeSentSet(sent);
    }
  }, [alerts, permission, todayIso]);

  const requestPermission = useCallback(async (): Promise<BrowserPermissionState> => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result;
    } catch {
      return Notification.permission;
    }
  }, []);

  const sendTestNotification = useCallback(() => {
    const title = 'FCN Coupon Reminder (Test)';
    const body =
      alerts.length > 0
        ? `You currently have ${alerts.length} active coupon alert${alerts.length === 1 ? '' : 's'} in your portfolio.`
        : 'Browser & in-app coupon distribution date notifications are working properly.';

    let browserSent = false;
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(title, { body, tag: 'fcn-tracker-test' });
        browserSent = true;
      } catch {
        browserSent = false;
      }
    }

    onInAppToast?.(title, body);
    return { browserSent, title, body };
  }, [alerts.length, onInAppToast]);

  const dueTodayCount = useMemo(
    () => alerts.filter((a) => a.kind === 'DUE_TODAY').length,
    [alerts]
  );
  const overdueCount = useMemo(
    () => alerts.filter((a) => a.kind === 'OVERDUE_UNPAID').length,
    [alerts]
  );
  const upcomingSoonCount = useMemo(
    () => alerts.filter((a) => a.kind === 'UPCOMING_SOON').length,
    [alerts]
  );

  return {
    todayIso,
    alerts,
    dueTodayCount,
    overdueCount,
    upcomingSoonCount,
    permission,
    leadDays,
    setLeadDays,
    requestPermission,
    sendTestNotification,
  };
}
