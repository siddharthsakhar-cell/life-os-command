import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Flame } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { getCurrentTimeHHMM, getTodayISO } from '../lib/date';
import type { DailyEntry, MoodLevel } from '../types';

const WIDGET_MOODS: Array<{ level: MoodLevel; emoji: string; label: string; color: string }> = [
  { level: 1, emoji: '😣', label: 'Awful', color: '#F28B82' },
  { level: 2, emoji: '😔', label: 'Low', color: '#FDD663' },
  { level: 3, emoji: '😐', label: 'Okay', color: '#A8C7FA' },
  { level: 4, emoji: '😊', label: 'Good', color: '#81C995' },
  { level: 5, emoji: '🤩', label: 'Amazing', color: '#34D399' },
];

export const StreakWidget: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const navigate = useNavigate();
  const { pushToast } = useApp();
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [streak, setStreak] = useState(0);
  const [selectedMood, setSelectedMood] = useState<MoodLevel>(4);
  const [quickNote, setQuickNote] = useState('');
  const [saving, setSaving] = useState(false);

  const today = getTodayISO();

  useEffect(() => {
    api
      .getDailyBundle()
      .then((bundle) => {
        setEntries(bundle.entries || []);
        setStreak(bundle.stats?.currentStreak || 0);
      })
      .catch(() => {});
  }, []);

  const todayEntry = entries.find((e) => e.entryDate === today);
  const latestDate = entries[0]?.entryDate || null;

  let daysMissed = 0;
  if (!todayEntry && latestDate) {
    const diff =
      new Date(`${today}T00:00:00`).getTime() - new Date(`${latestDate}T00:00:00`).getTime();
    daysMissed = Math.max(0, Math.floor(diff / 86_400_000));
  }

  // Last 7 days dots
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const letter = d.toLocaleDateString(undefined, { weekday: 'narrow' });
    const logged = entries.some((e) => e.entryDate === key);
    return { key, letter, logged, isToday: key === today };
  });

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.createDailyEntry({
        entryDate: today,
        entryTime: getCurrentTimeHHMM(),
        mood: selectedMood,
        activities: [],
        sleepHours: 8,
        primaryGoal: '',
        note: quickNote.trim(),
      });
      setEntries((prev) => [saved, ...prev.filter((x) => x.entryDate !== today)]);
      setStreak((s) => Math.max(1, s));
      setQuickNote('');
      pushToast({ title: 'Daily mood & note saved!', tone: 'success' });
    } catch {
      pushToast({ title: 'Could not save daily note', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const isUrgentMissed = !todayEntry && daysMissed >= 10;
  const isWarningMissed = !todayEntry && daysMissed >= 2 && daysMissed < 10;

  return (
    <div
      className="rounded-3xl border p-4 sm:p-5 space-y-3"
      style={{
        backgroundColor: isUrgentMissed
          ? 'rgba(242, 139, 130, 0.12)'
          : isWarningMissed
            ? 'rgba(253, 214, 99, 0.10)'
            : 'var(--bg-surface)',
        borderColor: isUrgentMissed
          ? '#F28B82'
          : isWarningMissed
            ? '#FDD663'
            : 'var(--border-hairline)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-xl"
            style={{
              backgroundColor: isUrgentMissed
                ? 'rgba(242, 139, 130, 0.22)'
                : 'rgba(253, 214, 99, 0.18)',
            }}
          >
            {isUrgentMissed ? '😢' : <Flame className="h-5 w-5 text-[#FDD663]" />}
          </div>
          <div>
            <div className="text-sm font-semibold">
              {todayEntry
                ? `🔥 ${Math.max(1, streak)}-Day Streak Active!`
                : isUrgentMissed
                  ? `You haven't logged a Daily entry in ${daysMissed} days!`
                  : isWarningMissed
                    ? `${daysMissed} days without a Daily check-in`
                    : entries.length === 0
                      ? 'Start your Daily streak before 9:00 PM'
                      : `Keep your ${streak}-day streak alive tonight`}
            </div>
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {todayEntry
                ? `Today logged (${WIDGET_MOODS.find((m) => m.level === todayEntry.mood)?.emoji || '😊'})`
                : 'Choose a mood & add a quick note right here, or open Daily.'}
            </div>
          </div>
        </div>

        {/* 7-Day Duolingo Dots + Open Daily */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-1.5">
            {last7.map((d) => (
              <div key={d.key} className="flex flex-col items-center gap-1">
                <div
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold"
                  style={{
                    backgroundColor: d.logged
                      ? '#81C995'
                      : d.isToday
                        ? 'var(--accent-tint)'
                        : 'var(--bg-pill)',
                    color: d.logged ? '#062E6F' : 'var(--text-secondary)',
                    border: d.isToday && !d.logged ? '1px dashed var(--accent)' : 'none',
                  }}
                >
                  {d.logged ? <Check className="h-3 w-3" /> : d.letter}
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => navigate('/daily')}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <span>Open Daily</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Mood Picker + Daily Note (when not logged yet or in Notification Panel) */}
      {(!todayEntry || !compact) && (
        <form onSubmit={handleQuickSave} className="flex flex-wrap items-center gap-2 pt-1">
          <div className="flex items-center gap-1">
            {WIDGET_MOODS.map((m) => {
              const active = selectedMood === m.level;
              return (
                <button
                  key={m.level}
                  type="button"
                  onClick={() => setSelectedMood(m.level)}
                  title={m.label}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border text-lg transition active:scale-95"
                  style={{
                    backgroundColor: active ? `${m.color}26` : 'var(--bg-pill)',
                    borderColor: active ? m.color : 'var(--border-hairline)',
                  }}
                >
                  {m.emoji}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={quickNote}
            onChange={(e) => setQuickNote(e.target.value)}
            placeholder="Write a quick daily note..."
            className="flex-1 min-w-[180px] rounded-xl border px-3 py-2 text-xs outline-none"
            style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl border px-3.5 py-2 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-tint)',
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            }}
          >
            {saving ? 'Saving...' : 'Save Mood & Note'}
          </button>
        </form>
      )}
    </div>
  );
};
