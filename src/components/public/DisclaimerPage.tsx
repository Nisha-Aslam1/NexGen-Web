import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Scale,
  BadgeCheck,
  FileWarning,
  Globe2,
  ShieldCheck,
  Search
} from 'lucide-react';
import { LegalNavStrip } from './LegalNavStrip.tsx';

export const DisclaimerPage: React.FC = () => {
  const { setActivePage, settings } = useApp();
  const orgName = settings?.organizationName || 'NexGen Women Empowerment & Youth Leadership Council';
  const canonicalOrigin =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'nexgencouncil.bond' ||
      window.location.hostname === 'www.nexgencouncil.bond')
      ? 'https://nexgencouncil.bond'
      : typeof window !== 'undefined'
        ? window.location.origin
        : 'https://nexgencouncil.bond';

  useDocumentSEO({
    title: 'Verification Policy & Legal Disclaimer | NexGen Council',
    description:
      'Official credential verification standards, civil charter status, non-partisan disclaimer, and external links notice for NexGen Women Empowerment & Youth Leadership Council.',
    canonicalPath: '/disclaimer',
    ogType: 'website',
    ogImage: '/banner.png',
    ogImageAlt: 'NexGen Council Verification Policy and Legal Disclaimer',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalOrigin}/disclaimer#webpage`,
        url: `${canonicalOrigin}/disclaimer`,
        name: 'Verification Policy & Legal Disclaimer | NexGen Council',
        description:
          'Legal disclaimer, official credential authenticity rules, and civil society governance statement for NexGen Council.',
        inLanguage: 'en',
        isPartOf: { '@id': `${canonicalOrigin}/#website` },
        about: { '@id': `${canonicalOrigin}/#organization` }
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalOrigin}/` },
          { '@type': 'ListItem', position: 2, name: 'Verification & Disclaimer', item: `${canonicalOrigin}/disclaimer` }
        ]
      }
    ]
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-200/70 border border-slate-300 text-slate-900 text-xs font-semibold">
            <Scale className="w-3.5 h-3.5 text-indigo-900" />
            <span>Institutional Charter &amp; Credential Authenticity</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-slate-900 tracking-tight">
            Verification &amp; Legal Disclaimer
          </h1>

          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Governing public disclosures, credential authentication rules, and non-partisan organizational boundaries for <strong>{orgName}</strong>.
          </p>

          <p className="text-xs text-slate-400 font-mono">
            Effective Date: January 1, 2026 · Civil Society Charter Record
          </p>
        </div>

        <LegalNavStrip activeLegalPage="disclaimer" />

        {/* Section 1: Credential & Certificate Verification */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0 border border-emerald-100">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                Anti-Forgery Standard
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                1. Authenticity of Certificates, ID Cards &amp; Appointment Letters
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              Only Digital Member ID Cards, Appointment Letters, and Event Certificates that validate as <strong>ACTIVE</strong> through our official Secretariat verification portal (<button type="button" onClick={() => setActivePage('track')} className="text-indigo-900 underline font-semibold cursor-pointer">/track</button>) or authentic QR links are recognized as valid documents of {orgName}.
            </p>
            <p>
              Any altered, expired, revoked, or unrecorded document is legally invalid. Employers, universities, and civic partners are strongly encouraged to verify presented credentials directly online before accepting them.
            </p>
          </div>
        </section>

        {/* Section 2: Non-Partisan & Educational Scope */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-900 flex items-center justify-center shrink-0 border border-indigo-100">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block">
                Charter Boundaries
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                2. Civil Society Status &amp; Non-Partisan Policy
              </h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {orgName} operates strictly as an independent, non-partisan, civil society empowerment and youth leadership council. Participation in our fellowships, workshops, or policy dialogues does not imply political endorsement, government affiliation, or formal university academic credit unless explicitly co-certified in writing by a partnering accredited institution.
          </p>
        </section>

        {/* Section 3: Informational Content & External Links */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0 border border-amber-100">
              <FileWarning className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block">
                Limitation of Liability
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                3. General Information &amp; External Websites
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              Educational materials, policy dispatches, AI Concierge responses, and workshop resources provided on this website are for general civic education and community guidance only and do not constitute formal legal, financial, or medical advice.
            </p>
            <p className="flex items-start gap-2">
              <Globe2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>
                Our website may link to partner organizations, external learning portals, or social media platforms. {orgName} does not control and is not responsible for the privacy practices or content of external third-party domains.
              </span>
            </p>
          </div>
        </section>

        <div className="p-6 rounded-3xl bg-slate-900 text-white flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <p className="font-serif font-bold text-base text-white">Verify a NexGen Document or Application</p>
            <p className="text-xs text-slate-300 mt-0.5">
              Use our instant public lookup to confirm Certificate IDs, Member IDs, or Appointment Letters.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('track')}
            className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Open Verification Portal</span>
          </button>
        </div>
      </div>
    </div>
  );
};
