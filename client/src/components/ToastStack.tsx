import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCircle2, Flame, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  const navigate = useNavigate();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((t) => {
        const isOrder = t.category === 'orders' || t.tone === 'danger';
        const isSuccess = t.tone === 'success';
        const isWarning = t.tone === 'warning';

        return (
          <div
            key={t.id}
            onClick={() => {
              if (t.deepLink) {
                navigate(t.deepLink);
                dismissToast(t.id);
              }
            }}
            className={`pointer-events-auto animate-pop-in flex items-start gap-3 rounded-2xl border p-3.5 shadow-xl backdrop-blur-md transition-transform active:scale-[0.98] ${
              t.deepLink ? 'cursor-pointer' : ''
            }`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: isOrder
                ? 'var(--danger)'
                : isSuccess
                ? 'var(--success)'
                : isWarning
                ? 'var(--warning)'
                : 'var(--border-hairline)',
            }}
          >
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: isOrder
                  ? 'rgba(242, 139, 130, 0.16)'
                  : isSuccess
                  ? 'rgba(129, 201, 149, 0.16)'
                  : 'var(--accent-tint)',
                color: isOrder ? 'var(--danger)' : isSuccess ? 'var(--success)' : 'var(--accent)',
              }}
            >
              {isOrder ? (
                <Flame className="h-4 w-4" />
              ) : isSuccess ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : t.category === 'gemini' ? (
                <Sparkles className="h-4 w-4" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-snug" style={{ color: 'var(--text-primary)' }}>
                {t.title}
              </p>
              {t.message && (
                <p className="mt-0.5 text-xs line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                  {t.message}
                </p>
              )}
              {t.deepLink && (
                <p className="mt-1 text-[11px] font-medium" style={{ color: 'var(--accent)' }}>
                  Tap to open →
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                dismissToast(t.id);
              }}
              className="rounded-lg p-1 opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
