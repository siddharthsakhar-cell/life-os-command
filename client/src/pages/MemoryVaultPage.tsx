import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Brain, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/date';
import type { MemoryCategory, MemoryItem } from '../types';

const MEMORY_CATEGORIES: MemoryCategory[] = [
  'Archery Technique',
  'Daily Routine & Sleep',
  'Digital Skills',
  'Studies',
  'Business Goals',
  'General',
];

export const MemoryVaultPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | MemoryCategory>('All');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [category, setCategory] = useState<MemoryCategory>('Archery Technique');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');

  const loadMemories = useCallback(async () => {
    try {
      const list = await api.getMemories().catch(() => []);
      setMemories(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemories();
  }, [loadMemories]);

  const openModal = useCallback((item?: MemoryItem) => {
    if (item) {
      setEditing(item);
      setCategory(item.category);
      setTitle(item.title);
      setContent(item.content);
      setTagsText((item.tags || []).join(', '));
    } else {
      setEditing(null);
      setCategory('Archery Technique');
      setTitle('');
      setContent('');
      setTagsText('');
    }
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openModal();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, openModal]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const payload = {
      category,
      title: title.trim(),
      content: content.trim(),
      tags,
      gimicoSynced: editing?.gimicoSynced ?? false,
    };

    if (editing) {
      const prev = memories;
      setMemories((cur) => cur.map((m) => (m.id === editing.id ? { ...m, ...payload } : m)));
      setModalOpen(false);
      try {
        const updated = await api.updateMemory(editing.id, payload);
        setMemories((cur) => cur.map((m) => (m.id === editing.id ? updated : m)));
        pushToast({ title: 'Memory updated', tone: 'success' });
      } catch {
        setMemories(prev);
        pushToast({ title: 'Failed to update memory', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: MemoryItem = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setMemories((cur) => [optimistic, ...cur]);
    setModalOpen(false);

    try {
      const created = await api.createMemory(payload);
      setMemories((cur) => cur.map((m) => (m.id === tempId ? created : m)));
      pushToast({ title: 'Saved to 5-Year Memory Vault', tone: 'success' });
    } catch {
      setMemories((cur) => cur.filter((m) => m.id !== tempId));
      pushToast({ title: 'Failed to save memory', tone: 'danger' });
    }
  };

  const handleDelete = async (id: string) => {
    const prev = memories;
    setMemories((cur) => cur.filter((m) => m.id !== id));
    try {
      await api.deleteMemory(id);
      pushToast({ title: 'Memory removed', tone: 'info' });
    } catch {
      setMemories(prev);
      pushToast({ title: 'Could not delete memory', tone: 'danger' });
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (catFilter !== 'All' && m.category !== catFilter) return false;
      if (!q) return true;
      return `${m.title} ${m.content} ${m.category} ${(m.tags || []).join(' ')}`.toLowerCase().includes(q);
    });
  }, [memories, catFilter, search]);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Search + Gimico Sync + Add */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex items-center gap-2.5 flex-1 min-w-[220px] rounded-full border px-4 py-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search 5-year memories, archery cues, CA notes..."
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Memory</span>
          </button>
        </div>
      </div>

      {/* Category Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(['All', ...MEMORY_CATEGORIES] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCatFilter(cat)}
            className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium border transition"
            style={{
              backgroundColor: catFilter === cat ? 'var(--accent-tint)' : 'var(--bg-surface)',
              borderColor: catFilter === cat ? 'var(--accent)' : 'var(--border-hairline)',
              color: catFilter === cat ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Memory Cards */}
      {loading ? (
        <div
          className="rounded-3xl border p-8 text-center text-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          Loading 5-Year Memory Vault...
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <Brain className="h-8 w-8 mx-auto opacity-60" style={{ color: 'var(--accent)' }} />
          <p className="text-sm font-medium">No memories stored in this category yet</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Save long-term insights across archery, sleep routines, studies & business goals.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((mem) => (
            <div
              key={mem.id}
              className="rounded-3xl border p-5 flex flex-col justify-between gap-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                  >
                    {mem.category}
                  </span>
                  {mem.gimicoSynced && (
                    <span className="text-[10px] font-mono" style={{ color: 'var(--success)' }}>
                      Gimico Linked
                    </span>
                  )}
                </div>
                <h3 className="text-base font-semibold">{mem.title}</h3>
                <p className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
                  {mem.content}
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                {mem.tags && mem.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {mem.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full px-2 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {formatRelativeTime(mem.updatedAt)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(mem)}
                      className="rounded-lg p-1.5 hover:bg-white/10"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(mem.id)}
                      className="rounded-lg p-1.5 hover:bg-white/10"
                      style={{ color: 'var(--danger)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="animate-pop-in w-full max-w-lg rounded-3xl border p-5 space-y-4 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">{editing ? 'Edit Memory' : 'Add to 5-Year Vault'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              {MEMORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Memory title..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <textarea
              rows={4}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Long-term reference details, cues, or milestones..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Tags (comma separated)"
              className="w-full rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full px-4 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)' }}>
                Cancel
              </button>
              <button type="submit" className="rounded-full px-5 py-2 text-xs font-semibold" style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}>
                {editing ? 'Update Memory' : 'Save Memory'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
