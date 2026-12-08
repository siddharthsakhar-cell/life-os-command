import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { playChime, primeAudioContext } from '../lib/audio';
import { restoreWorkspaceFromCloud, syncWorkspaceToCloud } from '../lib/cloudSync';
import { isVerifiedStudioOwner, studioAuth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { urlBase64ToUint8Array } from '../lib/date';
import { applyTheme, getStoredTheme, resolveTheme } from '../lib/theme';
import type {
  NotificationCategory,
  NotificationItem,
  NotificationSound,
  PendingApproval,
  ThemeMode,
  ToastMessage,
  UserProfile,
} from '../types';

interface AppContextValue {
  user: UserProfile;
  loadingUser: boolean;
  refreshUser: () => Promise<void>;
  updateUserProfile: (patch: Partial<UserProfile>) => Promise<void>;
  theme: ThemeMode;
  resolvedTheme: 'dark' | 'light';
  setTheme: (mode: ThemeMode) => void;
  cycleTheme: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  pendingApprovalsCount: number;
  refreshApprovalsCount: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  subscribeToPush: () => Promise<boolean>;
  pushStatus: 'unsupported' | 'default' | 'granted' | 'denied';
  canInstallApp: boolean;
  isAppInstalled: boolean;
  installModalOpen: boolean;
  setInstallModalOpen: (open: boolean) => void;
  installApp: () => Promise<void>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DEFAULT_USER: UserProfile = {
  id: 'demo-siddharth',
  email: 'siddharth@lifeos.local',
  name: 'Siddharth Sakhare',
  avatarUrl: null,
  isDemo: true,
  googleConnected: false,
  dropboxConnected: false,
  gimicoConnected: false,
  theme: 'dark',
  notificationsEnabled: true,
  soundEnabled: true,
  dailyReminderTime: '21:30',
};

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserProfile>(DEFAULT_USER);
  const [loadingUser, setLoadingUser] = useState(true);
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme());
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() => resolveTheme(getStoredTheme()));
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isAppInstalled, setIsAppInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(display-mode: standalone)').matches;
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsAppInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const [pushStatus, setPushStatus] = useState<'unsupported' | 'default' | 'granted' | 'denied'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const soundEnabledRef = useRef(user.soundEnabled);
  soundEnabledRef.current = user.soundEnabled;

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const installApp = useCallback(async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const res = await installPrompt.userChoice;
      if (res.outcome === 'accepted') {
        setIsAppInstalled(true);
        setInstallPrompt(null);
        setInstallModalOpen(false);
        pushToast({ title: 'Life OS App installed', tone: 'success' });
      }
      return;
    }
    setInstallModalOpen(true);
  }, [installPrompt, pushToast]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    setResolvedTheme(applyTheme(mode));
    api.updateProfile({ theme: mode }).catch(() => {});
  }, []);

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['dark', 'light', 'system'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  }, [theme, setTheme]);

  // Listen for OS theme changes when mode === 'system'
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (theme === 'system') {
        setResolvedTheme(applyTheme('system'));
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  // Prime Web Audio on first user interaction
  useEffect(() => {
    const unlock = () => primeAudioContext();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Register Service Worker & handle SW NAVIGATE messages
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
      const onMessage = (event: MessageEvent) => {
        if (event.data?.type === 'NAVIGATE' && typeof event.data.deepLink === 'string') {
          navigate(event.data.deepLink);
        }
      };
      navigator.serviceWorker.addEventListener('message', onMessage);
      return () => navigator.serviceWorker.removeEventListener('message', onMessage);
    }
  }, [navigate]);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await api.getMe();
      if (profile && profile.id) {
        setUser(profile);
        try {
          localStorage.setItem('lifeos_sound_enabled', String(profile.soundEnabled));
        } catch {
          // ignore
        }
        if (profile.theme) {
          setThemeState(profile.theme);
          setResolvedTheme(applyTheme(profile.theme));
        }
      }
    } catch {
      // Keep default preview profile gracefully if server is starting
    } finally {
      setLoadingUser(false);
    }
  }, []);

  const updateUserProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      setUser((prev) => ({ ...prev, ...patch }));
      if (typeof patch.soundEnabled === 'boolean') {
        try {
          localStorage.setItem('lifeos_sound_enabled', String(patch.soundEnabled));
        } catch {
          // ignore
        }
      }
      if (patch.theme) {
        setThemeState(patch.theme);
        setResolvedTheme(applyTheme(patch.theme));
      }
      try {
        const updated = await api.updateProfile(patch);
        if (updated && updated.id) setUser(updated);
      } catch (err) {
        pushToast({
          title: 'Could not save setting',
          message: err instanceof Error ? err.message : 'Server unavailable',
          tone: 'warning',
        });
      }
    },
    [pushToast]
  );

  const refreshNotifications = useCallback(async () => {
    try {
      const list = await api.getNotifications();
      setNotifications(list);
    } catch {
      // ignore initial offline
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await api.markNotificationRead(id);
    } catch {
      // ignore
    }
  }, []);

  const refreshApprovalsCount = useCallback(async () => {
    try {
      const list: PendingApproval[] = await api.getApprovals();
      setPendingApprovalsCount(list.filter((a) => a.status === 'pending').length);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshUser();
    refreshNotifications();
    refreshApprovalsCount();
  }, [refreshUser, refreshNotifications, refreshApprovalsCount]);

  // Cross-device & post-update cloud workspace auto-restore & sync
  useEffect(() => {
    let timer: number | null = null;
    const unsub = onAuthStateChanged(studioAuth, (u) => {
      if (isVerifiedStudioOwner(u)) {
        void restoreWorkspaceFromCloud().then((imported) => {
          if (imported > 0) {
            pushToast({ title: `Restored ${imported} item(s) from Cloud`, tone: 'success' });
          }
          void syncWorkspaceToCloud();
        });
        if (timer) window.clearInterval(timer);
        timer = window.setInterval(() => {
          void syncWorkspaceToCloud();
        }, 60_000);
      } else if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      unsub();
      if (timer) window.clearInterval(timer);
    };
  }, [pushToast]);

  // Real-time SSE listener (/api/notifications/stream)
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/notifications/stream', { withCredentials: true });
      const handleIncoming = (raw: string) => {
        try {
          const payload = JSON.parse(raw) as Partial<NotificationItem> & { type?: string };
          if (payload.type === 'ping' || payload.type === 'connected') return;

          const notif: NotificationItem = {
            id: payload.id || `sse-${Date.now()}`,
            ownerId: payload.ownerId || user.id,
            category: (payload.category as NotificationCategory) || 'custom',
            sound: (payload.sound as NotificationSound) || 'gemini-ping',
            title: payload.title || 'New Notification',
            message: payload.message || '',
            deepLink: payload.deepLink || '/notifications',
            read: Boolean(payload.read),
            delivered: true,
            createdAt: payload.createdAt || new Date().toISOString(),
          };

          setNotifications((prev) => {
            if (prev.some((p) => p.id === notif.id)) return prev;
            return [notif, ...prev];
          });

          if (soundEnabledRef.current) {
            playChime(notif.sound);
          }

          if (notif.category === 'gemini' && notif.deepLink.includes('approvals')) {
            refreshApprovalsCount();
          }

          pushToast({
            title: notif.title,
            message: notif.message,
            category: notif.category,
            deepLink: notif.deepLink,
            tone: notif.category === 'orders' ? 'danger' : 'info',
          });
        } catch {
          // ignore malformed SSE chunk
        }
      };

      es.onmessage = (ev) => handleIncoming(ev.data);
      es.addEventListener('notification', (ev) => handleIncoming((ev as MessageEvent).data));
    } catch {
      // ignore EventSource errors
    }

    return () => {
      if (es) es.close();
    };
  }, [pushToast, refreshApprovalsCount, user.id]);

  // Desktop global keyboard shortcuts: 1-5 tabs, / search, N quick add, Escape close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setSearchOpen(false);
        setQuickAddOpen(false);
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setQuickAddOpen(true);
      } else if (e.key === '1') {
        navigate('/tasks');
      } else if (e.key === '2') {
        navigate('/daily');
      } else if (e.key === '3') {
        navigate('/notes');
      } else if (e.key === '4') {
        navigate('/orders');
      } else if (e.key === '5') {
        navigate('/home');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  const subscribeToPush = useCallback(async (): Promise<boolean> => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      pushToast({ title: 'Web Push not supported in this browser', tone: 'warning' });
      return false;
    }
    try {
      const permission = await Notification.requestPermission();
      setPushStatus(permission);
      if (permission !== 'granted') {
        pushToast({ title: 'Notification permission denied', tone: 'warning' });
        return false;
      }

      const settings = await api.getIntegrationSettings();
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await api.subscribePush(existing.toJSON());
        pushToast({ title: 'Web Push active & synced', tone: 'success' });
        return true;
      }

      if (!settings.vapidPublicKey) {
        pushToast({ title: 'VAPID public key not configured on server yet', tone: 'warning' });
        return false;
      }

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(settings.vapidPublicKey),
      });
      await api.subscribePush(sub.toJSON());
      pushToast({ title: 'Low-battery Web Push enabled', tone: 'success' });
      return true;
    } catch (err) {
      pushToast({
        title: 'Push subscription failed',
        message: err instanceof Error ? err.message : 'Check VAPID configuration',
        tone: 'danger',
      });
      return false;
    }
  }, [pushToast]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (unreadCount > 0) {
      nav.setAppBadge?.(unreadCount).catch(() => {});
    } else {
      nav.clearAppBadge?.().catch(() => {});
    }
  }, [unreadCount]);

  return (
    <AppContext.Provider
      value={{
        user,
        loadingUser,
        refreshUser,
        updateUserProfile,
        theme,
        resolvedTheme,
        setTheme,
        cycleTheme,
        notifications,
        unreadCount,
        refreshNotifications,
        markNotificationRead,
        pendingApprovalsCount,
        refreshApprovalsCount,
        toasts,
        pushToast,
        dismissToast,
        searchOpen,
        setSearchOpen,
        quickAddOpen,
        setQuickAddOpen,
        subscribeToPush,
        pushStatus,
        canInstallApp: Boolean(installPrompt),
        isAppInstalled,
        installModalOpen,
        setInstallModalOpen,
        installApp,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
