import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  FixedCouponNote,
  NoteCreateInput,
  StockQuote,
} from '../shared/types.ts';
import {
  evaluateNote,
  formatCurrency,
  getLocalTodayIso,
} from '../shared/fcnCalculations.ts';
import {
  IS_STATIC_MODE,
  createNote,
  deleteNote,
  fetchNotes,
  fetchQuotes,
  importNotes,
  seedSampleNotes,
  updateNote,
} from './api/client.ts';
import { useCouponNotifications } from './hooks/useCouponNotifications.ts';
import { usePwaInstall } from './hooks/usePwaInstall.ts';
import { useTheme } from './hooks/useTheme.ts';
import { Icon } from './components/Icon.tsx';
import { NotificationCenter } from './components/NotificationCenter.tsx';
import { PortfolioSummary } from './components/PortfolioSummary.tsx';
import { NoteCard } from './components/NoteCard.tsx';
import { CouponCalendarView } from './components/CouponCalendarView.tsx';
import { NoteFormModal } from './components/NoteFormModal.tsx';
import { ImportModal } from './components/ImportModal.tsx';

type ViewTab = 'portfolio' | 'calendar' | 'alerts' | 'settings';
type FilterMode = 'ALL' | 'ACTIVE' | 'BELOW_STRIKE' | 'ABOVE_KO' | 'CLOSED';

interface ToastMessage {
  id: string;
  title: string;
  body: string;
}

interface NavDestination {
  id: ViewTab;
  domId: string;
  label: string;
  pageTitle: string;
  icon: string;
}

const NAV_DESTINATIONS: NavDestination[] = [
  {
    id: 'portfolio',
    domId: 'tab-portfolio',
    label: 'Portfolio',
    pageTitle: 'FCN Portfolio',
    icon: 'account_balance_wallet',
  },
  {
    id: 'calendar',
    domId: 'tab-calendar',
    label: 'Calendar',
    pageTitle: 'Coupon Calendar',
    icon: 'calendar_month',
  },
  {
    id: 'alerts',
    domId: 'tab-alerts',
    label: 'Alerts',
    pageTitle: 'Coupon Alerts',
    icon: 'notifications',
  },
  {
    id: 'settings',
    domId: 'tab-settings',
    label: 'Data',
    pageTitle: 'Data & Settings',
    icon: 'tune',
  },
];

