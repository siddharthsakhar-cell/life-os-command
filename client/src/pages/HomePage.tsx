import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Brain,
  Briefcase,
  Calendar,
  CheckSquare,
  Film,
  Flame,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { MOOD_META, MoodFace } from '../components/MoodFace';
import { DualPillWidget } from '../components/DualPillWidget';
import { StreakWidget } from '../components/StreakWidget';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { getTodayISO } from '../lib/date';
import type { CalendarEventItem, DailyEntry, DailyStats, OrderItem, TaskItem } from '../types';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const { unreadCount, pendingApprovalsCount } = useApp();

  const [stats, setStats] = useState<DailyStats | null>(null);
  const [todayEntry, setTodayEntry] = useState<DailyEntry | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);

  useEffect(() => {
    const today = getTodayISO();
    Promise.all([
      api.getDailyBundle().catch(() => null),
      api.getTasksWithEvents().catch(() => ({ tasks: [], calendarEvents: [] })),
      api.getOrders().catch(() => []),
    ]).then(([dailyBundle, taskBundle, o]) => {
      if (dailyBundle?.stats) setStats(dailyBundle.stats);
      const entries = dailyBundle?.entries || [];
      const todayMatch = entries.find((e) => e.entryDate === today) || entries[0] || null;
      setTodayEntry(todayMatch);
      setTasks(taskBundle.tasks);
      setEvents(taskBundle.calendarEvents);
      setOrders(o);
    });
  }, []);

  const todayISO = getTodayISO();
  const openTasksToday = tasks.filter(
    (t) => !t.completed && (t.dueDate === todayISO || t.isCompleteDay || !t.dueDate)
  ).length;
  const activeVideoOrders = orders.filter((o) => o.category === 'video' && o.status !== 'delivered').length;
  const activeWebOrders = orders.filter((o) => o.category === 'web' && o.status !== 'delivered').length;

  const hubCards = [
    {
      title: '5-Year AI Memory Vault',
      desc: 'Archery technique, sleep routine, CA/B.Com, business goals & Gimico sync',
      path: '/home/memory',
      icon: Brain,
      color: '#C58AF9',
      badge: null,
    },
    {
      title: 'Gemini Saved Plans',
      desc: 'Structured study roadmaps, dated schedules & interactive checklists',
      path: '/home/gemini-notes',
      icon: Sparkles,
      color: '#A8C7FA',
      badge: null,
    },
    {
      title: 'Video Metadata Saves',
      desc: 'Gimico media IDs, pacing, color grading & SFX reference timestamps',
      path: '/home/video-saves',
      icon: Film,
      color: '#81C995',
      badge: null,
    },
    {
      title: 'Pending AI Approvals',
      desc: 'Single-tap permission gate for high-impact Gemini MCP actions',
      path: '/home/approvals',
      icon: ShieldAlert,
      color: '#F28B82',
      badge: pendingApprovalsCount > 0 ? `${pendingApprovalsCount} pending` : null,
    },
    {
      title: 'Notification Center',
      desc: 'Categorized alerts, custom scheduled reminders & chime tester',
      path: '/notifications',
      icon: Bell,
      color: '#FDD663',
      badge: unreadCount > 0 ? `${unreadCount} unread` : null,
    },
    {
      title: 'Profile & Settings',
      desc: 'Google OAuth, MCP bearer tokens, Dropbox backup, Gimico & webhooks',
      path: '/settings',
      icon: Settings,
      color: '#9AA0A6',
      badge: null,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Duolingo-style Daily Streak & Missed-Days Widget */}
      <StreakWidget compact />

      {/* Dual Pill Widget: Calendar Events + Tasks & Reminders */}
      <DualPillWidget
        events={events}
        tasks={tasks}
        onEventCreated={(ev) => setEvents((prev) => [ev, ...prev])}
      />

      {/* Quick Overview Widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => navigate('/daily')}
          className="rounded-3xl border p-4 text-left transition hover:brightness-105 active:scale-[0.98] flex items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div>
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Streak & Today&apos;s Mood
            </div>
            <div className="mt-1 flex items-center gap-2">
              <Flame className="h-5 w-5 text-[#FB923C]" />
              <span className="text-xl font-bold">{stats?.currentStreak ?? 0}d</span>
            </div>
            <div className="text-[11px] mt-1 capitalize" style={{ color: 'var(--text-secondary)' }}>
              {todayEntry ? `Logged: ${MOOD_META[todayEntry.mood].label}` : 'Tap to check in'}
            </div>
          </div>
          {todayEntry ? <MoodFace mood={todayEntry.mood} size={42} /> : <MoodFace mood={4} size={42} muted />}
        </button>

        <button
          type="button"
          onClick={() => navigate('/orders')}
          className="rounded-3xl border p-4 text-left transition hover:brightness-105 active:scale-[0.98]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Active Client Orders
            </span>
            <Briefcase className="h-4 w-4" style={{ color: 'var(--danger)' }} />
          </div>
          <div className="mt-2 text-2xl font-bold">{activeVideoOrders + activeWebOrders}</div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {activeVideoOrders} Video • {activeWebOrders} Web
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/tasks')}
          className="rounded-3xl border p-4 text-left transition hover:brightness-105 active:scale-[0.98]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Open Tasks
            </span>
            <CheckSquare className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div className="mt-2 text-2xl font-bold">{openTasksToday}</div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Due today or pinned
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/tasks')}
          className="rounded-3xl border p-4 text-left transition hover:brightness-105 active:scale-[0.98]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Calendar Events
            </span>
            <Calendar className="h-4 w-4" style={{ color: 'var(--success)' }} />
          </div>
          <div className="mt-2 text-2xl font-bold">{events.length}</div>
          <div className="mt-1 text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
            {events[0]?.title || 'No events today'}
          </div>
        </button>
      </div>

      {/* Command Hub Cards */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: 'var(--text-secondary)' }}>
          Command Hub
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {hubCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.path}
                type="button"
                onClick={() => navigate(card.path)}
                className="group rounded-3xl border p-5 text-left transition hover:brightness-105 active:scale-[0.98] flex flex-col justify-between gap-4"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: `${card.color}22`, color: card.color }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  {card.badge ? (
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'rgba(242, 139, 130, 0.2)', color: 'var(--danger)' }}
                    >
                      {card.badge}
                    </span>
                  ) : (
                    <ArrowRight
                      className="h-4 w-4 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition"
                      style={{ color: 'var(--text-secondary)' }}
                    />
                  )}
                </div>

                <div>
                  <h3 className="text-base font-semibold">{card.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {card.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
