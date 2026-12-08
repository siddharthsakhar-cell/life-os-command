import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Edit3, Film, Palette, Plus, Search, Trash2, Volume2, X, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type { VideoMetadataSave } from '../types';

export const VideoSavesPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [saves, setSaves] = useState<VideoMetadataSave[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VideoMetadataSave | null>(null);
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('YouTube / Reel Reference');
  const [gimicoMediaId, setGimicoMediaId] = useState('');
  const [timestamps, setTimestamps] = useState('');
  const [pacingNotes, setPacingNotes] = useState('');
  const [colorNotes, setColorNotes] = useState('');
  const [sfxNotes, setSfxNotes] = useState('');
  const [tagsText, setTagsText] = useState('');

  const loadSaves = useCallback(async () => {
    try {
      const list = await api.getVideoSaves().catch(() => []);
      setSaves(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSaves();
  }, [loadSaves]);

  const openModal = (item?: VideoMetadataSave) => {
    if (item) {
      setEditing(item);
      setTitle(item.title);
      setSource(item.source);
      setGimicoMediaId(item.gimicoMediaId || '');
      setTimestamps(item.timestamps);
      setPacingNotes(item.pacingNotes);
      setColorNotes(item.colorNotes);
      setSfxNotes(item.sfxNotes);
      setTagsText((item.tags || []).join(', '));
    } else {
      setEditing(null);
      setTitle('');
      setSource('YouTube / Reel Reference');
      setGimicoMediaId('');
      setTimestamps('00:00 Hook • 00:08 Speed Ramp • 00:24 Beat Drop');
      setPacingNotes('');
      setColorNotes('');
      setSfxNotes('');
      setTagsText('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const payload = {
      title: title.trim(),
      source: source.trim(),
      gimicoMediaId: gimicoMediaId.trim() || null,
      timestamps: timestamps.trim(),
      pacingNotes: pacingNotes.trim(),
      colorNotes: colorNotes.trim(),
      sfxNotes: sfxNotes.trim(),
      tags,
    };

    if (editing) {
      const prev = saves;
      setSaves((cur) => cur.map((s) => (s.id === editing.id ? { ...s, ...payload } : s)));
      setModalOpen(false);
      try {
        const updated = await api.updateVideoSave(editing.id, payload);
        setSaves((cur) => cur.map((s) => (s.id === editing.id ? updated : s)));
        pushToast({ title: 'Video reference updated', tone: 'success' });
      } catch {
        setSaves(prev);
        pushToast({ title: 'Update failed', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: VideoMetadataSave = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setSaves((cur) => [optimistic, ...cur]);
    setModalOpen(false);

    try {
      const created = await api.createVideoSave(payload);
      setSaves((cur) => cur.map((s) => (s.id === tempId ? created : s)));
      pushToast({ title: 'Video metadata saved', tone: 'success' });
    } catch {
      setSaves((cur) => cur.filter((s) => s.id !== tempId));
      pushToast({ title: 'Could not save metadata', tone: 'danger' });
    }
  };

  const handleDelete = async (id: string) => {
    const prev = saves;
    setSaves((cur) => cur.filter((s) => s.id !== id));
    try {
      await api.deleteVideoSave(id);
      pushToast({ title: 'Reference deleted', tone: 'info' });
    } catch {
      setSaves(prev);
      pushToast({ title: 'Delete failed', tone: 'danger' });
    }
  };

  const filtered = saves.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${s.title} ${s.source} ${s.pacingNotes} ${s.colorNotes} ${s.sfxNotes} ${(s.tags || []).join(' ')}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="max-w-6xl mx-auto space-y-5">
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
            placeholder="Search pacing, color LUTs, SFX cues, Gimico IDs..."
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => openModal()}
          className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
          style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Save Video Metadata</span>
        </button>
      </div>

      {loading ? (
        <div
          className="rounded-3xl border p-8 text-center text-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          Loading video metadata saves...
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <Film className="h-8 w-8 mx-auto opacity-60" style={{ color: 'var(--success)' }} />
          <p className="text-sm font-medium">No video reference saves yet</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Bookmark lightweight timestamps, pacing cues, color notes & SFX breakdowns linked to Gimico.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-3xl border p-5 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                    >
                      {item.source}
                    </span>
                    {item.gimicoMediaId && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-mono"
                        style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--success)' }}
                      >
                        Gimico: {item.gimicoMediaId}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold">{item.title}</h3>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => openModal(item)} className="rounded-lg p-1.5 hover:bg-white/10" style={{ color: 'var(--text-secondary)' }}>
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => handleDelete(item.id)} className="rounded-lg p-1.5 hover:bg-white/10" style={{ color: 'var(--danger)' }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {item.timestamps && (
                <div className="rounded-2xl p-2.5 text-xs font-mono flex items-start gap-2" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <Clock className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>{item.timestamps}</span>
                </div>
              )}

              <div className="space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {item.pacingNotes && (
                  <div className="flex items-start gap-2">
                    <Zap className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: 'var(--warning)' }} />
                    <span><strong className="text-[var(--text-primary)]">Pacing:</strong> {item.pacingNotes}</span>
                  </div>
                )}
                {item.colorNotes && (
                  <div className="flex items-start gap-2">
                    <Palette className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                    <span><strong className="text-[var(--text-primary)]">Color:</strong> {item.colorNotes}</span>
                  </div>
                )}
                {item.sfxNotes && (
                  <div className="flex items-start gap-2">
                    <Volume2 className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: 'var(--success)' }} />
                    <span><strong className="text-[var(--text-primary)]">SFX:</strong> {item.sfxNotes}</span>
                  </div>
                )}
              </div>

              {item.tags && item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {item.tags.map((t) => (
                    <span key={t} className="rounded-full px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}>
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="animate-pop-in w-full max-w-lg rounded-3xl border p-5 space-y-3.5 shadow-2xl my-auto"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">{editing ? 'Edit Video Reference' : 'Save Video Metadata'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Video / Reel title"
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Source (e.g. YouTube, IG)"
                className="rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                value={gimicoMediaId}
                onChange={(e) => setGimicoMediaId(e.target.value)}
                placeholder="Gimico Media ID (optional)"
                className="rounded-2xl border px-3.5 py-2.5 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
            </div>

            <input
              type="text"
              value={timestamps}
              onChange={(e) => setTimestamps(e.target.value)}
              placeholder="Timestamps (e.g. 00:00 Hook • 00:14 Speed Ramp)"
              className="w-full rounded-2xl border px-3.5 py-2.5 text-xs font-mono outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <textarea
              rows={2}
              value={pacingNotes}
              onChange={(e) => setPacingNotes(e.target.value)}
              placeholder="Pacing & cut rhythm notes..."
              className="w-full rounded-2xl border px-3.5 py-2 text-xs outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <textarea
              rows={2}
              value={colorNotes}
              onChange={(e) => setColorNotes(e.target.value)}
              placeholder="Color grading / LUT / Halation notes..."
              className="w-full rounded-2xl border px-3.5 py-2 text-xs outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <textarea
              rows={2}
              value={sfxNotes}
              onChange={(e) => setSfxNotes(e.target.value)}
              placeholder="SFX risers, whooshes, sub-drops..."
              className="w-full rounded-2xl border px-3.5 py-2 text-xs outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Tags (comma separated)"
              className="w-full rounded-2xl border px-3.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full px-4 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)' }}>
                Cancel
              </button>
              <button type="submit" className="rounded-full px-5 py-2 text-xs font-semibold" style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}>
                Save Reference
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
