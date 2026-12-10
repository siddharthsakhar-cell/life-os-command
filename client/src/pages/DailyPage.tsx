import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Flame,
  Image as ImageIcon,
  Mic,
  Moon,
  Plus,
  Sparkles,
  Square,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  formatFriendlyDate,
  getCurrentTimeHHMM,
  getTodayISO,
  getYesterdayISO,
} from '../lib/date';
import {
  isVerifiedStudioOwner,
  REQUIRED_FIRESTORE_RULES,
  signInOwnerWithGoogle,
  STUDIO_OWNER_EMAIL,
  studioAuth,
  studioDb,
} from '../lib/firebase';
import type { DailyActivity, DailyEntry, DailyStats, MoodLevel } from '../types';

const GIMICO_MOODS: Array<{
  level: MoodLevel;
  emoji: string;
  label: string;
  color: string;
}> = [
  { level: 5, emoji: '🤩', label: 'Amazing', color: '#34D399' },
  { level: 4, emoji: '😊', label: 'Good', color: '#81C995' },
  { level: 3, emoji: '😐', label: 'Okay', color: '#A8C7FA' },
  { level: 2, emoji: '😔', label: 'Low', color: '#FDD663' },
  { level: 1, emoji: '😣', label: 'Awful', color: '#F28B82' },
];

const GIMICO_CATEGORY_GROUPS: Array<{ category: string; items: string[] }> = [
  {
    category: 'Archery',
    items: [
      'Arrow count',
      'Micro focus',
      '1% better',
      'New correction',
      'Early',
      'Special',
      'Archery practice',
      'Rubber-band drills',
      'Stretching',
      'Bow holding',
      'Bow drills',
    ],
  },
  {
    category: 'Sleep',
    items: [
      'Good sleep',
      'Medium sleep',
      'Bad sleep',
      'Sleep early',
      'Sleep 8 hours',
      'Before 10pm',
    ],
  },
  {
    category: 'School',
    items: ['Class', 'Study', 'Homework', 'Exam', 'Online class', 'DCGA Class'],
  },
  {
    category: 'Beauty',
    items: [
      'Haircut',
      'Pedicure',
      'Skin care',
      'Wash face',
      'Did not touch face',
      'Touched face',
      'Bad face day',
    ],
  },
  {
    category: 'Emotions',
    items: [
      'Happy',
      'Excited',
      'Grateful',
      'Relaxed',
      'Content',
      'Tired',
      'Unsure',
      'Bored',
      'Anxious',
      'Angry',
      'Stressed',
      'Sad',
      'Desperate',
    ],
  },
  {
    category: 'Health',
    items: ['Eat healthy', 'Drink water', 'Walk', 'Play'],
  },
  {
    category: 'Exercise',
    items: [
      'Pull-ups',
      'Push-ups',
      'Chin-ups',
      'Dips',
      'Plank',
      'Two-hand plank',
      'One-hand plank — right',
      'One-hand plank — left',
      'Hand stretching for archery',
      'Pike push-ups',
      'Running',
    ],
  },
  {
    category: 'Hobbies',
    items: ['Movies', 'Music', 'Gaming', 'Photography', 'Art', 'Cycling'],
  },
  {
    category: 'Better Me',
    items: ['Meditation', 'Kindness', 'Listen'],
  },
  {
    category: 'Social',
    items: ['Family', 'Friends'],
  },
];

