import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Laptop, Share, Smartphone, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

type DeviceTab = 'ios' | 'android' | 'windows' | 'mac';

function detectDevice(): DeviceTab {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/macintosh|mac os x/.test(ua)) return 'mac';
  return 'windows';
}

export const InstallAppModal: React.FC = () => {
  const { installModalOpen, setInstallModalOpen, canInstallApp, installApp } = useApp();
  const detected = useMemo(() => detectDevice(), []);
  const [tab, setTab] = useState<DeviceTab>(detected);
  const [copied, setCopied] = useState(false);

  if (!installModalOpen) return null;

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const copyLink = () => {
    navigator.clipboard.writeText(appUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="w-full max-w-md rounded-3xl border p-5 shadow-2xl space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
            >
              <Download className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Install Life OS App</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Works on iPhone, Android, Windows &amp; MacBook
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setInstallModalOpen(false)}
            className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {canInstallApp && (
          <button
            type="button"
            onClick={installApp}
            className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <Download className="h-4 w-4" />
            <span>Install Now (1-Click)</span>
          </button>
        )}

        {/* Device Tabs */}
        <div
          className="grid grid-cols-4 gap-1 rounded-2xl border p-1"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
        >
          {(
            [
              { id: 'ios', label: 'iPhone', icon: Smartphone },
              { id: 'android', label: 'Android', icon: Smartphone },
              { id: 'windows', label: 'Windows', icon: Laptop },
              { id: 'mac', label: 'MacBook', icon: Laptop },
            ] as Array<{ id: DeviceTab; label: string; icon: typeof Smartphone }>
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="rounded-xl py-1.5 text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--accent-tint)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Instructions per Device */}
        <div
          className="rounded-2xl border p-4 text-xs space-y-2 leading-relaxed"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-hairline)' }}
        >
          {tab === 'ios' && (
            <>
              <div className="font-semibold text-[var(--accent)]">iPhone / iPad (Safari):</div>
              <p>
                1. Open this link in <strong>Safari</strong>.
              </p>
              <p className="flex items-center gap-1.5">
                2. Tap the <strong>Share</strong> button <Share className="inline h-3.5 w-3.5 text-[var(--accent)]" /> at the bottom.
              </p>
              <p>
                3. Scroll and tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.
              </p>
            </>
          )}
          {tab === 'android' && (
            <>
              <div className="font-semibold text-[var(--accent)]">Android (Chrome / Edge):</div>
              <p>1. Open this link in Chrome or Edge.</p>
              <p>
                2. Tap the <strong>⋮ Menu</strong> (top-right) → <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
              </p>
              <p>3. Confirm <strong>Install</strong> — it installs like a native app with Push Alerts.</p>
            </>
          )}
          {tab === 'windows' && (
            <>
              <div className="font-semibold text-[var(--accent)]">Windows (Chrome / Edge):</div>
              <p>1. Look at the right side of the browser address bar.</p>
              <p>
                2. Click the <strong>Install App</strong> icon (or <strong>⋮ / ⋯ Menu → Apps → Install this site as an app</strong>).
              </p>
              <p>3. Pin to Taskbar or Start Menu for 1-click launch.</p>
            </>
          )}
          {tab === 'mac' && (
            <>
              <div className="font-semibold text-[var(--accent)]">MacBook (Safari / Chrome):</div>
              <p>
                • <strong>Safari (macOS Sonoma+):</strong> Click <strong>File → Add to Dock</strong> in the top menu bar.
              </p>
              <p>
                • <strong>Chrome / Edge:</strong> Click the <strong>Install</strong> icon in the address bar → <strong>Install</strong>.
              </p>
            </>
          )}
        </div>

        {/* Copy App Link */}
        <div
          className="flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
        >
          <span className="truncate font-mono text-[var(--text-secondary)]">{appUrl}</span>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--accent)]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
