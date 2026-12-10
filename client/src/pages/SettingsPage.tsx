import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  LogOut,
  Mail,
  MessageCircle,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  Webhook,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { syncWorkspaceToCloud } from '../lib/cloudSync';
import { playChime } from '../lib/audio';
import { isVerifiedStudioOwner, signInOwnerWithGoogle, STUDIO_OWNER_EMAIL, studioAuth } from '../lib/firebase';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { IntegrationSettings, ThemeMode } from '../types';

export const SettingsPage: React.FC = () => {
  const {
    user,
    refreshUser,
    updateUserProfile,
    theme,
    setTheme,
    pushToast,
    subscribeToPush,
    pushStatus,
    canInstallApp,
    isAppInstalled,
    installApp,
  } = useApp();

  const [settings, setSettings] = useState<IntegrationSettings | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [waTestInput, setWaTestInput] = useState('task: Export client reel tomorrow at 6pm');
  const [waTestReply, setWaTestReply] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const toggleReveal = (key: string) =>
    setRevealedSecrets((prev) => ({ ...prev, [key]: !prev[key] }));

  const [fbUser, setFbUser] = useState<User | null>(studioAuth.currentUser);
  const [gimicoDailySync, setGimicoDailySync] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lifeos_gimico_daily_sync') !== 'false';
    } catch {
      return true;
    }
  });

  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    return onAuthStateChanged(studioAuth, (u) => setFbUser(u));
  }, []);

  useEffect(() => {
    const oauthStatus = searchParams.get('google_oauth');
    if (oauthStatus) {
      if (oauthStatus === 'unconfigured') {
        pushToast({
          title: 'Add Google Client ID & Secret first',
          message: 'Open App Connections below and save GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET.',
          tone: 'warning',
        });
      } else if (oauthStatus === 'error') {
        pushToast({
          title: 'Google OAuth error',
          message: 'Verify your Redirect URI in Google Cloud Console matches the copied Redirect URI.',
          tone: 'danger',
        });
      }
      searchParams.delete('google_oauth');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, pushToast]);

  const handleConnectGimicoGoogle = async () => {
    try {
      await signInOwnerWithGoogle();
      pushToast({ title: 'Studio + Gimico + Cross-Device Sync connected', tone: 'success' });
    } catch (err: unknown) {
      pushToast({ title: 'Google Sign-In failed', message: err instanceof Error ? err.message : 'Allow popups and retry', tone: 'danger' });
    }
  };

  const toggleGimicoDailySync = () => {
    const next = !gimicoDailySync;
    setGimicoDailySync(next);
    try {
      localStorage.setItem('lifeos_gimico_daily_sync', String(next));
    } catch {
      // ignore
    }
    pushToast({ title: next ? 'Gimico Live Daily Sync ON' : 'Gimico Live Daily Sync OFF', tone: 'info' });
  };

  // Editable integration fields
  const [gimicoUrl, setGimicoUrl] = useState('');
  const [gimicoToken, setGimicoToken] = useState('');
  const [videoWebhookUrl, setVideoWebhookUrl] = useState('');
  const [webWebhookUrl, setWebWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [gmailOrderFilter, setGmailOrderFilter] = useState('noreply@fiverr.com, osdire');

  // Optional encrypted credential overrides
  const [showCreds, setShowCreds] = useState(false);
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [googleRedirectUri, setGoogleRedirectUri] = useState('');
  const [dropboxAppKey, setDropboxAppKey] = useState('');
  const [dropboxAppSecret, setDropboxAppSecret] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');

  // Collapsible Guide state
  const [openGuide, setOpenGuide] = useState<number | null>(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.getIntegrationSettings();
      setSettings(s);
      setGimicoUrl(s.gimicoUrl || '');
      setVideoWebhookUrl(s.videoWebhookUrl || '');
      setWebWebhookUrl(s.webWebhookUrl || '');
      setGmailOrderFilter(s.gmailOrderFilter || 'noreply@fiverr.com, osdire');
    } catch {
      // ignore if backend not ready
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSyncAll = async () => {
    setBusyAction('sync-all');
    try {
      const res = await api.syncAllIntegrations();
      await Promise.all([loadSettings(), refreshUser(), syncWorkspaceToCloud()]);
      pushToast({ title: 'All accounts synced', message: res.message, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Sync All finished with warnings',
        message: err instanceof Error ? err.message : undefined,
        tone: 'warning',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadAllData = async () => {
    setBusyAction('export-all');
    try {
      const snapshot = await api.exportAllData();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `life-os-full-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: 'Full JSON data exported', tone: 'success' });
    } catch {
      pushToast({ title: 'Export failed', tone: 'danger' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWhatsAppSummary = async () => {
    setBusyAction('wa-share');
    try {
      const [tasks, orders, daily] = await Promise.all([
        api.getTasks().catch(() => []),
        api.getOrders().catch(() => []),
        api.getDailyEntries().catch(() => []),
      ]);
      const openTasks = tasks.filter((t) => !t.completed).slice(0, 5);
      const latestDaily = daily[0];
      const msg = [
        `*Life OS Status (${new Date().toLocaleDateString()})*`,
        `• Account: ${user.name} (${user.googleConnected ? 'Google Connected' : 'Local'} | ${isVerifiedStudioOwner(fbUser) ? 'Firebase Studio Live' : 'Studio Offline'})`,
        latestDaily ? `• Latest Daily: Mood ${latestDaily.mood}/5 • Sleep ${latestDaily.sleepHours}h` : '• Daily: Ready to log',
        `• Open Tasks (${tasks.filter((t) => !t.completed).length}): ${openTasks.map((t) => t.title).join(', ') || 'All clear'}`,
        `• Web Orders: ${orders.filter((o) => o.category === 'web').length}`,
        `• App URL: ${window.location.origin}/orders`,
      ].join('\n');
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      try {
        await navigator.clipboard.writeText(msg);
      } catch {
        // ignore clipboard failure
      }
      pushToast({ title: 'WhatsApp summary opened & copied', tone: 'success' });
    } finally {
      setBusyAction(null);
    }
  };

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
      pushToast({ title: 'Copied to clipboard', tone: 'success' });
    });
  };

  const mcpEndpoint = settings?.mcpEndpointUrl || `${window.location.origin}/mcp`;

  const handleGenerateMcpToken = async () => {
    setBusyAction('mcp-gen');
    try {
      const res = await api.generateMcpToken();
      setGeneratedToken(res.token);
      await loadSettings();
      pushToast({ title: 'New MCP bearer token generated', tone: 'success' });
    } catch {
      pushToast({ title: 'Could not generate MCP token', tone: 'danger' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeMcpToken = async () => {
    setBusyAction('mcp-rev');
    try {
      await api.revokeMcpToken();
      setGeneratedToken(null);
      await loadSettings();
      pushToast({ title: 'MCP token revoked', tone: 'info' });
    } catch {
      pushToast({ title: 'Could not revoke token', tone: 'danger' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save-int');
    try {
      const patch: Record<string, string | undefined> = {
        gimicoUrl: gimicoUrl.trim(),
        videoWebhookUrl: videoWebhookUrl.trim(),
        webWebhookUrl: webWebhookUrl.trim(),
        gmailOrderFilter: gmailOrderFilter.trim(),
      };
      if (gimicoToken.trim()) patch.gimicoToken = gimicoToken.trim();
      if (webhookSecret.trim()) patch.webhookSecret = webhookSecret.trim();
      if (googleClientId.trim()) patch.googleClientId = googleClientId.trim();
      if (googleClientSecret.trim()) patch.googleClientSecret = googleClientSecret.trim();
      if (googleRedirectUri.trim()) patch.googleRedirectUri = googleRedirectUri.trim();
      if (dropboxAppKey.trim()) patch.dropboxAppKey = dropboxAppKey.trim();
      if (dropboxAppSecret.trim()) patch.dropboxAppSecret = dropboxAppSecret.trim();
      if (geminiApiKey.trim()) patch.geminiApiKey = geminiApiKey.trim();

      const updated = await api.updateIntegrationSettings(patch);
      setSettings(updated);
      setGimicoToken('');
      setWebhookSecret('');
      setGoogleClientSecret('');
      setDropboxAppSecret('');
      setGeminiApiKey('');
      pushToast({ title: 'Integration settings saved', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to save settings',
        message: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDropboxBackup = async () => {
    setBusyAction('dropbox');
    try {
      const res = await api.backupDropbox();
      await loadSettings();
      if (res.snapshot) {
        const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `life-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
      pushToast({
        title: res.backedUpToDropbox ? 'Backed up to Dropbox & downloaded' : 'JSON snapshot downloaded',
        message: res.message,
        tone: 'success',
      });
    } catch {
      // Fallback client-side snapshot export if backend endpoint fails
      const [tasks, daily, notes, orders, memories, plans] = await Promise.all([
        api.getTasks().catch(() => []),
        api.getDailyEntries().catch(() => []),
        api.getNotes().catch(() => []),
        api.getOrders().catch(() => []),
        api.getMemories().catch(() => []),
        api.getGeminiPlans().catch(() => []),
      ]);
      const snapshot = { exportedAt: new Date().toISOString(), tasks, daily, notes, orders, memories, plans };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `life-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: 'JSON Snapshot downloaded', tone: 'success' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncGoogle = async () => {
    setBusyAction('google-sync');
    try {
      const res = await api.syncGoogle();
      await loadSettings();
      pushToast({ title: 'Google synced', message: res.message, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Google sync requires OAuth connection',
        message: err instanceof Error ? err.message : undefined,
        tone: 'warning',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncGimico = async () => {
    setBusyAction('gimico-sync');
    try {
      const res = await api.syncGimico();
      await loadSettings();
      pushToast({ title: 'Gimico synced', message: res.message, tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Gimico sync failed',
        message: err instanceof Error ? err.message : undefined,
        tone: 'warning',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanGmail = async () => {
    setBusyAction('gmail-scan');
    try {
      const res = await api.scanGmailOrders();
      pushToast({
        title: `Gmail scanned (${res.detected} new orders)`,
        tone: res.detected > 0 ? 'danger' : 'success',
      });
      if (res.detected > 0) playChime('order-alert', true);
    } catch (err) {
      pushToast({
        title: 'Gmail Order Scan',
        message: err instanceof Error ? err.message : 'Connect Google first',
        tone: 'warning',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestPush = async () => {
    setBusyAction('test-push');
    playChime('gemini-ping', true);
    try {
      await api.testPush('gemini-ping');
      pushToast({ title: 'Test push dispatched', tone: 'success' });
    } catch {
      pushToast({ title: 'Local audio chime played (enable Push for OS alert)', tone: 'info' });
    } finally {
      setBusyAction(null);
    }
  };

  const guides = [
    {
      title: '1. Connect Gemini via MCP (Full App Control)',
      steps: [
        `Copy your MCP Endpoint URL: ${mcpEndpoint}`,
        'Click "Generate Token" in the MCP Connection Hub above and copy your persistent Bearer Token.',
        'In Gemini / MCP client settings, add a new Streamable HTTP / SSE MCP server with that URL and Authorization: Bearer <TOKEN> header.',
        'Standard reads and creates run immediately; destructive deletes or status updates wait for your single tap in Home → Pending AI Approvals.',
      ],
    },
    {
      title: '2. Connect Google Calendar, Google Tasks & Gmail Order Detection',
      steps: [
        'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env (or in the Encrypted Credential Vault above) with exact redirect URI ' +
          (settings?.googleRedirectUri || `${window.location.origin}/api/auth/google/callback`) +
          '.',
        'Enable Google Calendar API, Google Tasks API, and Gmail API (read-only) in Google Cloud Console.',
        'Click "Continue with Google / Gmail" at the top of Settings to grant OAuth access once—tokens persist encrypted with AES-256-GCM.',
      ],
    },
    {
      title: '3. Connect Dropbox Automated Snapshot Backup',
      steps: [
        'Create a Dropbox App in the Dropbox App Console and set redirect URI http://localhost:4000/api/integrations/dropbox/callback.',
        'Provide DROPBOX_APP_KEY and DROPBOX_APP_SECRET in .env or the Credential Vault.',
        'Click "Connect Dropbox" and use "Backup Snapshot Now" anytime to push an encrypted JSON backup + local download.',
      ],
    },
    {
      title: '4. Connect Video & Web Portfolio Order Webhooks',
      steps: [
        `Configure your Video Editing portfolio or AXIS Web site checkout form to POST JSON to ${window.location.origin}/api/webhooks/orders.`,
        'Include header x-webhook-secret matching your ORDER_WEBHOOK_SECRET, plus fields: category ("video"|"web"), clientName, contact, title, packageOrSiteType, price, details.',
        'New orders immediately appear in the Orders tab and trigger the unmistakable loud Order Alert chime + Web Push.',
      ],
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* 1. Account & Appearance */}
      <section
        className="rounded-3xl border p-5 sm:p-6 space-y-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.name} className="h-12 w-12 rounded-full object-cover" />
            ) : (
              <div
                className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {(user.name || 'S').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{user.name}</h2>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: user.googleConnected ? 'rgba(129, 201, 149, 0.16)' : 'var(--accent-tint)',
                    color: user.googleConnected ? 'var(--success)' : 'var(--accent)',
                  }}
                >
                  {user.googleConnected ? 'Google Connected' : 'Instant Preview Mode'}
                </span>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {user.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/auth/google"
              className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition hover:brightness-110 active:scale-[0.98]"
              style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>{user.googleConnected ? 'Reconnect Google / Gmail' : 'Continue with Google / Gmail'}</span>
            </a>
            {!isVerifiedStudioOwner(fbUser) ? (
              <button
                type="button"
                onClick={handleConnectGimicoGoogle}
                className="inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold transition hover:brightness-110 active:scale-[0.98]"
                style={{ backgroundColor: 'var(--accent-tint)', borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Connect Studio + Gimico</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#81C995]/15 px-3 py-2 text-xs font-medium text-[#81C995]">
                Studio + Gimico Live
              </span>
            )}
            <button
              type="button"
              onClick={installApp}
              className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2.5 text-xs font-semibold transition active:scale-[0.98]"
              style={{
                backgroundColor: canInstallApp ? 'var(--accent-tint)' : 'var(--bg-pill)',
                borderColor: canInstallApp ? 'var(--accent)' : 'var(--border-hairline)',
                color: isAppInstalled ? '#81C995' : 'var(--text-primary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isAppInstalled ? 'App Installed' : 'Install App'}</span>
            </button>
            {!user.isDemo && (
              <button
                type="button"
                onClick={async () => {
                  await api.logout().catch(() => {});
                  await refreshUser();
                  pushToast({ title: 'Signed out', tone: 'info' });
                }}
                className="rounded-full border p-2.5 hover:bg-white/10"
                style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Exact OAuth Redirect URI Helper + 1-Click Sync All / Data Control / WhatsApp */}
        <div
          className="rounded-2xl border p-3.5 space-y-3"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-[var(--text-secondary)]">Google OAuth Redirect URI (add in Cloud Console): </span>
              <span className="font-mono text-[var(--accent)] break-all">
                {settings?.googleRedirectUri || `${window.location.origin}/api/auth/google/callback`}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                copyText(
                  'googleRedirectUri',
                  settings?.googleRedirectUri || `${window.location.origin}/api/auth/google/callback`
                )
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--accent)' }}
            >
              {copiedKey === 'googleRedirectUri' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'googleRedirectUri' ? 'Copied' : 'Copy URI'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={busyAction === 'sync-all'}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition active:scale-[0.98]"
              style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'sync-all' ? 'animate-spin' : ''}`} />
              <span>{busyAction === 'sync-all' ? 'Syncing All...' : '1-Click Sync All'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadAllData}
              disabled={busyAction === 'export-all'}
              className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export All Data (JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleSendWhatsAppSummary}
              disabled={busyAction === 'wa-share'}
              className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium text-[#81C995]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Send Status to WhatsApp</span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5 ml-auto text-[11px]">
              <Link to="/daily" className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border-hairline)' }}>Edit Daily</Link>
              <Link to="/tasks" className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border-hairline)' }}>Edit Tasks</Link>
              <Link to="/orders" className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border-hairline)' }}>Edit Orders</Link>
              <Link to="/home/memory" className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--border-hairline)' }}>Edit Memory</Link>
            </div>
          </div>
        </div>

        {/* Theme Switcher */}
        <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Appearance Theme
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { id: 'dark', label: 'Dark (Gemini)', icon: Moon },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'system', label: 'System', icon: Monitor },
              ] as Array<{ id: ThemeMode; label: string; icon: typeof Moon }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  className="flex items-center justify-center gap-2 rounded-2xl border py-2.5 px-3 text-xs font-medium transition active:scale-[0.98]"
                  style={{
                    backgroundColor: active ? 'var(--accent-tint)' : 'var(--bg-pill)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-hairline)',
                    color: active ? 'var(--accent)' : 'var(--text-primary)',
                  }}
                >
                  <Icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Notification Master Toggle + Sound + Web Push */}
        <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Low-Battery Web Push & Sounds
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}>
            <span className="truncate font-mono text-[var(--text-secondary)]">
              Order Webhook: {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/orders` : '/api/webhooks/orders'}
            </span>
            <button
              type="button"
              onClick={() => copyText('orderWebhookEndpoint', `${window.location.origin}/api/webhooks/orders`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-medium text-[var(--accent)] hover:opacity-80"
            >
              {copiedKey === 'orderWebhookEndpoint' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'orderWebhookEndpoint' ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className="flex items-center justify-between rounded-2xl border p-3.5 cursor-pointer"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="text-xs font-semibold">Notifications Master</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Pause or resume all alerts
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={user.notificationsEnabled}
                onChange={(e) => updateUserProfile({ notificationsEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#A8C7FA]"
              />
            </label>

            <label
              className="flex items-center justify-between rounded-2xl border p-3.5 cursor-pointer"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4" style={{ color: 'var(--success)' }} />
                <div>
                  <div className="text-xs font-semibold">In-App Audio Chimes</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Distinct Task / Daily / Order chimes
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={user.soundEnabled}
                onChange={(e) => updateUserProfile({ soundEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#81C995]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Daily Reflection Bell:
              </span>
              <input
                type="time"
                value={user.dailyReminderTime || '21:30'}
                onChange={(e) => updateUserProfile({ dailyReminderTime: e.target.value })}
                className="rounded-xl border px-2.5 py-1 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={subscribeToPush}
                className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition active:scale-[0.97]"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)', color: 'var(--accent)' }}
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>{pushStatus === 'granted' ? 'Push Enabled' : 'Enable Web Push'}</span>
              </button>
              <button
                type="button"
                onClick={handleTestPush}
                disabled={busyAction === 'test-push'}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-[0.97]"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                <Send className="h-3.5 w-3.5" />
                <span>Test Push</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. MCP Connection Hub */}
      <section
        className="rounded-3xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-semibold">Gemini MCP Connection Hub</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Control Tasks, Daily, Notes, Orders, 5-Year Memory & Video Saves from Gemini
              </p>
            </div>
          </div>
          <span
            className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
            style={{
              backgroundColor: 'rgba(129, 201, 149, 0.16)',
              color: 'var(--success)',
            }}
          >
            Auto-Register Ready (No Token Needed)
          </span>
        </div>

        {/* Copyable /mcp URL */}
        <div
          className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              MCP Server URL (Paste into Gemini — 1-Click Connect)
            </div>
            <div className="truncate font-mono text-xs">{mcpEndpoint}</div>
          </div>
          <button
            type="button"
            onClick={() => copyText('mcp-url', mcpEndpoint)}
            className="shrink-0 inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            {copiedKey === 'mcp-url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy MCP URL'}</span>
          </button>
        </div>

        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          In Gemini → <strong>Connectors → + Custom</strong>, paste this URL and click <strong>Next</strong>, then click <strong>Approve &amp; Connect</strong>. No Client ID, Client Secret, or manual token needed.
        </p>

        <details className="rounded-2xl border px-3.5 py-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
          <summary className="cursor-pointer text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Advanced: Manual Bearer Token (only for CLI / scripts)
            {settings?.mcpTokenSet ? ` · Active (${settings.mcpActiveTokenPreview || 'Token set'})` : ''}
          </summary>
          <div className="mt-3 space-y-3">
            {generatedToken && (
              <div
                className="rounded-2xl border p-3.5 space-y-1.5"
                style={{ backgroundColor: 'rgba(129, 201, 149, 0.1)', borderColor: 'var(--success)' }}
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--success)' }}>
                  New Persistent Bearer Token (copy now):
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs break-all">{generatedToken}</code>
                  <button
                    type="button"
                    onClick={() => copyText('mcp-tok', generatedToken)}
                    className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--success)', color: '#052E16' }}
                  >
                    {copiedKey === 'mcp-tok' ? 'Copied' : 'Copy Token'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateMcpToken}
                disabled={busyAction === 'mcp-gen'}
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>{settings?.mcpTokenSet ? 'Rotate Bearer Token' : 'Generate Bearer Token'}</span>
              </button>
              {settings?.mcpTokenSet && (
                <button
                  type="button"
                  onClick={handleRevokeMcpToken}
                  disabled={busyAction === 'mcp-rev'}
                  className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium"
                  style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Revoke Token</span>
                </button>
              )}
            </div>
          </div>
        </details>

        <div
          className="rounded-2xl border p-3.5 text-xs space-y-1.5"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <span>Exposed Tools & Single-Tap Gate</span>
          </div>
          <p className="font-mono text-[11px]">
            tasks • daily_entries • notes • memories • gemini_plans • video_metadata • orders • notifications
          </p>
          <p>
            Reads & additions execute instantly; bulk deletes, plan overwrites & order status changes require one tap in Pending AI Approvals.
          </p>
        </div>
      </section>

      {/* 3. Storage Connections (Dropbox) */}
      <section
        className="rounded-3xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5" style={{ color: '#A8C7FA' }} />
            <div>
              <h2 className="text-base font-semibold">Dropbox Backup</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {user.dropboxConnected
                  ? `Connected • Last backup: ${settings?.lastDropboxBackup ? new Date(settings.lastDropboxBackup).toLocaleString() : 'Never'}`
                  : 'Export JSON snapshots of Notes, Memories, Daily Entries & Orders'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/integrations/dropbox/connect"
              className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{user.dropboxConnected ? 'Reconnect Dropbox' : 'Connect Dropbox'}</span>
            </a>
            <button
              type="button"
              onClick={handleDropboxBackup}
              disabled={busyAction === 'dropbox'}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
              style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{busyAction === 'dropbox' ? 'Backing up...' : 'Backup Snapshot Now'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4. App Connections Form (Gimico, Google Sync, Portfolio Webhooks, Gmail Detector, Optional Keys) */}
      <form
        onSubmit={handleSaveIntegrations}
        className="rounded-3xl border p-5 sm:p-6 space-y-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-2.5">
          <Link2 className="h-5 w-5" style={{ color: 'var(--success)' }} />
          <h2 className="text-base font-semibold">App & Webhook Connections</h2>
        </div>

        {/* Google Sync Row */}
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
        >
          <div>
            <div className="text-sm font-semibold">Google Calendar & Google Tasks</div>
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Last sync: {settings?.lastGoogleSync ? new Date(settings.lastGoogleSync).toLocaleString() : 'Not synced yet'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSyncGoogle}
            disabled={busyAction === 'google-sync'}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--accent)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'google-sync' ? 'animate-spin' : ''}`} />
            <span>Sync Now</span>
          </button>
        </div>

        {/* Gimico Bridge */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Gimico Bridge & Daily Two-Way Sync
            </label>
            <div className="flex items-center gap-2">
              {isVerifiedStudioOwner(fbUser) ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#81C995]/15 px-2.5 py-1 text-[11px] font-medium text-[#81C995]">
                  Connected ({STUDIO_OWNER_EMAIL})
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGimicoGoogle}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--btn-fill)] px-3 py-1 text-xs font-medium text-[var(--btn-text)]"
                >
                  Connect Gimico (Google)
                </button>
              )}
              <button
                type="button"
                onClick={toggleGimicoDailySync}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium ${
                  gimicoDailySync
                    ? 'border-[#81C995]/40 bg-[#81C995]/15 text-[#81C995]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-pill)] text-[var(--text-secondary)]'
                }`}
              >
                {gimicoDailySync ? 'Live Daily Sync: ON' : 'Live Daily Sync: OFF'}
              </button>
            </div>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={handleSyncGimico}
              disabled={busyAction === 'gimico-sync'}
              className="inline-flex items-center gap-1 text-xs font-medium"
              style={{ color: 'var(--accent)' }}
            >
              <RefreshCw className={`h-3 w-3 ${busyAction === 'gimico-sync' ? 'animate-spin' : ''}`} />
              <span>Sync Gimico Now</span>
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}>
            <span className="truncate font-mono text-[var(--text-secondary)]">
              Order Webhook: {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/orders` : '/api/webhooks/orders'}
            </span>
            <button
              type="button"
              onClick={() => copyText('orderWebhookEndpoint', `${window.location.origin}/api/webhooks/orders`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-medium text-[var(--accent)] hover:opacity-80"
            >
              {copiedKey === 'orderWebhookEndpoint' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'orderWebhookEndpoint' ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="url"
              value={gimicoUrl}
              onChange={(e) => setGimicoUrl(e.target.value)}
              placeholder="Gimico URL (e.g. https://gimico.example.com)"
              className="rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <div className="relative flex items-center">
              <input
                type={revealedSecrets.gimicoToken ? 'text' : 'password'}
                value={gimicoToken}
                onChange={(e) => setGimicoToken(e.target.value)}
                placeholder={settings?.gimicoTokenSet ? 'Gimico Token (saved — enter to replace)' : 'Gimico MCP / API Token'}
                className="w-full rounded-2xl border pl-3.5 pr-16 py-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <div className="absolute right-2 flex items-center gap-1">
                <button type="button" onClick={() => toggleReveal('gimicoToken')} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={revealedSecrets.gimicoToken ? 'Hide' : 'Show'}>
                  {revealedSecrets.gimicoToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={() => copyText('gimicoToken', gimicoToken)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy">
                  {copiedKey === 'gimicoToken' ? <Check className="h-3.5 w-3.5 text-[#81C995]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Portfolio Websites & Gmail Fiverr/Osdire Detector */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Webhook className="h-3.5 w-3.5" /> Portfolio Order Bridges & Gmail Detector
            </label>
            <button
              type="button"
              onClick={handleScanGmail}
              disabled={busyAction === 'gmail-scan'}
              className="inline-flex items-center gap-1 text-xs font-medium"
              style={{ color: 'var(--warning)' }}
            >
              <Mail className="h-3 w-3" />
              <span>{busyAction === 'gmail-scan' ? 'Scanning...' : 'Scan Gmail'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}>
            <span className="truncate font-mono text-[var(--text-secondary)]">
              Order Webhook: {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/orders` : '/api/webhooks/orders'}
            </span>
            <button
              type="button"
              onClick={() => copyText('orderWebhookEndpoint', `${window.location.origin}/api/webhooks/orders`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-medium text-[var(--accent)] hover:opacity-80"
            >
              {copiedKey === 'orderWebhookEndpoint' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'orderWebhookEndpoint' ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="url"
              value={videoWebhookUrl}
              onChange={(e) => setVideoWebhookUrl(e.target.value)}
              placeholder="Video Portfolio Site URL / Callback"
              className="rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <input
              type="url"
              value={webWebhookUrl}
              onChange={(e) => setWebWebhookUrl(e.target.value)}
              placeholder="AXIS Web Portfolio Site URL / Callback"
              className="rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <div className="relative flex items-center">
              <input
                type={revealedSecrets.webhookSecret ? 'text' : 'password'}
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder={settings?.webhookSecretSet ? 'Webhook Secret (set — enter to update)' : 'Webhook Secret'}
                className="w-full rounded-2xl border pl-3.5 pr-16 py-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <div className="absolute right-2 flex items-center gap-1">
                <button type="button" onClick={() => toggleReveal('webhookSecret')} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={revealedSecrets.webhookSecret ? 'Hide' : 'Show'}>
                  {revealedSecrets.webhookSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={() => copyText('webhookSecret', webhookSecret)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy">
                  {copiedKey === 'webhookSecret' ? <Check className="h-3.5 w-3.5 text-[#81C995]" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <input
              type="text"
              value={gmailOrderFilter}
              onChange={(e) => setGmailOrderFilter(e.target.value)}
              placeholder="Gmail filter (noreply@fiverr.com, osdire)"
              className="rounded-2xl border px-3.5 py-2.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
          </div>
        </div>

        {/* WhatsApp Bridge Connection & Local Tester */}
        <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
          <label className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <MessageCircle className="h-3.5 w-3.5 text-[#81C995]" /> Life OS WhatsApp Bridge
          </label>
          <div className="flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}>
            <span className="truncate font-mono text-[var(--text-secondary)]">
              WhatsApp Webhook: {typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/webhook` : '/api/whatsapp/webhook'}
            </span>
            <button
              type="button"
              onClick={() => copyText('waWebhookEndpoint', `${window.location.origin}/api/whatsapp/webhook`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-medium text-[var(--accent)] hover:opacity-80"
            >
              {copiedKey === 'waWebhookEndpoint' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'waWebhookEndpoint' ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={waTestInput}
              onChange={(e) => setWaTestInput(e.target.value)}
              placeholder="Try: task: ..., note: Heading | Body, memory [Archery]: ..., status"
              className="flex-1 min-w-[220px] rounded-2xl border px-3.5 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />
            <button
              type="button"
              onClick={async () => {
                if (!waTestInput.trim()) return;
                setBusyAction('wa-test');
                try {
                  const res = await fetch('/api/whatsapp/test', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message: waTestInput.trim() }),
                  });
                  const data = (await res.json()) as { reply?: string; error?: string };
                  setWaTestReply(data.reply || data.error || 'Done');
                  pushToast({ title: 'WhatsApp command executed', tone: 'success' });
                } catch {
                  pushToast({ title: 'WhatsApp test failed', tone: 'danger' });
                } finally {
                  setBusyAction(null);
                }
              }}
              disabled={busyAction === 'wa-test'}
              className="inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold"
              style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{busyAction === 'wa-test' ? 'Running...' : 'Test WhatsApp'}</span>
            </button>
          </div>
          {waTestReply && (
            <pre
              className="whitespace-pre-wrap rounded-2xl border p-3 text-xs font-mono"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
            >
              {waTestReply}
            </pre>
          )}
        </div>

        {/* Optional Encrypted Credential Vault */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => setShowCreds((s) => !s)}
            className="flex items-center justify-between w-full text-xs font-medium py-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>Optional Encrypted API Keys (UI fallback if not set in .env)</span>
            {showCreds ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showCreds && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value)}
                placeholder="GOOGLE_CLIENT_ID"
                className="rounded-2xl border px-3.5 py-2 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <div className="relative flex items-center">
                <input
                  type={revealedSecrets.googleClientSecret ? 'text' : 'password'}
                  value={googleClientSecret}
                  onChange={(e) => setGoogleClientSecret(e.target.value)}
                  placeholder="GOOGLE_CLIENT_SECRET"
                  className="w-full rounded-2xl border pl-3.5 pr-16 py-2 text-xs font-mono outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button type="button" onClick={() => toggleReveal('googleClientSecret')} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={revealedSecrets.googleClientSecret ? 'Hide' : 'Show'}>
                    {revealedSecrets.googleClientSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" onClick={() => copyText('googleClientSecret', googleClientSecret)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy">
                    {copiedKey === 'googleClientSecret' ? <Check className="h-3.5 w-3.5 text-[#81C995]" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <input
                type="url"
                value={googleRedirectUri}
                onChange={(e) => setGoogleRedirectUri(e.target.value)}
                placeholder={`GOOGLE_REDIRECT_URI (default: ${settings?.googleRedirectUri || `${window.location.origin}/api/auth/google/callback`})`}
                className="sm:col-span-2 rounded-2xl border px-3.5 py-2 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                value={dropboxAppKey}
                onChange={(e) => setDropboxAppKey(e.target.value)}
                placeholder="DROPBOX_APP_KEY"
                className="rounded-2xl border px-3.5 py-2 text-xs font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <div className="relative flex items-center">
                <input
                  type={revealedSecrets.dropboxAppSecret ? 'text' : 'password'}
                  value={dropboxAppSecret}
                  onChange={(e) => setDropboxAppSecret(e.target.value)}
                  placeholder="DROPBOX_APP_SECRET"
                  className="w-full rounded-2xl border pl-3.5 pr-16 py-2 text-xs font-mono outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button type="button" onClick={() => toggleReveal('dropboxAppSecret')} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={revealedSecrets.dropboxAppSecret ? 'Hide' : 'Show'}>
                    {revealedSecrets.dropboxAppSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" onClick={() => copyText('dropboxAppSecret', dropboxAppSecret)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy">
                    {copiedKey === 'dropboxAppSecret' ? <Check className="h-3.5 w-3.5 text-[#81C995]" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <div className="relative flex items-center sm:col-span-2">
                <input
                  type={revealedSecrets.geminiApiKey ? 'text' : 'password'}
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="GEMINI_API_KEY (for AI Daily reflection prompts)"
                  className="w-full rounded-2xl border pl-3.5 pr-16 py-2 text-xs font-mono outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button type="button" onClick={() => toggleReveal('geminiApiKey')} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={revealedSecrets.geminiApiKey ? 'Hide' : 'Show'}>
                    {revealedSecrets.geminiApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" onClick={() => copyText('geminiApiKey', geminiApiKey)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy">
                    {copiedKey === 'geminiApiKey' ? <Check className="h-3.5 w-3.5 text-[#81C995]" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busyAction === 'save-int'}
            className="rounded-full px-6 py-2.5 text-sm font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            {busyAction === 'save-int' ? 'Saving...' : 'Save Connections'}
          </button>
        </div>
      </form>

      {/* 5. "How to Connect" Collapsible Step-by-Step Guide (Pinned at Very Bottom) */}
      <section
        className="rounded-3xl border p-5 sm:p-6 space-y-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-2.5 mb-2">
          <BookOpen className="h-5 w-5" style={{ color: 'var(--accent)' }} />
          <div>
            <h2 className="text-base font-semibold">How to Connect — Step-by-Step Guide</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Quick setup instructions for every external bridge
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {guides.map((g, idx) => {
            const isOpen = openGuide === idx;
            return (
              <div
                key={g.title}
                className="rounded-2xl border overflow-hidden"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <button
                  type="button"
                  onClick={() => setOpenGuide(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium"
                >
                  <span>{g.title}</span>
                  {isOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                </button>
                {isOpen && (
                  <ol className="px-4 pb-4 pt-1 space-y-1.5 text-xs list-decimal list-inside" style={{ color: 'var(--text-secondary)' }}>
                    {g.steps.map((step, sIdx) => (
                      <li key={sIdx} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
