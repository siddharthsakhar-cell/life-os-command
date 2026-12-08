import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  CheckCheck,
  CheckSquare,
  Plus,
  Smile,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { StreakWidget } from '../components/StreakWidget';
import { api } from '../lib/api';
import { playChime, SOUND_LABELS } from '../lib/audio';
import { formatRelativeTime } from '../lib/date';
import type { NotificationCategory, NotificationItem, NotificationSound, RepeatRule } from '../types';

const CATEGORIES: Array<{ key: 'all' | NotificationCategory; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'daily', label: 'Daily' },
  { key: 'orders', label: 'Orders' },
  { key: 'gemini', label: 'Gemini AI' },
  { key: 'custom', label: 'Custom' },
];

const DEEP_LINK_TARGETS = [
  { label: 'Daily Check-In', path: '/daily', cat: 'daily' as NotificationCategory, sound: 'daily-bell' as NotificationSound },
  { label: 'Tasks List', path: '/tasks', cat: 'tasks' as NotificationCategory, sound: 'task-chime' as NotificationSound },
  { label: 'Orders (Video)', path: '/orders?tab=video', cat: 'orders' as NotificationCategory, sound: 'order-alert' as NotificationSound },
  { label: 'Orders (Web)', path: '/orders?tab=web', cat: 'orders' as NotificationCategory, sound: 'order-alert' as NotificationSound },
  { label: 'Notes', path: '/notes', cat: 'custom' as NotificationCategory, sound: 'gemini-ping' as NotificationSound },
  { label: 'Gemini Plans', path: '/home/gemini-notes', cat: 'gemini' as NotificationCategory, sound: 'gemini-ping' as NotificationSound },
];

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { notifications, refreshNotifications, markNotificationRead, pushToast } = useApp();
  const [activeCat, setActiveCat] = useState<'all' | NotificationCategory>('all');

  // Custom Notification Builder
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [repeatRule, setRepeatRule] = useState<RepeatRule>('none');
  const [sound, setSound] = useState<NotificationSound>('task-chime');
  const [deepLink, setDeepLink] = useState('/daily');
  const [creating, setCreating] = useState(false);

  const filtered = notifications.filter((n) => activeCat === 'all' || n.category === activeCat);

  const handleNotificationClick = async (n: NotificationItem) => {
    if (!n.read) {
      await markNotificationRead(n.id);
    }
    navigate(n.deepLink || '/daily');
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      await refreshNotifications();
      pushToast({ title: 'All notifications marked read', tone: 'success' });
    } catch {
      pushToast({ title: 'Could not mark read', tone: 'warning' });
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await api.deleteNotification(id);
      await refreshNotifications();
    } catch {
      pushToast({ title: 'Could not delete notification', tone: 'danger' });
    }
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await api.createNotification({
        title: title.trim(),
        message: message.trim() || 'Custom scheduled alert',
        category: 'custom',
        sound,
        deepLink,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        repeatRule,
      });
      setTitle('');
      setMessage('');
      setScheduledFor('');
      await refreshNotifications();
      playChime(sound, true);
      pushToast({ title: 'Custom notification saved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to create notification',
        message: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setCreating(false);
    }
  };

  const categoryIcon = (cat: NotificationCategory) => {
    switch (cat) {
      case 'tasks':
        return <CheckSquare className="h-4 w-4" style={{ color: 'var(--accent)' }} />;
      case 'daily':
        return <Smile className="h-4 w-4" style={{ color: 'var(--success)' }} />;
      case 'orders':
        return <Briefcase className="h-4 w-4" style={{ color: 'var(--danger)' }} />;
      case 'gemini':
        return <Sparkles className="h-4 w-4" style={{ color: '#C58AF9' }} />;
      default:
        return <Bell className="h-4 w-4" style={{ color: 'var(--warning)' }} />;
    }
  };

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Categorized Feed */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setActiveCat(c.key)}
                className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium border transition"
                style={{
                  backgroundColor: activeCat === c.key ? 'var(--accent-tint)' : 'var(--bg-surface)',
                  borderColor: activeCat === c.key ? 'var(--accent)' : 'var(--border-hairline)',
                  color: activeCat === c.key ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {c.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Mark all read</span>
          </button>
        </div>

        {/* Duolingo-style Daily Streak & Quick Mood/Note Card inside Notification Panel */}
        <StreakWidget />

        {filtered.length === 0 ? (
          <div
            className="rounded-3xl border p-8 text-center space-y-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <p className="text-sm font-medium">No notifications in this category</p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Task reminders, 9:00 PM Daily bells, client order alerts, and Gemini actions appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((n) => (
              <div
                key={n.id}
                onClick={() => handleNotificationClick(n)}
                className="rounded-2xl border p-4 flex items-start gap-3 cursor-pointer transition hover:brightness-105 active:scale-[0.99]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: !n.read ? 'var(--accent)' : 'var(--border-hairline)',
                  opacity: n.read ? 0.78 : 1,
                }}
              >
                <div
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: 'var(--bg-pill)' }}
                >
                  {categoryIcon(n.category)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">{n.title}</span>
                    <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {n.message}
                  </p>
                  <div className="mt-2 flex items-center gap-2 text-[11px]">
                    <span
                      className="rounded-full px-2 py-0.5 font-mono"
                      style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}
                    >
                      {n.deepLink}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>{SOUND_LABELS[n.sound]}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => handleDelete(e, n.id)}
                  className="rounded-lg p-1.5 hover:bg-white/10"
                  style={{ color: 'var(--danger)' }}
                  aria-label="Delete notification"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right: Sound Preview + Create Custom Notification Builder */}
      <div className="lg:col-span-5 space-y-5">
        {/* Sound Preview Card */}
        <div
          className="rounded-3xl border p-5 space-y-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-semibold">Distinct Sound Preview</h3>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Synthesized Web Audio chimes — zero external MP3 dependencies.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(['task-chime', 'daily-bell', 'order-alert', 'gemini-ping'] as NotificationSound[]).map((snd) => (
              <button
                key={snd}
                type="button"
                onClick={() => playChime(snd, true)}
                className="flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs font-medium transition hover:brightness-110 active:scale-[0.96]"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: snd === 'order-alert' ? 'var(--danger)' : 'var(--border-hairline)',
                }}
              >
                <span>{SOUND_LABELS[snd]}</span>
                <Volume2 className="h-3.5 w-3.5" style={{ color: snd === 'order-alert' ? 'var(--danger)' : 'var(--accent)' }} />
              </button>
            ))}
          </div>
        </div>

        {/* Create Custom Notification Builder */}
        <form
          onSubmit={handleCreateCustom}
          className="rounded-3xl border p-5 space-y-3.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-semibold">Create Custom Notification</h3>
          </div>

          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Alert title (e.g. Archery Bow String Check)"
            className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
            style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
          />

          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Message body..."
            className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none"
            style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Date & Time (blank = now)
              </label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
            </div>

            <div>
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Repeat
              </label>
              <select
                value={repeatRule}
                onChange={(e) => setRepeatRule(e.target.value as RepeatRule)}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <option value="none">Once</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Chime Sound
              </label>
              <select
                value={sound}
                onChange={(e) => setSound(e.target.value as NotificationSound)}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                {(['task-chime', 'daily-bell', 'order-alert', 'gemini-ping'] as NotificationSound[]).map((s) => (
                  <option key={s} value={s}>
                    {SOUND_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Target Tab on Tap
              </label>
              <select
                value={deepLink}
                onChange={(e) => setDeepLink(e.target.value)}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                {DEEP_LINK_TARGETS.map((t) => (
                  <option key={t.path} value={t.path}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full rounded-full py-2.5 text-sm font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            {creating ? 'Scheduling...' : 'Schedule / Send Notification'}
          </button>
        </form>
      </div>
    </div>
  );
};
