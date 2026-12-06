import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Search,
  Download,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  Trash2,
  Mail,
  AlertCircle,
  Award,
  ScrollText,
  Users,
  FileCheck2,
  Plus,
  Edit2,
  Building2,
  BadgeCheck,
  ExternalLink,
  Receipt,
  ShieldCheck
} from 'lucide-react';
import {
  MembershipApplication,
  CouncilMember,
  ApplicationStatus,
  AppointmentLetter
} from '../../types.ts';
import { MembershipApprovalModal } from './MembershipApprovalModal.tsx';
import { VolunteerIdCardModal } from './VolunteerIdCardModal.tsx';
import { AppointmentLetterModal, AppointmentApplicantSeed } from './AppointmentLetterModal.tsx';
import { PaymentReceiptModal, PrintablePaymentReceiptData } from '../shared/PaymentReceiptModal.tsx';

const TIER_OPTIONS = [
  'General Member',
  'Youth Leadership Fellow',
  'Chapter Ambassador',
  'Executive Member',
  'Institutional Partner'
];

const COMMITTEE_OPTIONS = [
  'Women Empowerment & Leadership Wing',
  'Youth Civic & Policy Wing',
  'STEM & Digital Skills Wing',
  'Entrepreneurship & Economic Equity Wing',
  'Community Health & Welfare Wing',
  'Media, Communications & Publications Wing',
  'Regional Chapters & Campus Outreach'
];

