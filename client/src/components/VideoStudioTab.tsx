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
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  Crown,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  IndianRupee,
  Link2,
  LogIn,
  LogOut,
  MessageCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { playChime } from '../lib/audio';
import { VideoTrafficSubTab } from './VideoTrafficSubTab';
import {
  isVerifiedStudioOwner,
  REQUIRED_FIRESTORE_RULES,
  signInOwnerWithGoogle,
  STUDIO_OWNER_EMAIL,
  studioAuth,
  studioDb,
} from '../lib/firebase';

export type VideoOrderStatus = 'New' | 'In Resolve 21' | 'Preview Sent' | 'Completed';
export type VideoPaymentStatus = 'unpaid' | 'partial' | 'paid';
export type PortfolioCategory =
  | 'Short-Form & Talking Head'
  | 'Cinematic Travel'
  | 'Lifestyle & Cooking'
  | 'AI & Experimental'
  | 'Event Storytelling';

const VIDEO_STATUS_PIPELINE: Array<{ status: VideoOrderStatus; stageIndex: number; color: string }> = [
  { status: 'New', stageIndex: 0, color: '#F28B82' },
  { status: 'In Resolve 21', stageIndex: 1, color: '#FDD663' },
  { status: 'Preview Sent', stageIndex: 2, color: '#A8C7FA' },
  { status: 'Completed', stageIndex: 3, color: '#81C995' },
];

const PORTFOLIO_CATEGORIES: PortfolioCategory[] = [
  'Short-Form & Talking Head',
  'Cinematic Travel',
  'Lifestyle & Cooking',
  'AI & Experimental',
  'Event Storytelling',
];

