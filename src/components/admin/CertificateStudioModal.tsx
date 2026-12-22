import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Save,
  Download,
  Mail,
  FileDown,
  Users,
  Palette,
  Award,
  Type,
  PenTool,
  RotateCcw,
  Check,
  Search
} from 'lucide-react';
import type {
  CertificateTemplateTheme,
  EventCertificate,
  EventCertificateCategory,
  SignatoryProfile
} from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import {
  CERTIFICATE_CATEGORIES,
  CERTIFICATE_CITATION_SNIPPETS,
  CERTIFICATE_PRESET_TEMPLATES,
  CERTIFICATE_TEMPLATE_GROUPS,
  CERTIFICATE_THEMES,
  CertificatePresetTemplate,
  CertificateTemplateGroup,
  getCertificateSubtitleForCategory,
  getCertificateThemeSpec
} from '../../lib/certificateTemplates.ts';
import { CertificateSignatureInput } from './CertificateSignatureInput.tsx';

interface CertificateStudioModalProps {
  open: boolean;
  onClose: () => void;
  existingCertificate?: EventCertificate | null;
  initialPresetId?: string | null;
  onSaved?: (cert: EventCertificate) => void;
  onOpenSendEmail?: (cert: EventCertificate) => void;
}

interface DirectoryPerson {
  id: string;
  source: 'Volunteer' | 'Member' | 'Applicant';
  name: string;
  email: string;
  role: string;
  city: string;
  organization?: string;
}

const W = 1240; // live preview canvas width (exact 2:1 ratio of 2480x1754 A4 landscape)
const H = 877;
const SERIF = '"Playfair Display", Georgia, "Times New Roman", serif';
const SANS = '"Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';

let fontsPromise: Promise<void> | null = null;
function ensureCertificateFonts(): Promise<void> {
  if (fontsPromise) return fontsPromise;
  fontsPromise = (async () => {
    try {
      if (!document.getElementById('nexgen-cert-fonts')) {
        await new Promise<void>(resolve => {
          const link = document.createElement('link');
          link.id = 'nexgen-cert-fonts';
          link.rel = 'stylesheet';
          link.href =
            'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
          link.onload = () => resolve();
          link.onerror = () => resolve();
          document.head.appendChild(link);
          setTimeout(resolve, 3500);
        });
      }
      if (document.fonts) {
        await Promise.all([
          document.fonts.load('400 22px "Playfair Display"'),
          document.fonts.load('700 22px "Playfair Display"'),
          document.fonts.load('italic 700 22px "Playfair Display"'),
          document.fonts.load('500 14px "Plus Jakarta Sans"'),
          document.fonts.load('700 14px "Plus Jakarta Sans"')
        ]);
        await document.fonts.ready;
      }
    } catch {
      /* ignore */
    }
  })();
  return fontsPromise;
}

function loadImage(src?: string | null): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const ir = img.naturalWidth / (img.naturalHeight || 1);
  const br = w / h;
  let dw = w;
  let dh = h;
  if (ir > br) dh = w / ir;
  else dw = h * ir;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function measureTracked(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  const chars = Array.from(text);
  return chars.reduce((s, c) => s + ctx.measureText(c).width, 0) + tracking * Math.max(0, chars.length - 1);
}

function drawTracked(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, tracking: number) {
  const chars = Array.from(text);
  const total = measureTracked(ctx, text, tracking);
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  let x = cx - total / 2;
  for (const ch of chars) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + tracking;
  }
  ctx.textAlign = prev;
}

function fitTrackedFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  start: number,
  min: number,
  tracking: number,
  makeFont: (s: number) => string
): number {
  let s = start;
  ctx.font = makeFont(s);
  while (s > min && measureTracked(ctx, text, tracking) > maxW) {
    s -= 1;
    ctx.font = makeFont(s);
  }
  return s;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const cand = `${line} ${words[i]}`;
    if (ctx.measureText(cand).width <= maxW) line = cand;
    else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - half);
  ctx.lineTo(x + half, y);
  ctx.lineTo(x, y + half);
  ctx.lineTo(x - half, y);
  ctx.closePath();
  ctx.fill();
}

