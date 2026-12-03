import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  HeartHandshake,
  ShieldAlert,
  Users,
  Video,
  MessageSquareWarning,
  CheckCircle2,
  Headphones,
  Mail
} from 'lucide-react';
import { LegalNavStrip } from './LegalNavStrip.tsx';

export const SafeguardingPage: React.FC = () => {
  const { setActivePage, settings } = useApp();
  const orgName = settings?.organizationName || 'NexGen Women Empowerment & Youth Leadership Council';
  const contactEmail = settings?.contactEmail || 'contact@nexgencouncil.org';
  const canonicalOrigin =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'nexgencouncil.bond' ||
      window.location.hostname === 'www.nexgencouncil.bond')
      ? 'https://nexgencouncil.bond'
      : typeof window !== 'undefined'
        ? window.location.origin
        : 'https://nexgencouncil.bond';

  useDocumentSEO({
    title: 'Safeguarding, Women & Youth Protection Policy | NexGen Council',
    description:
      'Safeguarding charter, code of conduct, online meeting safety, and confidential reporting protocols protecting women, youth, and beneficiaries across NexGen Council programs.',
    canonicalPath: '/safeguarding',
    ogType: 'website',
    ogImage: '/banner.png',
    ogImageAlt: 'NexGen Council Safeguarding and Code of Conduct',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalOrigin}/safeguarding#webpage`,
        url: `${canonicalOrigin}/safeguarding`,
        name: 'Safeguarding, Women & Youth Protection Policy | NexGen Council',
        description:
          'Official Safeguarding, Child & Women Protection Policy, and ethical Code of Conduct for staff, volunteers, fellows, and partners.',
        inLanguage: 'en',
        isPartOf: { '@id': `${canonicalOrigin}/#website` },
        about: { '@id': `${canonicalOrigin}/#organization` }
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalOrigin}/` },
          { '@type': 'ListItem', position: 2, name: 'Safeguarding Policy', item: `${canonicalOrigin}/safeguarding` }
        ]
      }
    ]
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
            <HeartHandshake className="w-3.5 h-3.5 text-rose-700" />
            <span>Zero-Tolerance Safety &amp; Dignity Charter</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-slate-900 tracking-tight">
            Safeguarding &amp; Code of Conduct
          </h1>

          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Our binding institutional commitment at <strong>{orgName}</strong> to protect women, youth scholars, children, and community members from harm, harassment, or exploitation in every physical and digital space.
          </p>

          <p className="text-xs text-slate-400 font-mono">
            Effective Date: January 1, 2026 · Mandatory for All Staff, Volunteers &amp; Members
          </p>
        </div>

        <LegalNavStrip activeLegalPage="safeguarding" />

        {/* Section 1: Core Safeguarding Principles */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0 border border-rose-100">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 block">
                Protection Mandate
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                1. Zero-Tolerance Safeguarding Standard
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              Every individual participating in NexGen Council initiatives has the unconditional right to safety, dignity, and respect regardless of gender, age, ethnicity, religion, socio-economic status, or ability. NexGen enforces strict zero tolerance toward:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Sexual harassment, gender-based intimidation, coercion, or unwelcome advances in person or online.</li>
              <li>Abuse, neglect, exploitation, or inappropriate contact involving minors or youth fellows.</li>
              <li>Abuse of organizational authority, mentorship leverage, or community resources for personal gain.</li>
              <li>Bullying, hate speech, doxxing, or unauthorized sharing of confidential participant records or photos.</li>
            </ul>
          </div>
        </section>

        {/* Section 2: Digital Safety & Community Spaces */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-800 flex items-center justify-center shrink-0 border border-indigo-100">
              <Video className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block">
                Online &amp; Field Protocols
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                2. Digital Meeting, Community &amp; Media Safety
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {[
              {
                title: 'Moderated Video Rooms',
                desc: 'Council video sessions implement host waiting lobbies, delegate registration passes, room locking, and moderator removal controls.'
              },
              {
                title: 'Gender-Safe Community Channels',
                desc: 'Dedicated WhatsApp onboarding channels and mentorship circles are actively moderated against unsolicited direct messaging or spam.'
              },
              {
                title: 'Informed Visual Consent',
                desc: 'Event photography and field stories prioritize participant dignity; no individual in a vulnerable circumstance is photographed without consent.'
              },
              {
                title: 'Credential & Role Boundaries',
                desc: 'Ambassadors and volunteers may only represent NexGen within their formally issued appointment scope and tenure.'
              }
            ].map(item => (
              <div key={item.title} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <span>{item.title}</span>
                </h3>
                <p className="text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: Behavioral Code of Conduct */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0 border border-amber-100">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block">
                Member &amp; Volunteer Standards
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                3. Mandatory Behavioral Commitments
              </h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Upon submitting a volunteer, fellowship, or membership application, every participant pledges to act with honesty, cultural sensitivity, and accountability. Violations may result in immediate suspension, revocation of digital Member IDs and Appointment Letters, and permanent disbarment from Council programs.
          </p>
        </section>

        {/* Section 4: Confidential Reporting & Whistleblowing */}
        <section className="bg-slate-900 text-white rounded-3xl p-6 sm:p-10 shadow-lg space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-500/20 text-rose-300 flex items-center justify-center shrink-0 border border-rose-400/30">
              <MessageSquareWarning className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-white">
                4. Confidential Safeguarding &amp; Whistleblower Reporting
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                If you witness or experience any safeguarding concern, misconduct, or impersonation, report it immediately. All disclosures are reviewed confidentially by Executive Secretariat leadership without retaliation.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-white/10">
            <div className="text-xs text-slate-300">
              Direct Safeguarding Desk: <span className="font-mono text-amber-300">{contactEmail}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('nexgen:open-support', { detail: { mode: 'ticket' } }))
                }
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Report Urgent Concern</span>
              </button>
              <button
                type="button"
                onClick={() => setActivePage('contact')}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Contact Secretariat</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