export interface VideoOrderDoc {
  orderId: string;
  externalRef?: string;
  source?: 'website' | 'fiverr' | 'osdire' | 'manual';
  clientUid?: string;
  clientName: string;
  channelName?: string;
  clientEmail?: string;
  clientWhatsapp?: string;
  format?: 'short-form' | 'long-form';
  niche?: string;
  scopeTitle: string;
  priceInr?: number;
  priceUsd?: number;
  priceLabel?: string;
  promoApplied?: string;
  rushLabel?: string;
  turnaround?: string;
  deliveryCountdown?: string;
  rawAssetsLink?: string;
  rawFootageRuntime?: string;
  targetFinalRuntime?: string;
  referenceLink?: string;
  referenceSong?: string;
  instructions?: string;
  aiChatSummary?: string;
  previewLink?: string;
  paymentStatus: VideoPaymentStatus;
  status: VideoOrderStatus;
  stageIndex: number;
  isVip: boolean;
  submittedAt?: unknown;
  completedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoPaymentDoc {
  id: string;
  clientUid?: string;
  orderId: string;
  type: 'order' | 'tip';
  amountInr: number;
  orderAmountInr?: number;
  tipInr?: number;
  method?: string;
  referenceNote?: string;
  clientName?: string;
  clientEmail?: string;
  submittedAt?: unknown;
  verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PortfolioVideoDoc {
  id: string;
  rank: number;
  title: string;
  description: string;
  category: PortfolioCategory;
  duration: string;
  aspectRatio: '16:9' | '9:16';
  highlightSpec?: string;
  youtubeUrl?: string;
  youtubeId?: string;
  youtubeEmbedUrl?: string;
  localVideoUrl?: string;
  thumbnailUrl: string;
  fiverrUrl?: string;
  ctaLabel?: string;
  orderPackage?: string;
  isVisible: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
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

function whatsappUrl(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.replace(/^\+/, '')}`;
}

export const VideoStudioTab: React.FC = () => {
  const { pushToast } = useApp();
  const [searchParams] = useSearchParams();
  const targetOrderId = searchParams.get('id');

  const [fbUser, setFbUser] = useState<User | null>(studioAuth.currentUser);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'orders' | 'portfolio' | 'analytics'>('orders');

  const [orders, setOrders] = useState<VideoOrderDoc[]>([]);
  const [payments, setPayments] = useState<VideoPaymentDoc[]>([]);
  const [videos, setVideos] = useState<PortfolioVideoDoc[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Order detail drawer/modal
  const [selectedOrder, setSelectedOrder] = useState<VideoOrderDoc | null>(null);
  const [previewDraft, setPreviewDraft] = useState('');

  // Portfolio modal
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<PortfolioVideoDoc | null>(null);
  const [ytInput, setYtInput] = useState('');
  const [fetchingYt, setFetchingYt] = useState(false);
  const [vTitle, setVTitle] = useState('');
  const [vDesc, setVDesc] = useState('');
  const [vCategory, setVCategory] = useState<PortfolioCategory>('Short-Form & Talking Head');
  const [vDuration, setVDuration] = useState('0:45');
  const [vAspect, setVAspect] = useState<'16:9' | '9:16'>('16:9');
  const [vThumb, setVThumb] = useState('');
  const [vYtId, setVYtId] = useState('');
  const [vYtEmbed, setVYtEmbed] = useState('');
  const [vHighlight, setVHighlight] = useState('');
  const [vFiverr, setVFiverr] = useState('');
  const [vCta, setVCta] = useState('');
  const [vPackage, setVPackage] = useState('');

  const ownerVerified = isVerifiedStudioOwner(fbUser);
  const initialOrdersLoadedRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsub = onAuthStateChanged(studioAuth, (u) => {
      setFbUser(u);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Real-time Firestore listeners (single-field/limit queries, client-side sort to avoid composite indexes)
  useEffect(() => {
    if (!ownerVerified) {
      setOrders([]);
      setPayments([]);
      setVideos([]);
      return;
    }
    setSyncError(null);

    const unsubOrders = onSnapshot(
      query(collection(studioDb, 'video_orders'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as VideoOrderDoc),
          orderId: (d.data() as VideoOrderDoc).orderId || d.id,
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
                title: `New Video Order: ${o.orderId}`,
                message: `${o.clientName} — ${o.scopeTitle}`,
                category: 'orders',
                tone: 'danger',
                deepLink: `/orders?tab=video&id=${encodeURIComponent(o.orderId)}`,
              });
            }
          }
        }
        setOrders(list);
      },
      (err) => setSyncError(err.message)
    );

    const unsubPayments = onSnapshot(
      query(collection(studioDb, 'video_payments'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as VideoPaymentDoc),
          id: (d.data() as VideoPaymentDoc).id || d.id,
        }));
        list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setPayments(list);
      },
      (err) => setSyncError(err.message)
    );

    const unsubVideos = onSnapshot(
      query(collection(studioDb, 'portfolio_videos'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as PortfolioVideoDoc),
          id: (d.data() as PortfolioVideoDoc).id || d.id,
        }));
        list.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
        setVideos(list);
      },
      (err) => setSyncError(err.message)
    );

    return () => {
      unsubOrders();
      unsubPayments();
      unsubVideos();
    };
  }, [ownerVerified]);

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
    const map = new Map<string, VideoPaymentDoc[]>();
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
          message: `Signed in as ${signedInUser.email}. Please sign in as ${STUDIO_OWNER_EMAIL}.`,
          tone: 'warning',
        });
      } else {
        pushToast({ title: 'Video Studio connected', tone: 'success' });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in popup blocked or closed — please allow popups and try again.';
      setAuthError(msg);
      pushToast({
        title: 'Firebase Sign-In failed',
        message: msg,
        tone: 'danger',
      });
    }
  };

  const updateOrderStatus = async (order: VideoOrderDoc, nextStatus: VideoOrderStatus) => {
    const meta = VIDEO_STATUS_PIPELINE.find((s) => s.status === nextStatus)!;
    try {
      await updateDoc(doc(studioDb, 'video_orders', order.orderId), {
        status: nextStatus,
        stageIndex: meta.stageIndex,
        ...(nextStatus === 'Completed' ? { completedAt: serverTimestamp() } : {}),
        updatedAt: serverTimestamp(),
      });
      if (selectedOrder?.orderId === order.orderId) {
        setSelectedOrder({ ...order, status: nextStatus, stageIndex: meta.stageIndex });
      }
      pushToast({ title: `${order.orderId} → ${nextStatus}`, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to update status',
        message: err instanceof Error ? err.message : 'Firestore error',
        tone: 'danger',
      });
    }
  };

  const toggleVip = async (order: VideoOrderDoc) => {
    try {
      await updateDoc(doc(studioDb, 'video_orders', order.orderId), {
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

  const updatePaymentStatus = async (order: VideoOrderDoc, paymentStatus: VideoPaymentStatus) => {
    try {
      await updateDoc(doc(studioDb, 'video_orders', order.orderId), {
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
      await updateDoc(doc(studioDb, 'video_orders', selectedOrder.orderId), {
        previewLink: previewDraft.trim(),
        updatedAt: serverTimestamp(),
      });
      setSelectedOrder({ ...selectedOrder, previewLink: previewDraft.trim() });
      pushToast({ title: 'Preview link saved', tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to save preview link', tone: 'danger' });
    }
  };

  const togglePaymentVerified = async (p: VideoPaymentDoc) => {
    try {
      await updateDoc(doc(studioDb, 'video_payments', p.id), {
        verified: !p.verified,
        updatedAt: serverTimestamp(),
      });
      pushToast({ title: !p.verified ? 'Payment verified' : 'Payment unverified', tone: 'success' });
    } catch {
      pushToast({ title: 'Failed to update payment notice', tone: 'danger' });
    }
  };

  const openVideoModal = (v?: PortfolioVideoDoc) => {
    if (v) {
      setEditingVideo(v);
      setYtInput(v.youtubeUrl || '');
      setVTitle(v.title);
      setVDesc(v.description);
      setVCategory(v.category);
      setVDuration(v.duration || '0:45');
      setVAspect(v.aspectRatio || '16:9');
      setVThumb(v.thumbnailUrl || '');
      setVYtId(v.youtubeId || '');
      setVYtEmbed(v.youtubeEmbedUrl || '');
      setVHighlight(v.highlightSpec || '');
      setVFiverr(v.fiverrUrl || '');
      setVCta(v.ctaLabel || '');
      setVPackage(v.orderPackage || '');
    } else {
      setEditingVideo(null);
      setYtInput('');
      setVTitle('');
      setVDesc('');
      setVCategory('Short-Form & Talking Head');
      setVDuration('0:45');
      setVAspect('16:9');
      setVThumb('');
      setVYtId('');
      setVYtEmbed('');
      setVHighlight('');
      setVFiverr('');
      setVCta('');
      setVPackage('');
    }
    setVideoModalOpen(true);
  };

  const fetchYouTubeMeta = async () => {
    if (!ytInput.trim()) return;
    setFetchingYt(true);
    try {
      const res = await fetch('/api/studio/youtube-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: ytInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to parse YouTube URL');
      setVYtId(data.youtubeId);
      setVYtEmbed(data.youtubeEmbedUrl);
      setVThumb(data.thumbnailUrl);
      if (data.title && !vTitle) setVTitle(data.title);
      if (data.description && !vDesc) setVDesc(data.description);
      if (data.aspectRatio) setVAspect(data.aspectRatio);
      pushToast({ title: 'YouTube metadata fetched', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'YouTube fetch failed',
        message: err instanceof Error ? err.message : 'Invalid URL',
        tone: 'danger',
      });
    } finally {
      setFetchingYt(false);
    }
  };

  const savePortfolioVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = editingVideo ? editingVideo.id : `vid_${Date.now()}`;
    const nextRank = editingVideo
      ? editingVideo.rank
      : videos.length > 0
        ? Math.max(...videos.map((v) => v.rank || 0)) + 1
        : 1;

    const payload: Record<string, unknown> = {
      id,
      rank: nextRank,
      title: vTitle.trim(),
      description: vDesc.trim(),
      category: vCategory,
      duration: vDuration.trim() || '0:45',
      aspectRatio: vAspect,
      thumbnailUrl: vThumb.trim(),
      isVisible: editingVideo ? editingVideo.isVisible : true,
      updatedAt: serverTimestamp(),
      ...(editingVideo ? {} : { createdAt: serverTimestamp() }),
    };

    if (ytInput.trim()) payload.youtubeUrl = ytInput.trim();
    if (vYtId.trim()) payload.youtubeId = vYtId.trim();
    if (vYtEmbed.trim()) payload.youtubeEmbedUrl = vYtEmbed.trim();
    if (vHighlight.trim()) payload.highlightSpec = vHighlight.trim();
    if (vFiverr.trim()) payload.fiverrUrl = vFiverr.trim();
    if (vCta.trim()) payload.ctaLabel = vCta.trim();
    if (vPackage.trim()) payload.orderPackage = vPackage.trim();

    try {
      await setDoc(doc(studioDb, 'portfolio_videos', id), payload, { merge: true });
      setVideoModalOpen(false);
      pushToast({
        title: editingVideo ? 'Portfolio video updated' : 'Portfolio video published',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Save failed',
        message: err instanceof Error ? err.message : 'Firestore error',
        tone: 'danger',
      });
    }
  };

  const moveVideo = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= videos.length) return;
    const reordered = [...videos];
    const [item] = reordered.splice(index, 1);
    reordered.splice(target, 0, item);

    try {
      const batch = writeBatch(studioDb);
      reordered.forEach((v, idx) => {
        batch.update(doc(studioDb, 'portfolio_videos', v.id), {
          rank: idx + 1,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      pushToast({ title: 'Portfolio order updated', tone: 'success' });
    } catch {
      pushToast({ title: 'Reorder failed', tone: 'danger' });
    }
  };

  const toggleVideoVisible = async (v: PortfolioVideoDoc) => {
    try {
      await updateDoc(doc(studioDb, 'portfolio_videos', v.id), {
        isVisible: !v.isVisible,
        updatedAt: serverTimestamp(),
      });
    } catch {
      pushToast({ title: 'Failed to toggle visibility', tone: 'danger' });
    }
  };

  const deletePortfolioVideo = async (v: PortfolioVideoDoc) => {
    try {
      await deleteDoc(doc(studioDb, 'portfolio_videos', v.id));
      pushToast({ title: 'Video deleted', tone: 'info' });
    } catch {
      pushToast({ title: 'Delete failed', tone: 'danger' });
    }
  };

  if (authLoading) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
        Connecting to Video Editing Studio...
      </div>
    );
  }

  if (!ownerVerified) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-tint)] text-[var(--accent)]">
          <ShieldCheck size={24} />
        </div>
        <h2 className="text-lg font-semibold">Sign in to Video Editing Studio</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          Real-time two-way sync with your AI Studio portfolio website requires verified Google Sign-In as{' '}
          <span className="font-mono text-[var(--text-primary)]">{STUDIO_OWNER_EMAIL}</span>.
        </p>
        {fbUser && !ownerVerified && (
          <p className="mt-2 text-xs text-[var(--danger)]">
            Currently signed in as {fbUser.email} (not authorized).
          </p>
        )}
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
      {/* Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              subTab === 'orders'
                ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]'
            }`}
          >
            <Film size={15} />
            Orders & Payments ({orders.length})
          </button>
          <button
            onClick={() => setSubTab('portfolio')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              subTab === 'portfolio'
                ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]'
            }`}
          >
            <Video size={15} />
            Portfolio Videos ({videos.length})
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
            SEO & Traffic
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#81C995]/15 px-3 py-1 text-xs font-medium text-[#81C995]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#81C995]" />
            Live Sync: {fbUser?.email}
          </span>
          {subTab === 'portfolio' && (
            <button
              onClick={() => openVideoModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--btn-fill)] px-3.5 py-2 text-xs font-medium text-[var(--btn-text)] active:scale-[0.98]"
            >
              <Plus size={14} />
              Publish Video
            </button>
          )}
          <button
            onClick={() => signOut(studioAuth)}
            title="Sign out of Studio"
            className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <LogOut size={14} />
          </button>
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

      {/* ORDERS & PAYMENTS VIEW */}
      {subTab === 'orders' && (
        <div className="grid gap-4 lg:grid-cols-4">
          {VIDEO_STATUS_PIPELINE.map((col) => {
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
                    const orderPayments = paymentsByOrder.get(order.orderId) || [];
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

                        <div className="text-sm font-medium leading-snug">{order.scopeTitle}</div>
                        <div className="mt-1 text-xs text-[var(--text-secondary)]">
                          {order.clientName}
                          {order.channelName ? ` • ${order.channelName}` : ''}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-semibold text-[var(--text-primary)]">
                            {order.priceLabel || (order.priceInr ? `₹${order.priceInr}` : 'TBD')}
                          </span>
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            {order.rawAssetsLink && (
                              <a
                                href={order.rawAssetsLink}
                                target="_blank"
                                rel="noreferrer"
                                title="Open Drive Assets"
                                className="rounded-lg bg-[var(--bg-pill)] p-1 text-[var(--accent)] hover:opacity-80"
                              >
                                <ExternalLink size={12} />
                              </a>
                            )}
                            {wa && (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                                title="WhatsApp Client"
                                className="rounded-lg bg-[var(--bg-pill)] p-1 text-[#81C995] hover:opacity-80"
                              >
                                <MessageCircle size={12} />
                              </a>
                            )}
                          </div>
                        </div>

                        {orderPayments.length > 0 && (
                          <div className="mt-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--text-secondary)]">
                            {orderPayments.length} payment notice(s) •{' '}
                            {orderPayments.filter((p) => p.verified).length} verified
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* PORTFOLIO VIDEOS VIEW */}
      {subTab === 'portfolio' && (
        <div className="space-y-3">
          {videos.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-secondary)]">
              No portfolio videos yet. Click <strong>Publish Video</strong> to add one via YouTube link.
            </div>
          )}
          {videos.map((v, idx) => (
            <div
              key={v.id}
              className={`flex flex-col gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center ${
                !v.isVisible ? 'opacity-60' : ''
              }`}
            >
              <div className="relative h-24 w-40 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-pill)]">
                {v.thumbnailUrl && (
                  <img
                    src={v.thumbnailUrl}
                    alt={v.title}
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {v.aspectRatio} • {v.duration}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--accent)]">
                    #{v.rank}
                  </span>
                  <span className="rounded-full bg-[var(--bg-pill)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]">
                    {v.category}
                  </span>
                  {!v.isVisible && (
                    <span className="rounded-full bg-[var(--danger)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--danger)]">
                      Hidden
                    </span>
                  )}
                </div>
                <h3 className="mt-1.5 truncate text-base font-semibold">{v.title}</h3>
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                  {v.description}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  onClick={() => moveVideo(idx, -1)}
                  disabled={idx === 0}
                  title="Move Up"
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30"
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  onClick={() => moveVideo(idx, 1)}
                  disabled={idx === videos.length - 1}
                  title="Move Down"
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30"
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  onClick={() => toggleVideoVisible(v)}
                  title={v.isVisible ? 'Hide on live site' : 'Show on live site'}
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {v.isVisible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button
                  onClick={() => openVideoModal(v)}
                  title="Edit"
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 size={15} />
                </button>
                <button
                  onClick={() => deletePortfolioVideo(v)}
                  title="Delete"
                  className="rounded-xl border border-[var(--border-hairline)] p-2 text-[var(--danger)] hover:bg-[var(--danger)]/10"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SEO & TRAFFIC VIEW */}
      {subTab === 'analytics' && <VideoTrafficSubTab />}

      {/* ORDER DETAIL MODAL */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[var(--accent)]">
                    {selectedOrder.orderId}
                  </span>
                  <span className="rounded-full bg-[var(--bg-pill)] px-2.5 py-0.5 text-xs">
                    {selectedOrder.format || 'video'}
                  </span>
                  {selectedOrder.rushLabel && (
                    <span className="rounded-full bg-[#F28B82]/20 px-2.5 py-0.5 text-xs text-[#F28B82]">
                      {selectedOrder.rushLabel}
                    </span>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-semibold">{selectedOrder.scopeTitle}</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {selectedOrder.clientName}
                  {selectedOrder.channelName ? ` • ${selectedOrder.channelName}` : ''}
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

            {/* Quick Controls: Status, VIP, Payment Status */}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Status</label>
                <select
                  value={selectedOrder.status}
                  onChange={(e) =>
                    updateOrderStatus(selectedOrder, e.target.value as VideoOrderStatus)
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                >
                  {VIDEO_STATUS_PIPELINE.map((s) => (
                    <option key={s.status} value={s.status}>
                      {s.status}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Payment Status
                </label>
                <select
                  value={selectedOrder.paymentStatus}
                  onChange={(e) =>
                    updatePaymentStatus(selectedOrder, e.target.value as VideoPaymentStatus)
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

            {/* Links: Drive, WhatsApp, Reference, Preview */}
            <div className="mt-4 flex flex-wrap gap-2">
              {selectedOrder.rawAssetsLink && (
                <a
                  href={selectedOrder.rawAssetsLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-1.5 text-xs text-[var(--accent)]"
                >
                  <ExternalLink size={13} /> Raw Drive Assets
                </a>
              )}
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
              {selectedOrder.referenceLink && (
                <a
                  href={selectedOrder.referenceLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-1.5 text-xs"
                >
                  <Link2 size={13} /> Reference
                </a>
              )}
            </div>

            {/* Preview Link Editor */}
            <div className="mt-4">
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Preview / Frame.io / Drive Link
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

            {/* Client Brief & AI Summary */}
            {(selectedOrder.instructions || selectedOrder.aiChatSummary) && (
              <div className="mt-4 space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
                {selectedOrder.instructions && (
                  <div>
                    <div className="font-semibold text-[var(--text-secondary)]">Client Brief</div>
                    <p className="mt-1 whitespace-pre-wrap">{selectedOrder.instructions}</p>
                  </div>
                )}
                {selectedOrder.aiChatSummary && (
                  <div className="border-t border-[var(--border-hairline)] pt-2">
                    <div className="font-semibold text-[var(--accent)]">AI Chat Summary</div>
                    <p className="mt-1 whitespace-pre-wrap">{selectedOrder.aiChatSummary}</p>
                  </div>
                )}
              </div>
            )}

            {/* Payment Notices */}
            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <IndianRupee size={13} /> Payment Notices
              </div>
              {(paymentsByOrder.get(selectedOrder.orderId) || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-3 text-xs text-[var(--text-secondary)]">
                  No payment notices submitted for {selectedOrder.orderId} yet.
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

      {/* PUBLISH / EDIT PORTFOLIO VIDEO MODAL */}
      {videoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={savePortfolioVideo}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {editingVideo ? 'Edit Portfolio Video' : 'Publish Portfolio Video'}
              </h2>
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-pill)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  YouTube Link (Auto-fetch title, thumbnail & aspect ratio)
                </label>
                <div className="flex gap-2">
                  <input
                    value={ytInput}
                    onChange={(e) => setYtInput(e.target.value)}
                    placeholder="https://youtube.com/watch?v=... or https://youtube.com/shorts/..."
                    className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={fetchYouTubeMeta}
                    disabled={fetchingYt || !ytInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-tint)] px-3 py-2 text-xs font-medium text-[var(--accent)] disabled:opacity-50"
                  >
                    <Sparkles size={13} />
                    {fetchingYt ? 'Fetching...' : 'Auto-Fill'}
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Title *</label>
                  <input
                    required
                    value={vTitle}
                    onChange={(e) => setVTitle(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Category *
                  </label>
                  <select
                    value={vCategory}
                    onChange={(e) => setVCategory(e.target.value as PortfolioCategory)}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  >
                    {PORTFOLIO_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Description *
                </label>
                <textarea
                  required
                  rows={2}
                  value={vDesc}
                  onChange={(e) => setVDesc(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Duration
                  </label>
                  <input
                    value={vDuration}
                    onChange={(e) => setVDuration(e.target.value)}
                    placeholder="0:45"
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Aspect Ratio
                  </label>
                  <select
                    value={vAspect}
                    onChange={(e) => setVAspect(e.target.value as '16:9' | '9:16')}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  >
                    <option value="16:9">16:9 (Landscape)</option>
                    <option value="9:16">9:16 (Shorts/Reels)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Highlight Spec
                  </label>
                  <input
                    value={vHighlight}
                    onChange={(e) => setVHighlight(e.target.value)}
                    placeholder="4K • Resolve 21"
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Thumbnail URL *
                </label>
                <input
                  required
                  value={vThumb}
                  onChange={(e) => setVThumb(e.target.value)}
                  placeholder="https://i.ytimg.com/vi/.../hqdefault.jpg"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-pill)] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="rounded-xl border border-[var(--border-hairline)] px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[var(--btn-fill)] px-5 py-2 text-sm font-medium text-[var(--btn-text)]"
              >
                {editingVideo ? 'Save Changes' : 'Publish to Portfolio'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
