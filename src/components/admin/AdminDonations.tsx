import React, { useState, useEffect, useMemo } from 'react';
import {
  HeartHandshake,
  Search,
  Download,
  Plus,
  CheckCircle2,
  Clock,
  Mail,
  AlertTriangle,
  Eye,
  Trash2,
  Printer,
  Send,
  X,
  RefreshCw
} from 'lucide-react';
import { DonationRecord, DonationStatus } from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';

const CAUSE_OPTIONS = [
  { id: 'Education', title: 'Education' },
  { id: 'Healthcare', title: 'Healthcare' },
  { id: 'Community Support', title: 'Community Support' },
  { id: 'Women & Youth Empowerment', title: 'Women & Youth Empowerment' }
];

const PAYMENT_CHANNELS = [
  'Easypaisa — Momna Kokab (03497100560)',
  'NayaPay / JazzCash — Minahil Imran (03418408350)',
  'Merchant QR / Till Number (992191268)',
  'Bank Transfer / IBFT',
  'Cash / Secretariat Direct Deposit'
];

const STATUS_STYLE: Record<DonationStatus, string> = {
  'Pending Verification': 'bg-amber-50 text-amber-800 border-amber-200',
  Verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Receipt Sent': 'bg-indigo-50 text-indigo-800 border-indigo-200',
  Flagged: 'bg-rose-50 text-rose-700 border-rose-200'
};

