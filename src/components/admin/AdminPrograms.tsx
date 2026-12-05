import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Plus,
  Edit2,
  Trash2,
  Star,
  BookOpen,
  Calendar,
  Sparkles,
  CheckCircle2,
  Sliders,
  Users,
  FileText,
  Link2,
  Copy,
  Check,
  Clock,
  Lock
} from 'lucide-react';
import { Program, ProgramApplicationStatus } from '../../types.ts';
import { getProgramApplicationAvailability } from '../../lib/programFormDefaults.ts';
import { ImageUploader } from '../common/ImageUploader.tsx';
import { buildAutoImageAlt } from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';
import { RichTextEditor } from '../shared/RichTextEditor.tsx';
import { ProgramFormDesignerModal } from './ProgramFormDesignerModal.tsx';
import { ProgramRegistrationsModal } from './ProgramRegistrationsModal.tsx';

export const AdminPrograms: React.FC = () => {
  const { programs, refreshData, addToast } = useApp();
  const [editingProgram, setEditingProgram] = useState<Partial<Program> | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modals for form designer & registrations roster
  const [designingProgram, setDesigningProgram] = useState<Program | null>(null);
  const [viewingRegistrationsProgram, setViewingRegistrationsProgram] = useState<Program | null>(null);
  const [showAllRegistrationsModal, setShowAllRegistrationsModal] = useState(false);
  const [copiedProgId, setCopiedProgId] = useState<string | null>(null);

  const handleCopyProgramFormLink = (prg: Program) => {
    const origin = window.location.origin;
    const link = `${origin}/programs/${prg.slug || prg.id}/form`;
    navigator.clipboard.writeText(link);
    setCopiedProgId(prg.id);
    addToast(`Copied program form link: ${link}`, 'success');
    setTimeout(() => setCopiedProgId(null), 2500);
  };

  const openNewProgramModal = () => {
    setEditingProgram({
      title: '',
      slug: '',
      category: 'Leadership',
      shortDescription: '',
      fullDescription: '',
      coverImage: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=900&auto=format&fit=crop&q=80',
      featured: false,
      status: 'Published',
      applicationStatus: 'open',
      applyButtonText: '',
      applicationStatusNote: '',
      startDate: 'October 2026',
      endDate: 'Ongoing',
      targetAudience: 'University students & emerging professionals',
      curriculumHighlights: ['Civic Ethics & Public Narrative', 'Grassroots Project Management']
    });
    setIsModalOpen(true);
  };

  const openEditModal = (prg: Program) => {
    setEditingProgram({ ...prg });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProgram || !editingProgram.title || !editingProgram.shortDescription) {
      addToast('Please complete required fields', 'error');
      return;
    }

    setSaving(true);
    try {
      const isNew = !editingProgram.id;
      const url = isNew ? '/api/programs' : `/api/programs/${editingProgram.id}`;
      const method = isNew ? 'POST' : 'PUT';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingProgram)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save program');

      addToast(isNew ? 'Program created successfully!' : 'Program updated successfully!', 'success');
      setIsModalOpen(false);
      setEditingProgram(null);
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Error saving program', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Are you sure you want to delete "${title}"?`)) return;

    try {
      const res = await authFetch(`/api/programs/${id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Deletion failed');

      addToast('Program deleted', 'info');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Error deleting program', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Programs &amp; Leadership Cohorts
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage public training cohorts, curriculum outlines, custom application forms, and applicant rosters.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <button
            onClick={() => setShowAllRegistrationsModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 transition shadow-xs cursor-pointer"
          >
            <Users className="w-4 h-4 text-indigo-600" />
            <span>All Applications Roster</span>
          </button>
          <button
            onClick={openNewProgramModal}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900 transition-colors shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>Add New Program</span>
          </button>
        </div>
      </div>

      <MasonryGrid
        items={programs}
        getKey={prg => prg.id}
        gapClass="gap-6"
        estimateWeight={prg => (prg.coverImage ? 2.1 : 1)}
        renderItem={prg => (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col">
            <div>
              <div className="w-full bg-slate-100 relative overflow-hidden flex items-center justify-center">
                <img
                  src={prg.coverImage || '/banner.png'}
                  alt={buildAutoImageAlt({
                    type: 'program',
                    customAlt: prg.imageAlt,
                    title: prg.title,
                    category: prg.category
                  })}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const el = e.currentTarget;
                    if (!el.dataset.fallbackApplied) {
                      el.dataset.fallbackApplied = '1';
                      el.src = '/banner.png';
                    }
                  }}
                  className="w-full h-auto block object-contain"
                />
                <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-white/90 text-indigo-950 text-[10px] font-bold uppercase tracking-wider backdrop-blur-xs">
                  {prg.category}
                </span>
                {prg.featured && (
                  <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Star className="w-3 h-3 fill-slate-950" /> Flagship
                  </span>
                )}
              </div>

              <div className="p-5 space-y-2">
                <h3 className="font-serif font-bold text-base text-slate-900 leading-snug">
                  {prg.title}
                </h3>
                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed whitespace-pre-line break-words">
                  {prg.shortDescription}
                </p>
                <div className="pt-2 text-[11px] text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{prg.startDate || 'Quarterly'} - {prg.endDate || 'Ongoing'}</span>
                </div>
              </div>
            </div>

            <div className="p-5 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 mt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                    prg.status === 'Published'
                      ? 'text-emerald-700 bg-emerald-50'
                      : prg.status === 'Archived'
                        ? 'text-slate-600 bg-slate-100'
                        : 'text-amber-800 bg-amber-50'
                  }`}
                >
                  {prg.status}
                </span>
                {(() => {
                  const avail = getProgramApplicationAvailability(prg);
                  if (avail.isComingSoon) {
                    return (
                      <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {avail.buttonLabel}
                      </span>
                    );
                  }
                  if (avail.isClosed) {
                    return (
                      <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" /> {avail.buttonLabel}
                      </span>
                    );
                  }
                  if (prg.applyButtonText?.trim()) {
                    return (
                      <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                        Btn: {prg.applyButtonText.trim()}
                      </span>
                    );
                  }
                  return null;
                })()}
                <button
                  onClick={() => setDesigningProgram(prg)}
                  className="text-[11px] font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg transition flex items-center gap-1"
                  title="Design Application Form"
                >
                  <Sliders className="w-3.5 h-3.5" /> Form
                </button>
                <button
                  onClick={() => setViewingRegistrationsProgram(prg)}
                  className="text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg transition flex items-center gap-1"
                  title="View Applications Roster"
                >
                  <Users className="w-3.5 h-3.5" /> Applicants
                </button>
                <button
                  onClick={() => handleCopyProgramFormLink(prg)}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg transition flex items-center gap-1 border ${
                    copiedProgId === prg.id
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 border-indigo-200'
                  }`}
                  title="Copy direct link for users to open this cohort application form directly"
                >
                  {copiedProgId === prg.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Form Link</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => openEditModal(prg)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-950 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Edit Program"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDelete(prg.id, prg.title)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Delete Program"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      />

      {/* Program Create/Edit Modal */}
      {isModalOpen && editingProgram && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-serif font-bold text-xl text-slate-900">
                {editingProgram.id ? 'Edit Program Details' : 'Create New Program Cohort'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Title *</label>
                  <input
                    type="text"
                    required
                    value={editingProgram.title || ''}
                    onChange={e => setEditingProgram({ ...editingProgram, title: e.target.value })}
                    placeholder="e.g. 30-Day Leadership Series"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={editingProgram.category || 'Leadership'}
                    onChange={e => setEditingProgram({ ...editingProgram, category: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Leadership">Leadership</option>
                    <option value="Technology">Technology</option>
                    <option value="Community">Community</option>
                    <option value="Advocacy">Advocacy</option>
                  </select>
                </div>
              </div>

              <div>
                <ImageUploader
                  value={editingProgram.coverImage || ''}
                  onChange={(url) => setEditingProgram(prev => (prev ? { ...prev, coverImage: url } : prev))}
                  label="Cover Image"
                  helperText="Upload program hero graphic or specify image URL"
                  suggestedName={editingProgram.slug || editingProgram.title || ''}
                  entityType="program"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Image Alt Text (Auto-SEO)</label>
                  <span className="text-[11px] text-emerald-700 font-medium">Auto-generated if left blank</span>
                </div>
                <input
                  type="text"
                  value={editingProgram.imageAlt || ''}
                  onChange={e => setEditingProgram({ ...editingProgram, imageAlt: e.target.value })}
                  placeholder={buildAutoImageAlt({
                    type: 'program',
                    title: editingProgram.title,
                    category: editingProgram.category
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Short Description *</label>
                <textarea
                  rows={2}
                  required
                  value={editingProgram.shortDescription || ''}
                  onChange={e => setEditingProgram({ ...editingProgram, shortDescription: e.target.value })}
                  placeholder="Summary shown on cards..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full Description &amp; Objectives (Rich Text)</label>
                <RichTextEditor
                  value={editingProgram.fullDescription || ''}
                  onChange={html => setEditingProgram({ ...editingProgram, fullDescription: html })}
                  placeholder="Comprehensive curriculum and goals with formatting..."
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Start Date</label>
                  <input
                    type="text"
                    value={editingProgram.startDate || ''}
                    onChange={e => setEditingProgram({ ...editingProgram, startDate: e.target.value })}
                    placeholder="e.g. October 15, 2026"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">End Date</label>
                  <input
                    type="text"
                    value={editingProgram.endDate || ''}
                    onChange={e => setEditingProgram({ ...editingProgram, endDate: e.target.value })}
                    placeholder="e.g. November 15, 2026"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              {/* Apply Button & Enrollment Mode Controls */}
              <div className="p-4 rounded-2xl border border-indigo-100 bg-indigo-50/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-indigo-950 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    Apply Button &amp; Enrollment Status
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Set Open, Coming Soon, Closed, or custom CTA label
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Button Availability Mode</label>
                    <select
                      value={editingProgram.applicationStatus || 'open'}
                      onChange={e => {
                        const mode = e.target.value as ProgramApplicationStatus;
                        setEditingProgram(prev => {
                          if (!prev) return prev;
                          let nextBtn = prev.applyButtonText || '';
                          if (mode === 'coming_soon' && (!nextBtn || nextBtn === 'Apply Now' || nextBtn === 'Enroll / Apply' || nextBtn === 'Applications Closed')) {
                            nextBtn = 'Coming Soon';
                          } else if (mode === 'closed' && (!nextBtn || nextBtn === 'Apply Now' || nextBtn === 'Enroll / Apply' || nextBtn === 'Coming Soon')) {
                            nextBtn = 'Applications Closed';
                          } else if (mode === 'open' && (nextBtn === 'Coming Soon' || nextBtn === 'Applications Closed')) {
                            nextBtn = '';
                          }
                          return {
                            ...prev,
                            applicationStatus: mode,
                            applyButtonText: nextBtn
                          };
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium"
                    >
                      <option value="open">Open (Apply Active)</option>
                      <option value="coming_soon">Coming Soon (Disabled Badge)</option>
                      <option value="closed">Applications Closed (Disabled)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Apply Button Text (Optional Custom Label)</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={editingProgram.applyButtonText || ''}
                      onChange={e => setEditingProgram({ ...editingProgram, applyButtonText: e.target.value })}
                      placeholder={
                        editingProgram.applicationStatus === 'coming_soon'
                          ? 'Coming Soon'
                          : editingProgram.applicationStatus === 'closed'
                            ? 'Applications Closed'
                            : 'e.g. Apply Now, Enroll / Apply'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600 mr-1">Quick Presets:</span>
                  {[
                    { label: 'Apply Now', mode: 'open' as ProgramApplicationStatus, text: 'Apply Now' },
                    { label: 'Coming Soon', mode: 'coming_soon' as ProgramApplicationStatus, text: 'Coming Soon' },
                    { label: 'Opening Soon', mode: 'coming_soon' as ProgramApplicationStatus, text: 'Opening Soon' },
                    { label: 'Launching Soon', mode: 'coming_soon' as ProgramApplicationStatus, text: 'Launching Soon' },
                    { label: 'Applications Closed', mode: 'closed' as ProgramApplicationStatus, text: 'Applications Closed' }
                  ].map(preset => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setEditingProgram(prev =>
                          prev
                            ? {
                                ...prev,
                                applicationStatus: preset.mode,
                                applyButtonText: preset.text
                              }
                            : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                        (editingProgram.applicationStatus || 'open') === preset.mode &&
                        (editingProgram.applyButtonText || '') === preset.text
                          ? 'bg-indigo-950 text-white border-indigo-950'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Notice / Helper Message (Shown if Coming Soon or Closed)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={editingProgram.applicationStatusNote || ''}
                    onChange={e => setEditingProgram({ ...editingProgram, applicationStatusNote: e.target.value })}
                    placeholder="e.g. Next cohort applications open November 15, 2026."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingProgram.featured || false}
                    onChange={e => setEditingProgram({ ...editingProgram, featured: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-950"
                  />
                  <span className="font-semibold text-slate-800">Featured Flagship Program</span>
                </label>

                <div className="flex items-center gap-2">
                  <label className="font-semibold text-slate-800">Visibility Status:</label>
                  <select
                    value={editingProgram.status || 'Published'}
                    onChange={e =>
                      setEditingProgram({
                        ...editingProgram,
                        status: e.target.value as 'Published' | 'Draft' | 'Archived'
                      })
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
                  >
                    <option value="Published">Published (Live)</option>
                    <option value="Draft">Draft (Draft Center)</option>
                    <option value="Archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-indigo-950 text-white rounded-xl font-bold hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Form Designer Modal */}
      {designingProgram && (
        <ProgramFormDesignerModal
          program={designingProgram}
          onClose={() => setDesigningProgram(null)}
          onSaved={refreshData}
        />
      )}

      {/* Program Registrations Roster Modal */}
      {(viewingRegistrationsProgram || showAllRegistrationsModal) && (
        <ProgramRegistrationsModal
          program={viewingRegistrationsProgram}
          onClose={() => {
            setViewingRegistrationsProgram(null);
            setShowAllRegistrationsModal(false);
          }}
        />
      )}
    </div>
  );
};
