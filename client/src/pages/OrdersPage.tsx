import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Briefcase,
  Calendar,
  ExternalLink,
  Film,
  Globe,
  Kanban,
  Mail,
  Plus,
  Table2,
  Trash2,
  User,
  Webhook,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { VideoStudioTab } from '../components/VideoStudioTab';
import { WebStudioTab } from '../components/WebStudioTab';
import { api } from '../lib/api';
import { playChime } from '../lib/audio';
import { getTodayISO } from '../lib/date';
import type { OrderCategory, OrderItem, OrderSource, OrderStatus } from '../types';

const STATUS_COLUMNS: Array<{ key: OrderStatus; label: string; color: string }> = [
  { key: 'new', label: 'New', color: '#F28B82' },
  { key: 'in_progress', label: 'In Progress', color: '#FDD663' },
  { key: 'review', label: 'Review', color: '#A8C7FA' },
  { key: 'delivered', label: 'Delivered', color: '#81C995' },
];

const SOURCE_BADGE: Record<OrderSource, string> = {
  website: 'Portfolio Site',
  fiverr: 'Fiverr',
  osdire: 'Osdire',
  manual: 'Manual',
};

export const OrdersPage: React.FC = () => {
  const { user, pushToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'web' ? 'web' : 'video';
  const targetId = searchParams.get('id');

  const [tab, setTab] = useState<OrderCategory>(initialTab);
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderItem | null>(null);
  const [clientName, setClientName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [contact, setContact] = useState('');
  const [title, setTitle] = useState('');
  const [packageOrSiteType, setPackageOrSiteType] = useState('');
  const [details, setDetails] = useState('');
  const [rawFootageLink, setRawFootageLink] = useState('');
  const [deadline, setDeadline] = useState('');
  const [price, setPrice] = useState('');
  const [source, setSource] = useState<OrderSource>('website');
  const [status, setStatus] = useState<OrderStatus>('new');

  const loadOrders = useCallback(async () => {
    try {
      const list = await api.getOrders().catch(() => []);
      setOrders(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'video' || qTab === 'web') setTab(qTab);
  }, [searchParams]);

  const openOrderModal = useCallback(
    (order?: OrderItem) => {
      if (order) {
        setEditingOrder(order);
        setClientName(order.clientName);
        setBusinessName(order.businessName || '');
        setContact(order.contact);
        setTitle(order.title);
        setPackageOrSiteType(order.packageOrSiteType);
        setDetails(order.details);
        setRawFootageLink(order.rawFootageLink || '');
        setDeadline(order.deadline || '');
        setPrice(order.price);
        setSource(order.source);
        setStatus(order.status);
      } else {
        setEditingOrder(null);
        setClientName('');
        setBusinessName('');
        setContact('');
        setTitle('');
        setPackageOrSiteType(tab === 'video' ? 'YouTube Retention Edit' : 'AXIS Business Website');
        setDetails('');
        setRawFootageLink('');
        setDeadline(getTodayISO());
        setPrice(tab === 'video' ? '₹4,500' : '₹18,000');
        setSource('manual');
        setStatus('new');
      }
      setModalOpen(true);
    },
    [tab]
  );

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openOrderModal();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, openOrderModal]);

  useEffect(() => {
    if (targetId && orders.length > 0) {
      const found = orders.find((o) => o.id === targetId);
      if (found) {
        setTab(found.category);
        openOrderModal(found);
      }
    }
  }, [targetId, orders, openOrderModal]);

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      category: editingOrder ? editingOrder.category : tab,
      source,
      clientName: clientName.trim(),
      businessName: businessName.trim() || null,
      contact: contact.trim(),
      title: title.trim(),
      packageOrSiteType: packageOrSiteType.trim(),
      details: details.trim(),
      rawFootageLink: rawFootageLink.trim() || null,
      deadline: deadline || null,
      price: price.trim() || 'TBD',
      status,
      externalRef: editingOrder?.externalRef || null,
    };

    if (editingOrder) {
      const prev = orders;
      setOrders((cur) => cur.map((o) => (o.id === editingOrder.id ? { ...o, ...payload } : o)));
      setModalOpen(false);
      try {
        const updated = await api.updateOrder(editingOrder.id, payload);
        setOrders((cur) => cur.map((o) => (o.id === editingOrder.id ? updated : o)));
        pushToast({ title: 'Order updated', tone: 'success' });
      } catch {
        setOrders(prev);
        pushToast({ title: 'Failed to update order', tone: 'danger' });
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimistic: OrderItem = {
      ...payload,
      id: tempId,
      ownerId: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setOrders((cur) => [optimistic, ...cur]);
    setModalOpen(false);

    try {
      const created = await api.createOrder(payload);
      setOrders((cur) => cur.map((o) => (o.id === tempId ? created : o)));
      pushToast({ title: 'Order created', tone: 'success' });
    } catch {
      setOrders((cur) => cur.filter((o) => o.id !== tempId));
      pushToast({ title: 'Failed to create order', tone: 'danger' });
    }
  };

  const changeStatus = async (order: OrderItem, nextStatus: OrderStatus) => {
    if (order.status === nextStatus) return;
    const prev = orders;
    setOrders((cur) => cur.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)));
    try {
      const updated = await api.updateOrder(order.id, { status: nextStatus });
      setOrders((cur) => cur.map((o) => (o.id === order.id ? updated : o)));
    } catch {
      setOrders(prev);
      pushToast({ title: 'Status update failed', tone: 'danger' });
    }
  };

  const handleDelete = async (id: string) => {
    const prev = orders;
    setOrders((cur) => cur.filter((o) => o.id !== id));
    setModalOpen(false);
    try {
      await api.deleteOrder(id);
      pushToast({ title: 'Order removed', tone: 'info' });
    } catch {
      setOrders(prev);
      pushToast({ title: 'Failed to delete order', tone: 'danger' });
    }
  };

  const handleSimulateWebsiteOrder = async () => {
    setSimulating(true);
    playChime('order-alert', true);
    try {
      const payload =
        tab === 'video'
          ? {
              category: 'video',
              source: 'website',
              clientName: 'Aarav Mehta',
              contact: '+91 98201 44110',
              title: 'Tech Review 12-Min Retention Edit',
              packageOrSiteType: 'Pro Motion Graphics + SFX',
              details: 'Dynamic B-roll, After Effects callouts, color graded Rec.709',
              rawFootageLink: 'https://drive.google.com/sample-footage',
              deadline: getTodayISO(),
              price: '₹6,500',
            }
          : {
              category: 'web',
              source: 'website',
              clientName: 'Riya Kapoor',
              businessName: 'Studio Aura Interiors',
              contact: 'riya@studioaura.in',
              title: 'AXIS Portfolio & Booking Site',
              packageOrSiteType: 'Custom 5-Page React Site',
              details: 'Hero showcase, inquiry form webhook, WhatsApp CTA, mobile fast load',
              deadline: getTodayISO(),
              price: '₹24,000',
            };
      const created = await api.simulateWebhookOrder(payload);
      setOrders((cur) => [created, ...cur.filter((o) => o.id !== created.id)]);
      pushToast({
        title: `New ${tab.toUpperCase()} Website Order!`,
        message: `${created.title} • ${created.price}`,
        category: 'orders',
        deepLink: `/orders?tab=${tab}&id=${created.id}`,
        tone: 'danger',
      });
    } catch (err) {
      pushToast({
        title: 'Webhook simulation failed',
        message: err instanceof Error ? err.message : 'Check server webhook secret',
        tone: 'warning',
      });
    } finally {
      setSimulating(false);
    }
  };

  const handleTestEmailAlert = async () => {
    setSimulating(true);
    playChime('order-alert', true);
    try {
      const sample =
        tab === 'video'
          ? {
              from: 'noreply@fiverr.com',
              subject: "You've received a new order #FO829104 - YouTube Documentary Video Edit ($120)",
              body: 'Buyer: Marcus Vance. Video editing + motion graphics package for 10-min documentary. Budget: $120.',
            }
          : {
              from: 'orders@osdire.com',
              subject: 'New Order Confirmed #OSD-4419 - Custom Landing Page Website ($350)',
              body: 'Buyer: Elena Brooks. Web development order for boutique fitness brand website. Budget: $350.',
            };
      const created = await api.simulateEmailOrderAlert(sample);
      setOrders((cur) => [created, ...cur.filter((o) => o.id !== created.id)]);
      pushToast({
        title: 'Fiverr / Osdire Order Alert!',
        message: `${created.title} • ${created.price}`,
        category: 'orders',
        deepLink: `/orders?tab=${created.category}&id=${created.id}`,
        tone: 'danger',
      });
    } catch (err) {
      pushToast({
        title: 'Order Detector triggered',
        message: err instanceof Error ? err.message : 'Check Gmail integration in Settings',
        tone: 'warning',
      });
    } finally {
      setSimulating(false);
    }
  };

  const filteredOrders = useMemo(() => orders.filter((o) => o.category === tab), [orders, tab]);
  const videoCount = orders.filter((o) => o.category === 'video' && o.status !== 'delivered').length;
  const webCount = orders.filter((o) => o.category === 'web' && o.status !== 'delivered').length;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Top Tabs (Video / Web) + Webhook Test Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-full p-1 border"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={() => setTab('video')}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition active:scale-[0.98]"
            style={{
              backgroundColor: tab === 'video' ? 'var(--accent-tint)' : 'transparent',
              color: tab === 'video' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Film className="h-4 w-4" />
            <span>Video</span>
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px] font-mono"
              style={{ backgroundColor: 'var(--bg-pill)' }}
            >
              {videoCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab('web')}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition active:scale-[0.98]"
            style={{
              backgroundColor: tab === 'web' ? 'var(--accent-tint)' : 'transparent',
              color: tab === 'web' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Globe className="h-4 w-4" />
            <span>Web</span>
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px] font-mono"
              style={{ backgroundColor: 'var(--bg-pill)' }}
            >
              {webCount}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSimulateWebsiteOrder}
            disabled={simulating}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:brightness-110 active:scale-[0.97]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <Webhook className="h-3.5 w-3.5" style={{ color: 'var(--danger)' }} />
            <span>Simulate Website Order</span>
          </button>

          <button
            type="button"
            onClick={handleTestEmailAlert}
            disabled={simulating}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:brightness-110 active:scale-[0.97]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <Mail className="h-3.5 w-3.5" style={{ color: 'var(--warning)' }} />
            <span>Test Fiverr/Osdire Email Alert</span>
          </button>

          {/* Desktop Kanban / Table toggle */}
          <div
            className="hidden lg:inline-flex rounded-full border p-0.5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className="rounded-full p-1.5 transition"
              style={{
                backgroundColor: viewMode === 'kanban' ? 'var(--accent-tint)' : 'transparent',
                color: viewMode === 'kanban' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Kanban view"
            >
              <Kanban className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className="rounded-full p-1.5 transition"
              style={{
                backgroundColor: viewMode === 'table' ? 'var(--accent-tint)' : 'transparent',
                color: viewMode === 'table' ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Table view"
            >
              <Table2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openOrderModal()}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-[0.98]"
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add {tab === 'video' ? 'Video' : 'Web'} Order</span>
          </button>
        </div>
      </div>

      {tab === 'video' ? (
        <VideoStudioTab />
      ) : tab === 'web' ? (
        <WebStudioTab />
      ) : loading ? (
        <div
          className="rounded-3xl border p-10 text-center text-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          Loading {tab} orders...
        </div>
      ) : viewMode === 'table' ? (
        <div
          className="rounded-3xl border overflow-x-auto"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}>
                <th className="py-3.5 px-4">Order</th>
                <th className="py-3.5 px-4">Client</th>
                <th className="py-3.5 px-4">Package</th>
                <th className="py-3.5 px-4">Source</th>
                <th className="py-3.5 px-4">Price</th>
                <th className="py-3.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {filteredOrders.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => openOrderModal(o)}
                  className="cursor-pointer hover:bg-white/5 transition"
                >
                  <td className="py-3.5 px-4 font-medium">{o.title}</td>
                  <td className="py-3.5 px-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {o.clientName} {o.businessName ? `(${o.businessName})` : ''}
                  </td>
                  <td className="py-3.5 px-4 text-xs">{o.packageOrSiteType}</td>
                  <td className="py-3.5 px-4 text-xs">{SOURCE_BADGE[o.source]}</td>
                  <td className="py-3.5 px-4 font-mono text-xs">{o.price}</td>
                  <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={o.status}
                      onChange={(e) => changeStatus(o, e.target.value as OrderStatus)}
                      className="rounded-full border px-2.5 py-1 text-xs outline-none"
                      style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                    >
                      {STATUS_COLUMNS.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* 4-Column Kanban Pipeline */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {STATUS_COLUMNS.map((col) => {
            const colOrders = filteredOrders.filter((o) => o.status === col.key);
            return (
              <div
                key={col.key}
                className="rounded-3xl border p-3.5 space-y-3 min-h-[240px]"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                    <h3 className="text-xs font-semibold uppercase tracking-wider">{col.label}</h3>
                  </div>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-mono"
                    style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                  >
                    {colOrders.length}
                  </span>
                </div>

                {colOrders.length === 0 ? (
                  <div
                    className="rounded-2xl border border-dashed p-5 text-center text-xs"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                  >
                    No {col.label.toLowerCase()} orders
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {colOrders.map((order) => {
                      const isHighlighted = targetId === order.id;
                      return (
                        <div
                          key={order.id}
                          onClick={() => openOrderModal(order)}
                          className={`rounded-2xl border p-3.5 space-y-2.5 cursor-pointer transition hover:brightness-105 active:scale-[0.98] ${
                            isHighlighted ? 'animate-highlight' : ''
                          }`}
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: isHighlighted ? 'var(--accent)' : 'var(--border-hairline)',
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
                            >
                              {SOURCE_BADGE[order.source]}
                            </span>
                            <span className="font-mono text-xs font-semibold" style={{ color: 'var(--success)' }}>
                              {order.price}
                            </span>
                          </div>

                          <div>
                            <div className="text-sm font-semibold leading-snug">{order.title}</div>
                            <div className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                              <User className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {order.clientName}
                                {order.businessName ? ` • ${order.businessName}` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="text-[11px] line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                            {order.packageOrSiteType}
                            {order.details ? ` — ${order.details}` : ''}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                            {order.deadline ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono" style={{ color: 'var(--text-secondary)' }}>
                                <Calendar className="h-3 w-3" /> {order.deadline}
                              </span>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {order.contact}
                              </span>
                            )}

                            <select
                              value={order.status}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => changeStatus(order, e.target.value as OrderStatus)}
                              className="rounded-full border px-2 py-0.5 text-[10px] font-medium outline-none"
                              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
                            >
                              {STATUS_COLUMNS.map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Order Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveOrder}
            onClick={(e) => e.stopPropagation()}
            className="animate-pop-in w-full max-w-lg rounded-3xl border p-5 space-y-4 shadow-2xl my-auto"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                <h3 className="text-base font-semibold">
                  {editingOrder ? 'Edit Order' : `New ${tab === 'video' ? 'Video' : 'Web'} Order`}
                </h3>
              </div>
              <div className="flex items-center gap-1">
                {editingOrder && (
                  <button
                    type="button"
                    onClick={() => handleDelete(editingOrder.id)}
                    className="rounded-full p-2 hover:bg-white/10"
                    style={{ color: 'var(--danger)' }}
                    title="Delete order"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-full p-2 hover:bg-white/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Order title"
                className="sm:col-span-2 rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Client name"
                className="rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                required
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="Email or WhatsApp"
                className="rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              {(editingOrder?.category === 'web' || (!editingOrder && tab === 'web')) && (
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Business / Brand name"
                  className="sm:col-span-2 rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
              )}
              <input
                type="text"
                required
                value={packageOrSiteType}
                onChange={(e) => setPackageOrSiteType(e.target.value)}
                placeholder={tab === 'video' ? 'Package / video type' : 'Site type / pages'}
                className="rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="text"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Price / Budget (e.g. ₹8,000)"
                className="rounded-2xl border px-3.5 py-2.5 text-sm font-mono outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              />
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as OrderSource)}
                className="rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                <option value="website">Portfolio Website</option>
                <option value="fiverr">Fiverr</option>
                <option value="osdire">Osdire</option>
                <option value="manual">Manual</option>
              </select>
            </div>

            {(editingOrder?.category === 'video' || (!editingOrder && tab === 'video')) && (
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={rawFootageLink}
                  onChange={(e) => setRawFootageLink(e.target.value)}
                  placeholder="Raw footage / Gimico / Drive link"
                  className="flex-1 rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                />
                {rawFootageLink && (
                  <a
                    href={rawFootageLink}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-2xl border p-2.5"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}

            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Editing notes, pacing style, or website features requested..."
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none resize-none"
              style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as OrderStatus)}
                className="rounded-full border px-3.5 py-2 text-xs font-medium outline-none"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-hairline)' }}
              >
                {STATUS_COLUMNS.map((c) => (
                  <option key={c.key} value={c.key}>
                    Status: {c.label}
                  </option>
                ))}
              </select>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-full px-4 py-2 text-xs font-medium"
                  style={{ backgroundColor: 'var(--bg-pill)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full px-5 py-2 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
                >
                  {editingOrder ? 'Save Order' : 'Create Order'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
