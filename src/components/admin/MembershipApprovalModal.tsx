import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import { MembershipApplication } from '../../types.ts';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Mail,
  MessageCircle,
  Send
} from 'lucide-react';

export type MembershipApprovalOption = 'simple' | 'email_only' | 'email_whatsapp';
export type WhatsappGroupTarget = 'male' | 'female' | 'general';

function isValidHttpUrl(raw: string): boolean {
  const val = raw.trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function inferGroupTargetFromGender(gender?: string): WhatsappGroupTarget {
  const normalized = (gender || '').trim().toLowerCase();
  if (normalized === 'male' || normalized === 'm') return 'male';
  if (normalized === 'female' || normalized === 'f') return 'female';
  return 'general';
}

interface MembershipApprovalModalProps {
  application: MembershipApplication | null;
  initialNotes?: string;
  isResendOnly?: boolean;
  onClose: () => void;
  onCompleted: (updatedApp: MembershipApplication) => void;
}

export const MembershipApprovalModal: React.FC<MembershipApprovalModalProps> = ({
  application,
  initialNotes = '',
  isResendOnly = false,
  onClose,
  onCompleted
}) => {
  const { addToast, settings, refreshData, triggerRealtimeSync } = useApp();

  const [selectedOption, setSelectedOption] = useState<MembershipApprovalOption>('email_whatsapp');
  const [selectedGroupTarget, setSelectedGroupTarget] = useState<WhatsappGroupTarget>('female');
  const [whatsappLinkInput, setWhatsappLinkInput] = useState<string>('');
  const [saveWhatsappAsDefault, setSaveWhatsappAsDefault] = useState<boolean>(true);
  const [customEmailNote, setCustomEmailNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [confirmMissingLinkStep, setConfirmMissingLinkStep] = useState<boolean>(false);

  const getSavedLinkForTarget = (target: WhatsappGroupTarget): string => {
    if (target === 'male') {
      return (settings?.membershipWhatsappGroupLinkMale || settings?.volunteerWhatsappGroupLinkMale || '').trim();
    }
    if (target === 'female') {
      return (settings?.membershipWhatsappGroupLinkFemale || settings?.volunteerWhatsappGroupLinkFemale || '').trim();
    }
    return (settings?.membershipWhatsappGroupLink || settings?.volunteerWhatsappGroupLink || '').trim();
  };

  useEffect(() => {
    if (!application) return;
    const inferredTarget = inferGroupTargetFromGender(application.gender);
    const defaultWaLink = getSavedLinkForTarget(inferredTarget);

    setSelectedGroupTarget(inferredTarget);
    setWhatsappLinkInput(defaultWaLink);
    setSaveWhatsappAsDefault(true);
    setCustomEmailNote('');
    setConfirmMissingLinkStep(false);
    setSelectedOption(defaultWaLink ? 'email_whatsapp' : 'email_only');
  }, [
    application,
    settings?.membershipWhatsappGroupLink,
    settings?.membershipWhatsappGroupLinkMale,
    settings?.membershipWhatsappGroupLinkFemale,
    settings?.volunteerWhatsappGroupLink,
    settings?.volunteerWhatsappGroupLinkMale,
    settings?.volunteerWhatsappGroupLinkFemale
  ]);

  if (!application) return null;

  const isEmailSelected = selectedOption === 'email_only' || selectedOption === 'email_whatsapp';
  const includeWhatsappButton = selectedOption === 'email_whatsapp';
  const firstNameForPreview = application.fullName?.trim().split(/\s+/)[0] || 'Member';
  const groupTargetLabel =
    selectedGroupTarget === 'male'
      ? 'Male Members'
      : selectedGroupTarget === 'female'
      ? 'Female Members'
      : 'General Members';
  const savedTargetLink = getSavedLinkForTarget(selectedGroupTarget);
  const hasValidWhatsappLink = isValidHttpUrl(whatsappLinkInput);

  const handleSelectGroupTarget = (target: WhatsappGroupTarget) => {
    setSelectedGroupTarget(target);
    setConfirmMissingLinkStep(false);
    setWhatsappLinkInput(getSavedLinkForTarget(target));
  };

  const executeApprovalDispatch = async (opts: {
    sendEmail: boolean;
    includeWhatsapp: boolean;
    link: string;
  }) => {
    const shouldPersistDefault =
      opts.includeWhatsapp &&
      saveWhatsappAsDefault &&
      opts.link !== '' &&
      opts.link !== savedTargetLink;

    setIsSubmitting(true);
    try {
      const res = await authFetch(`/api/admin/membership-applications/${application.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'Approved',
          internalNotes: initialNotes,
          reviewNotes: initialNotes,
          sendApprovalEmail: opts.sendEmail,
          includeWhatsappInvite: opts.includeWhatsapp,
          whatsappGroupLink: opts.includeWhatsapp ? opts.link : '',
          whatsappGroupTarget: selectedGroupTarget,
          saveWhatsappAsDefault: shouldPersistDefault,
          customEmailNote: customEmailNote.trim() || undefined
        })
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to process membership approval');
      }

      const { emailDispatch, ...updated } = payload;

      if (shouldPersistDefault) {
        refreshData();
      }
      triggerRealtimeSync();

      if (emailDispatch?.attempted) {
        if (emailDispatch.success) {
          addToast(
            emailDispatch.includedWhatsappButton
              ? `Membership approved! Welcome & ${groupTargetLabel} WhatsApp invite sent to ${updated.email}.`
              : `Membership approved! Official welcome email sent to ${updated.email}.`,
            'success'
          );
        } else {
          addToast(
            `Member approved, but email could not be delivered: ${emailDispatch.error || 'Check email configuration.'}`,
            'error'
          );
        }
      } else {
        addToast(
          `Membership approved (without email). ${updated.fullName} added to Official Members Directory!`,
          'success'
        );
      }

      onCompleted(updated);
      onClose();
    } catch (err: any) {
      addToast(err.message || 'Error approving membership application', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (includeWhatsappButton) {
      const trimmedLink = whatsappLinkInput.trim();
      if (!trimmedLink) {
        setConfirmMissingLinkStep(true);
        return;
      }
      if (!isValidHttpUrl(trimmedLink)) {
        addToast(
          'WhatsApp Group Link must start with https:// or http:// (e.g. https://chat.whatsapp.com/...).',
          'error'
        );
        return;
      }
      await executeApprovalDispatch({
        sendEmail: true,
        includeWhatsapp: true,
        link: trimmedLink
      });
      return;
    }

    await executeApprovalDispatch({
      sendEmail: isEmailSelected,
      includeWhatsapp: false,
      link: ''
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto my-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              {isResendOnly ? 'Official Member Welcome Dispatch' : 'Membership Approval & Induction Options'}
            </span>
            <h3 className="text-xl font-serif font-bold text-slate-900 mt-0.5">
              {isResendOnly
                ? `Send Welcome Email to ${application.fullName}`
                : `Approve ${application.fullName} for ${application.membershipTier}?`}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {application.email} • Ref{' '}
              <span className="font-mono font-semibold text-slate-700">{application.referenceCode}</span>
              {application.preferredCommittee ? ` • ${application.preferredCommittee}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {confirmMissingLinkStep ? (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-amber-50 border border-amber-300 space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-sm font-bold text-amber-950">
                    {groupTargetLabel} WhatsApp Group Link Is Not Set
                  </h4>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    No WhatsApp Group invite URL is configured for <strong>{groupTargetLabel}</strong>.
                    Would you like to proceed by sending an Official Membership Congratulations Email without a WhatsApp group button?
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setConfirmMissingLinkStep(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Go Back &amp; Paste Link
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  executeApprovalDispatch({
                    sendEmail: true,
                    includeWhatsapp: false,
                    link: ''
                  })
                }
                className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Sending...' : 'Yes, Send Welcome Email Only'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 3 Options */}
            <div className="space-y-2.5">
              <label className="block text-xs font-bold text-slate-800">
                Select Approval &amp; Email Dispatch Method:
              </label>

              <div className={`grid grid-cols-1 ${isResendOnly ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3`}>
                {!isResendOnly && (
                  <button
                    type="button"
                    onClick={() => setSelectedOption('simple')}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                      selectedOption === 'simple'
                        ? 'bg-indigo-50 border-indigo-600 ring-2 ring-indigo-200'
                        : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-indigo-700 shrink-0" />
                        <span>Simple Approval</span>
                      </span>
                      <span
                        className={`w-3 h-3 rounded-full border-2 shrink-0 ${
                          selectedOption === 'simple'
                            ? 'bg-indigo-700 border-indigo-700'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Approve &amp; induct into Official Members Directory immediately <strong>without sending email</strong>.
                    </p>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedOption('email_only')}
                  className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    selectedOption === 'email_only'
                      ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Mail className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Welcome Email</span>
                    </span>
                    <span
                      className={`w-3 h-3 rounded-full border-2 shrink-0 ${
                        selectedOption === 'email_only'
                          ? 'bg-amber-600 border-amber-600'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Sends Official Membership Welcome &amp; Credentials email from{' '}
                    <span className="font-mono font-semibold text-slate-800">admin@nexgencouncil.bond</span>.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedOption('email_whatsapp')}
                  className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    selectedOption === 'email_whatsapp'
                      ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-200'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Welcome + WhatsApp</span>
                    </span>
                    <span
                      className={`w-3 h-3 rounded-full border-2 shrink-0 ${
                        selectedOption === 'email_whatsapp'
                          ? 'bg-emerald-600 border-emerald-600'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Sends Membership Welcome email <strong>with Official Members WhatsApp Group Button</strong>.
                  </p>
                </button>
              </div>
            </div>

            {isEmailSelected && (
              <div className="space-y-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                {includeWhatsappButton && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Select Members WhatsApp Group:
                      </span>
                      <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => handleSelectGroupTarget('male')}
                          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                            selectedGroupTarget === 'male'
                              ? 'bg-sky-700 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Male Group
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectGroupTarget('female')}
                          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                            selectedGroupTarget === 'female'
                              ? 'bg-rose-700 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Female Group
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectGroupTarget('general')}
                          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                            selectedGroupTarget === 'general'
                              ? 'bg-indigo-950 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          General
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Official {groupTargetLabel} WhatsApp Group Invite Link
                      </label>
                      <input
                        type="url"
                        value={whatsappLinkInput}
                        onChange={e => setWhatsappLinkInput(e.target.value)}
                        placeholder="https://chat.whatsapp.com/..."
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    {whatsappLinkInput.trim() && (
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={saveWhatsappAsDefault}
                          onChange={e => setSaveWhatsappAsDefault(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span>Save this {groupTargetLabel} link as default in Council Settings</span>
                      </label>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Optional Note from Membership Committee (included inside email)
                  </label>
                  <textarea
                    rows={2}
                    value={customEmailNote}
                    onChange={e => setCustomEmailNote(e.target.value)}
                    placeholder="e.g. Welcome to the Youth Civic & Policy Wing! Our monthly council briefing is next Sunday."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                </div>

                {/* Live Email Preview */}
                <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 space-y-2.5 border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 border-b border-slate-800 pb-2">
                    <span>
                      From: <strong className="text-amber-300 font-mono">admin@nexgencouncil.bond</strong>
                    </span>
                    <span className="font-mono truncate max-w-[240px]">To: {application.email}</span>
                  </div>
                  <div className="text-xs font-bold text-white">
                    Subject: 🎉 Welcome to Official Membership, {firstNameForPreview}! — NexGen Council 🌟
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    🎉 Dear <strong>{application.fullName}</strong>, your <strong>{application.membershipTier}</strong> application (
                    <span className="font-mono text-amber-300">{application.referenceCode}</span>) for{' '}
                    <strong>{application.preferredCommittee}</strong> has been officially approved!
                  </p>
                  {includeWhatsappButton && hasValidWhatsappLink ? (
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold">
                        <span>💬 Join Official {groupTargetLabel} WhatsApp Group →</span>
                        <ExternalLink className="w-3 h-3" />
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirm}
                className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2 ${
                  selectedOption === 'email_whatsapp'
                    ? hasValidWhatsappLink
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-amber-600 hover:bg-amber-500'
                    : selectedOption === 'email_only'
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-indigo-950 hover:bg-indigo-900'
                }`}
              >
                {isEmailSelected ? (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {isSubmitting
                        ? 'Processing & Sending...'
                        : selectedOption === 'email_whatsapp'
                        ? hasValidWhatsappLink
                          ? isResendOnly
                            ? 'Send Welcome + WhatsApp Email'
                            : 'Approve & Send Welcome + WhatsApp'
                          : 'Continue (Link Not Set)'
                        : isResendOnly
                        ? 'Send Welcome Email'
                        : 'Approve & Send Welcome Email'}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isSubmitting ? 'Approving...' : 'Confirm Simple Approval (No Email)'}</span>
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
