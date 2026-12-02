import React, { useState } from 'react';
import {
  X,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  Copy,
  Eye,
  Sliders,
  Sparkles,
  CheckCircle2,
  Type,
  Mail,
  Phone,
  Hash,
  AlignLeft,
  ChevronDown,
  CircleDot,
  CheckSquare,
  ListChecks,
  Calendar,
  Link2,
  Globe,
  RotateCcw
} from 'lucide-react';
import {
  EventItem,
  EventFormField,
  EventFormFieldType,
  EventRegistrationFormConfig
} from '../../types.ts';
import {
  DEFAULT_EVENT_REGISTRATION_FORM,
  EVENT_FORM_PRESETS,
  cloneFormConfig,
  resolveEventRegistrationForm
} from '../../lib/eventFormDefaults.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import { RichTextEditor, RichTextVariable } from '../shared/RichTextEditor.tsx';
import { FormattedText } from '../shared/FormattedText.tsx';
import { resolveConfirmationMessageTemplate } from '../../lib/richText.ts';

const CONFIRMATION_MESSAGE_VARIABLES: RichTextVariable[] = [
  { token: '{{id}}', label: 'Delegate ID' },
  { token: '{{name}}', label: 'Full Name' },
  { token: '{{eventTitle}}', label: 'Event Title' },
  { token: '{{eventDate}}', label: 'Date' },
  { token: '{{eventTime}}', label: 'Time' },
  { token: '{{eventLocation}}', label: 'Location' }
];

