import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Receipt,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Mail,
  HeartHandshake
} from 'lucide-react';
import { LegalNavStrip } from './LegalNavStrip.tsx';

export const DonationPolicyPage: React.FC = () => {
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
    title: 'Donation, Membership Fee & Refund Policy | NexGen Council',
    description:
      'Transparent financial guidelines, verified Easypaisa/JazzCash/Raast channels, receipt verification, and refund procedures for donations and membership fees at NexGen Council.',
    canonicalPath: '/donation-policy',
    ogType: 'website',
    ogImage: '/banner.png',
    ogImageAlt: 'NexGen Council Donation and Refund Policy',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalOrigin}/donation-policy#webpage`,
        url: `${canonicalOrigin}/donation-policy`,
        name: 'Donation, Membership Fee & Refund Policy | NexGen Council',
        description:
          'Official financial accountability, verified payment channels, receipt verification, and refund policy for charitable contributions and membership fees.',
        inLanguage: 'en',
        isPartOf: { '@id': `${canonicalOrigin}/#website` },
        about: { '@id': `${canonicalOrigin}/#organization` }
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalOrigin}/` },
          { '@type': 'ListItem', position: 2, name: 'Donation & Refund Policy', item: `${canonicalOrigin}/donation-policy` }
        ]
      }
    ]
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
            <Receipt className="w-3.5 h-3.5 text-emerald-700" />
            <span>Financial Transparency &amp; Donor Trust</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-slate-900 tracking-tight">
            Donation &amp; Refund Policy
          </h1>

          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
            Clear standards governing voluntary charitable contributions, membership administration fees, official payment verification, and refund requests at <strong>{orgName}</strong>.
          </p>

          <p className="text-xs text-slate-400 font-mono">
            Effective Date: January 1, 2026 · Last Reviewed: December 2026
          </p>
        </div>

        <LegalNavStrip activeLegalPage="donation-policy" />

        {/* Section 1: Use of Funds & Verified Channels */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0 border border-emerald-100">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                Stewardship &amp; Official Accounts
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                1. Charitable Allocation &amp; Official Payment Channels
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              Contributions received through our portal directly fund women leadership cohorts, youth civic workshops, educational stipends, grassroots micro-grants, and community health outreach camps.
            </p>
            <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <strong>Fraud Prevention Warning:</strong> Only contribute through official merchant channels listed on our <button type="button" onClick={() => setActivePage('donate')} className="underline font-bold cursor-pointer">/donate</button>{settings?.membershipPortalEnabled !== false ? <> and <button type="button" onClick={() => setActivePage('membership')} className="underline font-bold cursor-pointer">/membership</button> pages</> : <> page</>} (verified Easypaisa, JazzCash, or Raast Merchant Till accounts). No individual volunteer or ambassador is authorized to solicit funds into undisclosed personal wallets.
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Verification & Receipts */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-900 flex items-center justify-center shrink-0 border border-indigo-100">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block">
                Audit Trail &amp; Confirmation
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                2. Transaction Verification &amp; Official Receipts
              </h2>
            </div>
          </div>

          <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
            <li>
              Every submitted donation or membership fee receives an official Invoice/Reference Number and is matched against our payment confirmation feed using its unique <strong>Transaction ID (TID)</strong>.
            </li>
            <li>
              Once verified, digital receipts are issued to the payer&apos;s email address and logged in our Secretariat ledger.
            </li>
            <li>
              If a donor elects to support a specific cause that reaches full capacity or concludes, NexGen reserves the discretion to reallocate surplus funds to an equivalent Women Empowerment or Youth Education program.
            </li>
          </ul>
        </section>

        {/* Section 3: Refund Policy */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 border border-slate-200">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
                Corrections &amp; Exceptions
              </span>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
                3. Donation &amp; Fee Refund Policy
              </h2>
            </div>
          </div>

          <div className="text-xs sm:text-sm text-slate-600 space-y-3 leading-relaxed">
            <p>
              Because charitable donations are immediately earmarked for active community operations, voluntary donations are generally <strong>non-refundable</strong> once verified. However, we uphold fair and transparent exception handling within <strong>7 calendar days</strong> of the transaction under the following conditions:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
              {[
                {
                  title: 'Duplicate Transfer',
                  desc: 'Accidental double transfer caused by mobile banking latency or repeated submission.'
                },
                {
                  title: 'Amount Input Error',
                  desc: 'Typographical error resulting in an unintended excess amount transferred.'
                },
                {
                  title: 'Unauthorized Transaction',
                  desc: 'Demonstrated unauthorized payment reported promptly with supporting bank/TID proof.'
                }
              ].map(card => (
                <div key={card.title} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{card.title}</span>
                  </h3>
                  <p className="text-slate-600 leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500 pt-1">
              Membership registration processing fees cover administrative vetting and credential verification; approved refunds are returned to the original sending account after TID verification within 5–10 business days.
            </p>
          </div>
        </section>

        {/* Contact CTA */}
        <div className="p-6 rounded-3xl bg-indigo-950 text-white flex flex-col sm:flex-row items-center justify-between gap-4 shadow-lg">
          <div className="space-y-1 text-center sm:text-left">
            <h3 className="font-serif font-bold text-base text-white">Billing, Receipt or Refund Desk</h3>
            <p className="text-xs text-slate-300">
              Email <span className="font-mono text-amber-300">{contactEmail}</span> with your Invoice ID &amp; Transaction ID (TID).
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('donate')}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
            >
              Official Donate Page
            </button>
            <button
              type="button"
              onClick={() => setActivePage('contact')}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Contact Finance Desk</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
