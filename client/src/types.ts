export type ThemeMode = 'dark' | 'light' | 'system';

export type NotificationCategory = 'tasks' | 'daily' | 'orders' | 'gemini' | 'custom';
export type NotificationSound = 'task-chime' | 'daily-bell' | 'order-alert' | 'gemini-ping';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  isDemo: boolean;
  googleConnected: boolean;
  dropboxConnected: boolean;
  gimicoConnected: boolean;
  theme: ThemeMode;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  dailyReminderTime: string; // e.g. "21:30"
}

export interface TaskList {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  icon: string;
  googleTaskListId?: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface SubTask {
  id: string;
  title: string;
  done: boolean;
}

export type RepeatRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'custom';
export type PriorityLevel = 'low' | 'medium' | 'high';

export interface TaskItem {
  id: string;
  ownerId: string;
  listId: string;
  title: string;
  notes: string;
  subtasks: SubTask[];
  priority: PriorityLevel;
  dueDate?: string | null; // YYYY-MM-DD
  reminderTime?: string | null; // HH:MM
  repeatRule: RepeatRule;
  repeatDays: number[]; // 0-6 Sun-Sat
  isCompleteDay: boolean;
  completed: boolean;
  completedAt?: string | null;
  googleTaskId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  source: 'google' | 'local';
}

export type MoodLevel = 1 | 2 | 3 | 4 | 5; // 1 Awful, 2 Bad, 3 Meh, 4 Good, 5 Amazing

export interface DailyActivity {
  id: string;
  ownerId: string;
  name: string;
  icon: string;
  category: string;
  isDefault: boolean;
}

export interface DailyEntry {
  id: string;
  ownerId: string;
  entryDate: string; // YYYY-MM-DD
  entryTime: string; // HH:MM
  mood: MoodLevel;
  activities: string[]; // activity names or IDs
  sleepHours: number;
  primaryGoal: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyStats {
  currentStreak: number;
  longestStreak: number;
  totalEntries: number;
  moodCounts: Record<MoodLevel, number>;
  topActivities: Array<{ name: string; count: number; avgMood: number }>;
}

export type NoteSource = 'manual' | 'gemini';

export interface NoteItem {
  id: string;
  ownerId: string;
  title: string;
  content: string; // markdown with H1/H2/H3, checklists, code blocks
  tags: string[];
  colorTag: string;
  pinned: boolean;
  archived: boolean;
  source: NoteSource;
  createdAt: string;
  updatedAt: string;
}

export type OrderCategory = 'video' | 'web';
export type OrderStatus = 'new' | 'in_progress' | 'review' | 'delivered';
export type OrderSource = 'website' | 'fiverr' | 'osdire' | 'manual';

export interface OrderItem {
  id: string;
  ownerId: string;
  category: OrderCategory;
  source: OrderSource;
  clientName: string;
  businessName?: string | null;
  contact: string; // email or WhatsApp
  title: string;
  packageOrSiteType: string;
  details: string; // features requested or editing notes
  rawFootageLink?: string | null;
  deadline?: string | null;
  price: string;
  status: OrderStatus;
  externalRef?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MemoryCategory =
  | 'Archery Technique'
  | 'Daily Routine & Sleep'
  | 'Digital Skills'
  | 'Studies'
  | 'Business Goals'
  | 'General';

export interface MemoryItem {
  id: string;
  ownerId: string;
  category: MemoryCategory;
  title: string;
  content: string;
  tags: string[];
  gimicoSynced: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GeminiPlanChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface GeminiPlan {
  id: string;
  ownerId: string;
  title: string;
  planDate: string; // YYYY-MM-DD
  planTime: string; // HH:MM
  category: string;
  content: string;
  checklist: GeminiPlanChecklistItem[];
  source: 'gemini' | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface VideoMetadataSave {
  id: string;
  ownerId: string;
  title: string;
  source: string;
  gimicoMediaId?: string | null;
  timestamps: string;
  pacingNotes: string;
  colorNotes: string;
  sfxNotes: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  ownerId: string;
  category: NotificationCategory;
  sound: NotificationSound;
  title: string;
  message: string;
  deepLink: string;
  read: boolean;
  scheduledFor?: string | null;
  repeatRule?: RepeatRule | null;
  delivered: boolean;
  createdAt: string;
}

export interface PendingApproval {
  id: string;
  ownerId: string;
  toolName: string;
  actionSummary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface IntegrationSettings {
  gimicoUrl: string;
  gimicoTokenSet: boolean;
  videoWebhookUrl: string;
  webWebhookUrl: string;
  webhookSecretSet: boolean;
  gmailOrderFilter: string;
  mcpEndpointUrl: string;
  mcpTokenSet: boolean;
  mcpActiveTokenPreview?: string | null;
  vapidPublicKey: string;
  googleConfigured: boolean;
  googleRedirectUri?: string;
  dropboxConfigured: boolean;
  lastGoogleSync?: string | null;
  lastDropboxBackup?: string | null;
  lastGimicoSync?: string | null;
}

export interface ToastMessage {
  id: string;
  title: string;
  message?: string;
  category?: NotificationCategory;
  deepLink?: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
}

export interface SearchResults {
  tasks: TaskItem[];
  notes: NoteItem[];
  orders: OrderItem[];
  memories: MemoryItem[];
  plans: GeminiPlan[];
  daily: DailyEntry[];
}