function formatReadableDate(raw?: string): string {
  if (!raw || !raw.trim()) return 'Official Date';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function formatTitleCase(title: string, name: string): string {
  const cleanName = (name || '').trim();
  if (!cleanName) return 'Recipient Full Name';
  const formatted = cleanName
    .split(/\s+/)
    .map(w => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
  return title.trim() ? `${title.trim()} ${formatted}` : formatted;
}

type StudioTab = 'templates' | 'recipient' | 'branding' | 'signatories';

export const CertificateStudioModal: React.FC<CertificateStudioModalProps> = ({
  open,
  onClose,
  existingCertificate,
  initialPresetId,
  onSaved,
  onOpenSendEmail
}) => {
  const { addToast } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [studioTab, setStudioTab] = useState<StudioTab>('templates');
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [savedCert, setSavedCert] = useState<EventCertificate | null>(null);

  // Signatories & People directory
  const [signatories, setSignatories] = useState<SignatoryProfile[]>([]);
  const [directory, setDirectory] = useState<DirectoryPerson[]>([]);
  const [dirSearch, setDirSearch] = useState('');
  const [sigImages, setSigImages] = useState<Record<string, { sig?: string; stamp?: string }>>({});

  // Form state
  const [templateTheme, setTemplateTheme] = useState<CertificateTemplateTheme>('royal-ivory');
  const [certificateType, setCertificateType] = useState<EventCertificateCategory>('Appreciation');
  const [customTitle, setCustomTitle] = useState('CERTIFICATE');
  const [customSubtitle, setCustomSubtitle] = useState('OF APPRECIATION');
  const [customKicker, setCustomKicker] = useState('THIS CERTIFICATE IS GRATEFULLY PRESENTED TO');
  const [customRibbonText, setCustomRibbonText] = useState('');
  const [customFootnote, setCustomFootnote] = useState('');
  const [organizationHeader, setOrganizationHeader] = useState(
    'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'
  );
  const [organizationSubheader, setOrganizationSubheader] = useState(
    'SECRETARIAT · SIALKOT, PAKISTAN · OFFICIAL COUNCIL CREDENTIAL'
  );
  const [recipientTitle, setRecipientTitle] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [organization, setOrganization] = useState('NexGen Council');
  const [city, setCity] = useState('Sialkot, Pakistan');
  const [roleLabel, setRoleLabel] = useState('Valued Council Member');
  const [awardLabel, setAwardLabel] = useState('Dedicated Member Appreciation');
  const [eventTitle, setEventTitle] = useState('Annual Community Impact & Empowerment Drive');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventLocation, setEventLocation] = useState('National Secretariat');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [citationText, setCitationText] = useState('');
  const [includeGoldSeal, setIncludeGoldSeal] = useState(true);
  const [includeQrVerification, setIncludeQrVerification] = useState(true);
  const [signatureCount, setSignatureCount] = useState<1 | 2>(1);
  const [signatoryId, setSignatoryId] = useState('');
  const [signatoryName, setSignatoryName] = useState('Minahil Imran Awan');
  const [signatoryTitle, setSignatoryTitle] = useState('Founder & Director, NexGen Council');
  const [signatorySignatureUrl, setSignatorySignatureUrl] = useState('');
  const [coSignatoryId, setCoSignatoryId] = useState('');
  const [coSignatoryName, setCoSignatoryName] = useState('');
  const [coSignatoryTitle, setCoSignatoryTitle] = useState('');
  const [coSignatorySignatureUrl, setCoSignatorySignatureUrl] = useState('');
  const [activePresetId, setActivePresetId] = useState<string>('member-appreciation');
  const [presetGroup, setPresetGroup] = useState<CertificateTemplateGroup>('All');

  const applyPreset = useCallback(
    (preset: CertificatePresetTemplate) => {
      setActivePresetId(preset.id);
      setCertificateType(preset.certificateType);
      setTemplateTheme(preset.recommendedTheme);
      setSignatureCount(preset.recommendedSignatures);
      setCustomTitle(preset.customTitle);
      setCustomSubtitle(preset.customSubtitle);
      setCustomKicker(preset.customKicker);
      setCustomRibbonText(preset.defaultRibbonText || '');
      setCustomFootnote(preset.defaultFootnote || '');
      setRoleLabel(preset.defaultRole);
      setEventTitle(preset.defaultOccasion);
      setAwardLabel(preset.defaultAwardLabel);
      const rendered = preset.citationTemplate
        .replace(/\{ROLE\}/g, preset.defaultRole)
        .replace(/\{OCCASION\}/g, preset.defaultOccasion);
      setCitationText(rendered);
      if (preset.recommendedSignatures === 2 && !coSignatoryName.trim()) {
        setCoSignatoryName('Executive Co-Signatory');
        setCoSignatoryTitle('Program Director / Secretary General');
      }
    },
    [coSignatoryName]
  );

  const visiblePresets = useMemo(() => {
    if (presetGroup === 'All') return CERTIFICATE_PRESET_TEMPLATES;
    return CERTIFICATE_PRESET_TEMPLATES.filter(p => p.group === presetGroup);
  }, [presetGroup]);

  // Hydrate modal state on open
  useEffect(() => {
    if (!open) return;

    if (existingCertificate) {
      setSavedCert(existingCertificate);
      setTemplateTheme(existingCertificate.templateTheme || 'royal-ivory');
      setCertificateType(existingCertificate.certificateType || 'Appreciation');
      setCustomTitle(existingCertificate.customTitle || 'CERTIFICATE');
      setCustomSubtitle(
        existingCertificate.customSubtitle || getCertificateSubtitleForCategory(existingCertificate.certificateType)
      );
      setCustomKicker(
        existingCertificate.customKicker || 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO'
      );
      setCustomRibbonText(existingCertificate.customRibbonText || '');
      setCustomFootnote(existingCertificate.customFootnote || '');
      setOrganizationHeader(
        existingCertificate.organizationHeader || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'
      );
      setOrganizationSubheader(
        existingCertificate.organizationSubheader ||
          (existingCertificate.isStandalone
            ? 'SECRETARIAT · SIALKOT, PAKISTAN · OFFICIAL COUNCIL CREDENTIAL'
            : 'SECRETARIAT · SIALKOT, PAKISTAN · OFFICIAL EVENT CREDENTIAL')
      );
      setRecipientTitle(existingCertificate.recipientTitle || '');
      setRecipientName(existingCertificate.recipientName || '');
      setRecipientEmail(existingCertificate.recipientEmail || '');
      setOrganization(existingCertificate.organization || '');
      setCity(existingCertificate.city || '');
      setRoleLabel(existingCertificate.roleLabel || 'Honored Member');
      setAwardLabel(existingCertificate.awardLabel || '');
      setEventTitle(existingCertificate.eventTitle || '');
      setEventDate((existingCertificate.eventDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10));
      setEventLocation(existingCertificate.eventLocation || 'National Secretariat');
      setIssueDate(
        (existingCertificate.issueDate || existingCertificate.issuedAt || '').slice(0, 10) ||
          new Date().toISOString().slice(0, 10)
      );
      setCitationText(existingCertificate.citationText || '');
      setIncludeGoldSeal(existingCertificate.includeGoldSeal !== false);
      setIncludeQrVerification(existingCertificate.includeQrVerification !== false);
      const existingHasTwo =
        existingCertificate.signatureCount === 2 ||
        (existingCertificate.signatureCount !== 1 &&
          Boolean(existingCertificate.coSignatoryName || existingCertificate.coSignatorySignatureUrl));
      setSignatureCount(existingHasTwo ? 2 : 1);
      setSignatoryId(existingCertificate.signatoryId || '');
      setSignatoryName(existingCertificate.signatoryName || 'Minahil Imran Awan');
      setSignatoryTitle(existingCertificate.signatoryTitle || 'Founder & Director, NexGen Council');
      setSignatorySignatureUrl(existingCertificate.signatorySignatureUrl || '');
      setCoSignatoryId(existingCertificate.coSignatoryId || '');
      setCoSignatoryName(existingCertificate.coSignatoryName || '');
      setCoSignatoryTitle(existingCertificate.coSignatoryTitle || '');
      setCoSignatorySignatureUrl(existingCertificate.coSignatorySignatureUrl || '');
      setStudioTab('recipient');
    } else {
      setSavedCert(null);
      setRecipientTitle('');
      setRecipientName('');
      setRecipientEmail('');
      setOrganization('NexGen Council');
      setCity('Sialkot, Pakistan');
      const today = new Date().toISOString().slice(0, 10);
      setEventDate(today);
      setIssueDate(today);
      setEventLocation('National Secretariat');
      setIncludeGoldSeal(true);
      setIncludeQrVerification(true);
      setSignatorySignatureUrl('');
      setCoSignatoryId('');
      setCoSignatoryName('');
      setCoSignatoryTitle('');
      setCoSignatorySignatureUrl('');
      setPresetGroup('All');
      const chosenPreset =
        CERTIFICATE_PRESET_TEMPLATES.find(p => p.id === initialPresetId) || CERTIFICATE_PRESET_TEMPLATES[0];
      setActivePresetId(chosenPreset.id);
      setCertificateType(chosenPreset.certificateType);
      setTemplateTheme(chosenPreset.recommendedTheme);
      setSignatureCount(chosenPreset.recommendedSignatures);
      if (chosenPreset.recommendedSignatures === 2) {
        setCoSignatoryName('Executive Co-Signatory');
        setCoSignatoryTitle('Program Director / Secretary General');
      }
      setCustomTitle(chosenPreset.customTitle);
      setCustomSubtitle(chosenPreset.customSubtitle);
      setCustomKicker(chosenPreset.customKicker);
      setCustomRibbonText(chosenPreset.defaultRibbonText || '');
      setCustomFootnote(chosenPreset.defaultFootnote || '');
      setRoleLabel(chosenPreset.defaultRole);
      setEventTitle(chosenPreset.defaultOccasion);
      setAwardLabel(chosenPreset.defaultAwardLabel);
      setCitationText(
        chosenPreset.citationTemplate
          .replace(/\{ROLE\}/g, chosenPreset.defaultRole)
          .replace(/\{OCCASION\}/g, chosenPreset.defaultOccasion)
      );
      setStudioTab(initialPresetId ? 'recipient' : 'templates');
    }
  }, [open, existingCertificate, initialPresetId]);

  // Load signatories and member/volunteer directory
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    authFetch('/api/admin/signatories?activeOnly=true&forIssuance=true')
      .then(r => (r.ok ? r.json() : []))
      .then(async (list: SignatoryProfile[]) => {
        if (cancelled || !Array.isArray(list)) return;
        setSignatories(list);
        if (!existingCertificate && list.length > 0) {
          const def = list.find(s => s.isDefault) || list[0];
          setSignatoryId(prev => prev || def.id);
          setSignatoryName(prev => (prev === 'Minahil Imran Awan' ? def.name : prev));
          setSignatoryTitle(prev => (prev === 'Founder & Director, NexGen Council' ? def.title : prev));
        }

        // Prefetch transparent PNG signatures & seals for live preview
        const cache: Record<string, { sig?: string; stamp?: string }> = {};
        await Promise.all(
          list.map(async sig => {
            const entry: { sig?: string; stamp?: string } = {};
            if (sig.hasSignatureImage) {
              try {
                const res = await authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/signature`);
                if (res.ok) {
                  const blob = await res.blob();
                  entry.sig = URL.createObjectURL(blob);
                }
              } catch {
                /* ignore */
              }
            }
            if (sig.hasStampImage) {
              try {
                const res = await authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/stamp`);
                if (res.ok) {
                  const blob = await res.blob();
                  entry.stamp = URL.createObjectURL(blob);
                }
              } catch {
                /* ignore */
              }
            }
            cache[sig.id] = entry;
          })
        );
        if (!cancelled) setSigImages(cache);
      })
      .catch(() => {});

    Promise.all([
      authFetch('/api/volunteers').then(r => (r.ok ? r.json() : [])).catch(() => []),
      authFetch('/api/admin/membership-applications').then(r => (r.ok ? r.json() : [])).catch(() => [])
    ]).then(([vols, mems]) => {
      if (cancelled) return;
      const people: DirectoryPerson[] = [];
      const seen = new Set<string>();
      if (Array.isArray(vols)) {
        for (const v of vols) {
          const email = String(v.email || '').trim().toLowerCase();
          const name = String(v.fullName || v.name || '').trim();
          if (!name) continue;
          const key = email || name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          people.push({
            id: `vol_${v.id}`,
            source: 'Volunteer',
            name,
            email: v.email || '',
            role: v.role || v.preferredRole || 'Active Volunteer',
            city: v.city || '',
            organization: 'NexGen Council'
          });
        }
      }
      if (Array.isArray(mems)) {
        for (const m of mems) {
          const email = String(m.email || '').trim().toLowerCase();
          const name = String(m.fullName || m.name || '').trim();
          if (!name) continue;
          const key = email || name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          people.push({
            id: `mem_${m.id}`,
            source: 'Member',
            name,
            email: m.email || '',
            role: m.membershipCategory || m.preferredRole || 'Official Council Member',
            city: m.city || '',
            organization: m.organization || 'NexGen Council'
          });
        }
      }
      setDirectory(people);
    });

    return () => {
      cancelled = true;
    };
  }, [open, existingCertificate]);

  const filteredDirectory = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    if (!q) return directory.slice(0, 8);
    return directory
      .filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [directory, dirSearch]);

  const handlePickPerson = (person: DirectoryPerson) => {
    setRecipientName(person.name);
    setRecipientEmail(person.email);
    setRoleLabel(person.role);
    if (person.city) setCity(person.city);
    if (person.organization) setOrganization(person.organization);
    addToast(`Auto-filled details for ${person.name}`, 'success');
  };

  const handleSelectPrimarySignatory = (id: string) => {
    setSignatoryId(id);
    const found = signatories.find(s => s.id === id);
    if (found) {
      setSignatoryName(found.name);
      setSignatoryTitle(found.title);
    }
  };

  const handleSelectCoSignatory = (id: string) => {
    setCoSignatoryId(id);
    if (!id) {
      setCoSignatoryName('');
      setCoSignatoryTitle('');
      return;
    }
    const found = signatories.find(s => s.id === id);
    if (found) {
      setCoSignatoryName(found.name);
      setCoSignatoryTitle(found.title);
    }
  };

  const handleResetCitation = () => {
    const preset = CERTIFICATE_PRESET_TEMPLATES.find(p => p.id === activePresetId);
    if (preset) {
      setCitationText(
        preset.citationTemplate
          .replace(/\{ROLE\}/g, roleLabel || preset.defaultRole)
          .replace(/\{OCCASION\}/g, eventTitle || preset.defaultOccasion)
      );
    } else {
      setCitationText(
        `In recognition of exemplary dedication and meaningful service as ${roleLabel || 'Honored Member'} in "${
          eventTitle || 'Community Leadership Initiative'
        }".`
      );
    }
  };

  // Render live A4 landscape canvas preview
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const render = async () => {
      await ensureCertificateFonts();
      const canvas = canvasRef.current;
      if (!canvas || cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const theme = getCertificateThemeSpec(templateTheme);
      const codePreview = savedCert?.certificateCode || 'NXG-CERT-PREVIEW';
      const verifyUrl = `https://nexgencouncil.bond/track?code=${encodeURIComponent(codePreview)}`;

      const primaryAsset = signatoryId ? sigImages[signatoryId] : undefined;
      const coAsset = coSignatoryId ? sigImages[coSignatoryId] : undefined;
      const allowDefaultSig =
        !signatoryId || signatoryId === 'sig_exec_default' || /minahil/i.test(signatoryName || '');

      const [logoImg, sigImg, coSigImg, sealImg, qrDataUrl] = await Promise.all([
        loadImage('/logo.png'),
        loadImage(
          signatorySignatureUrl ||
            primaryAsset?.sig ||
            (allowDefaultSig ? '/assets/minahil_signature.png' : null)
        ),
        signatureCount === 2 ? loadImage(coSignatorySignatureUrl || coAsset?.sig || null) : Promise.resolve(null),
        includeGoldSeal ? loadImage(primaryAsset?.stamp || '/assets/nexgen_gold_seal.png') : Promise.resolve(null),
        includeQrVerification
          ? QRCode.toDataURL(verifyUrl, {
              width: 240,
              margin: 2,
              errorCorrectionLevel: 'H',
              color: { dark: theme.isDark ? '#0D1526' : theme.primary, light: '#FFFFFF' }
            }).catch(() => null)
          : Promise.resolve(null)
      ]);
      const qrImg = await loadImage(qrDataUrl);
      if (cancelled) return;

      const CX = W / 2;

      // 1. Paper base
      ctx.fillStyle = theme.paper;
      ctx.fillRect(0, 0, W, H);

      // Soft ambient glow
      const grad = ctx.createRadialGradient(CX, H * 0.45, 40, CX, H * 0.45, W * 0.56);
      if (theme.isDark) {
        grad.addColorStop(0, 'rgba(212,175,55,0.08)');
        grad.addColorStop(1, 'rgba(13,21,38,0)');
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,0.65)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Decorative backdrop lines
      if (templateTheme === 'modern-editorial') {
        ctx.fillStyle = theme.accent;
        ctx.fillRect(27, 27, 9, H - 54);
        ctx.fillStyle = theme.primary;
        ctx.fillRect(39, 27, 2.5, H - 54);
        ctx.strokeStyle = 'rgba(180,83,9,0.06)';
        ctx.lineWidth = 1;
        for (let y = 80; y <= H - 80; y += 45) {
          ctx.beginPath();
          ctx.moveTo(55, y);
          ctx.lineTo(W - 45, y);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = theme.isDark ? 'rgba(212,175,55,0.09)' : 'rgba(184,138,40,0.085)';
        ctx.lineWidth = 1;
        for (let r = 150; r <= 410; r += 20) {
          ctx.beginPath();
          ctx.ellipse(CX, H / 2 + 5, r * 1.35, r * 0.82, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Watermark crest
      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = theme.isDark ? 0.065 : 0.045;
        drawContain(ctx, logoImg, CX - 200, H / 2 - 190, 400, 400);
        ctx.restore();
      }

      // 2. Borders
      if (templateTheme === 'modern-editorial') {
        ctx.strokeStyle = theme.rule;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(27, 27, W - 54, H - 54);
        ctx.strokeStyle = theme.primary;
        ctx.lineWidth = 1;
        ctx.strokeRect(48, 45, W - 83, H - 90);
      } else {
        const outerCol = theme.isDark ? theme.accent : theme.primary;
        ctx.strokeStyle = outerCol;
        ctx.lineWidth = 7;
        ctx.strokeRect(28, 28, W - 56, H - 56);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(43, 43, W - 86, H - 86);
        ctx.strokeStyle = theme.isDark ? theme.accentSoft : theme.primary;
        ctx.lineWidth = 1;
        ctx.strokeRect(51, 51, W - 102, H - 102);

        const corners: Array<[number, number, number, number]> = [
          [51, 51, 1, 1],
          [W - 51, 51, -1, 1],
          [W - 51, H - 51, -1, -1],
          [51, H - 51, 1, -1]
        ];
        for (const [x, y, dx, dy] of corners) {
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const startAng = dx > 0 && dy > 0 ? 0 : dx < 0 && dy > 0 ? Math.PI / 2 : dx < 0 && dy < 0 ? Math.PI : -Math.PI / 2;
          ctx.arc(x, y, 37, startAng, startAng + Math.PI / 2);
          ctx.stroke();
          drawDiamond(ctx, x + dx * 18, y + dy * 18, 4.5, theme.accentSoft);
          const ox = dx > 0 ? 28 : W - 28;
          const oy = dy > 0 ? 28 : H - 28;
          ctx.fillStyle = outerCol;
          ctx.fillRect(dx > 0 ? ox : ox - 48, dy > 0 ? oy : oy - 11, 48, 11);
          ctx.fillRect(dx > 0 ? ox : ox - 11, dy > 0 ? oy : oy - 48, 11, 48);
        }
        drawDiamond(ctx, 47, H / 2, 4, theme.accent);
        drawDiamond(ctx, W - 47, H / 2, 4, theme.accent);
      }

      // 3. Header Crest
      const logoSize = 98;
      const logoY = 71;
      const logoMid = logoY + logoSize / 2;
      if (logoImg) {
        if (theme.isDark) {
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(CX, logoMid, logoSize / 2 + 6, 0, Math.PI * 2);
          ctx.fill();
        }
        drawContain(ctx, logoImg, CX - logoSize / 2, logoY, logoSize, logoSize);
      }

      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(150, logoMid);
      ctx.lineTo(CX - 80, logoMid);
      ctx.moveTo(CX + 80, logoMid);
      ctx.lineTo(W - 150, logoMid);
      ctx.stroke();
      ctx.globalAlpha = 1;
      for (const px of [150, CX - 80, CX + 80, W - 150]) drawDiamond(ctx, px, logoMid, 3, theme.accent);

      const headerLine = (organizationHeader || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL').toUpperCase();
      ctx.fillStyle = theme.primary;
      fitTrackedFont(ctx, headerLine, 950, 18, 12, 2.5, s => `700 ${s}px ${SANS}`);
      drawTracked(ctx, headerLine, CX, 199, 2.5);

      const subLine = (
        organizationSubheader || 'SECRETARIAT · SIALKOT, PAKISTAN · OFFICIAL COUNCIL CREDENTIAL'
      ).toUpperCase();
      ctx.fillStyle = theme.accent;
      fitTrackedFont(ctx, subLine, 880, 11, 8, 2.8, s => `700 ${s}px ${SANS}`);
      drawTracked(ctx, subLine, CX, 220, 2.8);

      // 4. Title & Subtitle
      const mainTitle = (customTitle || 'CERTIFICATE').toUpperCase();
      ctx.fillStyle = theme.primary;
      fitTrackedFont(ctx, mainTitle, 950, 62, 34, 6.5, s => `700 ${s}px ${SERIF}`);
      drawTracked(ctx, mainTitle, CX, 287, 6.5);

      const subTitleText = (customSubtitle || getCertificateSubtitleForCategory(certificateType)).toUpperCase();
      ctx.fillStyle = theme.accent;
      fitTrackedFont(ctx, subTitleText, 840, 17.5, 11, 5.5, s => `700 ${s}px ${SANS}`);
      drawTracked(ctx, subTitleText, CX, 316, 5.5);

      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(CX - 190, 335);
      ctx.lineTo(CX - 17, 335);
      ctx.moveTo(CX + 17, 335);
      ctx.lineTo(CX + 190, 335);
      ctx.stroke();
      drawDiamond(ctx, CX, 335, 5.5, theme.accent);
      drawDiamond(ctx, CX - 190, 335, 2.5, theme.accent);
      drawDiamond(ctx, CX + 190, 335, 2.5, theme.accent);

      // 5. Recipient
      const kicker = (customKicker || 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO').toUpperCase();
      ctx.fillStyle = theme.mutedText;
      fitTrackedFont(ctx, kicker, 900, 12, 8.5, 2.7, s => `500 ${s}px ${SANS}`);
      drawTracked(ctx, kicker, CX, 371, 2.7);

      const displayRecipient = formatTitleCase(recipientTitle, recipientName);
      ctx.fillStyle = theme.primary;
      ctx.textAlign = 'center';
      const nameSize = fitTrackedFont(ctx, displayRecipient, 880, 59, 28, 0, s => `italic 700 ${s}px ${SERIF}`);
      ctx.fillText(displayRecipient, CX, 432);
      const nameW = ctx.measureText(displayRecipient).width;
      const ulHalf = Math.min(430, Math.max(175, nameW / 2 + 45));
      const ulY = 432 + Math.round(nameSize * 0.25);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(CX - ulHalf, ulY);
      ctx.lineTo(CX + ulHalf, ulY);
      ctx.stroke();

      const orgCity = [organization, city].map(s => (s || '').trim()).filter(Boolean).join(' - ');
      const metaParts = [orgCity, awardLabel.trim() ? `AWARD: ${awardLabel.trim()}` : ''].filter(Boolean);
      let citationTop = 472;
      if (metaParts.length > 0) {
        const metaLine = metaParts.join('   |   ').toUpperCase();
        ctx.fillStyle = theme.secondary;
        fitTrackedFont(ctx, metaLine, 890, 12, 8.5, 2.2, s => `700 ${s}px ${SANS}`);
        drawTracked(ctx, metaLine, CX, 475, 2.2);
        citationTop = 492;
      }

      // 6. Citation (supports manual line breaks up to 6 balanced lines)
      const cit =
        citationText.trim() ||
        `In sincere appreciation of exemplary dedication, leadership, and valuable service as ${
          roleLabel || 'Honored Member'
        } in "${eventTitle || 'Community Leadership Initiative'}".`;
      const citParas = cit.replace(/\r\n/g, '\n').split('\n').map(p => p.trim()).filter(Boolean);

      ctx.fillStyle = theme.bodyText;
      let citSize = 19.5;
      let lines: string[] = [];
      for (const s of [19.5, 18.5, 17.5, 16.5, 15.5, 14.5, 13.5, 12.5, 11.5]) {
        citSize = s;
        ctx.font = `400 ${s}px ${SERIF}`;
        const wrapped: string[] = [];
        for (const para of citParas) wrapped.push(...wrapLines(ctx, para, 880));
        lines = wrapped;
        if (lines.length <= 5) break;
      }
      lines = lines.slice(0, 6);
      const lh = Math.round(citSize * 1.44);
      const citCenter = (citationTop + 606) / 2;
      const firstBase = citCenter - ((lines.length - 1) * lh) / 2 + citSize * 0.3;
      ctx.textAlign = 'center';
      lines.forEach((line, idx) => ctx.fillText(line, CX, firstBase + idx * lh));

      // 7. Ribbon bar
      ctx.strokeStyle = theme.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(150, 618);
      ctx.lineTo(W - 150, 618);
      ctx.moveTo(150, 649);
      ctx.lineTo(W - 150, 649);
      ctx.stroke();
      for (const y of [618, 649]) {
        drawDiamond(ctx, 150, y, 2.5, theme.accent);
        drawDiamond(ctx, W - 150, y, 2.5, theme.accent);
      }
      const defaultRibbon = [roleLabel, formatReadableDate(eventDate), eventLocation]
        .filter(Boolean)
        .map(s => s.toUpperCase())
        .join('   |   ');
      const ribbonText = (customRibbonText.trim() || defaultRibbon).toUpperCase();
      ctx.fillStyle = theme.primary;
      fitTrackedFont(ctx, ribbonText, 910, 11.5, 8, 1.5, s => `700 ${s}px ${SANS}`);
      drawTracked(ctx, ribbonText, CX, 637, 1.5);

      // 8. Footer
      const footerBase = 784;
      const ruleY = footerBase - 41;
      const leftCx = 260;
      const rightCx = W - 260;
      const ruleHalf = 115;

      // Primary signatory
      if (sigImg) {
        drawContain(ctx, sigImg, leftCx - 85, ruleY - 58, 170, 54);
      }
      ctx.strokeStyle = theme.isDark ? theme.accent : theme.primary;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftCx - ruleHalf, ruleY);
      ctx.lineTo(leftCx + ruleHalf, ruleY);
      ctx.stroke();
      ctx.fillStyle = theme.primary;
      ctx.textAlign = 'center';
      ctx.font = `700 15px ${SANS}`;
      ctx.fillText(signatoryName || 'Authorized Signatory', leftCx, footerBase - 19);
      ctx.fillStyle = theme.mutedText;
      ctx.font = `500 10px ${SANS}`;
      wrapLines(ctx, signatoryTitle || 'Council Secretariat', 230)
        .slice(0, 2)
        .forEach((l, i) => ctx.fillText(l, leftCx, footerBase - 3 + i * 13));

      // Center Seal + QR
      const midY = footerBase - 47;
      const sealBox = 98;
      const qrW = 95;
      const qrH = 111;
      const gap = 27;
      const hasBoth = Boolean(sealImg && qrImg);
      const groupW = (sealImg ? sealBox : 0) + (qrImg ? qrW : 0) + (hasBoth ? gap : 0);
      let cursorX = CX - groupW / 2;

      if (sealImg) {
        drawContain(ctx, sealImg, cursorX, midY - sealBox / 2, sealBox, sealBox);
        cursorX += sealBox + (qrImg ? gap : 0);
      }

      if (qrImg) {
        const qrX = cursorX;
        const qrY = midY - qrH / 2;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = theme.isDark ? theme.accent : theme.primary;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(qrX, qrY, qrW, qrH, 7);
        ctx.fill();
        ctx.stroke();
        ctx.drawImage(qrImg, qrX + 7, qrY + 6, 81, 81);
        ctx.fillStyle = theme.isDark ? '#0F172A' : theme.primary;
        ctx.font = `700 8px ${SANS}`;
        drawTracked(ctx, 'SCAN TO VERIFY', qrX + qrW / 2, qrY + 102, 0.7);
      }

      // Right: co-signatory or serial registry
      ctx.strokeStyle = theme.isDark ? theme.accent : theme.primary;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rightCx - ruleHalf, ruleY);
      ctx.lineTo(rightCx + ruleHalf, ruleY);
      ctx.stroke();

      if (signatureCount === 2) {
        if (coSigImg) drawContain(ctx, coSigImg, rightCx - 85, ruleY - 58, 170, 54);
        ctx.fillStyle = theme.primary;
        ctx.textAlign = 'center';
        ctx.font = `700 15px ${SANS}`;
        ctx.fillText(coSignatoryName || 'Authorized Co-Signatory', rightCx, footerBase - 19);
        ctx.fillStyle = theme.mutedText;
        ctx.font = `500 10px ${SANS}`;
        wrapLines(ctx, coSignatoryTitle || 'Executive Committee', 230)
          .slice(0, 2)
          .forEach((l, i) => ctx.fillText(l, rightCx, footerBase - 3 + i * 13));

        const bottomSerial = `SERIAL NO: ${codePreview}   ·   ISSUED ${formatReadableDate(issueDate).toUpperCase()}   ·   NEXGENCOUNCIL.BOND/TRACK`;
        const bottomLine = customFootnote.trim() ? `${bottomSerial}   ·   ${customFootnote.trim().toUpperCase()}` : bottomSerial;
        ctx.fillStyle = theme.mutedText;
        fitTrackedFont(ctx, bottomLine, 1020, 8.2, 6.2, 0.9, s => `700 ${s}px ${SANS}`);
        drawTracked(ctx, bottomLine, CX, 816, 0.9);
      } else {
        ctx.fillStyle = theme.mutedText;
        ctx.font = `700 9px ${SANS}`;
        drawTracked(ctx, 'CERTIFICATE SERIAL NO.', rightCx, ruleY - 13, 2);
        ctx.fillStyle = theme.primary;
        ctx.font = `700 15px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(codePreview, rightCx, footerBase - 19);
        ctx.fillStyle = theme.mutedText;
        ctx.font = `500 10px ${SANS}`;
        ctx.fillText(`Issued on ${formatReadableDate(issueDate)}`, rightCx, footerBase - 3);
        ctx.fillText('Verify at nexgencouncil.bond/track', rightCx, footerBase + 11);

        if (customFootnote.trim()) {
          const noteLine = customFootnote.trim().toUpperCase();
          ctx.fillStyle = theme.mutedText;
          fitTrackedFont(ctx, noteLine, 980, 8.2, 6.5, 0.9, s => `700 ${s}px ${SANS}`);
          drawTracked(ctx, noteLine, CX, 816, 0.9);
        }
      }
    };

    const timer = setTimeout(render, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    open,
    templateTheme,
    certificateType,
    customTitle,
    customSubtitle,
    customKicker,
    customRibbonText,
    customFootnote,
    organizationHeader,
    organizationSubheader,
    recipientTitle,
    recipientName,
    organization,
    city,
    roleLabel,
    awardLabel,
    eventTitle,
    eventDate,
    eventLocation,
    issueDate,
    citationText,
    includeGoldSeal,
    includeQrVerification,
    signatureCount,
    signatoryId,
    signatoryName,
    signatoryTitle,
    signatorySignatureUrl,
    coSignatoryId,
    coSignatoryName,
    coSignatoryTitle,
    coSignatorySignatureUrl,
    sigImages,
    savedCert
  ]);

  const handleSave = async (): Promise<EventCertificate | null> => {
    if (!recipientName.trim() || recipientName.trim().length < 2) {
      addToast('Please enter the recipient full name.', 'error');
      setStudioTab('recipient');
      return null;
    }

    setSaving(true);
    try {
      const payload = {
        recipientTitle: recipientTitle.trim() || undefined,
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim() || undefined,
        organization: organization.trim() || undefined,
        city: city.trim() || undefined,
        certificateType,
        templateTheme,
        roleLabel: roleLabel.trim() || 'Honored Member',
        eventTitle: eventTitle.trim() || 'Community Leadership & Impact Initiative',
        eventDate,
        eventLocation: eventLocation.trim() || 'National Secretariat',
        issueDate,
        customTitle: customTitle.trim() || 'CERTIFICATE',
        customSubtitle: customSubtitle.trim() || undefined,
        customKicker: customKicker.trim() || undefined,
        customRibbonText: customRibbonText.trim(),
        customFootnote: customFootnote.trim(),
        awardLabel: awardLabel.trim() || undefined,
        organizationHeader: organizationHeader.trim() || undefined,
        organizationSubheader: organizationSubheader.trim() || undefined,
        citationText: citationText.trim() || undefined,
        includeGoldSeal,
        includeQrVerification,
        signatureCount,
        signatoryId: signatoryId || '',
        signatoryName: signatoryName.trim() || 'Minahil Imran Awan',
        signatoryTitle: signatoryTitle.trim() || 'Founder & Director, NexGen Council',
        signatorySignatureUrl: signatorySignatureUrl || '',
        coSignatoryId: signatureCount === 2 ? coSignatoryId || '' : '',
        coSignatoryName: signatureCount === 2 ? coSignatoryName.trim() : '',
        coSignatoryTitle: signatureCount === 2 ? coSignatoryTitle.trim() : '',
        coSignatorySignatureUrl: signatureCount === 2 ? coSignatorySignatureUrl || '' : ''
      };

      const isUpdate = Boolean(savedCert?.id);
      const res = await authFetch(
        isUpdate
          ? `/api/admin/event-certificates/${encodeURIComponent(savedCert!.id)}`
          : '/api/admin/certificates/custom',
        {
          method: isUpdate ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save certificate.');

      const resultCert: EventCertificate = isUpdate ? data : data.certificate;
      setSavedCert(resultCert);
      addToast(
        isUpdate
          ? `Updated certificate ${resultCert.certificateCode}!`
          : `Issued verified certificate ${resultCert.certificateCode}!`,
        'success'
      );
      onSaved?.(resultCert);
      return resultCert;
    } catch (err: any) {
      addToast(err.message || 'Failed to save certificate.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    let target = savedCert;
    if (!target) {
      target = await handleSave();
      if (!target) return;
    }
    setDownloadingPdf(true);
    try {
      const res = await authFetch(
        `/api/event-certificates/${encodeURIComponent(target.id)}/pdf?disposition=attachment&t=${Date.now()}`
      );
      if (!res.ok) throw new Error('Failed to generate server PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = target.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `NexGen-Certificate-${target.certificateCode}-${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      addToast(`Downloaded ${target.certificateCode}.pdf`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not download PDF.', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    const safeName = (recipientName || 'Certificate').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `NexGen-Certificate-${savedCert?.certificateCode || 'PREVIEW'}-${safeName}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    addToast('Downloaded high-resolution PNG certificate.', 'success');
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div className="bg-white rounded-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        {/* Studio Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif font-bold text-base text-white truncate">
                {savedCert ? `Certificate Studio · ${savedCert.certificateCode}` : 'New Custom Certificate Studio'}
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Customize appreciation, volunteer, leadership &amp; award certificates with live A4 landscape preview and QR verification.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={downloadingPdf || saving}
              onClick={handleDownloadPdf}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'Generating...' : 'Official PDF'}</span>
            </button>
            {savedCert && onOpenSendEmail && (
              <button
                type="button"
                onClick={() => onOpenSendEmail(savedCert)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email PDF</span>
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : savedCert ? 'Save Changes' : 'Issue Certificate'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close certificate studio"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Split-pane Studio Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[440px_1fr] overflow-hidden">
          {/* Left Editor Panel */}
          <div className="flex flex-col border-r border-slate-200 bg-white overflow-hidden">
            {/* Sub-tabs */}
            <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 px-2 pt-2 gap-1 shrink-0">
              {[
                { id: 'templates' as const, label: 'Templates', icon: Palette },
                { id: 'recipient' as const, label: 'Recipient', icon: Users },
                { id: 'branding' as const, label: 'Text', icon: Type },
                { id: 'signatories' as const, label: 'Sign & Seal', icon: PenTool }
              ].map(tab => {
                const Icon = tab.icon;
                const active = studioTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStudioTab(tab.id)}
                    className={`py-2 px-1.5 rounded-t-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap border-b-2 ${
                      active
                        ? 'bg-white text-indigo-950 border-indigo-950'
                        : 'text-slate-500 border-transparent hover:text-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Editor Form Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
              {studioTab === 'templates' && (
                <>
                  {/* 5 Visual Themes */}
                  <div className="space-y-2.5">
                    <div>
                      <h3 className="font-serif font-bold text-sm text-slate-900">Visual Design Theme</h3>
                      <p className="text-[11px] text-slate-500">Pick a print-ready A4 landscape palette and frame style.</p>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {CERTIFICATE_THEMES.map(theme => {
                        const selected = templateTheme === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={() => setTemplateTheme(theme.id)}
                            className={`text-left p-2.5 rounded-xl border flex items-center gap-3 cursor-pointer transition-colors ${
                              selected
                                ? 'border-indigo-950 bg-indigo-50/60'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div
                              className="w-16 h-11 rounded-lg border border-black/10 shrink-0 shadow-2xs"
                              style={{ background: theme.swatchGradient }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
                                <span>{theme.name}</span>
                                {selected && <Check className="w-4 h-4 text-indigo-900 shrink-0" />}
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">{theme.tagline}</div>
                              <div className="text-[10px] text-slate-400">{theme.bestFor}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 18 Ready-Made Pre-Designed Certificate Templates */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <h3 className="font-serif font-bold text-sm text-slate-900">
                        Pre-Ready Certificates ({CERTIFICATE_PRESET_TEMPLATES.length})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Pick any ready template to load headline, wording, matching theme &amp; signature layout.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {CERTIFICATE_TEMPLATE_GROUPS.map(g => {
                        const active = presetGroup === g;
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setPresetGroup(g)}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-indigo-950 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {visiblePresets.map(preset => {
                        const active = activePresetId === preset.id;
                        const pt = getCertificateThemeSpec(preset.recommendedTheme);
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyPreset(preset)}
                            className={`text-left rounded-xl border overflow-hidden cursor-pointer transition-colors flex flex-col ${
                              active
                                ? 'border-indigo-950 ring-1 ring-indigo-950 bg-indigo-50/40'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div
                              className="h-12 w-full relative flex flex-col items-center justify-center px-1.5"
                              style={{ background: pt.swatchGradient }}
                            >
                              <div
                                className="absolute inset-1 border rounded-[2px]"
                                style={{ borderColor: pt.isDark ? 'rgba(212,175,55,0.65)' : 'rgba(22,42,77,0.28)' }}
                              />
                              <span
                                className="font-serif font-bold text-[8.5px] tracking-wider leading-none truncate max-w-full"
                                style={{ color: pt.primary }}
                              >
                                {preset.customTitle}
                              </span>
                              <span
                                className="text-[6.5px] font-bold tracking-wider leading-none mt-0.5 truncate max-w-full"
                                style={{ color: pt.accent }}
                              >
                                {preset.customSubtitle}
                              </span>
                            </div>
                            <div className="p-2 flex-1 flex flex-col justify-between">
                              <div>
                                <div className="font-bold text-[11px] text-slate-900 leading-tight">
                                  {preset.label}
                                </div>
                                <div className="text-[9.5px] text-slate-500 mt-0.5 line-clamp-2 leading-snug">
                                  {preset.shortDesc}
                                </div>
                              </div>
                              <div className="flex items-center justify-between text-[9px] font-semibold text-slate-400 mt-1.5">
                                <span>{preset.group}</span>
                                <span>{preset.recommendedSignatures === 2 ? '2 Signs' : '1 Sign'}</span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {studioTab === 'recipient' && (
                <>
                  {/* 1-Click Auto-Fill */}
                  <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="font-bold text-slate-800 text-[11px]">
                      Quick Auto-Fill from Volunteers &amp; Members
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={dirSearch}
                        onChange={e => setDirSearch(e.target.value)}
                        placeholder="Search member or volunteer name..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px]"
                      />
                    </div>
                    {filteredDirectory.length > 0 && (
                      <div className="max-h-32 overflow-y-auto divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white">
                        {filteredDirectory.map(p => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handlePickPerson(p)}
                            className="w-full px-2.5 py-1.5 text-left hover:bg-indigo-50 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{p.name}</div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {p.source} · {p.role}
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-indigo-700 shrink-0">Fill</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-[90px_1fr] gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Honorific</label>
                      <select
                        value={recipientTitle}
                        onChange={e => setRecipientTitle(e.target.value)}
                        className="w-full px-2 py-2 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="">None</option>
                        <option value="Ms.">Ms.</option>
                        <option value="Mr.">Mr.</option>
                        <option value="Mrs.">Mrs.</option>
                        <option value="Dr.">Dr.</option>
                        <option value="Prof.">Prof.</option>
                        <option value="Engr.">Engr.</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Recipient Full Name *</label>
                      <input
                        type="text"
                        required
                        value={recipientName}
                        onChange={e => setRecipientName(e.target.value)}
                        placeholder="e.g. Ayesha Siddiqui"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Recipient Email (For PDF Dispatch)</label>
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={e => setRecipientEmail(e.target.value)}
                      placeholder="member@example.com"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Certificate Category</label>
                      <select
                        value={certificateType}
                        onChange={e => {
                          const cat = e.target.value as EventCertificateCategory;
                          setCertificateType(cat);
                          setCustomSubtitle(getCertificateSubtitleForCategory(cat));
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                      >
                        {CERTIFICATE_CATEGORIES.map(c => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Role / Designation</label>
                      <input
                        type="text"
                        value={roleLabel}
                        onChange={e => setRoleLabel(e.target.value)}
                        placeholder="e.g. Active Volunteer"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Chapter / Organization</label>
                      <input
                        type="text"
                        value={organization}
                        onChange={e => setOrganization(e.target.value)}
                        placeholder="NexGen Council"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">City / Country</label>
                      <input
                        type="text"
                        value={city}
                        onChange={e => setCity(e.target.value)}
                        placeholder="Sialkot, Pakistan"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Award Highlight Label (Optional)
                    </label>
                    <input
                      type="text"
                      value={awardLabel}
                      onChange={e => setAwardLabel(e.target.value)}
                      placeholder="e.g. Volunteer of the Month — Dec 2026"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Program / Occasion Title</label>
                    <input
                      type="text"
                      value={eventTitle}
                      onChange={e => setEventTitle(e.target.value)}
                      placeholder="e.g. Annual Youth Empowerment Summit 2026"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Recognition Date</label>
                      <input
                        type="date"
                        value={eventDate}
                        onChange={e => setEventDate(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Location / Venue</label>
                      <input
                        type="text"
                        value={eventLocation}
                        onChange={e => setEventLocation(e.target.value)}
                        placeholder="National Secretariat"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-slate-700">Citation Wording</label>
                      <button
                        type="button"
                        onClick={handleResetCitation}
                        className="text-[10.5px] text-indigo-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset to template text</span>
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={citationText}
                      onChange={e => setCitationText(e.target.value)}
                      placeholder="Write a heartfelt custom appreciation or award message..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 leading-relaxed"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Auto-scales cleanly up to 4 balanced centered lines on the A4 certificate.
                    </p>
                  </div>
                </>
              )}

              {studioTab === 'branding' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Main Headline</label>
                      <input
                        type="text"
                        value={customTitle}
                        onChange={e => setCustomTitle(e.target.value)}
                        placeholder="CERTIFICATE"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Official Issue Date</label>
                      <input
                        type="date"
                        value={issueDate}
                        onChange={e => setIssueDate(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Certificate Subtitle</label>
                    <input
                      type="text"
                      value={customSubtitle}
                      onChange={e => setCustomSubtitle(e.target.value)}
                      placeholder="OF APPRECIATION"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Presented-To Kicker Line</label>
                    <input
                      type="text"
                      value={customKicker}
                      onChange={e => setCustomKicker(e.target.value)}
                      placeholder="THIS CERTIFICATE IS GRATEFULLY PRESENTED TO"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-slate-700">Custom Body / Citation Text</label>
                      <button
                        type="button"
                        onClick={handleResetCitation}
                        className="text-[10.5px] text-indigo-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={citationText}
                      onChange={e => setCitationText(e.target.value)}
                      placeholder="Write any custom message, achievement note, or press Enter for a new line..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 leading-relaxed"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {CERTIFICATE_CITATION_SNIPPETS.map(sn => (
                        <button
                          key={sn.label}
                          type="button"
                          onClick={() => setCitationText(sn.text)}
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-900 text-[10px] font-semibold cursor-pointer border border-slate-200"
                        >
                          + {sn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Custom Ribbon Bar Text (Optional)
                    </label>
                    <input
                      type="text"
                      value={customRibbonText}
                      onChange={e => setCustomRibbonText(e.target.value)}
                      placeholder="Leave blank for auto Role | Date | Location"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Extra Bottom Footnote / Charter Line (Optional)
                    </label>
                    <input
                      type="text"
                      value={customFootnote}
                      onChange={e => setCustomFootnote(e.target.value)}
                      placeholder="e.g. Valid for academic & scholarship portfolios"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Organization Header</label>
                    <input
                      type="text"
                      value={organizationHeader}
                      onChange={e => setOrganizationHeader(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Organization Subheader</label>
                    <input
                      type="text"
                      value={organizationSubheader}
                      onChange={e => setOrganizationSubheader(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="space-y-2.5 pt-2 border-t border-slate-100">
                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={includeGoldSeal}
                        onChange={e => setIncludeGoldSeal(e.target.checked)}
                      />
                      <span>Include Official Gold Seal / Stamp</span>
                    </label>
                    <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={includeQrVerification}
                        onChange={e => setIncludeQrVerification(e.target.checked)}
                      />
                      <span>Include Scannable QR Verification Badge</span>
                    </label>
                  </div>
                </>
              )}

              {studioTab === 'signatories' && (
                <div className="space-y-4">
                  {/* Explicit 1 vs 2 Signatures Selector */}
                  <div className="space-y-1.5">
                    <label className="block font-serif font-bold text-sm text-slate-900">
                      Number of Signatures on Certificate
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setSignatureCount(1)}
                        className={`py-2 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          signatureCount === 1
                            ? 'bg-indigo-950 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        1 Signature
                        <span
                          className={`block text-[9.5px] font-normal mt-0.5 ${
                            signatureCount === 1 ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        >
                          Sign + Serial Registry
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSignatureCount(2);
                          if (!coSignatoryName.trim()) {
                            setCoSignatoryName('Executive Co-Signatory');
                            setCoSignatoryTitle('Program Director / Secretary General');
                          }
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          signatureCount === 2
                            ? 'bg-indigo-950 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        2 Signatures
                        <span
                          className={`block text-[9.5px] font-normal mt-0.5 ${
                            signatureCount === 2 ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        >
                          Left + Right Signatories
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Primary Signatory (Signature 1) */}
                  <CertificateSignatureInput
                    heading="Signature 1 — Primary Signatory"
                    helperText="Pick a saved profile, draw your own signature directly, or upload a PNG/JPG signature."
                    signatories={signatories}
                    sigImages={sigImages}
                    selectedProfileId={signatoryId}
                    onSelectProfileId={handleSelectPrimarySignatory}
                    name={signatoryName}
                    onNameChange={setSignatoryName}
                    title={signatoryTitle}
                    onTitleChange={setSignatoryTitle}
                    customSignatureUrl={signatorySignatureUrl}
                    onCustomSignatureUrlChange={setSignatorySignatureUrl}
                    namePlaceholder="e.g. Minahil Imran Awan"
                    titlePlaceholder="e.g. Founder & Director, NexGen Council"
                    profileNoneLabel="Custom / Default Signature"
                    isDarkPreview={getCertificateThemeSpec(templateTheme).isDark}
                    allowDefaultFallback={!signatorySignatureUrl}
                  />

                  {/* Co-Signatory (Signature 2) */}
                  {signatureCount === 2 && (
                    <CertificateSignatureInput
                      heading="Signature 2 — Second Signatory"
                      helperText="Shown on the right side of the certificate with the serial number centered underneath."
                      signatories={signatories}
                      sigImages={sigImages}
                      selectedProfileId={coSignatoryId}
                      onSelectProfileId={handleSelectCoSignatory}
                      name={coSignatoryName}
                      onNameChange={setCoSignatoryName}
                      title={coSignatoryTitle}
                      onTitleChange={setCoSignatoryTitle}
                      customSignatureUrl={coSignatorySignatureUrl}
                      onCustomSignatureUrlChange={setCoSignatorySignatureUrl}
                      namePlaceholder="e.g. Dr. Ayesha Khan"
                      titlePlaceholder="e.g. Executive Vice President"
                      profileNoneLabel="Custom / Guest Signature"
                      isDarkPreview={getCertificateThemeSpec(templateTheme).isDark}
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Live Canvas Preview */}
          <div className="bg-slate-200/80 flex flex-col items-center justify-center p-4 sm:p-6 overflow-auto">
            <div className="w-full max-w-[980px] space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-600 px-1">
                <span className="font-semibold">
                  Live A4 Landscape Preview · {getCertificateThemeSpec(templateTheme).name}
                </span>
                <span className="font-mono tabular-nums">
                  {savedCert ? `Serial: ${savedCert.certificateCode}` : '297 × 210 mm · Ready to Issue'}
                </span>
              </div>
              <div className="rounded-lg overflow-hidden shadow-2xl border border-slate-300 bg-white">
                <canvas
                  ref={canvasRef}
                  width={W}
                  height={H}
                  className="w-full h-auto block"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
