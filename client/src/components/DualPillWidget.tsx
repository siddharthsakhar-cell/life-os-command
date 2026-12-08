import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, CheckCircle2, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { getTodayISO } from '../lib/date';
import type { CalendarEventItem, TaskItem } from '../types';

export const DualPillWidget: React.FC<{
  events: CalendarEventItem[];
  tasks: TaskItem[];
  onEventCreated?: (ev: CalendarEventItem) => void;
}> = ({ events, tasks, onEventCreated }) => {
  const navigate = useNavigate();
  const { pushToast } = useApp();

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [allDay, setAllDay] = useState(false);
  const [saving, setSaving] = useState(false);

  const openTasks = tasks.filter((t) => !t.completed);
  const nextEvent = events[0];

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const res = await api.createCalendarEvent({
        title: title.trim(),
        date,
        startTime: allDay ? undefined : startTime,
        endTime: allDay ? undefined : endTime,
        allDay,
      });
      onEventCreated?.(res.event);
      setEventModalOpen(false);
      setTitle('');
      pushToast({
        title: res.syncedToGoogle ? 'Event added & synced to Google Calendar' : 'Event added locally',
        tone: 'success',
      });
    } catch {
      pushToast({ title: 'Could not add event', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Dual Pill Widget matching Android Launcher Dark Glass Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Left Pill: Calendar Events */}
        <div
          className="flex items-center justify-between gap-3 rounded-full border px-5 py-3.5 shadow-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <button
            type="button"
            onClick={() => navigate('/tasks')}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Calendar className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Google Calendar</span>
            </div>
            <div className="mt-0.5 truncate text-sm font-medium">
              {nextEvent ? `${nextEvent.title} (${events.length})` : 'No events'}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setEventModalOpen(true)}
            title="Add Calendar Event"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Right Pill: Tasks & Reminders */}
        <div
          className="flex items-center justify-between gap-3 rounded-full border px-5 py-3.5 shadow-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <button
            type="button"
            onClick={() => navigate('/tasks')}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#81C995]" />
              <span>Tasks &amp; Reminders</span>
            </div>
            <div className="mt-0.5 truncate text-sm font-medium">
              {openTasks.length === 0
                ? 'Completed all reminders'
                : `${openTasks.length} open — ${openTasks[0].title}`}
            </div>
          </button>
          <button
            type="button"
            onClick={() => navigate('/tasks?new=1')}
            title="Add Task"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--bg-pill)', color: '#81C995' }}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Add Calendar Event Modal */}
      {eventModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateEvent}
            className="w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-3"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Add Calendar Event</h3>
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="rounded-xl p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Event title (syncs to Google Calendar)"
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-xl border px-3 py-2 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}>
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => setAllDay(e.target.checked)}
                />
                <span>All day</span>
              </label>
            </div>
            {!allDay && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-xl border px-3 py-2 text-xs font-mono outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-xl border px-3 py-2 text-xs font-mono outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="rounded-xl border px-4 py-2 text-xs"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {saving ? 'Saving...' : 'Save Event'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
