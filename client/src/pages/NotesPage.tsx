import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  Check,
  CheckSquare,
  Code2,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  List,
  Pin,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/date';
import type { NoteItem } from '../types';

const COLOR_TAGS = [
  { name: 'Blue', hex: '#A8C7FA' },
  { name: 'Green', hex: '#81C995' },
  { name: 'Amber', hex: '#FDD663' },
  { name: 'Coral', hex: '#F28B82' },
  { name: 'Purple', hex: '#C58AF9' },
  { name: 'Slate', hex: '#9AA0A6' },
];

export const NotesPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetId = searchParams.get('id');

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'active' | 'gemini' | 'archived'>('active');

  // Editor state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [colorTag, setColorTag] = useState('#A8C7FA');
  const [pinned, setPinned] = useState(false);
  const [archived, setArchived] = useState(false);
  const [previewMode, setPreviewMode] = useState<'edit' | 'preview'>('edit');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadNotes = useCallback(async () => {
    try {
      const list = await api.getNotes().catch(() => []);
      setNotes(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const openNote = useCallback((note: NoteItem) => {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setTagsText((note.tags || []).join(', '));
    setColorTag(note.colorTag || '#A8C7FA');
    setPinned(note.pinned);
    setArchived(note.archived);
    setPreviewMode('edit');
    setEditorOpen(true);
  }, []);

  const startNewNote = useCallback((openModal = true) => {
    setSelectedId(null);
    setTitle('');
    setContent('');
    setTagsText('');
    setColorTag('#A8C7FA');
    setPinned(false);
    setArchived(false);
    setPreviewMode('edit');
    setEditorOpen(openModal);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      startNewNote(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, startNewNote]);

  useEffect(() => {
    if (targetId && notes.length > 0) {
      const found = notes.find((n) => n.id === targetId);
      if (found) openNote(found);
    }
  }, [targetId, notes, openNote]);

  const insertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => (prev ? `${prev}\n${snippet}` : snippet));
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const before = content.slice(0, start);
    const after = content.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const next = `${before}${prefix}${snippet}${after}`;
    setContent(next);
    setTimeout(() => {
      el.focus();
      const pos = (before + prefix + snippet).length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      title: title.trim() || 'Untitled Note',
      content,
      tags,
      colorTag,
      pinned,
      archived,
      source: 'manual' as const,
    };

    if (selectedId) {
      const existing = notes.find((n) => n.id === selectedId);
      const prev = notes;
      setNotes((cur) =>
        cur.map((n) =>
          n.id === selectedId
            ? { ...n, ...payload, source: existing?.source || 'manual', updatedAt: new Date().toISOString() }
            : n
        )
      );
      try {
        const updated = await api.updateNote(selectedId, {
          ...payload,
          source: existing?.source || 'manual',
        });
        setNotes((cur) => cur.map((n) => (n.id === selectedId ? updated : n)));
        pushToast({ title: 'Note saved', tone: 'success' });
      } catch {
        setNotes(prev);
        pushToast({ title: 'Failed to save note', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: NoteItem = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setNotes((cur) => [optimistic, ...cur]);
    setSelectedId(tempId);

    try {
      const created = await api.createNote(payload);
      setNotes((cur) => cur.map((n) => (n.id === tempId ? created : n)));
      setSelectedId(created.id);
      pushToast({ title: 'Note created', tone: 'success' });
    } catch {
      setNotes((cur) => cur.filter((n) => n.id !== tempId));
      pushToast({ title: 'Failed to create note', tone: 'danger' });
    }
  };

  const togglePin = async (note: NoteItem) => {
    const nextPinned = !note.pinned;
    setNotes((cur) => cur.map((n) => (n.id === note.id ? { ...n, pinned: nextPinned } : n)));
    if (selectedId === note.id) setPinned(nextPinned);
    try {
      await api.updateNote(note.id, { pinned: nextPinned });
    } catch {
      // revert silently on error
      loadNotes();
    }
  };

  const toggleArchive = async (note: NoteItem) => {
    const nextArch = !note.archived;
    setNotes((cur) => cur.map((n) => (n.id === note.id ? { ...n, archived: nextArch } : n)));
    if (selectedId === note.id) setArchived(nextArch);
    try {
      await api.updateNote(note.id, { archived: nextArch });
      pushToast({ title: nextArch ? 'Note archived' : 'Note restored', tone: 'info' });
    } catch {
      loadNotes();
    }
  };

  const handleDelete = async (id: string) => {
    const prev = notes;
    setNotes((cur) => cur.filter((n) => n.id !== id));
    if (selectedId === id) startNewNote(false);
    try {
      await api.deleteNote(id);
      pushToast({ title: 'Note deleted', tone: 'info' });
    } catch {
      setNotes(prev);
      pushToast({ title: 'Could not delete note', tone: 'danger' });
    }
  };

  const toggleChecklistLine = async (lineIdx: number) => {
    const lines = content.split('\n');
    const line = lines[lineIdx];
    if (!line) return;
    if (/^\s*-\s+\[\s\]\s+/.test(line)) {
      lines[lineIdx] = line.replace(/-\s+\[\s\]/, '- [x]');
    } else if (/^\s*-\s+\[[xX]\]\s+/.test(line)) {
      lines[lineIdx] = line.replace(/-\s+\[[xX]\]/, '- [ ]');
    }
    const nextContent = lines.join('\n');
    setContent(nextContent);
    if (selectedId) {
      setNotes((cur) => cur.map((n) => (n.id === selectedId ? { ...n, content: nextContent } : n)));
      api.updateNote(selectedId, { content: nextContent }).catch(() => {});
    }
  };

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (filter === 'archived' && !n.archived) return false;
      if (filter !== 'archived' && n.archived) return false;
      if (filter === 'gemini' && n.source !== 'gemini') return false;
      if (!q) return true;
      return `${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q);
    });
  }, [notes, search, filter]);

  const pinnedNotes = filteredNotes.filter((n) => n.pinned);
  const otherNotes = filteredNotes.filter((n) => !n.pinned);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Top Search + Filter + New Note Bar */}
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
            placeholder="Search notes, tags, prompts..."
            className="w-full bg-transparent text-sm outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="opacity-60 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(['active', 'gemini', 'archived'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className="rounded-full px-3.5 py-1.5 text-xs font-medium capitalize border transition"
              style={{
                backgroundColor: filter === f ? 'var(--accent-tint)' : 'var(--bg-surface)',
                borderColor: filter === f ? 'var(--accent)' : 'var(--border-hairline)',
                color: filter === f ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {f === 'gemini' ? 'Saved by Gemini' : f}
            </button>
          ))}
          <button
            type="button"
            onClick={() => startNewNote(true)}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Note</span>
          </button>
        </div>
      </div>

      {/* Desktop Split-Pane: Notes Grid/List (left 6 cols) + Live Structured Editor (right 6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 space-y-5">
          {loading ? (
            <div
              className="rounded-3xl border p-8 text-center text-sm"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
            >
              Loading notes...
            </div>
          ) : filteredNotes.length === 0 ? (
            <div
              className="rounded-3xl border p-8 text-center space-y-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <p className="text-sm font-medium">No notes match this view</p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Create a structured note with headings, checklists, or AI prompt blocks.
              </p>
            </div>
          ) : (
            <>
              {pinnedNotes.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    <Pin className="h-3.5 w-3.5" /> Pinned
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                    {pinnedNotes.map((note) => (
                      <NoteCard
                        key={note.id}
                        note={note}
                        active={selectedId === note.id}
                        highlighted={targetId === note.id}
                        onOpen={() => openNote(note)}
                        onTogglePin={() => togglePin(note)}
                        onToggleArchive={() => toggleArchive(note)}
                        onDelete={() => handleDelete(note.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {otherNotes.length > 0 && (
                <div className="space-y-2.5">
                  {pinnedNotes.length > 0 && (
                    <div className="px-1 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                      Notes
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                    {otherNotes.map((note) => (
                      <NoteCard
                        key={note.id}
                        note={note}
                        active={selectedId === note.id}
                        highlighted={targetId === note.id}
                        onOpen={() => openNote(note)}
                        onTogglePin={() => togglePin(note)}
                        onToggleArchive={() => toggleArchive(note)}
                        onDelete={() => handleDelete(note.id)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Structured Editor + Live Checklist Preview */}
        <div
          className={`lg:col-span-6 ${
            editorOpen
              ? 'fixed inset-0 z-50 bg-black/65 backdrop-blur-sm p-4 overflow-y-auto lg:static lg:bg-transparent lg:backdrop-blur-none lg:p-0'
              : 'hidden lg:block'
          }`}
        >
          <form
            onSubmit={handleSave}
            className="rounded-3xl border p-5 space-y-4 lg:sticky lg:top-20 shadow-xl lg:shadow-none"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: colorTag }} />
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  {selectedId ? 'Edit Note' : 'New Structured Note'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewMode((m) => (m === 'edit' ? 'preview' : 'edit'))}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition"
                  style={{
                    backgroundColor: previewMode === 'preview' ? 'var(--accent-tint)' : 'var(--bg-pill)',
                    color: previewMode === 'preview' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{previewMode === 'preview' ? 'Edit' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPinned((p) => !p)}
                  className="rounded-full p-2 transition"
                  style={{
                    backgroundColor: pinned ? 'var(--accent-tint)' : 'var(--bg-pill)',
                    color: pinned ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                  title="Pin note"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="lg:hidden rounded-full p-2 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Note title..."
              className="w-full bg-transparent text-lg font-semibold outline-none placeholder:opacity-50"
            />

            {/* Formatting Toolbar */}
            <div
              className="flex flex-wrap items-center gap-1 rounded-2xl border p-1.5"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              {[
                { label: 'H1', icon: Heading1, snippet: '# ' },
                { label: 'H2', icon: Heading2, snippet: '## ' },
                { label: 'H3', icon: Heading3, snippet: '### ' },
                { label: 'Checklist', icon: CheckSquare, snippet: '- [ ] ' },
                { label: 'Bullet', icon: List, snippet: '- ' },
                { label: 'Code / Prompt', icon: Code2, snippet: '```prompt\n\n```' },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.label}
                    type="button"
                    onClick={() => {
                      setPreviewMode('edit');
                      insertSnippet(tool.snippet);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium hover:bg-white/10 transition"
                    style={{ color: 'var(--text-primary)' }}
                    title={tool.label}
                  >
                    <Icon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span className="hidden sm:inline">{tool.label}</span>
                  </button>
                );
              })}
            </div>

            {previewMode === 'edit' ? (
              <textarea
                ref={textareaRef}
                rows={11}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write with # headings, - [ ] checklists, - bullets, or ```code``` blocks..."
                className="w-full rounded-2xl border p-3.5 text-sm leading-relaxed outline-none resize-y font-sans"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
            ) : (
              <div
                className="min-h-[260px] max-h-[420px] overflow-y-auto rounded-2xl border p-4 space-y-2"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <MarkdownPreview content={content} onToggleCheck={toggleChecklistLine} />
              </div>
            )}

            {/* Color Tags & Text Tags */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {COLOR_TAGS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setColorTag(c.hex)}
                    className="h-6 w-6 rounded-full border-2 transition active:scale-90"
                    style={{
                      backgroundColor: c.hex,
                      borderColor: colorTag === c.hex ? 'var(--text-primary)' : 'transparent',
                    }}
                    title={c.name}
                  />
                ))}
              </div>

              <div
                className="flex items-center gap-1.5 flex-1 min-w-[160px] rounded-xl border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <Tag className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="tags, comma, separated"
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => startNewNote(true)}
                className="rounded-full px-3.5 py-2 text-xs font-medium"
                style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
              >
                Clear / New
              </button>
              <button
                type="submit"
                className="rounded-full px-5 py-2.5 text-sm font-semibold transition active:scale-[0.98]"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {selectedId ? 'Save Note' : 'Create Note'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

const NoteCard: React.FC<{
  note: NoteItem;
  active: boolean;
  highlighted: boolean;
  onOpen: () => void;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}> = ({ note, active, highlighted, onOpen, onTogglePin, onToggleArchive, onDelete }) => (
  <div
    onClick={onOpen}
    className={`rounded-2xl border p-4 space-y-2.5 cursor-pointer transition hover:brightness-105 active:scale-[0.99] ${
      highlighted ? 'animate-highlight' : ''
    }`}
    style={{
      backgroundColor: 'var(--bg-surface)',
      borderColor: active || highlighted ? 'var(--accent)' : 'var(--border-hairline)',
      borderTopWidth: '3px',
      borderTopColor: note.colorTag || 'var(--accent)',
    }}
  >
    <div className="flex items-start justify-between gap-2">
      <h4 className="text-sm font-semibold line-clamp-1">{note.title || 'Untitled'}</h4>
      <span
        className="shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
        style={{
          backgroundColor: note.source === 'gemini' ? 'var(--accent-tint)' : 'var(--bg-pill)',
          color: note.source === 'gemini' ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        {note.source === 'gemini' && <Sparkles className="h-2.5 w-2.5" />}
        {note.source === 'gemini' ? 'Saved by Gemini' : 'Manual'}
      </span>
    </div>

    <p className="text-xs line-clamp-3 whitespace-pre-line" style={{ color: 'var(--text-secondary)' }}>
      {note.content || 'Empty note...'}
    </p>

    {note.tags && note.tags.length > 0 && (
      <div className="flex flex-wrap gap-1">
        {note.tags.slice(0, 3).map((t) => (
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

    <div className="flex items-center justify-between pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
      <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {formatRelativeTime(note.updatedAt)}
      </span>
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onTogglePin}
          className="rounded-lg p-1.5 hover:bg-white/10"
          style={{ color: note.pinned ? 'var(--accent)' : 'var(--text-secondary)' }}
          title="Pin"
        >
          <Pin className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleArchive}
          className="rounded-lg p-1.5 hover:bg-white/10"
          style={{ color: 'var(--text-secondary)' }}
          title={note.archived ? 'Unarchive' : 'Archive'}
        >
          <Archive className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="rounded-lg p-1.5 hover:bg-white/10"
          style={{ color: 'var(--danger)' }}
          title="Delete"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </div>
);

const MarkdownPreview: React.FC<{ content: string; onToggleCheck: (lineIdx: number) => void }> = ({
  content,
  onToggleCheck,
}) => {
  if (!content.trim()) {
    return <p className="text-xs italic opacity-60">Nothing to preview yet.</p>;
  }
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        elements.push(
          <pre
            key={`code-${idx}`}
            className="rounded-xl p-3 text-xs font-mono overflow-x-auto border"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-hairline)' }}
          >
            {codeLines.join('\n')}
          </pre>
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    if (line.startsWith('### ')) {
      elements.push(
        <h3 key={idx} className="text-sm font-semibold pt-1">
          {line.slice(4)}
        </h3>
      );
    } else if (line.startsWith('## ')) {
      elements.push(
        <h2 key={idx} className="text-base font-semibold pt-1.5">
          {line.slice(3)}
        </h2>
      );
    } else if (line.startsWith('# ')) {
      elements.push(
        <h1 key={idx} className="text-lg font-bold pt-2">
          {line.slice(2)}
        </h1>
      );
    } else if (/^\s*-\s+\[(\s|[xX])\]\s+/.test(line)) {
      const checked = /-\s+\[[xX]\]/.test(line);
      const label = line.replace(/^\s*-\s+\[(\s|[xX])\]\s+/, '');
      elements.push(
        <button
          key={idx}
          type="button"
          onClick={() => onToggleCheck(idx)}
          className="w-full flex items-start gap-2.5 text-left text-sm py-0.5 hover:opacity-85"
        >
          <span
            className="mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: checked ? 'var(--success)' : 'transparent',
              borderColor: checked ? 'var(--success)' : 'var(--text-secondary)',
              color: '#062E6F',
            }}
          >
            {checked && <Check className="h-3 w-3" />}
          </span>
          <span className={checked ? 'line-through opacity-60' : ''}>{label}</span>
        </button>
      );
    } else if (line.startsWith('- ')) {
      elements.push(
        <div key={idx} className="flex items-start gap-2 text-sm pl-1">
          <span style={{ color: 'var(--accent)' }}>•</span>
          <span>{line.slice(2)}</span>
        </div>
      );
    } else if (line.trim() === '') {
      elements.push(<div key={idx} className="h-1.5" />);
    } else {
      elements.push(
        <p key={idx} className="text-sm leading-relaxed">
          {line}
        </p>
      );
    }
  });

  return <>{elements}</>;
};
