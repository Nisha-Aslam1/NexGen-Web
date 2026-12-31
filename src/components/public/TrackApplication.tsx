import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Search,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  ArrowRight,
  Award,
  Sparkles,
  Lock,
  QrCode,
  Camera,
  FileCheck2,
  Download,
  Eye,
  ShieldCheck,
  ShieldAlert,
  FileText,
  X,
  Calendar,
  Video
} from 'lucide-react';
import { VolunteerIdCardModal, IssueOfficialCardPayload, IssueOfficialCardResult } from '../admin/VolunteerIdCardModal.tsx';
import { CardScannerModal } from './CardScannerModal.tsx';
import { PublicAppointmentVerification, PublicRecommendationVerification } from '../../types.ts';
import { PaymentReceiptModal, PrintablePaymentReceiptData } from '../shared/PaymentReceiptModal.tsx';
import { EventCertificateModal } from '../shared/EventCertificateModal.tsx';

export const TrackApplication: React.FC = () => {
  const { setActivePage } = useApp();
  const [refCode, setRefCode] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [applicationData, setApplicationData] = useState<any | null>(null);
  const [showIdCard, setShowIdCard] = useState<boolean>(false);
  const [showScanner, setShowScanner] = useState<boolean>(false);

  // Official Appointment & Recommendation Letter Verification & PDF Viewing State
  const [tokenVerification, setTokenVerification] = useState<PublicAppointmentVerification | null>(null);
  const [recTokenVerification, setRecTokenVerification] = useState<PublicRecommendationVerification | null>(null);
  const [verifyingToken, setVerifyingToken] = useState<boolean>(false);
  const [viewingLetterModal, setViewingLetterModal] = useState<boolean>(false);
  const [viewingLetterKind, setViewingLetterKind] = useState<'appointment' | 'recommendation'>('appointment');
  const [viewingLetterMeta, setViewingLetterMeta] = useState<{
    id: string;
    letterNumber?: string;
    verificationToken?: string;
    effectiveStatus?: string;
  } | null>(null);
  const [letterPdfUrl, setLetterPdfUrl] = useState<string | null>(null);
  const [loadingLetterPdf, setLoadingLetterPdf] = useState<boolean>(false);
  const [letterPdfError, setLetterPdfError] = useState<string | null>(null);
  const [downloadingLetterPdf, setDownloadingLetterPdf] = useState<boolean>(false);
  const [trackReceiptModalData, setTrackReceiptModalData] = useState<PrintablePaymentReceiptData | null>(null);
  const [showEventCertificateModal, setShowEventCertificateModal] = useState<boolean>(false);

  useDocumentSEO({
    title: 'Track Application Status | NexGen Council',
    description: 'Check the real-time review status of your NexGen Council volunteer enrollment or fellowship application and download your Member ID card.',
    canonicalPath: '/track',
    ogType: 'website',
    ogImage: '',
    ogImageAlt: '',
    noindex: true,
    robotsContent: 'noindex, follow, noimageindex'
  });

  const lookupCode = useCallback(async (codeToLookup: string) => {
    const clean = codeToLookup.trim();
    if (!clean) return;

    setLoading(true);
    setError(null);
    setApplicationData(null);

    try {
      const res = await fetch(`/api/applications/verify/${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Reference code not found.');
      }
      setApplicationData(data);
    } catch (err: any) {
      setError(err.message || 'Unable to locate application. Please check your reference code.');
    } finally {
      setLoading(false);
    }
  }, []);

  const verifyAppointmentToken = useCallback(async (tokenToVerify: string, codeHint?: string) => {
    const cleanToken = tokenToVerify.trim();
    if (!cleanToken) return;
    setVerifyingToken(true);
    try {
      const preferRec = Boolean(codeHint && codeHint.toUpperCase().startsWith('NXG-REC-'));
      if (preferRec) {
        const recRes = await fetch(`/api/recommendation-letters/verify/${encodeURIComponent(cleanToken)}`);
        const recData = await recRes.json();
        if (recRes.ok && recData?.found) {
          setRecTokenVerification(recData);
          setTokenVerification(null);
          return;
        }
      }

      const res = await fetch(`/api/appointment-letters/verify/${encodeURIComponent(cleanToken)}`);
      const data = await res.json();
      if (res.ok && data?.found) {
        setTokenVerification(data);
        setRecTokenVerification(null);
        return;
      }

      // Fallback check against Official Recommendation Letters
      const recRes = await fetch(`/api/recommendation-letters/verify/${encodeURIComponent(cleanToken)}`);
      const recData = await recRes.json();
      if (recRes.ok && recData?.found) {
        setRecTokenVerification(recData);
        setTokenVerification(null);
        return;
      }

      setRecTokenVerification(null);
      setTokenVerification(data);
    } catch {
      setRecTokenVerification(null);
      setTokenVerification({
        found: false,
        effectiveStatus: 'NOT FOUND',
        organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
        documentType: 'Official Council Document Verification'
      });
    } finally {
      setVerifyingToken(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code');
    const tokenParam = params.get('token');
    let prefill = '';
    try {
      prefill = sessionStorage.getItem('nexgen_track_prefill_code') || '';
      if (prefill) sessionStorage.removeItem('nexgen_track_prefill_code');
    } catch {
      // ignore storage errors
    }

    if (tokenParam && tokenParam.trim()) {
      verifyAppointmentToken(tokenParam.trim(), codeParam || prefill);
    }

    const initialCode = (codeParam || prefill).trim();
    if (initialCode) {
      const upper = initialCode.toUpperCase();
      setRefCode(upper);
      lookupCode(upper);
    }

    const handleCustomTrackEvent = (event: Event) => {
      const custom = event as CustomEvent<{ code?: string }>;
      const nextCode = custom.detail?.code?.trim();
      if (nextCode) {
        const upper = nextCode.toUpperCase();
        setRefCode(upper);
        lookupCode(upper);
      }
    };

    window.addEventListener('nexgen:track-code', handleCustomTrackEvent);
    return () => window.removeEventListener('nexgen:track-code', handleCustomTrackEvent);
  }, [lookupCode, verifyAppointmentToken]);

  useEffect(() => {
    return () => {
      if (letterPdfUrl) {
        URL.revokeObjectURL(letterPdfUrl);
      }
    };
  }, [letterPdfUrl]);

  const closeLetterViewer = () => {
    setViewingLetterModal(false);
    setViewingLetterMeta(null);
    setLetterPdfError(null);
    if (letterPdfUrl) {
      URL.revokeObjectURL(letterPdfUrl);
      setLetterPdfUrl(null);
    }
  };

  const handleOpenOfficialLetter = async (
    letterId: string,
    verificationToken: string,
    kind: 'appointment' | 'recommendation' = 'appointment',
    letterNumber?: string,
    effectiveStatus?: string
  ) => {
    setViewingLetterKind(kind);
    setViewingLetterMeta({ id: letterId, verificationToken, letterNumber, effectiveStatus });
    setViewingLetterModal(true);
    setLoadingLetterPdf(true);
    setLetterPdfError(null);
    if (letterPdfUrl) {
      URL.revokeObjectURL(letterPdfUrl);
      setLetterPdfUrl(null);
    }
    try {
      const endpoint =
        kind === 'recommendation'
          ? `/api/recommendation-letters/${encodeURIComponent(letterId)}/pdf?token=${encodeURIComponent(verificationToken)}&disposition=inline`
          : `/api/appointment-letters/${encodeURIComponent(letterId)}/pdf?token=${encodeURIComponent(verificationToken)}&disposition=inline`;
      const res = await fetch(endpoint);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Official council letter could not be loaded.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setLetterPdfUrl(url);
    } catch (err: any) {
      setLetterPdfError(err.message || 'Unable to load official letter PDF.');
    } finally {
      setLoadingLetterPdf(false);
    }
  };

  const handleDownloadVerifiedPdf = async (
    letterId: string,
    verificationToken: string,
    letterNumber?: string,
    kind: 'appointment' | 'recommendation' = 'appointment'
  ) => {
    setDownloadingLetterPdf(true);
    setLetterPdfError(null);
    try {
      const endpoint =
        kind === 'recommendation'
          ? `/api/recommendation-letters/${encodeURIComponent(letterId)}/pdf?token=${encodeURIComponent(verificationToken)}`
          : `/api/appointment-letters/${encodeURIComponent(letterId)}/pdf?token=${encodeURIComponent(verificationToken)}`;
      const res = await fetch(endpoint);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Download is restricted for this official letter.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${letterNumber || (kind === 'recommendation' ? 'NexGen-Recommendation-Letter' : 'NexGen-Appointment-Letter')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to download verified PDF.');
    } finally {
      setDownloadingLetterPdf(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await lookupCode(refCode);
  };

  const handleUploadSinglePhoto = async (
    photoDataUrl: string
  ): Promise<{ ok: boolean; photoUrl?: string; error?: string }> => {
    if (!applicationData?.referenceCode) {
      return { ok: false, error: 'Missing application reference code.' };
    }
    try {
      const res = await fetch(
        `/api/applications/verify/${encodeURIComponent(applicationData.referenceCode)}/upload-photo`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photoDataUrl })
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setApplicationData((prev: any) =>
            prev
              ? {
                  ...prev,
                  idCardPhotoLocked: true,
                  idCardIssued: Boolean(data.idCardIssued ?? prev.idCardIssued),
                  idCardPhotoUrl: data.photoUrl || prev.idCardPhotoUrl,
                  avatar: data.photoUrl || prev.avatar
                }
              : prev
          );
        }
        return { ok: false, error: data.error || 'Only one portrait image upload is permitted.' };
      }

      setApplicationData((prev: any) =>
        prev
          ? {
              ...prev,
              avatar: data.photoUrl || prev.avatar,
              idCardPhotoUrl: data.photoUrl || prev.idCardPhotoUrl,
              idCardPhotoLocked: true
            }
          : prev
      );

      return { ok: true, photoUrl: data.photoUrl };
    } catch {
      return { ok: false, error: 'Network error while saving portrait photograph.' };
    }
  };

  const handleIssueOfficialCard = async (
    payload: IssueOfficialCardPayload
  ): Promise<IssueOfficialCardResult> => {
    if (!applicationData?.referenceCode) {
      return { ok: false, error: 'Missing application reference code.' };
    }
    try {
      const res = await fetch(
        `/api/applications/verify/${encodeURIComponent(applicationData.referenceCode)}/issue-id-card`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setApplicationData((prev: any) =>
            prev
              ? {
                  ...prev,
                  idCardIssued: true,
                  idCardPhotoLocked: true,
                  idCardIssuedAt: data.issuedAt || prev.idCardIssuedAt,
                  idCardPhotoUrl: data.photoUrl || prev.idCardPhotoUrl,
                  avatar: data.photoUrl || prev.avatar
                }
              : prev
          );
        }
        return { ok: false, error: data.error || 'Unable to issue Official ID Card.' };
      }

      setApplicationData((prev: any) =>
        prev
          ? {
              ...prev,
              city: payload.city || prev.city,
              phone: payload.phone || prev.phone,
              avatar: data.photoUrl || prev.avatar,
              idCardPhotoUrl: data.photoUrl || prev.idCardPhotoUrl,
              idCardPhotoLocked: true,
              idCardIssued: true,
              idCardIssuedAt: data.issuedAt
            }
          : prev
      );

      return {
        ok: true,
        photoUrl: data.photoUrl,
        issuedAt: data.issuedAt
      };
    } catch {
      return { ok: false, error: 'Network error while saving your Official ID Card record.' };
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Approved':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Application Approved
          </span>
        );
      case 'Shortlisted':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-semibold">
            <Award className="w-3.5 h-3.5 text-indigo-700" /> Shortlisted for Review
          </span>
        );
      case 'Under Review':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold">
            <Clock className="w-3.5 h-3.5 text-amber-700" /> In Committee Review
          </span>
        );
      case 'Rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-semibold">
            <XCircle className="w-3.5 h-3.5 text-rose-600" /> Application Declined
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-semibold">
            <Clock className="w-3.5 h-3.5 text-slate-600" /> Pending Initial Review
          </span>
        );
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-16">
      <div className="text-center space-y-3 mb-10">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-900 text-xs font-semibold uppercase tracking-wider border border-indigo-100">
          <Search className="w-3.5 h-3.5 text-indigo-700" /> Status Lookup
        </span>
        <h1 className="text-3xl sm:text-4xl font-serif font-bold text-slate-900 tracking-tight">
          Track Your Application &amp; Member Status
        </h1>
        <p className="text-slate-600 max-w-lg mx-auto text-sm sm:text-base">
          Enter your volunteer, designation, membership, payment, event pass, or E-Certificate reference code (e.g.,{' '}
          <code className="bg-slate-100 px-2 py-0.5 rounded text-indigo-900 font-mono text-xs">NXG-2026-8812</code>,{' '}
          <code className="bg-slate-100 px-2 py-0.5 rounded text-indigo-900 font-mono text-xs">NGX-2026-1234</code>,{' '}
          <code className="bg-slate-100 px-2 py-0.5 rounded text-indigo-900 font-mono text-xs">NXG-MEM-2026-1024</code>, or{' '}
          <code className="bg-slate-100 px-2 py-0.5 rounded text-indigo-900 font-mono text-xs">NXG-CERT-...</code>).
        </p>
      </div>

      {/* QR Code Scanner & Verification Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-3xl p-6 sm:p-7 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
            <QrCode className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-serif font-bold text-base text-white">Scan ID Card QR Code or Verify PDF</h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Use live camera scanner or upload card image / PDF for instant official council verification
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowScanner(true)}
          className="w-full sm:w-auto px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg transition-all shrink-0 whitespace-nowrap"
        >
          <Camera className="w-4 h-4" />
          <span>Open QR Scanner / Verifier</span>
        </button>
      </div>

      {/* QR Verification Portal Result (if ?token= present or Verify Authenticity clicked) */}
      {(verifyingToken || tokenVerification || recTokenVerification) && (
        <div
          id="appointment-verification-result"
          className="mb-8 rounded-3xl border shadow-xl overflow-hidden bg-white animate-in fade-in"
        >
          {verifyingToken ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Verifying Official NexGen Council Document Authenticity...
            </div>
          ) : recTokenVerification ? (
            <div>
              <div
                className={`px-6 py-4 flex flex-wrap items-center justify-between gap-3 ${
                  recTokenVerification.effectiveStatus === 'ACTIVE'
                    ? 'bg-emerald-950 text-white'
                    : recTokenVerification.effectiveStatus === 'REVOKED'
                    ? 'bg-rose-950 text-white'
                    : recTokenVerification.effectiveStatus === 'EXPIRED'
                    ? 'bg-amber-900 text-white'
                    : 'bg-slate-900 text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  {recTokenVerification.effectiveStatus === 'ACTIVE' ? (
                    <ShieldCheck className="w-6 h-6 text-emerald-300 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-amber-300 shrink-0" />
                  )}
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold block">
                      {recTokenVerification.organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'}
                    </span>
                    <h3 className="font-serif font-bold text-base">
                      {recTokenVerification.documentType || 'Official Letter of Recommendation Verification'}
                    </h3>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase ${
                    recTokenVerification.effectiveStatus === 'ACTIVE'
                      ? 'bg-emerald-400 text-slate-950'
                      : recTokenVerification.effectiveStatus === 'REVOKED'
                      ? 'bg-rose-400 text-slate-950'
                      : recTokenVerification.effectiveStatus === 'EXPIRED'
                      ? 'bg-amber-300 text-slate-950'
                      : 'bg-slate-300 text-slate-950'
                  }`}
                >
                  {recTokenVerification.effectiveStatus}
                </span>
              </div>

              <div className="p-6 space-y-5 text-xs">
                <div
                  className={`p-3.5 rounded-xl border font-medium ${
                    recTokenVerification.effectiveStatus === 'ACTIVE'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : recTokenVerification.effectiveStatus === 'REVOKED'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : recTokenVerification.effectiveStatus === 'EXPIRED'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {recTokenVerification.effectiveStatus === 'ACTIVE' &&
                    `ACTIVE — ${recTokenVerification.documentType || 'Official Council Document'} is authentic, active, and verified by the Council Secretariat.`}
                  {recTokenVerification.effectiveStatus === 'REVOKED' &&
                    `REVOKED — This official letter has been revoked by an authorized administrator.${
                      recTokenVerification.revocationReason ? ` Reason: ${recTokenVerification.revocationReason}` : ''
                    }`}
                  {recTokenVerification.effectiveStatus === 'EXPIRED' &&
                    'EXPIRED — Document validity period has ended.'}
                  {recTokenVerification.effectiveStatus === 'NOT FOUND' &&
                    'NOT FOUND — Reference number or verification token is invalid or does not exist.'}
                </div>

                {recTokenVerification.effectiveStatus !== 'NOT FOUND' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Letter Number</span>
                      <strong className="font-mono text-indigo-950">{recTokenVerification.letterNumber}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Official Holder / Recipient</span>
                      <strong className="text-slate-900">{recTokenVerification.recipientName}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Organizational Designation</span>
                      <strong className="text-slate-900">{recTokenVerification.organizationRole}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Purpose / Endorsement</span>
                      <strong className="text-slate-900">{recTokenVerification.programOrPurpose}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Issue Date</span>
                      <strong className="text-slate-900">
                        {recTokenVerification.issueDate
                          ? new Date(recTokenVerification.issueDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                            })
                          : '—'}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Location &amp; Nationality</span>
                      <strong className="text-slate-900">
                        {[recTokenVerification.location, recTokenVerification.nationality].filter(Boolean).join(' · ') || '—'}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Authorized Signatory</span>
                      <strong className="text-slate-900">
                        {recTokenVerification.issuingAuthority
                          ? `${recTokenVerification.issuingAuthority}${
                              recTokenVerification.issuingAuthorityTitle ? ` — ${recTokenVerification.issuingAuthorityTitle}` : ''
                            }`
                          : 'Council Secretariat'}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {recTokenVerification.letterId &&
                  recTokenVerification.verificationToken &&
                  recTokenVerification.effectiveStatus !== 'REVOKED' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenOfficialLetter(
                            recTokenVerification.letterId!,
                            recTokenVerification.verificationToken!,
                            'recommendation',
                            recTokenVerification.letterNumber,
                            recTokenVerification.effectiveStatus
                          )
                        }
                        className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-300" />
                        <span>View Official PDF</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingLetterPdf}
                        onClick={() =>
                          handleDownloadVerifiedPdf(
                            recTokenVerification.letterId!,
                            recTokenVerification.verificationToken!,
                            recTokenVerification.letterNumber,
                            'recommendation'
                          )
                        }
                        className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingLetterPdf ? 'Preparing PDF...' : 'Download Verified PDF'}</span>
                      </button>
                    </div>
                  ) : <div />}

                  <button
                    type="button"
                    onClick={() => setRecTokenVerification(null)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    Dismiss Verification Notice
                  </button>
                </div>
              </div>
            </div>
          ) : tokenVerification ? (
            <div>
              <div
                className={`px-6 py-4 flex flex-wrap items-center justify-between gap-3 ${
                  tokenVerification.effectiveStatus === 'ACTIVE'
                    ? 'bg-emerald-950 text-white'
                    : tokenVerification.effectiveStatus === 'REVOKED'
                    ? 'bg-rose-950 text-white'
                    : tokenVerification.effectiveStatus === 'EXPIRED'
                    ? 'bg-amber-900 text-white'
                    : 'bg-slate-900 text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  {tokenVerification.effectiveStatus === 'ACTIVE' ? (
                    <ShieldCheck className="w-6 h-6 text-emerald-300 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-amber-300 shrink-0" />
                  )}
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold block">
                      {tokenVerification.organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'}
                    </span>
                    <h3 className="font-serif font-bold text-base">
                      {tokenVerification.documentType || 'Official Appointment Letter Verification'}
                    </h3>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase ${
                    tokenVerification.effectiveStatus === 'ACTIVE'
                      ? 'bg-emerald-400 text-slate-950'
                      : tokenVerification.effectiveStatus === 'REVOKED'
                      ? 'bg-rose-400 text-slate-950'
                      : tokenVerification.effectiveStatus === 'EXPIRED'
                      ? 'bg-amber-300 text-slate-950'
                      : 'bg-slate-300 text-slate-950'
                  }`}
                >
                  {tokenVerification.effectiveStatus}
                </span>
              </div>

              <div className="p-6 space-y-5 text-xs">
                <div
                  className={`p-3.5 rounded-xl border font-medium ${
                    tokenVerification.effectiveStatus === 'ACTIVE'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : tokenVerification.effectiveStatus === 'REVOKED'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : tokenVerification.effectiveStatus === 'EXPIRED'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {tokenVerification.effectiveStatus === 'ACTIVE' &&
                    'ACTIVE — Official appointment letter is valid and verified by Council Secretariat.'}
                  {tokenVerification.effectiveStatus === 'REVOKED' &&
                    `REVOKED — This appointment letter has been revoked by an authorized administrator.${
                      tokenVerification.revocationReason ? ` Reason: ${tokenVerification.revocationReason}` : ''
                    }`}
                  {tokenVerification.effectiveStatus === 'EXPIRED' &&
                    'EXPIRED — Appointment validity has ended.'}
                  {tokenVerification.effectiveStatus === 'NOT FOUND' &&
                    'NOT FOUND — Reference number or verification token is invalid or does not exist.'}
                </div>

                {tokenVerification.effectiveStatus !== 'NOT FOUND' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Letter Number</span>
                      <strong className="font-mono text-indigo-950">{tokenVerification.letterNumber}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Appointee Name</span>
                      <strong className="text-slate-900">{tokenVerification.appointeeName}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Official Designation</span>
                      <strong className="text-slate-900">{tokenVerification.designation}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Department / Division</span>
                      <strong className="text-slate-900">{tokenVerification.department}</strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Issue Date</span>
                      <strong className="text-slate-900">
                        {tokenVerification.issueDate
                          ? new Date(tokenVerification.issueDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                            })
                          : '—'}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Effective Date</span>
                      <strong className="text-slate-900">
                        {tokenVerification.effectiveDate
                          ? new Date(tokenVerification.effectiveDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                            })
                          : '—'}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Appointment Validity</span>
                      <strong className="text-slate-900">
                        {tokenVerification.expiryDate
                          ? new Date(tokenVerification.expiryDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                            })
                          : tokenVerification.tenure || 'Ongoing / Subject to Renewal'}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Issuing Authority</span>
                      <strong className="text-slate-900">
                        {tokenVerification.issuingAuthority || 'Council Secretariat — Sialkot, Pakistan'}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setTokenVerification(null)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    Dismiss Verification Notice
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Lookup Form */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-6 sm:p-8 space-y-6">
        <form onSubmit={handleSearch} className="space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={refCode}
                onChange={e => setRefCode(e.target.value.toUpperCase())}
                placeholder="Enter Reference Code (NXG-XXXX-XXXX / NXG-CERT-...)"
                className="w-full pl-12 pr-4 py-3.5 rounded-xl border border-slate-300 text-sm font-mono tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-600"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !refCode.trim()}
              className="w-full sm:w-auto px-6 py-3.5 bg-indigo-900 hover:bg-indigo-800 text-white font-semibold text-sm rounded-xl transition-all shadow-md cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Searching...' : 'Check Status'}
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>Example codes from directory:</span>
            <div className="flex gap-2 font-mono">
              <button
                type="button"
                onClick={() => setRefCode('NXG-2026-8812')}
                className="underline hover:text-indigo-900 cursor-pointer"
              >
                NXG-2026-8812
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => setRefCode('NXG-2026-7241')}
                className="underline hover:text-indigo-900 cursor-pointer"
              >
                NXG-2026-7241
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-3 animate-in fade-in">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Application Not Found</p>
              <p className="text-xs text-rose-700 mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {applicationData && (
          <div className="border border-slate-200 rounded-2xl p-6 bg-slate-50/70 space-y-6 animate-in fade-in zoom-in-95">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <span className="text-xs text-slate-600 uppercase tracking-wider font-mono">
                  {applicationData.referenceCode}
                </span>
                <h3 className="text-xl font-serif font-bold text-slate-900">
                  {applicationData.fullName}
                </h3>
                <p className="text-xs text-slate-600">
                  Location: <strong>{applicationData.city}</strong>
                </p>
              </div>
              <div>{getStatusBadge(applicationData.status)}</div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-600 block mb-1">
                  {applicationData.applicationType === 'recommendation_letter'
                    ? 'Organizational Position & Endorsed Program'
                    : applicationData.applicationType === 'designation'
                    ? 'Designation & Leadership Track'
                    : applicationData.applicationType === 'event_certificate' ||
                      applicationData.applicationType === 'event_registration'
                    ? 'Event / Program & Role'
                    : applicationData.applicationType === 'membership'
                    ? 'Membership Tier & Wing'
                    : 'Target Volunteer Track'}
                </span>
                <span className="font-semibold text-slate-800 text-sm block">
                  {applicationData.applicationType === 'recommendation_letter'
                    ? `${applicationData.assignedRole || 'Council Official'} · ${applicationData.assignedProgram || 'Official Endorsement'}`
                    : applicationData.applicationType === 'designation'
                    ? `${applicationData.designation || applicationData.assignedRole} · ${
                        applicationData.track === 'city' ? 'City-Wise Leadership' : 'Core / Organizational'
                      }`
                    : applicationData.applicationType === 'event_certificate' ||
                      applicationData.applicationType === 'event_registration'
                    ? `${applicationData.assignedProgram || 'Council Event'} · ${applicationData.assignedRole || 'Delegate'}`
                    : applicationData.applicationType === 'membership'
                    ? `${applicationData.membershipTier || 'General Member'} · ${applicationData.preferredRole || 'Council Wing'}`
                    : (applicationData.preferredRole || 'General Council Volunteer')}
                </span>
                {applicationData.membershipNumber && (
                  <span className="text-[11px] font-mono text-indigo-800 mt-0.5 block">
                    Member ID: {applicationData.membershipNumber}
                  </span>
                )}
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-600 block mb-1">
                  {applicationData.applicationType === 'recommendation_letter'
                    ? 'Letter Issued On'
                    : applicationData.applicationType === 'event_certificate'
                    ? 'Certificate Issued On'
                    : applicationData.applicationType === 'event_registration'
                    ? 'Registered On'
                    : 'Submission Date'}
                </span>
                <span className="font-semibold text-slate-800 text-sm">
                  {new Date(applicationData.submittedAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric'
                  })}
                </span>
              </div>
            </div>

            {/* Official Event E-Certificate Verification Card */}
            {applicationData.eventCertificate && (
              <div className="p-5 rounded-2xl bg-[#FBF9F5] border border-[#B88A28]/45 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#162A4D] text-[#D4AF37] flex items-center justify-center shrink-0 shadow-xs">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#B88A28] block">
                        Official Event E-Certificate
                      </span>
                      <h4 className="font-serif font-bold text-base text-[#162A4D] mt-0.5">
                        {applicationData.eventCertificate.eventTitle}
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Certificate of {applicationData.eventCertificate.certificateType} ·{' '}
                        <strong className="text-slate-900">{applicationData.eventCertificate.roleLabel}</strong>
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      applicationData.eventCertificate.status === 'Active'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-rose-100 text-rose-800 border border-rose-200'
                    }`}
                  >
                    {applicationData.eventCertificate.status === 'Active' ? 'Verified & Active' : 'Revoked'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-3.5 rounded-xl border border-slate-200 text-xs">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Certificate ID</span>
                    <strong className="font-mono text-[#162A4D]">
                      {applicationData.eventCertificate.certificateCode}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Event Date</span>
                    <strong className="text-slate-900">
                      {applicationData.eventCertificate.eventDate || 'Official Session'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Venue / Format</span>
                    <strong className="text-slate-900">
                      {applicationData.eventCertificate.eventLocation || 'NexGen Council'}
                    </strong>
                  </div>
                </div>

                {applicationData.eventCertificate.status === 'Revoked' ? (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
                    <p className="font-bold">
                      REVOKED — This E-Certificate has been revoked by an authorized Council Coordinator.
                    </p>
                    {applicationData.eventCertificate.revokedReason && (
                      <p>Reason: {applicationData.eventCertificate.revokedReason}</p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-600">
                      Signed by {applicationData.eventCertificate.signatoryName} ({applicationData.eventCertificate.signatoryTitle})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowEventCertificateModal(true)}
                      className="px-4 py-2.5 rounded-xl bg-[#162A4D] hover:bg-[#1E3A8A] text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>View &amp; Download E-Certificate (PNG / PDF)</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Event Delegate Pass Card */}
            {applicationData.eventRegistration && (
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-indigo-950 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-indigo-700" />
                    <span>Official Event Delegate Pass</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">
                    {applicationData.eventRegistration.status}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-slate-400 block">Delegate Pass Code</span>
                    <strong className="font-mono text-slate-900">
                      {applicationData.eventRegistration.registrationCode}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Event Session</span>
                    <strong className="text-slate-900">
                      {applicationData.eventRegistration.eventTitle}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Venue</span>
                    <strong className="text-slate-900">
                      {applicationData.eventRegistration.eventLocation || 'NexGen Council'}
                    </strong>
                  </div>
                </div>
                {applicationData.linkedMeeting &&
                  applicationData.eventRegistration.status !== 'Cancelled' &&
                  applicationData.eventRegistration.status !== 'Waitlisted' && (
                    <div className="p-3.5 rounded-xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-bold text-amber-300 text-xs">
                          <Video className="w-3.5 h-3.5 shrink-0" />
                          <span>Linked Online Session: {applicationData.linkedMeeting.title}</span>
                        </div>
                        <p className="text-[11px] text-slate-300">
                          {(applicationData.linkedMeeting.minAttendanceMinutes ?? 5) > 0
                            ? `Attend at least ${applicationData.linkedMeeting.minAttendanceMinutes ?? 5} minutes in the live meeting to earn your Official E-Certificate automatically.`
                            : 'Official E-Certificate issues automatically upon joining the live session.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem(
                              'nexgen_event_pass_prefill',
                              applicationData.eventRegistration.registrationCode
                            );
                          } catch {}
                          setActivePage('room', applicationData.linkedMeeting.meetingCode);
                        }}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Join Online Session</span>
                      </button>
                    </div>
                  )}
                {!applicationData.eventCertificate && (
                  <p className="text-[11px] text-slate-500">
                    {applicationData.linkedMeeting
                      ? 'Your Official E-Certificate will appear right here for PNG and PDF download once your online session attendance is verified.'
                      : 'Your E-Certificate is not issued yet. Once approved/checked-in by the Event Coordinator, it will appear right here for PNG and PDF download.'}
                  </p>
                )}
              </div>
            )}

            {/* Membership Fee & Payment Status Card */}
            {(applicationData.applicationType === 'membership' ||
              applicationData.applicationType === 'payment_receipt' ||
              applicationData.payment) && (() => {
              const pay = applicationData.payment || {
                invoiceNumber: applicationData.paymentInvoiceNumber,
                receiptNumber: applicationData.paymentReceiptNumber,
                amountPkr: applicationData.paymentAmountPkr,
                channel: applicationData.paymentChannel,
                transactionId: applicationData.paymentTransactionId,
                status: applicationData.paymentStatus,
                verificationMethod: applicationData.paymentVerificationMethod,
                verifiedAt: applicationData.paymentVerifiedAt,
                createdAt: applicationData.createdAt
              };
              const isPayVerified = pay.status === 'Verified';
              return (
                <div className="bg-emerald-950/5 p-4 rounded-2xl border border-emerald-900/15 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-emerald-950 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <FileCheck2 className="w-4 h-4 text-emerald-700" />
                      <span>
                        {applicationData.applicationType === 'payment_receipt'
                          ? 'Official Payment & Receipt Verification'
                          : 'Official Membership Fee & Payment Status'}
                      </span>
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        isPayVerified
                          ? 'bg-emerald-100 text-emerald-800'
                          : pay.status === 'Rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {isPayVerified ? 'Paid & Verified' : pay.status || 'Pending Verification'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-3 rounded-xl border border-emerald-900/10 text-xs">
                    <div>
                      <span className="text-slate-400 block">Invoice #:</span>
                      <strong className="font-mono text-slate-900">{pay.invoiceNumber || 'INV-NG-2026-0000'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Receipt #:</span>
                      <strong className="font-mono text-emerald-800">{pay.receiptNumber || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Amount (PKR):</span>
                      <strong className="text-slate-900">PKR {(pay.amountPkr || 2000).toLocaleString()}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Transaction ID:</span>
                      <strong className="font-mono text-indigo-900">{pay.transactionId || 'Awaiting TID'}</strong>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-600">
                      {isPayVerified
                        ? 'Payment verified via Easypaisa Merchant notification / Council Secretariat review. Official Paid Receipt issued.'
                        : 'Payment recorded and awaiting Merchant alert or Secretariat confirmation.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTrackReceiptModalData({
                          invoiceNumber: pay.invoiceNumber || 'INV-NG-2026-0000',
                          receiptNumber: pay.receiptNumber,
                          referenceCode: pay.referenceCode || applicationData.referenceCode,
                          payerName: applicationData.fullName,
                          payerEmail: applicationData.email,
                          payerPhone: applicationData.phone,
                          payerCity: applicationData.city,
                          purpose:
                            applicationData.applicationType === 'payment_receipt'
                              ? (applicationData.preferredRole || 'Official Council Payment')
                              : `Membership Fee (${applicationData.membershipTier || 'General Member'})`,
                          amountPkr: pay.amountPkr || 2000,
                          channel: pay.channel || 'Easypaisa Merchant QR',
                          transactionId: pay.transactionId,
                          status: pay.status || 'Pending Verification',
                          verificationMethod: pay.verificationMethod,
                          verifiedAt: pay.verifiedAt,
                          createdAt: pay.createdAt || applicationData.submittedAt,
                          merchantTillNumber: '992191268'
                        });
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 text-amber-300" />
                      <span>{isPayVerified ? 'View / Print Paid Receipt' : 'View / Print Invoice'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Official Letter of Recommendation Card */}
            {applicationData.recommendationLetter && (
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white border border-amber-400/40 shadow-lg space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
                        {applicationData.recommendationLetter.documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION'}
                      </span>
                      <h4 className="font-serif font-bold text-base text-white mt-0.5">
                        {[applicationData.recommendationLetter.recipientTitle, applicationData.recommendationLetter.recipientName]
                          .filter(Boolean)
                          .join(' ')}
                      </h4>
                      <p className="text-[11px] text-slate-300">
                        {applicationData.recommendationLetter.organizationRole} · {applicationData.recommendationLetter.programOrPurpose}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      applicationData.recommendationLetter.effectiveStatus === 'ACTIVE'
                        ? 'bg-emerald-400 text-slate-950'
                        : applicationData.recommendationLetter.effectiveStatus === 'REVOKED'
                        ? 'bg-rose-400 text-slate-950'
                        : 'bg-amber-300 text-slate-950'
                    }`}
                  >
                    {applicationData.recommendationLetter.effectiveStatus}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] bg-white/5 border border-white/10 rounded-xl p-3">
                  <div>
                    <span className="text-slate-400 block">Letter Number</span>
                    <strong className="font-mono text-amber-200">
                      {applicationData.recommendationLetter.letterNumber}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Issue Date</span>
                    <strong className="text-white">
                      {new Date(applicationData.recommendationLetter.issueDate || applicationData.recommendationLetter.issuedAt).toLocaleDateString(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                      })}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Authorized Signatory</span>
                    <strong className="text-white">
                      {applicationData.recommendationLetter.signatoryName}
                    </strong>
                  </div>
                </div>

                {applicationData.recommendationLetter.effectiveStatus === 'REVOKED' ? (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-400/40 text-rose-100 text-[11px] space-y-1">
                    <p className="font-bold">
                      REVOKED — This official recommendation letter has been revoked by an authorized administrator.
                    </p>
                    {applicationData.recommendationLetter.revocationReason && (
                      <p className="text-rose-200">
                        Reason: {applicationData.recommendationLetter.revocationReason}
                      </p>
                    )}
                    <p className="text-rose-200/90">
                      Downloading the verified recommendation PDF is disabled while revoked.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenOfficialLetter(
                          applicationData.recommendationLetter.id,
                          applicationData.recommendationLetter.verificationToken,
                          'recommendation',
                          applicationData.recommendationLetter.letterNumber,
                          applicationData.recommendationLetter.effectiveStatus
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-white text-slate-950 hover:bg-slate-100 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 text-indigo-900" />
                      <span>VIEW OFFICIAL LETTER</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingLetterPdf}
                      onClick={() =>
                        handleDownloadVerifiedPdf(
                          applicationData.recommendationLetter.id,
                          applicationData.recommendationLetter.verificationToken,
                          applicationData.recommendationLetter.letterNumber,
                          'recommendation'
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingLetterPdf ? 'PREPARING PDF...' : 'DOWNLOAD VERIFIED PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        verifyAppointmentToken(
                          applicationData.recommendationLetter.verificationToken,
                          applicationData.recommendationLetter.letterNumber
                        );
                        setTimeout(() => {
                          document
                            .getElementById('appointment-verification-result')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 100);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                      <span>VERIFY AUTHENTICITY</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Status Information Box */}
            <div className="p-4 rounded-xl bg-indigo-900/5 border border-indigo-900/10 text-xs text-slate-700 space-y-1.5">
              <p className="font-semibold text-indigo-950">Status Clarification</p>
              {applicationData.applicationType === 'recommendation_letter' ? (
                <p
                  className={
                    applicationData.recommendationLetter?.effectiveStatus === 'ACTIVE'
                      ? 'text-emerald-800 font-medium'
                      : 'text-rose-800 font-medium'
                  }
                >
                  {applicationData.recommendationLetter?.effectiveStatus === 'ACTIVE'
                    ? 'This Official Letter of Recommendation is authentic, active, and verified in the NexGen Council Secretariat Registry.'
                    : 'This Official Letter of Recommendation is revoked or expired and is no longer valid.'}
                </p>
              ) : applicationData.applicationType === 'payment_receipt' ? (
                <p className={applicationData.status === 'Approved' ? 'text-emerald-800 font-medium' : 'text-amber-900 font-medium'}>
                  {applicationData.status === 'Approved'
                    ? 'This NexGen Council Official Payment Receipt is authentic, verified in our ledger, and fully settled.'
                    : 'This invoice record exists in the NexGen Council ledger and is currently awaiting payment verification.'}
                </p>
              ) : applicationData.applicationType === 'event_certificate' ? (
                <p className={applicationData.eventCertificate?.status === 'Active' ? 'text-emerald-800 font-medium' : 'text-rose-800 font-medium'}>
                  {applicationData.eventCertificate?.status === 'Active'
                    ? 'This Official Event E-Certificate is authentic, recorded in the NexGen Council Registry, and cryptographically verifiable via QR.'
                    : 'This Official Event E-Certificate has been revoked by an authorized Council Coordinator and is no longer valid.'}
                </p>
              ) : applicationData.applicationType === 'designation' ? (
                <p
                  className={
                    applicationData.status === 'Approved'
                      ? 'text-emerald-800 font-medium'
                      : applicationData.status === 'Rejected'
                      ? 'text-rose-800 font-medium'
                      : applicationData.status === 'Shortlisted'
                      ? 'text-indigo-900 font-medium'
                      : 'text-amber-900 font-medium'
                  }
                >
                  {applicationData.status === 'Approved'
                    ? 'Congratulations! Your Council Designation application has been approved. Our secretariat will contact you with onboarding details.'
                    : applicationData.status === 'Shortlisted'
                    ? 'Your designation application has been shortlisted by the review panel. Watch your email/WhatsApp for the next step.'
                    : applicationData.status === 'Rejected'
                    ? 'This designation application was not selected in the current cycle. You are welcome to apply again for eligible roles.'
                    : applicationData.status === 'Under Review'
                    ? 'Your designation application is actively under review by the NexGen Leadership Committee.'
                    : 'Your designation application has been received and is queued for initial committee review.'}
                </p>
              ) : applicationData.applicationType === 'event_registration' ? (
                <p className={applicationData.status === 'Rejected' ? 'text-rose-800 font-medium' : 'text-emerald-800 font-medium'}>
                  {applicationData.status === 'Rejected'
                    ? 'This event delegate registration was cancelled.'
                    : applicationData.status === 'Under Review'
                    ? 'This delegate registration is currently on the priority waitlist.'
                    : 'This NexGen Council Event Delegate Pass is confirmed and registered in our official event roster.'}
                </p>
              ) : applicationData.status === 'Approved' && (
                <div className="space-y-3 pt-1">
                  <p className="text-emerald-800 font-medium">
                    {applicationData.applicationType === 'membership'
                      ? 'Congratulations! Your Official Council Membership has been approved and endorsed by the Council Secretariat.'
                      : 'Congratulations! Your volunteer enrollment has been officially approved and endorsed by the Council Secretariat.'}
                  </p>
                  {applicationData.idCardIssued ? (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-white border-2 border-emerald-500 overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                          {(applicationData.idCardPhotoUrl || applicationData.avatar) ? (
                            <img
                              src={applicationData.idCardPhotoUrl || applicationData.avatar}
                              alt={`${applicationData.fullName} — NexGen Council Member ID Portrait`}
                              title={`${applicationData.fullName} — NexGen Council`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                          )}
                        </div>
                        <div>
                          <h4 className="font-serif font-bold text-sm text-slate-900 flex items-center gap-1.5">
                            <span>Official Digital Member ID Card Issued</span>
                            <Lock className="w-3.5 h-3.5 text-emerald-700" />
                          </h4>
                          <p className="text-[11px] text-slate-600">
                            Recorded on{' '}
                            {applicationData.idCardIssuedAt
                              ? new Date(applicationData.idCardIssuedAt).toLocaleDateString(undefined, {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric'
                                })
                              : 'file'}{' '}
                            · One-time public issuance already completed
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowIdCard(true)}
                        className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 border border-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all shrink-0"
                      >
                        <Award className="w-3.5 h-3.5 text-emerald-700" />
                        <span>View Issued Record</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-yellow-400/10 to-amber-500/15 border border-amber-300 flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        {applicationData.idCardPhotoLocked && (applicationData.idCardPhotoUrl || applicationData.avatar) ? (
                          <div className="w-11 h-11 rounded-full bg-white border-2 border-amber-500 overflow-hidden shrink-0 shadow-sm">
                            <img
                              src={applicationData.idCardPhotoUrl || applicationData.avatar}
                              alt={`${applicationData.fullName} — NexGen Council Member ID Portrait`}
                              title={`${applicationData.fullName} — NexGen Council`}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                            <Award className="w-5 h-5" />
                          </div>
                        )}
                        <div>
                          <h4 className="font-serif font-bold text-sm text-slate-900">Official Digital Member ID Card</h4>
                          <p className="text-[11px] text-slate-600">
                            {applicationData.idCardPhotoLocked
                              ? 'Single portrait photo uploaded & locked — ready to download Official ID Card once'
                              : 'Upload your single portrait photo once to issue and save your verified ID card (one-time download)'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowIdCard(true)}
                        className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-all shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>
                          {applicationData.idCardPhotoLocked
                            ? 'Continue & Claim ID Card'
                            : 'Upload Photo & Claim ID Card'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Official Appointment Letter Card (when issued for this approved application) */}
                  {applicationData.appointmentLetter && (
                    <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white border border-amber-400/40 shadow-lg space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="w-11 h-11 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                            <FileCheck2 className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
                              OFFICIAL APPOINTMENT LETTER
                            </span>
                            <h4 className="font-serif font-bold text-base text-white mt-0.5">
                              {applicationData.appointmentLetter.appointeeName}
                            </h4>
                            <p className="text-[11px] text-slate-300">
                              {applicationData.appointmentLetter.designation} · {applicationData.appointmentLetter.department}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            applicationData.appointmentLetter.effectiveStatus === 'ACTIVE'
                              ? 'bg-emerald-400 text-slate-950'
                              : applicationData.appointmentLetter.effectiveStatus === 'REVOKED'
                              ? 'bg-rose-400 text-slate-950'
                              : 'bg-amber-300 text-slate-950'
                          }`}
                        >
                          {applicationData.appointmentLetter.effectiveStatus}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] bg-white/5 border border-white/10 rounded-xl p-3">
                        <div>
                          <span className="text-slate-400 block">Letter Number</span>
                          <strong className="font-mono text-amber-200">
                            {applicationData.appointmentLetter.letterNumber}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Issue Date</span>
                          <strong className="text-white">
                            {new Date(applicationData.appointmentLetter.issueDate).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric'
                            })}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Appointment Status</span>
                          <strong className="text-white">
                            {applicationData.appointmentLetter.effectiveStatus}
                          </strong>
                        </div>
                      </div>

                      {applicationData.appointmentLetter.effectiveStatus === 'REVOKED' ? (
                        <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-400/40 text-rose-100 text-[11px] space-y-1">
                          <p className="font-bold">
                            REVOKED — This official appointment letter has been revoked by an authorized administrator.
                          </p>
                          {applicationData.appointmentLetter.revokedReason && (
                            <p className="text-rose-200">
                              Reason: {applicationData.appointmentLetter.revokedReason}
                            </p>
                          )}
                          <p className="text-rose-200/90">
                            Downloading the verified appointment PDF is disabled while revoked.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenOfficialLetter(
                                applicationData.appointmentLetter.id,
                                applicationData.appointmentLetter.verificationToken
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-white text-slate-950 hover:bg-slate-100 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-900" />
                            <span>VIEW OFFICIAL LETTER</span>
                          </button>
                          <button
                            type="button"
                            disabled={downloadingLetterPdf}
                            onClick={() =>
                              handleDownloadVerifiedPdf(
                                applicationData.appointmentLetter.id,
                                applicationData.appointmentLetter.verificationToken,
                                applicationData.appointmentLetter.letterNumber
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{downloadingLetterPdf ? 'PREPARING PDF...' : 'DOWNLOAD VERIFIED PDF'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              verifyAppointmentToken(applicationData.appointmentLetter.verificationToken);
                              setTimeout(() => {
                                document
                                  .getElementById('appointment-verification-result')
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }, 100);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                            <span>VERIFY AUTHENTICITY</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {applicationData.status === 'Under Review' && (
                <p>Your application is currently being evaluated by our regional committee. Expect an update within 48 hours.</p>
              )}
              {applicationData.status === 'Pending' && (
                <p>Your application has been received into our incoming intake queue and will be processed shortly.</p>
              )}
              {applicationData.status === 'Rejected' && (
                <p>Unfortunately, our capacity for this cohort is filled. We encourage you to reapply in the upcoming quarterly session.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {showIdCard && applicationData && (
        <VolunteerIdCardModal
          volunteer={{
            id: applicationData.id || `app_${applicationData.referenceCode}`,
            fullName: applicationData.fullName,
            email: applicationData.email,
            phone: applicationData.phone,
            city: applicationData.city,
            assignedRole: applicationData.assignedRole || applicationData.preferredRole || 'Council Volunteer Scholar',
            assignedProgram: applicationData.assignedProgram,
            referenceCode: applicationData.referenceCode,
            joinedDate: applicationData.submittedAt || new Date().toISOString(),
            status: applicationData.volunteerStatus || 'Active',
            membershipTier: applicationData.membershipTier || 'Active Volunteer Scholar',
            avatar: applicationData.idCardPhotoUrl || applicationData.avatar,
            hoursContributed: applicationData.hoursContributed || 0
          }}
          oneTimeIssuance={true}
          isAlreadyIssued={Boolean(applicationData.idCardIssued)}
          isPhotoLocked={Boolean(applicationData.idCardPhotoLocked)}
          issuedAt={applicationData.idCardIssuedAt}
          onUploadSinglePhoto={handleUploadSinglePhoto}
          onIssueOfficialCard={handleIssueOfficialCard}
          onClose={() => setShowIdCard(false)}
        />
      )}

      {showEventCertificateModal && applicationData?.eventCertificate && (
        <EventCertificateModal
          certificate={applicationData.eventCertificate}
          isAdmin={false}
          onClose={() => setShowEventCertificateModal(false)}
        />
      )}

      {showScanner && (
        <CardScannerModal
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Official Appointment / Recommendation Letter PDF Viewer Modal */}
      {viewingLetterModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-3xl max-w-5xl w-full h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-serif font-bold text-sm leading-tight">
                    {viewingLetterKind === 'recommendation'
                      ? 'Official NexGen Council Letter of Recommendation'
                      : 'Official NexGen Council Appointment Letter'}
                  </h3>
                  <p className="text-[11px] text-slate-300 font-mono">
                    {viewingLetterMeta?.letterNumber ||
                      applicationData?.recommendationLetter?.letterNumber ||
                      applicationData?.appointmentLetter?.letterNumber ||
                      'Verified Document'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {(() => {
                  const dlId =
                    viewingLetterMeta?.id ||
                    (viewingLetterKind === 'recommendation'
                      ? applicationData?.recommendationLetter?.id
                      : applicationData?.appointmentLetter?.id);
                  const dlToken =
                    viewingLetterMeta?.verificationToken ||
                    (viewingLetterKind === 'recommendation'
                      ? applicationData?.recommendationLetter?.verificationToken
                      : applicationData?.appointmentLetter?.verificationToken);
                  const dlNumber =
                    viewingLetterMeta?.letterNumber ||
                    (viewingLetterKind === 'recommendation'
                      ? applicationData?.recommendationLetter?.letterNumber
                      : applicationData?.appointmentLetter?.letterNumber);
                  const dlStatus =
                    viewingLetterMeta?.effectiveStatus ||
                    (viewingLetterKind === 'recommendation'
                      ? applicationData?.recommendationLetter?.effectiveStatus
                      : applicationData?.appointmentLetter?.effectiveStatus);
                  if (!dlId || !dlToken || dlStatus === 'REVOKED') return null;
                  return (
                    <button
                      type="button"
                      onClick={() => handleDownloadVerifiedPdf(dlId, dlToken, dlNumber, viewingLetterKind)}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={closeLetterViewer}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="Close official letter viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 flex items-center justify-center overflow-hidden">
              {loadingLetterPdf ? (
                <div className="text-xs text-slate-600 font-medium">
                  Generating & verifying official A4 PDF document...
                </div>
              ) : letterPdfError ? (
                <div className="p-6 text-center space-y-2 max-w-md">
                  <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-900">Document Unavailable</p>
                  <p className="text-xs text-slate-600">{letterPdfError}</p>
                </div>
              ) : letterPdfUrl ? (
                <iframe
                  src={letterPdfUrl}
                  title="Official NexGen Appointment Letter"
                  className="w-full h-full border-0"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}

      <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Step 1 • Locate Code</span>
          <h2 className="text-sm font-serif font-bold text-slate-900">Find Your Reference ID</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Every volunteer application generates a unique tracking ID (such as NXG-2026-XXXX) displayed at submission and sent to your registered email.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Step 2 • Live Review</span>
          <h2 className="text-sm font-serif font-bold text-slate-900">Committee Evaluation</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Applications move from Pending Initial Review to Under Review while regional coordinators match your track preferences and availability.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Step 3 • Member Card</span>
          <h2 className="text-sm font-serif font-bold text-slate-900">Download Official ID Card</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Once your status shows Approved, download your official NexGen Council Digital Member ID Card with QR verification directly from this portal.
          </p>
        </div>
      </div>

      <div className="text-center mt-8">
        <button
          onClick={() => setActivePage('volunteer')}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-950 hover:text-indigo-800 cursor-pointer"
        >
          <span>Submit a new application</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* TRACK PAYMENT RECEIPT MODAL */}
      {trackReceiptModalData && (
        <PaymentReceiptModal
          receipt={trackReceiptModalData}
          onClose={() => setTrackReceiptModalData(null)}
        />
      )}
    </div>
  );
};
