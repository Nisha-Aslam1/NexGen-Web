import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  FileText,
  Download,
  Eye,
  CheckCircle2,
  Building2,
  ShieldCheck,
  Stamp,
  QrCode,
  RefreshCw,
  Printer,
  Send,
  Users,
  Search
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import { RecommendationLetter, RecommendationLetterCategory, SignatoryProfile } from '../../types.ts';

export interface RecommendationLetterModalProps {
  open: boolean;
  onClose: () => void;
  existingLetter?: RecommendationLetter | null;
  onSaved?: (letter: RecommendationLetter) => void;
  onOpenSendEmail?: (letter: RecommendationLetter) => void;
}

interface DirectoryCandidate {
  key: string;
  sourceLabel: 'Active Volunteer' | 'Council Member' | 'Approved Applicant';
  referenceCode?: string;
  fullName: string;
  email?: string;
  phone?: string;
  city?: string;
  role?: string;
  program?: string;
  hoursContributed?: number;
  joinedDate?: string;
}

export interface LetterTemplateSpec {
  id: string;
  label: string;
  shortDesc: string;
  letterCategory: RecommendationLetterCategory;
  documentTitle: string;
  tableHeading: string;
  purposeLabel: string;
  defaultRole: string;
  defaultProgram: string;
  defaultDetail: string;
  defaultAddressee: string;
  defaultSalutation: string;
  buildSubject: (displayName: string, role: string, program: string) => string;
  buildParagraphs: (ctx: {
    displayName: string;
    firstName: string;
    role: string;
    program: string;
    location: string;
    hours?: number;
    joinedDate?: string;
    orgName: string;
  }) => string[];
}

