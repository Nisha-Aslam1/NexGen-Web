import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Lock,
  Database,
  ShieldCheck,
  UserCheck,
  Clock,
  Users,
  Mail,
  CheckCircle2,
  EyeOff
} from 'lucide-react';
import { LegalNavStrip } from './LegalNavStrip.tsx';

export const PrivacyPolicyPage: React.FC = () => {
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
    title: 'Privacy Policy & Data Protection | NexGen Council',
    description:
      'Learn how NexGen Women Empowerment & Youth Leadership Council collects, protects, uses, and safeguards personal information of volunteers, members, donors, and program participants.',
    canonicalPath: '/privacy',
    ogType: 'website',
    ogImage: '/banner.png',
    ogImageAlt: 'NexGen Council Privacy Policy and Data Protection Charter',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalOrigin}/privacy#webpage`,
        url: `${canonicalOrigin}/privacy`,
        name: 'Privacy Policy & Data Protection | NexGen Council',
        description:
          'Official Privacy Policy governing personal data collection, verification credentials, support communications, and donor privacy at NexGen Council.',
        inLanguage: 'en',
        isPartOf: { '@id': `${canonicalOrigin}/#website` },
        about: { '@id': `${canonicalOrigin}/#organization` }
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalOrigin}/` },
          { '@type': 'ListItem', position: 2, name: 'Privacy Policy', item: `${canonicalOrigin}/privacy` }
        ]
      }
    ]
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header */}
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-950/5 border border-indigo-900/15 text-indigo-950 text-xs font-semibold">
            <Lock className="w-3.5 h-3.5 text-indigo-800" />
            <span>Data Protection &amp; Member Confidentiality</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-slate-900 tracking-tight">
            Privacy Policy
          </h1>

          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
            How <strong>{orgName}</strong> responsibly collects, uses, secures, and respects the personal information of volunteers, council members, donors, and community participants.
          </p>

          <p className="text-xs text-slate-400 font-mono">
            Effective Date: January 1, 2026 · Last Reviewed: December 2026
          </p>
        </div>

        <LegalNavStrip activeLegalPage="privacy" />

        {/* Section 1: Information We Collect */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-900 flex items-center justify-center shrink-0 border border-indigo-100">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block">
                Scope of Collection
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                1. Information We Collect
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              We only collect information necessary to administer leadership cohorts, civic events, volunteer placements, membership credentials, and charitable operations:
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Volunteer &amp; Membership Applications:</strong> Full name, email address, WhatsApp/phone number, city/region, educational or institutional affiliation, skills, availability, emergency contact information, and optional portrait photographs for official digital ID cards.
              </li>
              <li>
                <strong>Program &amp; Event Registrations:</strong> Name, contact details, organization, attendance duration in virtual meetings (when linked to accredited certificates), and form responses submitted during registration.
              </li>
              <li>
                <strong>Donations &amp; Fee Payments:</strong> Payer name, email, phone, payment channel (e.g., Easypaisa, JazzCash, Raast), transaction ID (TID), and optional payment receipt screenshots solely to verify payments and issue official receipts.
              </li>
              <li>
                <strong>Support Desk &amp; Communications:</strong> Messages submitted via the Contact page, Helpdesk Tickets, or Live Support Chat, including name, WhatsApp/email, and inquiry history.
              </li>
              <li>
                <strong>Technical Telemetry:</strong> Non-invasive session tokens, browser/device classification for aggregate traffic analytics, and security rate-limiting logs.
              </li>
            </ul>
          </div>
        </section>

        {/* Section 2: How We Use Information */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0 border border-emerald-100">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                Purpose &amp; Lawful Basis
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                2. How We Use Your Data
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {[
              {
                title: 'Onboarding & Credentials',
                desc: 'Reviewing applications, issuing verified Digital Member ID Cards, Appointment Letters, and QR-verifiable event certificates.'
              },
              {
                title: 'Program & Event Delivery',
                desc: 'Assigning leadership cohorts, managing seminar seating/waitlists, confirming attendance eligibility, and sending session updates.'
              },
              {
                title: 'Financial Accountability',
                desc: 'Matching payment alerts and Transaction IDs (TIDs) to invoices, verifying membership fees, and sending transparent donation receipts.'
              },
              {
                title: 'Participant Safety & Support',
                desc: 'Responding to helpdesk inquiries, safeguarding emergency contacts, and preventing fraudulent credential claims.'
              }
            ].map(item => (
              <div key={item.title} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{item.title}</span>
                </h3>
                <p className="text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: Strict Zero-Sale & Disclosure Rules */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center shrink-0 border border-amber-100">
              <EyeOff className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block">
                Non-Commercial Pledge
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                3. Data Sharing &amp; Zero-Sale Commitment
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              <strong>We never sell, rent, trade, or monetize</strong> the personal data or donor lists of our volunteers, members, donors, or beneficiaries under any circumstances.
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Internal Role-Based Access:</strong> Access to administrative records is strictly scoped to authorized Secretariat officers (e.g., Volunteer Managers, Event Coordinators) protected by two-factor authentication and activity audit logs.
              </li>
              <li>
                <strong>Public Verification Portal:</strong> Only essential credential verification fields (such as active/revoked status, name, designation, and issuance reference) are returned when a user or partner enters a valid Reference Code or scans an official QR code on <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[11px]">/track</code>. Private email addresses, residential addresses, and phone numbers are never publicly exposed on verification lookups.
              </li>
              <li>
                <strong>Essential Service Providers:</strong> Transactional email delivery and secure database hosting are used solely to operate Council infrastructure under confidentiality safeguards.
              </li>
            </ul>
          </div>
        </section>

        {/* Section 4: Data Security & Retention */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 border border-slate-200">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
                Storage Lifecycles
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                4. Security Safeguards &amp; Data Retention
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Credential &amp; Verification Integrity:</strong> Official Member ID photos are locked once issued to prevent unauthorized alteration; certificate verification records remain active for lifelong academic and civic verification unless revoked.
              </li>
              <li>
                <strong>Transient Live Support Logs:</strong> Live support &amp; AI guide chat sessions automatically expire after 7 days unless escalated into a formal Helpdesk Ticket.
              </li>
              <li>
                <strong>Youth &amp; Minor Protection:</strong> In programs serving youth under 18, we collect only minimal cohort coordination details and require responsible guardian/emergency contact disclosures in alignment with our Safeguarding Policy.
              </li>
            </ul>
          </div>
        </section>

        {/* Section 5: Your Rights & Contact */}
        <section className="bg-indigo-950 text-white rounded-3xl p-6 sm:p-10 shadow-lg space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/10 text-amber-300 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-white">
                5. Your Privacy Rights &amp; Data Requests
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 leading-relaxed">
                You may request access to, correction of, or deletion of your personal profile records (subject to statutory financial audit and credential verification retention obligations) at any time.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-white/10">
            <div className="text-xs text-slate-300">
              Data Protection Desk: <span className="font-mono text-amber-300">{contactEmail}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActivePage('contact')}
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Submit Privacy Request</span>
              </button>
              <button
                type="button"
                onClick={() => setActivePage('home')}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs cursor-pointer transition-colors"
              >
                Return Home
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