export const AdminDonations: React.FC = () => {
  const { addToast, currentUser, triggerRealtimeSync } = useApp();
  const isReadOnly = currentUser?.role === 'VIEWER';

  const [donations, setDonations] = useState<DonationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [causeFilter, setCauseFilter] = useState<string>('All');
  const [channelFilter, setChannelFilter] = useState<string>('All');

  // Inspect & Verify Modal
  const [selected, setSelected] = useState<DonationRecord | null>(null);
  const [editStatus, setEditStatus] = useState<DonationStatus>('Pending Verification');
  const [editAmount, setEditAmount] = useState<string>('');
  const [editTid, setEditTid] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [receiptCustomNote, setReceiptCustomNote] = useState<string>('');
  const [savingUpdate, setSavingUpdate] = useState(false);
  const [sendingReceipt, setSendingReceipt] = useState(false);

  // Manual Entry Modal
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    donorName: '',
    donorEmail: '',
    donorPhone: '',
    causeId: 'Education',
    amountPkr: '5000',
    paymentMethod: PAYMENT_CHANNELS[0],
    transactionId: '',
    donorNote: '',
    adminNotes: '',
    status: 'Verified' as DonationStatus
  });
  const [savingManual, setSavingManual] = useState(false);

  const fetchDonations = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/donations');
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setDonations(data);
      }
    } catch {
      addToast('Failed to load donations ledger.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDonations();
  }, []);

  const openDetails = (rec: DonationRecord) => {
    setSelected(rec);
    setEditStatus(rec.status);
    setEditAmount(String(rec.amountPkr));
    setEditTid(rec.transactionId || '');
    setEditNotes(rec.adminNotes || '');
    setReceiptCustomNote('');
  };

  const handleQuickVerify = async (rec: DonationRecord) => {
    if (isReadOnly) return;
    try {
      const res = await authFetch(`/api/donations/${rec.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Verified' })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Verification failed');
      setDonations(prev => prev.map(d => (d.id === rec.id ? updated : d)));
      if (selected?.id === rec.id) setSelected(updated);
      addToast(`Verified PKR ${rec.amountPkr.toLocaleString()} gift from ${rec.donorName}.`, 'success');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Could not verify donation.', 'error');
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || isReadOnly) return;
    const numericAmount = Number(editAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      addToast('Please enter a valid positive PKR amount.', 'error');
      return;
    }

    setSavingUpdate(true);
    try {
      const res = await authFetch(`/api/donations/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
          amountPkr: numericAmount,
          transactionId: editTid.trim(),
          adminNotes: editNotes.trim()
        })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Could not save donation update.');
      setDonations(prev => prev.map(d => (d.id === selected.id ? updated : d)));
      setSelected(updated);
      addToast(`Updated donation ${updated.referenceCode}.`, 'success');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Update failed.', 'error');
    } finally {
      setSavingUpdate(false);
    }
  };

  const handleSendReceiptEmail = async (rec: DonationRecord) => {
    if (isReadOnly) return;
    setSendingReceipt(true);
    try {
      const res = await authFetch(`/api/donations/${rec.id}/send-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customNote: receiptCustomNote.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send receipt email.');
      if (data.donation) {
        setDonations(prev => prev.map(d => (d.id === rec.id ? data.donation : d)));
        if (selected?.id === rec.id) {
          setSelected(data.donation);
          setEditStatus(data.donation.status);
        }
      }
      addToast(`Official receipt email sent to ${rec.donorEmail}!`, 'success');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Receipt dispatch failed.', 'error');
    } finally {
      setSendingReceipt(false);
    }
  };

  const handleDelete = async (rec: DonationRecord) => {
    if (currentUser?.role !== 'ADMIN' && currentUser?.role !== 'SUPER_ADMIN') {
      addToast('Only Admins can delete donation records.', 'error');
      return;
    }
    if (!confirm(`Delete donation ${rec.referenceCode} (PKR ${rec.amountPkr.toLocaleString()} from ${rec.donorName})?`)) {
      return;
    }
    try {
      const res = await authFetch(`/api/donations/${rec.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setDonations(prev => prev.filter(d => d.id !== rec.id));
      if (selected?.id === rec.id) setSelected(null);
      addToast('Donation record deleted.', 'info');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Could not delete donation.', 'error');
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(manualForm.amountPkr);
    if (!manualForm.donorName.trim() || !manualForm.donorEmail.trim() || !Number.isFinite(amt) || amt <= 0) {
      addToast('Donor name, valid email, and positive PKR amount are required.', 'error');
      return;
    }
    setSavingManual(true);
    try {
      const matchedCause = CAUSE_OPTIONS.find(c => c.id === manualForm.causeId);
      const res = await authFetch('/api/donations/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...manualForm,
          causeTitle: matchedCause?.title || manualForm.causeId,
          amountPkr: amt
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record manual donation.');
      setDonations(prev => [data, ...prev]);
      setIsManualOpen(false);
      setManualForm({
        donorName: '',
        donorEmail: '',
        donorPhone: '',
        causeId: 'Education',
        amountPkr: '5000',
        paymentMethod: PAYMENT_CHANNELS[0],
        transactionId: '',
        donorNote: '',
        adminNotes: '',
        status: 'Verified'
      });
      addToast(`Recorded donation ${data.referenceCode}!`, 'success');
      triggerRealtimeSync(false);
    } catch (err: any) {
      addToast(err.message || 'Failed to record donation.', 'error');
    } finally {
      setSavingManual(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await authFetch('/api/donations/export/csv');
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nexgen-donations-ledger.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      addToast('Failed to export donations CSV.', 'error');
    }
  };

  const handlePrintReceipt = (rec: DonationRecord) => {
    const popup = window.open('', '_blank', 'width=720,height=640');
    if (!popup) {
      addToast('Allow popups to print donation receipt.', 'info');
      return;
    }
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    popup.document.write(`<!doctype html><html><head><title>Receipt ${esc(rec.referenceCode)}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 36px; color: #0f172a; }
        .card { max-width: 580px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; padding: 28px; }
        .head { border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 20px; }
        .kicker { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #047857; font-weight: 700; }
        h1 { margin: 6px 0 0; font-size: 20px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
        td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; }
        td.label { color: #64748b; width: 42%; }
        .amt { font-size: 18px; font-weight: 700; color: #047857; }
        .foot { margin-top: 24px; font-size: 11px; color: #64748b; }
      </style></head><body>
      <div class="card">
        <div class="head">
          <div class="kicker">NexGen Women Empowerment & Youth Leadership Council</div>
          <h1>Official Donation Receipt</h1>
        </div>
        <table>
          <tr><td class="label">Receipt Reference</td><td><strong>${esc(rec.referenceCode)}</strong></td></tr>
          <tr><td class="label">Donor Name</td><td>${esc(rec.donorName)}</td></tr>
          <tr><td class="label">Donor Email</td><td>${esc(rec.donorEmail)}</td></tr>
          <tr><td class="label">Amount Contributed</td><td class="amt">PKR ${rec.amountPkr.toLocaleString()}</td></tr>
          <tr><td class="label">Supported Cause</td><td>${esc(rec.causeTitle)}</td></tr>
          <tr><td class="label">Payment Channel</td><td>${esc(rec.paymentMethod)}</td></tr>
          <tr><td class="label">Transaction ID / TID</td><td>${esc(rec.transactionId || 'Recorded via Secretariat')}</td></tr>
          <tr><td class="label">Verification Status</td><td>${esc(rec.status)}</td></tr>
          <tr><td class="label">Recorded Date</td><td>${esc(new Date(rec.createdAt).toLocaleString())}</td></tr>
        </table>
        <div class="foot">Verified by NexGen Council Secretariat. Thank you for transforming communities.</div>
      </div>
      <script>window.print();</script>
    </body></html>`);
    popup.document.close();
  };

  // KPIs & Cause Breakdown
  const analytics = useMemo(() => {
    const verifiedList = donations.filter(d => d.status === 'Verified' || d.status === 'Receipt Sent');
    const pendingList = donations.filter(d => d.status === 'Pending Verification');
    const verifiedTotal = verifiedList.reduce((acc, d) => acc + (Number(d.amountPkr) || 0), 0);
    const pendingTotal = pendingList.reduce((acc, d) => acc + (Number(d.amountPkr) || 0), 0);
    const totalAll = donations.reduce((acc, d) => acc + (Number(d.amountPkr) || 0), 0);
    const avgGift = donations.length > 0 ? Math.round(totalAll / donations.length) : 0;

    const causeTotals: Record<string, number> = {};
    donations
      .filter(d => d.status !== 'Flagged')
      .forEach(d => {
        const key = d.causeTitle || d.causeId || 'General Fund';
        causeTotals[key] = (causeTotals[key] || 0) + (Number(d.amountPkr) || 0);
      });
    const causeBreakdown = Object.entries(causeTotals)
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);

    const uniqueChannels = Array.from(new Set(donations.map(d => d.paymentMethod).filter(Boolean)));
    const uniqueCauses = Array.from(new Set(donations.map(d => d.causeTitle || d.causeId).filter(Boolean)));

    return {
      verifiedTotal,
      verifiedCount: verifiedList.length,
      pendingTotal,
      pendingCount: pendingList.length,
      avgGift,
      topCause: causeBreakdown[0] || null,
      causeBreakdown,
      totalNonFlagged: causeBreakdown.reduce((acc, c) => acc + c.amount, 0),
      uniqueChannels,
      uniqueCauses
    };
  }, [donations]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return donations.filter(d => {
      const matchesStatus = statusFilter === 'All' || d.status === statusFilter;
      const matchesCause =
        causeFilter === 'All' || d.causeTitle === causeFilter || d.causeId === causeFilter;
      const matchesChannel = channelFilter === 'All' || d.paymentMethod === channelFilter;
      const matchesQuery =
        !q ||
        d.donorName.toLowerCase().includes(q) ||
        d.donorEmail.toLowerCase().includes(q) ||
        d.referenceCode.toLowerCase().includes(q) ||
        (d.transactionId || '').toLowerCase().includes(q) ||
        (d.donorPhone || '').toLowerCase().includes(q) ||
        d.causeTitle.toLowerCase().includes(q);
      return matchesStatus && matchesCause && matchesChannel && matchesQuery;
    });
  }, [donations, search, statusFilter, causeFilter, channelFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Donations &amp; Donor Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify submitted Easypaisa, JazzCash, NayaPay, and bank transfers, dispatch official receipts, and track cause funding.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchDonations}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={() => setIsManualOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4 text-amber-400" />
                <span>Record Manual Gift</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Verified Donations Total
          </span>
          <div className="text-2xl font-serif font-bold text-emerald-700 tabular-nums">
            PKR {analytics.verifiedTotal.toLocaleString()}
          </div>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {analytics.verifiedCount} verified gift{analytics.verifiedCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Pending Secretariat Verification
          </span>
          <div className="text-2xl font-serif font-bold text-amber-700 tabular-nums">
            {analytics.pendingCount} <span className="text-sm font-sans font-semibold text-slate-500">submissions</span>
          </div>
          <p className="text-[11px] text-slate-500 tabular-nums">
            PKR {analytics.pendingTotal.toLocaleString()} awaiting check
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Gifts &amp; Average
          </span>
          <div className="text-2xl font-serif font-bold text-slate-900 tabular-nums">
            {donations.length}
          </div>
          <p className="text-[11px] text-slate-500 tabular-nums">
            Avg contribution: PKR {analytics.avgGift.toLocaleString()}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Top Funded Cause
          </span>
          <div className="text-base font-serif font-bold text-indigo-950 truncate pt-1">
            {analytics.topCause ? analytics.topCause.name : 'No donations yet'}
          </div>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {analytics.topCause
              ? `PKR ${analytics.topCause.amount.toLocaleString()} committed`
              : 'Awaiting first confirmation'}
          </p>
        </div>
      </div>

      {/* Cause Distribution Breakdown */}
      {analytics.causeBreakdown.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">Allocation Across Cause Pillars</span>
            <span className="text-[11px] text-slate-500 tabular-nums">
              Total Non-Flagged: PKR {analytics.totalNonFlagged.toLocaleString()}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {analytics.causeBreakdown.map(item => {
              const pct =
                analytics.totalNonFlagged > 0
                  ? Math.round((item.amount / analytics.totalNonFlagged) * 100)
                  : 0;
              return (
                <div key={item.name} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 truncate">{item.name}</span>
                    <span className="font-mono text-[11px] font-bold text-indigo-900 tabular-nums">{pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    PKR {item.amount.toLocaleString()}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by donor name, email, phone, NXG-DON ref, or TID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
          >
            <option value="All">All Statuses</option>
            <option value="Pending Verification">Pending Verification</option>
            <option value="Verified">Verified</option>
            <option value="Receipt Sent">Receipt Sent</option>
            <option value="Flagged">Flagged</option>
          </select>

          <select
            value={causeFilter}
            onChange={e => setCauseFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 max-w-[200px]"
          >
            <option value="All">All Causes</option>
            {analytics.uniqueCauses.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={channelFilter}
            onChange={e => setChannelFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 max-w-[220px]"
          >
            <option value="All">All Payment Channels</option>
            {analytics.uniqueChannels.map(ch => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Donations Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center text-xs text-slate-500">Loading donations ledger...</div>
        ) : filtered.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <HeartHandshake className="w-11 h-11 text-slate-300 mx-auto" />
            <h3 className="text-base font-serif font-bold text-slate-800">No donation records found</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Donations submitted from the public Donate page or recorded manually by the secretariat appear here with full TID and receipt tracking.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Reference</th>
                  <th className="py-3 px-4 font-semibold">Donor</th>
                  <th className="py-3 px-4 font-semibold">Cause Pillar</th>
                  <th className="py-3 px-4 font-semibold">Amount</th>
                  <th className="py-3 px-4 font-semibold">Channel &amp; TID</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(rec => (
                  <tr
                    key={rec.id}
                    onClick={() => openDetails(rec)}
                    className="hover:bg-slate-50/90 cursor-pointer"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-800">{rec.referenceCode}</div>
                      <div className="text-[10px] text-slate-400">{rec.source}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{rec.donorName}</div>
                      <div className="text-[11px] text-slate-500">{rec.donorEmail}</div>
                      {rec.donorPhone && (
                        <div className="text-[11px] text-slate-500 tabular-nums">{rec.donorPhone}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 max-w-[170px] truncate">
                      {rec.causeTitle}
                    </td>
                    <td className="py-3 px-4 font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                      PKR {rec.amountPkr.toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-700 max-w-[200px] truncate">{rec.paymentMethod}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {rec.transactionId ? `TID: ${rec.transactionId}` : 'No TID entered'}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          STATUS_STYLE[rec.status]
                        }`}
                      >
                        {rec.status === 'Pending Verification' && <Clock className="w-3 h-3" />}
                        {rec.status === 'Verified' && <CheckCircle2 className="w-3 h-3" />}
                        {rec.status === 'Receipt Sent' && <Mail className="w-3 h-3" />}
                        {rec.status === 'Flagged' && <AlertTriangle className="w-3 h-3" />}
                        <span>{rec.status}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(rec.createdAt).toLocaleDateString()}
                    </td>
                    <td
                      className="py-3 px-4 text-right whitespace-nowrap"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {!isReadOnly && rec.status === 'Pending Verification' && (
                          <button
                            type="button"
                            onClick={() => handleQuickVerify(rec)}
                            className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Verify
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openDetails(rec)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-indigo-950 hover:bg-slate-100 cursor-pointer"
                          title="Inspect, Edit or Send Receipt"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {(currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPER_ADMIN') && (
                          <button
                            type="button"
                            onClick={() => handleDelete(rec)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete Donation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Donation Verification & Receipt Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-hidden"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <code className="font-mono text-xs font-bold text-indigo-950 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    {selected.referenceCode}
                  </code>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                      STATUS_STYLE[selected.status]
                    }`}
                  >
                    {selected.status}
                  </span>
                </div>
                <h2 className="text-lg font-serif font-bold text-slate-900 mt-1">
                  {selected.donorName} — PKR {selected.amountPkr.toLocaleString()}
                </h2>
                <p className="text-xs text-slate-500">
                  {selected.donorEmail} {selected.donorPhone ? `· ${selected.donorPhone}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePrintReceipt(selected)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Transfer Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div>
                  <span className="text-[11px] text-slate-500">Cause Pillar</span>
                  <div className="font-semibold text-slate-900">{selected.causeTitle}</div>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Payment Channel</span>
                  <div className="font-semibold text-slate-900">{selected.paymentMethod}</div>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Submitted At</span>
                  <div className="text-slate-800 tabular-nums">
                    {new Date(selected.createdAt).toLocaleString()}
                  </div>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Receipt History</span>
                  <div className="text-slate-800 tabular-nums">
                    {selected.receiptCount
                      ? `Sent ${selected.receiptCount}x (Last: ${new Date(selected.receiptSentAt!).toLocaleDateString()})`
                      : 'Not emailed yet'}
                  </div>
                </div>
                {selected.donorNote && (
                  <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                    <span className="text-[11px] text-slate-500">Donor Dedication / Message</span>
                    <p className="text-slate-800 mt-0.5 italic">&ldquo;{selected.donorNote}&rdquo;</p>
                  </div>
                )}
              </div>

              {/* Verification Form */}
              <form onSubmit={handleSaveDetails} className="space-y-3">
                <h4 className="font-bold uppercase tracking-wider text-[11px] text-slate-500">
                  Secretariat Verification &amp; Audit Details
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Verification Status</label>
                    <select
                      value={editStatus}
                      disabled={isReadOnly}
                      onChange={e => setEditStatus(e.target.value as DonationStatus)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="Pending Verification">Pending Verification</option>
                      <option value="Verified">Verified</option>
                      <option value="Receipt Sent">Receipt Sent</option>
                      <option value="Flagged">Flagged</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Amount (PKR)</label>
                    <input
                      type="number"
                      min={1}
                      disabled={isReadOnly}
                      value={editAmount}
                      onChange={e => setEditAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Transaction ID / TID</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={editTid}
                      onChange={e => setEditTid(e.target.value)}
                      placeholder="TID / Bank Ref"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Internal Secretariat Notes</label>
                  <textarea
                    rows={2}
                    disabled={isReadOnly}
                    value={editNotes}
                    onChange={e => setEditNotes(e.target.value)}
                    placeholder="Matched against Easypaisa statement on..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>

                {!isReadOnly && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingUpdate}
                      className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingUpdate ? 'Saving...' : 'Save Verification Update'}
                    </button>
                  </div>
                )}
              </form>

              {/* Official Receipt Email Section */}
              {!isReadOnly && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <h4 className="font-bold uppercase tracking-wider text-[11px] text-slate-500">
                    Dispatch Official Thank-You &amp; Receipt Email
                  </h4>
                  <input
                    type="text"
                    value={receiptCustomNote}
                    onChange={e => setReceiptCustomNote(e.target.value)}
                    placeholder="Optional personal note to include on the receipt email..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                  <button
                    type="button"
                    disabled={sendingReceipt}
                    onClick={() => handleSendReceiptEmail(selected)}
                    className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {sendingReceipt
                        ? 'Dispatching Official Receipt...'
                        : `Email Official Receipt to ${selected.donorEmail}`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Record Manual Offline Donation Modal */}
      {isManualOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsManualOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-serif font-bold text-slate-900">Record Offline / Manual Donation</h3>
              <button
                type="button"
                onClick={() => setIsManualOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateManual} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Donor Name *</label>
                  <input
                    type="text"
                    required
                    value={manualForm.donorName}
                    onChange={e => setManualForm({ ...manualForm, donorName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Donor Email *</label>
                  <input
                    type="email"
                    required
                    value={manualForm.donorEmail}
                    onChange={e => setManualForm({ ...manualForm, donorEmail: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone / WhatsApp</label>
                  <input
                    type="tel"
                    value={manualForm.donorPhone}
                    onChange={e => setManualForm({ ...manualForm, donorPhone: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Amount (PKR) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={manualForm.amountPkr}
                    onChange={e => setManualForm({ ...manualForm, amountPkr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Cause Pillar</label>
                  <select
                    value={manualForm.causeId}
                    onChange={e => setManualForm({ ...manualForm, causeId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {CAUSE_OPTIONS.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Initial Status</label>
                  <select
                    value={manualForm.status}
                    onChange={e => setManualForm({ ...manualForm, status: e.target.value as DonationStatus })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Verified">Verified</option>
                    <option value="Pending Verification">Pending Verification</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Channel</label>
                  <select
                    value={manualForm.paymentMethod}
                    onChange={e => setManualForm({ ...manualForm, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {PAYMENT_CHANNELS.map(ch => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">TID / Receipt Ref</label>
                  <input
                    type="text"
                    value={manualForm.transactionId}
                    onChange={e => setManualForm({ ...manualForm, transactionId: e.target.value })}
                    placeholder="Optional reference"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Secretariat Note</label>
                <input
                  type="text"
                  value={manualForm.adminNotes}
                  onChange={e => setManualForm({ ...manualForm, adminNotes: e.target.value })}
                  placeholder="Received via cash / bank deposit slip..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsManualOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="px-4 py-2 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingManual ? 'Saving...' : 'Record Donation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
