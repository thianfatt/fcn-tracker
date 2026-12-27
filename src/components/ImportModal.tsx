import { useRef, useState } from 'react';
import type { NoteCreateInput } from '../../shared/types.ts';
import { Icon } from './Icon.tsx';

interface ImportModalProps {
  onClose: () => void;
  onImport: (notes: Partial<NoteCreateInput>[], replace: boolean) => Promise<void>;
}

export function ImportModal({ onClose, onImport }: ImportModalProps) {
  const [pastedText, setPastedText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function parseAndImport(rawText: string) {
    setError(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Please paste valid portfolio JSON or choose a .json file.');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      setError('Invalid JSON format. Please make sure you copied the full JSON block.');
      return;
    }

    const rawList = Array.isArray(parsed)
      ? parsed
      : (parsed as { notes?: unknown })?.notes;

    if (!Array.isArray(rawList) || rawList.length === 0) {
      setError('JSON must contain a non-empty array of Fixed Coupon Notes.');
      return;
    }

    setBusy(true);
    try {
      await onImport(rawList as Partial<NoteCreateInput>[], replaceExisting);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to import notes.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await parseAndImport(text);
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div
      className="md-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="md-sheet-dialog is-compact">
        <div className="md-sheet-handle-wrap" aria-hidden="true">
          <div className="md-sheet-handle" />
        </div>

        <div className="md-dialog-header">
          <h2 className="md-headline-small" id="import-modal-title" style={{ margin: 0 }}>
            Import Portfolio JSON
          </h2>
          <button
            type="button"
            className="md-icon-btn"
            aria-label="Close import modal"
            onClick={onClose}
          >
            <Icon name="close" size={24} />
          </button>
        </div>

        <div className="md-dialog-body">
          {error && (
            <div className="md-error-banner" role="alert">
              <div className="md-error-banner-body">
                <Icon name="error" size={20} />
                <span className="md-body-medium">{error}</span>
              </div>
              <button
                type="button"
                className="md-icon-btn"
                aria-label="Dismiss error"
                onClick={() => setError(null)}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
          )}

          <section className="md-form-section">
            <h3 className="md-title-medium" style={{ margin: 0 }}>
              Option 1 — Upload Backup File
            </h3>
            <div>
              <button
                id="btn-choose-json-file"
                type="button"
                className="md-btn md-btn-tonal has-leading-icon"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Icon name="upload_file" size={18} />
                Choose .json File
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={(e) => void handleFileSelect(e)}
              />
            </div>
          </section>

          <section className="md-form-section">
            <h3 className="md-title-medium" style={{ margin: 0 }}>
              Option 2 — Paste Portfolio JSON
            </h3>
            <div className="md-field">
              <label className="md-field-label" htmlFor="field-paste-json">
                Paste exported JSON directly (great for mobile setup)
              </label>
              <textarea
                id="field-paste-json"
                className="md-textarea code-mono"
                rows={6}
                placeholder='{"notes": [...]}'
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
              />
            </div>

            <label className="md-switch-control">
              <span className="md-switch">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                />
                <span className="md-switch-track">
                  <span className="md-switch-thumb">
                    {replaceExisting && <Icon name="check" size={18} />}
                  </span>
                </span>
              </span>
              <span className="md-body-medium">
                Replace existing notes instead of adding to them
              </span>
            </label>
          </section>
        </div>

        <div className="md-dialog-footer">
          <span className="md-body-small md-text-muted">Saved privately on your device.</span>
          <div className="md-dialog-footer-actions">
            <button type="button" className="md-btn md-btn-text" onClick={onClose}>
              Cancel
            </button>
            <button
              id="btn-import-pasted"
              type="button"
              className="md-btn md-btn-filled has-leading-icon"
              disabled={busy || !pastedText.trim()}
              onClick={() => void parseAndImport(pastedText)}
            >
              <Icon name="content_paste_go" size={18} />
              {busy ? 'Importing...' : 'Import Pasted JSON'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
