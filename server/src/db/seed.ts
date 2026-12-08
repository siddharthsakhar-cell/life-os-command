import { DEMO_OWNER_ID } from '../config';
import { db } from './sqlite';
import { generateId } from '../utils/crypto';

const DEFAULT_ACTIVITIES: Array<{ name: string; icon: string; category: string }> = [
  { name: 'Archery Practice', icon: 'target', category: 'Sport' },
  { name: 'Video Editing', icon: 'film', category: 'Creative' },
  { name: 'Motion Graphics', icon: 'sparkles', category: 'Creative' },
  { name: 'CA Study', icon: 'book-open', category: 'Study' },
  { name: 'B.Com Study', icon: 'graduation-cap', category: 'Study' },
  { name: 'Reading', icon: 'book', category: 'Growth' },
  { name: 'Workout', icon: 'dumbbell', category: 'Health' },
  { name: 'Early Wake-Up', icon: 'sunrise', category: 'Habit' },
  { name: '9:30 PM Routine', icon: 'moon', category: 'Habit' },
];

export function seedDefaultActivitiesAndLists(ownerId: string): {
  todayListId: string;
  archeryListId: string;
  editingListId: string;
  studyListId: string;
} {
  const existingActivities = db
    .prepare('SELECT COUNT(*) as cnt FROM daily_activities WHERE owner_id = ?')
    .get<{ cnt: number }>(ownerId);

  if (!existingActivities || existingActivities.cnt === 0) {
    const insertAct = db.prepare(
      'INSERT INTO daily_activities (id, owner_id, name, icon, category, is_default) VALUES (?, ?, ?, ?, ?, 1)'
    );
    for (const act of DEFAULT_ACTIVITIES) {
      insertAct.run(generateId('act'), ownerId, act.name, act.icon, act.category);
    }
  }

  const existingLists = db
    .prepare('SELECT id, name FROM task_lists WHERE owner_id = ? ORDER BY sort_order ASC')
    .all<{ id: string; name: string }>(ownerId);

  if (existingLists.length > 0) {
    return {
      todayListId: existingLists[0].id,
      archeryListId: existingLists[1]?.id ?? existingLists[0].id,
      editingListId: existingLists[2]?.id ?? existingLists[0].id,
      studyListId: existingLists[3]?.id ?? existingLists[0].id,
    };
  }

  const now = new Date().toISOString();
  const todayListId = generateId('list');
  const archeryListId = generateId('list');
  const editingListId = generateId('list');
  const studyListId = generateId('list');

  const insertList = db.prepare(
    'INSERT INTO task_lists (id, owner_id, name, color, icon, google_task_list_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)'
  );
  insertList.run(todayListId, ownerId, 'Today', '#A8C7FA', 'sun', 0, now);
  insertList.run(archeryListId, ownerId, 'Archery & Fitness', '#81C995', 'target', 1, now);
  insertList.run(editingListId, ownerId, 'Editing & Client Work', '#FDD663', 'film', 2, now);
  insertList.run(studyListId, ownerId, 'CA & B.Com Study', '#F28B82', 'book-open', 3, now);

  return { todayListId, archeryListId, editingListId, studyListId };
}

export function seedDemoWorkspaceIfNeeded(): void {
  const existingUser = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get<{ id: string }>(DEMO_OWNER_ID);

  if (existingUser) {
    return;
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, name, avatar_url, is_demo, theme, notifications_enabled, sound_enabled, daily_reminder_time, created_at)
       VALUES (?, ?, ?, ?, 1, 'dark', 1, 1, '21:00', ?)`
    ).run(DEMO_OWNER_ID, 'siddharth@local.preview', 'Siddharth Sakhare', null, now);

    seedDefaultActivitiesAndLists(DEMO_OWNER_ID);
  });
}
