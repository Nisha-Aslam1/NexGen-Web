import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Users,
  Search,
  Check,
  ArrowRight,
  ArrowLeft,
  Send,
  Mail,
  Download,
  Award,
  AlertCircle,
  CheckCircle2,
  UserPlus,
  Trash2,
  Paperclip,
  RotateCcw,
  FileCheck2,
  FolderDown
} from 'lucide-react';
import type {
  CertificateTemplateTheme,
  EventCertificate,
  EventCertificateCategory,
  SignatoryProfile
} from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import {
  CERTIFICATE_CATEGORIES,
  CERTIFICATE_CITATION_SNIPPETS,
  CERTIFICATE_PRESET_TEMPLATES,
  CERTIFICATE_TEMPLATE_GROUPS,
  CERTIFICATE_THEMES,
  CertificatePresetTemplate,
  CertificateTemplateGroup,
  getCertificateSubtitleForCategory,
  getCertificateThemeSpec
} from '../../lib/certificateTemplates.ts';
import { CertificateSignatureInput } from './CertificateSignatureInput.tsx';

interface BulkCertificateModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted?: () => void;
}

interface BulkPerson {
  key: string;
  source: 'Volunteer' | 'Member' | 'Applicant' | 'Manual';
  recipientName: string;
  recipientEmail: string;
  roleLabel: string;
  city: string;
  organization: string;
}

interface BulkEmailItemResult {
  id: string;
  certificateCode: string;
  recipientName: string;
  email: string;
  status: 'sent' | 'failed' | 'skipped';
  error?: string;
  attachedPdf?: boolean;
}

type Step = 1 | 2 | 3;

const isEmailLike = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

