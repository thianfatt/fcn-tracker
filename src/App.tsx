import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  Download,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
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
import { NotificationCenter } from './components/NotificationCenter.tsx';
import { PortfolioSummary } from './components/PortfolioSummary.tsx';
import { NoteCard } from './components/NoteCard.tsx';
import { CouponCalendarView } from './components/CouponCalendarView.tsx';
import { NoteFormModal } from './components/NoteFormModal.tsx';

type ViewTab = 'portfolio' | 'calendar';
type FilterMode = 'ALL' | 'ACTIVE' | 'BELOW_STRIKE' | 'ABOVE_KO' | 'CLOSED';

interface ToastMessage {
  id: string;
  title: string;
  body: string;
}

export function App() {
  const [notes, setNotes] = useState<FixedCouponNote[]>([]);
  const [quotes, setQuotes] = useState<Record<string, StockQuote>>({});
  const [quotesUpdatedAt, setQuotesUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ViewTab>('portfolio');
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<FixedCouponNote | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const pushToast = useCallback((title: string, body: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, title, body }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const notifications = useCouponNotifications(notes, pushToast);
  const pwa = usePwaInstall();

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
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed) ? parsed : parsed?.notes;
      const merged = await importNotes(rawList, false);
      setNotes(merged);
      pushToast('Portfolio Imported', `Imported ${rawList.length} note(s).`);
      void loadQuotesForNotes(merged, false);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to import JSON file.');
    } finally {
      e.target.value = '';
    }
  }

  const urgentAlerts = notifications.alerts.filter(
    (a) => a.kind === 'DUE_TODAY' || a.kind === 'OVERDUE_UNPAID'
  );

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

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-group">
            <h1 className="brand-title">FCN Tracker</h1>
            <span className="brand-subtitle">
              {IS_STATIC_MODE ? 'On-Device Portfolio' : 'Fixed Coupon Note Portfolio'}
              {formattedUpdatedAt
                ? ` · ${IS_STATIC_MODE ? 'Close' : 'Quotes'} ${formattedUpdatedAt}`
                : ''}
            </span>
          </div>

          <div className="header-actions">
            {pwa.canInstall && (
              <button
                id="btn-install-pwa"
                type="button"
                className="btn"
                onClick={() => void pwa.promptInstall()}
                title="Install FCN Tracker on your device"
              >
                <Smartphone size={14} />
                Install App
              </button>
            )}

            <button
              id="btn-refresh-quotes"
              type="button"
              className="btn"
              disabled={refreshingQuotes || notes.length === 0}
              onClick={() => void loadQuotesForNotes(notes, true)}
              title={
                IS_STATIC_MODE
                  ? 'Reload latest daily market close prices'
                  : 'Refresh stock prices from Yahoo Finance'
              }
            >
              <RefreshCw size={14} className={refreshingQuotes ? 'spin' : ''} />
              {refreshingQuotes
                ? 'Refreshing...'
                : IS_STATIC_MODE
                  ? 'Reload Close Prices'
                  : 'Refresh Prices'}
            </button>

            <button
              id="btn-export-json"
              type="button"
              className="btn btn-icon"
              disabled={notes.length === 0}
              onClick={handleExportJson}
              title="Export portfolio JSON backup"
              aria-label="Export portfolio JSON"
            >
              <Download size={15} />
            </button>

            <button
              id="btn-import-json"
              type="button"
              className="btn btn-icon"
              onClick={() => fileInputRef.current?.click()}
              title="Import portfolio JSON"
              aria-label="Import portfolio JSON"
            >
              <Upload size={15} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFile(e)}
            />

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

            <button
              id="btn-add-fcn"
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingNote(null);
                setModalOpen(true);
              }}
            >
              <Plus size={15} />
              Add FCN
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {errorBanner && (
          <div
            className="form-error"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              className="btn btn-icon btn-sm btn-ghost"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Prominent Coupon Distribution Alert Banner */}
        {urgentAlerts.length > 0 && (
          <section className="coupon-banner" aria-label="Coupon Distribution Alerts">
            <div className="coupon-banner-header">
              <div className="coupon-banner-title">
                <BellRing size={16} />
                <span>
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
                  className="btn btn-sm"
                  onClick={() => void notifications.requestPermission()}
                >
                  Enable Browser Alerts
                </button>
              )}
            </div>

            <div className="coupon-banner-list">
              {urgentAlerts.map((alert) => (
                <div key={alert.id} className="coupon-banner-row">
                  <div className="coupon-banner-row-meta">
                    <span
                      className={`badge ${
                        alert.kind === 'DUE_TODAY' ? 'badge-warn' : 'badge-strike'
                      }`}
                    >
                      {alert.kind === 'DUE_TODAY'
                        ? 'Due Today'
                        : `${Math.abs(alert.daysUntil)}d Overdue`}
                    </span>
                    <strong>{alert.noteName}</strong>
                    <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                      Month {alert.monthIndex}/{alert.totalMonths} ·{' '}
                      <span className="mono">{alert.distributionDate}</span>
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <strong className="mono">
                      {formatCurrency(alert.amount, alert.currency)}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        void handleToggleCouponPaid(alert.noteId, alert.distributionDate, true)
                      }
                    >
                      <Check size={13} />
                      Mark Paid
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* KPI Summary Strip */}
        {notes.length > 0 && <PortfolioSummary evaluations={evaluations} />}

        {/* Navigation Tabs & Filters */}
        {notes.length > 0 && (
          <div className="toolbar">
            <div className="tab-group" role="tablist" aria-label="Views">
              <button
                id="tab-portfolio"
                type="button"
                role="tab"
                aria-selected={activeTab === 'portfolio'}
                className={`tab-btn ${activeTab === 'portfolio' ? 'active' : ''}`}
                onClick={() => setActiveTab('portfolio')}
              >
                Notes Portfolio ({notes.length})
              </button>
              <button
                id="tab-calendar"
                type="button"
                role="tab"
                aria-selected={activeTab === 'calendar'}
                className={`tab-btn ${activeTab === 'calendar' ? 'active' : ''}`}
                onClick={() => setActiveTab('calendar')}
              >
                12-Month Coupon Calendar
              </button>
            </div>

            {activeTab === 'portfolio' && (
              <div className="filter-group">
                {(
                  [
                    ['ALL', 'All'],
                    ['ACTIVE', 'Active'],
                    ['BELOW_STRIKE', 'Below Strike'],
                    ['ABOVE_KO', 'Autocall Ready'],
                    ['CLOSED', 'Closed'],
                  ] as Array<[FilterMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`filter-pill ${filter === mode ? 'active' : ''}`}
                    onClick={() => setFilter(mode)}
                  >
                    {label}
                  </button>
                ))}

                <div className="search-wrap">
                  <Search size={14} className="search-icon" />
                  <input
                    id="input-search"
                    type="search"
                    className="search-input"
                    placeholder="Filter note or ticker..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Main Workspace Body */}
        {loading ? (
          <div className="empty-state">
            <p>Loading Fixed Coupon Notes...</p>
          </div>
        ) : notes.length === 0 ? (
          <section className="empty-state" aria-label="Empty Portfolio">
            <h2>Track your Fixed Coupon Notes with clarity</h2>
            <p>
              Monitor underlying stock Strike and Knock-Out barriers automatically via Yahoo
              Finance, view worst-of exposure at a glance, and get notified on every monthly
              coupon distribution date.
            </p>
            <div className="empty-actions">
              <button
                id="btn-empty-add"
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditingNote(null);
                  setModalOpen(true);
                }}
              >
                <Plus size={15} />
                Add Your First FCN
              </button>
              <button
                id="btn-empty-import"
                type="button"
                className="btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                Import Portfolio JSON
              </button>
              <button
                id="btn-load-samples"
                type="button"
                className="btn"
                onClick={() => void handleLoadSamples()}
              >
                <Sparkles size={15} />
                Load Sample Portfolio
              </button>
            </div>
          </section>
        ) : activeTab === 'calendar' ? (
          <CouponCalendarView
            notes={notes}
            todayIso={notifications.todayIso}
            onTogglePaid={(noteId, date, nextPaid) =>
              void handleToggleCouponPaid(noteId, date, nextPaid)
            }
          />
        ) : filteredEvaluations.length === 0 ? (
          <div className="empty-state">
            <h2>No matching notes</h2>
            <p>Try clearing your filter or search term to see all Fixed Coupon Notes.</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setFilter('ALL');
                setSearchQuery('');
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <section className="notes-list" aria-label="Fixed Coupon Notes">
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
      </main>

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

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <div>
                <div className="toast-title">{t.title}</div>
                <div className="toast-body">{t.body}</div>
              </div>
              <button
                type="button"
                className="btn btn-icon btn-sm"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255,255,255,0.75)',
                }}
                aria-label="Dismiss toast"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
