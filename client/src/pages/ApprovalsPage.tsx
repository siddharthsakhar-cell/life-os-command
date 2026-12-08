import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/date';
import type { PendingApproval } from '../types';

export const ApprovalsPage: React.FC = () => {
  const { refreshApprovalsCount, pushToast } = useApp();
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [loading, setLoading] = useState(true);

  const loadApprovals = useCallback(async () => {
    try {
      const list = await api.getApprovals().catch(() => []);
      setApprovals(list);
      await refreshApprovalsCount();
    } finally {
      setLoading(false);
    }
  }, [refreshApprovalsCount]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  const handleDecision = async (id: string, approve: boolean) => {
    const prev = approvals;
    setApprovals((cur) =>
      cur.map((a) =>
        a.id === id
          ? { ...a, status: approve ? 'approved' : 'rejected', resolvedAt: new Date().toISOString() }
          : a
      )
    );
    try {
      if (approve) {
        await api.approveAction(id);
        pushToast({ title: 'AI action approved & executed', tone: 'success' });
      } else {
        await api.rejectAction(id);
        pushToast({ title: 'AI action rejected', tone: 'info' });
      }
      await refreshApprovalsCount();
    } catch (err) {
      setApprovals(prev);
      pushToast({
        title: 'Action failed',
        message: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    }
  };

  const pending = approvals.filter((a) => a.status === 'pending');
  const resolved = approvals.filter((a) => a.status !== 'pending');

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div
        className="rounded-3xl border p-4 sm:p-5 flex items-center gap-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
          style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
        >
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">Single-Tap AI Permission Gate</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Standard reads and creates via Gemini MCP execute immediately. High-impact mutations (bulk deletes, order status changes, plan overwrites) wait here for your single tap.
          </p>
        </div>
      </div>

      {loading ? (
        <div
          className="rounded-3xl border p-8 text-center text-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          Loading approval queue...
        </div>
      ) : pending.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <ShieldAlert className="h-8 w-8 mx-auto opacity-60" style={{ color: 'var(--success)' }} />
          <p className="text-sm font-medium">No pending AI approvals</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            You&apos;re all caught up. High-impact Gemini MCP requests will appear here with Approve / Reject controls.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: 'var(--text-secondary)' }}>
            Waiting for Your Tap ({pending.length})
          </h3>
          {pending.map((item) => (
            <div
              key={item.id}
              className="rounded-3xl border p-5 space-y-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--warning)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  <span className="font-mono text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                    {item.toolName}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    via {item.requestedBy}
                  </span>
                </div>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {formatRelativeTime(item.createdAt)}
                </span>
              </div>

              <p className="text-sm font-medium">{item.actionSummary}</p>

              <pre
                className="rounded-2xl p-3 text-xs font-mono overflow-x-auto border"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
              >
                {JSON.stringify(item.payload, null, 2)}
              </pre>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleDecision(item.id, false)}
                  className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition active:scale-[0.97]"
                  style={{
                    backgroundColor: 'rgba(242, 139, 130, 0.14)',
                    borderColor: 'var(--danger)',
                    color: 'var(--danger)',
                  }}
                >
                  <XCircle className="h-4 w-4" />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(item.id, true)}
                  className="inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold transition active:scale-[0.97]"
                  style={{ backgroundColor: 'var(--success)', color: '#052E16' }}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Approve & Execute</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {resolved.length > 0 && (
        <div className="space-y-2.5 opacity-75">
          <h3 className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: 'var(--text-secondary)' }}>
            History
          </h3>
          {resolved.slice(0, 10).map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border p-3.5 flex items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="min-w-0">
                <div className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                  {item.toolName}
                </div>
                <div className="text-sm font-medium truncate">{item.actionSummary}</div>
              </div>
              <span
                className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize"
                style={{
                  backgroundColor: item.status === 'approved' ? 'rgba(129, 201, 149, 0.16)' : 'rgba(242, 139, 130, 0.16)',
                  color: item.status === 'approved' ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
