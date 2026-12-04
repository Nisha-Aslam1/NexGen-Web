import React, { useState } from 'react';
import { X, CheckCircle2, AlertCircle, Clock, Lock } from 'lucide-react';
import { Program } from '../../types.ts';
import {
  resolveProgramRegistrationForm,
  getProgramApplicationAvailability
} from '../../lib/programFormDefaults.ts';
import { FormattedText } from '../shared/FormattedText.tsx';
import { TurnstileWidget } from '../shared/TurnstileWidget.tsx';

interface ProgramApplicationModalProps {
  program: Program;
  onClose: () => void;
}

export const ProgramApplicationModal: React.FC<ProgramApplicationModalProps> = ({
  program,
  onClose
}) => {
  const config = resolveProgramRegistrationForm(program);
  const availability = getProgramApplicationAvailability(program);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successResult, setSuccessResult] = useState<{
    registrationCode: string;
    successConfirmationMessage: string;
  } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileStrictRequired, setTurnstileStrictRequired] = useState(false);

  const handleInputChange = (fieldId: string, value: any) => {
    setFormData(prev => ({ ...prev, [fieldId]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Validate required fields
    for (const field of config.fields) {
      if (field.required) {
        const val = formData[field.id];
        if (!val || (typeof val === 'string' && !val.trim())) {
          setError(`Please fill in required field: "${field.label}"`);
          return;
        }
      }
    }

    if (config.requireTermsAgreement && !agreedToTerms) {
      setError('Please agree to the terms and active commitment policy.');
      return;
    }

    if (turnstileStrictRequired && !turnstileToken) {
      setError('Please complete the Cloudflare Turnstile security check before submitting.');
      return;
    }

    try {
      setSubmitting(true);
      // Map system keys or answers
      const fullName = formData['pfld_full_name'] || formData['fullName'] || Object.values(formData)[0] || '';
      const email = formData['pfld_email'] || formData['email'] || '';
      const phone = formData['pfld_phone'] || formData['phone'] || '';
      const city = formData['pfld_city'] || formData['city'] || '';

      const res = await fetch(`/api/programs/${program.id}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          city,
          answers: formData,
          notes: formData['pfld_motivation'] || formData['notes'] || '',
          cfTurnstileToken: turnstileToken || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit application.');
      }

      setSuccessResult({
        registrationCode: data.registration?.registrationCode || data.registration?.id || 'PRG-ENROLL',
        successConfirmationMessage: data.successConfirmationMessage
      });
    } catch (err: any) {
      setError(err.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
      setTurnstileToken('');
      setTurnstileResetSignal((n) => n + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
          <div>
            <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest block">
              Cohort Application
            </span>
            <h3 className="font-serif font-bold text-lg text-slate-900 truncate max-w-md">
              {config.formTitle || program.title}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-xl hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!availability.isOpen ? (
          <div className="space-y-5 text-center py-6">
            <div
              className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto border ${
                availability.isComingSoon
                  ? 'bg-amber-50 text-amber-600 border-amber-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
            >
              {availability.isComingSoon ? (
                <Clock className="w-8 h-8" />
              ) : (
                <Lock className="w-8 h-8" />
              )}
            </div>
            <div className="space-y-2">
              <h4 className="font-serif font-bold text-xl text-slate-900">
                {availability.buttonLabel}
              </h4>
              <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                {availability.note}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 bg-indigo-950 text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-indigo-900 transition shadow-sm cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : successResult ? (
          <div className="space-y-6 text-center py-6">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h4 className="font-serif font-bold text-xl text-slate-900">Application Submitted!</h4>
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-700 text-left prose prose-xs max-w-none">
                <FormattedText content={successResult.successConfirmationMessage} />
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-full py-3 bg-indigo-950 text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-indigo-900 transition shadow-sm"
            >
              Done &amp; Return
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {config.formSubtitle && (
              <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                {config.formSubtitle}
              </p>
            )}

            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            <div className="space-y-3">
              {config.fields.map(field => (
                <div key={field.id} className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    {field.label} {field.required && <span className="text-rose-600">*</span>}
                  </label>

                  {field.type === 'textarea' ? (
                    <textarea
                      rows={3}
                      required={field.required}
                      placeholder={field.placeholder}
                      value={formData[field.id] || ''}
                      onChange={e => handleInputChange(field.id, e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  ) : field.type === 'select' ? (
                    <select
                      required={field.required}
                      value={formData[field.id] || ''}
                      onChange={e => handleInputChange(field.id, e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="">Select option...</option>
                      {(field.options || []).map(opt => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'radio' ? (
                    <div className="space-y-1.5 pt-1">
                      {(field.options || []).map(opt => (
                        <label key={opt} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name={field.id}
                            value={opt}
                            checked={formData[field.id] === opt}
                            onChange={() => handleInputChange(field.id, opt)}
                            className="text-indigo-950"
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <input
                      type={field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'phone' ? 'tel' : 'text'}
                      required={field.required}
                      placeholder={field.placeholder}
                      value={formData[field.id] || ''}
                      onChange={e => handleInputChange(field.id, e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  )}
                </div>
              ))}
            </div>

            {config.requireTermsAgreement && (
              <label className="flex items-start gap-2 pt-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={e => setAgreedToTerms(e.target.checked)}
                  className="mt-0.5 rounded text-indigo-950"
                />
                <span>{config.termsText || 'I agree to the organizational terms and active commitment policy.'}</span>
              </label>
            )}

            <TurnstileWidget
              action="program_register"
              size="compact"
              onTokenChange={setTurnstileToken}
              resetSignal={turnstileResetSignal}
              onStatusChange={(s) => setTurnstileStrictRequired(s.serverConfigured)}
            />

            <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-sm disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : config.submitButtonLabel || 'Submit Application'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
