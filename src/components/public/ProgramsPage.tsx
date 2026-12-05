import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Award,
  Search,
  Filter,
  CheckCircle2,
  Calendar,
  Clock,
  ArrowRight,
  BookOpen,
  Sparkles,
  Lock
} from 'lucide-react';
import { Program } from '../../types.ts';
import { NotFoundPage } from './NotFoundPage.tsx';
import {
  buildAutoImageAlt,
  buildAutoImageCaption,
  buildImageObjectSchema,
  resolvePublicImageUrl
} from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';
import { FormattedText } from '../shared/FormattedText.tsx';
import { ProgramApplicationModal } from './ProgramApplicationModal.tsx';
import { getProgramApplicationAvailability } from '../../lib/programFormDefaults.ts';

export const ProgramsPage: React.FC = () => {
  const { programs, setActivePage, selectedProgramSlug, isLoadingPublicData } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeModalProgram, setActiveModalProgram] = useState<Program | null>(null);
  const [applyingProgram, setApplyingProgram] = useState<Program | null>(null);

  const matchedProgram = selectedProgramSlug
    ? programs.find(
        p =>
          p.status === 'Published' &&
          ((p.slug && p.slug.toLowerCase() === selectedProgramSlug.toLowerCase()) ||
            p.id.toLowerCase() === selectedProgramSlug.toLowerCase())
      ) || null
    : null;

  const effectiveProgram = activeModalProgram || matchedProgram;

  // Sync selectedProgramSlug from URL
  useEffect(() => {
    if (selectedProgramSlug) {
      if (matchedProgram) {
        setActiveModalProgram(matchedProgram);
        try {
          const pending = sessionStorage.getItem('nexgen_focus_program_registration');
          const isDirectFormUrl =
            typeof window !== 'undefined' &&
            (window.location.pathname.endsWith('/form') ||
              window.location.pathname.endsWith('/register') ||
              window.location.search.includes('form') ||
              window.location.search.includes('register'));

          if (
            (pending && (pending === matchedProgram.id || pending === matchedProgram.slug)) ||
            isDirectFormUrl
          ) {
            sessionStorage.removeItem('nexgen_focus_program_registration');
            setApplyingProgram(matchedProgram);
          }
        } catch {}
      }
    } else {
      setActiveModalProgram(null);
    }
  }, [selectedProgramSlug, matchedProgram]);

  const isNotFoundSlug = Boolean(selectedProgramSlug && !isLoadingPublicData && !matchedProgram);
  const shouldSkipSeo = Boolean(selectedProgramSlug && (isLoadingPublicData || !matchedProgram));

  const rawEffectiveProgImg = (effectiveProgram?.coverImage || '').trim();
  const normalizedEffectiveProgImg = rawEffectiveProgImg
    ? rawEffectiveProgImg.startsWith('uploads/')
      ? `/${rawEffectiveProgImg}`
      : rawEffectiveProgImg
    : '';
  const effectiveProgramImageUrl =
    effectiveProgram && normalizedEffectiveProgImg
      ? resolvePublicImageUrl(normalizedEffectiveProgImg, window.location.origin, {
          allowDataUrl: true
        }) || ''
      : '';
  const hasEffectiveProgramImage = Boolean(effectiveProgram && effectiveProgramImageUrl);
  const effectiveProgramAlt =
    effectiveProgram && hasEffectiveProgramImage
      ? buildAutoImageAlt({
          type: 'program',
          customAlt: effectiveProgram.imageAlt,
          title: effectiveProgram.title,
          category: effectiveProgram.category
        })
      : 'Empowerment & Leadership Programs — NexGen Council';

  const isDirectProgramFormRoute =
    typeof window !== 'undefined' && /\/(form|register)$/i.test(window.location.pathname.replace(/\/+$/, ''));

  useDocumentSEO({
    skip: shouldSkipSeo,
    title: effectiveProgram
      ? isDirectProgramFormRoute
        ? `Apply: ${effectiveProgram.title} | NexGen Council`
        : `${effectiveProgram.title} | Leadership Programs | NexGen Council`
      : 'Empowerment & Leadership Programs | NexGen Council',
    description: effectiveProgram
      ? effectiveProgram.shortDescription
      : 'Browse active youth civic fellowships, women leadership cohorts, and skills accelerator programs designed to foster grassroots change.',
    canonicalPath: effectiveProgram
      ? `/programs/${effectiveProgram.slug || effectiveProgram.id}${isDirectProgramFormRoute ? '/form' : ''}`
      : '/programs',
    ogType: 'website',
    ogImage: effectiveProgram ? effectiveProgramImageUrl : '/logo.png',
    ogImageAlt: effectiveProgram ? (hasEffectiveProgramImage ? effectiveProgramAlt : '') : effectiveProgramAlt,
    jsonLd: effectiveProgram
      ? {
          '@context': 'https://schema.org',
          '@type': 'EducationalOccupationalProgram',
          name: effectiveProgram.title,
          description: effectiveProgram.shortDescription,
          ...(hasEffectiveProgramImage
            ? {
                image: buildImageObjectSchema({
                  url: effectiveProgramImageUrl,
                  alt: effectiveProgramAlt,
                  name: effectiveProgram.title,
                  caption: buildAutoImageCaption({
                    type: 'program',
                    customAlt: effectiveProgram.imageAlt,
                    title: effectiveProgram.title,
                    category: effectiveProgram.category,
                    summary: effectiveProgram.shortDescription
                  }),
                  pageUrl: `${window.location.origin}/programs/${effectiveProgram.slug || effectiveProgram.id}`,
                  representativeOfPage: true
                })
              }
            : {}),
          provider: {
            '@type': 'NGO',
            name: 'NexGen Council',
            url: window.location.origin
          },
          timeToComplete: effectiveProgram.startDate ? 'P3M' : 'P1M'
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'NexGen Leadership & Empowerment Programs',
          itemListElement: programs
            .filter(p => p.status === 'Published')
            .map((p, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: p.title,
              url: `${window.location.origin}/programs/${p.slug || p.id}`
            }))
        }
  });

  if (isNotFoundSlug) {
    return <NotFoundPage />;
  }

  const categories = ['All', 'Leadership', 'Technology', 'Community', 'Advocacy'];

  const filteredPrograms = programs.filter(p => {
    if (p.status !== 'Published') return false;
    const matchesCat = selectedCategory === 'All' || p.category === selectedCategory;
    const matchesSearch =
      p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.shortDescription.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const closeProgramDetail = () => {
    setActiveModalProgram(null);
    setActivePage('programs', null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (effectiveProgram) {
    const rawDetailCover = (effectiveProgram.coverImage || '').trim();
    const detailCover = rawDetailCover
      ? rawDetailCover.startsWith('uploads/')
        ? `/${rawDetailCover}`
        : rawDetailCover
      : null;

    return (
      <div className="pb-20">
        <section className="bg-slate-900 text-white py-12 border-b border-slate-800">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <button
              type="button"
              onClick={closeProgramDetail}
              className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>← Back to All Programs</span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-block px-3 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-semibold uppercase tracking-wider">
                {effectiveProgram.category}
              </span>
              {effectiveProgram.featured && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[11px] font-bold uppercase tracking-wider">
                  <Sparkles className="w-3 h-3" /> Flagship
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-4xl font-serif font-bold text-white leading-tight text-balance">
              {effectiveProgram.title}
            </h1>
            <p className="text-xs text-slate-300">
              Cohort Duration: {effectiveProgram.startDate || 'Quarterly Session'} to {effectiveProgram.endDate || 'Ongoing'}
            </p>
          </div>
        </section>

        <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
          {detailCover && (
            <figure itemScope itemType="https://schema.org/ImageObject" className="w-full">
              <meta itemProp="name" content={effectiveProgram.title} />
              <div className="rounded-2xl overflow-hidden bg-slate-100 flex items-center justify-center shadow-md">
                <img
                  itemProp="contentUrl"
                  src={detailCover}
                  alt={buildAutoImageAlt({
                    type: 'program',
                    customAlt: effectiveProgram.imageAlt,
                    title: effectiveProgram.title,
                    category: effectiveProgram.category
                  })}
                  title={`${effectiveProgram.title} — NexGen Council`}
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const container = e.currentTarget.closest('figure');
                    if (container) container.style.display = 'none';
                  }}
                  className="w-full h-auto block object-contain"
                />
              </div>
              <figcaption itemProp="caption" className="text-xs font-serif italic text-slate-500 mt-2">
                {effectiveProgram.title} — {effectiveProgram.category} Program | NexGen Council
              </figcaption>
            </figure>
          )}

          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
            <p className="text-sm sm:text-base text-slate-800 font-medium leading-relaxed">
              {effectiveProgram.shortDescription}
            </p>

            <div className="text-sm text-slate-700 leading-relaxed space-y-4 border-t border-slate-100 pt-5">
              <div className="prose prose-slate max-w-none">
                <FormattedText content={effectiveProgram.fullDescription} />
              </div>

              {effectiveProgram.curriculumHighlights && effectiveProgram.curriculumHighlights.length > 0 && (
                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 mt-4">
                  <h2 className="font-semibold text-xs text-slate-900 uppercase tracking-wider mb-3">
                    Curriculum Highlights &amp; Modules
                  </h2>
                  <ul className="space-y-2 text-xs text-slate-600">
                    {effectiveProgram.curriculumHighlights.map((hl, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-900 shrink-0 mt-0.5" />
                        <span>{hl}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {(() => {
              const avail = getProgramApplicationAvailability(effectiveProgram);
              return (
                <>
                  {!avail.isOpen && avail.note && (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
                        avail.isComingSoon
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      {avail.isComingSoon ? (
                        <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <span>{avail.note}</span>
                    </div>
                  )}

                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={closeProgramDetail}
                      className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      ← Back to Programs
                    </button>
                    {avail.isComingSoon ? (
                      <span
                        title={avail.note}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold select-none"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        <span>{avail.detailButtonLabel}</span>
                      </span>
                    ) : avail.isClosed ? (
                      <span
                        title={avail.note}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-slate-100 text-slate-500 border border-slate-200 rounded-xl text-xs font-semibold select-none"
                      >
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{avail.detailButtonLabel}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setApplyingProgram(effectiveProgram)}
                        className="px-5 py-2.5 bg-indigo-950 text-white rounded-xl text-xs font-semibold hover:bg-indigo-900 transition-colors shadow-md cursor-pointer"
                      >
                        {avail.detailButtonLabel}
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </article>

        {applyingProgram && (
          <ProgramApplicationModal
            program={applyingProgram}
            onClose={() => setApplyingProgram(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-12 pb-20">
      {/* Page Header */}
      <section className="bg-slate-900 text-white py-16 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-amber-300 text-xs font-semibold uppercase tracking-wider">
            <Award className="w-3.5 h-3.5 text-amber-400" /> Academic &amp; Civic Initiatives
          </span>
          <h1 className="text-3xl sm:text-5xl font-serif font-bold tracking-tight">
            Programs &amp; Leadership Cohorts
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-2xl mx-auto">
            Discover our tailored curriculum tracks designed to cultivate executive leadership, digital proficiency, and community advocacy skills.
          </p>
        </div>
      </section>

      {/* Filters & Search */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Categories */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-indigo-950 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search programs..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
          </div>
        </div>
      </section>

      {/* Programs Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {filteredPrograms.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 p-8">
            <BookOpen className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-lg font-serif font-bold text-slate-800">No programs match your search</h3>
            <p className="text-xs text-slate-500 mt-1">Try selecting a different category or adjusting search keywords.</p>
          </div>
        ) : (
          <MasonryGrid
            items={filteredPrograms}
            getKey={prg => prg.id}
            gapClass="gap-8"
            estimateWeight={prg => (prg.coverImage ? 2.1 : 1)}
            renderItem={prg => {
              const rawImg = (prg.coverImage || '').trim();
              const prgCover = rawImg ? (rawImg.startsWith('uploads/') ? `/${rawImg}` : rawImg) : null;
              return (
              <article className="bg-white rounded-3xl overflow-hidden border border-slate-200 shadow-xs hover:shadow-xl transition-all duration-300 flex flex-col group">
                {prgCover ? (
                  <figure
                    itemScope
                    itemType="https://schema.org/ImageObject"
                    className="relative w-full overflow-hidden bg-slate-100 flex items-center justify-center m-0"
                  >
                    <meta itemProp="name" content={prg.title} />
                    <img
                      itemProp="contentUrl"
                      src={prgCover}
                      alt={buildAutoImageAlt({
                        type: 'program',
                        customAlt: prg.imageAlt,
                        title: prg.title,
                        category: prg.category
                      })}
                      title={`${prg.title} — NexGen Council`}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const container = e.currentTarget.closest('figure');
                        if (container) container.style.display = 'none';
                      }}
                      className="w-full h-auto block object-contain group-hover:scale-[1.02] transition-transform duration-500"
                    />
                    <span className="absolute top-4 left-4 px-3 py-1 bg-white/90 backdrop-blur-md rounded-full text-[11px] font-bold text-indigo-950 uppercase tracking-wider shadow-sm">
                      {prg.category}
                    </span>
                    {prg.featured && (
                      <span className="absolute top-4 right-4 px-2.5 py-0.5 bg-amber-400 text-slate-950 font-bold rounded-full text-[10px] uppercase tracking-wider flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Flagship
                      </span>
                    )}
                    <figcaption itemProp="caption" className="sr-only">
                      {prg.title} — {prg.category} | NexGen Council
                    </figcaption>
                  </figure>
                ) : (
                  <div className="px-6 pt-5 flex items-center justify-between gap-2">
                    <span className="px-3 py-1 bg-indigo-50 rounded-full text-[11px] font-bold text-indigo-950 uppercase tracking-wider">
                      {prg.category}
                    </span>
                    {prg.featured && (
                      <span className="px-2.5 py-0.5 bg-amber-400 text-slate-950 font-bold rounded-full text-[10px] uppercase tracking-wider flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Flagship
                      </span>
                    )}
                  </div>
                )}

                <div className="p-6 flex flex-col space-y-4">
                  <div className="space-y-2">
                    <h3 className="font-serif font-bold text-lg text-slate-900 group-hover:text-indigo-950 transition-colors">
                      {prg.title}
                    </h3>
                    <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed whitespace-pre-line break-words">
                      {prg.shortDescription}
                    </p>
                  </div>

                  <div className="space-y-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5 text-indigo-900" />
                      <span>{prg.startDate || 'Rolling intake'} - {prg.endDate || 'Ongoing'}</span>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2">
                    <button
                      onClick={() => {
                        setActiveModalProgram(prg);
                        setActivePage('programs', prg.slug || prg.id);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="text-xs font-semibold text-indigo-950 hover:underline cursor-pointer"
                    >
                      Curriculum &amp; Details →
                    </button>
                    {(() => {
                      const avail = getProgramApplicationAvailability(prg);
                      if (avail.isComingSoon) {
                        return (
                          <span
                            title={avail.note}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold select-none"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>{avail.buttonLabel}</span>
                          </span>
                        );
                      }
                      if (avail.isClosed) {
                        return (
                          <span
                            title={avail.note}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 text-slate-500 border border-slate-200 rounded-xl text-xs font-semibold select-none"
                          >
                            <Lock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{avail.buttonLabel}</span>
                          </span>
                        );
                      }
                      return (
                        <button
                          onClick={() => setApplyingProgram(prg)}
                          className="px-3.5 py-2 bg-indigo-950 text-white rounded-xl text-xs font-semibold hover:bg-indigo-900 transition-colors cursor-pointer shadow-xs"
                        >
                          {avail.buttonLabel}
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </article>
              );
            }}
          />
        )}
      </section>

      {applyingProgram && (
        <ProgramApplicationModal
          program={applyingProgram}
          onClose={() => setApplyingProgram(null)}
        />
      )}
    </div>
  );
};
