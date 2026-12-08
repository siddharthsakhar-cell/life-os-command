import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Clock,
  Crown,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  IndianRupee,
  Layers,
  Link2,
  LogIn,
  LogOut,
  MessageCircle,
  Monitor,
  Plus,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { playChime } from '../lib/audio';
import {
  isVerifiedStudioOwner,
  REQUIRED_FIRESTORE_RULES,
  signInOwnerWithGoogle,
  STUDIO_OWNER_EMAIL,
  studioAuth,
  studioDb,
} from '../lib/firebase';

export type WebOrderStatus = 'New' | 'In Design / Dev' | 'Preview Sent' | 'Completed';
export type WebPaymentStatus = 'unpaid' | 'partial' | 'paid';

const WEB_STATUS_PIPELINE: Array<{ status: WebOrderStatus; stageIndex: number; color: string }> = [
  { status: 'New', stageIndex: 0, color: '#F28B82' },
  { status: 'In Design / Dev', stageIndex: 1, color: '#FDD663' },
  { status: 'Preview Sent', stageIndex: 2, color: '#A8C7FA' },
  { status: 'Completed', stageIndex: 3, color: '#81C995' },
];

export interface WebOrderDoc {
  orderId: string;
  externalRef?: string;
  source?: 'website' | 'fiverr' | 'osdire' | 'manual';
  clientName: string;
  businessName?: string;
  clientEmail?: string;
  clientWhatsapp?: string;
  siteType?: string;
  pagesCount?: string | number;
  featuresRequested?: string;
  referenceUrl?: string;
  brief?: string;
  previewLink?: string;
  priceInr?: number;
  priceUsd?: number;
  priceLabel?: string;
  paymentStatus: WebPaymentStatus;
  status: WebOrderStatus;
  stageIndex: number;
  isVip: boolean;
  deadline?: string;
  submittedAt?: unknown;
  completedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebProjectDoc {
  id: string;
  rank: number;
  title: string;
  description: string;
  category: string;
  liveUrl?: string;
  githubUrl?: string;
  previewImageUrl?: string;
  videoUrl?: string;
  techStack?: string[];
  highlightSpec?: string;
  isVisible: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebPaymentDoc {
  id: string;
  orderId: string;
  type: 'order' | 'advance' | 'final';
  amountInr: number;
  method?: string;
  referenceNote?: string;
  clientName?: string;
  clientEmail?: string;
  verified: boolean;
  submittedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebAnalyticsVisitDoc {
  id: string;
  visitorId: string;
  dateKey: string;
  hourOfDay: number;
  page: string;
  source: string;
  referrerHost: string;
  device: 'Mobile' | 'Tablet' | 'Desktop';
  utmSource: string;
  visitedAt?: unknown;
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

function formatDate(val: unknown): string {
  const ms = toMillis(val);
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatHourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix}`;
}

function whatsappUrl(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.replace(/^\+/, '')}`;
}

const WebTrafficView: React.FC = () => {
  const [visits, setVisits] = useState<WebAnalyticsVisitDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(studioDb, 'web_analytics_visits'), limit(500)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as WebAnalyticsVisitDoc),
          id: (d.data() as WebAnalyticsVisitDoc).id || d.id,
        }));
        list.sort((a, b) => toMillis(b.visitedAt) - toMillis(a.visitedAt));
        setVisits(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const todayKey = formatDateKey(now);
    const last7Keys = new Set<string>();
    const last14Days: Array<{ key: string; shortLabel: string; count: number; unique: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = formatDateKey(d);
      if (i < 7) last7Keys.add(key);
      last14Days.push({
        key,
        shortLabel: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        count: 0,
        unique: 0,
      });
    }

    const dayCounts = new Map<string, number>();
    const dayVisitors = new Map<string, Set<string>>();
    const todayVisitors = new Set<string>();
    const totalVisitors = new Set<string>();
    const hourCounts = new Array<number>(24).fill(0);
    const sourceCounts = new Map<string, number>();
    const pageCounts = new Map<string, number>();
    const deviceCounts = new Map<string, number>();

    let todayVisits = 0;
    let last7Visits = 0;

    for (const v of visits) {
      if (v.visitorId) totalVisitors.add(v.visitorId);
      const dKey = v.dateKey || (toMillis(v.visitedAt) ? formatDateKey(new Date(toMillis(v.visitedAt))) : '');
      if (dKey === todayKey) {
        todayVisits += 1;
        if (v.visitorId) todayVisitors.add(v.visitorId);
      }
      if (dKey && last7Keys.has(dKey)) last7Visits += 1;
      if (dKey) {
        dayCounts.set(dKey, (dayCounts.get(dKey) || 0) + 1);
        if (v.visitorId) {
          let s = dayVisitors.get(dKey);
          if (!s) {
            s = new Set();
            dayVisitors.set(dKey, s);
          }
          s.add(v.visitorId);
        }
      }
      const h = Number(v.hourOfDay);
      if (!Number.isNaN(h) && h >= 0 && h <= 23) hourCounts[h] += 1;
      sourceCounts.set(v.source || 'Direct', (sourceCounts.get(v.source || 'Direct') || 0) + 1);
      pageCounts.set(v.page || 'home', (pageCounts.get(v.page || 'home') || 0) + 1);
      deviceCounts.set(v.device || 'Desktop', (deviceCounts.get(v.device || 'Desktop') || 0) + 1);
    }

    for (const day of last14Days) {
      day.count = dayCounts.get(day.key) || 0;
      day.unique = dayVisitors.get(day.key)?.size || 0;
    }

    let peakHour = 0;
    let peakHourCount = 0;
    hourCounts.forEach((c, idx) => {
      if (c > peakHourCount) {
        peakHourCount = c;
        peakHour = idx;
      }
    });

    return {
      todayVisits,
      todayUnique: todayVisitors.size,
      last7Visits,
      totalVisits: visits.length,
      totalUnique: totalVisitors.size,
      peakHour,
      peakHourCount,
      last14Days,
      max14DayCount: Math.max(1, ...last14Days.map((d) => d.count)),
      sources: Array.from(sourceCounts.entries()).sort((a, b) => b[1] - a[1]),
      pages: Array.from(pageCounts.entries()).sort((a, b) => b[1] - a[1]),
      devices: Array.from(deviceCounts.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [visits]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
        Loading AXIS SEO & Traffic analytics...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-2.5 text-xs text-[var(--danger)]">
          Analytics error: {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Today&apos;s Visits</span>
            <Eye size={14} className="text-[var(--accent)]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.todayVisits}</div>
          <div className="mt-1 flex items-center gap-1 text-xs text-[#81C995]">
            <Users size={12} />
            <span>{stats.todayUnique} unique today</span>
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Last 7 Days</span>
            <TrendingUp size={14} className="text-[#81C995]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.last7Visits}</div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">Rolling 7-day visits</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Total Recorded</span>
            <Activity size={14} className="text-[var(--accent)]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.totalVisits}</div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">{stats.totalUnique} unique visitors</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Peak Hour</span>
            <Clock size={14} className="text-[#FDD663]" />
          </div>
          <div className="mt-2 text-2xl font-bold">
            {stats.peakHourCount > 0 ? formatHourLabel(stats.peakHour) : '—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {stats.peakHourCount > 0 ? `${stats.peakHourCount} visits` : 'Waiting for data'}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">14-Day AXIS Visits</h3>
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            Max {stats.max14DayCount}/day
          </span>
        </div>
        <div className="flex h-36 items-end gap-1.5 sm:gap-2">
          {stats.last14Days.map((day) => {
            const pct = Math.max(6, Math.round((day.count / stats.max14DayCount) * 100));
            return (
              <div key={day.key} className="flex flex-1 flex-col items-center gap-1" title={`${day.shortLabel}: ${day.count}`}>
                <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                  {day.count > 0 ? day.count : ''}
                </span>
                <div className="flex h-24 w-full items-end rounded-lg bg-[var(--bg-pill)]/50 p-0.5">
                  <div
                    className="w-full rounded-md"
                    style={{
                      height: `${day.count === 0 ? 4 : pct}%`,
                      backgroundColor: day.count > 0 ? 'var(--accent)' : 'var(--border-hairline)',
                    }}
                  />
                </div>
                <span className="text-[9px] text-[var(--text-secondary)]">
                  {day.shortLabel.split(' ')[1] || day.shortLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3 flex items-center gap-2">
            <Globe size={15} className="text-[var(--accent)]" />
            <h3 className="text-sm font-semibold">Sources</h3>
          </div>
          <div className="space-y-2">
            {stats.sources.map(([src, count]) => (
              <div key={src} className="flex items-center justify-between text-xs">
                <span>{src}</span>
                <span className="font-mono text-[var(--text-secondary)]">{count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h3 className="mb-3 text-sm font-semibold">Top Pages</h3>
          <div className="space-y-2">
            {stats.pages.map(([pg, count]) => (
              <div key={pg} className="flex items-center justify-between text-xs">
                <span className="font-mono">/{pg}</span>
                <span className="font-mono text-[var(--accent)]">{count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h3 className="mb-3 text-sm font-semibold">Devices</h3>
          <div className="space-y-2">
            {stats.devices.map(([dev, count]) => {
              const Icon = dev === 'Mobile' ? Smartphone : dev === 'Tablet' ? Tablet : Monitor;
              return (
                <div key={dev} className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon size={13} className="text-[var(--accent)]" />
                    {dev}
                  </span>
                  <span className="font-mono text-[var(--text-secondary)]">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const WebStudioTab: React.FC = () => {
  const { pushToast } = useApp();
  const [searchParams] = useSearchParams();
  const targetOrderId = searchParams.get('id');

  const [fbUser, setFbUser] = useState<User | null>(studioAuth.currentUser);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'orders' | 'projects' | 'analytics'>('orders');

  const [orders, setOrders] = useState<WebOrderDoc[]>([]);
  const [payments, setPayments] = useState<WebPaymentDoc[]>([]);
  const [projects, setProjects] = useState<WebProjectDoc[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<WebOrderDoc | null>(null);
  const [previewDraft, setPreviewDraft] = useState('');

  // Project modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<WebProjectDoc | null>(null);
  const [pTitle, setPTitle] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pCategory, setPCategory] = useState('Interactive Web');
  const [pLiveUrl, setPLiveUrl] = useState('');
  const [pGithubUrl, setPGithubUrl] = useState('');
  const [pImageUrl, setPImageUrl] = useState('');
  const [pTechStack, setPTechStack] = useState('React, TypeScript, Motion');
  const [pHighlight, setPHighlight] = useState('');

  const ownerVerified = isVerifiedStudioOwner(fbUser);
  const initialOrdersLoadedRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return onAuthStateChanged(studioAuth, (u) => {
      setFbUser(u);
      setAuthLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!ownerVerified) {
      setOrders([]);
      setPayments([]);
      setProjects([]);
      return;
    }
    setSyncError(null);

    const unsubOrders = onSnapshot(
      query(collection(studioDb, 'web_orders'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as WebOrderDoc),
          orderId: (d.data() as WebOrderDoc).orderId || d.id,
        }));
        list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        if (!initialOrdersLoadedRef.current) {
          list.forEach((o) => seenOrderIdsRef.current.add(o.orderId));
          initialOrdersLoadedRef.current = true;
        } else {
          for (const o of list) {
            if (!seenOrderIdsRef.current.has(o.orderId)) {
              seenOrderIdsRef.current.add(o.orderId);
              playChime('order-alert', true);
              pushToast({
                title: `New AXIS Web Order: ${o.orderId}`,
                message: `${o.clientName}${o.businessName ? ` (${o.businessName})` : ''} — ${o.siteType || 'Website'}`,
                category: 'orders',
                tone: 'danger',
                deepLink: `/orders?tab=web&id=${encodeURIComponent(o.orderId)}`,
              });
            }
          }
        }
        setOrders(list);
      },
      (err) => setSyncError(err.message)
    );

    const unsubPayments = onSnapshot(
      query(collection(studioDb, 'web_payments'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as WebPaymentDoc),
          id: (d.data() as WebPaymentDoc).id || d.id,
        }));
        list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setPayments(list);
      },
      (err) => setSyncError(err.message)
    );

    const unsubProjects = onSnapshot(
      query(collection(studioDb, 'web_projects'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as WebProjectDoc),
          id: (d.data() as WebProjectDoc).id || d.id,
        }));
        list.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
        setProjects(list);
      },
      (err) => setSyncError(err.message)
    );

    return () => {
      unsubOrders();
      unsubPayments();
      unsubProjects();
    };
  }, [ownerVerified, pushToast]);

  useEffect(() => {
    if (targetOrderId && orders.length > 0) {
      const found = orders.find((o) => o.orderId === targetOrderId);
      if (found) {
        setSelectedOrder(found);
        setPreviewDraft(found.previewLink || '');
      }
    }
  }, [targetOrderId, orders]);

  const paymentsByOrder = useMemo(() => {
    const map = new Map<string, WebPaymentDoc[]>();
    for (const p of payments) {
      const arr = map.get(p.orderId) || [];
      arr.push(p);
      map.set(p.orderId, arr);
    }
    return map;
  }, [payments]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      const signedInUser = await signInOwnerWithGoogle();
      if (!isVerifiedStudioOwner(signedInUser)) {
        pushToast({
          title: 'Wrong Google Account',
          message: `Please sign in as ${STUDIO_OWNER_EMAIL}.`,
          tone: 'warning',
        });
      } else {
        pushToast({ title: 'AXIS Web Studio connected', tone: 'success' });
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed — allow popups and try again.');
    }
  };

  const updateOrderStatus = async (order: WebOrderDoc, nextStatus: WebOrderStatus) => {
    const meta = WEB_STATUS_PIPELINE.find((s) => s.status === nextStatus)!;
    try {
      await updateDoc(doc(studioDb, 'web_orders', order.orderId), {
        status: nextStatus,
        stageIndex: meta.stageIndex,
        ...(nextStatus === 'Completed' ? { completedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
      if (selectedOrder?.orderId === order.orderId) {
        setSelectedOrder({ ...order, status: nextStatus, stageIndex: meta.stageIndex });
      }
      pushToast({ title: `${order.orderId} → ${nextStatus}`, tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to update status', tone: 'danger' });
    }
  };

  const toggleVip = async (order: WebOrderDoc) => {
    try {
      await updateDoc(doc(studioDb, 'web_orders', order.orderId), {
        isVip: !order.isVip,
        updatedAt: serverTimestamp(),
      });
      if (selectedOrder?.orderId === order.orderId) {
        setSelectedOrder({ ...order, isVip: !order.isVip });
      }
    } catch {
      pushToast({ title: 'Failed to toggle VIP', tone: 'danger' });
    }
  };

  const updatePaymentStatus = async (order: WebOrderDoc, paymentStatus: WebPaymentStatus) => {
    try {
      await updateDoc(doc(studioDb, 'web_orders', order.orderId), {
        paymentStatus,
        updatedAt: serverTimestamp(),
      });
      if (selectedOrder?.orderId === order.orderId) {
        setSelectedOrder({ ...order, paymentStatus });
      }
      pushToast({ title: `Payment → ${paymentStatus}`, tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to update payment status', tone: 'danger' });
    }
  };

  const savePreviewLink = async () => {
    if (!selectedOrder) return;
    try {
      await updateDoc(doc(studioDb, 'web_orders', selectedOrder.orderId), {
        previewLink: previewDraft.trim(),
        updatedAt: serverTimestamp(),
      });
      setSelectedOrder({ ...selectedOrder, previewLink: previewDraft.trim() });
      pushToast({ title: 'Preview link saved', tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to save preview link', tone: 'danger' });
    }
  };

  const togglePaymentVerified = async (p: WebPaymentDoc) => {
    try {
      await updateDoc(doc(studioDb, 'web_payments', p.id), {
        verified: !p.verified,
        updatedAt: serverTimestamp(),
      });
      pushToast({ title: !p.verified ? 'Payment verified' : 'Payment unverified', tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to update payment notice', tone: 'danger' });
    }
  };

  const openProjectModal = (p?: WebProjectDoc) => {
    if (p) {
      setEditingProject(p);
      setPTitle(p.title);
      setPDesc(p.description);
      setPCategory(p.category || 'Interactive Web');
      setPLiveUrl(p.liveUrl || '');
      setPGithubUrl(p.githubUrl || '');
      setPImageUrl(p.previewImageUrl || '');
      setPTechStack((p.techStack || []).join(', '));
      setPHighlight(p.highlightSpec || '');
    } else {
      setEditingProject(null);
      setPTitle('');
      setPDesc('');
      setPCategory('Interactive Web');
      setPLiveUrl('');
      setPGithubUrl('');
      setPImageUrl('');
      setPTechStack('React, TypeScript, Motion');
      setPHighlight('');
    }
    setProjectModalOpen(true);
  };

  const saveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = editingProject ? editingProject.id : `proj_${Date.now()}`;
    const nextRank = editingProject
      ? editingProject.rank
      : projects.length > 0
        ? Math.max(...projects.map((p) => p.rank || 0)) + 1
        : 1;

    const payload: Record<string, unknown> = {
      id,
      rank: nextRank,
      title: pTitle.trim(),
      description: pDesc.trim(),
      category: pCategory.trim() || 'Interactive Web',
      techStack: pTechStack
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      isVisible: editingProject ? editingProject.isVisible : true,
      updatedAt: serverTimestamp(),
      ...(editingProject ? {} : { createdAt: serverTimestamp() }),
    };
    if (pLiveUrl.trim()) payload.liveUrl = pLiveUrl.trim();
    if (pGithubUrl.trim()) payload.githubUrl = pGithubUrl.trim();
    if (pImageUrl.trim()) payload.previewImageUrl = pImageUrl.trim();
    if (pHighlight.trim()) payload.highlightSpec = pHighlight.trim();

    try {
      await setDoc(doc(studioDb, 'web_projects', id), payload, { merge: true });
      setProjectModalOpen(false);
      pushToast({
        title: editingProject ? 'Project updated' : 'Project published',
        tone: 'success',
      });
    } catch {
      pushToast({ title: 'Failed to save project', tone: 'danger' });
    }
  };

  const moveProject = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= projects.length) return;
    const reordered = [...projects];
    const [item] = reordered.splice(index, 1);
    reordered.splice(target, 0, item);

    try {
      const batch = writeBatch(studioDb);
      reordered.forEach((p, idx) => {
        batch.update(doc(studioDb, 'web_projects', p.id), {
          rank: idx + 1,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      pushToast({ title: 'Showreel order updated', tone: 'success' });
    } catch {
      pushToast({ title: 'Reorder failed', tone: 'danger' });
    }
  };

  const toggleProjectVisible = async (p: WebProjectDoc) => {
    try {
      await updateDoc(doc(studioDb, 'web_projects', p.id), {
        isVisible: !p.isVisible,
        updatedAt: serverTimestamp(),
      });
    } catch {
      pushToast({ title: 'Failed to toggle visibility', tone: 'danger' });
    }
  };

  const deleteProject = async (p: WebProjectDoc) => {
    try {
      await deleteDoc(doc(studioDb, 'web_projects', p.id));
      pushToast({ title: 'Project deleted', tone: 'info' });
    } catch {
      pushToast({ title: 'Delete failed', tone: 'danger' });
    }
  };

  if (authLoading) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
        Connecting to AXIS Web Studio...
      </div>
    );
  }

  if (!ownerVerified) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-tint)] text-[var(--accent)]">
          <ShieldCheck size={24} />
        </div>
        <h2 className="text-lg font-semibold">Sign in to AXIS Web Studio</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          Real-time two-way sync with your AXIS Web &amp; Motion site requires verified Google Sign-In as{' '}
          <span className="font-mono text-[var(--text-primary)]">{STUDIO_OWNER_EMAIL}</span>.
        </p>
        {authError && (
          <p className="mx-auto mt-2 max-w-md rounded-xl bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
            {authError}
          </p>
        )}
        <div className="mt-5 flex justify-center gap-3">
          <button
            onClick={handleGoogleSignIn}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--btn-fill)] px-5 py-2.5 text-sm font-medium text-[var(--btn-text)] active:scale-[0.98]"
          >
            <LogIn size={16} />
            Sign in with Google
          </button>
          {fbUser && (
            <button
              onClick={() => signOut(studioAuth)}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-4 py-2.5 text-sm"
            >
              <LogOut size={16} />
              Sign Out
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              subTab === 'orders'
                ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]'
            }`}
          >
            <Briefcase size={15} />
            Orders &amp; Payments ({orders.length})
          </button>
          <button
            onClick={() => setSubTab('projects')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              subTab === 'projects'
                ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]'
            }`}
          >
            <Layers size={15} />
            Showreel &amp; Projects ({projects.length})
          </button>
          <button
            onClick={() => setSubTab('analytics')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              subTab === 'analytics'
                ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]'
            }`}
          >
            <BarChart3 size={15} />
            SEO &amp; Traffic
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#81C995]/15 px-3 py-1 text-xs font-medium text-[#81C995]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#81C995]" />
            AXIS Live Sync
          </span>
          {subTab === 'projects' && (
            <button
              onClick={() => openProjectModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--btn-fill)] px-3.5 py-2 text-xs font-medium text-[var(--btn-text)] active:scale-[0.98]"
            >
              <Plus size={14} />
              Add Project
            </button>
          )}
        </div>
      </div>

      {syncError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-2.5 text-xs text-[var(--danger)]">
          <span>Firestore sync error: {syncError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(REQUIRED_FIRESTORE_RULES).then(() => {
                  pushToast({ title: 'Firestore Rules copied — paste in Firebase Console', tone: 'success' });
                });
              }}
              className="rounded-lg border border-[var(--danger)]/40 px-2.5 py-1 font-semibold hover:bg-[var(--danger)]/20"
            >
              Copy Rules
            </button>
            <a
              href="https://console.firebase.google.com/project/shaped-span-v4cnq/firestore/databases/ai-studio-siddharthsakhare-5ae02651-85c5-4bc2-ac85-3aa2391800f3/rules"
              target="_blank"
              rel="noreferrer"
              className="underline font-semibold"
            >
              Open Firebase Rules
            </a>
          </div>
        </div>
      )}

      {/* ORDERS & PAYMENTS */}
      {subTab === 'orders' && (
        <div className="grid gap-4 lg:grid-cols-4">
          {WEB_STATUS_PIPELINE.map((col) => {
            const colOrders = orders.filter((o) => o.status === col.status);
            return (
              <div
                key={col.status}
                className="flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                    <span className="text-sm font-semibold">{col.status}</span>
                  </div>
                  <span className="rounded-full bg-[var(--bg-pill)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                    {colOrders.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {colOrders.length === 0 && (
                    <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-4 text-center text-xs text-[var(--text-secondary)]">
                      No orders
                    </div>
                  )}
                  {colOrders.map((order) => {
                    const wa = whatsappUrl(order.clientWhatsapp);
                    return (
                      <div
                        key={order.orderId}
                        onClick={() => {
                          setSelectedOrder(order);
                          setPreviewDraft(order.previewLink || '');
                        }}
                        className="cursor-pointer rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 transition hover:border-[var(--accent)]/50"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[var(--accent)]">
                            {order.orderId}
                          </span>
                          <div className="flex items-center gap-1">
                            {order.isVip && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FDD663]/20 px-2 py-0.5 text-[10px] font-semibold text-[#FDD663]">
                                <Crown size={10} /> VIP
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${
                                order.paymentStatus === 'paid'
                                  ? 'bg-[#81C995]/20 text-[#81C995]'
                                  : order.paymentStatus === 'partial'
                                    ? 'bg-[#FDD663]/20 text-[#FDD663]'
                                    : 'bg-[var(--bg-pill)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {order.paymentStatus}
                            </span>
                          </div>
                        </div>

                        <div className="text-sm font-medium leading-snug">
                          {order.siteType || 'Custom Website'}
                        </div>
                        <div className="mt-1 text-xs text-[var(--text-secondary)]">
                          {order.clientName}
                          {order.businessName ? ` • ${order.businessName}` : ''}
                        </div>

                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold">
                            {order.priceLabel || (order.priceInr ? `₹${order.priceInr}` : 'TBD')}
                          </span>
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            {wa && (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-lg bg-[var(--bg-pill)] p-1 text-[#81C995]"
                              >
                                <MessageCircle size={12} />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SHOWREEL & PROJECTS */}
      {subTab === 'projects' && (
        <div className="space-y-3">
          {projects.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-secondary)]">
              No projects in <span className="font-mono">web_projects</span> yet. Click{' '}
              <strong>Add Project</strong> to publish one.
            </div>
          )}
          {projects.map((p, idx) => (
            <div
              key={p.id}
              className={`flex flex-col gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center ${
                !p.isVisible ? 'opacity-60' : ''
              }`}
            >
              {p.previewImageUrl && (
                <img
                  src={p.previewImageUrl}
                  alt={p.title}
                  className="h-20 w-36 shrink-0 rounded-xl object-cover bg-[var(--bg-pill)]"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--accent)]">
                    #{p.rank}
                  </span>
                  <span className="rounded-full bg-[var(--bg-pill)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]">
                    {p.category}
                  </span>
                  {!p.isVisible && (
                    <span className="rounded-full bg-[var(--danger)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--danger)]">
                      Hidden
                    </span>
                  )}
                </div>
                <h3 className="mt-1.5 truncate text-base font-semibold">{p.title}</h3>
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                  {p.description}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  onClick={() => moveProject(idx, -1)}
                  disabled={idx === 0}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] disabled:opacity-30"
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  onClick={() => moveProject(idx, 1)}
                  disabled={idx === projects.length - 1}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] disabled:opacity-30"
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  onClick={() => toggleProjectVisible(p)}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)]"
                >
                  {p.isVisible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button
                  onClick={() => openProjectModal(p)}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)]"
                >
                  <Edit3 size={15} />
                </button>
                <button
                  onClick={() => deleteProject(p)}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--danger)]"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SEO & TRAFFIC */}
      {subTab === 'analytics' && <WebTrafficView />}

      {/* ORDER DETAIL MODAL */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-xs text-[var(--accent)]">
                  {selectedOrder.orderId}
                </span>
                <h2 className="mt-1 text-lg font-semibold">
                  {selectedOrder.siteType || 'Website Project'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {selectedOrder.clientName}
                  {selectedOrder.businessName ? ` • ${selectedOrder.businessName}` : ''}
                  {selectedOrder.clientEmail ? ` • ${selectedOrder.clientEmail}` : ''}
                </p>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Status</label>
                <select
                  value={selectedOrder.status}
                  onChange={(e) => updateOrderStatus(selectedOrder, e.target.value as WebOrderStatus)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                >
                  {WEB_STATUS_PIPELINE.map((s) => (
                    <option key={s.status} value={s.status}>
                      {s.status}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Payment</label>
                <select
                  value={selectedOrder.paymentStatus}
                  onChange={(e) =>
                    updatePaymentStatus(selectedOrder, e.target.value as WebPaymentStatus)
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                >
                  <option value="unpaid">Unpaid</option>
                  <option value="partial">Partial</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  onClick={() => toggleVip(selectedOrder)}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${
                    selectedOrder.isVip
                      ? 'border-[#FDD663]/50 bg-[#FDD663]/15 text-[#FDD663]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-pill)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Crown size={15} />
                  {selectedOrder.isVip ? 'VIP Client' : 'Mark VIP'}
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {whatsappUrl(selectedOrder.clientWhatsapp) && (
                <a
                  href={whatsappUrl(selectedOrder.clientWhatsapp)!}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-1.5 text-xs text-[#81C995]"
                >
                  <MessageCircle size={13} /> WhatsApp ({selectedOrder.clientWhatsapp})
                </a>
              )}
              {selectedOrder.referenceUrl && (
                <a
                  href={selectedOrder.referenceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-1.5 text-xs text-[var(--accent)]"
                >
                  <Link2 size={13} /> Reference Site
                </a>
              )}
              {selectedOrder.previewLink && (
                <a
                  href={selectedOrder.previewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-1.5 text-xs"
                >
                  <ExternalLink size={13} /> Staging Preview
                </a>
              )}
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Staging / Preview URL
              </label>
              <div className="flex gap-2">
                <input
                  value={previewDraft}
                  onChange={(e) => setPreviewDraft(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
                <button
                  onClick={savePreviewLink}
                  className="rounded-xl bg-[var(--btn-fill)] px-4 py-2 text-xs font-medium text-[var(--btn-text)]"
                >
                  Save
                </button>
              </div>
            </div>

            {(selectedOrder.featuresRequested || selectedOrder.brief) && (
              <div className="mt-4 space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
                {selectedOrder.featuresRequested && (
                  <div>
                    <div className="font-semibold text-[var(--text-secondary)]">Features</div>
                    <p className="mt-1 whitespace-pre-wrap">{selectedOrder.featuresRequested}</p>
                  </div>
                )}
                {selectedOrder.brief && (
                  <div className="border-t border-[var(--border-hairline)] pt-2">
                    <div className="font-semibold text-[var(--text-secondary)]">Project Brief</div>
                    <p className="mt-1 whitespace-pre-wrap">{selectedOrder.brief}</p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <IndianRupee size={13} /> Payment Notices
              </div>
              {(paymentsByOrder.get(selectedOrder.orderId) || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-3 text-xs text-[var(--text-secondary)]">
                  No payment notices for {selectedOrder.orderId} yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {(paymentsByOrder.get(selectedOrder.orderId) || []).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-medium">
                          ₹{p.amountInr} ({p.type}) • {p.method || 'UPI'}
                        </div>
                        <div className="text-[var(--text-secondary)]">
                          {p.referenceNote || 'No ref'} • {formatDate(p.submittedAt || p.createdAt)}
                        </div>
                      </div>
                      <button
                        onClick={() => togglePaymentVerified(p)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium ${
                          p.verified
                            ? 'bg-[#81C995]/20 text-[#81C995]'
                            : 'bg-[var(--bg-pill)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <CheckCircle2 size={13} />
                        {p.verified ? 'Verified' : 'Verify'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT PROJECT MODAL */}
      {projectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveProject}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {editingProject ? 'Edit AXIS Project' : 'Publish AXIS Project'}
              </h2>
              <button
                type="button"
                onClick={() => setProjectModalOpen(false)}
                className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  placeholder="Project Title *"
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
                <input
                  value={pCategory}
                  onChange={(e) => setPCategory(e.target.value)}
                  placeholder="Category (e.g. Interactive Web)"
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
              </div>
              <textarea
                required
                rows={2}
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="Description *"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={pLiveUrl}
                  onChange={(e) => setPLiveUrl(e.target.value)}
                  placeholder="Live URL (https://...)"
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
                <input
                  value={pGithubUrl}
                  onChange={(e) => setPGithubUrl(e.target.value)}
                  placeholder="GitHub URL (optional)"
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
              </div>
              <input
                value={pImageUrl}
                onChange={(e) => setPImageUrl(e.target.value)}
                placeholder="Preview Image URL (https://...)"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
              />
              <input
                value={pTechStack}
                onChange={(e) => setPTechStack(e.target.value)}
                placeholder="Tech Stack (comma separated)"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
              />
              <input
                value={pHighlight}
                onChange={(e) => setPHighlight(e.target.value)}
                placeholder="Highlight Spec (e.g. 60fps WebGL)"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProjectModalOpen(false)}
                className="rounded-xl border border-[var(--border-hairline)] px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[var(--btn-fill)] px-5 py-2 text-sm font-medium text-[var(--btn-text)]"
              >
                {editingProject ? 'Save' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
