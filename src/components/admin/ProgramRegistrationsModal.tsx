import React, { useState, useEffect } from 'react';
import {
  X,
  Users,
  Search,
  CheckCircle,
  XCircle,
  Clock,
  Download,
  Mail,
  Phone,
  Calendar,
  ExternalLink,
  Trash2
} from 'lucide-react';
import { Program, ProgramRegistration } from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';

interface ProgramRegistrationsModalProps {
  program?: Program | null; // if null, show all program registrations across all programs
  onClose: () => void;
}

export const ProgramRegistrationsModal: React.FC<ProgramRegistrationsModalProps> = ({
  program,
  onClose
}) => {
  const { addToast } = useApp();
  const [registrations, setRegistrations] = useState<ProgramRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  const fetchRegistrations = async () => {
    try {
      setLoading(true);
      const res = await authFetch('/api/program-registrations');
      const data = await res.json();
      if (res.ok) {
        let list: ProgramRegistration[] = data.registrations || [];
        if (program) {
          list = list.filter(r => r.programId === program.id);
        }
        setRegistrations(list);
      }
    } catch (err) {
      console.error('Failed to fetch registrations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRegistrations();
  }, [program]);

  const handleUpdateStatus = async (id: string, status: 'Pending' | 'Accepted' | 'Waitlisted' | 'Cancelled') => {
    try {
      const res = await authFetch(`/api/program-registrations/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status');

      addToast(`Application status updated to ${status}`, 'success');
      fetchRegistrations();
    } catch (err: any) {
      addToast(err.message || 'Error updating status', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this application?')) return;
    try {
      const res = await authFetch(`/api/program-registrations/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        addToast('Application deleted', 'info');
        fetchRegistrations();
      }
    } catch (err) {
      addToast('Error deleting application', 'error');
    }
  };

  const filtered = registrations.filter(r => {
    const matchesSearch =
      r.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.registrationCode && r.registrationCode.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesStatus = statusFilter === 'All' || r.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-5xl w-full h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-indigo-600" />
              <h2 className="font-serif font-bold text-lg text-slate-900">
                {program ? `Applications: ${program.title}` : 'All Program Applications & Enrollments'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Review cohort applicants, approve delegates, and export admission rosters.
            </p>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-200/50 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="p-4 bg-white border-b border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search applicant name, email or code..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
            {['All', 'Pending', 'Approved', 'Rejected', 'Waitlisted'].map(st => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  statusFilter === st
                    ? 'bg-indigo-950 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto p-4 bg-slate-50">
          {loading && registrations.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-xs">Loading applications...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-xs">
              <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">No applications found</p>
              <p className="text-slate-400 mt-1">Applications submitted by users will appear here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map(reg => (
                <div
                  key={reg.id}
                  className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-serif font-bold text-slate-900 text-sm">{reg.fullName}</span>
                      <span className="font-mono text-[11px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded font-semibold">
                        {reg.registrationCode || reg.id}
                      </span>
                      {!program && (
                        <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          {reg.programTitle}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-1">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <a href={`mailto:${reg.email}`} className="hover:underline text-indigo-600">{reg.email}</a>
                      </span>
                      <span className="flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <a href={`tel:${reg.phone}`} className="hover:underline">{reg.phone}</a>
                      </span>
                      {reg.city && <span>City: {reg.city}</span>}
                      <span className="flex items-center gap-1 text-[11px] text-slate-400">
                        <Calendar className="w-3 h-3" />
                        {new Date(reg.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    {reg.answers && Object.keys(reg.answers).length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                        {Object.entries(reg.answers).map(([k, v]) => (
                          <div key={k}>
                            <strong className="text-slate-800">{k}:</strong> {String(v)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        reg.status === 'Accepted'
                          ? 'bg-emerald-50 text-emerald-700'
                          : reg.status === 'Cancelled'
                          ? 'bg-rose-50 text-rose-700'
                          : reg.status === 'Waitlisted'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {reg.status || 'Pending'}
                    </span>

                    <button
                      onClick={() => handleUpdateStatus(reg.id, 'Accepted')}
                      className="p-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg transition"
                      title="Accept Application"
                    >
                      <CheckCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleUpdateStatus(reg.id, 'Waitlisted')}
                      className="p-1.5 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg transition"
                      title="Waitlist Application"
                    >
                      <Clock className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleUpdateStatus(reg.id, 'Cancelled')}
                      className="p-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg transition"
                      title="Cancel Application"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(reg.id)}
                      className="p-1.5 bg-slate-100 text-slate-500 hover:bg-rose-50 hover:text-rose-600 rounded-lg transition"
                      title="Delete Application"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
