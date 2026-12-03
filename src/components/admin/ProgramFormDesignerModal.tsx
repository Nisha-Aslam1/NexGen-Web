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
  Program,
  ProgramApplicationStatus,
  EventFormField,
  EventFormFieldType,
  EventRegistrationFormConfig
} from '../../types.ts';
import {
  DEFAULT_PROGRAM_REGISTRATION_FORM,
  PROGRAM_FORM_PRESETS,
  cloneProgramFormConfig,
  resolveProgramRegistrationForm
} from '../../lib/programFormDefaults.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import { RichTextEditor, RichTextVariable } from '../shared/RichTextEditor.tsx';
import { FormattedText } from '../shared/FormattedText.tsx';
import { resolveConfirmationMessageTemplate } from '../../lib/richText.ts';

const CONFIRMATION_MESSAGE_VARIABLES: RichTextVariable[] = [
  { token: '{{id}}', label: 'Enrollment ID' },
  { token: '{{name}}', label: 'Full Name' },
  { token: '{{programTitle}}', label: 'Program Title' },
  { token: '{{startDate}}', label: 'Start Date' },
  { token: '{{endDate}}', label: 'End Date' }
];

interface ProgramFormDesignerModalProps {
  program: Program;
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

export const ProgramFormDesignerModal: React.FC<ProgramFormDesignerModalProps> = ({
  program,
  onClose,
  onSaved
}) => {
  const { addToast } = useApp();
  const [config, setConfig] = useState<EventRegistrationFormConfig>(() =>
    cloneProgramFormConfig(resolveProgramRegistrationForm(program))
  );
  const [applicationStatus, setApplicationStatus] = useState<ProgramApplicationStatus>(
    () => program.applicationStatus || (program.registrationForm?.enabled === false ? 'closed' : 'open')
  );
  const [applyButtonText, setApplyButtonText] = useState<string>(() => program.applyButtonText || '');
  const [applicationStatusNote, setApplicationStatusNote] = useState<string>(
    () => program.applicationStatusNote || ''
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    () => resolveProgramRegistrationForm(program).fields[0]?.id || null
  );
  const [mobilePane, setMobilePane] = useState<'builder' | 'preview'>('builder');
  const [saving, setSaving] = useState(false);

  const selectedField = config.fields.find(f => f.id === selectedFieldId) || null;

  const updateConfig = (patch: Partial<EventRegistrationFormConfig>) => {
    setConfig(prev => ({ ...prev, ...patch }));
  };

  const addField = (type: EventFormFieldType) => {
    const newField: EventFormField = {
      id: `pfld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `New ${type.replace('_', ' ')} question`,
      type,
      required: false,
      placeholder: 'Enter placeholder text...',
      width: 'full',
      options: ['Option 1', 'Option 2', 'Option 3']
    };
    setConfig(prev => ({ ...prev, fields: [...prev.fields, newField] }));
    setSelectedFieldId(newField.id);
  };

  const updateField = (id: string, patch: Partial<EventFormField>) => {
    setConfig(prev => ({
      ...prev,
      fields: prev.fields.map(f => (f.id === id ? { ...f, ...patch } : f))
    }));
  };

  const deleteField = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextFields = config.fields.filter(f => f.id !== id);
    setConfig(prev => ({ ...prev, fields: nextFields }));
    if (selectedFieldId === id) {
      setSelectedFieldId(nextFields[0]?.id || null);
    }
  };

  const moveField = (index: number, direction: 'up' | 'down', e: React.MouseEvent) => {
    e.stopPropagation();
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= config.fields.length) return;
    const nextFields = [...config.fields];
    const temp = nextFields[index];
    nextFields[index] = nextFields[targetIndex];
    nextFields[targetIndex] = temp;
    setConfig(prev => ({ ...prev, fields: nextFields }));
  };

  const applyPreset = (presetId: string) => {
    const preset = PROGRAM_FORM_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setConfig(cloneProgramFormConfig(preset.config));
    setSelectedFieldId(preset.config.fields[0]?.id || null);
    addToast(`Applied "${preset.name}" preset`, 'info');
  };

  const handleSaveForm = async () => {
    try {
      setSaving(true);
      const updatedProgram = {
        ...program,
        applicationStatus,
        applyButtonText: applyButtonText.trim() || undefined,
        applicationStatusNote: applicationStatusNote.trim() || undefined,
        registrationForm: {
          ...config,
          enabled: applicationStatus === 'open' ? config.enabled : false
        }
      };
      const res = await authFetch(`/api/programs/${program.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedProgram)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update form designer');

      addToast('Program registration form configuration saved!', 'success');
      await onSaved();
      onClose();
    } catch (err: any) {
      addToast(err.message || 'Error saving form configuration', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Preview dummy values
  const previewSampleData: Record<string, any> = {
    id: 'PRG-9984',
    name: 'Ayesha Khan',
    programTitle: program.title,
    startDate: program.startDate || 'October 15, 2026',
    endDate: program.endDate || 'Ongoing'
  };

  const resolvedPreviewSuccess = resolveConfirmationMessageTemplate(
    config.confirmationMessage || '',
    previewSampleData
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-6xl w-full h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold uppercase tracking-wider">
                Program Form Builder
              </span>
              <h2 className="font-serif font-bold text-lg text-slate-900 truncate max-w-md">
                {program.title}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Design custom enrollment forms, fields, and confirmation messages with variable substitution.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center bg-slate-200/70 p-1 rounded-xl">
              <button
                onClick={() => setMobilePane('builder')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  mobilePane === 'builder' ? 'bg-white text-indigo-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                Form Builder
              </button>
              <button
                onClick={() => setMobilePane('preview')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                  mobilePane === 'preview' ? 'bg-white text-indigo-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Eye className="w-3.5 h-3.5" /> Live Preview
              </button>
            </div>

            <button
              onClick={handleSaveForm}
              disabled={saving}
              className="flex items-center gap-1.5 bg-indigo-950 hover:bg-indigo-900 text-white px-5 py-2.5 rounded-xl font-bold text-xs transition shadow-sm disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-amber-400" />
              <span>{saving ? 'Saving...' : 'Save & Publish Form'}</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-200/50 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Direct Link Bar */}
        {(() => {
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const directFormUrl = `${origin}/programs/${program.slug || program.id}/form`;
          return (
            <div className="bg-indigo-50/70 border-b border-indigo-100 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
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
                    addToast(`Copied direct program form link: ${directFormUrl}`, 'success');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-950 font-semibold text-xs cursor-pointer shadow-xs transition"
                >
                  <Copy className="w-3.5 h-3.5 text-indigo-700" />
                  <span>Copy Direct Link</span>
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

        {/* Main Split Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden bg-slate-100">
          {/* Left Column: Form Settings & Fields */}
          <div className={`lg:col-span-7 flex flex-col bg-white overflow-y-auto p-6 space-y-6 ${mobilePane === 'preview' ? 'hidden lg:flex' : 'flex'}`}>
            {/* Presets & Enable Toggle */}
            <div className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-100 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold text-indigo-950 uppercase tracking-wide flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-indigo-600" /> Form Presets &amp; Apply Button Status
                </span>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enabled && applicationStatus === 'open'}
                    onChange={e => {
                      const checked = e.target.checked;
                      updateConfig({ enabled: checked });
                      setApplicationStatus(checked ? 'open' : 'closed');
                    }}
                    className="w-4 h-4 rounded text-indigo-950"
                  />
                  <span className="text-xs font-bold text-slate-800">Enrollment Form Active</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Public Apply Button Status
                  </label>
                  <select
                    value={applicationStatus}
                    onChange={e => {
                      const nextMode = e.target.value as ProgramApplicationStatus;
                      setApplicationStatus(nextMode);
                      updateConfig({ enabled: nextMode === 'open' });
                      if (nextMode === 'coming_soon' && !applyButtonText.trim()) {
                        setApplyButtonText('Coming Soon');
                      } else if (nextMode === 'closed' && !applyButtonText.trim()) {
                        setApplyButtonText('Applications Closed');
                      } else if (
                        nextMode === 'open' &&
                        (applyButtonText.trim() === 'Coming Soon' ||
                          applyButtonText.trim() === 'Applications Closed')
                      ) {
                        setApplyButtonText('');
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-semibold text-slate-800"
                  >
                    <option value="open">Open (Apply Active)</option>
                    <option value="coming_soon">Coming Soon (Disabled Badge)</option>
                    <option value="closed">Applications Closed (Disabled)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Card Apply Button Label
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={applyButtonText}
                    onChange={e => setApplyButtonText(e.target.value)}
                    placeholder={
                      applicationStatus === 'coming_soon'
                        ? 'Coming Soon'
                        : applicationStatus === 'closed'
                          ? 'Applications Closed'
                          : 'e.g. Enroll / Apply'
                    }
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-medium text-slate-800"
                  />
                </div>
              </div>

              {applicationStatus !== 'open' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Coming Soon / Closed Notice (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={applicationStatusNote}
                    onChange={e => setApplicationStatusNote(e.target.value)}
                    placeholder="e.g. Applications for next cohort open November 2026."
                    className="w-full px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {PROGRAM_FORM_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    onClick={() => applyPreset(preset.id)}
                    className="px-3 py-1.5 bg-white hover:bg-indigo-100/60 text-indigo-950 text-xs font-semibold rounded-xl border border-indigo-200 transition shadow-xs"
                    title={preset.description}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            {/* General Form Meta */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Form Heading &amp; Button</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Form Title</label>
                  <input
                    type="text"
                    value={config.formTitle}
                    onChange={e => updateConfig({ formTitle: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Submit Button Label</label>
                  <input
                    type="text"
                    value={config.submitButtonLabel}
                    onChange={e => updateConfig({ submitButtonLabel: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Form Subtitle / Instructions</label>
                <input
                  type="text"
                  value={config.formSubtitle || ''}
                  onChange={e => updateConfig({ formSubtitle: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white"
                />
              </div>
            </div>

            {/* Success Confirmation Message (Rich Text + Variables) */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Success Confirmation Message &amp; Pass ID Output
              </label>
              <p className="text-[11px] text-slate-500">
                Use rich text formatting (bold, italics, headings) and variables like <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-indigo-700">&#123;&#123;id&#125;&#125;</code> and <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-indigo-700">&#123;&#123;name&#125;&#125;</code>.
              </p>
              <RichTextEditor
                value={config.confirmationMessage}
                onChange={html => updateConfig({ confirmationMessage: html })}
                variables={CONFIRMATION_MESSAGE_VARIABLES}
                placeholder="Enter success confirmation message..."
              />
            </div>

            {/* Form Fields Builder */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Form Question Fields ({config.fields.length})
                </h3>
              </div>

              {/* Add Field Toolbar */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-[11px] font-semibold text-slate-600 uppercase">Add Question Field:</span>
                <div className="flex flex-wrap gap-1.5">
                  {FIELD_TYPES.map(ft => {
                    const Icon = ft.icon;
                    return (
                      <button
                        key={ft.type}
                        onClick={() => addField(ft.type)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white hover:bg-indigo-50 hover:text-indigo-950 text-slate-700 text-xs font-medium rounded-xl border border-slate-200 transition shadow-xs"
                      >
                        <Icon className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{ft.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fields List */}
              <div className="space-y-3">
                {config.fields.map((field, index) => {
                  const isSelected = selectedFieldId === field.id;
                  const ftObj = FIELD_TYPES.find(t => t.type === field.type) || FIELD_TYPES[0];
                  const Icon = ftObj.icon;

                  return (
                    <div
                      key={field.id}
                      onClick={() => setSelectedFieldId(field.id)}
                      className={`p-4 rounded-2xl border transition cursor-pointer ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-50/30 ring-2 ring-indigo-500/20 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-bold shrink-0">
                            {index + 1}
                          </span>
                          <Icon className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span className="font-semibold text-slate-900 text-xs truncate">
                            {field.label || 'Untitled Question'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600">
                            {ftObj.label}
                          </span>
                          {field.required && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700">
                              Required
                            </span>
                          )}
                          <button
                            onClick={e => moveField(index, 'up', e)}
                            disabled={index === 0}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={e => moveField(index, 'down', e)}
                            disabled={index === config.fields.length - 1}
                            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={e => deleteField(field.id, e)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="Delete Field"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Selected Field Editor Drawer */}
                      {isSelected && (
                        <div className="mt-4 pt-4 border-t border-slate-200 space-y-3" onClick={e => e.stopPropagation()}>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Field Question Label</label>
                              <input
                                type="text"
                                value={field.label}
                                onChange={e => updateField(field.id, { label: e.target.value })}
                                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Placeholder Text</label>
                              <input
                                type="text"
                                value={field.placeholder || ''}
                                onChange={e => updateField(field.id, { placeholder: e.target.value })}
                                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-6">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={field.required}
                                onChange={e => updateField(field.id, { required: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-950"
                              />
                              <span className="text-xs font-semibold text-slate-700">Required Field</span>
                            </label>

                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-600">Width:</span>
                              <select
                                value={field.width || 'full'}
                                onChange={e => updateField(field.id, { width: e.target.value as any })}
                                className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
                              >
                                <option value="full">Full Width (100%)</option>
                                <option value="half">Half Width (50%)</option>
                              </select>
                            </div>
                          </div>

                          {/* Options editor for select/radio/multi_checkbox */}
                          {['select', 'radio', 'multi_checkbox'].includes(field.type) && (
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Options (comma separated or one per line)
                              </label>
                              <input
                                type="text"
                                value={(field.options || []).join(', ')}
                                onChange={e =>
                                  updateField(field.id, {
                                    options: e.target.value.split(',').map(s => s.trim()).filter(Boolean)
                                  })
                                }
                                placeholder="Option 1, Option 2, Option 3"
                                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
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
          </div>

          {/* Right Column: Live Form Preview */}
          <div className={`lg:col-span-5 bg-slate-900 p-6 flex flex-col overflow-y-auto ${mobilePane === 'builder' ? 'hidden lg:flex' : 'flex'}`}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                <Eye className="w-4 h-4" /> Live Interactive Preview
              </span>
              <span className="text-[10px] text-slate-400 bg-slate-800 px-2.5 py-1 rounded-full">
                Desktop / Mobile
              </span>
            </div>

            <div className="bg-white rounded-3xl p-6 shadow-2xl space-y-4 text-slate-900 flex-1">
              <div>
                <h3 className="font-serif font-bold text-lg text-slate-900">{config.formTitle}</h3>
                {config.formSubtitle && <p className="text-xs text-slate-500 mt-0.5">{config.formSubtitle}</p>}
              </div>

              <div className="space-y-3 pt-2">
                {config.fields.map(field => (
                  <div key={field.id} className={field.width === 'half' ? 'inline-block w-1/2 pr-1' : 'w-full'}>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {field.label} {field.required && <span className="text-rose-600">*</span>}
                    </label>
                    {field.type === 'textarea' ? (
                      <textarea
                        disabled
                        rows={2}
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-400"
                      />
                    ) : field.type === 'select' ? (
                      <select
                        disabled
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-400"
                      >
                        <option>{field.placeholder || 'Select option...'}</option>
                        {(field.options || []).map(opt => (
                          <option key={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : 'text'}
                        disabled
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-400"
                      />
                    )}
                  </div>
                ))}
              </div>

              {config.requireTermsAgreement && (
                <div className="pt-2 flex items-start gap-2 text-xs text-slate-600">
                  <input type="checkbox" disabled checked className="mt-0.5 rounded text-indigo-950" />
                  <span>{config.termsText || 'I agree to the terms and active cohort commitment.'}</span>
                </div>
              )}

              <button
                disabled
                className="w-full py-3 bg-indigo-950 text-white rounded-xl font-bold text-xs uppercase tracking-wider opacity-90 shadow-sm"
              >
                {config.submitButtonLabel}
              </button>

              {/* Success confirmation preview box */}
              <div className="mt-4 p-4 bg-emerald-50 rounded-2xl border border-emerald-200 space-y-2">
                <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
                  Success Confirmation Output Preview:
                </span>
                <div className="text-xs text-slate-700 prose prose-xs max-w-none">
                  <FormattedText content={resolvedPreviewSuccess} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