function computeStatsFromEntries(entries: DailyEntry[]): DailyStats {
  const moodCounts: Record<MoodLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const dateSet = new Set<string>();
  const actMap = new Map<string, { count: number; moodSum: number }>();

  for (const e of entries) {
    dateSet.add(e.entryDate);
    if (e.mood >= 1 && e.mood <= 5) {
      moodCounts[e.mood] += 1;
    }
    for (const act of e.activities || []) {
      const cur = actMap.get(act) || { count: 0, moodSum: 0 };
      cur.count += 1;
      cur.moodSum += e.mood;
      actMap.set(act, cur);
    }
  }

  let currentStreak = 0;
  const cursor = new Date();
  if (!dateSet.has(getTodayISO()) && dateSet.has(getYesterdayISO())) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (dateSet.has(key)) {
      currentStreak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  const topActivities = Array.from(actMap.entries())
    .map(([name, v]) => ({
      name,
      count: v.count,
      avgMood: Number((v.moodSum / v.count).toFixed(1)),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    currentStreak,
    longestStreak: Math.max(currentStreak, entries.length > 0 ? 1 : 0),
    totalEntries: entries.length,
    moodCounts,
    topActivities,
  };
}

export const DailyPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [fbUser, setFbUser] = useState<User | null>(studioAuth.currentUser);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const ownerVerified = isVerifiedStudioOwner(fbUser);

  useEffect(() => {
    return onAuthStateChanged(studioAuth, (u) => setFbUser(u));
  }, []);

  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [customActivities, setCustomActivities] = useState<DailyActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'entries' | 'insights'>('entries');
  const [moodFilter, setMoodFilter] = useState<MoodLevel | null>(null);

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState(getTodayISO());
  const [mood, setMood] = useState<MoodLevel>(4);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [goal, setGoal] = useState('');
  const [note, setNote] = useState('');
  const [sleepHours, setSleepHours] = useState<number>(8);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [addingCat, setAddingCat] = useState<string | null>(null);
  const [newActName, setNewActName] = useState('');
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const loadLocalDaily = useCallback(async () => {
    try {
      const [loadedEntries, loadedActivities] = await Promise.all([
        api.getDailyEntries(),
        api.getDailyActivities(),
      ]);
      setEntries(loadedEntries || []);
      setCustomActivities(loadedActivities || []);
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLocalDaily();
  }, [loadLocalDaily]);

  // Direct Firestore real-time two-way sync (merges local + cloud so local entries are never lost)
  useEffect(() => {
    if (!ownerVerified) return;
    setFirestoreError(null);
    const unsub = onSnapshot(
      query(collection(studioDb, 'daily_entries'), limit(100)),
      (snap) => {
        const remoteMap = new Map<string, DailyEntry>();
        for (const d of snap.docs) {
          const data = d.data() as Record<string, unknown>;
          const dateStr = String(data.date || d.id);
          remoteMap.set(dateStr, {
            id: String(data.id || d.id),
            ownerId: String(data.owner_id || user.id),
            entryDate: dateStr,
            entryTime: String(data.entry_time || '21:00'),
            mood: (Number(data.mood) || 4) as MoodLevel,
            activities: Array.isArray(data.activities) ? (data.activities as string[]) : [],
            sleepHours: Number(data.sleep_hours ?? 8),
            primaryGoal: String(data.goal || ''),
            note: String(data.notes || ''),
            createdAt:
              typeof data.created_at === 'string' ? data.created_at : new Date().toISOString(),
            updatedAt:
              typeof data.updated_at === 'string' ? data.updated_at : new Date().toISOString(),
          });
        }

        setEntries((localCur) => {
          const merged = new Map<string, DailyEntry>(remoteMap);
          for (const localEntry of localCur) {
            const remoteEntry = merged.get(localEntry.entryDate);
            if (!remoteEntry || localEntry.updatedAt > remoteEntry.updatedAt) {
              // Keep newer/unsynced local entry and push it to Firestore automatically
              merged.set(localEntry.entryDate, localEntry);
              setDoc(
                doc(studioDb, 'daily_entries', localEntry.entryDate),
                {
                  id: localEntry.id,
                  owner_id: localEntry.ownerId || user.id,
                  date: localEntry.entryDate,
                  entry_time: localEntry.entryTime,
                  mood: localEntry.mood,
                  activities: localEntry.activities,
                  sleep_hours: localEntry.sleepHours,
                  goal: localEntry.primaryGoal,
                  notes: localEntry.note,
                  created_at: localEntry.createdAt,
                  updated_at: localEntry.updatedAt,
                },
                { merge: true }
              ).catch(() => {});
            }
          }
          const result = Array.from(merged.values());
          result.sort((a, b) => b.entryDate.localeCompare(a.entryDate));
          return result;
        });
      },
      (err) => setFirestoreError(err.message)
    );
    return () => unsub();
  }, [ownerVerified, user.id]);

  const stats = useMemo(() => computeStatsFromEntries(entries), [entries]);
  const avgMood = useMemo(() => {
    if (entries.length === 0) return '0.0';
    return (entries.reduce((acc, e) => acc + e.mood, 0) / entries.length).toFixed(1);
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const sorted = [...entries].sort((a, b) => b.entryDate.localeCompare(a.entryDate));
    if (!moodFilter) return sorted;
    return sorted.filter((e) => e.mood === moodFilter);
  }, [entries, moodFilter]);

  const categoryGroups = useMemo(() => {
    const base = GIMICO_CATEGORY_GROUPS.map((g) => ({
      category: g.category,
      items: [...g.items],
    }));
    for (const act of customActivities) {
      const cat = base.find((g) => g.category.toLowerCase() === act.category.toLowerCase());
      if (cat) {
        if (!cat.items.includes(act.name)) cat.items.push(act.name);
      } else {
        const existingCustom = base.find((g) => g.category === 'Custom');
        if (existingCustom) {
          if (!existingCustom.items.includes(act.name)) existingCustom.items.push(act.name);
        } else {
          base.push({ category: act.category || 'Custom', items: [act.name] });
        }
      }
    }
    return base;
  }, [customActivities]);

  const openEditor = (opts?: {
    entry?: DailyEntry;
    presetDate?: string;
    presetMood?: MoodLevel;
    empty?: boolean;
  }) => {
    if (opts?.entry) {
      setEditingId(opts.entry.id);
      setEntryDate(opts.entry.entryDate);
      setMood(opts.entry.mood);
      setSelectedActivities(opts.entry.activities || []);
      setGoal(opts.entry.primaryGoal || '');
      setNote(opts.entry.note || '');
      setSleepHours(opts.entry.sleepHours ?? 8);
    } else {
      const targetDate = opts?.presetDate || getTodayISO();
      const existingForDate = !opts?.empty
        ? entries.find((e) => e.entryDate === targetDate)
        : undefined;
      if (existingForDate) {
        setEditingId(existingForDate.id);
        setEntryDate(existingForDate.entryDate);
        setMood(opts?.presetMood ?? existingForDate.mood);
        setSelectedActivities(existingForDate.activities || []);
        setGoal(existingForDate.primaryGoal || '');
        setNote(existingForDate.note || '');
        setSleepHours(existingForDate.sleepHours ?? 8);
      } else {
        setEditingId(null);
        setEntryDate(targetDate);
        setMood(opts?.presetMood ?? 4);
        setSelectedActivities([]);
        setGoal('');
        setNote('');
        setSleepHours(8);
      }
    }
    setPhotoPreview(null);
    setVoiceUrl(null);
    setEditorOpen(true);
  };

  const toggleActivity = (name: string) => {
    setSelectedActivities((prev) =>
      prev.includes(name) ? prev.filter((a) => a !== name) : [...prev, name]
    );
  };

  const handleAddCustomActivity = async (category: string) => {
    const trimmed = newActName.trim();
    if (!trimmed) return;
    setAddingCat(null);
    setNewActName('');
    setSelectedActivities((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    try {
      const created = await api.createDailyActivity({
        name: trimmed,
        icon: 'sparkles',
        category,
      });
      setCustomActivities((prev) => [...prev, created]);
      pushToast({ title: `Added "${trimmed}" to ${category}`, tone: 'success' });
    } catch {
      // Keep locally selected
    }
  };

  const handleSaveEntry = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    const entryTime = getCurrentTimeHHMM();
    const existingByDate = entries.find((item) => item.entryDate === entryDate);
    const targetId = editingId || existingByDate?.id || null;

    try {
      let saved: DailyEntry;
      if (targetId && !targetId.startsWith('20')) {
        saved = await api.updateDailyEntry(targetId, {
          entryDate,
          mood,
          activities: selectedActivities,
          sleepHours,
          primaryGoal: goal,
          note,
        });
        setEntries((cur) => cur.map((item) => (item.id === targetId ? saved : item)));
      } else {
        saved = await api.createDailyEntry({
          entryDate,
          entryTime,
          mood,
          activities: selectedActivities,
          sleepHours,
          primaryGoal: goal,
          note,
        });
        setEntries((cur) => [saved, ...cur.filter((item) => item.entryDate !== entryDate)]);
      }

      if (ownerVerified) {
        await setDoc(
          doc(studioDb, 'daily_entries', entryDate),
          {
            id: entryDate,
            owner_id: STUDIO_OWNER_EMAIL,
            date: entryDate,
            mood,
            activities: selectedActivities,
            goal,
            notes: note,
            sleep_hours: sleepHours,
            created_at: saved.createdAt || new Date().toISOString(),
            updated_at: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }

      setEditorOpen(false);
      pushToast({
        title: targetId ? 'Daily entry updated' : 'Daily entry saved',
        message: `${entryDate} • ${GIMICO_MOODS.find((m) => m.level === mood)?.label || ''}`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not save entry',
        message: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: DailyEntry) => {
    const prev = entries;
    setEntries((cur) => cur.filter((e) => e.id !== entry.id));
    try {
      await api.deleteDailyEntry(entry.id).catch(() => {});
      if (ownerVerified) {
        await deleteDoc(doc(studioDb, 'daily_entries', entry.entryDate)).catch(() => {});
      }
      pushToast({ title: 'Entry deleted', tone: 'info' });
    } catch {
      setEntries(prev);
      pushToast({ title: 'Failed to delete entry', tone: 'danger' });
    }
  };

  const handleAiPrompt = async () => {
    setAiLoading(true);
    try {
      const res = await api.getAiDailyPrompt({
        mood,
        activities: selectedActivities,
        primaryGoal: goal,
      });
      setNote((prev) => (prev ? `${prev}\n\n${res.prompt}` : res.prompt));
    } finally {
      setAiLoading(false);
    }
  };

  const handlePhotoFile = (file: File | undefined) => {
    if (!file) return;
    setPhotoPreview(URL.createObjectURL(file));
  };

  const toggleVoiceRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (ev) => chunks.push(ev.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        setVoiceUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      pushToast({ title: 'Microphone access unavailable', tone: 'warning' });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-24">
      <div
        className="rounded-2xl border p-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold">Daily Entry</h1>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
            >
              1 entry per day
            </span>
            {ownerVerified ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#81C995]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#81C995]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#81C995]" />
                Cloud Synced
              </span>
            ) : (
              <button
                type="button"
                onClick={() => signInOwnerWithGoogle().catch(() => {})}
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]"
              >
                Enable Cloud Sync
              </button>
            )}
          </div>

          <div
            className="inline-flex rounded-xl border p-1"
            style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
          >
            <button
              type="button"
              onClick={() => setViewMode('entries')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
              style={{
                backgroundColor: viewMode === 'entries' ? 'var(--accent-tint)' : 'transparent',
                color: viewMode === 'entries' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>Recent Entries</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('insights')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition"
              style={{
                backgroundColor: viewMode === 'insights' ? 'var(--accent-tint)' : 'transparent',
                color: viewMode === 'insights' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Insights &amp; Trends</span>
            </button>
          </div>
        </div>

        {firestoreError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
            <span>Firestore permissions needed: {firestoreError}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(REQUIRED_FIRESTORE_RULES).then(() => {
                  pushToast({ title: 'Firestore Rules copied', tone: 'success' });
                });
              }}
              className="rounded-lg border border-[var(--danger)]/40 px-2 py-0.5 font-semibold"
            >
              Copy Rules
            </button>
          </div>
        )}

        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-1.5">
            {[...GIMICO_MOODS].reverse().map((m) => {
              const active = moodFilter === m.level;
              return (
                <button
                  key={m.level}
                  type="button"
                  onClick={() => setMoodFilter(active ? null : m.level)}
                  title={`Filter ${m.label}`}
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
            {moodFilter && (
              <button
                type="button"
                onClick={() => setMoodFilter(null)}
                className="ml-1 text-xs text-[var(--accent)] hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => openEditor({ presetDate: getTodayISO() })}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <Plus className="h-4 w-4" />
            <span>New Daily Entry</span>
          </button>
        </div>
      </div>

      {viewMode === 'entries' && (
        <div className="space-y-3">
          <div className="px-1 text-sm font-semibold text-[var(--text-secondary)]">
            Recent entries ({filteredEntries.length})
          </div>

          {loading ? (
            <div
              className="rounded-2xl border p-8 text-center text-sm"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              Loading daily entries...
            </div>
          ) : filteredEntries.length === 0 ? (
            <div
              className="rounded-2xl border p-10 text-center"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                No journal entries found
              </p>
              <button
                type="button"
                onClick={() => openEditor({ presetDate: getTodayISO() })}
                className="mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                <Plus className="h-4 w-4" />
                <span>Create Today&apos;s Entry</span>
              </button>
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const moodMeta =
                GIMICO_MOODS.find((m) => m.level === entry.mood) || GIMICO_MOODS[1];
              return (
                <div
                  key={entry.id}
                  className="rounded-2xl border p-4 transition hover:border-[var(--accent)]/40"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-11 w-11 items-center justify-center rounded-2xl text-2xl"
                        style={{ backgroundColor: `${moodMeta.color}22` }}
                      >
                        {moodMeta.emoji}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold" style={{ color: moodMeta.color }}>
                            {moodMeta.label}
                          </span>
                          <span className="text-xs font-medium text-[var(--text-secondary)]">
                            {formatFriendlyDate(entry.entryDate)} ({entry.entryDate})
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <Moon className="h-3 w-3" /> {entry.sleepHours} hrs sleep
                          </span>
                          {entry.primaryGoal && (
                            <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                              <Target className="h-3 w-3" /> {entry.primaryGoal}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditor({ entry })}
                        className="rounded-xl p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)] hover:text-[var(--text-primary)]"
                        title="Edit entry"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry)}
                        className="rounded-xl p-2 text-[var(--danger)] hover:bg-[var(--danger)]/10"
                        title="Delete entry"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {entry.activities && entry.activities.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {entry.activities.map((act) => (
                        <span
                          key={act}
                          className="rounded-full border px-2.5 py-0.5 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          {act}
                        </span>
                      ))}
                    </div>
                  )}

                  {entry.note && (
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                      {entry.note}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {viewMode === 'insights' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                TOTAL ENTRIES
              </div>
              <div className="mt-2 text-2xl font-bold">{stats.totalEntries}</div>
            </div>
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                ACTIVE STREAK
              </div>
              <div className="mt-2 flex items-center gap-2 text-2xl font-bold text-[#FDD663]">
                <Flame className="h-5 w-5" />
                <span>{stats.currentStreak} Days</span>
              </div>
            </div>
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                AVG MOOD
              </div>
              <div className="mt-2 text-2xl font-bold text-[var(--accent)]">{avgMood} / 5.0</div>
            </div>
          </div>

          <div
            className="rounded-2xl border p-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <h3 className="mb-3 text-sm font-semibold">Top Activities</h3>
            {stats.topActivities.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Log daily entries to see activity insights.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {stats.topActivities.map((a) => (
                  <div
                    key={a.name}
                    className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <span className="font-medium">{a.name}</span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      {a.count}× • avg {a.avgMood}/5
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => openEditor({ presetDate: getTodayISO() })}
        title="New Daily Entry"
        className="fixed bottom-24 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full shadow-xl transition hover:scale-105 active:scale-95 lg:bottom-8 lg:right-8"
        style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
      >
        <Plus className="h-6 w-6" />
      </button>

      {editorOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="mx-auto max-w-3xl px-4 py-5 pb-20 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Go Back</span>
                </button>
                <h2 className="text-base font-semibold sm:text-lg">What have you been up to?</h2>
              </div>

              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[var(--bg-pill)] px-3 py-1 text-xs text-[var(--text-secondary)]">
                  {selectedActivities.length} selected
                </span>
                <button
                  type="button"
                  onClick={() => handleSaveEntry()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
            </div>

            <div
              className="rounded-2xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Date:</span>
                <button
                  type="button"
                  onClick={() => openEditor({ presetDate: getTodayISO() })}
                  className="rounded-xl border px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor:
                      entryDate === getTodayISO() ? 'var(--accent-tint)' : 'var(--bg-pill)',
                    borderColor:
                      entryDate === getTodayISO() ? 'var(--accent)' : 'var(--border-hairline)',
                    color: entryDate === getTodayISO() ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  Today ({getTodayISO()})
                </button>
                <button
                  type="button"
                  onClick={() => openEditor({ presetDate: getYesterdayISO() })}
                  className="rounded-xl border px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor:
                      entryDate === getYesterdayISO() ? 'var(--accent-tint)' : 'var(--bg-pill)',
                    borderColor:
                      entryDate === getYesterdayISO() ? 'var(--accent)' : 'var(--border-hairline)',
                    color:
                      entryDate === getYesterdayISO() ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  Yesterday ({getYesterdayISO()})
                </button>
                <button
                  type="button"
                  onClick={() => openEditor({ presetDate: entryDate, empty: true })}
                  className="rounded-xl border px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  Start Empty
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="rounded-xl border px-3 py-1.5 text-xs font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
                <span className="rounded-full bg-[var(--accent-tint)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
                  {editingId ? `Editing entry for ${entryDate}` : `New single entry for ${entryDate}`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {GIMICO_MOODS.map((m) => {
                const active = mood === m.level;
                return (
                  <button
                    key={m.level}
                    type="button"
                    onClick={() => setMood(m.level)}
                    className="flex flex-col items-center justify-center gap-1 rounded-2xl border py-3 px-2 transition active:scale-[0.98]"
                    style={{
                      backgroundColor: active ? `${m.color}24` : 'var(--bg-surface)',
                      borderColor: active ? m.color : 'var(--border-hairline)',
                    }}
                  >
                    <span className="text-2xl">{m.emoji}</span>
                    <span
                      className="text-xs font-semibold"
                      style={{ color: active ? m.color : 'var(--text-secondary)' }}
                    >
                      {m.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              {categoryGroups.map((group) => {
                const collapsed = Boolean(collapsedCats[group.category]);
                const selectedInCat = group.items.filter((i) =>
                  selectedActivities.includes(i)
                ).length;

                return (
                  <div
                    key={group.category}
                    className="rounded-2xl border p-4"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{group.category}</span>
                        {selectedInCat > 0 && (
                          <span className="rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                            {selectedInCat}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingCat(addingCat === group.category ? null : group.category);
                            setNewActName('');
                          }}
                          className="rounded-full border p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedCats((prev) => ({
                              ...prev,
                              [group.category]: !prev[group.category],
                            }))
                          }
                          className="rounded-full border p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          {collapsed ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronUp className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {addingCat === group.category && (
                      <div className="mt-3 flex gap-2">
                        <input
                          value={newActName}
                          onChange={(e) => setNewActName(e.target.value)}
                          placeholder={`New ${group.category} activity...`}
                          className="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-hairline)',
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomActivity(group.category);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => handleAddCustomActivity(group.category)}
                          className="rounded-xl px-3 py-1.5 text-xs font-semibold"
                          style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
                        >
                          Add
                        </button>
                      </div>
                    )}

                    {!collapsed && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {group.items.map((item) => {
                          const active = selectedActivities.includes(item);
                          return (
                            <button
                              key={item}
                              type="button"
                              onClick={() => toggleActivity(item)}
                              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95"
                              style={{
                                backgroundColor: active ? 'var(--btn-fill)' : 'var(--bg-pill)',
                                borderColor: active ? 'var(--btn-fill)' : 'var(--border-hairline)',
                                color: active ? 'var(--btn-text)' : 'var(--text-primary)',
                              }}
                            >
                              {active && <Check className="h-3 w-3" />}
                              <span>{item}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleSaveEntry}
              className="space-y-4 rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Goals
                </label>
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="Add a goal for today..."
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    Quick Note
                  </label>
                  <button
                    type="button"
                    onClick={handleAiPrompt}
                    disabled={aiLoading}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{aiLoading ? 'Thinking...' : 'AI Prompt'}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a note..."
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Photo
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <Camera className="h-4 w-4" />
                    <span>Take Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <ImageIcon className="h-4 w-4" />
                    <span>From Gallery</span>
                  </button>
                  {photoPreview && (
                    <div className="relative">
                      <img
                        src={photoPreview}
                        alt="Attached"
                        className="h-12 w-12 rounded-xl object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPhotoPreview(null)}
                        className="absolute -right-1 -top-1 rounded-full bg-black/80 p-0.5 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Voice Memo
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    className="inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: recording ? 'rgba(242,139,130,0.2)' : 'var(--bg-pill)',
                      borderColor: recording ? 'var(--danger)' : 'var(--border-hairline)',
                      color: recording ? 'var(--danger)' : 'var(--text-primary)',
                    }}
                  >
                    {recording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
                    <span>{recording ? 'Stop recording' : 'Tap to record voice memo'}</span>
                  </button>
                  {voiceUrl && <audio controls src={voiceUrl} className="h-8" />}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                  Sleep (hours)
                </label>
                <input
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={sleepHours}
                  onChange={(e) => setSleepHours(Number(e.target.value))}
                  className="w-32 rounded-xl border px-3.5 py-2 text-sm font-mono outline-none"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl py-3 text-sm font-semibold transition active:scale-[0.99]"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {saving ? 'Saving entry...' : 'Save entry'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
