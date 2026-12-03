import React from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Cookie,
  ShieldCheck,
  Sliders,
  BarChart3,
  Lock,
  Mail
} from 'lucide-react';
import { LegalNavStrip } from './LegalNavStrip.tsx';

export const CookiePolicyPage: React.FC = () => {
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
    title: 'Cookie & Browser Storage Policy | NexGen Council',
    description:
      'Explanation of essential security cookies, local session preferences, and privacy-respecting analytics used on the NexGen Council website.',
    canonicalPath: '/cookies',
    ogType: 'website',
    ogImage: '/banner.png',
    ogImageAlt: 'NexGen Council Cookie Policy',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalOrigin}/cookies#webpage`,
        url: `${canonicalOrigin}/cookies`,
        name: 'Cookie & Browser Storage Policy | NexGen Council',
        description:
          'Official Cookie Policy detailing essential session cookies, localStorage preferences, and first-party analytics.',
        inLanguage: 'en',
        isPartOf: { '@id': `${canonicalOrigin}/#website` },
        about: { '@id': `${canonicalOrigin}/#organization` }
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalOrigin}/` },
          { '@type': 'ListItem', position: 2, name: 'Cookie Policy', item: `${canonicalOrigin}/cookies` }
        ]
      }
    ]
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-12 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            <Cookie className="w-3.5 h-3.5 text-amber-700" />
            <span>Transparency in Digital Technologies</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold text-slate-900 tracking-tight">
            Cookie &amp; Browser Storage Policy
          </h1>

          <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
            How <strong>{orgName}</strong> uses strictly necessary cookies and local browser storage to keep portal sessions secure, preserve your support ticket lookups, and improve accessibility.
          </p>

          <p className="text-xs text-slate-400 font-mono">
            Effective Date: January 1, 2026 · Zero Third-Party Ad Trackers
          </p>
        </div>

        <LegalNavStrip activeLegalPage="cookies" />

        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-5">
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
            1. Categories of Cookies &amp; Local Storage Used
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-900 flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900">Strictly Necessary Security</h3>
              <p className="text-slate-600 leading-relaxed">
                HttpOnly authentication cookies and CSRF verification headers protecting administrative operations and preventing unauthorized session hijacking.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                <Sliders className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900">Functional Preferences</h3>
              <p className="text-slate-600 leading-relaxed">
                Local browser storage preserving your active Support Desk session ID, recent Support Ticket numbers, and dismissed announcement banners so your experience stays seamless.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
              <h3 className="font-bold text-slate-900">First-Party Analytics</h3>
              <p className="text-slate-600 leading-relaxed">
                Lightweight aggregate metrics (such as page visits and official short-link engagement) used strictly to measure community outreach impact — never for behavioral advertising.
              </p>
            </div>
          </div>
        </section>

        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-900 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-serif font-bold text-slate-900">
                2. Managing or Disabling Cookies
              </h2>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            You can clear or block cookies and browser localStorage anytime using your web browser settings (Chrome, Safari, Firefox, Edge). Please note that blocking strictly necessary session cookies may prevent administrative sign-in or interrupt ongoing Support Widget conversations.
          </p>
        </section>

        <div className="p-6 rounded-2xl bg-slate-100 border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div>
            <p className="font-bold text-slate-900">Questions about browser data or privacy?</p>
            <p className="text-slate-600 mt-0.5">
              Reach our Secretariat at <span className="font-mono text-indigo-900">{contactEmail}</span> or read our Privacy Policy.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('privacy')}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer"
            >
              Read Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setActivePage('contact')}
              className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-amber-300" />
              <span>Contact Us</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
