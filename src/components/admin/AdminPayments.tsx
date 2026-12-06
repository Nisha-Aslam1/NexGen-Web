import React, { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  Download,
  Plus,
  Mail,
  Receipt,
  Eye,
  Trash2,
  RefreshCw,
  Copy,
  Check,
  KeyRound,
  Webhook,
  Sliders,
  Sparkles,
  Link2,
  Image as ImageIcon,
  ShieldCheck,
  AlertCircle,
  Terminal,
  QrCode,
  Bell,
  Upload
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  buildPrefilledMerchantQrPayload,
  buildRaastP2PQrPayload,
  decodeQrFromImageFile,
  generateBrandedNayaPayQrDataUrl,
  generateQrDataUrl,
  isValidPakistaniIban,
  isValidRaastOrEmvQrPayload
} from '../../lib/merchantQr.ts';
import {
  AdminPaymentApplicationSummary,
  PaymentAlertRecord,
  PaymentGatewayConfig,
  PaymentRecord,
  PaymentStatus
} from '../../types.ts';
import { PaymentReceiptModal, PrintablePaymentReceiptData } from '../shared/PaymentReceiptModal.tsx';
import { PaymentNotificationsModule } from './PaymentNotificationsModule.tsx';

type PaymentsSubTab = 'ledger' | 'notifications' | 'alerts' | 'setup';