export const OFFICIAL_LETTER_TEMPLATES: LetterTemplateSpec[] = [
  {
    id: 'designation',
    label: 'Designation Letter',
    shortDesc: 'Official role assignment & mandate for volunteers, managers & coordinators',
    letterCategory: 'Designation Letter',
    documentTitle: 'OFFICIAL DESIGNATION & AUTHORITY LETTER',
    tableHeading: 'OFFICIAL DESIGNATION HOLDER',
    purposeLabel: 'Designation Scope:',
    defaultRole: 'Regional Coordinator / Volunteer Lead',
    defaultProgram: 'Council Chapter Leadership & Community Operations',
    defaultDetail: 'Active Official Designation — Chapter & Outreach Mandate',
    defaultAddressee: 'To Whom It May Concern\nAll Partner Institutions, Local Authorities & Academic Bodies',
    defaultSalutation: 'To Whom It May Concern,',
    buildSubject: (name, role) => `Official Designation Confirmation — ${name} (${role || 'Council Representative'})`,
    buildParagraphs: ({ displayName, firstName, role, program, location, orgName }) => [
      `This is to officially certify that ${displayName} holds the official designation of ${role} with ${orgName}, serving our operational chapter in ${location || 'Pakistan'}.`,
      `In this designated capacity, ${firstName} is formally authorized to coordinate youth engagement, women empowerment initiatives, volunteer mobilization, community outreach partnerships, and institutional workshops under the supervision of the Council Secretariat (${program}).`,
      `During tenure with the Council, ${firstName} has demonstrated strong organizational ethics, accountability, leadership discipline, and alignment with the Council's safeguarding and governance charter.`,
      `This Official Designation & Authority Letter is issued in good standing for institutional coordination, partner verification, academic credit, or official representation. Any verification request regarding ${firstName}'s active designation may be confirmed online via the QR registry code or directly with the Council Secretariat.`
    ]
  },
  {
    id: 'scholarship_rec',
    label: 'Recommendation Letter',
    shortDesc: 'Scholarships, university fellowships, exchange & academic admissions',
    letterCategory: 'Recommendation Letter',
    documentTitle: 'OFFICIAL LETTER OF RECOMMENDATION',
    tableHeading: 'APPLICANT INFORMATION',
    purposeLabel: 'Scholarship / Program:',
    defaultRole: 'Volunteer Scholar / Chapter Coordinator',
    defaultProgram: 'International Merit Scholarship & Higher Education Candidacy',
    defaultDetail: 'Undergraduate / Graduate Scholarship Application',
    defaultAddressee: 'The Scholarship & Admissions Selection Committee',
    defaultSalutation: 'Dear Members of the Selection Committee,',
    buildSubject: name => `Official Letter of Recommendation for ${name}`,
    buildParagraphs: ({ displayName, firstName, role, program, location, orgName }) => [
      `On behalf of ${orgName}, it is our privilege to strongly recommend ${displayName} for selection into ${program}.`,
      `${firstName} has been actively associated with our Council in ${location || 'Pakistan'} in the capacity of ${role}, consistently contributing to youth leadership, women's empowerment, civic education, and grassroots community engagement initiatives.`,
      `Throughout this involvement, ${firstName} has shown remarkable initiative, collaborative leadership, and reliability—coordinating team members, mentoring peers, and delivering measurable community outcomes with integrity.`,
      `We are confident that ${program} will provide ${firstName} with an exceptional platform to advance academically and professionally while amplifying social impact. We endorse ${firstName}'s application wholeheartedly and invite you to contact the Council Secretariat or verify this credential online for any further confirmation.`
    ]
  },
  {
    id: 'volunteer_experience',
    label: 'Experience & Service Letter',
    shortDesc: 'Verified volunteer service tenure, hours contributed & duties',
    letterCategory: 'Experience & Service Letter',
    documentTitle: 'OFFICIAL SERVICE & EXPERIENCE VERIFICATION LETTER',
    tableHeading: 'VOLUNTEER SERVICE RECORD',
    purposeLabel: 'Service Track & Tenure:',
    defaultRole: 'Active Council Volunteer',
    defaultProgram: 'Community Empowerment, Field Outreach & Leadership Service',
    defaultDetail: 'Verified Council Volunteer Service & Impact Portfolio',
    defaultAddressee: 'To Whom It May Concern\nAcademic Registrars, Employers & Fellowship Committees',
    defaultSalutation: 'To Whom It May Concern,',
    buildSubject: name => `Official Verification of Volunteer Service & Experience — ${name}`,
    buildParagraphs: ({ displayName, firstName, role, program, location, hours, joinedDate, orgName }) => {
      const tenureNote = joinedDate
        ? `since ${new Date(joinedDate).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`
        : 'during active council programming';
      const hoursNote =
        typeof hours === 'number' && hours > 0
          ? `, having completed ${hours} verified service hours across structured initiatives`
          : '';
      return [
        `This letter serves as official institutional verification that ${displayName} served with ${orgName} as ${role} in ${location || 'Pakistan'} ${tenureNote}${hoursNote}.`,
        `Under ${program}, ${firstName}'s key responsibilities included community program coordination, participant mobilization, peer mentorship, documentation support, and cross-functional teamwork across Council activities.`,
        `Throughout the engagement, ${firstName} maintained exemplary conduct, punctuality, ethical responsibility, and dedication to inclusive youth and women's empowerment goals.`,
        `We certify that ${displayName} leaves/remains in good standing with our organization and wish ${firstName} continued success in all academic, civic, and professional endeavors.`
      ];
    }
  },
  {
    id: 'appreciation',
    label: 'Appreciation & Commendation',
    shortDesc: 'Formal commendation for exemplary leadership, event or field impact',
    letterCategory: 'Appreciation & Commendation',
    documentTitle: 'OFFICIAL LETTER OF APPRECIATION & COMMENDATION',
    tableHeading: 'HONOREE INFORMATION',
    purposeLabel: 'Citation / Initiative:',
    defaultRole: 'Lead Volunteer / Initiative Organizer',
    defaultProgram: 'Outstanding Community Impact & Civic Leadership Citation',
    defaultDetail: 'Commendation for Distinguished Service to Council Mission',
    defaultAddressee: 'Council Registry & Institutional Honors Archive',
    defaultSalutation: 'Dear Honored Changemaker,',
    buildSubject: name => `Official Letter of Appreciation & Commendation — ${name}`,
    buildParagraphs: ({ displayName, firstName, role, program, location, orgName }) => [
      `On behalf of the Executive Secretariat of ${orgName}, we extend our sincere appreciation and formal commendation to ${displayName} in recognition of distinguished contributions as ${role} in ${location || 'Pakistan'}.`,
      `Through dedicated involvement in ${program}, ${firstName} demonstrated extraordinary commitment, empathy, teamwork, and practical execution that elevated our council's community reach and inspired fellow youth leaders.`,
      `This Official Letter of Appreciation is entered into the verified Council Secretariat Registry as permanent recognition of ${firstName}'s exemplary public service and leadership excellence.`
    ]
  },
  {
    id: 'employment_ref',
    label: 'Employment & Career Reference',
    shortDesc: 'Professional & character reference for hiring managers or internships',
    letterCategory: 'Employment & Character Reference',
    documentTitle: 'OFFICIAL EMPLOYMENT & CHARACTER REFERENCE LETTER',
    tableHeading: 'CANDIDATE PROFILE',
    purposeLabel: 'Target Position / Inquiry:',
    defaultRole: 'Program Associate / Volunteer Coordinator',
    defaultProgram: 'Professional Employment & Internship Candidacy',
    defaultDetail: 'Work Ethic, Integrity & Team Leadership Verification',
    defaultAddressee: 'Human Resources & Hiring Committee',
    defaultSalutation: 'Dear Hiring Manager,',
    buildSubject: name => `Professional & Character Reference for ${name}`,
    buildParagraphs: ({ displayName, firstName, role, program, location, orgName }) => [
      `It is a pleasure to provide this professional reference on behalf of ${displayName}, who has worked closely with ${orgName} as ${role} in ${location || 'Pakistan'}.`,
      `In support of ${program}, we can attest directly to ${firstName}'s strong work ethic, structured communication, stakeholder coordination, and ability to deliver tasks under deadlines with minimal supervision.`,
      `${firstName} consistently upholds the highest standards of professional integrity, respect, and collaborative problem-solving. Any organization or team would benefit substantially from ${firstName}'s dedication and capability.`
    ]
  },
  {
    id: 'visa_delegation',
    label: 'Visa & Delegation Support',
    shortDesc: 'Embassy / summit / international travel institutional endorsement',
    letterCategory: 'Visa & Delegation Support',
    documentTitle: 'OFFICIAL DELEGATION & VISA SUPPORT LETTER',
    tableHeading: 'DELEGATE INFORMATION',
    purposeLabel: 'Delegation / Embassy Purpose:',
    defaultRole: 'Official Council Delegate / Youth Representative',
    defaultProgram: 'International Leadership Forum / Diplomatic Travel Endorsement',
    defaultDetail: 'Verified Organizational Affiliation & Delegation Support',
    defaultAddressee: 'Consular Section / Visa Officer\nEmbassy & International Summit Secretariat',
    defaultSalutation: 'Dear Consular Officer / Delegation Committee,',
    buildSubject: name => `Official Institutional Support & Affiliation Verification — ${name}`,
    buildParagraphs: ({ displayName, firstName, role, program, location, orgName }) => [
      `On behalf of ${orgName}, we write to confirm the official institutional affiliation and good standing of ${displayName}, who serves with our Council as ${role} based in ${location || 'Pakistan'}.`,
      `This letter is issued in support of ${firstName}'s participation and travel application regarding ${program}. Throughout active service with our Council, ${firstName} has demonstrated exemplary character, civic responsibility, and commitment to constructive international dialogue.`,
      `We respectfully request that every customary courtesy and consideration be extended to ${displayName}. Authenticity of this endorsement and active council standing may be verified instantaneously via the embedded QR code or by contacting our Secretariat.`
    ]
  }
];

const PDF_TIMEOUT_MS = 60000;

