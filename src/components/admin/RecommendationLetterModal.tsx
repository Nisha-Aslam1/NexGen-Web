import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  FileText,
  Download,
  Mail,
  Eye,
  Sparkles,
  CheckCircle2,
  Building2,
  ShieldCheck,
  Stamp,
  QrCode,
  RefreshCw,
  Printer,
  Send
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import { RecommendationLetter, SignatoryProfile } from '../../types.ts';

export interface RecommendationLetterModalProps {
  open: boolean;
  onClose: () => void;
  existingLetter?: RecommendationLetter | null;
  presetMode?: 'jalwa_sbw' | null;
  onSaved?: (letter: RecommendationLetter) => void;
  onOpenSendEmail?: (letter: RecommendationLetter) => void;
}

export const JALWA_SBW_BODY_PARAGRAPHS: string[] = [
  'On behalf of NexGen Women Empowerment & Youth Leadership Council, we are pleased to recommend Ms. Jalwa Nawab for consideration for the SBW Berlin Scholarship to pursue her bachelor\'s degree in Germany.',
  'Jalwa has been associated with our organization in the capacity of Manager – Swat, contributing to youth leadership, women\'s empowerment and community engagement activities. During her involvement, she has demonstrated enthusiasm for taking responsibility, engaging young people and contributing to initiatives aimed at creating positive social change.',
  'In her managerial role, she has contributed to team-building and youth engagement, including supporting the recruitment and coordination of team members. Her initiative, leadership potential and willingness to take responsibility reflect her commitment to youth development and community empowerment.',
  'Beyond her organizational involvement, Jalwa has demonstrated a strong interest in addressing social challenges affecting communities in Pakistan. She is currently developing a youth-led initiative called Humanity Forward Initiative (HFI), which aims to promote educational opportunities, youth empowerment, women\'s and girls\' empowerment, children\'s rights, environmental sustainability and community development.',
  'Her vision reflects an understanding that meaningful social progress requires education, equal opportunities, responsible leadership and active community participation. She intends to strengthen her knowledge and leadership abilities through higher education and apply the experience gained to contribute to sustainable development in Pakistan.',
  'We believe that the SBW Berlin Scholarship would provide Jalwa with a valuable opportunity to develop academically, broaden her understanding of social development and strengthen her capacity to contribute positively to her community.',
  'Based on her involvement with our organization and her commitment to social development, we are pleased to recommend her for consideration for the SBW Berlin Scholarship. We believe she has the motivation and dedication to pursue her educational goals while remaining committed to creating meaningful social impact.',
  'We wish her every success in her academic journey and future community development efforts.',
  'Should you require any additional information or verification regarding her role and involvement with our organization, please feel free to contact us.'
];

const DEFAULT_BLANK_BODY = [
  'On behalf of NexGen Women Empowerment & Youth Leadership Council, we are pleased to write this official letter of recommendation in support of the applicant\'s academic and leadership candidacy.',
  'Throughout their service with our council, they have consistently demonstrated professionalism, community commitment, integrity, and strong leadership in youth and women\'s empowerment programs.',
  'We recommend them without reservation and welcome any verification inquiries through our official council registry.'
].join('\n\n');

const PDF_TIMEOUT_MS = 60000;

