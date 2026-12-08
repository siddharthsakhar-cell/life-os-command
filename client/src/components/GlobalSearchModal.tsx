import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Briefcase,
  CheckSquare,
  FileText,
  Search,
  Sparkles,
  Smile,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type { SearchResults } from '../types';

export const GlobalSearchModal: React.FC = () => {
  const { searchOpen, setSearchOpen } = useApp();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResults>({
    tasks: [],
    notes: [],
    orders: [],
    memories: [],
    plans: [],
    daily: [],
  });

  useEffect(() => {
    if (searchOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ tasks: [], notes: [], orders: [], memories: [], plans: [], daily: [] });
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.searchAll(trimmed);
        setResults({
          tasks: res.tasks || [],
          notes: res.notes || [],
          orders: res.orders || [],
          memories: res.memories || [],
          plans: res.plans || [],
          daily: res.daily || [],
        });
      } catch {
        // Fallback client-side search across individual endpoints
        const q = trimmed.toLowerCase();
        const [tasks, notes, orders, memories, plans, daily] = await Promise.all([
          api.getTasks().catch(() => []),
          api.getNotes().catch(() => []),
          api.getOrders().catch(() => []),
          api.getMemories().catch(() => []),
          api.getGeminiPlans().catch(() => []),
          api.getDailyEntries().catch(() => []),
        ]);
        setResults({
          tasks: tasks.filter((t) => `${t.title} ${t.notes}`.toLowerCase().includes(q)).slice(0, 5),
          notes: notes.filter((n) => `${n.title} ${n.content}`.toLowerCase().includes(q)).slice(0, 5),
          orders: orders
            .filter((o) => `${o.title} ${o.clientName} ${o.details}`.toLowerCase().includes(q))
            .slice(0, 5),
          memories: memories
            .filter((m) => `${m.title} ${m.content} ${m.category}`.toLowerCase().includes(q))
            .slice(0, 5),
          plans: plans.filter((p) => `${p.title} ${p.content}`.toLowerCase().includes(q)).slice(0, 5),
          daily: daily
            .filter((d) => `${d.primaryGoal} ${d.note} ${d.activities.join(' ')}`.toLowerCase().includes(q))
            .slice(0, 5),
        });
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [query, searchOpen]);

  if (!searchOpen) return null;

  const go = (path: string) => {
    setSearchOpen(false);
    navigate(path);
  };

  const totalCount =
    results.tasks.length +
    results.notes.length +
    results.orders.length +
    results.memories.length +
    results.plans.length +
    results.daily.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm px-4 pt-16 sm:pt-24"
      onClick={() => setSearchOpen(false)}
    >
      <div
        className="animate-pop-in w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 px-4 py-3.5 border-b"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <Search className="h-5 w-5 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, notes, orders, 5-year memory, Gemini plans, daily logs..."
            className="w-full bg-transparent text-[15px] outline-none placeholder:opacity-60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-full p-1 hover:bg-white/10"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <kbd
            className="hidden sm:inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-mono border"
            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
          {!query.trim() ? (
            <div className="py-8 text-center">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Type to search across your entire Life OS workspace.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {[
                  { label: 'Archery', q: 'Archery' },
                  { label: 'CA Study', q: 'CA' },
                  { label: 'Video Order', q: 'Video' },
                  { label: 'Gemini Plans', q: 'Plan' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setQuery(chip.q)}
                    className="rounded-full px-3 py-1 text-xs font-medium transition active:scale-[0.98]"
                    style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : loading ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              Searching workspace...
            </p>
          ) : totalCount === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              No results found for &ldquo;{query}&rdquo;
            </p>
          ) : (
            <>
              {results.tasks.length > 0 && (
                <ResultGroup
                  title="Tasks"
                  icon={<CheckSquare className="h-4 w-4" />}
                  items={results.tasks.map((t) => ({
                    id: t.id,
                    title: t.title,
                    sub: t.dueDate ? `Due ${t.dueDate}` : 'Task',
                    onClick: () => go(`/tasks?id=${t.id}`),
                  }))}
                />
              )}
              {results.notes.length > 0 && (
                <ResultGroup
                  title="Notes"
                  icon={<FileText className="h-4 w-4" />}
                  items={results.notes.map((n) => ({
                    id: n.id,
                    title: n.title || 'Untitled Note',
                    sub: n.source === 'gemini' ? 'Saved by Gemini' : 'Manual note',
                    onClick: () => go(`/notes?id=${n.id}`),
                  }))}
                />
              )}
              {results.orders.length > 0 && (
                <ResultGroup
                  title="Orders"
                  icon={<Briefcase className="h-4 w-4" />}
                  items={results.orders.map((o) => ({
                    id: o.id,
                    title: `${o.title} — ${o.clientName}`,
                    sub: `${o.category.toUpperCase()} • ${o.price} • ${o.status.replace('_', ' ')}`,
                    onClick: () => go(`/orders?tab=${o.category}&id=${o.id}`),
                  }))}
                />
              )}
              {results.memories.length > 0 && (
                <ResultGroup
                  title="5-Year Memory Vault"
                  icon={<Brain className="h-4 w-4" />}
                  items={results.memories.map((m) => ({
                    id: m.id,
                    title: m.title,
                    sub: m.category,
                    onClick: () => go('/home/memory'),
                  }))}
                />
              )}
              {results.plans.length > 0 && (
                <ResultGroup
                  title="Gemini Saved Plans"
                  icon={<Sparkles className="h-4 w-4" />}
                  items={results.plans.map((p) => ({
                    id: p.id,
                    title: p.title,
                    sub: `${p.planDate} ${p.planTime}`,
                    onClick: () => go('/home/gemini-notes'),
                  }))}
                />
              )}
              {results.daily.length > 0 && (
                <ResultGroup
                  title="Daily Journal"
                  icon={<Smile className="h-4 w-4" />}
                  items={results.daily.map((d) => ({
                    id: d.id,
                    title: d.primaryGoal || d.note.slice(0, 60) || `Check-in ${d.entryDate}`,
                    sub: `${d.entryDate} • ${d.sleepHours}h sleep`,
                    onClick: () => go('/daily'),
                  }))}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const ResultGroup: React.FC<{
  title: string;
  icon: React.ReactNode;
  items: Array<{ id: string; title: string; sub: string; onClick: () => void }>;
}> = ({ title, icon, items }) => (
  <div>
    <div className="flex items-center gap-2 px-2 pb-1.5 text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
      {icon}
      <span>{title}</span>
    </div>
    <div className="space-y-1">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          className="w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition hover:opacity-90 active:scale-[0.99]"
          style={{ backgroundColor: 'var(--bg-pill)' }}
        >
          <span className="truncate text-sm font-medium">{item.title}</span>
          <span className="shrink-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {item.sub}
          </span>
        </button>
      ))}
    </div>
  </div>
);
