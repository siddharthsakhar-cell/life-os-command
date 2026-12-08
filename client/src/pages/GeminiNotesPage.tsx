import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar, Check, Clock, Edit3, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatFriendlyDate, formatTime12h, getCurrentTimeHHMM, getTodayISO } from '../lib/date';
import type { GeminiPlan, GeminiPlanChecklistItem } from '../types';

export const GeminiNotesPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [plans, setPlans] = useState<GeminiPlan[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GeminiPlan | null>(null);
  const [title, setTitle] = useState('');
  const [planDate, setPlanDate] = useState(getTodayISO());
  const [planTime, setPlanTime] = useState(getCurrentTimeHHMM());
  const [category, setCategory] = useState('Study Plan');
  const [content, setContent] = useState('');
  const [checklist, setChecklist] = useState<GeminiPlanChecklistItem[]>([]);
  const [newStep, setNewStep] = useState('');

  const loadPlans = useCallback(async () => {
    try {
      const list = await api.getGeminiPlans().catch(() => []);
      setPlans(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openModal = useCallback((plan?: GeminiPlan) => {
    if (plan) {
      setEditing(plan);
      setTitle(plan.title);
      setPlanDate(plan.planDate);
      setPlanTime(plan.planTime);
      setCategory(plan.category);
      setContent(plan.content);
      setChecklist(plan.checklist || []);
    } else {
      setEditing(null);
      setTitle('');
      setPlanDate(getTodayISO());
      setPlanTime(getCurrentTimeHHMM());
      setCategory('Study Plan');
      setContent('');
      setChecklist([]);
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

  const toggleChecklistItem = async (plan: GeminiPlan, itemId: string) => {
    const nextChecklist = plan.checklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done } : item
    );
    const prev = plans;
    setPlans((cur) => cur.map((p) => (p.id === plan.id ? { ...p, checklist: nextChecklist } : p)));
    try {
      await api.updateGeminiPlan(plan.id, { checklist: nextChecklist });
    } catch {
      setPlans(prev);
      pushToast({ title: 'Could not update checklist', tone: 'danger' });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: title.trim(),
      planDate,
      planTime,
      category: category.trim() || 'General',
      content: content.trim(),
      checklist,
      source: editing?.source || ('manual' as const),
    };

    if (editing) {
      const prev = plans;
      setPlans((cur) => cur.map((p) => (p.id === editing.id ? { ...p, ...payload } : p)));
      setModalOpen(false);
      try {
        const updated = await api.updateGeminiPlan(editing.id, payload);
        setPlans((cur) => cur.map((p) => (p.id === editing.id ? updated : p)));
        pushToast({ title: 'Plan updated', tone: 'success' });
      } catch {
        setPlans(prev);
        pushToast({ title: 'Failed to update plan', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: GeminiPlan = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setPlans((cur) => [optimistic, ...cur]);
    setModalOpen(false);

    try {
      const created = await api.createGeminiPlan(payload);
      setPlans((cur) => cur.map((p) => (p.id === tempId ? created : p)));
      pushToast({ title: 'Plan saved', tone: 'success' });
    } catch {
      setPlans((cur) => cur.filter((p) => p.id !== tempId));
      pushToast({ title: 'Failed to save plan', tone: 'danger' });
    }
  };

  const handleDelete = async (id: string) => {
    const prev = plans;
    setPlans((cur) => cur.filter((p) => p.id !== id));
    try {
      await api.deleteGeminiPlan(id);
      pushToast({ title: 'Plan deleted', tone: 'info' });
    } catch {
      setPlans(prev);
      pushToast({ title: 'Could not delete plan', tone: 'danger' });
    }
  };

  const groupedByDate = useMemo(() => {
    const sorted = [...plans].sort((a, b) =>
      `${b.planDate} ${b.planTime}`.localeCompare(`${a.planDate} ${a.planTime}`)
    );
    const groups: Array<{ date: string; items: GeminiPlan[] }> = [];
    for (const p of sorted) {
      const last = groups[groups.length - 1];
      if (last && last.date === p.planDate) last.items.push(p);
      else groups.push({ date: p.planDate, items: [p] });
    }
    return groups;
  }, [plans]);

  const addChecklistStep = () => {
    if (!newStep.trim()) return;
    setChecklist((prev) => [...prev, { id: `chk-${Date.now()}`, text: newStep.trim(), done: false }]);
    setNewStep('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Research notes, dated study roadmaps & Gemini MCP plans grouped chronologically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
          style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Dated Plan</span>
        </button>
      </div>

      {loading ? (
        <div
          className="rounded-3xl border p-8 text-center text-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          Loading Gemini Saved Plans...
        </div>
      ) : groupedByDate.length === 0 ? (
        <div
          className="rounded-3xl border p-8 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <Sparkles className="h-8 w-8 mx-auto opacity-60" style={{ color: 'var(--accent)' }} />
          <p className="text-sm font-medium">No saved plans yet</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Ask Gemini via MCP to save a dated plan, or create one manually here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByDate.map((group) => (
            <div key={group.date} className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  {formatFriendlyDate(group.date)} ({group.date})
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {group.items.map((plan) => {
                  const doneCount = (plan.checklist || []).filter((c) => c.done).length;
                  return (
                    <div
                      key={plan.id}
                      className="rounded-3xl border p-5 space-y-3"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 text-[11px] mb-1">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono"
                              style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}
                            >
                              <Clock className="h-3 w-3" />
                              {formatTime12h(plan.planTime)}
                            </span>
                            <span
                              className="rounded-full px-2 py-0.5"
                              style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                            >
                              {plan.category}
                            </span>
                            {plan.source === 'gemini' && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                                style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                              >
                                <Sparkles className="h-2.5 w-2.5" /> Gemini
                              </span>
                            )}
                          </div>
                          <h3 className="text-base font-semibold">{plan.title}</h3>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openModal(plan)}
                            className="rounded-lg p-1.5 hover:bg-white/10"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(plan.id)}
                            className="rounded-lg p-1.5 hover:bg-white/10"
                            style={{ color: 'var(--danger)' }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {plan.content && (
                        <p className="text-xs whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {plan.content}
                        </p>
                      )}

                      {plan.checklist && plan.checklist.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            Checklist ({doneCount}/{plan.checklist.length})
                          </div>
                          {plan.checklist.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleChecklistItem(plan, item.id)}
                              className="w-full flex items-start gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs transition hover:bg-white/5"
                            >
                              <span
                                className="mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: item.done ? 'var(--success)' : 'transparent',
                                  borderColor: item.done ? 'var(--success)' : 'var(--text-secondary)',
                                  color: '#062E6F',
                                }}
                              >
                                {item.done && <Check className="h-3 w-3" />}
                              </span>
                              <span className={item.done ? 'line-through opacity-60' : ''}>{item.text}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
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
            className="animate-pop-in w-full max-w-lg rounded-3xl border p-5 space-y-4 shadow-2xl my-auto"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">{editing ? 'Edit Plan' : 'New Dated Plan'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full p-1.5 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Plan title..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="date"
                value={planDate}
                onChange={(e) => setPlanDate(e.target.value)}
                className="rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="time"
                value={planTime}
                onChange={(e) => setPlanTime(e.target.value)}
                className="rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category"
                className="rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
            </div>

            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Structured summary, research points, or notes..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="space-y-2">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Actionable Checklist
              </label>
              {checklist.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <span className="truncate">{c.text}</span>
                  <button type="button" onClick={() => setChecklist((prev) => prev.filter((x) => x.id !== c.id))}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newStep}
                  onChange={(e) => setNewStep(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addChecklistStep();
                    }
                  }}
                  placeholder="Add checklist item..."
                  className="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <button type="button" onClick={addChecklistStep} className="rounded-xl px-3 py-1.5 text-xs font-medium" style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}>
                  Add
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-full px-4 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)' }}>
                Cancel
              </button>
              <button type="submit" className="rounded-full px-5 py-2 text-xs font-semibold" style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}>
                Save Plan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
