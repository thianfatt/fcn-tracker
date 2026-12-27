import { useRef, useState } from 'react';
import { ClipboardPaste, Upload, X } from 'lucide-react';
import type { NoteCreateInput } from '../../shared/types.ts';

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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h2 className="modal-title" id="import-modal-title">
            Import Portfolio JSON
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close import modal"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="form-error">{error}</div>}

          <section className="form-section">
            <h3 className="form-section-title">Option 1 — Upload Backup File</h3>
            <div>
              <button
                id="btn-choose-json-file"
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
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

          <section className="form-section">
            <h3 className="form-section-title">Option 2 — Paste Portfolio JSON</h3>
            <div className="field">
              <label htmlFor="field-paste-json">
                Paste exported JSON directly (great for mobile setup)
              </label>
              <textarea
                id="field-paste-json"
                className="mono"
                rows={6}
                placeholder='{"notes": [...]}'
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                style={{ fontSize: 12 }}
              />
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              Replace existing notes instead of adding to them
            </label>
          </section>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Saved privately on your device.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              id="btn-import-pasted"
              type="button"
              className="btn btn-primary"
              disabled={busy || !pastedText.trim()}
              onClick={() => void parseAndImport(pastedText)}
            >
              <ClipboardPaste size={14} />
              {busy ? 'Importing...' : 'Import Pasted JSON'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