export const AdminPayments: React.FC = () => {
  const { addToast, currentUser, triggerRealtimeSync } = useApp();
  const isSuperOrAdmin = currentUser?.role === 'SUPER_ADMIN' || currentUser?.role === 'ADMIN';

  const [subTab, setSubTab] = useState<PaymentsSubTab>('ledger');
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [alerts, setAlerts] = useState<PaymentAlertRecord[]>([]);
  const [applications, setApplications] = useState<AdminPaymentApplicationSummary[]>([]);
  const [config, setConfig] = useState<PaymentGatewayConfig | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [alertSearch, setAlertSearch] = useState('');
  const [alertProviderFilter, setAlertProviderFilter] = useState<string>('All');
  const [alertMatchFilter, setAlertMatchFilter] = useState<string>('All');

  // Interactive Modals
  const [receiptModalData, setReceiptModalData] = useState<PrintablePaymentReceiptData | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [viewingAlert, setViewingAlert] = useState<PaymentAlertRecord | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    payment: PaymentRecord;
    decision: 'Verified' | 'Rejected';
    notes: string;
    sendReceiptEmail: boolean;
  } | null>(null);
  const [savingDecision, setSavingDecision] = useState(false);

  // Manual Payment Modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    payerName: '',
    payerEmail: '',
    payerPhone: '',
    payerCity: 'Sialkot',
    sourceType: 'membership' as 'membership' | 'donation' | 'other',
    purpose: 'Official Council Membership Fee',
    amountPkr: 2000,
    channel: 'Easypaisa Merchant QR',
    transactionId: '',
    referenceCode: '',
    status: 'Verified' as PaymentStatus,
    adminNotes: '',
    alertId: ''
  });
  const [savingManual, setSavingManual] = useState(false);

  // Match Alert Modal
  const [matchingAlert, setMatchingAlert] = useState<PaymentAlertRecord | null>(null);
  const [selectedMatchPaymentId, setSelectedMatchPaymentId] = useState('');
  const [matchingBusy, setMatchingBusy] = useState(false);

  // Test Email Parser Modal
  const [showTestEmailModal, setShowTestEmailModal] = useState(false);
  const [testEmailForm, setTestEmailForm] = useState({
    sender: 'alerts@easypaisa.com.pk',
    subject: 'Easypaisa Payment Received Alert',
    text: 'Dear Merchant, you have received PKR 2,000.00 via QR Till 992191268. Transaction ID (TID): 45892019482. Sender: 03001234567.'
  });
  const [testingEmail, setTestingEmail] = useState(false);

  // Setup & Config States
  const [showSecret, setShowSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'url' | 'secret' | 'script' | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [pingingWebhook, setPingingWebhook] = useState(false);
  const [prefilledQrPreview, setPrefilledQrPreview] = useState<string>('');
  const [nayapayQrPreview, setNayapayQrPreview] = useState<string>('');
  const [decodingNayapayQr, setDecodingNayapayQr] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/payments');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load payment records.');
      setPayments(Array.isArray(data.payments) ? data.payments : []);
      setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
      setApplications(Array.isArray(data.applications) ? data.applications : []);
      setConfig(data.config || null);
    } catch (err: any) {
      addToast(err.message || 'Could not load payments dashboard.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!config) return;
    let active = true;
    const payload = buildPrefilledMerchantQrPayload({
      amountPkr: config.membershipFeePkr || 2000,
      merchantTillNumber: config.merchantTillNumber || '992191268',
      merchantTitle: config.merchantAccountTitle || 'NexGen Council'
    });
    generateQrDataUrl(payload, 360)
      .then(url => {
        if (active) setPrefilledQrPreview(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [config?.membershipFeePkr, config?.merchantTillNumber]);

  const effectiveNayaPayPayload = useMemo(() => {
    if (!config) return '';
    if (isValidRaastOrEmvQrPayload(config.nayapayQrPayload)) {
      return (config.nayapayQrPayload || '').trim();
    }
    if (isValidPakistaniIban(config.nayapayIban)) {
      try {
        return buildRaastP2PQrPayload(config.nayapayIban || '');
      } catch {
        return '';
      }
    }
    return '';
  }, [config?.nayapayQrPayload, config?.nayapayIban]);

  useEffect(() => {
    if (!config || !effectiveNayaPayPayload) {
      setNayapayQrPreview('');
      return;
    }
    let active = true;
    generateBrandedNayaPayQrDataUrl({
      payload: effectiveNayaPayPayload,
      accountName: config.nayapayTitle || 'Minahil Imran',
      nayapayId: config.nayapayId || 'minahil2610@nayapay'
    })
      .then(url => {
        if (active) setNayapayQrPreview(url);
      })
      .catch(() => {
        if (active) setNayapayQrPreview('');
      });
    return () => {
      active = false;
    };
  }, [effectiveNayaPayPayload, config?.nayapayTitle, config?.nayapayId]);

  const handleNayaPayScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !config) return;

    setDecodingNayapayQr(true);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        addToast('Could not detect a QR code in this image. Please upload a clearer NayaPay QR screenshot.', 'error');
        return;
      }
      if (!isValidRaastOrEmvQrPayload(decoded)) {
        addToast('QR found, but it is not a valid SBP Raast / NayaPay payment QR payload.', 'error');
        return;
      }

      // Extract 24-char PK IBAN from Raast P2P Tag 04 if present
      let extractedIban = config.nayapayIban || '';
      const ibanMatch = decoded.match(/0424(PK\d{2}[A-Z0-9]{20})/);
      if (ibanMatch && isValidPakistaniIban(ibanMatch[1])) {
        extractedIban = ibanMatch[1];
      }

      setConfig({
        ...config,
        nayapayQrPayload: decoded,
        nayapayIban: extractedIban
      });
      addToast('Real NayaPay/Raast QR extracted! Click "Save Payment Gateway Settings" to publish it live.', 'success');
    } catch {
      addToast('Failed to read the uploaded QR image.', 'error');
    } finally {
      setDecodingNayapayQr(false);
    }
  };

  const webhookUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://your-domain.com/api/payments/email-webhook';
    return `${window.location.origin}/api/payments/email-webhook`;
  }, []);

  const generatedAppsScript = useMemo(() => {
    const secret = config?.webhookSecret || 'YOUR_WEBHOOK_SECRET';
    return `/**
 * NexGen Council — 24/7 Payment Email Verification Webhook (Google Apps Script)
 * ---------------------------------------------------------------------------
 * 1. Go to https://script.google.com  ->  New Project
 * 2. Paste this entire code into Code.gs and click Save
 * 3. Run "authorizeAndTestWebhook" once to grant Gmail permissions
 * 4. Click Triggers (clock icon on left) -> Add Trigger:
 *    - Function: forwardNewPaymentAlerts
 *    - Event source: Time-driven -> Minutes timer -> Every minute
 */

const WEBHOOK_URL = "${webhookUrl}";
const WEBHOOK_SECRET = "${secret}";

function forwardNewPaymentAlerts() {
  const props = PropertiesService.getScriptProperties();
  // Search recent payment notification emails (last 7 days, excluding NexGen outbound receipts)
  const query = 'newer_than:7d (easypaisa OR telenorbank OR "992191268" OR jazzcash OR raast OR "transaction id" OR "trx id" OR "tid" OR "payment received" OR "funds received" OR "amount received" OR nayapay OR sadapay OR meezan OR hbl OR ubl OR mcb) -subject:"Official Payment Receipt"';
  const threads = GmailApp.search(query, 0, 40);

  for (let i = 0; i < threads.length; i++) {
    const messages = threads[i].getMessages();
    for (let j = 0; j < messages.length; j++) {
      const msg = messages[j];
      const msgId = msg.getId();
      const processedKey = "nx_pay_" + msgId;

      if (props.getProperty(processedKey)) {
        continue; // Already synced
      }

      const payload = {
        messageId: msgId,
        from: msg.getFrom(),
        subject: msg.getSubject(),
        date: msg.getDate().toISOString(),
        text: msg.getPlainBody(),
        html: msg.getBody()
      };

      try {
        const res = UrlFetchApp.fetch(WEBHOOK_URL, {
          method: "post",
          contentType: "application/json",
          headers: {
            "x-webhook-secret": WEBHOOK_SECRET
          },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });

        const code = res.getResponseCode();
        if (code >= 200 && code < 300) {
          props.setProperty(processedKey, new Date().toISOString());
        } else {
          Logger.log("Webhook error (" + code + "): " + res.getContentText());
        }
      } catch (err) {
        Logger.log("Network error forwarding email " + msgId + ": " + err);
      }
    }
  }
}

function authorizeAndTestWebhook() {
  const res = UrlFetchApp.fetch(WEBHOOK_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "x-webhook-secret": WEBHOOK_SECRET },
    payload: JSON.stringify({ ping: true }),
    muteHttpExceptions: true
  });
  Logger.log("Ping response (" + res.getResponseCode() + "): " + res.getContentText());
  forwardNewPaymentAlerts();
}`;
  }, [webhookUrl, config?.webhookSecret]);

  const handleCopy = (kind: 'url' | 'secret' | 'script', value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(kind);
    addToast(`${label} copied to clipboard!`, 'success');
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSavingConfig(true);
    try {
      const res = await authFetch('/api/admin/payments/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      setConfig(data.config);
      addToast('Payment gateway & fee configuration saved!', 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not update payment settings.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRegenerateSecret = async () => {
    if (!window.confirm('Regenerate webhook security secret? Any external automation using the old secret will need updating.')) {
      return;
    }
    setSavingConfig(true);
    try {
      const res = await authFetch('/api/admin/payments/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerateSecret: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate secret.');
      setConfig(data.config);
      setShowSecret(true);
      addToast('New webhook security secret generated!', 'info');
    } catch (err: any) {
      addToast(err.message || 'Could not regenerate secret.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestPing = async () => {
    if (!config?.webhookSecret) return;
    setPingingWebhook(true);
    try {
      const res = await fetch('/api/payments/email-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': config.webhookSecret
        },
        body: JSON.stringify({ ping: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ping failed');
      addToast(data.message || 'Webhook endpoint verified & online!', 'success');
      loadData();
    } catch (err: any) {
      addToast(err.message || 'Webhook ping failed.', 'error');
    } finally {
      setPingingWebhook(false);
    }
  };

  const handleSubmitDecision = async () => {
    if (!decisionTarget) return;
    setSavingDecision(true);
    try {
      const res = await authFetch(`/api/admin/payments/${decisionTarget.payment.id}/decision`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: decisionTarget.decision,
          adminNotes: decisionTarget.notes,
          sendReceiptEmail: decisionTarget.sendReceiptEmail
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update payment status.');
      setPayments(prev => prev.map(p => (p.id === data.payment.id ? data.payment : p)));
      addToast(
        decisionTarget.decision === 'Verified'
          ? `Payment ${data.payment.invoiceNumber} verified!${data.emailSent ? ' Official receipt emailed.' : ''}`
          : `Payment ${data.payment.invoiceNumber} marked as Rejected.`,
        'success'
      );
      setDecisionTarget(null);
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Error updating decision.', 'error');
    } finally {
      setSavingDecision(false);
    }
  };

  const handleSendReceiptEmail = async (payment: PaymentRecord) => {
    try {
      const res = await authFetch(`/api/admin/payments/${payment.id}/send-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send receipt email.');
      setPayments(prev => prev.map(p => (p.id === data.payment.id ? data.payment : p)));
      addToast(`Official receipt sent to ${payment.payerEmail}!`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Email dispatch failed.', 'error');
    }
  };

  const handleCreateManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingManual(true);
    try {
      const res = await authFetch('/api/admin/payments/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(manualForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record manual payment.');
      setPayments(prev => [data, ...prev]);
      setShowManualModal(false);
      setManualForm({
        payerName: '',
        payerEmail: '',
        payerPhone: '',
        payerCity: 'Sialkot',
        sourceType: 'membership',
        purpose: 'Official Council Membership Fee',
        amountPkr: config?.membershipFeePkr || 2000,
        channel: 'Easypaisa Merchant QR',
        transactionId: '',
        referenceCode: '',
        status: 'Verified',
        adminNotes: '',
        alertId: ''
      });
      addToast(`Recorded invoice ${data.invoiceNumber}!`, 'success');
      if (manualForm.alertId) {
        await loadData();
      }
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Could not record payment.', 'error');
    } finally {
      setSavingManual(false);
    }
  };

  const handleIngestTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestingEmail(true);
    try {
      const res = await authFetch('/api/admin/payments/ingest-test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(testEmailForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test parse failed.');
      addToast(
        data.matched
          ? `Matched & auto-verified invoice ${data.matchedInvoice}!`
          : `Parsed ${data.parsed.provider} alert (PKR ${data.parsed.amountPkr || '?'} | TID ${data.parsed.tid || '?'}) — added to alerts feed.`,
        'success'
      );
      setShowTestEmailModal(false);
      await loadData();
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Failed to parse test email.', 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleMatchAlert = async () => {
    if (!matchingAlert || !selectedMatchPaymentId) return;
    setMatchingBusy(true);
    try {
      const res = await authFetch(`/api/admin/payments/alerts/${matchingAlert.id}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: selectedMatchPaymentId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Match failed.');
      addToast(`Verified invoice ${data.payment.invoiceNumber} from alert!`, 'success');
      setMatchingAlert(null);
      setSelectedMatchPaymentId('');
      await loadData();
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Could not match alert.', 'error');
    } finally {
      setMatchingBusy(false);
    }
  };

  const handleDeletePayment = async (p: PaymentRecord) => {
    if (!window.confirm(`Delete payment record ${p.invoiceNumber} (${p.payerName})?`)) return;
    try {
      const res = await authFetch(`/api/admin/payments/${p.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setPayments(prev => prev.filter(item => item.id !== p.id));
      addToast('Payment record deleted.', 'info');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Delete failed.', 'error');
    }
  };

  const handleDeleteAlert = async (a: PaymentAlertRecord) => {
    try {
      const res = await authFetch(`/api/admin/payments/alerts/${a.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setAlerts(prev => prev.filter(item => item.id !== a.id));
      addToast('Email alert removed.', 'info');
    } catch (err: any) {
      addToast(err.message || 'Could not delete alert.', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await authFetch('/api/admin/payments/export/csv');
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexgen-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      addToast('Payments ledger CSV downloaded.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Failed to export CSV.', 'error');
    }
  };

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter(p => {
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (sourceFilter !== 'All' && p.sourceType !== sourceFilter) return false;
      if (!q) return true;
      return (
        p.invoiceNumber.toLowerCase().includes(q) ||
        (p.receiptNumber && p.receiptNumber.toLowerCase().includes(q)) ||
        (p.referenceCode && p.referenceCode.toLowerCase().includes(q)) ||
        p.payerName.toLowerCase().includes(q) ||
        p.payerEmail.toLowerCase().includes(q) ||
        (p.transactionId && p.transactionId.toLowerCase().includes(q))
      );
    });
  }, [payments, search, statusFilter, sourceFilter]);

  const filteredAlerts = useMemo(() => {
    const q = alertSearch.trim().toLowerCase();
    return alerts.filter(a => {
      if (alertProviderFilter !== 'All' && a.provider !== alertProviderFilter) return false;
      if (alertMatchFilter !== 'All' && (a.matchedStatus || 'Unmatched') !== alertMatchFilter) return false;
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
  }, [alerts, alertSearch, alertProviderFilter, alertMatchFilter]);

  const openLogPaymentFromAlert = (a: PaymentAlertRecord) => {
    setManualForm({
      payerName: '',
      payerEmail: '',
      payerPhone: a.parsedSenderAccount || '',
      payerCity: 'Sialkot',
      sourceType: 'membership',
      purpose: 'Official Council Membership Fee',
      amountPkr: a.parsedAmountPkr || config?.membershipFeePkr || 2000,
      channel:
        a.provider === 'Easypaisa'
          ? 'Easypaisa Merchant QR'
          : a.provider === 'JazzCash'
          ? 'JazzCash'
          : 'Raast / Bank Transfer',
      transactionId: a.parsedTid || '',
      referenceCode: '',
      status: 'Verified',
      adminNotes: `Recorded from ${a.provider} email alert (${a.subject || a.sender || 'Webhook'}).`,
      alertId: a.id
    });
    setViewingAlert(null);
    setShowManualModal(true);
  };

  const stats = useMemo(() => {
    const verifiedList = payments.filter(p => p.status === 'Verified');
    const pendingList = payments.filter(p => p.status === 'Pending Verification');
    const unmatchedAlerts = alerts.filter(a => (a.matchedStatus || 'Unmatched') === 'Unmatched');
    const easypaisaAlerts = alerts.filter(a => a.provider === 'Easypaisa').length;
    const pendingScreenshots = pendingList.filter(p => Boolean(p.proofImageUrl)).length;
    return {
      totalCollected: verifiedList.reduce((acc, p) => acc + (Number(p.amountPkr) || 0), 0),
      verifiedCount: verifiedList.length,
      pendingCount: pendingList.length,
      unmatchedAlertsCount: unmatchedAlerts.length,
      easypaisaAlertsCount: easypaisaAlerts,
      pendingScreenshotsCount: pendingScreenshots
    };
  }, [payments, alerts]);

  const pendingPaymentsList = useMemo(
    () => payments.filter(p => p.status === 'Pending Verification' || p.status === 'Awaiting Payment'),
    [payments]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Payments, Invoices &amp; 24/7 Email Verification
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify Easypaisa Merchant QR &amp; JazzCash payments via automated Gmail Alerts Webhook or manual secretariat review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setManualForm({
                payerName: '',
                payerEmail: '',
                payerPhone: '',
                payerCity: 'Sialkot',
                sourceType: 'membership',
                purpose: 'Official Council Membership Fee',
                amountPkr: config?.membershipFeePkr || 2000,
                channel: 'Easypaisa Merchant QR',
                transactionId: '',
                referenceCode: '',
                status: 'Verified',
                adminNotes: '',
                alertId: ''
              });
              setShowManualModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Manual Payment</span>
          </button>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Verified Revenue</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            PKR {stats.totalCollected.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">{stats.verifiedCount} verified receipt(s)</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Review</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.pendingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Awaiting alert or manual approval</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">Captured Email Alerts</span>
            <Mail className="w-4 h-4 text-indigo-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{alerts.length}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{stats.unmatchedAlertsCount} unmatched alert(s)</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Membership Fee</span>
            <Webhook className="w-4 h-4 text-slate-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {config?.membershipFeeEnabled ? `PKR ${(config.membershipFeePkr || 2000).toLocaleString()}` : 'Disabled'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            {config?.lastWebhookPingAt
              ? `Last sync: ${new Date(config.lastWebhookPingAt).toLocaleString()}`
              : 'Auto-verification endpoint active'}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1">
        <button
          type="button"
          onClick={() => setSubTab('ledger')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            subTab === 'ledger'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          <span>Payment Records &amp; Approvals</span>
          {stats.pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
              {stats.pendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('notifications')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            subTab === 'notifications'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>Notifications &amp; Screenshot Verify</span>
          {stats.pendingScreenshotsCount + stats.unmatchedAlertsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-bold">
              {stats.pendingScreenshotsCount + stats.unmatchedAlertsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('alerts')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            subTab === 'alerts'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Mail className="w-3.5 h-3.5" />
          <span>Fetched Payment Emails ({alerts.length})</span>
          {stats.unmatchedAlertsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
              {stats.unmatchedAlertsCount} new
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('setup')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            subTab === 'setup'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>24/7 Apps Script &amp; QR Setup</span>
        </button>
      </div>

      {/* NEW MODULE: INCOMING NOTIFICATIONS, SCREENSHOT VERIFICATION & APPLICATION LINKER */}
      {subTab === 'notifications' && (
        <PaymentNotificationsModule
          payments={payments}
          alerts={alerts}
          applications={applications}
          isSuperOrAdmin={isSuperOrAdmin}
          onRefresh={loadData}
          onOpenTestEmailModal={() => setShowTestEmailModal(true)}
          onOpenLogFromAlert={openLogPaymentFromAlert}
          onViewReceipt={receipt => setReceiptModalData(receipt)}
          onDeleteAlert={handleDeleteAlert}
        />
      )}

      {/* TAB 1: PAYMENT RECORDS & MANUAL APPROVAL */}
      {subTab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-3">
            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search invoice #, receipt #, TID, name, email..."
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Statuses ({payments.length})</option>
                <option value="Pending Verification">Pending Verification ({stats.pendingCount})</option>
                <option value="Verified">Verified ({stats.verifiedCount})</option>
                <option value="Awaiting Payment">Awaiting Payment</option>
                <option value="Rejected">Rejected</option>
              </select>

              <select
                value={sourceFilter}
                onChange={e => setSourceFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Payment Sources</option>
                <option value="membership">Membership Fees</option>
                <option value="donation">Donations</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Invoice / Receipt</th>
                    <th className="py-3 px-4 font-semibold">Payer &amp; Purpose</th>
                    <th className="py-3 px-4 font-semibold">Amount &amp; Channel</th>
                    <th className="py-3 px-4 font-semibold">TID / Proof</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        Loading payment records...
                      </td>
                    </tr>
                  ) : filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        No payment invoices found matching your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-mono font-bold text-indigo-950 block">{p.invoiceNumber}</span>
                          {p.receiptNumber && (
                            <span className="font-mono text-[10.5px] text-emerald-700 font-semibold block">
                              {p.receiptNumber}
                            </span>
                          )}
                          {p.referenceCode && (
                            <span className="font-mono text-[10px] text-slate-500 block">
                              App: {p.referenceCode}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <strong className="text-slate-900 block">{p.payerName}</strong>
                          <span className="text-[11px] text-slate-500 block">{p.payerEmail}</span>
                          <span className="text-[10.5px] text-indigo-900 font-medium block mt-0.5">{p.purpose}</span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <strong className="text-slate-900 text-sm tabular-nums block">
                            PKR {Number(p.amountPkr || 0).toLocaleString()}
                          </strong>
                          <span className="text-[10.5px] text-slate-500 block">{p.channel}</span>
                        </td>

                        <td className="py-3.5 px-4">
                          {p.transactionId ? (
                            <span className="font-mono font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block">
                              {p.transactionId}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">No TID entered</span>
                          )}
                          {p.proofImageUrl && (
                            <button
                              type="button"
                              onClick={() => setProofPreviewUrl(p.proofImageUrl!)}
                              className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-indigo-700 hover:underline cursor-pointer block"
                            >
                              <ImageIcon className="w-3 h-3" />
                              <span>View Screenshot</span>
                            </button>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              p.status === 'Verified'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.status === 'Pending Verification'
                                ? 'bg-amber-100 text-amber-900'
                                : p.status === 'Rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.status === 'Verified' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                            {p.status === 'Pending Verification' && <Clock className="w-3 h-3 text-amber-600" />}
                            {p.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                            <span>{p.status}</span>
                          </span>
                          {p.verificationMethod && (
                            <span className="text-[10px] text-slate-500 block mt-0.5">
                              via {p.verificationMethod}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {p.status !== 'Verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDecisionTarget({
                                    payment: p,
                                    decision: 'Verified',
                                    notes: p.adminNotes || '',
                                    sendReceiptEmail: true
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                            )}
                            {p.status !== 'Rejected' && p.status !== 'Verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDecisionTarget({
                                    payment: p,
                                    decision: 'Rejected',
                                    notes: p.adminNotes || '',
                                    sendReceiptEmail: false
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {p.status === 'Verified' && (
                              <button
                                type="button"
                                onClick={() => handleSendReceiptEmail(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                                title="Send Official Receipt Email"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                <span>{p.receiptEmailCount ? 'Resend' : 'Email Receipt'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setReceiptModalData({
                                  invoiceNumber: p.invoiceNumber,
                                  receiptNumber: p.receiptNumber,
                                  referenceCode: p.referenceCode,
                                  payerName: p.payerName,
                                  payerEmail: p.payerEmail,
                                  payerPhone: p.payerPhone,
                                  payerCity: p.payerCity,
                                  purpose: p.purpose,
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
                              className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-950 cursor-pointer"
                              title="View / Print Official Invoice or Receipt"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {isSuperOrAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeletePayment(p)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete Payment Record"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INCOMING EMAIL ALERTS FEED */}
      {subTab === 'alerts' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif font-bold text-base text-slate-900">
                  Fetched Easypaisa &amp; Bank Payment Emails (Gmail Live Feed)
                </h2>
                <p className="text-xs text-slate-500">
                  All Easypaisa ({stats.easypaisaAlertsCount}), JazzCash, Raast, and bank payment alert emails fetched from Gmail are stored here with full email text &amp; TID extraction.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isSuperOrAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowTestEmailModal(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5 text-amber-300" />
                    <span>Paste / Fetch Test Email</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={alertSearch}
                  onChange={e => setAlertSearch(e.target.value)}
                  placeholder="Search Easypaisa email, TID, PKR amount, sender phone..."
                  className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={alertProviderFilter}
                  onChange={e => setAlertProviderFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
                >
                  <option value="All">All Providers ({alerts.length})</option>
                  <option value="Easypaisa">Easypaisa ({stats.easypaisaAlertsCount})</option>
                  <option value="JazzCash">JazzCash</option>
                  <option value="Raast">Raast / NayaPay / SadaPay</option>
                  <option value="Bank">Bank Transfer</option>
                  <option value="Other">Other</option>
                </select>

                <select
                  value={alertMatchFilter}
                  onChange={e => setAlertMatchFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
                >
                  <option value="All">All Match States</option>
                  <option value="Unmatched">Unmatched ({stats.unmatchedAlertsCount})</option>
                  <option value="Matched">Matched</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Provider &amp; Time</th>
                    <th className="py-3 px-4 font-semibold">Parsed Amount &amp; TID</th>
                    <th className="py-3 px-4 font-semibold">Subject &amp; Fetched Email Body</th>
                    <th className="py-3 px-4 font-semibold">Match Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredAlerts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        {alerts.length === 0
                          ? 'No payment emails fetched yet. Configure your Gmail Apps Script in "24/7 Apps Script & QR Setup" or click "Paste / Fetch Test Email".'
                          : 'No fetched emails match your current filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredAlerts.map(a => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-bold text-[10.5px] border ${
                              a.provider === 'Easypaisa'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : a.provider === 'JazzCash'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-indigo-50 text-indigo-900 border-indigo-100'
                            }`}
                          >
                            {a.provider}
                          </span>
                          <span className="text-[10.5px] text-slate-500 block mt-1">
                            {new Date(a.emailDate || a.receivedAt).toLocaleString()}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <strong className="text-emerald-800 text-sm block tabular-nums">
                            {a.parsedAmountPkr ? `PKR ${a.parsedAmountPkr.toLocaleString()}` : 'Amount not parsed'}
                          </strong>
                          <span className="font-mono text-[11px] text-slate-800 block mt-0.5">
                            TID: {a.parsedTid || 'Not detected'}
                          </span>
                          {a.parsedSenderAccount && (
                            <span className="font-mono text-[10.5px] text-slate-500 block mt-0.5">
                              Sender: {a.parsedSenderAccount}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-md">
                          <button
                            type="button"
                            onClick={() => setViewingAlert(a)}
                            className="font-bold text-slate-900 hover:text-indigo-800 text-left block truncate max-w-full cursor-pointer"
                            title="Click to read complete fetched email"
                          >
                            {a.subject || 'Payment Notification'}
                          </button>
                          <span className="text-[10.5px] text-slate-500 block truncate">From: {a.sender}</span>
                          <p className="text-[11px] text-slate-600 line-clamp-2 mt-1">
                            {a.rawText || a.bodySnippet}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {a.matchedStatus === 'Matched' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Matched
                              </span>
                              {a.matchedInvoiceNumber && (
                                <span className="font-mono text-[10.5px] text-slate-600 block mt-1">
                                  {a.matchedInvoiceNumber}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                              <Clock className="w-3 h-3" /> Unmatched
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingAlert(a)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="Read Full Email"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {a.matchedStatus === 'Unmatched' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMatchingAlert(a);
                                    setSelectedMatchPaymentId(pendingPaymentsList[0]?.id || '');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  <span>Link Invoice</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openLogPaymentFromAlert(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Log Payment</span>
                                </button>
                              </>
                            )}
                            {isSuperOrAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAlert(a)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete Alert"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: 24/7 APPS SCRIPT & MERCHANT QR CONFIGURATION */}
      {subTab === 'setup' && config && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Ready-Made Google Apps Script + Setup Guide */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-slate-950 text-white rounded-3xl p-6 space-y-5 shadow-xl border border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-300">
                    <Sparkles className="w-3.5 h-3.5" /> Zero-Fee · Zero-Expiry · Runs 24/7 on Google Cloud
                  </span>
                  <h2 className="font-serif font-bold text-xl text-white mt-1">
                    Gmail-to-NexGen Auto-Verification Script
                  </h2>
                  <p className="text-xs text-slate-300 mt-1">
                    Forward Easypaisa, JazzCash, and bank notification emails automatically every minute — even when your laptop is closed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestPing}
                  disabled={pingingWebhook}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {pingingWebhook ? 'Pinging...' : 'Test Webhook Ping'}
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Your Live Webhook URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={webhookUrl}
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-emerald-300 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy('url', webhookUrl, 'Webhook URL')}
                      className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>

                {isSuperOrAdmin && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                        Webhook Secret Token (Private)
                      </label>
                      <button
                        type="button"
                        onClick={handleRegenerateSecret}
                        className="text-[10.5px] text-amber-300 hover:underline cursor-pointer"
                      >
                        Regenerate Secret
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type={showSecret ? 'text' : 'password'}
                        readOnly
                        value={config.webhookSecret}
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-amber-200 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret(v => !v)}
                        className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
                      >
                        {showSecret ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy('secret', config.webhookSecret, 'Webhook Secret')}
                        className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        {copiedKey === 'secret' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <KeyRound className="w-3.5 h-3.5" />}
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Pre-filled Apps Script Code Box */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-white">
                    Ready-to-Paste Google Apps Script (Pre-configured with your URL &amp; Secret)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('script', generatedAppsScript, 'Google Apps Script')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {copiedKey === 'script' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy Full Script</span>
                  </button>
                </div>
                <pre className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-72 leading-relaxed">
                  {generatedAppsScript}
                </pre>
              </div>

              {/* Step-by-Step Setup Instructions */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-2 text-xs text-slate-200">
                <h3 className="font-bold text-amber-300 uppercase tracking-wider text-[11px]">
                  3-Minute One-Time Setup Guide
                </h3>
                <ol className="list-decimal list-inside space-y-1.5 text-[11.5px] leading-relaxed">
                  <li>
                    Open <strong>script.google.com</strong> logged in with the Gmail account where your Easypaisa / bank payment notification emails arrive.
                  </li>
                  <li>
                    Click <strong>New Project</strong>, delete any starter text in <code className="text-amber-200">Code.gs</code>, and paste the script copied above. Click Save.
                  </li>
                  <li>
                    Select <code className="text-amber-200">authorizeAndTestWebhook</code> from the top dropdown and click <strong>Run</strong> once to grant Gmail &amp; URL Fetch permission.
                  </li>
                  <li>
                    Open <strong>Triggers</strong> (clock icon on the left sidebar) → <strong>+ Add Trigger</strong> → Function: <code className="text-amber-200">forwardNewPaymentAlerts</code> → Event Source: <strong>Time-driven</strong> → <strong>Minutes timer</strong> → <strong>Every minute</strong> → Save!
                  </li>
                  <li>
                    Make sure your Easypaisa Merchant / Bank app email notifications are enabled on this Gmail address. Done! Every new payment email will verify matching TIDs automatically.
                  </li>
                </ol>
              </div>
            </div>
          </div>

          {/* Right: Live Pre-Filled QR Preview + Fee & Merchant Settings */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                    <QrCode className="w-3.5 h-3.5" /> Live Pre-Filled Merchant QR
                  </span>
                  <h3 className="font-serif font-bold text-base text-slate-900 mt-0.5">
                    PKR {(config.membershipFeePkr || 2000).toLocaleString()} · Till {config.merchantTillNumber}
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  EMVCo / Raast
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1.5">
                  <img
                    src={prefilledQrPreview || config.qrImageUrl || '/assets/donation-qr-easypaisa.png'}
                    alt="Dynamic Pre-Filled Merchant QR"
                    className="w-32 h-32 mx-auto rounded-xl border border-slate-200 object-contain bg-white p-1"
                  />
                  <span className="block text-[10px] font-bold text-emerald-800">Pre-Filled PKR {(config.membershipFeePkr || 2000).toLocaleString()}</span>
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1.5">
                  <img
                    src={config.qrImageUrl || '/assets/donation-qr-easypaisa.png'}
                    alt="Static Easypaisa Merchant QR"
                    className="w-32 h-32 mx-auto rounded-xl border border-slate-200 object-contain bg-white p-1"
                  />
                  <span className="block text-[10px] font-bold text-slate-600">Original Static QR</span>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Membership applicants see <strong>only</strong> this Official Merchant Till QR (no personal phone numbers), along with a 1-tap Wallet/Banking App Launcher &amp; Save QR to Gallery button.
              </p>
            </div>

            <form
              onSubmit={handleSaveConfig}
              className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4 text-xs"
            >
              <div className="border-b border-slate-100 pb-3">
                <h2 className="font-serif font-bold text-lg text-slate-900">
                  Membership Fee &amp; Merchant Till QR Settings
                </h2>
                <p className="text-slate-500 mt-0.5">
                  Controls the exact fee, Merchant Till ID, dynamic pre-filled QR payload, and Official Receipt details.
                </p>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <strong className="text-slate-900 block">Require Membership Fee Payment</strong>
                  <span className="text-[11px] text-slate-500">Show Merchant Till QR invoice &amp; TID verification on Step 4</span>
                </div>
                <input
                  type="checkbox"
                  checked={config.membershipFeeEnabled}
                  onChange={e => setConfig({ ...config, membershipFeeEnabled: e.target.checked })}
                  className="w-4 h-4 text-indigo-900 rounded cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div>
                  <strong className="text-emerald-950 block">Auto-Verify via Email Webhook</strong>
                  <span className="text-[11px] text-emerald-800">Automatically approve when TID + PKR match incoming merchant alert</span>
                </div>
                <input
                  type="checkbox"
                  checked={config.autoVerifyEnabled}
                  onChange={e => setConfig({ ...config, autoVerifyEnabled: e.target.checked })}
                  className="w-4 h-4 text-emerald-700 rounded cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Membership Fee (PKR)</label>
                  <input
                    type="number"
                    min={1}
                    value={config.membershipFeePkr}
                    onChange={e => setConfig({ ...config, membershipFeePkr: Number(e.target.value) || 2000 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-indigo-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Easypaisa Merchant Till ID</label>
                  <input
                    type="text"
                    value={config.merchantTillNumber}
                    onChange={e => setConfig({ ...config, merchantTillNumber: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Merchant QR Title</label>
                <input
                  type="text"
                  value={config.merchantAccountTitle}
                  onChange={e => setConfig({ ...config, merchantAccountTitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Applicant Payment Instructions</label>
                <textarea
                  rows={3}
                  value={config.instructionsText || ''}
                  onChange={e => setConfig({ ...config, instructionsText: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              {/* Donation Page NayaPay & Raast QR Configuration */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif font-bold text-sm text-slate-900">
                      Donation NayaPay &amp; Scannable QR Setup
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Real-time scannable NayaPay QR requires either the 24-char NayaPay IBAN or a QR screenshot from NayaPay app.
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      effectiveNayaPayPayload
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {effectiveNayaPayPayload ? 'Real QR Active' : 'Needs IBAN / QR'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">NayaPay Account Title</label>
                    <input
                      type="text"
                      value={config.nayapayTitle || ''}
                      onChange={e => setConfig({ ...config, nayapayTitle: e.target.value })}
                      placeholder="Minahil Imran"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">NayaPay ID</label>
                    <input
                      type="text"
                      value={config.nayapayId || ''}
                      onChange={e => setConfig({ ...config, nayapayId: e.target.value })}
                      placeholder="minahil2610@nayapay"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700">NayaPay 24-Char IBAN (SBP Raast QR)</label>
                    {(config.nayapayIban || '').trim() && (
                      <span
                        className={`text-[10px] font-bold ${
                          isValidPakistaniIban(config.nayapayIban) ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {isValidPakistaniIban(config.nayapayIban) ? 'Valid PK IBAN ✓' : 'Invalid IBAN checksum'}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={config.nayapayIban || ''}
                    onChange={e => {
                      const nextIban = e.target.value.replace(/\s+/g, '').toUpperCase();
                      setConfig({
                        ...config,
                        nayapayIban: nextIban,
                        nayapayQrPayload: isValidPakistaniIban(nextIban) ? '' : config.nayapayQrPayload
                      });
                    }}
                    placeholder="e.g. PK82NAYA1234503XXXXXXXX"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase"
                  />
                </div>

                <div className="p-3 rounded-2xl bg-orange-50/70 border border-orange-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-orange-950 text-[11px]">
                      Or Upload Official NayaPay App QR Screenshot
                    </span>
                    {config.nayapayQrPayload && (
                      <button
                        type="button"
                        onClick={() => setConfig({ ...config, nayapayQrPayload: '' })}
                        className="text-[10px] font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        Clear Extracted QR
                      </button>
                    )}
                  </div>

                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white border border-orange-300 hover:bg-orange-100/60 text-orange-950 font-semibold cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5 text-orange-600" />
                    <span>{decodingNayapayQr ? 'Decoding QR...' : 'Extract Real QR From NayaPay Screenshot'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={decodingNayapayQr}
                      onChange={handleNayaPayScreenshotUpload}
                      className="hidden"
                    />
                  </label>

                  {nayapayQrPreview && (
                    <div className="flex items-center gap-3 pt-1">
                      <img
                        src={nayapayQrPreview}
                        alt="Live NexGen NayaPay QR Preview"
                        className="w-20 h-24 rounded-xl border border-slate-300 object-contain bg-[#14111d] shrink-0"
                      />
                      <div className="text-[11px] text-slate-700 space-y-0.5 min-w-0">
                        <p className="font-bold text-emerald-800">Verified Scannable Raast/NayaPay Card Ready</p>
                        <p className="truncate font-mono text-[10px] text-slate-500">{effectiveNayaPayPayload}</p>
                        <p className="text-[10px] text-slate-500">Save settings below to publish live on /donate.</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {isSuperOrAdmin && (
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="w-full py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {savingConfig ? 'Saving Configuration...' : 'Save Payment Gateway Settings'}
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* DECISION APPROVAL MODAL */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-serif font-bold text-lg text-slate-900">
                {decisionTarget.decision === 'Verified' ? 'Approve & Verify Payment' : 'Reject Payment Record'}
              </h3>
              <button onClick={() => setDecisionTarget(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <p className="font-mono font-bold text-indigo-950">{decisionTarget.payment.invoiceNumber}</p>
              <p className="font-semibold text-slate-900">{decisionTarget.payment.payerName} — PKR {decisionTarget.payment.amountPkr.toLocaleString()}</p>
              <p className="text-slate-500">TID: {decisionTarget.payment.transactionId || 'None'} · {decisionTarget.payment.channel}</p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Secretariat Note (Optional)</label>
              <textarea
                rows={2}
                value={decisionTarget.notes}
                onChange={e => setDecisionTarget({ ...decisionTarget, notes: e.target.value })}
                placeholder="e.g. Verified against Easypaisa merchant statement..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            {decisionTarget.decision === 'Verified' && (
              <label className="flex items-center gap-2 cursor-pointer p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 font-medium">
                <input
                  type="checkbox"
                  checked={decisionTarget.sendReceiptEmail}
                  onChange={e => setDecisionTarget({ ...decisionTarget, sendReceiptEmail: e.target.checked })}
                />
                <span>Automatically email Official Paid Receipt to {decisionTarget.payment.payerEmail}</span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingDecision}
                onClick={handleSubmitDecision}
                className={`px-5 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                  decisionTarget.decision === 'Verified'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {savingDecision
                  ? 'Saving...'
                  : decisionTarget.decision === 'Verified'
                  ? 'Confirm & Issue Official Receipt'
                  : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL PAYMENT ENTRY MODAL */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-8 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-serif font-bold text-lg text-slate-900">
                {manualForm.alertId ? 'Log Payment from Fetched Email' : 'Record Manual Fee / Payment'}
              </h3>
              <button onClick={() => setShowManualModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>

            {manualForm.alertId && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-medium">
                Pre-filled from fetched payment email alert — saving will automatically mark this email alert as <strong>Matched</strong>.
              </div>
            )}

            <form onSubmit={handleCreateManualPayment} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payer Full Name *</label>
                  <input
                    type="text"
                    required
                    value={manualForm.payerName}
                    onChange={e => setManualForm({ ...manualForm, payerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={manualForm.payerEmail}
                    onChange={e => setManualForm({ ...manualForm, payerEmail: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={manualForm.payerPhone}
                    onChange={e => setManualForm({ ...manualForm, payerPhone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Amount (PKR) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={manualForm.amountPkr}
                    onChange={e => setManualForm({ ...manualForm, amountPkr: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Channel</label>
                  <select
                    value={manualForm.channel}
                    onChange={e => setManualForm({ ...manualForm, channel: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Easypaisa Merchant QR">Easypaisa Merchant QR</option>
                    <option value="Easypaisa Direct">Easypaisa Direct</option>
                    <option value="JazzCash / NayaPay">JazzCash / NayaPay</option>
                    <option value="Bank Transfer / Raast">Bank Transfer / Raast</option>
                    <option value="Cash / Secretariat Receipt">Cash / Secretariat Receipt</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Transaction ID (TID)</label>
                  <input
                    type="text"
                    value={manualForm.transactionId}
                    onChange={e => setManualForm({ ...manualForm, transactionId: e.target.value })}
                    placeholder="e.g. 45892019482"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Purpose</label>
                  <input
                    type="text"
                    value={manualForm.purpose}
                    onChange={e => setManualForm({ ...manualForm, purpose: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={manualForm.status}
                    onChange={e => setManualForm({ ...manualForm, status: e.target.value as PaymentStatus })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Verified">Verified (Issue Receipt Immediately)</option>
                    <option value="Pending Verification">Pending Verification</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingManual ? 'Saving...' : 'Save Payment Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TEST EMAIL PARSER MODAL */}
      {showTestEmailModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-serif font-bold text-lg text-slate-900">Paste / Test Email Parser</h3>
                <p className="text-slate-500">Test how Easypaisa/JazzCash email text extracts Amount &amp; TID and matches pending invoices.</p>
              </div>
              <button onClick={() => setShowTestEmailModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleIngestTestEmail} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sender Email</label>
                <input
                  type="text"
                  value={testEmailForm.sender}
                  onChange={e => setTestEmailForm({ ...testEmailForm, sender: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={testEmailForm.subject}
                  onChange={e => setTestEmailForm({ ...testEmailForm, subject: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Raw Email Body</label>
                <textarea
                  rows={4}
                  value={testEmailForm.text}
                  onChange={e => setTestEmailForm({ ...testEmailForm, text: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-[11px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTestEmailModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={testingEmail}
                  className="px-5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {testingEmail ? 'Parsing...' : 'Parse & Reconcile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LINK ALERT TO INVOICE MODAL */}
      {matchingAlert && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-serif font-bold text-lg text-slate-900">Link Email Alert to Invoice</h3>
              <button onClick={() => setMatchingAlert(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="font-bold text-indigo-950">{matchingAlert.provider}</span>
              <p className="font-mono text-slate-900">
                PKR {matchingAlert.parsedAmountPkr?.toLocaleString() || '?'} · TID: {matchingAlert.parsedTid || 'N/A'}
              </p>
            </div>
            {pendingPaymentsList.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>No pending invoices currently waiting in queue.</span>
              </div>
            ) : (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select Target Invoice</label>
                <select
                  value={selectedMatchPaymentId}
                  onChange={e => setSelectedMatchPaymentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {pendingPaymentsList.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.invoiceNumber} — {p.payerName} (PKR {p.amountPkr.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMatchingAlert(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={matchingBusy || !selectedMatchPaymentId}
                onClick={handleMatchAlert}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {matchingBusy ? 'Linking...' : 'Verify & Link Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT SCREENSHOT LIGHTBOX */}
      {proofPreviewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setProofPreviewUrl(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-4 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2">
              <span className="font-serif font-bold text-sm text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Payment Proof Screenshot
              </span>
              <button onClick={() => setProofPreviewUrl(null)} className="text-slate-500 hover:text-slate-900 cursor-pointer">✕</button>
            </div>
            <img
              src={proofPreviewUrl}
              alt="Payment Screenshot Proof"
              className="w-full max-h-[75vh] object-contain rounded-2xl border border-slate-200 bg-slate-50"
            />
          </div>
        </div>
      )}

      {/* FULL FETCHED EMAIL READER MODAL */}
      {viewingAlert && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setViewingAlert(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 shadow-2xl my-8 text-xs"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded font-bold text-[10.5px] border ${
                      viewingAlert.provider === 'Easypaisa'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : viewingAlert.provider === 'JazzCash'
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : 'bg-indigo-50 text-indigo-900 border-indigo-100'
                    }`}
                  >
                    {viewingAlert.provider}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      viewingAlert.matchedStatus === 'Matched'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {viewingAlert.matchedStatus || 'Unmatched'}
                  </span>
                </div>
                <h3 className="font-serif font-bold text-lg text-slate-900">
                  {viewingAlert.subject || 'Fetched Payment Email'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  From: <strong className="text-slate-700">{viewingAlert.sender || 'Unknown'}</strong> ·{' '}
                  {new Date(viewingAlert.emailDate || viewingAlert.receivedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingAlert(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer text-sm p-1"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Amount</span>
                <strong className="text-emerald-800 text-sm">
                  {viewingAlert.parsedAmountPkr ? `PKR ${viewingAlert.parsedAmountPkr.toLocaleString()}` : 'Not detected'}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Transaction ID</span>
                <strong className="font-mono text-indigo-950">{viewingAlert.parsedTid || 'Not detected'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Sender A/C</span>
                <strong className="font-mono text-slate-800">{viewingAlert.parsedSenderAccount || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Linked Invoice</span>
                <strong className="font-mono text-slate-800">{viewingAlert.matchedInvoiceNumber || 'Unlinked'}</strong>
              </div>
            </div>

            <div>
              <label className="block font-bold uppercase tracking-wider text-[10px] text-slate-500 mb-1.5">
                Complete Fetched Email Body
              </label>
              <pre className="bg-slate-950 text-slate-100 rounded-2xl p-4 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto border border-slate-800">
                {viewingAlert.rawText || viewingAlert.bodySnippet || 'No text body available.'}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {viewingAlert.matchedStatus === 'Unmatched' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setViewingAlert(null);
                      setMatchingAlert(viewingAlert);
                      setSelectedMatchPaymentId(pendingPaymentsList[0]?.id || '');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border border-indigo-200 font-bold cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Link to Pending Invoice</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openLogPaymentFromAlert(viewingAlert)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Record Verified Payment from Email</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setViewingAlert(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL RECEIPT MODAL */}
      {receiptModalData && (
        <PaymentReceiptModal receipt={receiptModalData} onClose={() => setReceiptModalData(null)} />
      )}
    </div>
  );
};