export function App() {
  const [notes, setNotes] = useState<FixedCouponNote[]>([]);
  const [quotes, setQuotes] = useState<Record<string, StockQuote>>({});
  const [quotesUpdatedAt, setQuotesUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const [activeTab, setActiveTab] = useState<ViewTab>('portfolio');
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<FixedCouponNote | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const { theme, toggleTheme } = useTheme();

  const pushToast = useCallback((title: string, body: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, body }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const notifications = useCouponNotifications(notes, pushToast);
  const pwa = usePwaInstall();

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 4);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const loadQuotesForNotes = useCallback(
    async (targetNotes: FixedCouponNote[], force: boolean = false) => {
      const tickers = targetNotes.flatMap((n) => n.stocks.map((s) => s.ticker));
      if (tickers.length === 0) return;
      setRefreshingQuotes(true);
      try {
        const res = await fetchQuotes(tickers, force);
        setQuotes((prev) => ({ ...prev, ...res.quotes }));
        setQuotesUpdatedAt(res.fetchedAt);
      } catch (err: unknown) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to refresh market quotes.'
        );
      } finally {
        setRefreshingQuotes(false);
      }
    },
    []
  );

  const loadInitialPortfolio = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const loaded = await fetchNotes();
      setNotes(loaded);
      setLoading(false);
      if (loaded.length > 0) {
        void loadQuotesForNotes(loaded, false);
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load notes.');
      setLoading(false);
    }
  }, [loadQuotesForNotes]);

  // Initial load
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const loaded = await fetchNotes();
        if (!active) return;
        setNotes(loaded);
        setLoading(false);
        if (loaded.length > 0) {
          void loadQuotesForNotes(loaded, false);
        }
      } catch (err: unknown) {
        if (!active) return;
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load notes.');
        setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [loadQuotesForNotes]);

  const evaluations = useMemo(
    () => notes.map((n) => evaluateNote(n, quotes, notifications.todayIso)),
    [notes, quotes, notifications.todayIso]
  );

  const filteredEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluations.filter((ev) => {
      if (filter === 'ACTIVE' && ev.note.status !== 'ACTIVE') return false;
      if (
        filter === 'BELOW_STRIKE' &&
        !(ev.note.status === 'ACTIVE' && ev.basketStatus === 'BELOW_STRIKE')
      ) {
        return false;
      }
      if (
        filter === 'ABOVE_KO' &&
        !(ev.note.status === 'ACTIVE' && ev.basketStatus === 'ALL_ABOVE_KO')
      ) {
        return false;
      }
      if (filter === 'CLOSED' && ev.note.status === 'ACTIVE') return false;

      if (q) {
        const matchesName = ev.note.name.toLowerCase().includes(q);
        const matchesIssuer = (ev.note.issuer ?? '').toLowerCase().includes(q);
        const matchesIsin = (ev.note.isin ?? '').toLowerCase().includes(q);
        const matchesTicker = ev.note.stocks.some(
          (s) =>
            s.ticker.toLowerCase().includes(q) ||
            (s.name ?? '').toLowerCase().includes(q)
        );
        return matchesName || matchesIssuer || matchesIsin || matchesTicker;
      }
      return true;
    });
  }, [evaluations, filter, searchQuery]);

  async function handleSaveNote(input: NoteCreateInput, existingId?: string) {
    if (existingId) {
      const updated = await updateNote(existingId, input);
      setNotes((prev) => prev.map((n) => (n.id === existingId ? updated : n)));
      pushToast('FCN Updated', `Saved changes to "${updated.name}".`);
      void loadQuotesForNotes([updated], false);
    } else {
      const created = await createNote(input);
      setNotes((prev) => [created, ...prev]);
      pushToast('FCN Added', `Tracking "${created.name}" with ${created.stocks.length} stocks.`);
      void loadQuotesForNotes([created], false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    const target = notes.find((n) => n.id === noteId);
    try {
      await deleteNote(noteId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      if (target) {
        pushToast('FCN Removed', `Deleted "${target.name}".`);
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete note.');
    }
  }

  async function handleToggleCouponPaid(
    noteId: string,
    distributionDate: string,
    nextPaid: boolean
  ) {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;

    const updatedCoupons = target.coupons.map((c) =>
      c.distributionDate === distributionDate
        ? { ...c, paid: nextPaid, paidAt: nextPaid ? new Date().toISOString() : null }
        : c
    );

    try {
      const updated = await updateNote(noteId, { coupons: updatedCoupons });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      pushToast(
        nextPaid ? 'Coupon Marked Paid' : 'Coupon Unmarked',
        `${target.name} · ${distributionDate}`
      );
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update coupon status.');
    }
  }

  async function handleUpdateNoteStatus(
    note: FixedCouponNote,
    nextStatus: FixedCouponNote['status']
  ) {
    try {
      const updated = await updateNote(note.id, {
        status: nextStatus,
        knockedOutDate: nextStatus === 'KNOCKED_OUT' ? getLocalTodayIso() : null,
      });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? updated : n)));
      pushToast(
        nextStatus === 'KNOCKED_OUT' ? 'Note Knocked Out' : 'Note Reactivated',
        `${note.name} status updated.`
      );
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update note status.');
    }
  }

  async function handleSetManualPrice(
    note: FixedCouponNote,
    stockId: string,
    manualPrice: number | null
  ) {
    const updatedStocks = note.stocks.map((s) =>
      s.id === stockId ? { ...s, manualPrice } : s
    );
    try {
      const updated = await updateNote(note.id, { stocks: updatedStocks });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? updated : n)));
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update manual price.');
    }
  }

  async function handleLoadSamples() {
    setErrorBanner(null);
    try {
      const seeded = await seedSampleNotes(notifications.todayIso);
      setNotes(seeded);
      setActiveTab('portfolio');
      pushToast(
        'Sample Portfolio Loaded',
        `Loaded ${seeded.length} sample FCN${seeded.length === 1 ? '' : 's'} including a coupon due today.`
      );
      void loadQuotesForNotes(seeded, true);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load sample FCNs.');
    }
  }

  function handleExportJson() {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), notes }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fcn-portfolio-${notifications.todayIso}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Portfolio Exported', `Saved ${notes.length} note(s) to JSON backup.`);
  }

  async function handleImportNotes(
    rawList: Partial<NoteCreateInput>[],
    replace: boolean
  ) {
    const merged = await importNotes(rawList, replace);
    setNotes(merged);
    setActiveTab('portfolio');
    pushToast('Portfolio Imported', `Imported ${rawList.length} note(s).`);
    void loadQuotesForNotes(merged, false);
  }

  function openNewNoteModal() {
    setEditingNote(null);
    setModalOpen(true);
  }

  const urgentAlerts = notifications.alerts.filter(
    (a) => a.kind === 'DUE_TODAY' || a.kind === 'OVERDUE_UNPAID'
  );
  const alertBadgeCount =
    urgentAlerts.length > 0 ? urgentAlerts.length : notifications.alerts.length;

  const formattedUpdatedAt = quotesUpdatedAt
    ? IS_STATIC_MODE
      ? new Date(quotesUpdatedAt).toLocaleDateString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : new Date(quotesUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  const activeDestination =
    NAV_DESTINATIONS.find((d) => d.id === activeTab) ?? NAV_DESTINATIONS[0];

  const showMobileFab =
    !loading && notes.length > 0 && (activeTab === 'portfolio' || activeTab === 'calendar');

  return (
    <div className="md-shell">
      {/* Tablet Navigation Rail (600-1023px) & Desktop Permanent Drawer (>=1024px) */}
      <aside className="md-nav-side" aria-label="Primary Navigation">
        <div className="md-nav-brand">
          <div className="md-brand-mark" aria-hidden="true">
            <Icon name="monitoring" size={24} />
          </div>
          <div className="md-nav-brand-text">
            <span className="md-title-medium">FCN Tracker</span>
            <span className="md-body-small md-text-muted">
              {IS_STATIC_MODE ? 'On-Device Mode' : 'Live Portfolio'}
            </span>
          </div>
        </div>

        <div className="md-nav-fab-slot">
          <button
            id="btn-add-fcn"
            type="button"
            className="md-fab"
            onClick={openNewNoteModal}
            title="Add Fixed Coupon Note"
            aria-label="Add FCN"
          >
            <Icon name="add" size={24} />
            <span className="md-nav-fab-label">Add FCN</span>
          </button>
        </div>

        <nav className="md-nav-list" aria-label="Main sections">
          {NAV_DESTINATIONS.map((dest) => {
            const isActive = activeTab === dest.id;
            const showBadge = dest.id === 'alerts' && alertBadgeCount > 0;
            return (
              <button
                key={dest.id}
                id={dest.domId}
                type="button"
                className={`md-nav-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(dest.id)}
              >
                <span className="md-nav-pill">
                  <Icon name={dest.icon} filled={isActive} size={24} />
                  {showBadge && <span className="md-nav-badge">{alertBadgeCount}</span>}
                </span>
                <span className="md-nav-item-label">{dest.label}</span>
                {showBadge && <span className="md-nav-drawer-count">{alertBadgeCount}</span>}
              </button>
            );
          })}
        </nav>

        <div className="md-nav-footer md-body-small">
          <span>
            {notes.length} note{notes.length === 1 ? '' : 's'} tracked
          </span>
          {formattedUpdatedAt && (
            <span className="tabular-nums">
              {IS_STATIC_MODE ? 'Close' : 'Quotes'} · {formattedUpdatedAt}
            </span>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="md-shell-body">
        {/* Sticky M3 Top App Bar (64px) */}
        <header className={`md-top-app-bar${isScrolled ? ' is-scrolled' : ''}`}>
          <div className="md-top-bar-leading">
            <div className="md-brand-mark md-top-bar-brand-mobile" aria-hidden="true">
              <Icon name="monitoring" size={20} />
            </div>
            <div className="md-top-bar-titles">
              <h1 className="md-title-large md-top-bar-title">
                {activeTab === 'portfolio' ? 'FCN Tracker' : activeDestination.pageTitle}
              </h1>
              <span className="md-body-small md-top-bar-subtitle tabular-nums">
                {formattedUpdatedAt
                  ? `${IS_STATIC_MODE ? 'Close' : 'Updated'} ${formattedUpdatedAt}`
                  : IS_STATIC_MODE
                    ? 'On-Device Portfolio'
                    : 'Fixed Coupon Notes'}
              </span>
            </div>
          </div>

          <div className="md-top-bar-actions">
            {pwa.canInstall && (
              <button
                id="btn-install-pwa-bar"
                type="button"
                className="md-icon-btn"
                onClick={() => void pwa.promptInstall()}
                title="Install FCN Tracker on your device"
                aria-label="Install app"
              >
                <Icon name="install_mobile" size={24} />
              </button>
            )}

            <button
              id="btn-refresh-quotes"
              type="button"
              className="md-icon-btn"
              disabled={refreshingQuotes || notes.length === 0}
              onClick={() => void loadQuotesForNotes(notes, true)}
              title={
                IS_STATIC_MODE
                  ? 'Reload latest daily market close prices'
                  : 'Refresh stock prices from Yahoo Finance'
              }
              aria-label={refreshingQuotes ? 'Refreshing market prices' : 'Refresh market prices'}
            >
              <Icon name="refresh" size={24} className={refreshingQuotes ? 'spin' : ''} />
            </button>

            <button
              id="btn-theme-toggle"
              type="button"
              className="md-icon-btn"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} size={24} />
            </button>
          </div>
        </header>

        {refreshingQuotes && (
          <div className="md-linear-progress" role="progressbar" aria-label="Refreshing quotes">
            <div className="md-linear-progress-bar" />
          </div>
        )}

        <main className="md-main">
          {/* Error Banner */}
          {errorBanner && (
            <div className="md-error-banner" role="alert">
              <div className="md-error-banner-body">
                <Icon name="error" size={24} />
                <span className="md-body-medium">{errorBanner}</span>
              </div>
              <div className="md-error-banner-actions">
                <button
                  type="button"
                  className="md-btn md-btn-destructive-text"
                  onClick={() => {
                    setErrorBanner(null);
                    if (notes.length === 0) {
                      void loadInitialPortfolio();
                    } else {
                      void loadQuotesForNotes(notes, true);
                    }
                  }}
                >
                  Retry
                </button>
                <button
                  type="button"
                  className="md-icon-btn"
                  onClick={() => setErrorBanner(null)}
                  aria-label="Dismiss error"
                >
                  <Icon name="close" size={20} />
                </button>
              </div>
            </div>
          )}

          {/* PORTFOLIO VIEW */}
          {activeTab === 'portfolio' && (
            <>
              {/* Prominent Coupon Distribution Alert Banner */}
              {urgentAlerts.length > 0 && (
                <section
                  className={`md-alert-banner${
                    notifications.dueTodayCount === 0 ? ' is-overdue' : ''
                  }`}
                  aria-label="Coupon Distribution Alerts"
                >
                  <div className="md-alert-banner-header">
                    <div className="md-alert-banner-title">
                      <Icon name="notifications_active" filled size={24} />
                      <span className="md-title-small">
                        {notifications.dueTodayCount > 0
                          ? `${notifications.dueTodayCount} Coupon Distribution${
                              notifications.dueTodayCount === 1 ? '' : 's'
                            } Due Today (${notifications.todayIso})`
                          : `${notifications.overdueCount} Unpaid Past-Due Coupon${
                              notifications.overdueCount === 1 ? '' : 's'
                            }`}
                      </span>
                    </div>

                    {notifications.permission === 'default' && (
                      <button
                        type="button"
                        className="md-btn md-btn-outlined"
                        onClick={() => void notifications.requestPermission()}
                      >
                        Enable Browser Alerts
                      </button>
                    )}
                  </div>

                  <div className="md-alert-banner-list">
                    {urgentAlerts.map((alert) => (
                      <div key={alert.id} className="md-alert-banner-row">
                        <div className="md-alert-banner-meta">
                          <span
                            className={`md-badge ${
                              alert.kind === 'DUE_TODAY' ? 'md-badge-primary' : 'md-badge-error'
                            }`}
                          >
                            {alert.kind === 'DUE_TODAY'
                              ? 'Due Today'
                              : `${Math.abs(alert.daysUntil)}d Overdue`}
                          </span>
                          <span className="md-title-small">{alert.noteName}</span>
                          <span className="md-body-small md-text-muted tabular-nums">
                            Month {alert.monthIndex}/{alert.totalMonths} · {alert.distributionDate}
                          </span>
                        </div>

                        <div className="md-alert-banner-right">
                          <span className="md-title-small tabular-nums">
                            {formatCurrency(alert.amount, alert.currency)}
                          </span>
                          <button
                            type="button"
                            className="md-btn md-btn-tonal has-leading-icon"
                            onClick={() =>
                              void handleToggleCouponPaid(
                                alert.noteId,
                                alert.distributionDate,
                                true
                              )
                            }
                          >
                            <Icon name="check" size={18} />
                            Mark Paid
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Loading Skeleton State */}
              {loading ? (
                <section className="md-section-stack" aria-label="Loading Portfolio">
                  <div className="md-linear-progress" role="progressbar" aria-label="Loading notes">
                    <div className="md-linear-progress-bar" />
                  </div>
                  <div className="md-summary-grid">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="md-skeleton-block"
                        style={{ height: 108 }}
                      />
                    ))}
                  </div>
                  <div className="md-skeleton-block" style={{ height: 220 }} />
                  <div className="md-skeleton-block" style={{ height: 220 }} />
                </section>
              ) : notes.length === 0 ? (
                <section className="md-empty-state" aria-label="Empty Portfolio">
                  <div className="md-empty-icon-circle">
                    <Icon name="account_balance_wallet" size={48} />
                  </div>
                  <h2 className="md-title-medium" style={{ margin: 0 }}>
                    Track your Fixed Coupon Notes with clarity
                  </h2>
                  <p className="md-body-medium md-empty-description">
                    Monitor underlying stock Strike and Knock-Out barriers automatically, view
                    worst-of exposure at a glance, and get notified on every monthly coupon
                    distribution date.
                  </p>
                  <div className="md-empty-actions">
                    <button
                      id="btn-empty-add"
                      type="button"
                      className="md-btn md-btn-filled has-leading-icon"
                      onClick={openNewNoteModal}
                    >
                      <Icon name="add" size={18} />
                      Add Your First FCN
                    </button>
                    <button
                      id="btn-empty-import"
                      type="button"
                      className="md-btn md-btn-tonal has-leading-icon"
                      onClick={() => setImportModalOpen(true)}
                    >
                      <Icon name="upload" size={18} />
                      Import Portfolio JSON
                    </button>
                    <button
                      id="btn-empty-load-samples"
                      type="button"
                      className="md-btn md-btn-outlined has-leading-icon"
                      onClick={() => void handleLoadSamples()}
                    >
                      <Icon name="auto_awesome" size={18} />
                      Load Sample Portfolio
                    </button>
                  </div>
                </section>
              ) : (
                <>
                  {/* KPI Summary Cards */}
                  <PortfolioSummary evaluations={evaluations} />

                  {/* M3 Filter Chips & Search Bar */}
                  <div className="md-toolbar">
                    <div className="md-chip-row" role="group" aria-label="Filter notes">
                      {(
                        [
                          ['ALL', 'All'],
                          ['ACTIVE', 'Active'],
                          ['BELOW_STRIKE', 'Below Strike'],
                          ['ABOVE_KO', 'Autocall Ready'],
                          ['CLOSED', 'Closed'],
                        ] as Array<[FilterMode, string]>
                      ).map(([mode, label]) => {
                        const selected = filter === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            className={`md-filter-chip${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => setFilter(mode)}
                          >
                            {selected && <Icon name="check" size={18} />}
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="md-search-bar">
                      <Icon name="search" size={20} />
                      <input
                        id="input-search"
                        type="search"
                        className="md-search-input"
                        placeholder="Filter note or ticker..."
                        aria-label="Filter note or ticker"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          className="md-icon-btn"
                          style={{ marginRight: -12 }}
                          aria-label="Clear search"
                          onClick={() => setSearchQuery('')}
                        >
                          <Icon name="close" size={20} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Notes List or Filtered Empty State */}
                  {filteredEvaluations.length === 0 ? (
                    <section className="md-empty-state" aria-label="No Matching Notes">
                      <div className="md-empty-icon-circle">
                        <Icon name="search_off" size={48} />
                      </div>
                      <h2 className="md-title-medium" style={{ margin: 0 }}>
                        No matching notes
                      </h2>
                      <p className="md-body-medium md-empty-description">
                        Try clearing your filter or search term to see all Fixed Coupon Notes.
                      </p>
                      <div className="md-empty-actions">
                        <button
                          type="button"
                          className="md-btn md-btn-tonal"
                          onClick={() => {
                            setFilter('ALL');
                            setSearchQuery('');
                          }}
                        >
                          Reset Filters
                        </button>
                      </div>
                    </section>
                  ) : (
                    <section className="md-notes-list" aria-label="Fixed Coupon Notes">
                      {filteredEvaluations.map((ev) => (
                        <NoteCard
                          key={ev.note.id}
                          evaluation={ev}
                          todayIso={notifications.todayIso}
                          onEdit={(note) => {
                            setEditingNote(note);
                            setModalOpen(true);
                          }}
                          onDelete={(id) => void handleDeleteNote(id)}
                          onToggleCouponPaid={(noteId, date, nextPaid) =>
                            void handleToggleCouponPaid(noteId, date, nextPaid)
                          }
                          onUpdateNoteStatus={(note, nextStatus) =>
                            void handleUpdateNoteStatus(note, nextStatus)
                          }
                          onSetManualPrice={(note, stockId, manualPrice) =>
                            void handleSetManualPrice(note, stockId, manualPrice)
                          }
                        />
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}

          {/* CALENDAR VIEW */}
          {activeTab === 'calendar' && (
            <CouponCalendarView
              notes={notes}
              todayIso={notifications.todayIso}
              onTogglePaid={(noteId, date, nextPaid) =>
                void handleToggleCouponPaid(noteId, date, nextPaid)
              }
              onAddNote={openNewNoteModal}
            />
          )}

          {/* ALERTS VIEW */}
          {activeTab === 'alerts' && (
            <NotificationCenter
              alerts={notifications.alerts}
              permission={notifications.permission}
              leadDays={notifications.leadDays}
              onChangeLeadDays={notifications.setLeadDays}
              onRequestPermission={notifications.requestPermission}
              onSendTest={notifications.sendTestNotification}
              onMarkCouponPaid={(noteId, date) =>
                void handleToggleCouponPaid(noteId, date, true)
              }
            />
          )}

          {/* DATA & SETTINGS VIEW */}
          {activeTab === 'settings' && (
            <div className="md-section-stack" aria-label="Data and Settings">
              {/* Appearance */}
              <section className="md-card-outlined md-settings-card">
                <div className="md-settings-card-header">
                  <h2 className="md-title-medium" style={{ margin: 0 }}>
                    Appearance
                  </h2>
                </div>
                <div className="md-list-item">
                  <div className="md-list-item-leading">
                    <div className="md-list-avatar is-secondary">
                      <Icon name={theme === 'dark' ? 'dark_mode' : 'light_mode'} size={20} />
                    </div>
                    <div className="md-list-item-text">
                      <span className="md-body-large">Dark Theme</span>
                      <span className="md-body-small md-text-muted">
                        Currently using {theme === 'dark' ? 'Dark' : 'Light'} Material Design 3
                        theme
                      </span>
                    </div>
                  </div>
                  <div className="md-list-item-trailing">
                    <label className="md-switch-control">
                      <span className="sr-only">Toggle dark theme</span>
                      <span className="md-switch">
                        <input
                          type="checkbox"
                          checked={theme === 'dark'}
                          onChange={toggleTheme}
                        />
                        <span className="md-switch-track">
                          <span className="md-switch-thumb">
                            {theme === 'dark' && <Icon name="check" size={18} />}
                          </span>
                        </span>
                      </span>
                    </label>
                  </div>
                </div>
              </section>

              {/* Portfolio Backup & Data */}
              <section className="md-card-outlined md-settings-card">
                <div className="md-settings-card-header">
                  <div>
                    <h2 className="md-title-medium" style={{ margin: 0 }}>
                      Portfolio Data &amp; Backup
                    </h2>
                    <p className="md-body-small md-text-muted" style={{ margin: '4px 0 0' }}>
                      Export, import, or populate sample Fixed Coupon Notes.
                    </p>
                  </div>
                </div>

                <div className="md-list-item">
                  <div className="md-list-item-leading">
                    <div className="md-list-avatar">
                      <Icon name="download" size={20} />
                    </div>
                    <div className="md-list-item-text">
                      <span className="md-body-large">Export Portfolio JSON</span>
                      <span className="md-body-small md-text-muted">
                        Download a backup of your {notes.length} note
                        {notes.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                  <div className="md-list-item-trailing">
                    <button
                      id="btn-export-json"
                      type="button"
                      className="md-btn md-btn-tonal has-leading-icon"
                      disabled={notes.length === 0}
                      onClick={handleExportJson}
                    >
                      <Icon name="download" size={18} />
                      Export JSON
                    </button>
                  </div>
                </div>

                <div className="md-list-item">
                  <div className="md-list-item-leading">
                    <div className="md-list-avatar is-secondary">
                      <Icon name="upload" size={20} />
                    </div>
                    <div className="md-list-item-text">
                      <span className="md-body-large">Import Portfolio JSON</span>
                      <span className="md-body-small md-text-muted">
                        Upload a .json backup file or paste JSON directly
                      </span>
                    </div>
                  </div>
                  <div className="md-list-item-trailing">
                    <button
                      id="btn-import-json"
                      type="button"
                      className="md-btn md-btn-outlined has-leading-icon"
                      onClick={() => setImportModalOpen(true)}
                    >
                      <Icon name="upload" size={18} />
                      Import JSON
                    </button>
                  </div>
                </div>

                <div className="md-list-item">
                  <div className="md-list-item-leading">
                    <div className="md-list-avatar is-tertiary">
                      <Icon name="auto_awesome" size={20} />
                    </div>
                    <div className="md-list-item-text">
                      <span className="md-body-large">Sample Portfolio</span>
                      <span className="md-body-small md-text-muted">
                        Add demo FCN notes including a coupon distribution due today
                      </span>
                    </div>
                  </div>
                  <div className="md-list-item-trailing">
                    <button
                      id="btn-load-samples"
                      type="button"
                      className="md-btn md-btn-outlined has-leading-icon"
                      onClick={() => void handleLoadSamples()}
                    >
                      <Icon name="auto_awesome" size={18} />
                      Load Samples
                    </button>
                  </div>
                </div>

                {pwa.canInstall && (
                  <div className="md-list-item">
                    <div className="md-list-item-leading">
                      <div className="md-list-avatar">
                        <Icon name="install_mobile" size={20} />
                      </div>
                      <div className="md-list-item-text">
                        <span className="md-body-large">Install App</span>
                        <span className="md-body-small md-text-muted">
                          Add FCN Tracker to your home screen for quick offline access
                        </span>
                      </div>
                    </div>
                    <div className="md-list-item-trailing">
                      <button
                        id="btn-install-pwa"
                        type="button"
                        className="md-btn md-btn-filled has-leading-icon"
                        onClick={() => void pwa.promptInstall()}
                      >
                        <Icon name="install_mobile" size={18} />
                        Install
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Floating Action Button (<600px) */}
      {showMobileFab && (
        <button
          id="btn-add-fcn-mobile"
          type="button"
          className="md-fab md-fab-mobile"
          onClick={openNewNoteModal}
          aria-label="Add Fixed Coupon Note"
          title="Add FCN"
        >
          <Icon name="add" size={24} />
        </button>
      )}

      {/* Compact Mobile Bottom Navigation Bar (<600px) */}
      <nav className="md-bottom-nav" aria-label="Bottom Navigation">
        {NAV_DESTINATIONS.map((dest) => {
          const isActive = activeTab === dest.id;
          const showBadge = dest.id === 'alerts' && alertBadgeCount > 0;
          return (
            <button
              key={dest.id}
              type="button"
              className={`md-bottom-nav-item${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(dest.id)}
            >
              <span className="md-bottom-nav-pill">
                <Icon name={dest.icon} filled={isActive} size={24} />
                {showBadge && <span className="md-bottom-nav-badge">{alertBadgeCount}</span>}
              </span>
              <span className="md-label-medium">{dest.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals / Bottom Sheets */}
      {modalOpen && (
        <NoteFormModal
          initialNote={editingNote}
          onClose={() => {
            setModalOpen(false);
            setEditingNote(null);
          }}
          onSave={handleSaveNote}
        />
      )}

      {importModalOpen && (
        <ImportModal
          onClose={() => setImportModalOpen(false)}
          onImport={handleImportNotes}
        />
      )}

      {/* M3 Snackbars */}
      {toasts.length > 0 && (
        <div className="md-snackbar-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="md-snackbar" role="status">
              <div className="md-snackbar-content">
                <span className="md-label-large">{t.title}</span>
                <span className="md-body-small">{t.body}</span>
              </div>
              <button
                type="button"
                className="md-snackbar-action md-label-large"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