export const RecommendationLetterModal: React.FC<RecommendationLetterModalProps> = ({
  open,
  onClose,
  existingLetter,
  presetMode,
  onSaved,
  onOpenSendEmail
}) => {
  const { settings, addToast } = useApp();
  const [signatories, setSignatories] = useState<SignatoryProfile[]>([]);
  const [loadingSignatories, setLoadingSignatories] = useState(false);

  // Applicant & Endorsement Fields
  const [recipientTitle, setRecipientTitle] = useState('Ms.');
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [location, setLocation] = useState('');
  const [nationality, setNationality] = useState('Pakistani');
  const [organizationRole, setOrganizationRole] = useState('');
  const [programOrPurpose, setProgramOrPurpose] = useState('');
  const [scholarshipDetail, setScholarshipDetail] = useState('');
  const [referenceCode, setReferenceCode] = useState('');

  // Correspondence & Letter Body
  const [addressee, setAddressee] = useState('The Scholarship Selection Committee\nSBW Berlin\nGermany');
  const [subjectLine, setSubjectLine] = useState('');
  const [salutation, setSalutation] = useState('Dear Members of the Scholarship Selection Committee,');
  const [bodyText, setBodyText] = useState(DEFAULT_BLANK_BODY);
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [validUntil, setValidUntil] = useState('');

  // Organization Letterhead Details (auto-populated from Settings)
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSubtitle, setOrganizationSubtitle] = useState('');
  const [organizationAddress, setOrganizationAddress] = useState('');
  const [organizationEmail, setOrganizationEmail] = useState('');
  const [organizationPhone, setOrganizationPhone] = useState('');
  const [organizationWebsite, setOrganizationWebsite] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');

  // Signatory & Security Features
  const [signatoryId, setSignatoryId] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryTitle, setSignatoryTitle] = useState('');
  const [includeOfficialSeal, setIncludeOfficialSeal] = useState(true);
  const [includeQrVerification, setIncludeQrVerification] = useState(true);
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState<string | null>(null);
  const [stampPreviewUrl, setStampPreviewUrl] = useState<string | null>(null);

  // Saved State & PDF Preview
  const [savedLetter, setSavedLetter] = useState<RecommendationLetter | null>(null);
  const [previewMode, setPreviewMode] = useState<'html' | 'pdf'>('html');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [syncingEmailTrigger, setSyncingEmailTrigger] = useState(false);

  const pdfUrlRef = useRef<string | null>(null);
  useEffect(() => {
    pdfUrlRef.current = pdfBlobUrl;
  }, [pdfBlobUrl]);

  useEffect(() => {
    return () => {
      if (pdfUrlRef.current) {
        try {
          URL.revokeObjectURL(pdfUrlRef.current);
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  const syncOrgFieldsFromSettings = useCallback(() => {
    setOrganizationName(
      settings?.organizationName?.trim() || 'NexGen Women Empowerment & Youth Leadership Council'
    );
    setOrganizationSubtitle(
      settings?.tagline?.trim() || 'Council Secretariat · Women Empowerment & Youth Leadership'
    );
    setOrganizationAddress(
      settings?.officeAddress?.trim() || 'Executive Secretariat, Sialkot, Punjab, Pakistan'
    );
    setOrganizationEmail(settings?.contactEmail?.trim() || 'admin@nexgencouncil.bond');
    setOrganizationPhone(settings?.contactPhone?.trim() || '+1 (800) 482-9380');
    setOrganizationWebsite(settings?.siteUrl?.trim() || 'https://nexgencouncil.bond');
    setRegistrationNumber(
      settings?.registrationNumber?.trim() || 'Registered Civil Society & Non-Profit Initiative #092-2024'
    );
  }, [settings]);

  const applyJalwaSbwPreset = useCallback(() => {
    setRecipientTitle('Ms.');
    setRecipientName('Jalwa Nawab');
    setRecipientEmail('g4264107@gmail.com');
    setRecipientPhone('+92 311 9158862');
    setLocation('Swat, Khyber Pakhtunkhwa, Pakistan');
    setNationality('Pakistani');
    setOrganizationRole('Manager – Swat');
    setProgramOrPurpose('SBW Berlin Scholarship – Germany');
    setScholarshipDetail('SBW Berlin Scholarship – Bachelor\'s Studies');
    setAddressee('The Scholarship Selection Committee\nSBW Berlin\nGermany');
    setSubjectLine('Official Recommendation for Ms. Jalwa Nawab');
    setSalutation('Dear Members of the Scholarship Selection Committee,');
    setBodyText(JALWA_SBW_BODY_PARAGRAPHS.join('\n\n'));
    setIssueDate(new Date().toISOString().split('T')[0]);
    setIncludeOfficialSeal(true);
    setIncludeQrVerification(true);
    syncOrgFieldsFromSettings();
  }, [syncOrgFieldsFromSettings]);

  // Fetch Signatories on open
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingSignatories(true);
    authFetch('/api/admin/signatories?activeOnly=true&forIssuance=true')
      .then(res => res.json())
      .then(data => {
        if (!active) return;
        const list: SignatoryProfile[] = Array.isArray(data) ? data : [];
        setSignatories(list);
        if (!existingLetter?.signatoryId && list.length > 0) {
          const def = list.find(s => s.isDefault) || list[0];
          setSignatoryId(def.id);
          setSignatoryName(def.name);
          setSignatoryTitle(def.title);
        }
      })
      .catch(() => {
        if (active) setSignatories([]);
      })
      .finally(() => {
        if (active) setLoadingSignatories(false);
      });
    return () => {
      active = false;
    };
  }, [open, existingLetter?.signatoryId]);

  // Load selected signatory preview assets (falls back to static logo/seal if default asset unavailable)
  useEffect(() => {
    if (!open || !signatoryId) {
      setSignaturePreviewUrl(null);
      setStampPreviewUrl(null);
      return;
    }
    const sig = signatories.find(s => s.id === signatoryId);
    if (!sig) return;

    let cancelled = false;
    let sigObjUrl: string | null = null;
    let stampObjUrl: string | null = null;

    if (sig.hasSignatureImage) {
      authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/signature`)
        .then(r => (r.ok ? r.blob() : null))
        .then(blob => {
          if (!cancelled && blob) {
            sigObjUrl = URL.createObjectURL(blob);
            setSignaturePreviewUrl(sigObjUrl);
          }
        })
        .catch(() => {});
    } else if (sig.name.toLowerCase().includes('minahil') || sig.isDefault) {
      setSignaturePreviewUrl('/assets/minahil_signature.png');
    } else {
      setSignaturePreviewUrl(null);
    }

    if (sig.hasStampImage) {
      authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/stamp`)
        .then(r => (r.ok ? r.blob() : null))
        .then(blob => {
          if (!cancelled && blob) {
            stampObjUrl = URL.createObjectURL(blob);
            setStampPreviewUrl(stampObjUrl);
          }
        })
        .catch(() => {});
    } else {
      setStampPreviewUrl('/assets/nexgen_gold_seal.png');
    }

    return () => {
      cancelled = true;
      if (sigObjUrl) URL.revokeObjectURL(sigObjUrl);
      if (stampObjUrl) URL.revokeObjectURL(stampObjUrl);
    };
  }, [open, signatoryId, signatories]);

  // Populate modal fields on open
  useEffect(() => {
    if (!open) return;
    setPreviewMode('html');
    setPdfBlobUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    if (existingLetter) {
      setSavedLetter(existingLetter);
      setRecipientTitle(existingLetter.recipientTitle ?? 'Ms.');
      setRecipientName(existingLetter.recipientName || '');
      setRecipientEmail(existingLetter.recipientEmail || '');
      setRecipientPhone(existingLetter.recipientPhone || '');
      setLocation(existingLetter.location || '');
      setNationality(existingLetter.nationality || 'Pakistani');
      setOrganizationRole(existingLetter.organizationRole || '');
      setProgramOrPurpose(existingLetter.programOrPurpose || '');
      setScholarshipDetail(existingLetter.scholarshipDetail || '');
      setReferenceCode(existingLetter.referenceCode || '');
      setAddressee(existingLetter.addressee || '');
      setSubjectLine(existingLetter.subjectLine || '');
      setSalutation(existingLetter.salutation || '');
      setBodyText(
        Array.isArray(existingLetter.bodyParagraphs)
          ? existingLetter.bodyParagraphs.join('\n\n')
          : DEFAULT_BLANK_BODY
      );
      setIssueDate(existingLetter.issueDate || new Date().toISOString().split('T')[0]);
      setValidUntil(existingLetter.validUntil || '');
      setOrganizationName(existingLetter.organizationName || '');
      setOrganizationSubtitle(existingLetter.organizationSubtitle || '');
      setOrganizationAddress(existingLetter.organizationAddress || '');
      setOrganizationEmail(existingLetter.organizationEmail || '');
      setOrganizationPhone(existingLetter.organizationPhone || '');
      setOrganizationWebsite(existingLetter.organizationWebsite || '');
      setRegistrationNumber(existingLetter.registrationNumber || '');
      setSignatoryId(existingLetter.signatoryId || '');
      setSignatoryName(existingLetter.signatoryName || '');
      setSignatoryTitle(existingLetter.signatoryTitle || '');
      setIncludeOfficialSeal(existingLetter.includeOfficialSeal !== false);
      setIncludeQrVerification(existingLetter.includeQrVerification !== false);
    } else if (presetMode === 'jalwa_sbw') {
      setSavedLetter(null);
      setReferenceCode('');
      setValidUntil('');
      applyJalwaSbwPreset();
    } else {
      setSavedLetter(null);
      setRecipientTitle('Ms.');
      setRecipientName('');
      setRecipientEmail('');
      setRecipientPhone('');
      setLocation('');
      setNationality('Pakistani');
      setOrganizationRole('');
      setProgramOrPurpose('');
      setScholarshipDetail('');
      setReferenceCode('');
      setAddressee('The Selection Committee');
      setSubjectLine('');
      setSalutation('Dear Members of the Selection Committee,');
      setBodyText(DEFAULT_BLANK_BODY);
      setIssueDate(new Date().toISOString().split('T')[0]);
      setValidUntil('');
      setIncludeOfficialSeal(true);
      setIncludeQrVerification(true);
      syncOrgFieldsFromSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existingLetter, presetMode]);

  const currentLetter = savedLetter || existingLetter || null;

  const parseParagraphs = (raw: string): string[] =>
    raw
      .split(/\n\s*\n+/)
      .map(p => p.trim())
      .filter(Boolean);

  const handleSignatoryChange = (nextId: string) => {
    setSignatoryId(nextId);
    const chosen = signatories.find(s => s.id === nextId);
    if (chosen) {
      setSignatoryName(chosen.name);
      setSignatoryTitle(chosen.title);
    }
  };

  const fetchPdfBlob = useCallback(
    async (letterId: string, disposition: 'inline' | 'attachment' = 'inline'): Promise<Blob> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
      try {
        const res = await authFetch(
          `/api/recommendation-letters/${encodeURIComponent(letterId)}/pdf?disposition=${disposition}&t=${Date.now()}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to generate A4 PDF');
        }
        return await res.blob();
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          throw new Error('PDF generation timed out. Please try again.');
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
    []
  );

  const handleSaveOrIssue = async (): Promise<RecommendationLetter | null> => {
    const paragraphs = parseParagraphs(bodyText);
    if (!recipientName.trim() || !organizationRole.trim() || !programOrPurpose.trim()) {
      addToast('Please fill Recipient Name, Organizational Position, and Program/Scholarship.', 'error');
      return null;
    }
    if (paragraphs.length === 0) {
      addToast('Please provide at least one letter body paragraph.', 'error');
      return null;
    }

    setSaving(true);
    try {
      const isEditing = Boolean(currentLetter?.id);
      const endpoint = isEditing
        ? `/api/admin/recommendation-letters/${encodeURIComponent(currentLetter!.id)}`
        : '/api/admin/recommendation-letters';

      const computedSubject =
        subjectLine.trim() ||
        `Official Recommendation for ${[recipientTitle.trim(), recipientName.trim()].filter(Boolean).join(' ')}`;

      const res = await authFetch(endpoint, {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCode: referenceCode.trim() || undefined,
          recipientTitle: recipientTitle.trim(),
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim() || undefined,
          recipientPhone: recipientPhone.trim() || undefined,
          location: location.trim(),
          nationality: nationality.trim(),
          organizationRole: organizationRole.trim(),
          programOrPurpose: programOrPurpose.trim(),
          scholarshipDetail: scholarshipDetail.trim() || programOrPurpose.trim(),
          addressee: addressee.trim(),
          subjectLine: computedSubject,
          salutation: salutation.trim(),
          bodyParagraphs: paragraphs,
          organizationName: organizationName.trim(),
          organizationSubtitle: organizationSubtitle.trim(),
          organizationAddress: organizationAddress.trim(),
          organizationEmail: organizationEmail.trim(),
          organizationPhone: organizationPhone.trim(),
          organizationWebsite: organizationWebsite.trim(),
          registrationNumber: registrationNumber.trim(),
          issueDate: issueDate.trim(),
          validUntil: validUntil.trim() || undefined,
          signatoryId: signatoryId || undefined,
          signatoryName: signatoryName.trim() || undefined,
          signatoryTitle: signatoryTitle.trim() || undefined,
          includeOfficialSeal,
          includeQrVerification
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save recommendation letter.');
      }

      setSavedLetter(data);
      addToast(
        isEditing
          ? `Recommendation Letter ${data.letterNumber} updated.`
          : `Official Recommendation Letter ${data.letterNumber} issued & verified!`,
        'success'
      );
      if (onSaved) onSaved(data);

      if (previewMode === 'pdf') {
        try {
          const blob = await fetchPdfBlob(data.id, 'inline');
          setPdfBlobUrl(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        } catch {
          /* best effort */
        }
      }
      return data;
    } catch (err: any) {
      addToast(err.message || 'Failed to save recommendation letter', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleLoadPdfPreview = async () => {
    if (previewLoading) return;
    let target = currentLetter;
    if (!target) {
      target = await handleSaveOrIssue();
      if (!target) return;
    } else {
      // Save latest edits first so real PDF always matches editor
      const updated = await handleSaveOrIssue();
      if (updated) target = updated;
    }
    setPreviewLoading(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'inline');
      setPdfBlobUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setPreviewMode('pdf');
    } catch (err: any) {
      addToast(err.message || 'Failed to render PDF preview', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    const saved = await handleSaveOrIssue();
    const target = saved || currentLetter;
    if (!target) return;

    setDownloadingPdf(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'attachment');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `NexGen-Recommendation-${target.letterNumber}-${target.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      addToast(`Downloaded official A4 PDF (${target.letterNumber}).`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not download PDF', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintPdf = async () => {
    if (printing) return;
    const saved = await handleSaveOrIssue();
    const target = saved || currentLetter;
    if (!target) return;

    setPrinting(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'inline');
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = url;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          /* fallback handled by user */
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 60000);
      };
      document.body.appendChild(iframe);
    } catch (err: any) {
      addToast(err.message || 'Could not prepare A4 print.', 'error');
    } finally {
      setPrinting(false);
    }
  };

  const handleSaveAndOpenEmail = async () => {
    if (syncingEmailTrigger) return;
    setSyncingEmailTrigger(true);
    try {
      const target = await handleSaveOrIssue();
      if (target && onOpenSendEmail) {
        onOpenSendEmail(target);
      }
    } finally {
      setSyncingEmailTrigger(false);
    }
  };

  if (!open) return null;

  const formattedIssueDate = (() => {
    const d = new Date(issueDate || Date.now());
    return Number.isNaN(d.getTime())
      ? issueDate
      : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  })();

  const previewParagraphs = parseParagraphs(bodyText);
  const displaySubject =
    subjectLine.trim() ||
    `Official Recommendation for ${[recipientTitle.trim(), recipientName.trim()].filter(Boolean).join(' ') || 'Applicant'}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-serif font-bold text-base text-white truncate">
                  {currentLetter ? 'Edit & Verify Recommendation Letter' : 'Issue Official Letter of Recommendation'}
                </h2>
                {currentLetter?.letterNumber && (
                  <span className="px-2 py-0.5 rounded bg-amber-400/20 border border-amber-400/40 text-amber-200 font-mono text-[11px] font-bold">
                    {currentLetter.letterNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Full Council letterhead, verified signatory signature, official stamp seal, QR authenticity &amp; email PDF dispatch
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!currentLetter && (
              <button
                type="button"
                onClick={applyJalwaSbwPreset}
                className="px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Load Jalwa Nawab (SBW Berlin)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close studio"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Split-Pane Studio Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT PANE: Structured Form */}
          <div className="lg:col-span-5 xl:col-span-5 h-full overflow-y-auto border-r border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-5">
            {/* Section 1: Candidate Details */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  1. Applicant Information
                </h3>
                <span className="text-[11px] text-slate-500">Printed in Official Table</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Title</label>
                  <input
                    type="text"
                    value={recipientTitle}
                    onChange={e => setRecipientTitle(e.target.value)}
                    placeholder="Ms. / Mr."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={e => setRecipientName(e.target.value)}
                    placeholder="e.g., Jalwa Nawab"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={e => setRecipientEmail(e.target.value)}
                    placeholder="g4264107@gmail.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={recipientPhone}
                    onChange={e => setRecipientPhone(e.target.value)}
                    placeholder="+92 311 9158862"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Location</label>
                  <input
                    type="text"
                    value={location}
                    onChange={e => setLocation(e.target.value)}
                    placeholder="Swat, Khyber Pakhtunkhwa, Pakistan"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nationality</label>
                  <input
                    type="text"
                    value={nationality}
                    onChange={e => setNationality(e.target.value)}
                    placeholder="Pakistani"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Organizational Position *</label>
                  <input
                    type="text"
                    value={organizationRole}
                    onChange={e => setOrganizationRole(e.target.value)}
                    placeholder="Manager – Swat"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Scholarship / Purpose Heading *</label>
                  <input
                    type="text"
                    value={programOrPurpose}
                    onChange={e => setProgramOrPurpose(e.target.value)}
                    placeholder="SBW Berlin Scholarship – Germany"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Scholarship Table Detail</label>
                  <input
                    type="text"
                    value={scholarshipDetail}
                    onChange={e => setScholarshipDetail(e.target.value)}
                    placeholder="SBW Berlin Scholarship – Bachelor's Studies"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={issueDate}
                    onChange={e => setIssueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Addressee & Letter Content */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                2. Correspondence &amp; Official Content
              </h3>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">To / Selection Committee Address</label>
                <textarea
                  rows={3}
                  value={addressee}
                  onChange={e => setAddressee(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject Line</label>
                  <input
                    type="text"
                    value={subjectLine}
                    onChange={e => setSubjectLine(e.target.value)}
                    placeholder="Official Recommendation for Ms. Jalwa Nawab"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Salutation</label>
                  <input
                    type="text"
                    value={salutation}
                    onChange={e => setSalutation(e.target.value)}
                    placeholder="Dear Members of the Scholarship Selection Committee,"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Letter Body Paragraphs * (Separate paragraphs with a blank line)
                  </label>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {previewParagraphs.length} paragraph{previewParagraphs.length === 1 ? '' : 's'}
                  </span>
                </div>
                <textarea
                  rows={10}
                  value={bodyText}
                  onChange={e => setBodyText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs leading-relaxed bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            </div>

            {/* Section 3: Official Organization Header & Verification Info */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-indigo-700" />
                  <span>3. Organization Letterhead Details</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    syncOrgFieldsFromSettings();
                    addToast('Organization letterhead details synced from Website Settings.', 'info');
                  }}
                  className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sync from Settings</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Organization Name</label>
                <input
                  type="text"
                  value={organizationName}
                  onChange={e => setOrganizationName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Email Address</label>
                  <input
                    type="email"
                    value={organizationEmail}
                    onChange={e => setOrganizationEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Contact Number</label>
                  <input
                    type="text"
                    value={organizationPhone}
                    onChange={e => setOrganizationPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Office Address</label>
                <input
                  type="text"
                  value={organizationAddress}
                  onChange={e => setOrganizationAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Registration / Charter #</label>
                  <input
                    type="text"
                    value={registrationNumber}
                    onChange={e => setRegistrationNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Website Domain</label>
                  <input
                    type="text"
                    value={organizationWebsite}
                    onChange={e => setOrganizationWebsite(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Authorized Signatory, Seal & QR Verification */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>4. Authorized Representative &amp; Verification</span>
              </h3>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Authorized Signatory Profile {loadingSignatories ? '(Loading...)' : ''}
                </label>
                <select
                  value={signatoryId}
                  onChange={e => handleSignatoryChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                >
                  {signatories.length === 0 ? (
                    <option value="">Default Executive Signatory</option>
                  ) : (
                    signatories.map(sig => (
                      <option key={sig.id} value={sig.id}>
                        {sig.name} — {sig.title} {sig.isDefault ? '(Default)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Representative Name</label>
                  <input
                    type="text"
                    value={signatoryName}
                    onChange={e => setSignatoryName(e.target.value)}
                    placeholder="Minahil Imran Awan"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Designation</label>
                  <input
                    type="text"
                    value={signatoryTitle}
                    onChange={e => setSignatoryTitle(e.target.value)}
                    placeholder="Founder & Executive Director"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeOfficialSeal}
                    onChange={e => setIncludeOfficialSeal(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-900"
                  />
                  <Stamp className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span className="font-semibold text-slate-700">Official Organization Stamp</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeQrVerification}
                    onChange={e => setIncludeQrVerification(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-900"
                  />
                  <QrCode className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <span className="font-semibold text-slate-700">QR Verification Code</span>
                </label>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Live Official Letterhead Preview & Real PDF Viewer */}
          <div className="lg:col-span-7 xl:col-span-7 h-full flex flex-col bg-slate-200/75 overflow-hidden">
            {/* Preview Toolbar */}
            <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100">
                <button
                  type="button"
                  onClick={() => setPreviewMode('html')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    previewMode === 'html'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Live Letterhead Preview
                </button>
                <button
                  type="button"
                  onClick={handleLoadPdfPreview}
                  disabled={previewLoading}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    previewMode === 'pdf'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{previewLoading ? 'Generating PDF...' : 'Real Official PDF'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500">
                {currentLetter ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Saved · {currentLetter.letterNumber}</span>
                  </span>
                ) : (
                  <span>Preview updates live as you edit</span>
                )}
              </div>
            </div>

            {/* Preview Canvas */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex justify-center">
              {previewMode === 'pdf' && pdfBlobUrl ? (
                <div className="w-full h-full min-h-[540px] bg-white rounded-xl border border-slate-300 overflow-hidden shadow-md">
                  <iframe
                    src={pdfBlobUrl}
                    title="Official Recommendation Letter PDF"
                    className="w-full h-full border-0"
                  />
                </div>
              ) : (
                <div className="w-full max-w-[760px] bg-white rounded-sm shadow-lg border border-slate-300 p-6 sm:p-9 relative text-slate-800 h-fit">
                  {/* Double Official Border */}
                  <div className="border-2 border-[#162A4D] p-1">
                    <div className="border border-[#B88A28] p-5 sm:p-7 space-y-5">
                      {/* Header Row */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#162A4D] pb-4">
                        <div className="flex items-start gap-3.5">
                          <img
                            src="/logo.png"
                            alt="Council Logo"
                            className="w-14 h-14 object-contain shrink-0"
                          />
                          <div className="space-y-0.5">
                            <h4 className="font-serif font-bold text-sm sm:text-base text-[#162A4D] uppercase leading-snug">
                              {organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'}
                            </h4>
                            {registrationNumber && (
                              <p className="text-[11px] font-semibold text-[#B88A28]">{registrationNumber}</p>
                            )}
                            <p className="text-[11px] text-slate-600">{organizationAddress}</p>
                            <p className="text-[11px] text-slate-600">
                              {organizationEmail} &nbsp;|&nbsp; {organizationPhone}
                            </p>
                          </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 text-right shrink-0 min-w-[165px]">
                          <span className="text-[9px] font-bold uppercase tracking-widest text-[#B88A28] block">
                            Official Recommendation
                          </span>
                          <span className="font-mono font-bold text-xs text-[#162A4D] block mt-0.5">
                            {currentLetter?.letterNumber || 'NXG-REC-2026-DRAFT'}
                          </span>
                          <span className="text-[10px] text-slate-500 block mt-0.5">
                            Issued: {formattedIssueDate}
                          </span>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase tracking-wider">
                            {currentLetter?.effectiveStatus || 'VERIFIED'}
                          </span>
                        </div>
                      </div>

                      {/* Title Banner */}
                      <div className="bg-[#162A4D] text-white text-center py-2.5 px-4 rounded-xs">
                        <h5 className="font-serif font-bold text-sm sm:text-base tracking-wide uppercase">
                          Official Letter of Recommendation
                        </h5>
                        {programOrPurpose && (
                          <p className="text-[11px] text-[#F1D583] mt-0.5">For {programOrPurpose}</p>
                        )}
                      </div>

                      <div className="text-xs font-medium text-slate-700">
                        Date: <strong className="text-slate-900">{formattedIssueDate}</strong>
                      </div>

                      {/* Applicant Table */}
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#162A4D] mb-1.5">
                          Applicant Information
                        </p>
                        <div className="border border-slate-300 divide-y divide-slate-200 text-xs">
                          {[
                            ['Full Name:', [recipientTitle, recipientName].filter(Boolean).join(' ') || '—'],
                            ['Email Address:', recipientEmail || '—'],
                            ['Phone Number:', recipientPhone || '—'],
                            ['Location:', location || '—'],
                            ['Nationality:', nationality || '—'],
                            ['Organizational Position:', organizationRole || '—'],
                            ['Scholarship:', scholarshipDetail || programOrPurpose || '—']
                          ].map(([k, v]) => (
                            <div key={k} className="grid grid-cols-12">
                              <div className="col-span-4 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 border-r border-slate-200">
                                {k}
                              </div>
                              <div className="col-span-8 px-3 py-1.5 text-slate-900">{v}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Addressee & Subject */}
                      <div className="space-y-2 text-xs leading-relaxed">
                        <div className="whitespace-pre-line text-slate-800">
                          <span className="font-semibold block">To:</span>
                          {addressee}
                        </div>
                        <p className="font-bold text-[#162A4D]">Subject: {displaySubject}</p>
                        <p className="text-slate-800">{salutation}</p>
                      </div>

                      {/* Paragraphs */}
                      <div className="space-y-3 text-xs leading-relaxed text-slate-800 text-justify">
                        {previewParagraphs.map((para, idx) => (
                          <p key={idx}>{para}</p>
                        ))}
                      </div>

                      {/* Atomic Signature, Stamp & QR Footer */}
                      <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                        <div className="sm:col-span-6 space-y-1 text-xs">
                          <p className="font-medium text-slate-700">Sincerely,</p>
                          <div className="pt-1">
                            {signaturePreviewUrl ? (
                              <img
                                src={signaturePreviewUrl}
                                alt="Authorized Signature"
                                className="h-12 object-contain"
                              />
                            ) : (
                              <div className="h-10 flex items-end font-serif italic text-indigo-950 text-base">
                                {signatoryName || 'Authorized Representative'}
                              </div>
                            )}
                            <div className="border-t border-slate-400 w-52 mt-1 pt-1">
                              <p className="font-bold text-[#162A4D]">{signatoryName || 'Minahil Imran Awan'}</p>
                              <p className="text-[11px] font-semibold text-[#B88A28]">
                                {signatoryTitle || 'Founder & Executive Director'}
                              </p>
                              <p className="text-[11px] text-slate-600">{organizationName}</p>
                              <p className="text-[10px] text-slate-500 mt-1">Official Email: {organizationEmail}</p>
                              <p className="text-[10px] text-slate-500">Contact Number: {organizationPhone}</p>
                              <p className="text-[10px] text-slate-500">Office Address: {organizationAddress}</p>
                            </div>
                          </div>
                        </div>

                        <div className="sm:col-span-3 flex flex-col items-center justify-center">
                          {includeOfficialSeal && (
                            <div className="text-center space-y-1">
                              {stampPreviewUrl ? (
                                <img
                                  src={stampPreviewUrl}
                                  alt="Official Organization Stamp"
                                  className="w-24 h-24 object-contain mx-auto opacity-90"
                                />
                              ) : (
                                <div className="w-20 h-20 rounded-full border-2 border-[#B88A28] flex items-center justify-center text-[9px] font-bold text-[#162A4D] text-center p-2">
                                  OFFICIAL COUNCIL SEAL
                                </div>
                              )}
                              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">
                                Official Stamp
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="sm:col-span-3 flex flex-col items-center sm:items-end justify-end">
                          {includeQrVerification && (
                            <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-center space-y-1">
                              <div className="w-16 h-16 mx-auto bg-white border border-slate-200 rounded flex items-center justify-center text-[#162A4D]">
                                <QrCode className="w-11 h-11" />
                              </div>
                              <span className="text-[9px] font-bold uppercase tracking-wider text-[#162A4D] block">
                                Scan to Verify
                              </span>
                              <span className="text-[8px] font-mono text-slate-500 block">
                                {currentLetter?.letterNumber || 'QR Embedded in PDF'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Action Bar */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={printing || saving}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{printing ? 'Preparing Print...' : 'Print A4'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf || saving}
              className="px-3.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'Generating PDF...' : 'Save & Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveOrIssue}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
              <span>{saving ? 'Saving...' : currentLetter ? 'Update Official Letter' : 'Issue Official Letter'}</span>
            </button>

            {onOpenSendEmail && (
              <button
                type="button"
                onClick={handleSaveAndOpenEmail}
                disabled={syncingEmailTrigger || saving}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{syncingEmailTrigger ? 'Preparing...' : 'Save & Send by Email'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