export const AdminMemberships: React.FC = () => {
  const { addToast, triggerRealtimeSync } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'applications' | 'directory'>('applications');

  // Applications Queue state
  const [applications, setApplications] = useState<MembershipApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appSearch, setAppSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [tierFilter, setTierFilter] = useState<string>('All');
  const [committeeFilter, setCommitteeFilter] = useState<string>('All');
  const [cityFilter, setCityFilter] = useState<string>('All');

  // Dossier & Review state
  const [selectedApp, setSelectedApp] = useState<MembershipApplication | null>(null);
  const [editingStatus, setEditingStatus] = useState<ApplicationStatus>('Pending');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [deleteAppCandidate, setDeleteAppCandidate] = useState<MembershipApplication | null>(null);

  // Approval Modal
  const [approvalModalApp, setApprovalModalApp] = useState<MembershipApplication | null>(null);
  const [approvalNotes, setApprovalNotes] = useState<string>('');
  const [isResendOnly, setIsResendOnly] = useState<boolean>(false);

  // Members Directory state
  const [members, setMembers] = useState<CouncilMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<string>('All');
  const [memberTierFilter, setMemberTierFilter] = useState<string>('All');
  const [editingMember, setEditingMember] = useState<CouncilMember | null>(null);
  const [isCreatingMember, setIsCreatingMember] = useState(false);
  const [newMemberForm, setNewMemberForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    city: 'Sialkot',
    country: 'Pakistan',
    institutionOrOrg: '',
    profession: '',
    membershipTier: 'General Member',
    committee: 'Women Empowerment & Leadership Wing',
    engagementMode: 'Hybrid (In-Person & Virtual)',
    status: 'Active' as CouncilMember['status'],
    notes: ''
  });
  const [savingMember, setSavingMember] = useState(false);
  const [deleteMemberCandidate, setDeleteMemberCandidate] = useState<CouncilMember | null>(null);

  // Shared ID Card & Appointment Letter Modals
  const [idCardSubject, setIdCardSubject] = useState<{
    id: string;
    fullName: string;
    email: string;
    phone: string;
    city: string;
    assignedRole: string;
    referenceCode?: string;
    joinedDate: string;
    status: 'Active' | 'On Leave' | 'Alumni';
    avatar?: string;
    membershipTier?: any;
    assignedProgram?: string;
  } | null>(null);
  const [appointmentSeed, setAppointmentSeed] = useState<AppointmentApplicantSeed | null>(null);
  const [existingAppointmentLetter, setExistingAppointmentLetter] = useState<AppointmentLetter | null>(null);
  const [openingLetterForId, setOpeningLetterForId] = useState<string | null>(null);
  const [receiptModalData, setReceiptModalData] = useState<PrintablePaymentReceiptData | null>(null);

  const fetchApplications = async (silent = false) => {
    if (!silent) setLoadingApps(true);
    try {
      const res = await authFetch('/api/admin/membership-applications?perPage=500');
      const data = await res.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
      setApplications(list);
    } catch {
      if (!silent) addToast('Failed to load membership applications', 'error');
    } finally {
      if (!silent) setLoadingApps(false);
    }
  };

  const fetchMembers = async () => {
    setLoadingMembers(true);
    try {
      const res = await authFetch('/api/admin/members');
      const data = await res.json();
      if (Array.isArray(data)) setMembers(data);
    } catch {
      addToast('Failed to load official members directory', 'error');
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchMembers();
    const handleNewApp = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || detail.applicationKind === 'membership') {
        void fetchApplications(true);
      }
    };
    window.addEventListener('ng:new-application', handleNewApp);
    return () => window.removeEventListener('ng:new-application', handleNewApp);
  }, []);

  const openDossier = (app: MembershipApplication) => {
    setSelectedApp(app);
    setEditingStatus(app.status);
    setReviewNotes(app.internalNotes || app.reviewNotes || '');
  };

  const openApprovalDecisionModal = (
    app: MembershipApplication,
    notesOverride?: string,
    resendWelcomeOnly = false
  ) => {
    setApprovalModalApp(app);
    setApprovalNotes(notesOverride !== undefined ? notesOverride : (app.internalNotes || app.reviewNotes || ''));
    setIsResendOnly(resendWelcomeOnly);
  };

  const executeStatusUpdate = async (
    appId: string,
    newStatus: ApplicationStatus,
    notes: string
  ) => {
    setIsSavingReview(true);
    try {
      const res = await authFetch(`/api/admin/membership-applications/${appId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          internalNotes: notes,
          reviewNotes: notes
        })
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to update status');

      const { emailDispatch: _unused, ...updated } = payload;
      setApplications(prev => prev.map(a => (a.id === appId ? updated : a)));
      if (selectedApp && selectedApp.id === appId) {
        setSelectedApp(updated);
      }
      triggerRealtimeSync();
      if (newStatus === 'Approved') fetchMembers();
      addToast(`Membership application marked as ${newStatus}.`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Error updating membership status', 'error');
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleStatusUpdate = async (appId: string, newStatus: ApplicationStatus, notes: string) => {
    if (newStatus === 'Approved') {
      const targetApp = applications.find(a => a.id === appId) || selectedApp;
      if (targetApp) {
        openApprovalDecisionModal(targetApp, notes, false);
        return;
      }
    }
    await executeStatusUpdate(appId, newStatus, notes);
  };

  const confirmDeleteApplication = async () => {
    if (!deleteAppCandidate) return;
    try {
      const res = await authFetch(`/api/admin/membership-applications/${deleteAppCandidate.id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Deletion failed');
      setApplications(prev => prev.filter(a => a.id !== deleteAppCandidate.id));
      if (selectedApp?.id === deleteAppCandidate.id) setSelectedApp(null);
      setDeleteAppCandidate(null);
      triggerRealtimeSync();
      addToast('Membership application record deleted.', 'info');
    } catch (err: any) {
      addToast(err.message || 'Error deleting membership application', 'error');
    }
  };

  const handleExportCSV = async () => {
    try {
      const res = await authFetch('/api/admin/membership-applications/export/csv');
      if (!res.ok) throw new Error('Failed to export CSV');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'nexgen-membership-applications.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      addToast('Membership CSV exported successfully.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not export CSV', 'error');
    }
  };

  const openAppointmentLetterModal = async (params: {
    id: string;
    applicationId?: string;
    volunteerId?: string;
    referenceCode: string;
    fullName: string;
    email?: string;
    phone?: string;
    city?: string;
    preferredRole?: string;
    membershipTier?: string;
    photoUrl?: string;
  }) => {
    setOpeningLetterForId(params.id);
    let foundLetter: AppointmentLetter | null = null;
    try {
      const res = await authFetch(
        `/api/admin/appointment-letters?search=${encodeURIComponent(params.referenceCode)}`
      );
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          foundLetter =
            list.find(
              (item: AppointmentLetter) =>
                (params.applicationId && item.applicationId === params.applicationId) ||
                item.referenceCode?.toUpperCase() === params.referenceCode.toUpperCase()
            ) || null;
        }
      }
    } catch {
      // fallback to create mode
    } finally {
      setOpeningLetterForId(null);
    }

    setExistingAppointmentLetter(foundLetter);
    setAppointmentSeed({
      applicationId: params.applicationId,
      volunteerId: params.volunteerId,
      referenceCode: params.referenceCode,
      fullName: params.fullName,
      email: params.email,
      phone: params.phone,
      city: params.city,
      preferredRole: params.preferredRole,
      membershipTier: params.membershipTier,
      photoUrl: params.photoUrl
    });
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberForm.fullName.trim() || !newMemberForm.email.trim()) {
      addToast('Full name and email are required.', 'error');
      return;
    }
    setSavingMember(true);
    try {
      const res = await authFetch('/api/admin/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newMemberForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add member');
      setMembers(prev => [data, ...prev]);
      setIsCreatingMember(false);
      setNewMemberForm({
        fullName: '',
        email: '',
        phone: '',
        city: 'Sialkot',
        country: 'Pakistan',
        institutionOrOrg: '',
        profession: '',
        membershipTier: 'General Member',
        committee: 'Women Empowerment & Leadership Wing',
        engagementMode: 'Hybrid (In-Person & Virtual)',
        status: 'Active',
        notes: ''
      });
      addToast(`Inducted ${data.fullName} (${data.membershipNumber}) into Members Directory!`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Error creating member', 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const handleUpdateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setSavingMember(true);
    try {
      const res = await authFetch(`/api/admin/members/${editingMember.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingMember)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update member');
      setMembers(prev => prev.map(m => (m.id === editingMember.id ? data : m)));
      setEditingMember(null);
      addToast('Member profile updated successfully.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Error updating member', 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const confirmDeleteMember = async () => {
    if (!deleteMemberCandidate) return;
    try {
      const res = await authFetch(`/api/admin/members/${deleteMemberCandidate.id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Deletion failed');
      setMembers(prev => prev.filter(m => m.id !== deleteMemberCandidate.id));
      if (editingMember?.id === deleteMemberCandidate.id) setEditingMember(null);
      setDeleteMemberCandidate(null);
      addToast('Member removed from directory.', 'info');
    } catch (err: any) {
      addToast(err.message || 'Error deleting member', 'error');
    }
  };

  const uniqueCities = useMemo(
    () => Array.from(new Set(applications.map(a => a.city).filter(Boolean))),
    [applications]
  );

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return applications.filter(a => {
      const matchesStatus = statusFilter === 'All' || a.status === statusFilter;
      const matchesTier = tierFilter === 'All' || a.membershipTier === tierFilter;
      const matchesCommittee = committeeFilter === 'All' || a.preferredCommittee === committeeFilter;
      const matchesCity = cityFilter === 'All' || a.city === cityFilter;
      const matchesSearch =
        !q ||
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.referenceCode.toLowerCase().includes(q) ||
        (a.institutionOrOrg && a.institutionOrOrg.toLowerCase().includes(q)) ||
        (a.membershipTier && a.membershipTier.toLowerCase().includes(q));
      return matchesStatus && matchesTier && matchesCommittee && matchesCity && matchesSearch;
    });
  }, [applications, appSearch, statusFilter, tierFilter, committeeFilter, cityFilter]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter(m => {
      const matchesStatus = memberStatusFilter === 'All' || m.status === memberStatusFilter;
      const matchesTier = memberTierFilter === 'All' || m.membershipTier === memberTierFilter;
      const matchesSearch =
        !q ||
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.membershipNumber.toLowerCase().includes(q) ||
        m.city.toLowerCase().includes(q) ||
        m.committee.toLowerCase().includes(q) ||
        (m.institutionOrOrg && m.institutionOrOrg.toLowerCase().includes(q));
      return matchesStatus && matchesTier && matchesSearch;
    });
  }, [members, memberSearch, memberStatusFilter, memberTierFilter]);

  const pendingCount = applications.filter(a => a.status === 'Pending').length;
  const underReviewCount = applications.filter(a => a.status === 'Under Review').length;
  const approvedCount = applications.filter(a => a.status === 'Approved').length;
  const activeMembersCount = members.filter(m => m.status === 'Active').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Membership Management &amp; Member Directory
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review membership applications, assign tiers &amp; committees, issue Member IDs &amp; Appointment Letters, and manage active council members.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSubTab === 'applications' ? (
            <button
              type="button"
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export CSV</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsCreatingMember(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Induct Member</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              fetchApplications();
              fetchMembers();
            }}
            className="px-3.5 py-2 rounded-xl bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900 transition-colors cursor-pointer"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Applications</span>
            <FileCheck2 className="w-4 h-4 text-indigo-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{applications.length}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{underReviewCount} under committee review</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Queue</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{pendingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Awaiting initial screening</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Approved Intake</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{approvedCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Eligible for ID &amp; Letter</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">Active Members</span>
            <BadgeCheck className="w-4 h-4 text-indigo-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{activeMembersCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{members.length} total in directory</p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-1">
        <button
          type="button"
          onClick={() => setActiveSubTab('applications')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            activeSubTab === 'applications'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>Membership Applications</span>
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
              {pendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('directory')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-colors cursor-pointer ${
            activeSubTab === 'directory'
              ? 'bg-indigo-950 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Official Members Directory</span>
          <span className="px-1.5 py-0.5 rounded-full bg-white/15 border border-current/20 text-[10px] font-bold">
            {members.length}
          </span>
        </button>
      </div>

      {/* SUB-TAB 1: MEMBERSHIP APPLICATIONS */}
      {activeSubTab === 'applications' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row items-center justify-between gap-3">
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={appSearch}
                onChange={e => setAppSearch(e.target.value)}
                placeholder="Search name, ref, email, org..."
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Statuses ({applications.length})</option>
                <option value="Pending">Pending ({pendingCount})</option>
                <option value="Under Review">Under Review ({underReviewCount})</option>
                <option value="Approved">Approved ({approvedCount})</option>
                <option value="Rejected">Rejected ({applications.filter(a => a.status === 'Rejected').length})</option>
              </select>

              <select
                value={tierFilter}
                onChange={e => setTierFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Tiers</option>
                {TIER_OPTIONS.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>

              <select
                value={committeeFilter}
                onChange={e => setCommitteeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white max-w-[200px]"
              >
                <option value="All">All Wings / Committees</option>
                {COMMITTEE_OPTIONS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select
                value={cityFilter}
                onChange={e => setCityFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Cities</option>
                {uniqueCities.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Reference</th>
                    <th className="py-3 px-4 font-semibold">Applicant</th>
                    <th className="py-3 px-4 font-semibold">Institution &amp; Role</th>
                    <th className="py-3 px-4 font-semibold">Tier &amp; Wing</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {loadingApps ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        Loading membership applications...
                      </td>
                    </tr>
                  ) : filteredApps.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        No membership applications match your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredApps.map(app => (
                      <tr key={app.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-mono font-semibold text-indigo-950 whitespace-nowrap">
                          {app.referenceCode}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {(app.idCardPhotoUrl || app.avatar) && (
                              <img
                                src={app.idCardPhotoUrl || app.avatar}
                                alt={app.fullName}
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            )}
                            <div>
                              <div className="flex items-center gap-1.5">
                                <strong className="text-slate-900 text-xs">{app.fullName}</strong>
                                {app.idCardIssued && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9.5px] font-semibold">
                                    ID Issued
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-500 block">{app.email}</span>
                              <span className="text-[10px] text-slate-400 block">
                                {app.phone} • {app.city}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-slate-800 block">{app.institutionOrOrg}</span>
                          <span className="text-[10px] text-slate-500 block">{app.profession}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 font-semibold text-[11px] border border-indigo-100">
                            {app.membershipTier}
                          </span>
                          <span className="text-[10px] text-slate-500 block mt-0.5">{app.preferredCommittee}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                app.status === 'Approved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : app.status === 'Under Review'
                                  ? 'bg-amber-100 text-amber-900'
                                  : app.status === 'Rejected'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {app.status === 'Approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                              {app.status === 'Under Review' && <Clock className="w-3 h-3 text-amber-600" />}
                              {app.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                              <span>{app.status}</span>
                            </span>
                            {app.paymentStatus && (
                              <div>
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-bold ${
                                    app.paymentStatus === 'Verified'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : 'bg-amber-50 text-amber-900 border border-amber-200'
                                  }`}
                                >
                                  {app.paymentStatus === 'Verified' ? <ShieldCheck className="w-3 h-3 text-emerald-600" /> : <Clock className="w-3 h-3 text-amber-600" />}
                                  <span>Fee {app.paymentStatus === 'Verified' ? 'Paid (2k)' : 'Pending'}</span>
                                </span>
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {app.status !== 'Approved' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openApprovalDecisionModal(app, app.internalNotes || app.reviewNotes || '', false)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Approve</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAppointmentLetterModal({
                                      id: app.id,
                                      applicationId: app.id,
                                      referenceCode: app.referenceCode,
                                      fullName: app.fullName,
                                      email: app.email,
                                      phone: app.phone,
                                      city: app.city,
                                      preferredRole: app.preferredCommittee,
                                      membershipTier: app.membershipTier,
                                      photoUrl: app.idCardPhotoUrl || app.avatar
                                    })
                                  }
                                  disabled={openingLetterForId === app.id}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-800 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  <ScrollText className="w-3.5 h-3.5 text-amber-300" />
                                  <span>{openingLetterForId === app.id ? 'Opening...' : 'Letter'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setIdCardSubject({
                                      id: app.id,
                                      fullName: app.fullName,
                                      email: app.email,
                                      phone: app.phone,
                                      city: app.city,
                                      assignedRole: app.preferredCommittee || 'Council Member',
                                      assignedProgram: app.institutionOrOrg,
                                      membershipTier: app.membershipTier,
                                      referenceCode: app.referenceCode,
                                      joinedDate: app.createdAt,
                                      status: 'Active',
                                      avatar: app.idCardPhotoUrl || app.avatar
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-amber-300 border border-indigo-900 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Award className="w-3.5 h-3.5 text-amber-300" />
                                  <span>ID Card</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openApprovalDecisionModal(app, app.internalNotes || app.reviewNotes || '', true)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <Mail className="w-3.5 h-3.5 text-amber-700" />
                                  <span>Welcome Email</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openDossier(app)}
                              className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-950 font-semibold transition-colors cursor-pointer"
                              title="View Full Membership Dossier"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteAppCandidate(app)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete Application"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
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

      {/* SUB-TAB 2: OFFICIAL MEMBERS DIRECTORY */}
      {activeSubTab === 'directory' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memberSearch}
                onChange={e => setMemberSearch(e.target.value)}
                placeholder="Search member ID, name, committee, org..."
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              <select
                value={memberStatusFilter}
                onChange={e => setMemberStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="On Leave">On Leave</option>
                <option value="Alumni">Alumni</option>
                <option value="Suspended">Suspended</option>
              </select>

              <select
                value={memberTierFilter}
                onChange={e => setMemberTierFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium bg-white"
              >
                <option value="All">All Membership Tiers</option>
                {TIER_OPTIONS.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Member ID</th>
                    <th className="py-3 px-4 font-semibold">Member</th>
                    <th className="py-3 px-4 font-semibold">Tier &amp; Wing</th>
                    <th className="py-3 px-4 font-semibold">Institution / Chapter</th>
                    <th className="py-3 px-4 font-semibold">Tenure &amp; Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {loadingMembers ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        Loading official members directory...
                      </td>
                    </tr>
                  ) : filteredMembers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        No inducted members found. Approve a membership application or click &quot;Induct Member&quot;.
                      </td>
                    </tr>
                  ) : (
                    filteredMembers.map(member => (
                      <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-mono font-bold text-indigo-950 block">{member.membershipNumber}</span>
                          {member.referenceCode && member.referenceCode !== member.membershipNumber && (
                            <span className="text-[10px] font-mono text-slate-400 block">{member.referenceCode}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {(member.idCardPhotoUrl || member.avatar) && (
                              <img
                                src={member.idCardPhotoUrl || member.avatar}
                                alt={member.fullName}
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            )}
                            <div>
                              <strong className="text-slate-900 block text-xs">{member.fullName}</strong>
                              <span className="text-[11px] text-slate-500 block">{member.email}</span>
                              <span className="text-[10px] text-slate-400 block">{member.phone}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 font-semibold text-[11px] border border-amber-200">
                            {member.membershipTier}
                          </span>
                          <span className="text-[10px] text-slate-600 block mt-0.5">{member.committee}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-slate-800 block">{member.institutionOrOrg || 'Independent'}</span>
                          <span className="text-[10px] text-slate-500 block">
                            {member.city}{member.country ? `, ${member.country}` : ''}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              member.status === 'Active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : member.status === 'On Leave'
                                ? 'bg-amber-100 text-amber-900'
                                : member.status === 'Suspended'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {member.status}
                          </span>
                          <span className="text-[10px] text-slate-400 block mt-1">
                            Joined {member.joinedDate}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openAppointmentLetterModal({
                                  id: member.id,
                                  applicationId: member.applicationId,
                                  volunteerId: member.id,
                                  referenceCode: member.referenceCode || member.membershipNumber,
                                  fullName: member.fullName,
                                  email: member.email,
                                  phone: member.phone,
                                  city: member.city,
                                  preferredRole: member.committee,
                                  membershipTier: member.membershipTier,
                                  photoUrl: member.idCardPhotoUrl || member.avatar
                                })
                              }
                              disabled={openingLetterForId === member.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              <ScrollText className="w-3.5 h-3.5" />
                              <span>{openingLetterForId === member.id ? 'Opening...' : 'Letter'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setIdCardSubject({
                                  id: member.id,
                                  fullName: member.fullName,
                                  email: member.email,
                                  phone: member.phone,
                                  city: member.city,
                                  assignedRole: member.committee,
                                  assignedProgram: member.institutionOrOrg,
                                  membershipTier: member.membershipTier,
                                  referenceCode: member.referenceCode || member.membershipNumber,
                                  joinedDate: member.joinedDate,
                                  status: member.status === 'Active' ? 'Active' : member.status === 'Alumni' ? 'Alumni' : 'On Leave',
                                  avatar: member.idCardPhotoUrl || member.avatar
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-amber-300 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>ID Card</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMember({ ...member })}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                              title="Edit Member"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMemberCandidate(member)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Remove Member"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

      {/* FULL MEMBERSHIP DOSSIER MODAL */}
      {selectedApp && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 sm:p-8 space-y-6 shadow-2xl relative my-8 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setSelectedApp(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 p-2 rounded-full cursor-pointer"
              aria-label="Close dossier"
            >
              ✕
            </button>

            <div className="border-b border-slate-200 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3.5">
                  {(selectedApp.idCardPhotoUrl || selectedApp.avatar) && (
                    <img
                      src={selectedApp.idCardPhotoUrl || selectedApp.avatar}
                      alt={selectedApp.fullName}
                      className="w-14 h-14 rounded-full object-cover border-2 border-indigo-950/20 shrink-0"
                    />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 uppercase">
                        {selectedApp.referenceCode}
                      </span>
                      <span className="text-xs font-bold text-amber-900 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200">
                        {selectedApp.membershipTier}
                      </span>
                    </div>
                    <h3 className="text-2xl font-serif font-bold text-slate-900 mt-1">
                      {selectedApp.fullName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Applied on {new Date(selectedApp.submittedAt || selectedApp.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    selectedApp.status === 'Approved'
                      ? 'bg-emerald-100 text-emerald-800'
                      : selectedApp.status === 'Under Review'
                      ? 'bg-amber-100 text-amber-900'
                      : selectedApp.status === 'Rejected'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Status: {selectedApp.status}
                </span>
              </div>
            </div>

            <div className="space-y-5 text-xs text-slate-700">
              {/* Block 1 */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px] block">
                  1. Identity &amp; Chapter Profile
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <span className="text-slate-400 block">Email:</span>
                    <strong className="text-slate-900 truncate block">{selectedApp.email}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Phone:</span>
                    <strong className="text-slate-900">{selectedApp.phone}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Location:</span>
                    <strong className="text-slate-900">
                      {selectedApp.city}{selectedApp.country ? `, ${selectedApp.country}` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">DOB / Gender:</span>
                    <strong className="text-slate-900">{selectedApp.dateOfBirth || '—'} ({selectedApp.gender || '—'})</strong>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {selectedApp.cnicOrId && (
                    <div>
                      <span className="text-slate-400">CNIC / Student ID: </span>
                      <strong className="font-mono text-slate-900">{selectedApp.cnicOrId}</strong>
                    </div>
                  )}
                  {selectedApp.linkedinUrl && (
                    <div>
                      <span className="text-slate-400">Profile Link: </span>
                      <a
                        href={selectedApp.linkedinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-indigo-800 underline inline-flex items-center gap-1"
                      >
                        <span>Open Profile</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Block 2 */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px] block">
                  2. Academic, Organization &amp; Credentials
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <span className="text-slate-400 block">Institution / Org:</span>
                    <strong className="text-slate-900 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>{selectedApp.institutionOrOrg}</span>
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Profession / Major:</span>
                    <strong className="text-slate-900">{selectedApp.profession}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Education &amp; Experience:</span>
                    <strong className="text-slate-900">
                      {selectedApp.educationLevel || '—'} · {selectedApp.experienceLevel || '—'}
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 block mb-1">Core Competencies:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(selectedApp.competencies || []).map((c, i) => (
                      <span key={i} className="px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-800 font-medium">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
                {selectedApp.leadershipTrackRecord && (
                  <div className="pt-1">
                    <span className="text-slate-400 block mb-0.5">Leadership Track Record:</span>
                    <p className="bg-white p-2.5 rounded-xl border border-slate-200 text-slate-700 leading-relaxed">
                      {selectedApp.leadershipTrackRecord}
                    </p>
                  </div>
                )}
              </div>

              {/* Block 3 */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <span className="font-bold text-slate-900 uppercase tracking-wider text-[11px] block">
                  3. Membership Tier, Vision &amp; 12-Month Plan
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-400 block">Requested Tier:</span>
                    <strong className="text-indigo-950">{selectedApp.membershipTier}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Preferred Wing:</span>
                    <strong className="text-slate-900">{selectedApp.preferredCommittee}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Engagement &amp; Time:</span>
                    <strong className="text-slate-900">
                      {selectedApp.engagementMode} · {selectedApp.monthlyCommitment}
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 block mb-1">Statement of Purpose:</span>
                  <p className="bg-white p-3 rounded-xl border border-slate-200 text-slate-800 leading-relaxed">
                    {selectedApp.whyJoin}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400 block mb-1">12-Month Contribution Plan:</span>
                  <p className="bg-white p-3 rounded-xl border border-slate-200 text-slate-800 leading-relaxed">
                    {selectedApp.contributionPlan}
                  </p>
                </div>
                {(selectedApp.soughtBenefits || []).length > 0 && (
                  <div>
                    <span className="text-slate-400 block mb-1">Desired Programs &amp; Benefits:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedApp.soughtBenefits.map((b, i) => (
                        <span key={i} className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-950 font-medium">
                          {b}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {(selectedApp.referralSource || selectedApp.referredBy) && (
                  <div className="text-[11px] text-slate-600">
                    Referral: <strong>{selectedApp.referralSource || '—'}</strong>
                    {selectedApp.referredBy ? ` (${selectedApp.referredBy})` : ''}
                  </div>
                )}
              </div>

              {/* Block 4: Membership Fee & Payment Invoice Summary */}
              <div className="bg-emerald-950/5 p-4 rounded-2xl border border-emerald-900/15 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-950 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-emerald-700" />
                    <span>4. Membership Fee Payment &amp; Invoice Status</span>
                  </span>
                  {selectedApp.paymentStatus && (
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      selectedApp.paymentStatus === 'Verified'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}>
                      {selectedApp.paymentStatus === 'Verified' ? 'Paid & Verified' : 'Pending Verification'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-3.5 rounded-xl border border-emerald-900/10 text-xs">
                  <div>
                    <span className="text-slate-400 block">Invoice #:</span>
                    <strong className="font-mono text-slate-900">{selectedApp.paymentInvoiceNumber || 'INV-NG-2026-UNPAID'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Receipt #:</span>
                    <strong className="font-mono text-emerald-800">{selectedApp.paymentReceiptNumber || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Amount (PKR):</span>
                    <strong className="text-slate-900">PKR {selectedApp.paymentAmountPkr || 2000}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Transaction ID (TID):</span>
                    <strong className="font-mono text-indigo-900">{selectedApp.paymentTransactionId || 'Awaiting TID'}</strong>
                  </div>
                </div>

                {selectedApp.paymentProofUrl && (
                  <div className="flex items-center justify-between bg-white p-2.5 rounded-xl border border-slate-200">
                    <span className="text-[11px] text-slate-600">Payment Screenshot Uploaded</span>
                    <a
                      href={selectedApp.paymentProofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-indigo-800 font-semibold underline inline-flex items-center gap-1"
                    >
                      <span>View Proof</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptModalData({
                        invoiceNumber: selectedApp.paymentInvoiceNumber || 'INV-NG-2026-0000',
                        receiptNumber: selectedApp.paymentReceiptNumber,
                        referenceCode: selectedApp.referenceCode,
                        payerName: selectedApp.fullName,
                        payerEmail: selectedApp.email,
                        payerPhone: selectedApp.phone,
                        payerCity: selectedApp.city,
                        purpose: `Membership Fee (${selectedApp.membershipTier})`,
                        amountPkr: selectedApp.paymentAmountPkr || 2000,
                        channel: selectedApp.paymentChannel || 'Easypaisa / Bank Transfer',
                        transactionId: selectedApp.paymentTransactionId,
                        status: selectedApp.paymentStatus || 'Pending Verification',
                        createdAt: selectedApp.createdAt
                      });
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5 text-amber-300" />
                    <span>View / Print Official Invoice &amp; Receipt</span>
                  </button>
                </div>
              </div>

              {/* Committee Review Action */}
              <div className="bg-indigo-900/5 p-5 rounded-2xl border border-indigo-900/10 space-y-4">
                <span className="font-bold text-indigo-950 uppercase tracking-wider text-xs block">
                  Membership Committee Review &amp; Determination
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Application Status:
                    </label>
                    <select
                      value={editingStatus}
                      onChange={e => setEditingStatus(e.target.value as ApplicationStatus)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-indigo-300"
                    >
                      <option value="Pending">Pending (Queue)</option>
                      <option value="Under Review">Under Review (Committee)</option>
                      <option value="Approved">Approved (Induct into Members Directory)</option>
                      <option value="Rejected">Rejected (Declined)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      Committee Review Notes:
                    </label>
                    <textarea
                      rows={2}
                      value={reviewNotes}
                      onChange={e => setReviewNotes(e.target.value)}
                      placeholder="e.g. Strong campus leadership record; approved for Chapter Ambassador tier."
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs focus:ring-2 focus:ring-indigo-300"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="text-[11px] text-slate-500">
                    * Choosing Approved will induct the applicant into the Members Directory and offer Welcome Email options.
                  </span>
                  <button
                    type="button"
                    disabled={isSavingReview}
                    onClick={() => handleStatusUpdate(selectedApp.id, editingStatus, reviewNotes)}
                    className="px-5 py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer disabled:opacity-50"
                  >
                    {isSavingReview
                      ? 'Saving...'
                      : editingStatus === 'Approved'
                      ? 'Continue to Approval Options →'
                      : 'Save Review & Update Status'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* INDUCT NEW MEMBER MODAL */}
      {isCreatingMember && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 space-y-5 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-serif font-bold text-slate-900">Induct Official Council Member</h3>
                <p className="text-xs text-slate-500">Directly register a member with an official NXG-M member number.</p>
              </div>
              <button onClick={() => setIsCreatingMember(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>
            <form onSubmit={handleCreateMember} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={newMemberForm.fullName}
                    onChange={e => setNewMemberForm({ ...newMemberForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={newMemberForm.email}
                    onChange={e => setNewMemberForm({ ...newMemberForm, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={newMemberForm.phone}
                    onChange={e => setNewMemberForm({ ...newMemberForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={newMemberForm.city}
                    onChange={e => setNewMemberForm({ ...newMemberForm, city: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Institution / Org</label>
                  <input
                    type="text"
                    value={newMemberForm.institutionOrOrg}
                    onChange={e => setNewMemberForm({ ...newMemberForm, institutionOrOrg: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Profession</label>
                  <input
                    type="text"
                    value={newMemberForm.profession}
                    onChange={e => setNewMemberForm({ ...newMemberForm, profession: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Membership Tier</label>
                  <select
                    value={newMemberForm.membershipTier}
                    onChange={e => setNewMemberForm({ ...newMemberForm, membershipTier: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {TIER_OPTIONS.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assigned Wing / Committee</label>
                  <select
                    value={newMemberForm.committee}
                    onChange={e => setNewMemberForm({ ...newMemberForm, committee: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {COMMITTEE_OPTIONS.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Internal Notes</label>
                <textarea
                  rows={2}
                  value={newMemberForm.notes}
                  onChange={e => setNewMemberForm({ ...newMemberForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setIsCreatingMember(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingMember} className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer disabled:opacity-50">
                  {savingMember ? 'Inducting...' : 'Register Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MEMBER MODAL */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 space-y-5 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-[11px] font-bold text-indigo-800">{editingMember.membershipNumber}</span>
                <h3 className="text-lg font-serif font-bold text-slate-900">Edit Member Profile</h3>
              </div>
              <button onClick={() => setEditingMember(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
            </div>
            <form onSubmit={handleUpdateMember} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editingMember.fullName}
                    onChange={e => setEditingMember({ ...editingMember, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editingMember.phone}
                    onChange={e => setEditingMember({ ...editingMember, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={editingMember.city}
                    onChange={e => setEditingMember({ ...editingMember, city: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={editingMember.status}
                    onChange={e => setEditingMember({ ...editingMember, status: e.target.value as CouncilMember['status'] })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="On Leave">On Leave</option>
                    <option value="Alumni">Alumni</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Membership Tier</label>
                  <select
                    value={editingMember.membershipTier}
                    onChange={e => setEditingMember({ ...editingMember, membershipTier: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {TIER_OPTIONS.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Wing / Committee</label>
                  <select
                    value={editingMember.committee}
                    onChange={e => setEditingMember({ ...editingMember, committee: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {COMMITTEE_OPTIONS.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Institution / Org</label>
                  <input
                    type="text"
                    value={editingMember.institutionOrOrg || ''}
                    onChange={e => setEditingMember({ ...editingMember, institutionOrOrg: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Renewal Date</label>
                  <input
                    type="date"
                    value={editingMember.renewalDate || ''}
                    onChange={e => setEditingMember({ ...editingMember, renewalDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editingMember.notes || ''}
                  onChange={e => setEditingMember({ ...editingMember, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setEditingMember(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingMember} className="px-5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer disabled:opacity-50">
                  {savingMember ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* APPROVAL MODAL */}
      <MembershipApprovalModal
        application={approvalModalApp}
        initialNotes={approvalNotes}
        isResendOnly={isResendOnly}
        onClose={() => setApprovalModalApp(null)}
        onCompleted={(updated) => {
          setApplications(prev => prev.map(a => (a.id === updated.id ? updated : a)));
          if (selectedApp && selectedApp.id === updated.id) {
            setSelectedApp(updated);
          }
          fetchMembers();
        }}
      />

      {/* DELETE APPLICATION MODAL */}
      {deleteAppCandidate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
            <div className="text-center space-y-1">
              <h4 className="font-serif font-bold text-lg text-slate-900">Delete Membership Application?</h4>
              <p className="text-xs text-slate-500">
                Delete application for <strong>{deleteAppCandidate.fullName}</strong> ({deleteAppCandidate.referenceCode})? This cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setDeleteAppCandidate(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteApplication}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE MEMBER MODAL */}
      {deleteMemberCandidate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
            <div className="text-center space-y-1">
              <h4 className="font-serif font-bold text-lg text-slate-900">Remove Official Member?</h4>
              <p className="text-xs text-slate-500">
                Remove <strong>{deleteMemberCandidate.fullName}</strong> ({deleteMemberCandidate.membershipNumber}) from the Members Directory?
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setDeleteMemberCandidate(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteMember}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Yes, Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ID CARD MODAL */}
      {idCardSubject && (
        <VolunteerIdCardModal
          volunteer={idCardSubject}
          isAdmin={true}
          onClose={() => setIdCardSubject(null)}
        />
      )}

      {/* APPOINTMENT LETTER MODAL */}
      <AppointmentLetterModal
        open={Boolean(appointmentSeed || existingAppointmentLetter)}
        onClose={() => {
          setAppointmentSeed(null);
          setExistingAppointmentLetter(null);
        }}
        existingLetter={existingAppointmentLetter}
        applicantSeed={appointmentSeed}
        onSaved={(saved) => setExistingAppointmentLetter(saved)}
      />

      {/* PAYMENT RECEIPT MODAL */}
      {receiptModalData && (
        <PaymentReceiptModal
          receipt={receiptModalData}
          onClose={() => setReceiptModalData(null)}
        />
      )}
    </div>
  );
};
