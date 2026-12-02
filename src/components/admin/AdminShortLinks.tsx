import React, { useState, useEffect } from 'react';
import {
  Link as LinkIcon,
  Plus,
  Copy,
  Check,
  ExternalLink,
  BarChart2,
  Trash2,
  Edit3,
  RefreshCw,
  Search,
  Filter,
  QrCode,
  Globe,
  Smartphone,
  Monitor,
  Calendar,
  AlertCircle
} from 'lucide-react';
import { ShortLink, ShortLinkCategory } from '../../types';
import { useApp } from '../../context/AppContext';

export const AdminShortLinks: React.FC = () => {
  const { events, programs } = useApp();
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const [analyticsLink, setAnalyticsLink] = useState<ShortLink | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Form state
  const [targetUrl, setTargetUrl] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ShortLinkCategory>('General');
  const [utmSource, setUtmSource] = useState('');
  const [utmMedium, setUtmMedium] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [status, setStatus] = useState<'Active' | 'Paused'>('Active');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const categories: ShortLinkCategory[] = ['General', 'Program Form', 'Event Form', 'Meeting', 'Campaign', 'Social'];

  const fetchLinks = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/short-links', { credentials: 'include' });
      const data = await res.json();
      if (res.ok) {
        setLinks(data.shortLinks || []);
      }
    } catch (err) {
      console.error('Failed to fetch short links:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLinks();
  }, []);

  const handleOpenCreate = () => {
    setEditingLink(null);
    setTargetUrl('');
    setCustomCode('');
    setTitle('');
    setCategory('General');
    setUtmSource('');
    setUtmMedium('');
    setUtmCampaign('');
    setExpiresAt('');
    setStatus('Active');
    setFormError('');
    setIsCreateModalOpen(true);
  };

  const handleOpenEdit = (link: ShortLink) => {
    setEditingLink(link);
    setTargetUrl(link.targetUrl);
    setCustomCode(link.code);
    setTitle(link.title);
    setCategory(link.category || 'General');
    setUtmSource(link.utmSource || '');
    setUtmMedium(link.utmMedium || '');
    setUtmCampaign(link.utmCampaign || '');
    setExpiresAt(link.expiresAt ? link.expiresAt.split('T')[0] : '');
    setStatus(link.status || 'Active');
    setFormError('');
    setIsCreateModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl.trim()) {
      setFormError('Target URL is required.');
      return;
    }

    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        targetUrl: targetUrl.trim(),
        customCode: customCode.trim() || undefined,
        title: title.trim() || targetUrl.trim(),
        category,
        utmSource: utmSource.trim() || undefined,
        utmMedium: utmMedium.trim() || undefined,
        utmCampaign: utmCampaign.trim() || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        status
      };

      let res;
      if (editingLink) {
        res = await fetch(`/api/short-links/${editingLink.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch('/api/short-links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save short link.');
      }

      setIsCreateModalOpen(false);
      fetchLinks();
    } catch (err: any) {
      setFormError(err.message || 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this short link?')) return;
    try {
      const res = await fetch(`/api/short-links/${id}`, {
        method: 'DELETE',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include'
      });
      if (res.ok) {
        fetchLinks();
        if (analyticsLink?.id === id) setAnalyticsLink(null);
      }
    } catch (err) {
      console.error('Failed to delete link:', err);
    }
  };

  const handleResetStats = async (id: string) => {
    if (!confirm('Reset all click stats and analytics for this link?')) return;
    try {
      const res = await fetch(`/api/short-links/${id}/reset-stats`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include'
      });
      const data = await res.json();
      if (res.ok && data.link) {
        fetchLinks();
        if (analyticsLink?.id === id) setAnalyticsLink(data.link);
      }
    } catch (err) {
      console.error('Failed to reset stats:', err);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filteredLinks = links.filter(link => {
    const matchesSearch =
      link.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      link.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      link.targetUrl.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === 'All' || link.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  const getFullShortUrl = (code: string) => {
    const origin = window.location.origin;
    return `${origin}/${code}`;
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <LinkIcon className="w-6 h-6 text-indigo-600" />
            URL Shortener & Analytics
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Create branded short links, attach UTM parameters, and track real-time click analytics.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchLinks}
            className="p-2.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition border border-slate-200"
            title="Refresh Links"
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleOpenCreate}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl font-medium shadow-sm shadow-indigo-200 transition"
          >
            <Plus className="w-5 h-5" />
            Create Short Link
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input
            type="text"
            placeholder="Search short code, title or target URL..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-11 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-sm"
          />
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-2 sm:pb-0">
          <Filter className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
          <button
            onClick={() => setCategoryFilter('All')}
            className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
              categoryFilter === 'All'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            All Categories
          </button>
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                categoryFilter === cat
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Links Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        {loading && links.length === 0 ? (
          <div className="p-12 text-center text-slate-500">Loading short links...</div>
        ) : filteredLinks.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <LinkIcon className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="font-medium text-slate-700">No short links found</p>
            <p className="text-sm text-slate-400 mt-1">Create your first short link to start tracking clicks.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-6">Short Link & Title</th>
                  <th className="py-3.5 px-6">Destination URL</th>
                  <th className="py-3.5 px-6">Category</th>
                  <th className="py-3.5 px-6 text-center">Clicks</th>
                  <th className="py-3.5 px-6 text-center">Unique</th>
                  <th className="py-3.5 px-6">Status</th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLinks.map(link => {
                  const shortUrl = getFullShortUrl(link.code);
                  const isExpired = link.expiresAt && new Date(link.expiresAt).getTime() < Date.now();
                  return (
                    <tr key={link.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-4 px-6">
                        <div className="font-semibold text-slate-900">{link.title}</div>
                        <div className="flex items-center gap-1.5 mt-1 font-mono text-xs text-indigo-600">
                          <a href={shortUrl} target="_blank" rel="noreferrer" className="hover:underline">
                            /{link.code}
                          </a>
                          <button
                            onClick={() => copyToClipboard(shortUrl, link.id)}
                            className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                            title="Copy link"
                          >
                            {copiedId === link.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-4 px-6 max-w-xs truncate">
                        <a
                          href={link.targetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-600 hover:text-indigo-600 truncate flex items-center gap-1 text-xs"
                          title={link.targetUrl}
                        >
                          <span className="truncate">{link.targetUrl}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </td>
                      <td className="py-4 px-6">
                        <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                          {link.category || 'General'}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-center font-bold text-slate-900">
                        {link.totalClicks || 0}
                      </td>
                      <td className="py-4 px-6 text-center text-slate-600">
                        {link.uniqueVisitors || 0}
                      </td>
                      <td className="py-4 px-6">
                        {isExpired ? (
                          <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700">
                            Expired
                          </span>
                        ) : link.status === 'Paused' ? (
                          <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                            Paused
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6 text-right space-x-2">
                        <button
                          onClick={() => setAnalyticsLink(link)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                          title="View Analytics"
                        >
                          <BarChart2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(link)}
                          className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                          title="Edit Link"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(link.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          title="Delete Link"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-slate-900 mb-4">
              {editingLink ? 'Edit Short Link' : 'Create New Short Link'}
            </h3>

            {formError && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-sm flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {!editingLink && (
                <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-100 space-y-2">
                  <span className="text-[11px] font-bold text-indigo-950 uppercase tracking-wide block">
                    ⚡ Quick Prefill from Form:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Event Form:</label>
                      <select
                        defaultValue=""
                        onChange={e => {
                          const evtId = e.target.value;
                          if (!evtId) return;
                          const evt = events.find(x => x.id === evtId);
                          if (!evt) return;
                          const origin = window.location.origin;
                          setTargetUrl(`${origin}/events/${evt.slug || evt.id}/form`);
                          setTitle(`${evt.title} - Registration Form`);
                          setCategory('Event Form');
                          setCustomCode(evt.slug ? `${evt.slug}-form` : `event-${evt.id.slice(-4)}-form`);
                        }}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                      >
                        <option value="">-- Choose Event --</option>
                        {events.map(ev => (
                          <option key={ev.id} value={ev.id}>
                            {ev.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Program Form:</label>
                      <select
                        defaultValue=""
                        onChange={e => {
                          const prgId = e.target.value;
                          if (!prgId) return;
                          const prg = programs.find(x => x.id === prgId);
                          if (!prg) return;
                          const origin = window.location.origin;
                          setTargetUrl(`${origin}/programs/${prg.slug || prg.id}/form`);
                          setTitle(`${prg.title} - Application Form`);
                          setCategory('Program Form');
                          setCustomCode(prg.slug ? `${prg.slug}-form` : `program-${prg.id.slice(-4)}-form`);
                        }}
                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                      >
                        <option value="">-- Choose Program --</option>
                        {programs.map(pr => (
                          <option key={pr.id} value={pr.id}>
                            {pr.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Target URL *</label>
                <input
                  type="text"
                  required
                  placeholder="https://example.com/long-page-url"
                  value={targetUrl}
                  onChange={e => setTargetUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Custom Alias (Optional)</label>
                  <div className="flex items-center">
                    <span className="bg-slate-100 border border-r-0 border-slate-200 text-slate-500 text-xs px-3 py-2.5 rounded-l-xl">
                      /
                    </span>
                    <input
                      type="text"
                      placeholder="my-custom-code"
                      value={customCode}
                      onChange={e => setCustomCode(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-r-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Category</label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value as ShortLinkCategory)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    {categories.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Title / Label</label>
                <input
                  type="text"
                  placeholder="e.g. Summer Fellowship Registration"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {/* UTM Builder */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <span className="text-xs font-bold text-slate-700 uppercase">UTM Campaign Builder (Optional)</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="utm_source (e.g. newsletter)"
                    value={utmSource}
                    onChange={e => setUtmSource(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    placeholder="utm_medium (e.g. email)"
                    value={utmMedium}
                    onChange={e => setUtmMedium(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    placeholder="utm_campaign (e.g. summer26)"
                    value={utmCampaign}
                    onChange={e => setUtmCampaign(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Expiration Date (Optional)</label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={e => setExpiresAt(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Status</label>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    <option value="Active">Active</option>
                    <option value="Paused">Paused</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-medium shadow-sm transition disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : editingLink ? 'Update Short Link' : 'Create Short Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Analytics Modal / Drawer */}
      {analyticsLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-slate-100 max-h-[90vh] overflow-y-auto space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Analytics: /{analyticsLink.code}</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-md">{analyticsLink.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleResetStats(analyticsLink.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition border border-rose-200 flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reset Stats
                </button>
                <button
                  onClick={() => setAnalyticsLink(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition"
                >
                  Close
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100">
                <span className="text-xs font-semibold text-indigo-600 uppercase">Total Clicks</span>
                <div className="text-3xl font-extrabold text-indigo-900 mt-1">{analyticsLink.totalClicks || 0}</div>
              </div>
              <div className="bg-emerald-50/50 p-4 rounded-2xl border border-emerald-100">
                <span className="text-xs font-semibold text-emerald-600 uppercase">Unique Visitors</span>
                <div className="text-3xl font-extrabold text-emerald-900 mt-1">{analyticsLink.uniqueVisitors || 0}</div>
              </div>
            </div>

            {/* Recent Clicks Log */}
            <div>
              <h4 className="text-xs font-bold text-slate-700 uppercase mb-3">Recent Click Log</h4>
              {(!analyticsLink.recentClicks || analyticsLink.recentClicks.length === 0) ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl text-slate-400 text-xs">
                  No clicks recorded yet for this short link.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {analyticsLink.recentClicks.map((click, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl text-xs">
                      <div className="flex items-center gap-3">
                        <span className="px-2 py-1 bg-white border border-slate-200 rounded-md font-medium text-slate-700">
                          {click.device || 'Desktop'}
                        </span>
                        <div>
                          <div className="font-semibold text-slate-800">
                            {click.browser} on {click.os}
                          </div>
                          <div className="text-slate-400 text-[11px]">
                            Referer: {click.referer || 'Direct'}
                          </div>
                        </div>
                      </div>
                      <span className="text-slate-400 text-[11px]">
                        {new Date(click.clickedAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