export const BulkCertificateModal: React.FC<BulkCertificateModalProps> = ({
  open,
  onClose,
  onCompleted
}) => {
  const { addToast } = useApp();

  const [step, setStep] = useState<Step>(1);

  // Directory loading & selection
  const [loadingDir, setLoadingDir] = useState(false);
  const [directory, setDirectory] = useState<BulkPerson[]>([]);
  const [manualPeople, setManualPeople] = useState<BulkPerson[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'Volunteer' | 'Member' | 'Applicant' | 'Manual'>('all');
  const [withEmailOnly, setWithEmailOnly] = useState(false);

  // Manual add / paste box
  const [showManualBox, setShowManualBox] = useState(false);
  const [manualPasteText, setManualPasteText] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualRole, setManualRole] = useState('');

  // Signatories
  const [signatories, setSignatories] = useState<SignatoryProfile[]>([]);
  const [sigImages, setSigImages] = useState<Record<string, { sig?: string; stamp?: string }>>({});

  // Shared template state
  const [presetGroup, setPresetGroup] = useState<CertificateTemplateGroup>('All');
  const [activePresetId, setActivePresetId] = useState<string>('member-appreciation');
  const [templateTheme, setTemplateTheme] = useState<CertificateTemplateTheme>('royal-ivory');
  const [certificateType, setCertificateType] = useState<EventCertificateCategory>('Appreciation');
  const [customTitle, setCustomTitle] = useState('CERTIFICATE');
  const [customSubtitle, setCustomSubtitle] = useState('OF APPRECIATION');
  const [customKicker, setCustomKicker] = useState('THIS CERTIFICATE IS GRATEFULLY PRESENTED TO');
  const [customRibbonText, setCustomRibbonText] = useState('');
  const [customFootnote, setCustomFootnote] = useState('');
  const [awardLabel, setAwardLabel] = useState('Dedicated Member Appreciation');
  const [defaultRole, setDefaultRole] = useState('Valued Council Member');
  const [useIndividualRoles, setUseIndividualRoles] = useState(true);
  const [eventTitle, setEventTitle] = useState('Annual Community Impact & Empowerment Drive');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventLocation, setEventLocation] = useState('National Secretariat');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [citationText, setCitationText] = useState('');
  const [includeGoldSeal, setIncludeGoldSeal] = useState(true);
  const [includeQrVerification, setIncludeQrVerification] = useState(true);
  const [signatureCount, setSignatureCount] = useState<1 | 2>(1);
  const [signatoryId, setSignatoryId] = useState('');
  const [signatoryName, setSignatoryName] = useState('Minahil Imran Awan');
  const [signatoryTitle, setSignatoryTitle] = useState('Founder & Director, NexGen Council');
  const [signatorySignatureUrl, setSignatorySignatureUrl] = useState('');
  const [coSignatoryId, setCoSignatoryId] = useState('');
  const [coSignatoryName, setCoSignatoryName] = useState('');
  const [coSignatoryTitle, setCoSignatoryTitle] = useState('');
  const [coSignatorySignatureUrl, setCoSignatorySignatureUrl] = useState('');

  // Email options & batch execution state
  const [emailCc, setEmailCc] = useState('');
  const [emailCustomNote, setEmailCustomNote] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [issuedCerts, setIssuedCerts] = useState<EventCertificate[]>([]);
  const [emailResultsMap, setEmailResultsMap] = useState<Record<string, BulkEmailItemResult>>({});

  // Reset & load data on open
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setSearch('');
    setSourceFilter('all');
    setWithEmailOnly(false);
    setShowManualBox(false);
    setIssuedCerts([]);
    setEmailResultsMap({});
    setEmailCc('');
    setEmailCustomNote('');
    setAttachPdf(true);

    const preset = CERTIFICATE_PRESET_TEMPLATES[0];
    setActivePresetId(preset.id);
    setTemplateTheme(preset.recommendedTheme);
    setCertificateType(preset.certificateType);
    setSignatureCount(preset.recommendedSignatures);
    setCustomTitle(preset.customTitle);
    setCustomSubtitle(preset.customSubtitle);
    setCustomKicker(preset.customKicker);
    setCustomRibbonText(preset.defaultRibbonText || '');
    setCustomFootnote(preset.defaultFootnote || '');
    setDefaultRole(preset.defaultRole);
    setEventTitle(preset.defaultOccasion);
    setAwardLabel(preset.defaultAwardLabel);
    setCitationText(
      preset.citationTemplate
        .replace(/\{ROLE\}/g, preset.defaultRole)
        .replace(/\{OCCASION\}/g, preset.defaultOccasion)
    );
    const today = new Date().toISOString().slice(0, 10);
    setEventDate(today);
    setIssueDate(today);

    let cancelled = false;
    setLoadingDir(true);

    Promise.all([
      authFetch('/api/volunteers').then(r => (r.ok ? r.json() : [])).catch(() => []),
      authFetch('/api/admin/members').then(r => (r.ok ? r.json() : [])).catch(() => []),
      authFetch('/api/admin/membership-applications').then(r => (r.ok ? r.json() : [])).catch(() => [])
    ])
      .then(([vols, members, apps]) => {
        if (cancelled) return;
        const out: BulkPerson[] = [];
        const seen = new Set<string>();

        const pushUnique = (item: BulkPerson) => {
          const emailKey = item.recipientEmail.trim().toLowerCase();
          const nameKey = item.recipientName.trim().toLowerCase();
          if (!nameKey) return;
          const dedupeKey = emailKey ? `e:${emailKey}` : `n:${nameKey}`;
          if (seen.has(dedupeKey)) return;
          seen.add(dedupeKey);
          out.push(item);
        };

        if (Array.isArray(members)) {
          for (const m of members) {
            pushUnique({
              key: `mem_${m.id}`,
              source: 'Member',
              recipientName: String(m.fullName || m.name || '').trim(),
              recipientEmail: String(m.email || '').trim().toLowerCase(),
              roleLabel: String(m.membershipCategory || m.role || 'Official Council Member').trim(),
              city: String(m.city || '').trim(),
              organization: String(m.organization || 'NexGen Council').trim()
            });
          }
        }
        if (Array.isArray(vols)) {
          for (const v of vols) {
            pushUnique({
              key: `vol_${v.id}`,
              source: 'Volunteer',
              recipientName: String(v.fullName || v.name || '').trim(),
              recipientEmail: String(v.email || '').trim().toLowerCase(),
              roleLabel: String(v.role || v.preferredRole || 'Active Volunteer').trim(),
              city: String(v.city || '').trim(),
              organization: 'NexGen Council'
            });
          }
        }
        if (Array.isArray(apps)) {
          for (const a of apps) {
            pushUnique({
              key: `app_${a.id}`,
              source: 'Applicant',
              recipientName: String(a.fullName || a.name || '').trim(),
              recipientEmail: String(a.email || '').trim().toLowerCase(),
              roleLabel: String(a.membershipCategory || a.preferredRole || 'Council Applicant').trim(),
              city: String(a.city || '').trim(),
              organization: String(a.organization || 'NexGen Council').trim()
            });
          }
        }

        out.sort((a, b) => a.recipientName.localeCompare(b.recipientName));
        setDirectory(out);
      })
      .finally(() => {
        if (!cancelled) setLoadingDir(false);
      });

    authFetch('/api/admin/signatories?activeOnly=true&forIssuance=true')
      .then(r => (r.ok ? r.json() : []))
      .then(async (list: SignatoryProfile[]) => {
        if (cancelled || !Array.isArray(list)) return;
        setSignatories(list);
        if (list.length > 0) {
          const def = list.find(s => s.isDefault) || list[0];
          setSignatoryId(def.id);
          setSignatoryName(def.name);
          setSignatoryTitle(def.title);
        }

        const cache: Record<string, { sig?: string; stamp?: string }> = {};
        await Promise.all(
          list.map(async sig => {
            const entry: { sig?: string; stamp?: string } = {};
            if (sig.hasSignatureImage) {
              try {
                const res = await authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/signature`);
                if (res.ok) entry.sig = URL.createObjectURL(await res.blob());
              } catch {
                /* ignore */
              }
            }
            cache[sig.id] = entry;
          })
        );
        if (!cancelled) setSigImages(cache);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open]);

  const allPeople = useMemo(() => [...manualPeople, ...directory], [manualPeople, directory]);

  const filteredPeople = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPeople.filter(p => {
      if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
      if (withEmailOnly && !isEmailLike(p.recipientEmail)) return false;
      if (!q) return true;
      return (
        p.recipientName.toLowerCase().includes(q) ||
        p.recipientEmail.toLowerCase().includes(q) ||
        p.roleLabel.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q)
      );
    });
  }, [allPeople, search, sourceFilter, withEmailOnly]);

  const selectedPeople = useMemo(
    () => allPeople.filter(p => selectedKeys.has(p.key)),
    [allPeople, selectedKeys]
  );

  const selectedWithEmailCount = useMemo(
    () => selectedPeople.filter(p => isEmailLike(p.recipientEmail)).length,
    [selectedPeople]
  );

  const togglePerson = (key: string) => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      for (const p of filteredPeople) {
        if (next.size >= 200) break;
        next.add(p.key);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedKeys(new Set());
  };

  const handleAddSingleManual = () => {
    const name = manualName.trim();
    if (name.length < 2) {
      addToast('Enter at least 2 characters for the name.', 'error');
      return;
    }
    const email = manualEmail.trim().toLowerCase();
    const key = `man_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const person: BulkPerson = {
      key,
      source: 'Manual',
      recipientName: name,
      recipientEmail: email,
      roleLabel: manualRole.trim() || defaultRole || 'Honored Member',
      city: '',
      organization: 'NexGen Council'
    };
    setManualPeople(prev => [person, ...prev]);
    setSelectedKeys(prev => new Set(prev).add(key));
    setManualName('');
    setManualEmail('');
    setManualRole('');
    addToast(`Added ${name} to batch.`, 'success');
  };

  const handleParsePasteList = () => {
    const lines = manualPasteText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const added: BulkPerson[] = [];
    for (const line of lines) {
      const parts = line.split(/[|,;\t]+/).map(s => s.trim()).filter(Boolean);
      const name = parts[0] || '';
      if (name.length < 2) continue;
      let email = '';
      let role = '';
      for (const part of parts.slice(1)) {
        if (!email && isEmailLike(part)) email = part.toLowerCase();
        else if (!role) role = part;
      }
      added.push({
        key: `man_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: 'Manual',
        recipientName: name,
        recipientEmail: email,
        roleLabel: role || defaultRole || 'Honored Member',
        city: '',
        organization: 'NexGen Council'
      });
    }

    if (added.length === 0) {
      addToast('No valid names found. Use format: Name, email@example.com', 'error');
      return;
    }

    setManualPeople(prev => [...added, ...prev]);
    setSelectedKeys(prev => {
      const next = new Set(prev);
      for (const p of added) next.add(p.key);
      return next;
    });
    setManualPasteText('');
    addToast(`Added and selected ${added.length} recipient(s)!`, 'success');
  };

  const removeManualPerson = (key: string) => {
    setManualPeople(prev => prev.filter(p => p.key !== key));
    setSelectedKeys(prev => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const applyPreset = (preset: CertificatePresetTemplate) => {
    setActivePresetId(preset.id);
    setCertificateType(preset.certificateType);
    setTemplateTheme(preset.recommendedTheme);
    setSignatureCount(preset.recommendedSignatures);
    setCustomTitle(preset.customTitle);
    setCustomSubtitle(preset.customSubtitle);
    setCustomKicker(preset.customKicker);
    setCustomRibbonText(preset.defaultRibbonText || '');
    setCustomFootnote(preset.defaultFootnote || '');
    setDefaultRole(preset.defaultRole);
    setEventTitle(preset.defaultOccasion);
    setAwardLabel(preset.defaultAwardLabel);
    setCitationText(
      preset.citationTemplate
        .replace(/\{ROLE\}/g, '{ROLE}')
        .replace(/\{OCCASION\}/g, preset.defaultOccasion)
    );
    if (preset.recommendedSignatures === 2 && !coSignatoryName.trim()) {
      setCoSignatoryName('Executive Co-Signatory');
      setCoSignatoryTitle('Program Director / Secretary General');
    }
  };

  const visiblePresets = useMemo(() => {
    if (presetGroup === 'All') return CERTIFICATE_PRESET_TEMPLATES;
    return CERTIFICATE_PRESET_TEMPLATES.filter(p => p.group === presetGroup);
  }, [presetGroup]);

  const handleSelectPrimarySignatory = (id: string) => {
    setSignatoryId(id);
    const found = signatories.find(s => s.id === id);
    if (found) {
      setSignatoryName(found.name);
      setSignatoryTitle(found.title);
    }
  };

  const handleSelectCoSignatory = (id: string) => {
    setCoSignatoryId(id);
    if (!id) {
      setCoSignatoryName('');
      setCoSignatoryTitle('');
      return;
    }
    const found = signatories.find(s => s.id === id);
    if (found) {
      setCoSignatoryName(found.name);
      setCoSignatoryTitle(found.title);
    }
  };

  const runBulkEmail = async (certsToSend: EventCertificate[]) => {
    const eligibleIds = certsToSend
      .filter(c => c.status !== 'Revoked' && c.recipientEmail && isEmailLike(c.recipientEmail))
      .map(c => c.id);

    if (eligibleIds.length === 0) {
      addToast('None of the issued certificates have a valid email address.', 'error');
      return;
    }

    setEmailing(true);
    try {
      const res = await authFetch('/api/admin/event-certificates/bulk-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          certificateIds: eligibleIds,
          cc: emailCc.trim() || undefined,
          customNote: emailCustomNote.trim() || undefined,
          attachPdf
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk email dispatch failed.');

      const nextMap: Record<string, BulkEmailItemResult> = { ...emailResultsMap };
      for (const r of (data.results || []) as BulkEmailItemResult[]) {
        nextMap[r.id] = r;
      }
      setEmailResultsMap(nextMap);

      addToast(
        `Emailed ${data.sentCount} certificate(s)${data.failedCount ? `, ${data.failedCount} failed` : ''}!`,
        data.failedCount > 0 && data.sentCount === 0 ? 'error' : 'success'
      );
      onCompleted?.();
    } catch (err: any) {
      addToast(err.message || 'Could not send bulk emails.', 'error');
    } finally {
      setEmailing(false);
    }
  };

  const handleIssueBatch = async (sendEmailAfter: boolean) => {
    if (selectedPeople.length === 0) {
      addToast('Please select at least one recipient first.', 'error');
      setStep(1);
      return;
    }

    setIssuing(true);
    try {
      const res = await authFetch('/api/admin/certificates/custom/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipients: selectedPeople.map(p => ({
            recipientName: p.recipientName,
            recipientEmail: p.recipientEmail || undefined,
            organization: p.organization || undefined,
            city: p.city || undefined,
            roleLabel: useIndividualRoles ? p.roleLabel || defaultRole : defaultRole
          })),
          certificateType,
          templateTheme,
          roleLabel: defaultRole.trim() || 'Honored Member',
          eventTitle: eventTitle.trim() || 'Community Leadership & Impact Initiative',
          eventDate,
          eventLocation: eventLocation.trim() || 'National Secretariat',
          issueDate,
          customTitle: customTitle.trim() || 'CERTIFICATE',
          customSubtitle: customSubtitle.trim() || undefined,
          customKicker: customKicker.trim() || undefined,
          customRibbonText: customRibbonText.trim() || undefined,
          customFootnote: customFootnote.trim() || undefined,
          awardLabel: awardLabel.trim() || undefined,
          citationText: citationText.trim() || undefined,
          includeGoldSeal,
          includeQrVerification,
          signatureCount,
          signatoryId: signatoryId || undefined,
          signatoryName: signatoryName.trim() || 'Minahil Imran Awan',
          signatoryTitle: signatoryTitle.trim() || 'Founder & Director, NexGen Council',
          signatorySignatureUrl: signatorySignatureUrl || undefined,
          coSignatoryId: signatureCount === 2 ? coSignatoryId || undefined : undefined,
          coSignatoryName: signatureCount === 2 ? coSignatoryName.trim() || undefined : undefined,
          coSignatoryTitle: signatureCount === 2 ? coSignatoryTitle.trim() || undefined : undefined,
          coSignatorySignatureUrl: signatureCount === 2 ? coSignatorySignatureUrl || undefined : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk issuance failed.');

      const created: EventCertificate[] = Array.isArray(data.issued) ? data.issued : [];
      setIssuedCerts(created);
      setEmailResultsMap({});
      setStep(3);
      addToast(`Issued ${created.length} verified certificate(s)!`, 'success');
      onCompleted?.();

      if (sendEmailAfter && created.length > 0) {
        await runBulkEmail(created);
      }
    } catch (err: any) {
      addToast(err.message || 'Could not issue bulk certificates.', 'error');
    } finally {
      setIssuing(false);
    }
  };

  const handleDownloadPdf = async (cert: EventCertificate) => {
    try {
      const res = await authFetch(
        `/api/event-certificates/${encodeURIComponent(cert.id)}/pdf?disposition=attachment&t=${Date.now()}`
      );
      if (!res.ok) throw new Error('PDF generation failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = cert.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `NexGen-Certificate-${cert.certificateCode}-${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err: any) {
      addToast(err.message || 'Could not download PDF.', 'error');
    }
  };

  const handleDownloadBatchZip = async () => {
    if (issuedCerts.length === 0) return;
    setDownloadingZip(true);
    try {
      const res = await authFetch('/api/admin/event-certificates/bulk-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          certificateIds: issuedCerts.map(c => c.id)
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not generate ZIP file.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = `NexGen-Certificates-Batch-${stamp}-${issuedCerts.length}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      addToast(`Downloaded ${issuedCerts.length} certificate PDF(s) as ZIP!`, 'success');
      onCompleted?.();
    } catch (err: any) {
      addToast(err.message || 'Bulk ZIP download failed.', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  const batchSummary = useMemo(() => {
    const withEmail = issuedCerts.filter(c => c.recipientEmail && isEmailLike(c.recipientEmail)).length;
    const sent = issuedCerts.filter(c => emailResultsMap[c.id]?.status === 'sent').length;
    const failed = issuedCerts.filter(c => emailResultsMap[c.id]?.status === 'failed').length;
    const unsentWithEmail = issuedCerts.filter(
      c => c.recipientEmail && isEmailLike(c.recipientEmail) && emailResultsMap[c.id]?.status !== 'sent'
    );
    return { total: issuedCerts.length, withEmail, sent, failed, unsentWithEmail };
  }, [issuedCerts, emailResultsMap]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-2xl w-full max-w-[1220px] h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif font-bold text-base text-white truncate">
                Bulk Issue &amp; One-Click Email Certificates
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Select multiple members/volunteers, apply a verified template &amp; signature, issue all certificates, and email PDFs in one click.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close bulk modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Bar */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto">
            {[
              { id: 1 as const, label: '1. Select Names' },
              { id: 2 as const, label: '2. Template & Signatures' },
              { id: 3 as const, label: '3. Issue & Email All' }
            ].map(s => {
              const active = step === s.id;
              const completed = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={s.id === 3 && issuedCerts.length === 0}
                  onClick={() => setStep(s.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                    active
                      ? 'bg-indigo-950 text-white'
                      : completed
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'text-slate-500 hover:bg-slate-200/70'
                  }`}
                >
                  {completed && <Check className="w-3.5 h-3.5" />}
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>

          <div className="text-[11px] font-semibold text-slate-600 whitespace-nowrap shrink-0 tabular-nums">
            {step === 3
              ? `${batchSummary.sent}/${batchSummary.total} emailed`
              : `${selectedPeople.length} selected (${selectedWithEmailCount} with email)`}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {/* STEP 1: SELECT RECIPIENTS */}
          {step === 1 && (
            <div className="space-y-4 max-w-5xl mx-auto">
              {/* Top Controls */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Search members, volunteers, or applicants by name, email, role, or city..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualBox(prev => !prev)}
                    className={`px-3 py-2 rounded-xl border font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      showManualBox
                        ? 'bg-indigo-950 text-white border-indigo-950'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add / Paste Custom Names</span>
                  </button>
                </div>
              </div>

              {/* Manual Add / Paste Box */}
              {showManualBox && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-2">
                    <input
                      type="text"
                      value={manualName}
                      onChange={e => setManualName(e.target.value)}
                      placeholder="Full Name *"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="email"
                      value={manualEmail}
                      onChange={e => setManualEmail(e.target.value)}
                      placeholder="Email (optional)"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="text"
                      value={manualRole}
                      onChange={e => setManualRole(e.target.value)}
                      placeholder="Role (optional)"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddSingleManual}
                      className="px-4 py-2 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer whitespace-nowrap"
                    >
                      + Add Person
                    </button>
                  </div>

                  <div className="pt-2 border-t border-indigo-200/70 space-y-1.5">
                    <label className="block font-semibold text-indigo-950 text-[11px]">
                      Or paste multiple lines (`Name, email@example.com, Optional Role` — one per line)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <textarea
                        rows={3}
                        value={manualPasteText}
                        onChange={e => setManualPasteText(e.target.value)}
                        placeholder={'Ayesha Khan, ayesha@gmail.com, Volunteer\nAli Raza, ali@gmail.com, Coordinator\nSara Malik, sara@gmail.com'}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={handleParsePasteList}
                        className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold cursor-pointer self-end sm:self-stretch whitespace-nowrap"
                      >
                        Parse &amp; Select
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Filter Chips + Bulk Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'Member', 'Volunteer', 'Applicant', 'Manual'] as const).map(src => {
                    const active = sourceFilter === src;
                    const count =
                      src === 'all' ? allPeople.length : allPeople.filter(p => p.source === src).length;
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setSourceFilter(src)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          active
                            ? 'bg-indigo-950 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {src === 'all' ? 'All' : `${src}s`} ({count})
                      </button>
                    );
                  })}
                  <label className="ml-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={withEmailOnly}
                      onChange={e => setWithEmailOnly(e.target.checked)}
                    />
                    <span>With valid email only</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="px-3 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-[11px] cursor-pointer"
                  >
                    Select Visible ({filteredPeople.length})
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="px-3 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 font-semibold text-[11px] cursor-pointer"
                  >
                    Clear ({selectedPeople.length})
                  </button>
                </div>
              </div>

              {/* People Checklist Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
                  {loadingDir ? (
                    <div className="py-12 text-center text-slate-400">
                      Loading members, volunteers &amp; applicants...
                    </div>
                  ) : filteredPeople.length === 0 ? (
                    <div className="py-12 text-center text-slate-400">
                      No matching people found. Try clearing filters or add custom names above.
                    </div>
                  ) : (
                    filteredPeople.map(person => {
                      const checked = selectedKeys.has(person.key);
                      const hasValidEmail = isEmailLike(person.recipientEmail);
                      return (
                        <div
                          key={person.key}
                          onClick={() => togglePerson(person.key)}
                          className={`px-4 py-2.5 flex items-center gap-3 cursor-pointer transition-colors ${
                            checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {}}
                            className="w-4 h-4 accent-indigo-950 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-[1.2fr_1.4fr_1fr] gap-1 sm:gap-3 items-center">
                            <div className="min-w-0">
                              <strong className="text-slate-900 block truncate">
                                {person.recipientName}
                              </strong>
                              <span className="text-[10.5px] text-slate-500">
                                {person.source}
                                {person.city ? ` · ${person.city}` : ''}
                              </span>
                            </div>
                            <div className="min-w-0">
                              {hasValidEmail ? (
                                <span className="text-slate-700 truncate block">{person.recipientEmail}</span>
                              ) : (
                                <span className="text-amber-700 font-semibold text-[10.5px] inline-flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  No email (won't be emailed)
                                </span>
                              )}
                            </div>
                            <div className="text-slate-600 truncate text-[11px]">
                              {person.roleLabel}
                            </div>
                          </div>
                          {person.source === 'Manual' && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                removeManualPerson(person.key);
                              }}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Remove manual entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: TEMPLATE, TEXT & SIGNATURES */}
          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-6 max-w-6xl mx-auto">
              {/* Left: Presets + Themes + Shared Text */}
              <div className="space-y-5">
                {/* Template Presets */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif font-bold text-sm text-slate-900">
                      Choose Pre-Ready Certificate ({CERTIFICATE_PRESET_TEMPLATES.length})
                    </h3>
                    <div className="flex flex-wrap gap-1">
                      {CERTIFICATE_TEMPLATE_GROUPS.map(g => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setPresetGroup(g)}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                            presetGroup === g
                              ? 'bg-indigo-950 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                    {visiblePresets.map(preset => {
                      const active = activePresetId === preset.id;
                      const pt = getCertificateThemeSpec(preset.recommendedTheme);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className={`text-left rounded-xl border overflow-hidden cursor-pointer flex flex-col ${
                            active
                              ? 'border-indigo-950 ring-1 ring-indigo-950 bg-indigo-50/40'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div
                            className="h-10 w-full relative flex flex-col items-center justify-center px-1"
                            style={{ background: pt.swatchGradient }}
                          >
                            <span
                              className="font-serif font-bold text-[8px] tracking-wider leading-none truncate max-w-full"
                              style={{ color: pt.primary }}
                            >
                              {preset.customTitle}
                            </span>
                            <span
                              className="text-[6px] font-bold tracking-wider leading-none mt-0.5 truncate max-w-full"
                              style={{ color: pt.accent }}
                            >
                              {preset.customSubtitle}
                            </span>
                          </div>
                          <div className="p-2">
                            <div className="font-bold text-[10.5px] text-slate-900 leading-tight truncate">
                              {preset.label}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Theme Picker */}
                <div className="space-y-2">
                  <label className="block font-semibold text-slate-700">Visual Design Theme</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {CERTIFICATE_THEMES.map(th => {
                      const selected = templateTheme === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => setTemplateTheme(th.id)}
                          className={`p-1.5 rounded-xl border text-center cursor-pointer ${
                            selected ? 'border-indigo-950 ring-1 ring-indigo-950 bg-indigo-50/50' : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div
                            className="h-8 rounded-lg border border-black/10 mb-1"
                            style={{ background: th.swatchGradient }}
                          />
                          <div className="text-[10px] font-bold text-slate-800 truncate">{th.name.split(' ')[0]}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shared Certificate Text */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                  <h4 className="font-serif font-bold text-sm text-slate-900">Certificate Details &amp; Wording</h4>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={certificateType}
                        onChange={e => {
                          const cat = e.target.value as EventCertificateCategory;
                          setCertificateType(cat);
                          setCustomSubtitle(getCertificateSubtitleForCategory(cat));
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      >
                        {CERTIFICATE_CATEGORIES.map(c => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Main Headline</label>
                      <input
                        type="text"
                        value={customTitle}
                        onChange={e => setCustomTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={customSubtitle}
                        onChange={e => setCustomSubtitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Award Label</label>
                      <input
                        type="text"
                        value={awardLabel}
                        onChange={e => setAwardLabel(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Program / Occasion Title</label>
                    <input
                      type="text"
                      value={eventTitle}
                      onChange={e => setEventTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Default Role</label>
                      <input
                        type="text"
                        value={defaultRole}
                        onChange={e => setDefaultRole(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Event / Award Date</label>
                      <input
                        type="date"
                        value={eventDate}
                        onChange={e => setEventDate(e.target.value)}
                        className="w-full px-2 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Location</label>
                      <input
                        type="text"
                        value={eventLocation}
                        onChange={e => setEventLocation(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useIndividualRoles}
                      onChange={e => setUseIndividualRoles(e.target.checked)}
                    />
                    <span>Use each person's saved role/designation when available</span>
                  </label>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Citation Body Text (supports <code className="font-mono text-indigo-700">{'{NAME}'}</code> &amp;{' '}
                      <code className="font-mono text-indigo-700">{'{ROLE}'}</code>)
                    </label>
                    <textarea
                      rows={3}
                      value={citationText}
                      onChange={e => setCitationText(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white leading-relaxed"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {CERTIFICATE_CITATION_SNIPPETS.map(sn => (
                        <button
                          key={sn.label}
                          type="button"
                          onClick={() => setCitationText(sn.text)}
                          className="px-2 py-0.5 rounded bg-white hover:bg-indigo-50 border border-slate-200 text-[10px] font-semibold text-slate-600 cursor-pointer"
                        >
                          + {sn.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Custom Ribbon Bar (Optional)</label>
                      <input
                        type="text"
                        value={customRibbonText}
                        onChange={e => setCustomRibbonText(e.target.value)}
                        placeholder="Auto: Role | Date | Location"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Bottom Footnote (Optional)</label>
                      <input
                        type="text"
                        value={customFootnote}
                        onChange={e => setCustomFootnote(e.target.value)}
                        placeholder="Optional charter / reference line"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeGoldSeal}
                        onChange={e => setIncludeGoldSeal(e.target.checked)}
                      />
                      <span>Include Gold Seal</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeQrVerification}
                        onChange={e => setIncludeQrVerification(e.target.checked)}
                      />
                      <span>Include QR Verification</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Right: Signatures & Email Settings */}
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block font-serif font-bold text-sm text-slate-900">
                    Number of Signatures
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setSignatureCount(1)}
                      className={`py-2 px-3 rounded-lg text-xs font-bold cursor-pointer ${
                        signatureCount === 1 ? 'bg-indigo-950 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      1 Signature
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSignatureCount(2);
                        if (!coSignatoryName.trim()) {
                          setCoSignatoryName('Executive Co-Signatory');
                          setCoSignatoryTitle('Program Director / Secretary General');
                        }
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-bold cursor-pointer ${
                        signatureCount === 2 ? 'bg-indigo-950 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      2 Signatures
                    </button>
                  </div>
                </div>

                <CertificateSignatureInput
                  heading="Signature 1 — Primary Signatory"
                  signatories={signatories}
                  sigImages={sigImages}
                  selectedProfileId={signatoryId}
                  onSelectProfileId={handleSelectPrimarySignatory}
                  name={signatoryName}
                  onNameChange={setSignatoryName}
                  title={signatoryTitle}
                  onTitleChange={setSignatoryTitle}
                  customSignatureUrl={signatorySignatureUrl}
                  onCustomSignatureUrlChange={setSignatorySignatureUrl}
                  profileNoneLabel="Custom / Default Signature"
                  isDarkPreview={getCertificateThemeSpec(templateTheme).isDark}
                  allowDefaultFallback={!signatorySignatureUrl}
                />

                {signatureCount === 2 && (
                  <CertificateSignatureInput
                    heading="Signature 2 — Second Signatory"
                    signatories={signatories}
                    sigImages={sigImages}
                    selectedProfileId={coSignatoryId}
                    onSelectProfileId={handleSelectCoSignatory}
                    name={coSignatoryName}
                    onNameChange={setCoSignatoryName}
                    title={coSignatoryTitle}
                    onTitleChange={setCoSignatoryTitle}
                    customSignatureUrl={coSignatorySignatureUrl}
                    onCustomSignatureUrlChange={setCoSignatorySignatureUrl}
                    profileNoneLabel="Custom / Guest Signature"
                    isDarkPreview={getCertificateThemeSpec(templateTheme).isDark}
                  />
                )}

                {/* Optional One-Click Email Settings */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-emerald-950">
                    <Mail className="w-4 h-4 text-emerald-700" />
                    <span>One-Click Email Options</span>
                  </div>
                  <input
                    type="text"
                    value={emailCc}
                    onChange={e => setEmailCc(e.target.value)}
                    placeholder="Optional CC emails (comma-separated)"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <textarea
                    rows={2}
                    value={emailCustomNote}
                    onChange={e => setEmailCustomNote(e.target.value)}
                    placeholder="Optional personal thank-you note inside every email..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <label className="flex items-center gap-2 font-semibold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={attachPdf}
                      onChange={e => setAttachPdf(e.target.checked)}
                    />
                    <Paperclip className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Attach signed A4 landscape PDF to every email</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: ISSUED RESULTS & ONE-CLICK EMAIL */}
          {step === 3 && (
            <div className="space-y-4 max-w-5xl mx-auto">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Issued</div>
                  <div className="text-2xl font-serif font-bold text-slate-900 mt-0.5 tabular-nums">
                    {batchSummary.total}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-700">Emailed</div>
                  <div className="text-2xl font-serif font-bold text-emerald-800 mt-0.5 tabular-nums">
                    {batchSummary.sent}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-800">Ready to Email</div>
                  <div className="text-2xl font-serif font-bold text-amber-900 mt-0.5 tabular-nums">
                    {batchSummary.unsentWithEmail.length}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-rose-700">Failed</div>
                  <div className="text-2xl font-serif font-bold text-rose-800 mt-0.5 tabular-nums">
                    {batchSummary.failed}
                  </div>
                </div>
              </div>

              {/* Quick Email All Banner */}
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h3 className="font-serif font-bold text-sm text-indigo-950 flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-emerald-700" />
                    <span>All {batchSummary.total} Certificates Created Successfully</span>
                  </h3>
                  <p className="text-[11px] text-indigo-900/80">
                    {batchSummary.unsentWithEmail.length > 0
                      ? `${batchSummary.unsentWithEmail.length} recipient(s) are ready to receive their signed PDF certificate in one click.`
                      : 'All recipients with valid email addresses have received their certificates.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingZip || issuedCerts.length === 0}
                    onClick={handleDownloadBatchZip}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <FolderDown className="w-3.5 h-3.5" />
                    <span>
                      {downloadingZip ? 'Preparing ZIP...' : `Download All ZIP (${issuedCerts.length})`}
                    </span>
                  </button>
                  {batchSummary.failed > 0 && (
                    <button
                      type="button"
                      disabled={emailing}
                      onClick={() =>
                        runBulkEmail(issuedCerts.filter(c => emailResultsMap[c.id]?.status === 'failed'))
                      }
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Failed ({batchSummary.failed})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={emailing || batchSummary.unsentWithEmail.length === 0}
                    onClick={() => runBulkEmail(batchSummary.unsentWithEmail)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {emailing
                        ? 'Sending Emails...'
                        : batchSummary.unsentWithEmail.length > 0
                          ? `Email All Now (${batchSummary.unsentWithEmail.length})`
                          : 'All Emails Sent'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Issued Certificates Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10.5px]">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Serial #</th>
                      <th className="py-2.5 px-4 font-semibold">Recipient</th>
                      <th className="py-2.5 px-4 font-semibold">Email</th>
                      <th className="py-2.5 px-4 font-semibold">Status</th>
                      <th className="py-2.5 px-4 font-semibold text-right">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {issuedCerts.map(cert => {
                      const res = emailResultsMap[cert.id];
                      const hasEmail = Boolean(cert.recipientEmail && isEmailLike(cert.recipientEmail));
                      return (
                        <tr key={cert.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono font-bold text-indigo-950 whitespace-nowrap">
                            {cert.certificateCode}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {cert.recipientName}
                            <span className="block text-[10.5px] font-normal text-slate-500">{cert.roleLabel}</span>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {hasEmail ? cert.recipientEmail : <span className="text-amber-700">No email</span>}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {res?.status === 'sent' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Emailed
                              </span>
                            ) : res?.status === 'failed' ? (
                              <span
                                className="inline-flex items-center gap-1 text-rose-700 font-bold text-[11px]"
                                title={res.error}
                              >
                                <AlertCircle className="w-3.5 h-3.5" />
                                Failed
                              </span>
                            ) : hasEmail ? (
                              <span className="text-slate-600 font-semibold text-[11px]">Issued (Ready)</span>
                            ) : (
                              <span className="text-amber-700 font-semibold text-[11px]">Issued (No Email)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(cert)}
                              className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                              title="Download PDF"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Names</span>
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
              >
                Close &amp; Return to Registry
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                disabled={selectedPeople.length === 0}
                onClick={() => setStep(2)}
                className="px-5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <span>Next: Choose Template ({selectedPeople.length})</span>
                <ArrowRight className="w-3.5 h-3.5 text-amber-300" />
              </button>
            )}

            {step === 2 && (
              <>
                <button
                  type="button"
                  disabled={issuing || emailing}
                  onClick={() => handleIssueBatch(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Award className="w-3.5 h-3.5 text-amber-300" />
                  <span>{issuing ? 'Issuing...' : `Issue ${selectedPeople.length} Only`}</span>
                </button>
                <button
                  type="button"
                  disabled={issuing || emailing || selectedWithEmailCount === 0}
                  onClick={() => handleIssueBatch(true)}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {issuing
                      ? 'Issuing Batch...'
                      : emailing
                        ? 'Sending Emails...'
                        : `Issue & Email All (${selectedWithEmailCount})`}
                  </span>
                </button>
              </>
            )}

            {step === 3 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedKeys(new Set());
                  setIssuedCerts([]);
                  setEmailResultsMap({});
                  setStep(1);
                }}
                className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer"
              >
                Start Another Batch
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
