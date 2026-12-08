import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, type Timestamp } from 'firebase/firestore';
import {
  Activity,
  Clock,
  Eye,
  Globe,
  Monitor,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
} from 'lucide-react';
import { studioDb } from '../lib/firebase';

export type AnalyticsPage = 'home' | 'projects' | 'order';
export type AnalyticsSource =
  | 'Direct'
  | 'Google Search'
  | 'YouTube'
  | 'Instagram'
  | 'Fiverr'
  | 'WhatsApp'
  | 'LinkedIn'
  | 'X / Twitter'
  | 'Other';
export type AnalyticsDevice = 'Mobile' | 'Tablet' | 'Desktop';

export interface SiteAnalyticsVisitDoc {
  id: string;
  visitorId: string;
  dateKey: string; // YYYY-MM-DD
  hourOfDay: number; // 0-23
  page: AnalyticsPage;
  source: AnalyticsSource;
  referrerHost: string;
  device: AnalyticsDevice;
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

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatHourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix}`;
}

function formatVisitedAt(val: unknown): string {
  const ms = toMillis(val);
  if (!ms) return 'Just now';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const SOURCE_COLORS: Record<string, string> = {
  'Google Search': '#81C995',
  YouTube: '#F28B82',
  Instagram: '#E879F9',
  Fiverr: '#34D399',
  WhatsApp: '#4ADE80',
  LinkedIn: '#60A5FA',
  'X / Twitter': '#93C5FD',
  Direct: '#A8C7FA',
  Other: '#9AA0A6',
};

export const VideoTrafficSubTab: React.FC = () => {
  const [visits, setVisits] = useState<SiteAnalyticsVisitDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    const unsub = onSnapshot(
      query(collection(studioDb, 'site_analytics_visits'), limit(500)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as SiteAnalyticsVisitDoc;
          return {
            ...data,
            id: data.id || d.id,
          };
        });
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

    const dayVisitorSets = new Map<string, Set<string>>();
    const dayCounts = new Map<string, number>();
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
      if (dKey && last7Keys.has(dKey)) {
        last7Visits += 1;
      }
      if (dKey) {
        dayCounts.set(dKey, (dayCounts.get(dKey) || 0) + 1);
        if (v.visitorId) {
          let set = dayVisitorSets.get(dKey);
          if (!set) {
            set = new Set();
            dayVisitorSets.set(dKey, set);
          }
          set.add(v.visitorId);
        }
      }

      const h = Number(v.hourOfDay);
      if (!Number.isNaN(h) && h >= 0 && h <= 23) {
        hourCounts[h] += 1;
      }

      const src = v.source || 'Direct';
      sourceCounts.set(src, (sourceCounts.get(src) || 0) + 1);

      const pg = v.page || 'home';
      pageCounts.set(pg, (pageCounts.get(pg) || 0) + 1);

      const dev = v.device || 'Desktop';
      deviceCounts.set(dev, (deviceCounts.get(dev) || 0) + 1);
    }

    for (const day of last14Days) {
      day.count = dayCounts.get(day.key) || 0;
      day.unique = dayVisitorSets.get(day.key)?.size || 0;
    }

    const max14DayCount = Math.max(1, ...last14Days.map((d) => d.count));

    let peakHour = 0;
    let peakHourCount = 0;
    hourCounts.forEach((c, idx) => {
      if (c > peakHourCount) {
        peakHourCount = c;
        peakHour = idx;
      }
    });

    const timeBands = [
      {
        label: 'Morning (6 AM – 11 AM)',
        count: hourCounts.slice(6, 12).reduce((a, b) => a + b, 0),
        color: '#FDD663',
      },
      {
        label: 'Afternoon (12 PM – 5 PM)',
        count: hourCounts.slice(12, 18).reduce((a, b) => a + b, 0),
        color: '#81C995',
      },
      {
        label: 'Evening (6 PM – 11 PM)',
        count: hourCounts.slice(18, 24).reduce((a, b) => a + b, 0),
        color: '#A8C7FA',
      },
      {
        label: 'Night (12 AM – 5 AM)',
        count: hourCounts.slice(0, 6).reduce((a, b) => a + b, 0),
        color: '#9AA0A6',
      },
    ];

    const sources = Array.from(sourceCounts.entries()).sort((a, b) => b[1] - a[1]);
    const pages = Array.from(pageCounts.entries()).sort((a, b) => b[1] - a[1]);
    const devices = Array.from(deviceCounts.entries()).sort((a, b) => b[1] - a[1]);

    return {
      todayVisits,
      todayUnique: todayVisitors.size,
      last7Visits,
      totalVisits: visits.length,
      totalUnique: totalVisitors.size,
      peakHour,
      peakHourCount,
      last14Days,
      max14DayCount,
      timeBands,
      sources,
      pages,
      devices,
    };
  }, [visits]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
        Loading live SEO & Traffic analytics...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-2.5 text-xs text-[var(--danger)]">
          Analytics listener error: {error}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Today&apos;s Visits</span>
            <Eye size={14} className="text-[var(--accent)]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.todayVisits}</div>
          <div className="mt-1 flex items-center gap-1 text-xs text-[#81C995]">
            <Users size={12} />
            <span>{stats.todayUnique} unique visitors today</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Last 7 Days</span>
            <TrendingUp size={14} className="text-[#81C995]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.last7Visits}</div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            Rolling 7-day site traffic
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Total Recorded</span>
            <Activity size={14} className="text-[var(--accent)]" />
          </div>
          <div className="mt-2 text-2xl font-bold">{stats.totalVisits}</div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {stats.totalUnique} unique visitors (latest 500)
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Peak Visit Hour</span>
            <Clock size={14} className="text-[#FDD663]" />
          </div>
          <div className="mt-2 text-2xl font-bold">
            {stats.peakHourCount > 0 ? formatHourLabel(stats.peakHour) : '—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {stats.peakHourCount > 0
              ? `${stats.peakHourCount} visits in peak hour`
              : 'Waiting for traffic data'}
          </div>
        </div>
      </div>

      {/* 14-Day Bar Chart + Time-of-Day Breakdown */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">14-Day Daily Visits</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Daily page visits over the past 2 weeks
              </p>
            </div>
            <span className="rounded-full bg-[var(--bg-pill)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
              Max {stats.max14DayCount}/day
            </span>
          </div>

          <div className="flex h-40 items-end gap-1.5 sm:gap-2">
            {stats.last14Days.map((day) => {
              const heightPct = Math.max(6, Math.round((day.count / stats.max14DayCount) * 100));
              return (
                <div
                  key={day.key}
                  className="group flex flex-1 flex-col items-center gap-1.5"
                  title={`${day.shortLabel}: ${day.count} visits (${day.unique} unique)`}
                >
                  <span className="font-mono text-[10px] text-[var(--text-secondary)] opacity-80">
                    {day.count > 0 ? day.count : ''}
                  </span>
                  <div className="flex h-28 w-full items-end rounded-lg bg-[var(--bg-pill)]/50 p-0.5">
                    <div
                      className="w-full rounded-md transition-all duration-300"
                      style={{
                        height: `${day.count === 0 ? 4 : heightPct}%`,
                        backgroundColor: day.count > 0 ? 'var(--accent)' : 'var(--border-hairline)',
                        opacity: day.count > 0 ? 0.9 : 0.4,
                      }}
                    />
                  </div>
                  <span className="truncate text-[9px] text-[var(--text-secondary)]">
                    {day.shortLabel.split(' ')[1] || day.shortLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h3 className="text-sm font-semibold">When People Visit</h3>
          <p className="mb-4 text-xs text-[var(--text-secondary)]">Time-of-day distribution</p>
          <div className="space-y-3">
            {stats.timeBands.map((band) => {
              const pct =
                stats.totalVisits > 0 ? Math.round((band.count / stats.totalVisits) * 100) : 0;
              return (
                <div key={band.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span>{band.label}</span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      {band.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-pill)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: band.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sources, Top Pages, Devices */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Traffic / SEO Sources */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="mb-3 flex items-center gap-2">
            <Globe size={15} className="text-[var(--accent)]" />
            <h3 className="text-sm font-semibold">Traffic & SEO Sources</h3>
          </div>
          {stats.sources.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No source data yet.</p>
          ) : (
            <div className="space-y-2.5">
              {stats.sources.map(([src, count]) => {
                const pct =
                  stats.totalVisits > 0 ? Math.round((count / stats.totalVisits) * 100) : 0;
                return (
                  <div key={src} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{src}</span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-pill)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: SOURCE_COLORS[src] || '#A8C7FA',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Pages */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h3 className="mb-3 text-sm font-semibold">Top Pages</h3>
          {stats.pages.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No page views recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {stats.pages.map(([pg, count]) => {
                const pct =
                  stats.totalVisits > 0 ? Math.round((count / stats.totalVisits) * 100) : 0;
                return (
                  <div
                    key={pg}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-medium">/{pg}</span>
                    <span className="font-mono text-[var(--accent)]">
                      {count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Device Split */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <h3 className="mb-3 text-sm font-semibold">Device Split</h3>
          {stats.devices.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No device data yet.</p>
          ) : (
            <div className="space-y-2">
              {stats.devices.map(([dev, count]) => {
                const pct =
                  stats.totalVisits > 0 ? Math.round((count / stats.totalVisits) * 100) : 0;
                const Icon =
                  dev === 'Mobile' ? Smartphone : dev === 'Tablet' ? Tablet : Monitor;
                return (
                  <div
                    key={dev}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Icon size={14} className="text-[var(--accent)]" />
                      {dev}
                    </span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      {count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Visits Feed */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Recent Visits Feed</h3>
          <span className="text-xs text-[var(--text-secondary)]">
            Showing latest {Math.min(30, visits.length)} of {visits.length}
          </span>
        </div>

        {visits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-6 text-center text-xs text-[var(--text-secondary)]">
            No visits recorded in <span className="font-mono">site_analytics_visits</span> yet.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {visits.slice(0, 30).map((v) => (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 font-medium"
                    style={{
                      backgroundColor: `${SOURCE_COLORS[v.source] || '#A8C7FA'}22`,
                      color: SOURCE_COLORS[v.source] || '#A8C7FA',
                    }}
                  >
                    {v.source}
                  </span>
                  <span className="font-mono text-[var(--text-primary)]">/{v.page}</span>
                  <span className="rounded-md bg-[var(--bg-pill)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {v.device}
                  </span>
                  {v.referrerHost && (
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      ref: {v.referrerHost}
                    </span>
                  )}
                  {v.utmSource && (
                    <span className="font-mono text-[11px] text-[var(--accent)]">
                      utm: {v.utmSource}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {formatVisitedAt(v.visitedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
