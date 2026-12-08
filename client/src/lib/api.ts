import type {
  CalendarEventItem,
  DailyActivity,
  DailyEntry,
  DailyStats,
  GeminiPlan,
  IntegrationSettings,
  MemoryItem,
  NoteItem,
  NotificationItem,
  OrderItem,
  PendingApproval,
  SearchResults,
  TaskItem,
  TaskList,
  UserProfile,
  VideoMetadataSave,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      msg = errBody.error || errBody.message || msg;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(msg, res.status);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

function unwrapList<T>(data: unknown, keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(obj[key])) return obj[key] as T[];
    }
    if (Array.isArray(obj.data)) return obj.data as T[];
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function unwrapItem<T>(data: unknown, keys: string[]): T {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of keys) {
      if (obj[key] && typeof obj[key] === 'object') return obj[key] as T;
    }
    if (obj.data && typeof obj.data === 'object') return obj.data as T;
  }
  return data as T;
}

export const api = {
  // Auth & Profile
  async getMe(): Promise<UserProfile> {
    const data = await request<unknown>('/api/auth/session');
    return unwrapItem<UserProfile>(data, ['user', 'profile']);
  },
  async updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const data = await request<unknown>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<UserProfile>(data, ['user', 'profile']);
  },
  async logout(): Promise<void> {
    await request<void>('/api/auth/logout', { method: 'POST' });
  },

  // Daily Journal
  async getDailyBundle(params?: { month?: string }): Promise<{
    entries: DailyEntry[];
    activities: DailyActivity[];
    stats: DailyStats;
  }> {
    const qs = params?.month ? `?month=${encodeURIComponent(params.month)}` : '';
    return request(`/api/daily${qs}`);
  },
  async getDailyEntries(params?: { month?: string; date?: string }): Promise<DailyEntry[]> {
    const data = await this.getDailyBundle({ month: params?.month });
    const entries = data.entries || [];
    if (params?.date) return entries.filter((e) => e.entryDate === params.date);
    return entries;
  },
  async createDailyEntry(
    payload: Omit<DailyEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<DailyEntry> {
    const data = await request<unknown>('/api/daily', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<DailyEntry>(data, ['entry']);
  },
  async updateDailyEntry(id: string, patch: Partial<DailyEntry>): Promise<DailyEntry> {
    const data = await request<unknown>(`/api/daily/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<DailyEntry>(data, ['entry']);
  },
  async deleteDailyEntry(id: string): Promise<void> {
    await request<void>(`/api/daily/${id}`, { method: 'DELETE' });
  },
  async getDailyActivities(): Promise<DailyActivity[]> {
    const data = await this.getDailyBundle();
    return data.activities || [];
  },
  async createDailyActivity(payload: {
    name: string;
    icon: string;
    category?: string;
  }): Promise<DailyActivity> {
    const data = await request<unknown>('/api/daily/activities', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<DailyActivity>(data, ['activity']);
  },
  async deleteDailyActivity(id: string): Promise<void> {
    await request<void>(`/api/daily/activities/${id}`, { method: 'DELETE' });
  },
  async getDailyStats(): Promise<DailyStats> {
    const data = await this.getDailyBundle();
    return data.stats;
  },
  async getAiDailyPrompt(payload: {
    mood?: number;
    activities?: string[];
    sleepHours?: number;
    primaryGoal?: string;
  }): Promise<{ prompt: string }> {
    return request<{ prompt: string }>('/api/daily/ai-prompt', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Tasks & Calendar
  async getTaskLists(): Promise<TaskList[]> {
    const data = await request<unknown>('/api/tasks/lists');
    return unwrapList<TaskList>(data, ['lists']);
  },
  async createTaskList(payload: { name: string; color?: string; icon?: string }): Promise<TaskList> {
    const data = await request<unknown>('/api/tasks/lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<TaskList>(data, ['list']);
  },
  async deleteTaskList(id: string): Promise<void> {
    await request<void>(`/api/tasks/lists/${id}`, { method: 'DELETE' });
  },
  async getTasksWithEvents(): Promise<{ tasks: TaskItem[]; calendarEvents: CalendarEventItem[] }> {
    const data = await request<{ tasks?: TaskItem[]; calendarEvents?: CalendarEventItem[] }>('/api/tasks');
    return {
      tasks: data.tasks || [],
      calendarEvents: data.calendarEvents || [],
    };
  },
  async getTasks(): Promise<TaskItem[]> {
    const data = await this.getTasksWithEvents();
    return data.tasks;
  },
  async createTask(
    payload: Omit<TaskItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<TaskItem> {
    const data = await request<unknown>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<TaskItem>(data, ['task']);
  },
  async updateTask(id: string, patch: Partial<TaskItem>): Promise<TaskItem> {
    const data = await request<unknown>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<TaskItem>(data, ['task']);
  },
  async deleteTask(id: string): Promise<void> {
    await request<void>(`/api/tasks/${id}`, { method: 'DELETE' });
  },
  async getCalendarEvents(): Promise<CalendarEventItem[]> {
    const data = await this.getTasksWithEvents();
    return data.calendarEvents;
  },
  async syncGoogle(): Promise<{ syncedTasks?: number; syncedEvents?: number; message?: string }> {
    return request('/api/integrations/google/sync', { method: 'POST' });
  },
  async createCalendarEvent(payload: {
    title: string;
    date: string;
    startTime?: string;
    endTime?: string;
    allDay?: boolean;
    location?: string | null;
  }): Promise<{ event: CalendarEventItem; syncedToGoogle: boolean }> {
    return request('/api/calendar/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Notes
  async getNotes(): Promise<NoteItem[]> {
    const data = await request<unknown>('/api/notes');
    return unwrapList<NoteItem>(data, ['notes']);
  },
  async createNote(
    payload: Omit<NoteItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<NoteItem> {
    const data = await request<unknown>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<NoteItem>(data, ['note']);
  },
  async updateNote(id: string, patch: Partial<NoteItem>): Promise<NoteItem> {
    const data = await request<unknown>(`/api/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<NoteItem>(data, ['note']);
  },
  async deleteNote(id: string): Promise<void> {
    await request<void>(`/api/notes/${id}`, { method: 'DELETE' });
  },

  // Orders
  async getOrders(category?: 'video' | 'web'): Promise<OrderItem[]> {
    const qs = category ? `?category=${category}` : '';
    const data = await request<unknown>(`/api/orders${qs}`);
    return unwrapList<OrderItem>(data, ['orders']);
  },
  async createOrder(
    payload: Omit<OrderItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<OrderItem> {
    const data = await request<unknown>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<OrderItem>(data, ['order']);
  },
  async updateOrder(id: string, patch: Partial<OrderItem>): Promise<OrderItem> {
    const data = await request<unknown>(`/api/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<OrderItem>(data, ['order']);
  },
  async deleteOrder(id: string): Promise<void> {
    await request<void>(`/api/orders/${id}`, { method: 'DELETE' });
  },
  async simulateWebhookOrder(payload: Record<string, unknown>): Promise<OrderItem> {
    const data = await request<unknown>('/api/webhooks/orders', {
      method: 'POST',
      body: JSON.stringify({ ...payload, testMode: true }),
    });
    return unwrapItem<OrderItem>(data, ['order']);
  },
  async simulateEmailOrderAlert(payload: {
    from: string;
    subject: string;
    body: string;
  }): Promise<OrderItem> {
    const data = await request<unknown>('/api/webhooks/orders/email', {
      method: 'POST',
      body: JSON.stringify({ ...payload, testMode: true }),
    });
    return unwrapItem<OrderItem>(data, ['order']);
  },
  async scanGmailOrders(): Promise<{ detected: number; orders?: OrderItem[] }> {
    return request('/api/orders/scan-gmail', {
      method: 'POST',
    });
  },

  // 5-Year Memory Vault
  async getMemories(): Promise<MemoryItem[]> {
    const data = await request<unknown>('/api/memories');
    return unwrapList<MemoryItem>(data, ['memories', 'items']);
  },
  async createMemory(
    payload: Omit<MemoryItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<MemoryItem> {
    const data = await request<unknown>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<MemoryItem>(data, ['memory', 'item']);
  },
  async updateMemory(id: string, patch: Partial<MemoryItem>): Promise<MemoryItem> {
    const data = await request<unknown>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<MemoryItem>(data, ['memory', 'item']);
  },
  async deleteMemory(id: string): Promise<void> {
    await request<void>(`/api/memories/${id}`, { method: 'DELETE' });
  },
  async syncGimico(): Promise<{ synced?: number; message?: string }> {
    return request('/api/integrations/gimico/sync', { method: 'POST' });
  },

  // Gemini Plans
  async getGeminiPlans(): Promise<GeminiPlan[]> {
    const data = await request<unknown>('/api/gemini-plans');
    return unwrapList<GeminiPlan>(data, ['plans']);
  },
  async createGeminiPlan(
    payload: Omit<GeminiPlan, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<GeminiPlan> {
    const data = await request<unknown>('/api/gemini-plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<GeminiPlan>(data, ['plan']);
  },
  async updateGeminiPlan(id: string, patch: Partial<GeminiPlan>): Promise<GeminiPlan> {
    const data = await request<unknown>(`/api/gemini-plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<GeminiPlan>(data, ['plan']);
  },
  async deleteGeminiPlan(id: string): Promise<void> {
    await request<void>(`/api/gemini-plans/${id}`, { method: 'DELETE' });
  },

  // Video Metadata Saves
  async getVideoSaves(): Promise<VideoMetadataSave[]> {
    const data = await request<unknown>('/api/video-saves');
    return unwrapList<VideoMetadataSave>(data, ['saves', 'items']);
  },
  async createVideoSave(
    payload: Omit<VideoMetadataSave, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<VideoMetadataSave> {
    const data = await request<unknown>('/api/video-saves', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<VideoMetadataSave>(data, ['save', 'item']);
  },
  async updateVideoSave(id: string, patch: Partial<VideoMetadataSave>): Promise<VideoMetadataSave> {
    const data = await request<unknown>(`/api/video-saves/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<VideoMetadataSave>(data, ['save', 'item']);
  },
  async deleteVideoSave(id: string): Promise<void> {
    await request<void>(`/api/video-saves/${id}`, { method: 'DELETE' });
  },

  // Pending AI Approvals
  async getApprovals(): Promise<PendingApproval[]> {
    const data = await request<unknown>('/api/approvals');
    return unwrapList<PendingApproval>(data, ['approvals']);
  },
  async approveAction(id: string): Promise<PendingApproval> {
    const data = await request<unknown>(`/api/approvals/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'approved' }),
    });
    return unwrapItem<PendingApproval>(data, ['approval']);
  },
  async rejectAction(id: string): Promise<PendingApproval> {
    const data = await request<unknown>(`/api/approvals/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'rejected' }),
    });
    return unwrapItem<PendingApproval>(data, ['approval']);
  },

  // Notifications & Push
  async getNotifications(): Promise<NotificationItem[]> {
    const data = await request<unknown>('/api/notifications');
    return unwrapList<NotificationItem>(data, ['notifications']);
  },
  async createNotification(payload: {
    title: string;
    message: string;
    category: NotificationItem['category'];
    sound: NotificationItem['sound'];
    deepLink: string;
    scheduledFor?: string | null;
    repeatRule?: NotificationItem['repeatRule'];
  }): Promise<NotificationItem> {
    const data = await request<unknown>('/api/notifications/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return unwrapItem<NotificationItem>(data, ['notification']);
  },
  async markNotificationRead(id: string): Promise<void> {
    await request<void>(`/api/notifications/${id}/read`, { method: 'PATCH' });
  },
  async markAllNotificationsRead(): Promise<void> {
    await request<void>('/api/notifications/read-all', { method: 'POST' });
  },
  async deleteNotification(id: string): Promise<void> {
    await request<void>(`/api/notifications/${id}`, { method: 'DELETE' });
  },
  async subscribePush(subscription: PushSubscriptionJSON): Promise<void> {
    await request<void>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    });
  },
  async testPush(sound?: NotificationItem['sound']): Promise<void> {
    await request<void>('/api/push/test', {
      method: 'POST',
      body: JSON.stringify({ sound: sound || 'gemini-ping' }),
    });
  },

  // Settings & Integrations
  async getIntegrationSettings(): Promise<IntegrationSettings> {
    const data = await request<unknown>('/api/integrations');
    return unwrapItem<IntegrationSettings>(data, ['settings', 'integrations']);
  },
  async updateIntegrationSettings(
    patch: Record<string, string | boolean | undefined>
  ): Promise<IntegrationSettings> {
    const data = await request<unknown>('/api/integrations', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrapItem<IntegrationSettings>(data, ['settings', 'integrations']);
  },
  async generateMcpToken(): Promise<{ token: string; preview?: string }> {
    return request('/api/integrations/mcp/token', { method: 'POST' });
  },
  async revokeMcpToken(): Promise<void> {
    await request<void>('/api/integrations/mcp/token', { method: 'DELETE' });
  },
  async backupDropbox(): Promise<{ backedUpToDropbox?: boolean; snapshot?: unknown; message?: string }> {
    return request('/api/integrations/dropbox/backup', { method: 'POST' });
  },
  async syncAllIntegrations(): Promise<{
    ok: boolean;
    googleSyncedTasks: number;
    gmailOrdersDetected: number;
    gimicoSynced: number;
    message: string;
  }> {
    return request('/api/integrations/sync-all', { method: 'POST' });
  },
  async exportAllData(): Promise<Record<string, unknown>> {
    return request('/api/integrations/export');
  },

  // Global search (client-side aggregation across workspace endpoints)
  async searchAll(q: string): Promise<SearchResults> {
    const needle = q.trim().toLowerCase();
    const [tasks, notes, orders, memories, plans, daily] = await Promise.all([
      this.getTasks().catch(() => []),
      this.getNotes().catch(() => []),
      this.getOrders().catch(() => []),
      this.getMemories().catch(() => []),
      this.getGeminiPlans().catch(() => []),
      this.getDailyEntries().catch(() => []),
    ]);
    return {
      tasks: tasks.filter((t) => `${t.title} ${t.notes}`.toLowerCase().includes(needle)).slice(0, 6),
      notes: notes
        .filter((n) => `${n.title} ${n.content} ${(n.tags || []).join(' ')}`.toLowerCase().includes(needle))
        .slice(0, 6),
      orders: orders
        .filter((o) =>
          `${o.title} ${o.clientName} ${o.businessName || ''} ${o.details}`.toLowerCase().includes(needle)
        )
        .slice(0, 6),
      memories: memories
        .filter((m) => `${m.title} ${m.content} ${m.category}`.toLowerCase().includes(needle))
        .slice(0, 6),
      plans: plans.filter((p) => `${p.title} ${p.content} ${p.category}`.toLowerCase().includes(needle)).slice(0, 6),
      daily: daily
        .filter((d) => `${d.primaryGoal} ${d.note} ${d.activities.join(' ')}`.toLowerCase().includes(needle))
        .slice(0, 6),
    };
  },
};