export const RecommendationLetterModal: React.FC<RecommendationLetterModalProps> = ({
  open,
  onClose,
  existingLetter,
  onSaved,
  onOpenSendEmail
}) => {
  const { settings, addToast } = useApp();
  const [signatories, setSignatories] = useState<SignatoryProfile[]>([]);
  const [loadingSignatories, setLoadingSignatories] = useState(false);

  // Volunteer / Member Auto-Fill Directory
  const [directoryList, setDirectoryList] = useState<DirectoryCandidate[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [selectedCandidateMeta, setSelectedCandidateMeta] = useState<{
    hours?: number;
    joinedDate?: string;
  }>({});

  // Document Template Classification
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('designation');
  const [letterCategory, setLetterCategory] = useState<string>('Designation Letter');
  const [documentTitle, setDocumentTitle] = useState<string>('OFFICIAL DESIGNATION & AUTHORITY LETTER');
  const [tableHeading, setTableHeading] = useState<string>('OFFICIAL DESIGNATION HOLDER');
  const [purposeLabel, setPurposeLabel] = useState<string>('Designation Scope:');

  // Applicant & Endorsement Fields
  const [recipientTitle, setRecipientTitle] = useState('Ms.');
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [location, setLocation] = useState('Pakistan');
  const [nationality, setNationality] = useState('Pakistani');
  const [organizationRole, setOrganizationRole] = useState('');
  const [programOrPurpose, setProgramOrPurpose] = useState('');
  const [scholarshipDetail, setScholarshipDetail] = useState('');
  const [referenceCode, setReferenceCode] = useState('');

  // Correspondence & Letter Body
  const [addressee, setAddressee] = useState('');
  const [subjectLine, setSubjectLine] = useState('');
  const [salutation, setSalutation] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [validUntil, setValidUntil] = useState('');

  // Organization Letterhead Details (auto-populated from Settings)
  const [organizationName, setOrganizationName] = useState('');
  const [organizationSubtitle, setOrganizationSubtitle] = useState('');
  const [organizationAddress, setOrganizationAddress] = useState('');
  const [organizationEmail, setOrganizationEmail] = useState('');
  const [organizationPhone, setOrganizationPhone] = useState('');
  const [organizationWebsite, setOrganizationWebsite] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');

  // Signatory & Security Features
  const [signatoryId, setSignatoryId] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryTitle, setSignatoryTitle] = useState('');
  const [includeOfficialSeal, setIncludeOfficialSeal] = useState(true);
  const [includeQrVerification, setIncludeQrVerification] = useState(true);
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState<string | null>(null);
  const [stampPreviewUrl, setStampPreviewUrl] = useState<string | null>(null);

  // Saved State & PDF Preview
  const [savedLetter, setSavedLetter] = useState<RecommendationLetter | null>(null);
  const [previewMode, setPreviewMode] = useState<'html' | 'pdf'>('html');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [syncingEmailTrigger, setSyncingEmailTrigger] = useState(false);

  const pdfUrlRef = useRef<string | null>(null);
  useEffect(() => {
    pdfUrlRef.current = pdfBlobUrl;
  }, [pdfBlobUrl]);

  useEffect(() => {
    return () => {
      if (pdfUrlRef.current) {
        try {
          URL.revokeObjectURL(pdfUrlRef.current);
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  const syncOrgFieldsFromSettings = useCallback(() => {
    setOrganizationName(
      settings?.organizationName?.trim() || 'NexGen Women Empowerment & Youth Leadership Council'
    );
    setOrganizationSubtitle(
      settings?.tagline?.trim() || 'Council Secretariat · Women Empowerment & Youth Leadership'
    );
    setOrganizationAddress(
      settings?.officeAddress?.trim() || 'Executive Secretariat, Sialkot, Punjab, Pakistan'
    );
    setOrganizationEmail(settings?.contactEmail?.trim() || 'admin@nexgencouncil.bond');
    setOrganizationPhone(settings?.contactPhone?.trim() || '+1 (800) 482-9380');
    setOrganizationWebsite(settings?.siteUrl?.trim() || 'https://nexgencouncil.bond');
    setRegistrationNumber(
      settings?.registrationNumber?.trim() || 'Registered Civil Society & Non-Profit Initiative #092-2024'
    );
  }, [settings]);

  const applyTemplate = useCallback(
    (
      templateId: string,
      overrides?: {
        title?: string;
        name?: string;
        role?: string;
        program?: string;
        location?: string;
        hours?: number;
        joinedDate?: string;
        forceDefaultProgram?: boolean;
      }
    ) => {
      const tpl =
        OFFICIAL_LETTER_TEMPLATES.find(t => t.id === templateId) || OFFICIAL_LETTER_TEMPLATES[0];
      setSelectedTemplateId(tpl.id);
      setLetterCategory(tpl.letterCategory);
      setDocumentTitle(tpl.documentTitle);
      setTableHeading(tpl.tableHeading);
      setPurposeLabel(tpl.purposeLabel);
      setAddressee(tpl.defaultAddressee);
      setSalutation(tpl.defaultSalutation);

      const useTitle = overrides?.title !== undefined ? overrides.title : recipientTitle;
      const useName = (overrides?.name !== undefined ? overrides.name : recipientName).trim();
      const displayName =
        [useTitle.trim(), useName].filter(Boolean).join(' ') || '[Recipient Full Name]';
      const firstName = (useName.split(/\s+/)[0] || '[Recipient Name]').trim();

      const useRole = (overrides?.role !== undefined ? overrides.role : organizationRole).trim() || tpl.defaultRole;
      const shouldReplaceProgram =
        overrides?.forceDefaultProgram ||
        !programOrPurpose.trim() ||
        OFFICIAL_LETTER_TEMPLATES.some(t => t.defaultProgram === programOrPurpose.trim());
      const useProgram =
        overrides?.program?.trim() ||
        (shouldReplaceProgram ? tpl.defaultProgram : programOrPurpose.trim());

      if (!organizationRole.trim() && !overrides?.role) {
        setOrganizationRole(tpl.defaultRole);
      }
      if (shouldReplaceProgram && !overrides?.program) {
        setProgramOrPurpose(tpl.defaultProgram);
        setScholarshipDetail(tpl.defaultDetail);
      } else if (!scholarshipDetail.trim()) {
        setScholarshipDetail(tpl.defaultDetail);
      }

      const useLoc = (overrides?.location !== undefined ? overrides.location : location).trim() || 'Pakistan';
      const orgDisplay =
        organizationName.trim() ||
        settings?.organizationName?.trim() ||
        'NexGen Women Empowerment & Youth Leadership Council';

      setSubjectLine(tpl.buildSubject(displayName, useRole, useProgram));
      setBodyText(
        tpl
          .buildParagraphs({
            displayName,
            firstName,
            role: useRole,
            program: useProgram,
            location: useLoc,
            hours: overrides?.hours ?? selectedCandidateMeta.hours,
            joinedDate: overrides?.joinedDate ?? selectedCandidateMeta.joinedDate,
            orgName: orgDisplay
          })
          .join('\n\n')
      );
    },
    [
      recipientTitle,
      recipientName,
      organizationRole,
      programOrPurpose,
      scholarshipDetail,
      location,
      organizationName,
      settings,
      selectedCandidateMeta
    ]
  );

  // Fetch Signatories + Volunteer/Member/Applicant Directory on open
  useEffect(() => {
    if (!open) return;
    let active = true;

    setLoadingSignatories(true);
    authFetch('/api/admin/signatories?activeOnly=true&forIssuance=true')
      .then(res => res.json())
      .then(data => {
        if (!active) return;
        const list: SignatoryProfile[] = Array.isArray(data) ? data : [];
        setSignatories(list);
        if (!existingLetter?.signatoryId && list.length > 0) {
          const def = list.find(s => s.isDefault) || list[0];
          setSignatoryId(def.id);
          setSignatoryName(def.name);
          setSignatoryTitle(def.title);
        }
      })
      .catch(() => {
        if (active) setSignatories([]);
      })
      .finally(() => {
        if (active) setLoadingSignatories(false);
      });

    setLoadingDirectory(true);
    Promise.all([
      authFetch('/api/volunteers').then(r => (r.ok ? r.json() : [])).catch(() => []),
      authFetch('/api/admin/membership-applications').then(r => (r.ok ? r.json() : [])).catch(() => []),
      authFetch('/api/applications').then(r => (r.ok ? r.json() : [])).catch(() => [])
    ])
      .then(([vols, mems, apps]) => {
        if (!active) return;
        const merged: DirectoryCandidate[] = [];
        const seen = new Set<string>();

        if (Array.isArray(vols)) {
          vols.forEach((v: any) => {
            if (!v?.fullName) return;
            const key = (v.referenceCode || v.email || v.id || v.fullName).toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            merged.push({
              key: `vol_${v.id}`,
              sourceLabel: 'Active Volunteer',
              referenceCode: v.referenceCode,
              fullName: v.fullName,
              email: v.email,
              phone: v.phone,
              city: v.city,
              role: v.assignedRole || v.membershipTier || 'Council Volunteer',
              program: v.assignedProgram,
              hoursContributed: typeof v.hoursContributed === 'number' ? v.hoursContributed : undefined,
              joinedDate: v.joinedDate
            });
          });
        }

        if (Array.isArray(mems)) {
          mems
            .filter((m: any) => m?.status === 'Approved' || m?.status === 'Active')
            .forEach((m: any) => {
              if (!m?.fullName) return;
              const key = (m.referenceCode || m.email || m.id || m.fullName).toLowerCase();
              if (seen.has(key)) return;
              seen.add(key);
              merged.push({
                key: `mem_${m.id}`,
                sourceLabel: 'Council Member',
                referenceCode: m.membershipNumber || m.referenceCode,
                fullName: m.fullName,
                email: m.email,
                phone: m.phone,
                city: m.city,
                role: m.membershipTier || m.preferredRole || 'Council Member'
              });
            });
        }

        if (Array.isArray(apps)) {
          apps
            .filter((a: any) => a?.status === 'Approved')
            .forEach((a: any) => {
              if (!a?.fullName) return;
              const key = (a.referenceCode || a.email || a.id || a.fullName).toLowerCase();
              if (seen.has(key)) return;
              seen.add(key);
              merged.push({
                key: `app_${a.id}`,
                sourceLabel: 'Approved Applicant',
                referenceCode: a.referenceCode,
                fullName: a.fullName,
                email: a.email,
                phone: a.phone,
                city: a.city,
                role: a.assignedRole || a.preferredRole || 'Council Volunteer'
              });
            });
        }

        setDirectoryList(merged);
      })
      .finally(() => {
        if (active) setLoadingDirectory(false);
      });

    return () => {
      active = false;
    };
  }, [open, existingLetter?.signatoryId]);

  const filteredDirectory = useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    if (!q) return directoryList.slice(0, 40);
    return directoryList
      .filter(
        c =>
          c.fullName.toLowerCase().includes(q) ||
          (c.referenceCode || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.role || '').toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [directoryList, directorySearch]);

  const handlePickCandidate = (candidate: DirectoryCandidate) => {
    setRecipientName(candidate.fullName);
    if (candidate.email) setRecipientEmail(candidate.email);
    if (candidate.phone) setRecipientPhone(candidate.phone);
    if (candidate.city) setLocation(candidate.city);
    if (candidate.role) setOrganizationRole(candidate.role);
    setReferenceCode(candidate.referenceCode || '');
    setSelectedCandidateMeta({
      hours: candidate.hoursContributed,
      joinedDate: candidate.joinedDate
    });

    if (!currentLetter) {
      applyTemplate(selectedTemplateId, {
        name: candidate.fullName,
        role: candidate.role || organizationRole,
        location: candidate.city || location,
        hours: candidate.hoursContributed,
        joinedDate: candidate.joinedDate
      });
    }
    addToast(`Auto-filled details for ${candidate.fullName} (${candidate.sourceLabel}).`, 'success');
  };

  // Load selected signatory preview assets
  useEffect(() => {
    if (!open || !signatoryId) {
      setSignaturePreviewUrl(null);
      setStampPreviewUrl(null);
      return;
    }
    const sig = signatories.find(s => s.id === signatoryId);
    if (!sig) return;

    let cancelled = false;
    let sigObjUrl: string | null = null;
    let stampObjUrl: string | null = null;

    if (sig.hasSignatureImage) {
      authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/signature`)
        .then(r => (r.ok ? r.blob() : null))
        .then(blob => {
          if (!cancelled && blob) {
            sigObjUrl = URL.createObjectURL(blob);
            setSignaturePreviewUrl(sigObjUrl);
          }
        })
        .catch(() => {});
    } else if (sig.name.toLowerCase().includes('minahil') || sig.isDefault) {
      setSignaturePreviewUrl('/assets/minahil_signature.png');
    } else {
      setSignaturePreviewUrl(null);
    }

    if (sig.hasStampImage) {
      authFetch(`/api/admin/signatories/${encodeURIComponent(sig.id)}/asset/stamp`)
        .then(r => (r.ok ? r.blob() : null))
        .then(blob => {
          if (!cancelled && blob) {
            stampObjUrl = URL.createObjectURL(blob);
            setStampPreviewUrl(stampObjUrl);
          }
        })
        .catch(() => {});
    } else {
      setStampPreviewUrl('/assets/nexgen_gold_seal.png');
    }

    return () => {
      cancelled = true;
      if (sigObjUrl) URL.revokeObjectURL(sigObjUrl);
      if (stampObjUrl) URL.revokeObjectURL(stampObjUrl);
    };
  }, [open, signatoryId, signatories]);

  // Initialize modal state on open
  useEffect(() => {
    if (!open) return;
    setPreviewMode('html');
    setDirectorySearch('');
    setPdfBlobUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });

    if (existingLetter) {
      setSavedLetter(existingLetter);
      const matchedTpl =
        OFFICIAL_LETTER_TEMPLATES.find(
          t => t.letterCategory === existingLetter.letterCategory || t.documentTitle === existingLetter.documentTitle
        ) || OFFICIAL_LETTER_TEMPLATES[1];
      setSelectedTemplateId(matchedTpl.id);
      setLetterCategory(existingLetter.letterCategory || 'Recommendation Letter');
      setDocumentTitle(existingLetter.documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION');
      setTableHeading(existingLetter.tableHeading || 'APPLICANT INFORMATION');
      setPurposeLabel(existingLetter.purposeLabel || 'Scholarship / Program:');
      setRecipientTitle(existingLetter.recipientTitle ?? 'Ms.');
      setRecipientName(existingLetter.recipientName || '');
      setRecipientEmail(existingLetter.recipientEmail || '');
      setRecipientPhone(existingLetter.recipientPhone || '');
      setLocation(existingLetter.location || '');
      setNationality(existingLetter.nationality || 'Pakistani');
      setOrganizationRole(existingLetter.organizationRole || '');
      setProgramOrPurpose(existingLetter.programOrPurpose || '');
      setScholarshipDetail(existingLetter.scholarshipDetail || '');
      setReferenceCode(existingLetter.referenceCode || '');
      setAddressee(existingLetter.addressee || '');
      setSubjectLine(existingLetter.subjectLine || '');
      setSalutation(existingLetter.salutation || '');
      setBodyText(
        Array.isArray(existingLetter.bodyParagraphs)
          ? existingLetter.bodyParagraphs.join('\n\n')
          : ''
      );
      setIssueDate(existingLetter.issueDate || new Date().toISOString().split('T')[0]);
      setValidUntil(existingLetter.validUntil || '');
      setOrganizationName(existingLetter.organizationName || '');
      setOrganizationSubtitle(existingLetter.organizationSubtitle || '');
      setOrganizationAddress(existingLetter.organizationAddress || '');
      setOrganizationEmail(existingLetter.organizationEmail || '');
      setOrganizationPhone(existingLetter.organizationPhone || '');
      setOrganizationWebsite(existingLetter.organizationWebsite || '');
      setRegistrationNumber(existingLetter.registrationNumber || '');
      setSignatoryId(existingLetter.signatoryId || '');
      setSignatoryName(existingLetter.signatoryName || '');
      setSignatoryTitle(existingLetter.signatoryTitle || '');
      setIncludeOfficialSeal(existingLetter.includeOfficialSeal !== false);
      setIncludeQrVerification(existingLetter.includeQrVerification !== false);
    } else {
      setSavedLetter(null);
      setSelectedCandidateMeta({});
      setRecipientTitle('Ms.');
      setRecipientName('');
      setRecipientEmail('');
      setRecipientPhone('');
      setLocation('Pakistan');
      setNationality('Pakistani');
      setOrganizationRole('');
      setProgramOrPurpose('');
      setScholarshipDetail('');
      setReferenceCode('');
      setIssueDate(new Date().toISOString().split('T')[0]);
      setValidUntil('');
      setIncludeOfficialSeal(true);
      setIncludeQrVerification(true);
      syncOrgFieldsFromSettings();
      applyTemplate('designation', {
        title: 'Ms.',
        name: '',
        role: 'Regional Coordinator / Volunteer Lead',
        location: 'Pakistan',
        forceDefaultProgram: true
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existingLetter]);

  const currentLetter = savedLetter || existingLetter || null;

  const parseParagraphs = (raw: string): string[] =>
    raw
      .split(/\n\s*\n+/)
      .map(p => p.trim())
      .filter(Boolean);

  const handleSignatoryChange = (nextId: string) => {
    setSignatoryId(nextId);
    const chosen = signatories.find(s => s.id === nextId);
    if (chosen) {
      setSignatoryName(chosen.name);
      setSignatoryTitle(chosen.title);
    }
  };

  const fetchPdfBlob = useCallback(
    async (letterId: string, disposition: 'inline' | 'attachment' = 'inline'): Promise<Blob> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
      try {
        const res = await authFetch(
          `/api/recommendation-letters/${encodeURIComponent(letterId)}/pdf?disposition=${disposition}&t=${Date.now()}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to generate A4 PDF');
        }
        return await res.blob();
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          throw new Error('PDF generation timed out. Please try again.');
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
    []
  );

  const handleSaveOrIssue = async (): Promise<RecommendationLetter | null> => {
    const paragraphs = parseParagraphs(bodyText);
    if (!recipientName.trim() || !organizationRole.trim() || !programOrPurpose.trim()) {
      addToast('Please fill Recipient Name, Organizational Position, and Purpose/Scope.', 'error');
      return null;
    }
    if (paragraphs.length === 0) {
      addToast('Please provide at least one letter body paragraph.', 'error');
      return null;
    }

    setSaving(true);
    try {
      const isEditing = Boolean(currentLetter?.id);
      const endpoint = isEditing
        ? `/api/admin/recommendation-letters/${encodeURIComponent(currentLetter!.id)}`
        : '/api/admin/recommendation-letters';

      const displayRecipient = [recipientTitle.trim(), recipientName.trim()].filter(Boolean).join(' ');
      const computedSubject = subjectLine.trim() || `${documentTitle} — ${displayRecipient}`;

      const res = await authFetch(endpoint, {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceCode: referenceCode.trim() || undefined,
          letterCategory: letterCategory.trim(),
          documentTitle: documentTitle.trim(),
          tableHeading: tableHeading.trim(),
          purposeLabel: purposeLabel.trim(),
          recipientTitle: recipientTitle.trim(),
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim() || undefined,
          recipientPhone: recipientPhone.trim() || undefined,
          location: location.trim(),
          nationality: nationality.trim(),
          organizationRole: organizationRole.trim(),
          programOrPurpose: programOrPurpose.trim(),
          scholarshipDetail: scholarshipDetail.trim() || programOrPurpose.trim(),
          addressee: addressee.trim(),
          subjectLine: computedSubject,
          salutation: salutation.trim(),
          bodyParagraphs: paragraphs,
          organizationName: organizationName.trim(),
          organizationSubtitle: organizationSubtitle.trim(),
          organizationAddress: organizationAddress.trim(),
          organizationEmail: organizationEmail.trim(),
          organizationPhone: organizationPhone.trim(),
          organizationWebsite: organizationWebsite.trim(),
          registrationNumber: registrationNumber.trim(),
          issueDate: issueDate.trim(),
          validUntil: validUntil.trim() || undefined,
          signatoryId: signatoryId || undefined,
          signatoryName: signatoryName.trim() || undefined,
          signatoryTitle: signatoryTitle.trim() || undefined,
          includeOfficialSeal,
          includeQrVerification
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save official letter.');
      }

      setSavedLetter(data);
      addToast(
        isEditing
          ? `Official Letter ${data.letterNumber} updated.`
          : `Official Letter ${data.letterNumber} issued & verified!`,
        'success'
      );
      if (onSaved) onSaved(data);

      if (previewMode === 'pdf') {
        try {
          const blob = await fetchPdfBlob(data.id, 'inline');
          setPdfBlobUrl(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        } catch {
          /* best effort */
        }
      }
      return data;
    } catch (err: any) {
      addToast(err.message || 'Failed to save official letter', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleLoadPdfPreview = async () => {
    if (previewLoading) return;
    const saved = await handleSaveOrIssue();
    const target = saved || currentLetter;
    if (!target) return;

    setPreviewLoading(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'inline');
      setPdfBlobUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setPreviewMode('pdf');
    } catch (err: any) {
      addToast(err.message || 'Failed to render PDF preview', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    const saved = await handleSaveOrIssue();
    const target = saved || currentLetter;
    if (!target) return;

    setDownloadingPdf(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'attachment');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `NexGen-Letter-${target.letterNumber}-${target.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      addToast(`Downloaded official A4 PDF (${target.letterNumber}).`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not download PDF', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintPdf = async () => {
    if (printing) return;
    const saved = await handleSaveOrIssue();
    const target = saved || currentLetter;
    if (!target) return;

    setPrinting(true);
    try {
      const blob = await fetchPdfBlob(target.id, 'inline');
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = url;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          /* fallback handled by user */
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 60000);
      };
      document.body.appendChild(iframe);
    } catch (err: any) {
      addToast(err.message || 'Could not prepare A4 print.', 'error');
    } finally {
      setPrinting(false);
    }
  };

  const handleSaveAndOpenEmail = async () => {
    if (syncingEmailTrigger) return;
    setSyncingEmailTrigger(true);
    try {
      const target = await handleSaveOrIssue();
      if (target && onOpenSendEmail) {
        onOpenSendEmail(target);
      }
    } finally {
      setSyncingEmailTrigger(false);
    }
  };

  if (!open) return null;

  const formattedIssueDate = (() => {
    const d = new Date(issueDate || Date.now());
    return Number.isNaN(d.getTime())
      ? issueDate
      : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  })();

  const previewParagraphs = parseParagraphs(bodyText);
  const displaySubject =
    subjectLine.trim() ||
    `${documentTitle || 'Official Letter'} — ${[recipientTitle.trim(), recipientName.trim()].filter(Boolean).join(' ') || 'Holder'}`;

  const previewBadgeLabel = (() => {
    const c = (letterCategory || '').toUpperCase();
    if (c.includes('DESIGNATION')) return 'OFFICIAL DESIGNATION';
    if (c.includes('EXPERIENCE') || c.includes('SERVICE')) return 'SERVICE VERIFICATION';
    if (c.includes('APPRECIATION')) return 'OFFICIAL COMMENDATION';
    if (c.includes('VISA') || c.includes('DELEGATION')) return 'DELEGATION SUPPORT';
    if (c.includes('EMPLOYMENT')) return 'CAREER REFERENCE';
    return 'OFFICIAL RECOMMENDATION';
  })();

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-[1460px] h-[94vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="font-serif font-bold text-base text-white truncate">
                  {currentLetter ? 'Edit & Verify Official Letter' : 'Official Letter & Designation Studio'}
                </h2>
                {currentLetter?.letterNumber && (
                  <span className="font-mono text-xs text-amber-300 font-semibold">
                    {currentLetter.letterNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Issue official Designation, Service Experience, Recommendation, Appreciation, Reference &amp; Delegation letters with seal &amp; QR verification
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Close studio"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Split-Pane Studio */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT PANE */}
          <div className="lg:col-span-5 xl:col-span-5 h-full overflow-y-auto border-r border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-4">
            {/* Template Selector */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Official Letter Template
                </h3>
                <span className="text-[11px] text-slate-500">Click to apply verified format</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {OFFICIAL_LETTER_TEMPLATES.map(tpl => {
                  const active = selectedTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl.id, { forceDefaultProgram: !currentLetter })}
                      className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-950 border-indigo-950 text-white'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold leading-snug">{tpl.label}</div>
                      <div
                        className={`text-[10px] mt-0.5 leading-snug ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {tpl.shortDesc}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    PDF Banner Heading
                  </label>
                  <input
                    type="text"
                    value={documentTitle}
                    onChange={e => setDocumentTitle(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Category Label
                  </label>
                  <input
                    type="text"
                    value={letterCategory}
                    onChange={e => setLetterCategory(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            </div>

            {/* Volunteer / Member Auto-Fill Directory */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-indigo-700" />
                  <span>Auto-Fill Volunteer / Member</span>
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {loadingDirectory ? 'Loading...' : `${directoryList.length} records`}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={directorySearch}
                  onChange={e => setDirectorySearch(e.target.value)}
                  placeholder="Search volunteer/member by name, email, role, or NXG code..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              {directoryList.length > 0 && (
                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-slate-50/50">
                  {filteredDirectory.length === 0 ? (
                    <div className="p-2.5 text-[11px] text-slate-500 text-center">No matching volunteer or member found.</div>
                  ) : (
                    filteredDirectory.map(item => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handlePickCandidate(item)}
                        className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900 text-xs block truncate">
                            {item.fullName}
                          </span>
                          <span className="text-[10px] text-slate-500 block truncate">
                            {item.sourceLabel} · {item.role || 'Volunteer'}
                            {item.city ? ` · ${item.city}` : ''}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-indigo-700 shrink-0">
                          {item.referenceCode || 'Select'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Section 1: Holder / Recipient Info */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  1. Recipient / Holder Information
                </h3>
                <span className="text-[11px] text-slate-500">Printed in Official Table</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Title</label>
                  <input
                    type="text"
                    value={recipientTitle}
                    onChange={e => setRecipientTitle(e.target.value)}
                    placeholder="Ms. / Mr."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={e => setRecipientName(e.target.value)}
                    placeholder="Volunteer, Coordinator, or Candidate Full Name"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Council Ref Code</label>
                  <input
                    type="text"
                    value={referenceCode}
                    onChange={e => setReferenceCode(e.target.value.toUpperCase())}
                    placeholder="NXG-2026-XXXX"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={e => setRecipientEmail(e.target.value)}
                    placeholder="recipient@email.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={recipientPhone}
                    onChange={e => setRecipientPhone(e.target.value)}
                    placeholder="+92 3XX XXXXXXX"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">City / Location</label>
                  <input
                    type="text"
                    value={location}
                    onChange={e => setLocation(e.target.value)}
                    placeholder="Sialkot / Swat / Islamabad, Pakistan"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nationality</label>
                  <input
                    type="text"
                    value={nationality}
                    onChange={e => setNationality(e.target.value)}
                    placeholder="Pakistani"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Organizational Designation / Role *</label>
                  <input
                    type="text"
                    value={organizationRole}
                    onChange={e => setOrganizationRole(e.target.value)}
                    placeholder="e.g., Volunteer Coordinator / Manager"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Purpose / Endorsement Subtitle *</label>
                  <input
                    type="text"
                    value={programOrPurpose}
                    onChange={e => setProgramOrPurpose(e.target.value)}
                    placeholder="e.g., Council Leadership & Outreach"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">{purposeLabel}</label>
                  <input
                    type="text"
                    value={scholarshipDetail}
                    onChange={e => setScholarshipDetail(e.target.value)}
                    placeholder="Scope, scholarship, or service summary"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={issueDate}
                    onChange={e => setIssueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Correspondence & Letter Content */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  2. Correspondence &amp; Letter Text
                </h3>
                <button
                  type="button"
                  onClick={() => applyTemplate(selectedTemplateId)}
                  className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                >
                  Refresh Text from Name &amp; Role
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Addressee / To</label>
                <textarea
                  rows={2}
                  value={addressee}
                  onChange={e => setAddressee(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject Line</label>
                  <input
                    type="text"
                    value={subjectLine}
                    onChange={e => setSubjectLine(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Salutation</label>
                  <input
                    type="text"
                    value={salutation}
                    onChange={e => setSalutation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Body Paragraphs * (Separate paragraphs with a blank line)
                  </label>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {previewParagraphs.length} paragraph{previewParagraphs.length === 1 ? '' : 's'}
                  </span>
                </div>
                <textarea
                  rows={9}
                  value={bodyText}
                  onChange={e => setBodyText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs leading-relaxed bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            </div>

            {/* Section 3: Organization Letterhead */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-indigo-700" />
                  <span>3. Organization Letterhead Details</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    syncOrgFieldsFromSettings();
                    addToast('Organization letterhead details synced from Website Settings.', 'info');
                  }}
                  className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sync from Settings</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Organization Name</label>
                <input
                  type="text"
                  value={organizationName}
                  onChange={e => setOrganizationName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Email Address</label>
                  <input
                    type="email"
                    value={organizationEmail}
                    onChange={e => setOrganizationEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Contact Number</label>
                  <input
                    type="text"
                    value={organizationPhone}
                    onChange={e => setOrganizationPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Office Address</label>
                <input
                  type="text"
                  value={organizationAddress}
                  onChange={e => setOrganizationAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Registration / Charter #</label>
                  <input
                    type="text"
                    value={registrationNumber}
                    onChange={e => setRegistrationNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Website Domain</label>
                  <input
                    type="text"
                    value={organizationWebsite}
                    onChange={e => setOrganizationWebsite(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Authorized Signatory, Seal & QR */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>4. Authorized Signatory &amp; Security Features</span>
              </h3>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Authorized Signatory {loadingSignatories ? '(Loading...)' : ''}
                </label>
                <select
                  value={signatoryId}
                  onChange={e => handleSignatoryChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                >
                  {signatories.length === 0 ? (
                    <option value="">Default Executive Signatory</option>
                  ) : (
                    signatories.map(sig => (
                      <option key={sig.id} value={sig.id}>
                        {sig.name} — {sig.title} {sig.isDefault ? '(Default)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Signatory Name</label>
                  <input
                    type="text"
                    value={signatoryName}
                    onChange={e => setSignatoryName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Official Designation</label>
                  <input
                    type="text"
                    value={signatoryTitle}
                    onChange={e => setSignatoryTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeOfficialSeal}
                    onChange={e => setIncludeOfficialSeal(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-900"
                  />
                  <Stamp className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span className="font-semibold text-slate-700">Official Organization Stamp</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeQrVerification}
                    onChange={e => setIncludeQrVerification(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-900"
                  />
                  <QrCode className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <span className="font-semibold text-slate-700">QR Verification Code</span>
                </label>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Live Letterhead Preview & Real PDF Viewer */}
          <div className="lg:col-span-7 xl:col-span-7 h-full flex flex-col bg-slate-200/75 overflow-hidden">
            <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100">
                <button
                  type="button"
                  onClick={() => setPreviewMode('html')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                    previewMode === 'html'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Live Letterhead Preview
                </button>
                <button
                  type="button"
                  onClick={handleLoadPdfPreview}
                  disabled={previewLoading}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    previewMode === 'pdf'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{previewLoading ? 'Generating PDF...' : 'Real Official PDF'}</span>
                </button>
              </div>

              <div className="text-xs text-slate-500 flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500">Single-Page A4 Layout</span>
                <span className="text-slate-300">·</span>
                {currentLetter ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Saved · {currentLetter.letterNumber}</span>
                  </span>
                ) : (
                  <span>Preview updates live as you type</span>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex justify-center">
              {previewMode === 'pdf' && pdfBlobUrl ? (
                <div className="w-full h-full min-h-[540px] bg-white rounded-xl border border-slate-300 overflow-hidden shadow-md">
                  <iframe
                    src={pdfBlobUrl}
                    title="Official Council Document PDF"
                    className="w-full h-full border-0"
                  />
                </div>
              ) : (
                <div className="w-full max-w-[760px] bg-white rounded-sm shadow-lg border border-slate-300 p-5 sm:p-7 relative text-slate-800 h-fit">
                  <div className="border-2 border-[#162A4D] p-1">
                    <div className="border border-[#B88A28] p-4 sm:p-6 space-y-4">
                      {/* Header Row */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#162A4D] pb-4">
                        <div className="flex items-start gap-3.5">
                          <img
                            src="/logo.png"
                            alt="Council Logo"
                            className="w-14 h-14 object-contain shrink-0"
                          />
                          <div className="space-y-0.5">
                            <h4 className="font-serif font-bold text-sm sm:text-base text-[#162A4D] uppercase leading-snug">
                              {organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'}
                            </h4>
                            {registrationNumber && (
                              <p className="text-[11px] font-semibold text-[#B88A28]">{registrationNumber}</p>
                            )}
                            <p className="text-[11px] text-slate-600">{organizationAddress}</p>
                            <p className="text-[11px] text-slate-600">
                              {organizationEmail} &nbsp;|&nbsp; {organizationPhone}
                            </p>
                          </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 text-right shrink-0 min-w-[168px]">
                          <span className="text-[9px] font-bold uppercase tracking-widest text-[#B88A28] block">
                            {previewBadgeLabel}
                          </span>
                          <span className="font-mono font-bold text-xs text-[#162A4D] block mt-0.5">
                            {currentLetter?.letterNumber || 'NXG-REC-2026-DRAFT'}
                          </span>
                          <span className="text-[10px] text-slate-500 block mt-0.5">
                            Issued: {formattedIssueDate}
                          </span>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase tracking-wider">
                            {currentLetter?.effectiveStatus || 'VERIFIED'}
                          </span>
                        </div>
                      </div>

                      {/* Title Banner */}
                      <div className="bg-[#162A4D] text-white text-center py-2.5 px-4 rounded-xs">
                        <h5 className="font-serif font-bold text-sm sm:text-base tracking-wide uppercase">
                          {documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION'}
                        </h5>
                        {programOrPurpose && (
                          <p className="text-[11px] text-[#F1D583] mt-0.5">For {programOrPurpose}</p>
                        )}
                      </div>

                      <div className="text-xs font-medium text-slate-700">
                        Date: <strong className="text-slate-900">{formattedIssueDate}</strong>
                      </div>

                      {/* Structured Info Table */}
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#162A4D] mb-1.5">
                          {tableHeading || 'APPLICANT INFORMATION'}
                        </p>
                        <div className="border border-slate-300 divide-y divide-slate-200 text-xs">
                          {[
                            ['Full Name:', [recipientTitle, recipientName].filter(Boolean).join(' ') || '—'],
                            ...(referenceCode ? [['Council Ref Code:', referenceCode]] : []),
                            ...(recipientEmail ? [['Email Address:', recipientEmail]] : []),
                            ...(recipientPhone ? [['Phone Number:', recipientPhone]] : []),
                            ['Location:', location || '—'],
                            ['Nationality:', nationality || '—'],
                            ['Organizational Position:', organizationRole || '—'],
                            [
                              purposeLabel.trim().endsWith(':') ? purposeLabel.trim() : `${purposeLabel.trim()}:`,
                              scholarshipDetail || programOrPurpose || '—'
                            ]
                          ].map(([k, v]) => (
                            <div key={k} className="grid grid-cols-12">
                              <div className="col-span-4 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 border-r border-slate-200">
                                {k}
                              </div>
                              <div className="col-span-8 px-3 py-1.5 text-slate-900">{v}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Addressee & Subject */}
                      <div className="space-y-2 text-xs leading-relaxed">
                        <div className="whitespace-pre-line text-slate-800">
                          <span className="font-semibold block">To:</span>
                          {addressee}
                        </div>
                        <p className="font-bold text-[#162A4D]">Subject: {displaySubject}</p>
                        <p className="text-slate-800">{salutation}</p>
                      </div>

                      {/* Paragraphs */}
                      <div className="space-y-3 text-xs leading-relaxed text-slate-800 text-justify">
                        {previewParagraphs.map((para, idx) => (
                          <p key={idx}>{para}</p>
                        ))}
                      </div>

                      {/* Signature, Stamp & QR Footer */}
                      <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                        <div className="sm:col-span-6 space-y-1 text-xs">
                          <p className="font-medium text-slate-700">Sincerely,</p>
                          <div className="pt-1">
                            {signaturePreviewUrl ? (
                              <img
                                src={signaturePreviewUrl}
                                alt="Authorized Signature"
                                className="h-12 object-contain"
                              />
                            ) : (
                              <div className="h-10 flex items-end font-serif italic text-indigo-950 text-base">
                                {signatoryName || 'Authorized Representative'}
                              </div>
                            )}
                            <div className="border-t border-slate-400 w-52 mt-1 pt-1">
                              <p className="font-bold text-[#162A4D]">{signatoryName || 'Minahil Imran Awan'}</p>
                              <p className="text-[11px] font-semibold text-[#B88A28]">
                                {signatoryTitle || 'Founder & Executive Director'}
                              </p>
                              <p className="text-[11px] text-slate-600">{organizationName}</p>
                              <p className="text-[10px] text-slate-500 mt-1">Official Email: {organizationEmail}</p>
                              <p className="text-[10px] text-slate-500">Contact Number: {organizationPhone}</p>
                              <p className="text-[10px] text-slate-500">Office Address: {organizationAddress}</p>
                            </div>
                          </div>
                        </div>

                        <div className="sm:col-span-3 flex flex-col items-center justify-center">
                          {includeOfficialSeal && (
                            <div className="text-center space-y-1">
                              {stampPreviewUrl ? (
                                <img
                                  src={stampPreviewUrl}
                                  alt="Official Organization Stamp"
                                  className="w-24 h-24 object-contain mx-auto opacity-90"
                                />
                              ) : (
                                <div className="w-20 h-20 rounded-full border-2 border-[#B88A28] flex items-center justify-center text-[9px] font-bold text-[#162A4D] text-center p-2">
                                  OFFICIAL COUNCIL SEAL
                                </div>
                              )}
                              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">
                                Official Stamp
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="sm:col-span-3 flex flex-col items-center sm:items-end justify-end">
                          {includeQrVerification && (
                            <div className="p-2 rounded-lg border border-slate-200 bg-slate-50 text-center space-y-1">
                              <div className="w-16 h-16 mx-auto bg-white border border-slate-200 rounded flex items-center justify-center text-[#162A4D]">
                                <QrCode className="w-11 h-11" />
                              </div>
                              <span className="text-[9px] font-bold uppercase tracking-wider text-[#162A4D] block">
                                Scan to Verify
                              </span>
                              <span className="text-[8px] font-mono text-slate-500 block">
                                {currentLetter?.letterNumber || 'QR Embedded in PDF'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Action Bar */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={printing || saving}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{printing ? 'Preparing Print...' : 'Print A4'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf || saving}
              className="px-3.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'Generating PDF...' : 'Save & Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveOrIssue}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
              <span>{saving ? 'Saving...' : currentLetter ? 'Update Official Letter' : 'Issue Official Letter'}</span>
            </button>

            {onOpenSendEmail && (
              <button
                type="button"
                onClick={handleSaveAndOpenEmail}
                disabled={syncingEmailTrigger || saving}
                className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{syncingEmailTrigger ? 'Preparing...' : 'Save & Send by Email'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
