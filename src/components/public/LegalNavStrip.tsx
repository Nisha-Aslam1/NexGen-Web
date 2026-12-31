import React from 'react';
import { useApp, ActivePage } from '../../context/AppContext.tsx';
import {
  ShieldCheck,
  Lock,
  HeartHandshake,
  Receipt,
  Cookie,
  Scale
} from 'lucide-react';

interface LegalNavItem {
  page: ActivePage;
  label: string;
  shortLabel: string;
  icon: React.ElementType;
}

const LEGAL_PAGES: LegalNavItem[] = [
  { page: 'privacy', label: 'Privacy Policy', shortLabel: 'Privacy', icon: Lock },
  { page: 'terms', label: 'Terms & Media Licensing', shortLabel: 'Terms', icon: ShieldCheck },
  { page: 'safeguarding', label: 'Safeguarding & Code of Conduct', shortLabel: 'Safeguarding', icon: HeartHandshake },
  { page: 'donation-policy', label: 'Donation & Refund Policy', shortLabel: 'Donations & Refunds', icon: Receipt },
  { page: 'cookies', label: 'Cookie & Storage Policy', shortLabel: 'Cookies', icon: Cookie },
  { page: 'disclaimer', label: 'Verification & Legal Disclaimer', shortLabel: 'Disclaimer', icon: Scale }
];

export const LegalNavStrip: React.FC<{ activeLegalPage: ActivePage }> = ({ activeLegalPage }) => {
  const { setActivePage } = useApp();

  const handleGo = (page: ActivePage) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <nav
      aria-label="Legal and Governance Policies"
      className="bg-white rounded-2xl border border-slate-200/90 p-2 shadow-xs"
    >
      <div className="flex flex-nowrap items-center justify-start md:justify-center gap-1.5 overflow-x-auto">
        {LEGAL_PAGES.map(item => {
          const Icon = item.icon;
          const isActive = activeLegalPage === item.page;
          return (
            <button
              key={item.page}
              type="button"
              onClick={() => handleGo(item.page)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-indigo-950 text-white shadow-xs'
                  : 'text-slate-600 hover:text-indigo-950 hover:bg-slate-100'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-amber-300' : 'text-slate-400'}`} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