interface EventFormDesignerModalProps {
  event: EventItem;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const FIELD_TYPES: { type: EventFormFieldType; label: string; icon: React.ElementType; hasOptions?: boolean }[] = [
  { type: 'text', label: 'Short Text', icon: Type },
  { type: 'textarea', label: 'Long Answer', icon: AlignLeft },
  { type: 'email', label: 'Email', icon: Mail },
  { type: 'phone', label: 'Phone / WhatsApp', icon: Phone },
  { type: 'number', label: 'Number', icon: Hash },
  { type: 'select', label: 'Dropdown', icon: ChevronDown, hasOptions: true },
  { type: 'radio', label: 'Single Choice', icon: CircleDot, hasOptions: true },
  { type: 'multi_checkbox', label: 'Multi-Select', icon: ListChecks, hasOptions: true },
  { type: 'checkbox', label: 'Agreement Check', icon: CheckSquare },
  { type: 'date', label: 'Date Picker', icon: Calendar },
  { type: 'url', label: 'Link / URL', icon: Link2 }
];

const QUICK_BLOCKS: {
  label: string;
  field: Omit<EventFormField, 'id'>;
}[] = [
  {
    label: '+ CNIC / Student ID',
    field: {
      label: 'CNIC / Student ID Number',
      type: 'text',
      required: false,
      placeholder: 'Optional identification for venue entry',
      width: 'half'
    }
  },
  {
    label: '+ Session Track',
    field: {
      label: 'Preferred Breakout Track',
      type: 'select',
      required: true,
      options: ['Leadership & Policy', 'Entrepreneurship', 'Community Outreach'],
      width: 'half'
    }
  },
  {
    label: '+ T-Shirt / Kit Size',
    field: {
      label: 'Delegate Kit / T-Shirt Size',
      type: 'select',
      required: false,
      options: ['Small', 'Medium', 'Large', 'XL'],
      width: 'half'
    }
  },
  {
    label: '+ Accessibility / Dietary',
    field: {
      label: 'Dietary or Accessibility Requirements',
      type: 'textarea',
      required: false,
      placeholder: 'Let us know how we can make your participation comfortable...',
      width: 'full'
    }
  },
  {
    label: '+ LinkedIn / Portfolio',
    field: {
      label: 'LinkedIn or Portfolio URL',
      type: 'url',
      required: false,
      placeholder: 'https://linkedin.com/in/...',
      width: 'full'
    }
  }
];

export const EventFormDesignerModal: React.FC<EventFormDesignerModalProps> = ({
  event,
  onClose,
  onSaved
}) => {
  const { addToast } = useApp();
  const [config, setConfig] = useState<EventRegistrationFormConfig>(() =>
    cloneFormConfig(resolveEventRegistrationForm(event))
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    () => resolveEventRegistrationForm(event).fields[0]?.id || null
  );
  const [mobilePane, setMobilePane] = useState<'builder' | 'preview'>('builder');
  const [saving, setSaving] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const selectedField = config.fields.find(f => f.id === selectedFieldId) || null;

  const updateConfig = (patch: Partial<EventRegistrationFormConfig>) => {
    setConfig(prev => ({ ...prev, ...patch }));
  };

  const addField = (type: EventFormFieldType, preset?: Omit<EventFormField, 'id'>) => {
    const id = `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const meta = FIELD_TYPES.find(t => t.type === type);
    const newField: EventFormField = preset
      ? { id, ...preset }
      : {
          id,
          label: `New ${meta?.label || 'Field'}`,
          type,
          required: false,
          placeholder: type === 'select' || type === 'radio' || type === 'multi_checkbox' || type === 'checkbox'
            ? undefined
            : 'Enter response...',
          options: meta?.hasOptions ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
          width: type === 'textarea' || type === 'checkbox' || type === 'multi_checkbox' ? 'full' : 'half'
        };

    setConfig(prev => ({
      ...prev,
      fields: [...prev.fields, newField]
    }));
    setSelectedFieldId(id);
  };

  const updateField = (id: string, patch: Partial<EventFormField>) => {
    setConfig(prev => ({
      ...prev,
      fields: prev.fields.map(f => {
        if (f.id !== id) return f;
        const next = { ...f, ...patch };
        if (
          patch.type &&
          ['select', 'radio', 'multi_checkbox'].includes(patch.type) &&
          (!next.options || next.options.length === 0)
        ) {
          next.options = ['Option 1', 'Option 2'];
        }
        return next;
      })
    }));
  };

  const moveField = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= config.fields.length) return;
    setConfig(prev => {
      const next = [...prev.fields];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, fields: next };
    });
  };

  const duplicateField = (field: EventFormField, index: number) => {
    const copyId = `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const copy: EventFormField = {
      ...field,
      id: copyId,
      label: `${field.label} (Copy)`,
      systemKey: undefined,
      options: field.options ? [...field.options] : undefined
    };
    setConfig(prev => {
      const next = [...prev.fields];
      next.splice(index + 1, 0, copy);
      return { ...prev, fields: next };
    });
    setSelectedFieldId(copyId);
  };

  const removeField = (id: string) => {
    const field = config.fields.find(f => f.id === id);
    if (field?.systemKey === 'fullName' || field?.systemKey === 'email') {
      addToast('Full Name and Email Address are core delegate fields and cannot be removed.', 'error');
      return;
    }
    setConfig(prev => {
      const next = prev.fields.filter(f => f.id !== id);
      if (selectedFieldId === id) {
        setSelectedFieldId(next[0]?.id || null);
      }
      return { ...prev, fields: next };
    });
  };

  const applyPreset = (presetId: string) => {
    const found = EVENT_FORM_PRESETS.find(p => p.id === presetId);
    if (!found) return;
    const cloned = cloneFormConfig(found.config);
    setConfig(cloned);
    setSelectedFieldId(cloned.fields[0]?.id || null);
    addToast(`Loaded "${found.name}" form template.`, 'info');
  };

  const validateBeforeSave = () => {
    const hasName = config.fields.some(
      f => f.systemKey === 'fullName' || f.label.toLowerCase().includes('name')
    );
    const hasEmail = config.fields.some(
      f => f.systemKey === 'email' || f.type === 'email' || f.label.toLowerCase().includes('email')
    );
    if (!hasName || !hasEmail) {
      addToast('Your registration form must include both a Name field and an Email field.', 'error');
      return false;
    }
    if (config.fields.length === 0) {
      addToast('Add at least two fields to save the registration form.', 'error');
      return false;
    }
    return true;
  };

  const handleSave = async () => {
    if (!validateBeforeSave()) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/events/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationForm: config })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save event form.');
      addToast(`Saved registration form design for "${event.title}"!`, 'success');
      await onSaved();
      onClose();
    } catch (err: any) {
      addToast(err.message || 'Failed to save form.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyToUpcoming = async () => {
    if (!validateBeforeSave()) return;
    if (!confirm('Apply this exact registration form design to ALL Upcoming events?')) return;
    setApplyingAll(true);
    try {
      // Save current event first
      const saveRes = await authFetch(`/api/events/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationForm: config })
      });
      if (!saveRes.ok) throw new Error('Failed to save current event form.');

      const res = await authFetch('/api/events/apply-form-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationForm: config })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to broadcast form template.');

      addToast(`Applied this registration form to ${data.updatedCount || 0} upcoming event(s)!`, 'success');
      await onSaved();
    } catch (err: any) {
      addToast(err.message || 'Error applying template.', 'error');
    } finally {
      setApplyingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-slate-50 rounded-2xl border border-slate-200 w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Studio Bar */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200 text-[11px] font-semibold">
                <Sliders className="w-3 h-3" />
                Form Designer
              </span>
              <span className="text-xs text-slate-500 truncate">{event.category} · {event.date}</span>
            </div>
            <h2 className="text-base sm:text-lg font-serif font-bold text-slate-900 truncate mt-0.5">
              {event.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Mobile View Toggle */}
            <div className="flex lg:hidden items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setMobilePane('builder')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  mobilePane === 'builder' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Builder
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('preview')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  mobilePane === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Preview
              </button>
            </div>

            <button
              type="button"
              onClick={handleApplyToUpcoming}
              disabled={applyingAll || saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Copy this form layout to all Upcoming events"
            >
              <Globe className="w-3.5 h-3.5 text-indigo-700" />
              <span>{applyingAll ? 'Applying...' : 'Apply to All Upcoming'}</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || applyingAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              <span>{saving ? 'Saving Form...' : 'Save Form Design'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              aria-label="Close form designer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Direct Link Bar */}
        {(() => {
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const directFormUrl = `${origin}/events/${event.slug || event.id}/form`;
          return (
            <div className="bg-indigo-50/70 border-b border-indigo-100 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
              <div className="flex items-center gap-2 truncate min-w-0">
                <span className="inline-flex items-center gap-1 font-bold text-indigo-950 shrink-0 text-[11px] uppercase tracking-wider">
                  <Link2 className="w-3.5 h-3.5 text-indigo-700" />
                  Direct Form Link:
                </span>
                <code className="bg-white px-2 py-0.5 rounded border border-indigo-200 text-indigo-900 font-mono text-[11px] truncate select-all">
                  {directFormUrl}
                </code>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(directFormUrl);
                    setCopiedLink(true);
                    addToast(`Copied direct event form link: ${directFormUrl}`, 'success');
                    setTimeout(() => setCopiedLink(false), 2200);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-950 font-semibold text-xs cursor-pointer shadow-xs transition"
                >
                  {copiedLink ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-indigo-700" />
                      <span>Copy Direct Link</span>
                    </>
                  )}
                </button>
                <a
                  href={directFormUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-1.5 rounded-lg text-indigo-700 hover:text-indigo-950 hover:bg-indigo-100 transition flex items-center gap-1"
                  title="Open live form in new tab"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span className="text-[11px] font-semibold hidden sm:inline">Preview</span>
                </a>
              </div>
            </div>
          );
        })()}

        {/* Preset Strip */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 overflow-x-auto shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">Starter Templates:</span>
            {EVENT_FORM_PRESETS.map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-950 text-[11px] font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title={preset.description}
              >
                {preset.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const reset = cloneFormConfig(DEFAULT_EVENT_REGISTRATION_FORM);
                setConfig(reset);
                setSelectedFieldId(reset.fields[0]?.id || null);
                addToast('Reset to standard delegate form.', 'info');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-600 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Standard</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={config.enabled !== false}
              onChange={e => updateConfig({ enabled: e.target.checked })}
              className="w-3.5 h-3.5 rounded text-indigo-950"
            />
            <span className="whitespace-nowrap">Registration Form Active</span>
          </label>
        </div>

        {/* Main 2-Pane Split */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT PANE: Builder & Field Editor */}
          <div
            className={`lg:col-span-7 overflow-y-auto p-4 sm:p-5 space-y-5 border-r border-slate-200 bg-slate-50 ${
              mobilePane === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* Form Header & Confirmation Settings */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Form Header, CTA &amp; Confirmation
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Form Title</label>
                  <input
                    type="text"
                    value={config.formTitle || ''}
                    onChange={e => updateConfig({ formTitle: e.target.value })}
                    placeholder="Delegate Event Registration"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Submit Button Text</label>
                  <input
                    type="text"
                    value={config.submitButtonLabel || ''}
                    onChange={e => updateConfig({ submitButtonLabel: e.target.value })}
                    placeholder="Confirm Delegate Registration"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Subtitle / Instructions</label>
                  <input
                    type="text"
                    value={config.formSubtitle || ''}
                    onChange={e => updateConfig({ formSubtitle: e.target.value })}
                    placeholder="Brief instructions shown above the form..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block font-semibold text-slate-700">
                      Success Confirmation Message (Multi-line, Rich Formatting &amp; Variables)
                    </label>
                    <span className="text-[10px] text-slate-500">
                      Click any variable below to insert Delegate Pass ID or Event info
                    </span>
                  </div>
                  <RichTextEditor
                    value={config.confirmationMessage || ''}
                    onChange={html => updateConfig({ confirmationMessage: html })}
                    placeholder="Write a multi-line confirmation message. Use Bold, Lists, Links, or click {{id}} to show the Delegate Pass Code..."
                    minHeightClass="min-h-[120px]"
                    variables={CONFIRMATION_MESSAGE_VARIABLES}
                  />
                </div>
                <div className="sm:col-span-2 pt-1 space-y-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(config.requireTermsAgreement)}
                      onChange={e => updateConfig({ requireTermsAgreement: e.target.checked })}
                      className="w-3.5 h-3.5 rounded text-indigo-950"
                    />
                    <span>Require Delegate Terms &amp; Conduct Checkbox</span>
                  </label>
                  {config.requireTermsAgreement && (
                    <input
                      type="text"
                      value={config.termsText || ''}
                      onChange={e => updateConfig({ termsText: e.target.value })}
                      placeholder="Terms checkbox label..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Add Fields Palette */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  2. Add Question / Input Field
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {config.fields.length} / 30 fields
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {FIELD_TYPES.map(ft => {
                  const Icon = ft.icon;
                  return (
                    <button
                      key={ft.type}
                      type="button"
                      disabled={config.fields.length >= 30}
                      onClick={() => addField(ft.type)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-950 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                    >
                      <Icon className="w-3.5 h-3.5 text-indigo-700" />
                      <span>{ft.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500 mr-1">Quick Add:</span>
                {QUICK_BLOCKS.map(qb => (
                  <button
                    key={qb.label}
                    type="button"
                    disabled={config.fields.length >= 30}
                    onClick={() => addField(qb.field.type, qb.field)}
                    className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {qb.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Ordered Field Stack + Inline Inspector */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                3. Form Questions &amp; Field Layout ({config.fields.length})
              </h3>

              {config.fields.map((field, index) => {
                const isSelected = field.id === selectedField?.id;
                const isCore = field.systemKey === 'fullName' || field.systemKey === 'email';
                const hasOptions = ['select', 'radio', 'multi_checkbox'].includes(field.type);

                return (
                  <div
                    key={field.id}
                    className={`bg-white rounded-xl border transition-colors ${
                      isSelected ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {/* Field Row Header */}
                    <div
                      onClick={() => setSelectedFieldId(isSelected ? null : field.id)}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {index + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {field.label}
                            </span>
                            {field.required && (
                              <span className="text-[10px] font-bold text-rose-600">Required</span>
                            )}
                            {isCore && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-semibold">
                                Core
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {FIELD_TYPES.find(t => t.type === field.type)?.label || field.type} ·{' '}
                            {field.width === 'half' ? 'Half Width (50%)' : 'Full Width (100%)'}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => moveField(index, -1)}
                          disabled={index === 0}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(index, 1)}
                          disabled={index === config.fields.length - 1}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateField(field, index)}
                          className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                          title="Duplicate Field"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeField(field.id)}
                          disabled={isCore}
                          className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 disabled:opacity-25 cursor-pointer"
                          title={isCore ? 'Core field cannot be deleted' : 'Remove Field'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Field Properties Editor */}
                    {isSelected && (
                      <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-slate-50/70 space-y-3 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block font-semibold text-slate-700 mb-1">Question / Field Label *</label>
                            <input
                              type="text"
                              value={field.label}
                              onChange={e => updateField(field.id, { label: e.target.value })}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Input Type</label>
                            <select
                              value={field.type}
                              disabled={isCore}
                              onChange={e =>
                                updateField(field.id, { type: e.target.value as EventFormFieldType })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
                            >
                              {FIELD_TYPES.map(ft => (
                                <option key={ft.type} value={ft.type}>
                                  {ft.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Placeholder</label>
                            <input
                              type="text"
                              value={field.placeholder || ''}
                              onChange={e => updateField(field.id, { placeholder: e.target.value })}
                              placeholder="Optional hint inside input"
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Column Width</label>
                            <select
                              value={field.width === 'half' ? 'half' : 'full'}
                              onChange={e =>
                                updateField(field.id, { width: e.target.value as 'half' | 'full' })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                            >
                              <option value="half">Half Width (2 columns)</option>
                              <option value="full">Full Width (1 column)</option>
                            </select>
                          </div>
                          <div className="pb-1">
                            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={Boolean(field.required)}
                                disabled={isCore}
                                onChange={e => updateField(field.id, { required: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-950"
                              />
                              <span>Mandatory Field</span>
                            </label>
                          </div>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Helper Note (Optional)</label>
                          <input
                            type="text"
                            value={field.helpText || ''}
                            onChange={e => updateField(field.id, { helpText: e.target.value })}
                            placeholder="Small instruction shown beneath the field..."
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>

                        {hasOptions && (
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">
                              Choices / Options (one per line)
                            </label>
                            <textarea
                              rows={3}
                              value={(field.options || []).join('\n')}
                              onChange={e =>
                                updateField(field.id, {
                                  options: e.target.value
                                    .split('\n')
                                    .map(s => s.trim())
                                    .filter(Boolean)
                                })
                              }
                              placeholder="Option 1&#10;Option 2&#10;Option 3"
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT PANE: Live Interactive Preview */}
          <div
            className={`lg:col-span-5 overflow-y-auto p-4 sm:p-6 bg-slate-100/80 ${
              mobilePane === 'builder' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="sticky top-0 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                  <Eye className="w-3.5 h-3.5 text-indigo-700" />
                  Live Public Preview
                </span>
                <span className="text-[11px] text-slate-500">Matches public Events Modal</span>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                {config.enabled === false ? (
                  <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <p className="text-sm font-semibold text-slate-800">Registration Paused</p>
                    <p className="text-xs text-slate-500">
                      Turn on &ldquo;Registration Form Active&rdquo; in the top bar to accept delegate signups.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1 border-b border-slate-100 pb-3">
                      <h4 className="text-base font-serif font-bold text-slate-900">
                        {config.formTitle || 'Delegate Registration Form'}
                      </h4>
                      {config.formSubtitle && (
                        <p className="text-[11px] text-slate-500 leading-relaxed">{config.formSubtitle}</p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {config.fields.map(field => {
                        const col = field.width === 'half' ? 'col-span-1' : 'col-span-2';
                        if (field.type === 'checkbox') {
                          return (
                            <div key={field.id} className={col}>
                              <div className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] text-slate-700">
                                <input type="checkbox" readOnly className="mt-0.5 w-3.5 h-3.5 rounded" />
                                <span>
                                  <strong>{field.label}</strong>
                                  {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                                </span>
                              </div>
                            </div>
                          );
                        }

                        if (field.type === 'multi_checkbox' || field.type === 'radio') {
                          return (
                            <div key={field.id} className={`${col} space-y-1`}>
                              <span className="block text-[11px] font-semibold text-slate-800">
                                {field.label}
                                {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                              </span>
                              <div className="grid grid-cols-2 gap-1.5">
                                {(field.options || ['Option 1', 'Option 2']).map(opt => (
                                  <div
                                    key={opt}
                                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                                  >
                                    <span
                                      className={`w-3 h-3 border border-slate-300 shrink-0 ${
                                        field.type === 'radio' ? 'rounded-full' : 'rounded'
                                      }`}
                                    />
                                    <span className="truncate">{opt}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div key={field.id} className={`${col} space-y-1`}>
                            <span className="block text-[11px] font-semibold text-slate-800">
                              {field.label}
                              {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                            </span>
                            {field.type === 'textarea' ? (
                              <div className="w-full h-14 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-[11px] text-slate-400">
                                {field.placeholder || 'Paragraph response...'}
                              </div>
                            ) : field.type === 'select' ? (
                              <div className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] text-slate-400 flex items-center justify-between">
                                <span>Select an option...</span>
                                <ChevronDown className="w-3.5 h-3.5" />
                              </div>
                            ) : (
                              <div className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] text-slate-400 truncate">
                                {field.placeholder || `Enter ${field.type}...`}
                              </div>
                            )}
                            {field.helpText && (
                              <p className="text-[10px] text-slate-400">{field.helpText}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {config.requireTermsAgreement && (
                      <div className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                        <input type="checkbox" readOnly className="mt-0.5 w-3.5 h-3.5 rounded" />
                        <span>
                          {config.termsText || 'I confirm accuracy and agree to event conduct guidelines.'}
                          <span className="text-rose-600 ml-0.5">*</span>
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      className="w-full py-2.5 bg-indigo-950 text-white rounded-xl text-xs font-semibold opacity-95 pointer-events-none"
                    >
                      {config.submitButtonLabel || 'Confirm Delegate Registration'}
                    </button>
                  </>
                )}
              </div>

              {config.enabled !== false && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Success Confirmation Preview
                    </span>
                    <span className="text-[10px] text-emerald-700 font-mono">Sample ID: NXG-EVT-2026-4819</span>
                  </div>
                  <div className="bg-white/85 border border-emerald-200/80 rounded-xl p-3">
                    <FormattedText
                      content={resolveConfirmationMessageTemplate(
                        config.confirmationMessage ||
                          'Your delegate seat has been reserved in our council directory.',
                        {
                          registrationCode: 'NXG-EVT-2026-4819',
                          fullName: 'Ayesha Khan',
                          email: 'ayesha@example.com',
                          eventTitle: event.title,
                          eventDate: event.date,
                          eventTime: event.time,
                          eventLocation: event.location
                        }
                      )}
                      className="text-xs text-emerald-950 leading-relaxed [&_strong]:text-emerald-950"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
