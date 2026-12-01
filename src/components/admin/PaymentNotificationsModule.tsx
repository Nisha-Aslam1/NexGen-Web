import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  Image as ImageIcon,
  Link2,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCheck,
  X,
  XCircle,
  ZoomIn
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  AdminPaymentApplicationSummary,
  PaymentAlertRecord,
  PaymentRecord
} from '../../types.ts';
import { PrintablePaymentReceiptData } from '../shared/PaymentReceiptModal.tsx';

interface PaymentNotificationsModuleProps {
  payments: PaymentRecord[];
  alerts: PaymentAlertRecord[];
  applications: AdminPaymentApplicationSummary[];
  isSuperOrAdmin: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenTestEmailModal: () => void;
  onOpenLogFromAlert: (alert: PaymentAlertRecord) => void;
  onViewReceipt: (receipt: PrintablePaymentReceiptData) => void;
  onDeleteAlert: (alert: PaymentAlertRecord) => Promise<void> | void;
}

type ModuleViewMode = 'all' | 'screenshots' | 'notifications' | 'unlinked';

function isSafeProofSrc(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('/uploads/') || /^https?:\/\//i.test(trimmed);
}

export const PaymentNotificationsModule: React.FC<PaymentNotificationsModuleProps> = ({
  payments,
  alerts,
  applications,
  isSuperOrAdmin,
  onRefresh,
  onOpenTestEmailModal,
  onOpenLogFromAlert,
  onViewReceipt,
  onDeleteAlert
}) => {
  const { addToast, triggerRealtimeSync } = useApp();

  const [viewMode, setViewMode] = useState<ModuleViewMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<string>('All');

  // Screenshot Verification + Application Linker Modal State
  const [inspectingPayment, setInspectingPayment] = useState<PaymentRecord | null>(null);
  const [inspectTid, setInspectTid] = useState('');
  const [inspectAppId, setInspectAppId] = useState('');
  const [inspectAppSearch, setInspectAppSearch] = useState('');
  const [inspectAlertId, setInspectAlertId] = useState('');
  const [inspectNotes, setInspectNotes] = useState('');
  const [inspectSendEmail, setInspectSendEmail] = useState(true);
  const [inspectSubmitting, setInspectSubmitting] = useState(false);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);

  // Incoming Notification -> User Application Linker Modal State
  const [linkingAlert, setLinkingAlert] = useState<PaymentAlertRecord | null>(null);
  const [linkTargetAppId, setLinkTargetAppId] = useState('');
  const [linkAppSearch, setLinkAppSearch] = useState('');
  const [linkTidOverride, setLinkTidOverride] = useState('');
  const [linkNotes, setLinkNotes] = useState('');
  const [linkVerifyNow, setLinkVerifyNow] = useState(true);
  const [linkSendEmail, setLinkSendEmail] = useState(true);
  const [linkSubmitting, setLinkSubmitting] = useState(false);

  // Full Notification Email Reader Modal
  const [readingAlert, setReadingAlert] = useState<PaymentAlertRecord | null>(null);

  const appById = useMemo(() => {
    const map = new Map<string, AdminPaymentApplicationSummary>();
    for (const app of applications) {
      map.set(app.id, app);
      map.set(app.referenceCode.toUpperCase(), app);
    }
    return map;
  }, [applications]);

  // Queue of submissions prioritizing screenshots & pending verifications
  const screenshotQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = payments.filter(p => {
      const hasProof = isSafeProofSrc(p.proofImageUrl);
      const isPending = p.status === 'Pending Verification' || p.status === 'Awaiting Payment';
      const isUnlinked = !p.referenceId && !p.referenceCode;
      if (viewMode === 'screenshots' && !hasProof) return false;
      if (viewMode === 'unlinked' && !isUnlinked) return false;
      if (viewMode === 'all' && !hasProof && !isPending && !isUnlinked) return false;
      if (!q) return true;
      return (
        p.payerName.toLowerCase().includes(q) ||
        p.payerEmail.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        (p.referenceCode || '').toLowerCase().includes(q) ||
        (p.transactionId || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const aScore =
        (a.status === 'Pending Verification' ? 4 : 0) +
        (isSafeProofSrc(a.proofImageUrl) ? 2 : 0) +
        (!a.referenceId ? 1 : 0);
      const bScore =
        (b.status === 'Pending Verification' ? 4 : 0) +
        (isSafeProofSrc(b.proofImageUrl) ? 2 : 0) +
        (!b.referenceId ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [payments, searchQuery, viewMode]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return alerts.filter(a => {
      if (providerFilter !== 'All' && a.provider !== providerFilter) return false;
      if (!q) return true;
      return (
        (a.subject || '').toLowerCase().includes(q) ||
        (a.sender || '').toLowerCase().includes(q) ||
        (a.parsedTid || '').toLowerCase().includes(q) ||
        (a.parsedSenderAccount || '').toLowerCase().includes(q) ||
        (a.bodySnippet || '').toLowerCase().includes(q) ||
        (a.rawText || '').toLowerCase().includes(q) ||
        String(a.parsedAmountPkr || '').includes(q)
      );
    });
  }, [alerts, providerFilter, searchQuery]);

  const unlinkedApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter(app => {
      const needsLink = !app.paymentId || app.paymentStatus !== 'Verified';
      if (!needsLink) return false;
      if (!q) return true;
      return (
        app.fullName.toLowerCase().includes(q) ||
        app.email.toLowerCase().includes(q) ||
        app.referenceCode.toLowerCase().includes(q) ||
        app.phone.toLowerCase().includes(q)
      );
    });
  }, [applications, searchQuery]);

  const pendingScreenshotsCount = useMemo(
    () =>
      payments.filter(
        p => p.status === 'Pending Verification' && isSafeProofSrc(p.proofImageUrl)
      ).length,
    [payments]
  );

  const unmatchedAlertsCount = useMemo(
    () => alerts.filter(a => (a.matchedStatus || 'Unmatched') === 'Unmatched').length,
    [alerts]
  );

  const openInspector = (p: PaymentRecord) => {
    setInspectingPayment(p);
    setInspectTid(p.transactionId || '');
    const matchedApp =
      (p.referenceId && appById.get(p.referenceId)) ||
      (p.referenceCode && appById.get(p.referenceCode.toUpperCase())) ||
      applications.find(
        a =>
          a.email.trim().toLowerCase() === p.payerEmail.trim().toLowerCase() ||
          (p.payerPhone && a.phone.replace(/\D/g, '').endsWith(p.payerPhone.replace(/\D/g, '').slice(-9)))
      );
    setInspectAppId(matchedApp?.id || '');
    setInspectAppSearch('');
    setInspectAlertId(p.matchedAlertId || '');
    setInspectNotes(p.adminNotes || '');
    setInspectSendEmail(true);
  };

  const candidateAlertsForInspector = useMemo(() => {
    if (!inspectingPayment) return [];
    const targetTid = inspectTid.trim().replace(/\s+/g, '').toUpperCase();
    return alerts
      .filter(a => a.matchedStatus === 'Unmatched' || a.id === inspectingPayment.matchedAlertId)
      .sort((a, b) => {
        const aTidMatch = targetTid && a.parsedTidNormalized === targetTid ? 4 : 0;
        const bTidMatch = targetTid && b.parsedTidNormalized === targetTid ? 4 : 0;
        const aAmtMatch = a.parsedAmountPkr === inspectingPayment.amountPkr ? 2 : 0;
        const bAmtMatch = b.parsedAmountPkr === inspectingPayment.amountPkr ? 2 : 0;
        return bTidMatch + bAmtMatch - (aTidMatch + aAmtMatch);
      })
      .slice(0, 12);
  }, [alerts, inspectingPayment, inspectTid]);

  const filteredInspectApplications = useMemo(() => {
    const q = inspectAppSearch.trim().toLowerCase();
    return applications
      .filter(a => {
        if (!q) return true;
        return (
          a.fullName.toLowerCase().includes(q) ||
          a.referenceCode.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [applications, inspectAppSearch]);

  const filteredLinkApplications = useMemo(() => {
    const q = linkAppSearch.trim().toLowerCase();
    return applications
      .filter(a => {
        if (!q) return true;
        return (
          a.fullName.toLowerCase().includes(q) ||
          a.referenceCode.toLowerCase().includes(q) ||
          a.email.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aPending = a.paymentStatus !== 'Verified' ? 1 : 0;
        const bPending = b.paymentStatus !== 'Verified' ? 1 : 0;
        if (bPending !== aPending) return bPending - aPending;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      })
      .slice(0, 50);
  }, [applications, linkAppSearch]);

  const openNotificationLinker = (alert: PaymentAlertRecord) => {
    setLinkingAlert(alert);
    setLinkAppSearch('');
    setLinkTidOverride(alert.parsedTid || '');
    setLinkNotes(
      `Verified against ${alert.provider} notification (${alert.subject || alert.sender || 'Webhook'}).`
    );
    setLinkVerifyNow(true);
    setLinkSendEmail(true);
    const senderDigits = (alert.parsedSenderAccount || '').replace(/\D/g, '').slice(-9);
    const suggested = applications.find(
      a =>
        (senderDigits && a.phone.replace(/\D/g, '').endsWith(senderDigits)) ||
        (alert.parsedTidNormalized &&
          a.paymentTransactionId &&
          a.paymentTransactionId.replace(/\s+/g, '').toUpperCase() === alert.parsedTidNormalized)
    );
    setLinkTargetAppId(suggested?.id || unlinkedApplications[0]?.id || applications[0]?.id || '');
  };

  const handleInspectDecision = async (decision: 'Verified' | 'Rejected') => {
    if (!inspectingPayment) return;
    setInspectSubmitting(true);
    try {
      const res = await authFetch(`/api/admin/payments/${inspectingPayment.id}/decision`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: decision,
          adminNotes: inspectNotes,
          sendReceiptEmail: decision === 'Verified' ? inspectSendEmail : false,
          applicationId: inspectAppId || undefined,
          transactionId: inspectTid.trim() || undefined,
          alertId: inspectAlertId || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update verification decision.');
      addToast(
        decision === 'Verified'
          ? `Screenshot verified${data.payment?.referenceCode ? ` & linked to ${data.payment.referenceCode}` : ''}${data.emailSent ? ' · Receipt emailed' : ''}!`
          : `Payment ${inspectingPayment.invoiceNumber} marked as Rejected.`,
        decision === 'Verified' ? 'success' : 'info'
      );
      setInspectingPayment(null);
      await onRefresh();
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Verification action failed.', 'error');
    } finally {
      setInspectSubmitting(false);
    }
  };

  const handleLinkNotificationToApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingAlert || !linkTargetAppId) return;
    setLinkSubmitting(true);
    try {
      const res = await authFetch('/api/admin/payments/link-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alertId: linkingAlert.id,
          applicationId: linkTargetAppId,
          transactionId: linkTidOverride.trim() || undefined,
          adminNotes: linkNotes.trim() || undefined,
          verify: linkVerifyNow,
          sendReceiptEmail: linkVerifyNow ? linkSendEmail : false
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to link notification to user application.');
      addToast(
        `Notification linked to ${data.application?.referenceCode || 'application'}${linkVerifyNow ? ' & verified' : ''}${data.emailSent ? ' · Receipt emailed' : ''}!`,
        'success'
      );
      setLinkingAlert(null);
      await onRefresh();
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Could not link notification to application.', 'error');
    } finally {
      setLinkSubmitting(false);
    }
  };

  const handleQuickLinkPaymentToApp = async (payment: PaymentRecord) => {
    openInspector(payment);
  };

  return (
    <div className="space-y-5">
      {/* Module Controls Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif font-bold text-lg text-slate-900">
              Incoming Notifications, Screenshot Verification &amp; Application Linker
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {pendingScreenshotsCount} screenshot(s) awaiting manual review · {unmatchedAlertsCount} unmatched incoming notification(s) · {unlinkedApplications.length} application(s) awaiting payment clearance
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperOrAdmin && (
              <button
                type="button"
                onClick={onOpenTestEmailModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5 text-amber-300" />
                <span>Simulate / Paste Notification</span>
              </button>
            )}
          </div>
        </div>

        {/* Segmented Filter Tabs + Search */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unified Workspace
            </button>
            <button
              type="button"
              onClick={() => setViewMode('screenshots')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'screenshots' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Screenshots ({payments.filter(p => isSafeProofSrc(p.proofImageUrl)).length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('notifications')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'notifications' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Notifications Only ({alerts.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('unlinked')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'unlinked' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unlinked Applications ({unlinkedApplications.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 flex-1 xl:max-w-xl justify-end">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search name, NXG-M ref, TID, email, PKR..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            <select
              value={providerFilter}
              onChange={e => setProviderFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
            >
              <option value="All">All Providers</option>
              <option value="Easypaisa">Easypaisa</option>
              <option value="JazzCash">JazzCash</option>
              <option value="Raast">Raast / NayaPay / SadaPay</option>
              <option value="Bank">Bank Transfer</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Split Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Screenshot Proof Queue or Unlinked Applications */}
        {viewMode !== 'notifications' && (
          <div className={`${viewMode === 'screenshots' || viewMode === 'unlinked' ? 'lg:col-span-12' : 'lg:col-span-6'} bg-white rounded-2xl border border-slate-200 overflow-hidden`}>
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-indigo-900" />
                <h3 className="font-serif font-bold text-sm text-slate-900">
                  {viewMode === 'unlinked'
                    ? 'Applications Awaiting Payment Verification'
                    : 'Transaction Screenshot & Proof Review Queue'}
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {viewMode === 'unlinked' ? unlinkedApplications.length : screenshotQueue.length} item(s)
              </span>
            </div>

            {viewMode === 'unlinked' ? (
              <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
                {unlinkedApplications.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    All membership applications are currently linked and verified.
                  </div>
                ) : (
                  unlinkedApplications.map(app => {
                    const existingPay = app.paymentId
                      ? payments.find(p => p.id === app.paymentId)
                      : payments.find(p => p.referenceCode === app.referenceCode);
                    return (
                      <div key={app.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs text-slate-500 font-mono">
                            <span className="font-bold text-indigo-950">{app.referenceCode}</span>
                            {' · '}
                            <span>{app.membershipTier}</span>
                            {' · '}
                            <span>{app.status}</span>
                          </div>
                          <p className="text-sm font-bold text-slate-900 truncate">{app.fullName}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {app.email} · {app.phone} · {app.city}
                          </p>
                          {app.paymentInvoiceNumber && (
                            <p className="text-[11px] font-mono text-amber-800">
                              Invoice: {app.paymentInvoiceNumber} ({app.paymentStatus || 'Pending'})
                              {app.paymentTransactionId ? ` · TID ${app.paymentTransactionId}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {existingPay && (
                            <button
                              type="button"
                              onClick={() => handleQuickLinkPaymentToApp(existingPay)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
                              <span>Inspect &amp; Verify</span>
                            </button>
                          )}
                          {alerts.some(a => (a.matchedStatus || 'Unmatched') === 'Unmatched') && (
                            <button
                              type="button"
                              onClick={() => {
                                const firstUnmatched = alerts.find(
                                  a => (a.matchedStatus || 'Unmatched') === 'Unmatched'
                                );
                                if (firstUnmatched) {
                                  openNotificationLinker(firstUnmatched);
                                  setLinkTargetAppId(app.id);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Match Notification</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
                {screenshotQueue.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    No pending payment submissions or transaction screenshots found.
                  </div>
                ) : (
                  screenshotQueue.map(p => {
                    const hasProof = isSafeProofSrc(p.proofImageUrl);
                    const linkedApp =
                      (p.referenceId && appById.get(p.referenceId)) ||
                      (p.referenceCode && appById.get(p.referenceCode.toUpperCase()));
                    return (
                      <div key={p.id} className="p-4 flex items-start gap-3.5 hover:bg-slate-50/70 transition-colors">
                        {hasProof ? (
                          <button
                            type="button"
                            onClick={() => setZoomedImageUrl(p.proofImageUrl!)}
                            className="w-16 h-16 rounded-xl border border-slate-200 overflow-hidden bg-slate-100 shrink-0 relative group cursor-pointer"
                            title="Zoom transaction screenshot"
                          >
                            <img
                              src={p.proofImageUrl}
                              alt={`Screenshot for ${p.invoiceNumber}`}
                              className="w-full h-full object-cover"
                            />
                            <span className="inset-0 absolute bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <ZoomIn className="w-4 h-4 text-white" />
                            </span>
                          </button>
                        ) : (
                          <div className="w-16 h-16 rounded-xl border border-dashed border-slate-200 bg-slate-50 shrink-0 flex items-center justify-center text-slate-400">
                            <Clock className="w-5 h-5" />
                          </div>
                        )}

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {p.payerName}
                            </span>
                            <span className="font-bold text-sm text-emerald-800 tabular-nums">
                              PKR {Number(p.amountPkr || 0).toLocaleString()}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-indigo-950">{p.invoiceNumber}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.status}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.channel}</span>
                          </div>

                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                            <span className="font-mono">
                              TID: {p.transactionId || 'Not entered'}
                            </span>
                            <span aria-hidden="true">·</span>
                            {linkedApp ? (
                              <span className="text-indigo-900 font-medium">
                                Linked to {linkedApp.referenceCode} ({linkedApp.fullName})
                              </span>
                            ) : (
                              <span className="text-amber-800 font-medium">
                                Not linked to user application
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1.5">
                            <button
                              type="button"
                              onClick={() => openInspector(p)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
                              <span>{p.status === 'Verified' ? 'Review / Relink App' : 'Verify Screenshot & Link'}</span>
                            </button>

                            {p.status === 'Verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onViewReceipt({
                                    invoiceNumber: p.invoiceNumber,
                                    receiptNumber: p.receiptNumber,
                                    referenceCode: p.referenceCode,
                                    payerName: p.payerName,
                                    payerEmail: p.payerEmail,
                                    payerPhone: p.payerPhone,
                                    payerCity: p.payerCity,
                                    purpose: p.purpose || 'Membership Fee',
                                    amountPkr: p.amountPkr,
                                    channel: p.channel,
                                    transactionId: p.transactionId,
                                    status: p.status,
                                    verificationMethod: p.verificationMethod,
                                    verifiedBy: p.verifiedBy,
                                    verifiedAt: p.verifiedAt,
                                    createdAt: p.createdAt
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Receipt</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* Right Column: Live Incoming Payment Notifications Feed */}
        {viewMode !== 'screenshots' && viewMode !== 'unlinked' && (
          <div className={`${viewMode === 'notifications' ? 'lg:col-span-12' : 'lg:col-span-6'} bg-white rounded-2xl border border-slate-200 overflow-hidden`}>
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-emerald-700" />
                <h3 className="font-serif font-bold text-sm text-slate-900">
                  Incoming Payment Notifications (Easypaisa / Bank Feed)
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {filteredNotifications.length} alert(s)
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
              {filteredNotifications.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400">
                  No incoming payment notifications match your filters yet.
                </div>
              ) : (
                filteredNotifications.map(a => {
                  const isMatched = (a.matchedStatus || 'Unmatched') === 'Matched';
                  return (
                    <div key={a.id} className="p-4 space-y-2 hover:bg-slate-50/70 transition-colors">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900">{a.provider}</span>
                            <span aria-hidden="true">·</span>
                            <span>{new Date(a.emailDate || a.receivedAt).toLocaleString()}</span>
                            <span aria-hidden="true">·</span>
                            <span className={isMatched ? 'text-emerald-700 font-semibold' : 'text-amber-800 font-semibold'}>
                              {isMatched ? `Matched (${a.matchedInvoiceNumber || 'Linked'})` : 'Unmatched'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setReadingAlert(a)}
                            className="text-sm font-bold text-slate-900 hover:text-indigo-900 text-left block truncate max-w-full cursor-pointer"
                          >
                            {a.subject || 'Payment Received Notification'}
                          </button>
                        </div>
                        <span className="font-bold text-sm text-emerald-800 tabular-nums shrink-0">
                          {a.parsedAmountPkr ? `PKR ${a.parsedAmountPkr.toLocaleString()}` : 'Amount N/A'}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-slate-700 flex flex-wrap items-center gap-2">
                        <span>TID: {a.parsedTid || 'Not detected'}</span>
                        {a.parsedSenderAccount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Sender: {a.parsedSenderAccount}</span>
                          </>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {a.rawText || a.bodySnippet}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setReadingAlert(a)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Read Full Email</span>
                        </button>

                        {!isMatched && (
                          <>
                            <button
                              type="button"
                              onClick={() => openNotificationLinker(a)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                              <span>Link to Application</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenLogFromAlert(a)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Log Manual</span>
                            </button>
                          </>
                        )}

                        {isSuperOrAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteAlert(a)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer ml-auto"
                            title="Delete Notification"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* SIDE-BY-SIDE SCREENSHOT VERIFICATION & APPLICATION LINKER MODAL */}
      {inspectingPayment && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !inspectSubmitting && setInspectingPayment(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl my-6 space-y-5 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-serif font-bold text-lg text-slate-900">
                  Verify Transaction Screenshot &amp; Link User Application
                </h3>
                <p className="text-slate-500 mt-0.5">
                  {inspectingPayment.invoiceNumber} · {inspectingPayment.payerName} · PKR {inspectingPayment.amountPkr.toLocaleString()} · {inspectingPayment.channel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !inspectSubmitting && setInspectingPayment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Screenshot Preview */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 uppercase tracking-wider text-[10.5px]">
                    Submitted Payment Screenshot
                  </span>
                  {isSafeProofSrc(inspectingPayment.proofImageUrl) && (
                    <button
                      type="button"
                      onClick={() => setZoomedImageUrl(inspectingPayment.proofImageUrl!)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>Full Zoom</span>
                    </button>
                  )}
                </div>

                {isSafeProofSrc(inspectingPayment.proofImageUrl) ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-950 p-2 flex items-center justify-center min-h-[280px] max-h-[420px]">
                    <img
                      src={inspectingPayment.proofImageUrl}
                      alt="Submitted payment screenshot"
                      className="max-h-[400px] w-full object-contain rounded-xl"
                    />
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-slate-500 space-y-2 min-h-[260px] flex flex-col items-center justify-center">
                    <ImageIcon className="w-8 h-8 text-slate-300" />
                    <p className="font-semibold text-slate-700">No screenshot uploaded</p>
                    <p className="text-[11px] max-w-xs">
                      You can still verify the TID against incoming payment notifications and link this record to a user application.
                    </p>
                  </div>
                )}

                {inspectingPayment.payerNote && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
                    <strong className="text-slate-900">Applicant Note:</strong> {inspectingPayment.payerNote}
                  </div>
                )}
              </div>

              {/* Right: TID, Cross-Matched Notification, Application Linker */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Transaction ID (TID) — Edit if typo on form
                    </label>
                    <input
                      type="text"
                      value={inspectTid}
                      onChange={e => setInspectTid(e.target.value)}
                      placeholder="Read TID from screenshot..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Cross-Match Incoming Notification (Optional)
                    </label>
                    <select
                      value={inspectAlertId}
                      onChange={e => {
                        const chosenId = e.target.value;
                        setInspectAlertId(chosenId);
                        const chosen = alerts.find(a => a.id === chosenId);
                        if (chosen?.parsedTid && !inspectTid.trim()) {
                          setInspectTid(chosen.parsedTid);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                    >
                      <option value="">None selected</option>
                      {candidateAlertsForInspector.map(a => (
                        <option key={a.id} value={a.id}>
                          {a.provider} · PKR {a.parsedAmountPkr?.toLocaleString() || '?'} · TID {a.parsedTid || 'N/A'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* User Application Linker */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-bold text-slate-900">
                      Link to User Membership Application
                    </label>
                    {inspectAppId && (
                      <button
                        type="button"
                        onClick={() => setInspectAppId('')}
                        className="text-[11px] text-rose-700 hover:underline cursor-pointer"
                      >
                        Clear Link
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={inspectAppSearch}
                    onChange={e => setInspectAppSearch(e.target.value)}
                    placeholder="Filter applications by name, NXG-M code, email, phone..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />

                  <select
                    value={inspectAppId}
                    onChange={e => setInspectAppId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium"
                  >
                    <option value="">Keep standalone / Select a Membership Application...</option>
                    {filteredInspectApplications.map(app => (
                      <option key={app.id} value={app.id}>
                        {app.referenceCode} — {app.fullName} ({app.email}) · {app.paymentStatus || 'No Payment'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Verification / Rejection Note
                  </label>
                  <textarea
                    rows={2}
                    value={inspectNotes}
                    onChange={e => setInspectNotes(e.target.value)}
                    placeholder="e.g. Screenshot TID matches Easypaisa Till 992191268 receipt..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 font-medium">
                  <input
                    type="checkbox"
                    checked={inspectSendEmail}
                    onChange={e => setInspectSendEmail(e.target.checked)}
                  />
                  <span>Automatically email Official Paid Receipt to {inspectingPayment.payerEmail} upon verification</span>
                </label>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={inspectSubmitting}
                    onClick={() => handleInspectDecision('Rejected')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Reject Proof</span>
                  </button>
                  <button
                    type="button"
                    disabled={inspectSubmitting}
                    onClick={() => handleInspectDecision('Verified')}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{inspectSubmitting ? 'Saving...' : 'Verify Screenshot & Link'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LINK INCOMING NOTIFICATION DIRECTLY TO USER APPLICATION MODAL */}
      {linkingAlert && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !linkSubmitting && setLinkingAlert(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl my-8 space-y-4 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-serif font-bold text-lg text-slate-900">
                  Link Notification to User Application
                </h3>
                <p className="text-slate-500 mt-0.5">
                  Attach this incoming {linkingAlert.provider} alert directly to a membership dossier.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !linkSubmitting && setLinkingAlert(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-950">{linkingAlert.provider} Notification</span>
                <strong className="text-emerald-800 text-sm tabular-nums">
                  {linkingAlert.parsedAmountPkr ? `PKR ${linkingAlert.parsedAmountPkr.toLocaleString()}` : 'Amount N/A'}
                </strong>
              </div>
              <p className="font-mono text-slate-800">
                TID: {linkingAlert.parsedTid || 'Not detected'} {linkingAlert.parsedSenderAccount ? `· Sender: ${linkingAlert.parsedSenderAccount}` : ''}
              </p>
              <p className="text-slate-500 truncate">{linkingAlert.subject}</p>
            </div>

            <form onSubmit={handleLinkNotificationToApp} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Search &amp; Select User Application *
                </label>
                <input
                  type="text"
                  value={linkAppSearch}
                  onChange={e => setLinkAppSearch(e.target.value)}
                  placeholder="Type applicant name, NXG-M ref, email, phone..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 mb-2"
                />
                <select
                  required
                  value={linkTargetAppId}
                  onChange={e => setLinkTargetAppId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium"
                >
                  <option value="">Choose an application...</option>
                  {filteredLinkApplications.map(app => (
                    <option key={app.id} value={app.id}>
                      {app.referenceCode} — {app.fullName} ({app.city}) · {app.paymentStatus || 'No Payment'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Transaction ID (TID)
                </label>
                <input
                  type="text"
                  value={linkTidOverride}
                  onChange={e => setLinkTidOverride(e.target.value)}
                  placeholder="Optional override or confirm parsed TID"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Secretariat Note
                </label>
                <textarea
                  rows={2}
                  value={linkNotes}
                  onChange={e => setLinkNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={linkVerifyNow}
                    onChange={e => setLinkVerifyNow(e.target.checked)}
                  />
                  <span>Mark application payment as Verified &amp; issue Official Receipt Number</span>
                </label>
                {linkVerifyNow && (
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-emerald-900">
                    <input
                      type="checkbox"
                      checked={linkSendEmail}
                      onChange={e => setLinkSendEmail(e.target.checked)}
                    />
                    <span>Send Official Paid Receipt email to the applicant immediately</span>
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={linkSubmitting}
                  onClick={() => setLinkingAlert(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={linkSubmitting || !linkTargetAppId}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {linkSubmitting ? 'Linking...' : linkVerifyNow ? 'Link & Verify Payment' : 'Link to Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL NOTIFICATION EMAIL READER MODAL */}
      {readingAlert && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setReadingAlert(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 shadow-2xl my-8 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">
                  {readingAlert.provider} · {readingAlert.matchedStatus || 'Unmatched'} · {new Date(readingAlert.emailDate || readingAlert.receivedAt).toLocaleString()}
                </p>
                <h3 className="font-serif font-bold text-lg text-slate-900 mt-0.5">
                  {readingAlert.subject || 'Fetched Payment Notification'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  From: <strong className="text-slate-800">{readingAlert.sender || 'Unknown'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReadingAlert(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
              <div>
                <span className="text-slate-500 block text-[10.5px]">Amount</span>
                <strong className="text-emerald-800 text-sm tabular-nums">
                  {readingAlert.parsedAmountPkr ? `PKR ${readingAlert.parsedAmountPkr.toLocaleString()}` : 'Not detected'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10.5px]">Transaction ID</span>
                <strong className="font-mono text-indigo-950">{readingAlert.parsedTid || 'Not detected'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10.5px]">Sender A/C</span>
                <strong className="font-mono text-slate-800">{readingAlert.parsedSenderAccount || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[10.5px]">Matched Invoice</span>
                <strong className="font-mono text-slate-800">{readingAlert.matchedInvoiceNumber || 'Unlinked'}</strong>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1.5">
                Complete Notification Body
              </label>
              <pre className="bg-slate-950 text-slate-100 rounded-2xl p-4 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto border border-slate-800">
                {readingAlert.rawText || readingAlert.bodySnippet || 'No text body available.'}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {(readingAlert.matchedStatus || 'Unmatched') === 'Unmatched' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = readingAlert;
                    setReadingAlert(null);
                    openNotificationLinker(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                  <span>Link to User Application</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setReadingAlert(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL ZOOM SCREENSHOT MODAL */}
      {zoomedImageUrl && isSafeProofSrc(zoomedImageUrl) && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-4 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2">
              <span className="font-serif font-bold text-sm text-slate-900 flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-emerald-600" /> Transaction Screenshot Proof
              </span>
              <button
                type="button"
                onClick={() => setZoomedImageUrl(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={zoomedImageUrl}
              alt="Zoomed Payment Screenshot"
              className="w-full max-h-[80vh] object-contain rounded-2xl border border-slate-200 bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
