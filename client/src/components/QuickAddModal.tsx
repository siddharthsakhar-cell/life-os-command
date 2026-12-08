import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, Briefcase, CheckSquare, FileText, Smile, Sparkles, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const QuickAddModal: React.FC = () => {
  const { quickAddOpen, setQuickAddOpen } = useApp();
  const navigate = useNavigate();

  if (!quickAddOpen) return null;

  const actions = [
    {
      label: 'Daily Check-In',
      desc: 'Log mood, activities, sleep & goal',
      icon: Smile,
      path: '/daily?new=1',
      color: '#81C995',
    },
    {
      label: 'New Task',
      desc: 'Add task with reminder & repeat rule',
      icon: CheckSquare,
      path: '/tasks?new=1',
      color: '#A8C7FA',
    },
    {
      label: 'New Structured Note',
      desc: 'Headings, checklists or prompt block',
      icon: FileText,
      path: '/notes?new=1',
      color: '#FDD663',
    },
    {
      label: 'New Client Order',
      desc: 'Log Video Editing or Web Dev order',
      icon: Briefcase,
      path: '/orders?new=1',
      color: '#F28B82',
    },
    {
      label: '5-Year Memory',
      desc: 'Store long-term knowledge or routine',
      icon: Brain,
      path: '/home/memory?new=1',
      color: '#C58AF9',
    },
    {
      label: 'Gemini Plan',
      desc: 'Create dated study or project plan',
      icon: Sparkles,
      path: '/home/gemini-notes?new=1',
      color: '#8AB4F8',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={() => setQuickAddOpen(false)}
    >
      <div
        className="animate-pop-in w-full max-w-lg rounded-3xl border p-5 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold">Quick Create</h3>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Jump straight to creating an item (shortcut: N)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQuickAddOpen(false)}
            className="rounded-full p-2 transition hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {actions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  setQuickAddOpen(false);
                  navigate(a.path);
                }}
                className="flex items-start gap-3 rounded-2xl border p-3.5 text-left transition hover:brightness-110 active:scale-[0.98]"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: `${a.color}22`, color: a.color }}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium">{a.label}</div>
                  <div className="text-xs leading-snug mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {a.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
