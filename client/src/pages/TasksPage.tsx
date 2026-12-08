import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Flag,
  FolderPlus,
  Layers,
  MapPin,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatFriendlyDate, formatTime12h, getTodayISO } from '../lib/date';
import type {
  CalendarEventItem,
  PriorityLevel,
  RepeatRule,
  SubTask,
  TaskItem,
  TaskList,
} from '../types';

const FALLBACK_LISTS: TaskList[] = [
  { id: 'list-archery', ownerId: 'local', name: 'Archery & Fitness', color: '#81C995', icon: 'target', sortOrder: 1, createdAt: '' },
  { id: 'list-editing', ownerId: 'local', name: 'Editing & Client Work', color: '#A8C7FA', icon: 'film', sortOrder: 2, createdAt: '' },
  { id: 'list-study', ownerId: 'local', name: 'CA & B.Com Study', color: '#FDD663', icon: 'book', sortOrder: 3, createdAt: '' },
];

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const PRIORITY_COLORS: Record<PriorityLevel, string> = {
  low: '#9AA0A6',
  medium: '#FDD663',
  high: '#F28B82',
};

export const TasksPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightId = searchParams.get('id');

  const [lists, setLists] = useState<TaskList[]>(FALLBACK_LISTS);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [activeTab, setActiveTab] = useState<string>('all'); // 'all' | 'today' | list.id
  const [loading, setLoading] = useState(true);

  // Selected / Editing Task
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState('');

  // Form fields for create/edit
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [listId, setListId] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('medium');
  const [dueDate, setDueDate] = useState(getTodayISO());
  const [reminderTime, setReminderTime] = useState('');
  const [repeatRule, setRepeatRule] = useState<RepeatRule>('none');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [isCompleteDay, setIsCompleteDay] = useState(false);
  const [subtasks, setSubtasks] = useState<SubTask[]>([]);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [fetchedLists, taskBundle] = await Promise.all([
        api.getTaskLists().catch(() => []),
        api.getTasksWithEvents().catch(() => ({ tasks: [], calendarEvents: [] })),
      ]);
      if (fetchedLists.length > 0) {
        setLists(fetchedLists);
        setListId((prev) => prev || fetchedLists[0].id);
      } else {
        setListId((prev) => prev || FALLBACK_LISTS[0].id);
      }
      setTasks(taskBundle.tasks);
      setEvents(taskBundle.calendarEvents);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const populateEditor = useCallback((task: TaskItem) => {
    setSelectedTaskId(task.id);
    setTitle(task.title);
    setNotes(task.notes || '');
    setListId(task.listId);
    setPriority(task.priority);
    setDueDate(task.dueDate || '');
    setReminderTime(task.reminderTime || '');
    setRepeatRule(task.repeatRule || 'none');
    setRepeatDays(task.repeatDays || []);
    setIsCompleteDay(Boolean(task.isCompleteDay));
    setSubtasks(task.subtasks || []);
    setComposerOpen(true);
  }, []);

  const resetEditor = useCallback(
    (open = false) => {
      setSelectedTaskId(null);
      setTitle('');
      setNotes('');
      setListId(activeTab !== 'all' && activeTab !== 'today' ? activeTab : lists[0]?.id || FALLBACK_LISTS[0].id);
      setPriority('medium');
      setDueDate(getTodayISO());
      setReminderTime('');
      setRepeatRule('none');
      setRepeatDays([]);
      setIsCompleteDay(false);
      setSubtasks([]);
      setNewSubtaskText('');
      setComposerOpen(open);
    },
    [activeTab, lists]
  );

  // Handle ?id= or ?new=1
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      resetEditor(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, resetEditor]);

  useEffect(() => {
    if (highlightId && tasks.length > 0) {
      const target = tasks.find((t) => t.id === highlightId);
      if (target) {
        populateEditor(target);
      }
    }
  }, [highlightId, tasks, populateEditor]);

  const toggleTaskDone = async (task: TaskItem) => {
    const nextDone = !task.completed;
    const prev = tasks;
    setTasks((cur) =>
      cur.map((t) =>
        t.id === task.id
          ? { ...t, completed: nextDone, completedAt: nextDone ? new Date().toISOString() : null }
          : t
      )
    );
    try {
      const updated = await api.updateTask(task.id, { completed: nextDone });
      setTasks((cur) => cur.map((t) => (t.id === task.id ? updated : t)));
    } catch {
      setTasks(prev);
      pushToast({ title: 'Could not update task', tone: 'danger' });
    }
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const payload = {
      listId: listId || lists[0]?.id || 'list-archery',
      title: title.trim(),
      notes,
      subtasks,
      priority,
      dueDate: dueDate || null,
      reminderTime: reminderTime || null,
      repeatRule,
      repeatDays,
      isCompleteDay,
      completed: false,
      completedAt: null,
      googleTaskId: null,
    };

    if (selectedTaskId) {
      const existing = tasks.find((t) => t.id === selectedTaskId);
      const prev = tasks;
      setTasks((cur) =>
        cur.map((t) =>
          t.id === selectedTaskId ? { ...t, ...payload, completed: existing?.completed ?? false } : t
        )
      );
      try {
        const updated = await api.updateTask(selectedTaskId, {
          ...payload,
          completed: existing?.completed ?? false,
        });
        setTasks((cur) => cur.map((t) => (t.id === selectedTaskId ? updated : t)));
        pushToast({ title: 'Task saved', tone: 'success' });
      } catch {
        setTasks(prev);
        pushToast({ title: 'Failed to save task', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: TaskItem = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setTasks((cur) => [optimistic, ...cur]);
    resetEditor(false);

    try {
      const created = await api.createTask(payload);
      setTasks((cur) => cur.map((t) => (t.id === tempId ? created : t)));
      pushToast({
        title: 'Task created',
        message: created.reminderTime ? `Reminder set for ${formatTime12h(created.reminderTime)}` : undefined,
        tone: 'success',
      });
    } catch {
      setTasks((cur) => cur.filter((t) => t.id !== tempId));
      pushToast({ title: 'Failed to create task', tone: 'danger' });
    }
  };

  const handleDeleteTask = async (id: string) => {
    const prev = tasks;
    setTasks((cur) => cur.filter((t) => t.id !== id));
    if (selectedTaskId === id) resetEditor(false);
    try {
      await api.deleteTask(id);
      pushToast({ title: 'Task deleted', tone: 'info' });
    } catch {
      setTasks(prev);
      pushToast({ title: 'Could not delete task', tone: 'danger' });
    }
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newListName.trim();
    if (!name) return;
    try {
      const created = await api.createTaskList({ name, color: '#A8C7FA', icon: 'list' });
      setLists((prev) => [...prev, created]);
      setActiveTab(created.id);
      setNewListName('');
      setNewListOpen(false);
      pushToast({ title: `List "${created.name}" created`, tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to create list', tone: 'danger' });
    }
  };

  const addSubtask = () => {
    const text = newSubtaskText.trim();
    if (!text) return;
    setSubtasks((prev) => [...prev, { id: `sub-${Date.now()}`, title: text, done: false }]);
    setNewSubtaskText('');
  };

  const todayISO = getTodayISO();

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (activeTab === 'today') return t.dueDate === todayISO || t.isCompleteDay;
      if (activeTab !== 'all') return t.listId === activeTab;
      return true;
    });
  }, [tasks, activeTab, todayISO]);

  const activeTasks = filteredTasks.filter((t) => !t.completed);
  const completedTasks = filteredTasks.filter((t) => t.completed);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Today's Schedule & Events (Google Calendar Strip) */}
      <section
        className="rounded-3xl border p-4 sm:p-5 space-y-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">Today&apos;s Schedule & Events</h2>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-mono"
              style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
            >
              {events.length}
            </span>
          </div>
        </div>

        {events.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            No calendar events scheduled for today. Connect Google Calendar in Settings or let Gemini add events via MCP.
          </p>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="shrink-0 min-w-[210px] max-w-[260px] rounded-2xl border p-3 space-y-1"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--accent)' }}>
                  <span className="font-mono">
                    {ev.allDay
                      ? 'All Day'
                      : `${new Date(ev.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                  </span>
                  <span className="uppercase text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {ev.source}
                  </span>
                </div>
                <div className="text-sm font-medium truncate">{ev.title}</div>
                {ev.location && (
                  <div className="flex items-center gap-1 text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{ev.location}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Google Tasks-Style Horizontal Scrollable List Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'all', name: 'All' },
          { id: 'today', name: 'Today' },
          ...lists.map((l) => ({ id: l.id, name: l.name })),
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="shrink-0 rounded-full px-4 py-2 text-xs sm:text-sm font-medium transition active:scale-[0.97]"
              style={{
                backgroundColor: active ? 'var(--accent-tint)' : 'var(--bg-surface)',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--border-hairline)'}`,
              }}
            >
              {tab.name}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setNewListOpen(true)}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-dashed px-3.5 py-2 text-xs font-medium transition active:scale-[0.97]"
          style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>New List</span>
        </button>
      </div>

      {/* Split-Pane Workspace: Task List (left) + Rich Task Creator/Editor (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Task List */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              {activeTasks.length} Open Tasks
            </span>
            <button
              type="button"
              onClick={() => resetEditor(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.97]"
              style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Task</span>
            </button>
          </div>

          {loading ? (
            <div
              className="rounded-3xl border p-8 text-center text-sm"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
            >
              Loading tasks...
            </div>
          ) : activeTasks.length === 0 ? (
            <div
              className="rounded-3xl border p-8 text-center space-y-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <p className="text-sm font-medium">All clear in this list</p>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Tap &ldquo;Add Task&rdquo; to schedule a task with reminder chime & repeat rules.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeTasks.map((task) => {
                const isSelected = selectedTaskId === task.id;
                const isHighlighted = highlightId === task.id;
                const listObj = lists.find((l) => l.id === task.listId);
                const doneSubCount = (task.subtasks || []).filter((s) => s.done).length;

                return (
                  <div
                    key={task.id}
                    onClick={() => populateEditor(task)}
                    className={`rounded-2xl border p-4 flex items-start gap-3 cursor-pointer transition hover:brightness-105 active:scale-[0.99] ${
                      isHighlighted ? 'animate-highlight' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: isSelected || isHighlighted ? 'var(--accent)' : 'var(--border-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTaskDone(task);
                      }}
                      className="mt-0.5 shrink-0 transition active:scale-90"
                      style={{ color: PRIORITY_COLORS[task.priority] }}
                      aria-label="Complete task"
                    >
                      <Circle className="h-5 w-5" />
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[15px] font-medium leading-snug">{task.title}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {task.isCompleteDay && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                            >
                              Day Block
                            </span>
                          )}
                          <Flag className="h-3.5 w-3.5" style={{ color: PRIORITY_COLORS[task.priority] }} />
                        </div>
                      </div>

                      {task.notes && (
                        <p className="text-xs line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                          {task.notes}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {listObj && (
                          <span
                            className="rounded-full px-2 py-0.5"
                            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                          >
                            {listObj.name}
                          </span>
                        )}
                        {task.dueDate && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              color: task.dueDate < todayISO ? 'var(--danger)' : 'var(--text-secondary)',
                            }}
                          >
                            <Calendar className="h-3 w-3" />
                            {formatFriendlyDate(task.dueDate)}
                          </span>
                        )}
                        {task.reminderTime && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono"
                            style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                          >
                            <Bell className="h-3 w-3" />
                            {formatTime12h(task.reminderTime)}
                          </span>
                        )}
                        {task.repeatRule !== 'none' && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 capitalize"
                            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                          >
                            <Repeat className="h-3 w-3" />
                            {task.repeatRule}
                          </span>
                        )}
                        {task.subtasks && task.subtasks.length > 0 && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                            style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                          >
                            <Layers className="h-3 w-3" />
                            {doneSubCount}/{task.subtasks.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Completed Tasks Accordion */}
          {completedTasks.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowCompleted((s) => !s)}
                className="text-xs font-medium px-2 py-1 rounded-lg hover:bg-white/5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {showCompleted ? 'Hide' : 'Show'} Completed ({completedTasks.length})
              </button>
              {showCompleted && (
                <div className="mt-2 space-y-2 opacity-70">
                  {completedTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-2xl border p-3.5 flex items-center justify-between gap-3"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
                    >
                      <button
                        type="button"
                        onClick={() => toggleTaskDone(task)}
                        className="flex items-center gap-3 min-w-0 text-left"
                      >
                        <CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: 'var(--success)' }} />
                        <span className="text-sm line-through truncate">{task.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task.id)}
                        className="p-1.5 rounded-lg hover:bg-white/10"
                        style={{ color: 'var(--danger)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rich Task Creator / Editor Pane (Always visible on desktop, modal/sheet on mobile when open) */}
        <div
          className={`lg:col-span-5 ${
            composerOpen
              ? 'fixed inset-0 z-50 bg-black/65 backdrop-blur-sm p-4 overflow-y-auto lg:static lg:bg-transparent lg:backdrop-blur-none lg:p-0'
              : 'hidden lg:block'
          }`}
        >
          <form
            onSubmit={handleSaveTask}
            className="rounded-3xl border p-5 space-y-4 shadow-xl lg:shadow-none lg:sticky lg:top-20"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {selectedTaskId ? 'Edit Task' : 'New Task'}
              </h3>
              <div className="flex items-center gap-1">
                {selectedTaskId && (
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(selectedTaskId)}
                    className="rounded-full p-2 hover:bg-white/10"
                    style={{ color: 'var(--danger)' }}
                    title="Delete task"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => resetEditor(false)}
                  className="lg:hidden rounded-full p-2 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm font-medium outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detailed notes, links, or study chapters..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            {/* Subtasks */}
            <div className="space-y-2">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Subtasks
              </label>
              {subtasks.map((sub) => (
                <div key={sub.id} className="flex items-center gap-2 text-sm">
                  <button
                    type="button"
                    onClick={() =>
                      setSubtasks((prev) =>
                        prev.map((s) => (s.id === sub.id ? { ...s, done: !s.done } : s))
                      )
                    }
                    className="h-4 w-4 rounded border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: sub.done ? 'var(--success)' : 'transparent',
                      borderColor: sub.done ? 'var(--success)' : 'var(--text-secondary)',
                      color: '#062E6F',
                    }}
                  >
                    {sub.done && <Check className="h-3 w-3" />}
                  </button>
                  <span className={`flex-1 truncate ${sub.done ? 'line-through opacity-60' : ''}`}>
                    {sub.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubtasks((prev) => prev.filter((s) => s.id !== sub.id))}
                    className="opacity-60 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newSubtaskText}
                  onChange={(e) => setNewSubtaskText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSubtask();
                    }
                  }}
                  placeholder="Add subtask..."
                  className="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <button
                  type="button"
                  onClick={addSubtask}
                  className="rounded-xl px-3 py-1.5 text-xs font-medium"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--accent)' }}
                >
                  Add
                </button>
              </div>
            </div>

            {/* List & Priority */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  List
                </label>
                <select
                  value={listId}
                  onChange={(e) => setListId(e.target.value)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                >
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Priority
                </label>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {(['low', 'medium', 'high'] as PriorityLevel[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className="rounded-xl py-2 text-xs font-medium capitalize border transition"
                      style={{
                        backgroundColor: priority === p ? `${PRIORITY_COLORS[p]}24` : 'var(--bg-pill)',
                        borderColor: priority === p ? PRIORITY_COLORS[p] : 'var(--border-hairline)',
                        color: priority === p ? PRIORITY_COLORS[p] : 'var(--text-secondary)',
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Due Date & Exact Reminder Time */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                  <Calendar className="h-3 w-3" /> Due Date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
              </div>

              <div>
                <label className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                  <Clock className="h-3 w-3" /> Reminder Time
                </label>
                <input
                  type="time"
                  value={reminderTime}
                  onChange={(e) => setReminderTime(e.target.value)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
              </div>
            </div>

            {/* Repeat Rule */}
            <div className="space-y-2">
              <label className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                <Repeat className="h-3 w-3" /> Repeat Rule
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(['none', 'daily', 'weekdays', 'weekly', 'custom'] as RepeatRule[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRepeatRule(r)}
                    className="rounded-full px-3 py-1 text-xs capitalize border transition"
                    style={{
                      backgroundColor: repeatRule === r ? 'var(--accent-tint)' : 'var(--bg-pill)',
                      borderColor: repeatRule === r ? 'var(--accent)' : 'var(--border-hairline)',
                      color: repeatRule === r ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {repeatRule === 'custom' && (
                <div className="grid grid-cols-7 gap-1 pt-1">
                  {WEEKDAYS.map((day, idx) => {
                    const active = repeatDays.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setRepeatDays((prev) =>
                            prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx]
                          )
                        }
                        className="h-8 rounded-xl text-xs font-semibold border transition"
                        style={{
                          backgroundColor: active ? 'var(--btn-fill)' : 'var(--bg-pill)',
                          borderColor: active ? 'var(--btn-fill)' : 'var(--border-hairline)',
                          color: active ? 'var(--btn-text)' : 'var(--text-secondary)',
                        }}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Complete-Day Block Toggle */}
            <label
              className="flex items-center justify-between rounded-2xl border p-3 cursor-pointer"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              <div>
                <div className="text-xs font-semibold">Complete-Day Focus Block</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Pin to Today view as a full-day commitment
                </div>
              </div>
              <input
                type="checkbox"
                checked={isCompleteDay}
                onChange={(e) => setIsCompleteDay(e.target.checked)}
                className="h-4 w-4 accent-[#A8C7FA]"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              {selectedTaskId && (
                <button
                  type="button"
                  onClick={() => resetEditor(false)}
                  className="rounded-full px-4 py-2 text-xs font-medium"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                >
                  New Mode
                </button>
              )}
              <button
                type="submit"
                className="rounded-full px-5 py-2.5 text-sm font-semibold transition active:scale-[0.98]"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {selectedTaskId ? 'Save Changes' : 'Create Task'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* New Task List Modal */}
      {newListOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setNewListOpen(false)}
        >
          <form
            onSubmit={handleCreateList}
            onClick={(e) => e.stopPropagation()}
            className="animate-pop-in w-full max-w-sm rounded-3xl border p-5 space-y-4 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <h3 className="text-base font-semibold">New Task List</h3>
            <input
              type="text"
              autoFocus
              required
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="e.g. YouTube Channel, AXIS Web"
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewListOpen(false)}
                className="rounded-full px-4 py-2 text-xs font-medium"
                style={{ backgroundColor: 'var(--bg-pill)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                Create List
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
