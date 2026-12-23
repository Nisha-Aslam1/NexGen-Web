import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch, setInMemoryAuthToken } from '../../lib/api.ts';
import {
  Settings,
  Save,
  Bell,
  Building,
  Phone,
  Mail,
  MapPin,
  TrendingUp,
  Sparkles,
  ShieldCheck,
  Lock,
  Key,
  Clock,
  FileText,
  Share2,
  CheckCircle2,
  AlertCircle,
  Globe,
  ExternalLink,
  RotateCcw,
  Eye,
  EyeOff,
  Power
} from 'lucide-react';
import { SiteSettings } from '../../types.ts';

export const AdminSettings: React.FC = () => {
  const { settings, refreshData, addToast, currentUser } = useApp();
  const [formData, setFormData] = useState<SiteSettings | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingMembership, setTogglingMembership] = useState(false);

  // Super Admin Credentials state
  const [adminStatus, setAdminStatus] = useState<{ username: string; email: string; source: string; isCustomConfigured: boolean } | null>(null);
  const [adminUsernameInput, setAdminUsernameInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminCurrentPasswordInput, setAdminCurrentPasswordInput] = useState('');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminConfirmPasswordInput, setAdminConfirmPasswordInput] = useState('');
  const [updatingCreds, setUpdatingCreds] = useState(false);
  const [credsSuccess, setCredsSuccess] = useState<string | null>(null);
  const [credsError, setCredsError] = useState<string | null>(null);

  // Initialize formData ONCE when settings arrive, NEVER clobber user typing during background polling
  useEffect(() => {
    if (settings && !formData) {
      setFormData({
        ...settings,
        siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
      });
    }
  }, [settings, formData]);

  const handleDiscardChanges = () => {
    if (settings) {
      setFormData({
        ...settings,
        siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
      });
      setIsDirty(false);
      addToast('Unsaved edits discarded. Loaded saved settings from server.', 'info');
    }
  };

  const fetchAdminCredsStatus = async () => {
    try {
      const res = await authFetch('/api/system/admin-credentials');
      if (res.ok) {
        const data = await res.json();
        setAdminStatus(data);
        setAdminUsernameInput(data.username || 'admin');
        setAdminEmailInput(data.email || 'admin@nexgencouncil.org');
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (currentUser?.role === 'SUPER_ADMIN') {
      fetchAdminCredsStatus();
    }
  }, [currentUser]);

  if (!formData) {
    return <div className="p-8 text-center text-slate-400">Loading website settings...</div>;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Failed to save settings');

      setFormData(updated);
      setIsDirty(false);
      addToast('Website settings and domain configuration saved successfully!', 'success');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Error updating settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMembershipPortal = async () => {
    const currentlyEnabled = formData.membershipPortalEnabled !== false;
    const nextEnabled = !currentlyEnabled;
    setTogglingMembership(true);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ membershipPortalEnabled: nextEnabled })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Failed to update membership status');

      setFormData(prev => (prev ? { ...prev, membershipPortalEnabled: updated.membershipPortalEnabled } : updated));
      addToast(
        nextEnabled
          ? 'Membership system turned ON — buttons, links, and application page are now visible.'
          : 'Membership system turned OFF — all buttons, links, and pages are now hidden.',
        'success'
      );
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Could not update membership status', 'error');
    } finally {
      setTogglingMembership(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredsSuccess(null);
    setCredsError(null);

    if (!adminUsernameInput.trim()) {
      setCredsError('Please enter an admin username.');
      return;
    }
    if (!adminCurrentPasswordInput) {
      setCredsError('Please enter your current password to confirm this change.');
      return;
    }
    if (!adminPasswordInput) {
      setCredsError('Please enter a new password.');
      return;
    }
    if (adminPasswordInput.length < 8 || !/[a-zA-Z]/.test(adminPasswordInput) || !/[\d\W_]/.test(adminPasswordInput)) {
      setCredsError('New password must be at least 8 characters and include letters plus a number or symbol.');
      return;
    }
    if (adminPasswordInput !== adminConfirmPasswordInput) {
      setCredsError('Passwords do not match. Please re-type.');
      return;
    }

    setUpdatingCreds(true);
    try {
      const res = await authFetch('/api/system/admin-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: adminUsernameInput.trim(),
          currentPassword: adminCurrentPasswordInput,
          password: adminPasswordInput,
          email: adminEmailInput.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || 'Failed to update credentials.');
      }
      if (data.token) {
        setInMemoryAuthToken(data.token);
      }
      setCredsSuccess('Super Admin credentials securely updated! Other active sessions were invalidated.');
      addToast('Super Admin credentials updated securely!', 'success');
      setAdminCurrentPasswordInput('');
      setAdminPasswordInput('');
      setAdminConfirmPasswordInput('');
      fetchAdminCredsStatus();
    } catch (err: any) {
      setCredsError(err.message || 'Error updating credentials.');
      addToast(err.message || 'Error updating credentials', 'error');
    } finally {
      setUpdatingCreds(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Website Content &amp; Global Configuration
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage live branding, canonical domain URL (<code className="font-semibold text-slate-700">{formData.siteUrl || 'https://nexgencouncil.bond'}</code>), announcement banners, and contact channels.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap">
          {isDirty && (
            <>
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold flex items-center gap-1.5 border border-amber-300">
                <AlertCircle className="w-3.5 h-3.5 text-amber-700" />
                <span>Unsaved Changes</span>
              </span>
              <button
                type="button"
                onClick={handleDiscardChanges}
                disabled={saving}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                title="Discard your current edits and reload the saved configuration from the server"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>Discard</span>
              </button>
            </>
          )}

          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-950 text-white text-xs font-bold hover:bg-indigo-900 transition-colors shadow-md cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4 text-amber-400" />
            <span>{saving ? 'Saving Live Changes...' : 'Save & Publish Live'}</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6 text-xs">
        {/* Domain & SEO Configuration */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-600" />
              <h3 className="font-serif font-bold text-base text-slate-900">Website Domain &amp; SEO Configuration</h3>
            </div>
            <a
              href={formData.siteUrl || 'https://nexgencouncil.bond'}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-indigo-950 hover:text-indigo-800 flex items-center gap-1 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition-colors"
            >
              <span>Visit nexgencouncil.bond</span>
              <ExternalLink className="w-3 h-3 text-slate-500" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Canonical Website Domain / URL
              </label>
              <input
                type="url"
                required
                value={formData.siteUrl || 'https://nexgencouncil.bond'}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, siteUrl: e.target.value });
                }}
                placeholder="https://nexgencouncil.bond"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-indigo-300"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Primary canonical URL for sitemaps, OpenGraph cards, search engines, and live shares.
              </span>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Google Site Verification Meta Token
              </label>
              <input
                type="text"
                value={formData.googleSiteVerification || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, googleSiteVerification: e.target.value });
                }}
                placeholder="e.g. google-site-verification=abc123xyz"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-indigo-300"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Required for Google Search Console domain ownership verification.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Search Engine Meta Description
              </label>
              <textarea
                rows={2}
                value={formData.metaDescription || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, metaDescription: e.target.value });
                }}
                placeholder="Concise description shown on Google search results..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Google Analytics Measurement ID (optional)
              </label>
              <input
                type="text"
                value={formData.googleAnalyticsId || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, googleAnalyticsId: e.target.value });
                }}
                placeholder="G-XXXXXXXXXX"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-indigo-300"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Tracks public visitors alongside the built-in server telemetry engine.
              </span>
            </div>
          </div>
        </div>

        {/* Announcement Banner */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" />
              <h3 className="font-serif font-bold text-base text-slate-900">Top Announcement Banner</h3>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.announcementBanner?.enabled ?? formData.announcementBannerEnabled ?? false}
                onChange={e =>
                  setFormData({
                    ...formData,
                    announcementBannerEnabled: e.target.checked,
                    announcementBanner: {
                      enabled: e.target.checked,
                      text: formData.announcementBanner?.text || formData.announcementBannerText || ''
                    }
                  })
                }
                className="w-4 h-4 rounded text-indigo-950"
              />
              <span className="font-semibold text-slate-700">Display on Public Site</span>
            </label>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Banner Announcement Text</label>
            <input
              type="text"
              value={formData.announcementBanner?.text ?? formData.announcementBannerText ?? ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  announcementBannerText: e.target.value,
                  announcementBanner: {
                    enabled: formData.announcementBanner?.enabled ?? formData.announcementBannerEnabled ?? true,
                    text: e.target.value
                  }
                })
              }
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
            />
          </div>
        </div>

        {/* Hero & Identity */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Sparkles className="w-4 h-4 text-indigo-950" />
            <h3 className="font-serif font-bold text-base text-slate-900">Hero Section &amp; Tagline</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Organization Legal Name</label>
              <input
                type="text"
                value={formData.organizationName}
                onChange={e => setFormData({ ...formData, organizationName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Public Tagline</label>
              <input
                type="text"
                value={formData.tagline}
                onChange={e => setFormData({ ...formData, tagline: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Hero Display Headline</label>
            <input
              type="text"
              value={formData.heroTitle || formData.heroHeading || ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  heroTitle: e.target.value,
                  heroHeading: e.target.value
                })
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-semibold"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Hero Subtitle Paragraph</label>
            <textarea
              rows={3}
              value={formData.heroSubtitle || formData.heroSubheading || ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  heroSubtitle: e.target.value,
                  heroSubheading: e.target.value
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 leading-relaxed"
            />
          </div>
        </div>

        {/* Mission & Vision */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building className="w-4 h-4 text-indigo-950" />
            <h3 className="font-serif font-bold text-base text-slate-900">Charter Statements</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Official Mission Statement</label>
              <textarea
                rows={4}
                value={formData.missionStatement || ''}
                onChange={e => setFormData({ ...formData, missionStatement: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 leading-relaxed"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Strategic Vision 2030</label>
              <textarea
                rows={4}
                value={formData.visionStatement || ''}
                onChange={e => setFormData({ ...formData, visionStatement: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 leading-relaxed"
              />
            </div>
          </div>
        </div>

        {/* Impact Statistics Counters */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <TrendingUp className="w-4 h-4 text-emerald-700" />
            <h3 className="font-serif font-bold text-base text-slate-900">Impact Metrics Counter</h3>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Volunteers Trained</label>
              <input
                type="text"
                value={formData.stats.volunteersCount || String(formData.stats.volunteersTrained || '1,200+')}
                onChange={e =>
                  setFormData({
                    ...formData,
                    stats: {
                      ...formData.stats,
                      volunteersCount: e.target.value,
                      volunteersTrained: parseInt(e.target.value.replace(/\D/g, '')) || 0
                    }
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Communities Reached</label>
              <input
                type="text"
                value={formData.stats.communitiesCount || String(formData.stats.communitiesReached || '48')}
                onChange={e =>
                  setFormData({
                    ...formData,
                    stats: {
                      ...formData.stats,
                      communitiesCount: e.target.value,
                      communitiesReached: parseInt(e.target.value.replace(/\D/g, '')) || 0
                    }
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Programs Active</label>
              <input
                type="text"
                value={formData.stats.programsCount || String(formData.stats.programsActive || '12')}
                onChange={e =>
                  setFormData({
                    ...formData,
                    stats: {
                      ...formData.stats,
                      programsCount: e.target.value,
                      programsActive: parseInt(e.target.value.replace(/\D/g, '')) || 0
                    }
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Partner Institutions</label>
              <input
                type="text"
                value={formData.stats.beneficiariesCount || String(formData.stats.partnerInstitutions || '25+')}
                onChange={e =>
                  setFormData({
                    ...formData,
                    stats: {
                      ...formData.stats,
                      beneficiariesCount: e.target.value,
                      partnerInstitutions: parseInt(e.target.value.replace(/\D/g, '')) || 0
                    }
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
              />
            </div>
          </div>
        </div>

        {/* Contact Channels */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-indigo-950" />
              <h3 className="font-serif font-bold text-base text-slate-900">Public Contact Secretariat</h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Each contact item can be toggled ON or OFF for the public site and footer
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Public Contact Email</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showContactEmail: formData.showContactEmail === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showContactEmail !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                  title="Toggle visibility on website"
                >
                  {formData.showContactEmail !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON (Visible)</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF (Hidden)</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="email"
                value={formData.contactEmail}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, contactEmail: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Helpline Phone Number</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showContactPhone: formData.showContactPhone === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showContactPhone !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                  title="Toggle visibility on website"
                >
                  {formData.showContactPhone !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON (Visible)</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF (Hidden)</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.contactPhone}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, contactPhone: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-semibold text-slate-700">Physical Office / Secretariat Address</label>
              <button
                type="button"
                onClick={() => {
                  setIsDirty(true);
                  setFormData({
                    ...formData,
                    showOfficeAddress: formData.showOfficeAddress === false ? true : false
                  });
                }}
                className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                  formData.showOfficeAddress !== false
                    ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                    : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                }`}
                title="Toggle visibility on website"
              >
                {formData.showOfficeAddress !== false ? (
                  <>
                    <Eye className="w-3 h-3 text-emerald-600" />
                    <span>ON (Visible)</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3 text-slate-400" />
                    <span>OFF (Hidden)</span>
                  </>
                )}
              </button>
            </div>
            <input
              type="text"
              value={formData.officeAddress}
              onChange={e => {
                setIsDirty(true);
                setFormData({ ...formData, officeAddress: e.target.value });
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>
        </div>

        {/* Volunteer Onboarding & Official Male / Female WhatsApp Group Links */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-emerald-700" />
              <div>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  Volunteer Approval &amp; Male / Female WhatsApp Group Links
                </h3>
                <p className="text-[11px] text-slate-500">
                  Set separate official WhatsApp group invite links for Male and Female volunteers. Attached automatically to approval emails sent from{' '}
                  <span className="font-mono text-slate-700">admin@nexgencouncil.bond</span>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  formData.volunteerWhatsappGroupLinkMale?.trim()
                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                Male: {formData.volunteerWhatsappGroupLinkMale?.trim() ? 'Set' : 'Not Set'}
              </span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  formData.volunteerWhatsappGroupLinkFemale?.trim()
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                Female: {formData.volunteerWhatsappGroupLinkFemale?.trim() ? 'Set' : 'Not Set'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Male Volunteers WhatsApp Group Invite Link
              </label>
              <input
                type="url"
                value={formData.volunteerWhatsappGroupLinkMale || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, volunteerWhatsappGroupLinkMale: e.target.value });
                }}
                placeholder="https://chat.whatsapp.com/MaleGroupInvite..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-sky-300"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Used when approving Male volunteers with WhatsApp invitation enabled.
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Female Volunteers WhatsApp Group Invite Link
              </label>
              <input
                type="url"
                value={formData.volunteerWhatsappGroupLinkFemale || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, volunteerWhatsappGroupLinkFemale: e.target.value });
                }}
                placeholder="https://chat.whatsapp.com/FemaleGroupInvite..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-rose-300"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Used when approving Female volunteers with WhatsApp invitation enabled.
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            If either group link is left blank, approving a volunteer in that category will first ask for confirmation to send a Simple Congratulations Email (without any WhatsApp group link).
          </p>
        </div>

        {/* Official Membership System Toggle & Onboarding WhatsApp Group Links */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  formData.membershipPortalEnabled !== false
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <Power className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  Official Membership System &amp; Onboarding
                </h3>
                <p className="text-[11px] text-slate-500">
                  Turn the entire membership portal ON or OFF across the website, menus, pages, and admin sidebar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg border whitespace-nowrap ${
                  formData.membershipPortalEnabled !== false
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {formData.membershipPortalEnabled !== false ? 'System ON' : 'System OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={formData.membershipPortalEnabled !== false}
                disabled={togglingMembership}
                onClick={handleToggleMembershipPortal}
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                  formData.membershipPortalEnabled !== false ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-300 hover:bg-slate-400'
                }`}
                title={
                  formData.membershipPortalEnabled !== false
                    ? 'Click to turn Membership System OFF'
                    : 'Click to turn Membership System ON'
                }
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    formData.membershipPortalEnabled !== false ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {formData.membershipPortalEnabled === false ? (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-[11.5px] leading-relaxed">
                <strong>Membership is currently OFF.</strong> All Membership buttons, navbar and footer links, search shortcuts, the <span className="font-mono">/membership</span> page, and admin sidebar/dashboard shortcuts are hidden. Existing membership records are kept safely and will reappear anytime you turn this switch back ON.
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-slate-700">
                <Share2 className="w-4 h-4 text-indigo-700" />
                <span className="font-semibold text-xs">
                  Membership Approval &amp; WhatsApp Group Invite Links
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Male Members WhatsApp Group Link
                  </label>
                  <input
                    type="url"
                    value={formData.membershipWhatsappGroupLinkMale || ''}
                    onChange={e => {
                      setIsDirty(true);
                      setFormData({ ...formData, membershipWhatsappGroupLinkMale: e.target.value });
                    }}
                    placeholder="https://chat.whatsapp.com/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-sky-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Female Members WhatsApp Group Link
                  </label>
                  <input
                    type="url"
                    value={formData.membershipWhatsappGroupLinkFemale || ''}
                    onChange={e => {
                      setIsDirty(true);
                      setFormData({ ...formData, membershipWhatsappGroupLinkFemale: e.target.value });
                    }}
                    placeholder="https://chat.whatsapp.com/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-rose-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    General Members WhatsApp Group Link
                  </label>
                  <input
                    type="url"
                    value={formData.membershipWhatsappGroupLink || ''}
                    onChange={e => {
                      setIsDirty(true);
                      setFormData({ ...formData, membershipWhatsappGroupLink: e.target.value });
                    }}
                    placeholder="https://chat.whatsapp.com/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-indigo-300"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* About Page: Institutional Record & Directory */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Building className="w-4 h-4 text-indigo-950" />
              <div>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  About Page — Institutional Record &amp; Directory
                </h3>
                <p className="text-[11px] text-slate-500">
                  Edit details or toggle individual items ON/OFF inside the Institutional Record &amp; Directory card on the About page.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsDirty(true);
                setFormData({
                  ...formData,
                  showDirectoryCard: formData.showDirectoryCard === false ? true : false
                });
              }}
              className={`flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full transition-colors cursor-pointer ${
                formData.showDirectoryCard !== false
                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
              title="Toggle entire Directory Card on About page"
            >
              {formData.showDirectoryCard !== false ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Directory Card: ON</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                  <span>Directory Card: OFF</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Directory Section Heading</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showDirectoryHeading: formData.showDirectoryHeading === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showDirectoryHeading !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showDirectoryHeading !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.directoryHeading ?? 'Institutional Record & Directory'}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, directoryHeading: e.target.value });
                }}
                placeholder="Institutional Record & Directory"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Council Headquarters Badge</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showDirectoryHeadquarters: formData.showDirectoryHeadquarters === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showDirectoryHeadquarters !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showDirectoryHeadquarters !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.directoryHeadquarters ?? 'Sialkot, PK'}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, directoryHeadquarters: e.target.value });
                }}
                placeholder="Sialkot, PK"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Official Title</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showOfficialTitle: formData.showOfficialTitle === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showOfficialTitle !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showOfficialTitle !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.organizationName || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, organizationName: e.target.value });
                }}
                placeholder="NexGen Women Empowerment & Youth Leadership Council"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Official Contact Email</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showContactEmail: formData.showContactEmail === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showContactEmail !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showContactEmail !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="email"
                value={formData.contactEmail || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, contactEmail: e.target.value });
                }}
                placeholder="admin@nexgencouncil.bond"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Primary Domains</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showPrimaryDomains: formData.showPrimaryDomains === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showPrimaryDomains !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showPrimaryDomains !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={
                  formData.primaryDomains ??
                  'Women Empowerment · Youth Civic Leadership · Mentorship · Policy Dialogue'
                }
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, primaryDomains: e.target.value });
                }}
                placeholder="Women Empowerment · Youth Civic Leadership · Mentorship · Policy Dialogue"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Secretariat Office Address</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showOfficeAddress: formData.showOfficeAddress === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showOfficeAddress !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showOfficeAddress !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.officeAddress || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, officeAddress: e.target.value });
                }}
                placeholder="Executive Secretariat, Sialkot, Punjab, Pakistan"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Official Helpline / Phone</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showContactPhone: formData.showContactPhone === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showContactPhone !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showContactPhone !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.contactPhone || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, contactPhone: e.target.value });
                }}
                placeholder="+92 300 0000000"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Registration / Charter ID</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showRegistrationNumber: formData.showRegistrationNumber === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showRegistrationNumber !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {formData.showRegistrationNumber !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.registrationNumber || ''}
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, registrationNumber: e.target.value });
                }}
                placeholder="Registered Civil Society & Non-Profit Initiative #092-2024"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
          </div>
        </div>

        {/* Social Media Channels ("Connect With Us") */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-indigo-950" />
              <div>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  Connect With Us (Social Media Channels)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Turn individual social media links or the entire Connect With Us section ON or OFF in the Footer &amp; Contact page.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsDirty(true);
                setFormData({
                  ...formData,
                  showSocialLinks: formData.showSocialLinks === false ? true : false
                });
              }}
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                formData.showSocialLinks !== false
                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
              title="Toggle entire Connect With Us section visibility"
            >
              {formData.showSocialLinks !== false ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Section ON (Visible)</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                  <span>Section OFF (Hidden)</span>
                </>
              )}
            </button>
          </div>

          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 transition-opacity ${formData.showSocialLinks === false ? 'opacity-55' : ''}`}>
            {(
              [
                { key: 'facebook', label: 'Facebook URL', placeholder: 'https://facebook.com/nexgencouncil' },
                { key: 'instagram', label: 'Instagram URL', placeholder: 'https://instagram.com/nexgencouncil' },
                { key: 'linkedin', label: 'LinkedIn URL', placeholder: 'https://linkedin.com/company/nexgen-council' },
                { key: 'twitter', label: 'Twitter / X URL', placeholder: 'https://twitter.com/nexgencouncil' },
                { key: 'youtube', label: 'YouTube URL', placeholder: 'https://youtube.com/@nexgencouncil' }
              ] as const
            ).map(channel => {
              const isChannelVisible = formData.socialLinksVisibility?.[channel.key] !== false;
              return (
                <div key={channel.key}>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-slate-700">{channel.label}</label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDirty(true);
                        setFormData({
                          ...formData,
                          socialLinksVisibility: {
                            ...(formData.socialLinksVisibility || {}),
                            [channel.key]: !isChannelVisible
                          }
                        });
                      }}
                      className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                        isChannelVisible
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                      title={`Toggle ${channel.label.replace(' URL', '')} visibility`}
                    >
                      {isChannelVisible ? (
                        <>
                          <Eye className="w-3 h-3 text-emerald-600" />
                          <span>ON</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3 h-3 text-slate-400" />
                          <span>OFF</span>
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="url"
                    value={formData.socialLinks?.[channel.key] || ''}
                    onChange={e => {
                      setIsDirty(true);
                      setFormData({
                        ...formData,
                        socialLinks: { ...formData.socialLinks, [channel.key]: e.target.value }
                      });
                    }}
                    placeholder={channel.placeholder}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer & Legal Notice Configuration */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <FileText className="w-4 h-4 text-indigo-950" />
            <div>
              <h3 className="font-serif font-bold text-base text-slate-900">Footer Content &amp; Legal Notices</h3>
              <p className="text-[11px] text-slate-500">Edit all callout headers, buttons, office hours, and legal statements displayed in the public footer.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Top CTA Callout Heading</label>
              <input
                type="text"
                value={formData.footerHeading || ''}
                placeholder="Ready to create transformative community change?"
                onChange={e => setFormData({ ...formData, footerHeading: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Top CTA Callout Subheading</label>
              <textarea
                rows={2}
                value={formData.footerSubheading || ''}
                placeholder="Join thousands of emerging leaders and volunteers working across educational equity..."
                onChange={e => setFormData({ ...formData, footerSubheading: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Primary Button Label (Volunteer)</label>
              <input
                type="text"
                value={formData.footerVolunteerButtonText || ''}
                placeholder="Become a Volunteer"
                onChange={e => setFormData({ ...formData, footerVolunteerButtonText: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Secondary Button Label (Contact)</label>
              <input
                type="text"
                value={formData.footerContactButtonText || ''}
                placeholder="Contact Us"
                onChange={e => setFormData({ ...formData, footerContactButtonText: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Footer Organization Subtitle</label>
              <input
                type="text"
                value={formData.footerSubTitle || ''}
                placeholder="Women Empowerment & Youth Leadership"
                onChange={e => setFormData({ ...formData, footerSubTitle: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Operating / Secretariat Hours</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showOfficeHours: formData.showOfficeHours === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showOfficeHours !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                  title="Toggle visibility on website"
                >
                  {formData.showOfficeHours !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON (Visible)</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF (Hidden)</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.footerOfficeHours || ''}
                placeholder="Monday - Friday: 9:00 AM - 6:00 PM (PKT / UTC+5)"
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, footerOfficeHours: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Footer Description / Short Bio</label>
              <textarea
                rows={2}
                value={formData.footerDescription || ''}
                placeholder="Cultivating the next generation of visionary female leaders..."
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, footerDescription: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">Registration / NGO License Number</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsDirty(true);
                    setFormData({
                      ...formData,
                      showRegistrationNumber: formData.showRegistrationNumber === false ? true : false
                    });
                  }}
                  className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                    formData.showRegistrationNumber !== false
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                  title="Toggle visibility on website"
                >
                  {formData.showRegistrationNumber !== false ? (
                    <>
                      <Eye className="w-3 h-3 text-emerald-600" />
                      <span>ON (Visible)</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3 h-3 text-slate-400" />
                      <span>OFF (Hidden)</span>
                    </>
                  )}
                </button>
              </div>
              <input
                type="text"
                value={formData.registrationNumber || ''}
                placeholder="Registered Civil Society & Non-Profit Initiative #092-2024"
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, registrationNumber: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Bottom Legal Badge / Category</label>
              <input
                type="text"
                value={formData.footerBadgeText || ''}
                placeholder="Non-Governmental Organization • Civic Leadership Initiative"
                onChange={e => setFormData({ ...formData, footerBadgeText: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Copyright Notice</label>
              <input
                type="text"
                value={formData.footerCopyrightText || ''}
                placeholder="© 2026 NexGen Women Empowerment & Youth Leadership Council. All rights reserved."
                onChange={e => {
                  setIsDirty(true);
                  setFormData({ ...formData, footerCopyrightText: e.target.value });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div className="sm:col-span-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>Platform Developer Watermark:</span>
              <span className="font-semibold text-slate-800 flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                <span className="text-slate-500">Developed by</span>
                <strong className="text-indigo-950">Nisha Aslam</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-3 rounded-xl bg-indigo-950 text-white font-bold text-xs hover:bg-indigo-900 transition-colors shadow-md cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            <Save className="w-4 h-4 text-amber-400" />
            <span>{saving ? 'Saving Live Changes...' : 'Save & Publish Live Settings'}</span>
          </button>
        </div>
      </form>

      {/* Super Admin Security & Credentials Card */}
      {currentUser?.role === 'SUPER_ADMIN' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5 mt-8">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-950" />
              <div>
                <h3 className="font-serif font-bold text-base text-slate-900">
                  Super Admin Credentials &amp; Security
                </h3>
                <p className="text-[11px] text-slate-500">
                  Manage login credentials for the master administrator account. Passwords are PBKDF2-hashed in the database and MongoDB without plaintext disk writes.
                </p>
              </div>
            </div>

            {adminStatus && (
              <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                adminStatus.isCustomConfigured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}>
                Source: {adminStatus.source === 'database' ? 'Database (PBKDF2 Hashed)' : adminStatus.source === 'process_env' ? 'Environment variable' : adminStatus.source === 'admin_config' ? 'Custom saved credentials' : 'Initial setup'}
              </span>
            )}
          </div>

          <form onSubmit={handleUpdateCredentials} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admin Username</label>
                <input
                  type="text"
                  value={adminUsernameInput}
                  onChange={e => setAdminUsernameInput(e.target.value)}
                  placeholder="e.g. admin or custom_user"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Admin Recovery Email</label>
                <input
                  type="email"
                  value={adminEmailInput}
                  onChange={e => setAdminEmailInput(e.target.value)}
                  placeholder="admin@nexgencouncil.org"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Current Admin Password *</label>
                <input
                  type="password"
                  value={adminCurrentPasswordInput}
                  onChange={e => setAdminCurrentPasswordInput(e.target.value)}
                  placeholder="Verify current password"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">New Admin Password *</label>
                <input
                  type="password"
                  value={adminPasswordInput}
                  onChange={e => setAdminPasswordInput(e.target.value)}
                  placeholder="Min 8 chars (letters + numbers/symbols)"
                  minLength={8}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Confirm New Password *</label>
                <input
                  type="password"
                  value={adminConfirmPasswordInput}
                  onChange={e => setAdminConfirmPasswordInput(e.target.value)}
                  placeholder="Re-type new password"
                  minLength={8}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                />
              </div>
            </div>

            {credsSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{credsSuccess}</span>
              </div>
            )}

            {credsError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{credsError}</span>
              </div>
            )}

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 space-y-1 leading-relaxed">
              <strong>VPS Security Note:</strong> Super Admin credentials are stored salted and hashed (PBKDF2-SHA512) inside your database and never written back in plaintext to <code className="bg-slate-200 px-1 py-0.5 rounded text-slate-900 font-mono">.env</code>. Changing credentials here also rotates all active admin sessions immediately.
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={updatingCreds}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                <Key className="w-4 h-4 text-amber-400" />
                <span>{updatingCreds ? 'Updating Credentials...' : 'Update Super Admin Credentials'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
