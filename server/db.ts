import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  User,
  VolunteerApplication,
  Volunteer,
  MembershipApplication,
  CouncilMember,
  Program,
  EventItem,
  NewsItem,
  TeamMember,
  GalleryItem,
  FaqItem,
  ContactMessage,
  WebsiteSettings,
  ActivityLog,
  DashboardStats,
  Meeting,
  MeetingParticipant,
  MeetingMessage,
  MeetingAttendance,
  AdmissionStatus,
  EmailLog,
  SupportConversation,
  SupportChatMessage,
  MeetingCapture,
  IdCardRecord,
  TicketStatus,
  SupportTicketReply,
  SignatoryProfile,
  AppointmentLetter,
  AppointmentLetterStatus,
  EffectiveAppointmentStatus,
  AppointmentType,
  RecommendationLetter,
  RecommendationLetterStatus,
  EffectiveRecommendationStatus,
  EventFormField,
  EventFormFieldType,
  EventRegistrationFormConfig,
  EventRegistration,
  EventRegistrationStatus,
  EventCertificate,
  EventCertificateCategory,
  EventCertificateStatus,
  DonationRecord,
  DonationStatus,
  PaymentRecord,
  PaymentAlertRecord,
  PaymentGatewayConfig,
  PaymentStatus,
  PaymentSourceType,
  PaymentVerificationMethod,
  AdminChatRoomType,
  AdminChatAttachment,
  AdminChatRoom,
  AdminChatMessage,
  AdminChatReadState,
  AdminChatStaffMember,
  ProgramRegistration,
  ProgramRegistrationStatus,
  ShortLink,
  ShortLinkClickEvent,
  ShortLinkCategory,
  AdminAiMessage,
  AdminAiSession,
  AdminPushSubscription,
  DesignationTrack,
  DesignationApplicationStatus,
  DesignationConfig,
  DesignationApplication,
  DesignationApplicationsStats
} from '../src/types.ts';
import * as webpush from 'web-push';
import { normalizeTid } from './paymentParser.ts';
import { sanitizeRichHtmlServer, sanitizeSafeUrl } from '../src/lib/richText.ts';
import {
  createDefaultDesignationsConfig,
  isRestrictedDesignationTitle,
  normalizeDesignationTitle
} from '../src/lib/designations.ts';
import { syncSchemaToMongo, loadOrSeedMongo, mongoUpsert, mongoDelete, mongoDeleteManyByRoomId, mongoClearCollections, isMongoConnected } from './mongo.ts';

const PERSISTENCE_DIR = path.join(process.cwd(), 'data');
const PERSISTENCE_FILE = path.join(PERSISTENCE_DIR, 'persistent_db.json');
const ADMIN_CONFIG_FILE = path.join(PERSISTENCE_DIR, 'admin_credentials.json');

export interface ResolvedAdminCredentials {
  username: string;
  email: string;
  password?: string;
  passwordHash?: string;
  salt?: string;
  source: 'env_file' | 'process_env' | 'admin_config';
}

export function readDirectEnvFile(): Record<string, string> {
  const result: Record<string, string> = {};
  const envFiles = ['.env', '.env.local', '.env.production'];
  for (const f of envFiles) {
    const fullPath = path.join(process.cwd(), f);
    if (fs.existsSync(fullPath)) {
      try {
        const content = fs.readFileSync(fullPath, 'utf-8');
        const lines = content.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eqIdx = trimmed.indexOf('=');
          if (eqIdx !== -1) {
            const key = trimmed.slice(0, eqIdx).trim();
            let val = trimmed.slice(eqIdx + 1).trim();
            if (!val.startsWith('"') && !val.startsWith("'")) {
              const hashIdx = val.indexOf(' #');
              if (hashIdx !== -1) {
                val = val.slice(0, hashIdx).trim();
              }
            }
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
              val = val.slice(1, -1);
            }
            if (val) {
              result[key] = val;
            }
          }
        }
      } catch (err) {
        console.warn(`[EnvReader] Could not read ${f}:`, err);
      }
    }
  }
  return result;
}

export function resolveAdminCredentials(): ResolvedAdminCredentials | null {
  // 1. Check UI/setup saved credentials in admin_credentials.json
  if (fs.existsSync(ADMIN_CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(ADMIN_CONFIG_FILE, 'utf-8'));
      if (data && data.username && (data.passwordHash || (data.password && data.password.trim() !== 'admin123'))) {
        return {
          username: data.username.trim(),
          email: (data.email || 'admin@nexgencouncil.org').trim().toLowerCase(),
          password: data.password ? data.password.trim() : undefined,
          passwordHash: data.passwordHash,
          salt: data.salt,
          source: 'admin_config'
        };
      }
    } catch {}
  }

  // 2. Read direct .env file from disk (only if explicit non-trivial password is provided)
  const fileEnv = readDirectEnvFile();
  const fileUser = fileEnv.ADMIN_USERNAME || fileEnv.ADMIN_USER || fileEnv.SUPERADMIN_USERNAME || fileEnv.ADMIN_NAME;
  const filePass = fileEnv.ADMIN_PASSWORD || fileEnv.ADMIN_PASS || fileEnv.SUPERADMIN_PASSWORD || fileEnv.ADMIN_SECRET;
  const fileEmail = fileEnv.ADMIN_EMAIL || fileEnv.SUPERADMIN_EMAIL;

  if (filePass && filePass.trim() && filePass.trim() !== 'admin123') {
    return {
      username: (fileUser || process.env.ADMIN_USERNAME || 'admin').trim(),
      email: (fileEmail || process.env.ADMIN_EMAIL || 'admin@nexgencouncil.org').trim().toLowerCase(),
      password: filePass.trim(),
      source: 'env_file'
    };
  }

  // 3. Check process.env (only if explicit non-trivial password is provided)
  const procUser = process.env.ADMIN_USERNAME || process.env.ADMIN_USER || process.env.SUPERADMIN_USERNAME;
  const procPass = process.env.ADMIN_PASSWORD || process.env.ADMIN_PASS || process.env.SUPERADMIN_PASSWORD;
  const procEmail = process.env.ADMIN_EMAIL || process.env.SUPERADMIN_EMAIL;

  if (procPass && procPass.trim() && procPass.trim() !== 'admin123') {
    return {
      username: (procUser || 'admin').trim(),
      email: (procEmail || 'admin@nexgencouncil.org').trim().toLowerCase(),
      password: procPass.trim(),
      source: 'process_env'
    };
  }

  // 4. Never fall back to hardcoded default credentials ('admin123'); require first-run setup or env config
  console.warn('[Security] No Super Admin credentials configured yet. Complete initial Super Admin setup in the admin portal or configure strong credentials in .env.');
  return null;
}

export interface DatabaseSchema {
  users: (User & {
    passwordHash: string;
    salt: string;
    tokenVersion?: number;
    twoFactorSecret?: string;
    twoFactorEnabled?: boolean;
    twoFactorBackupCodes?: string[];
  })[];
  applications: VolunteerApplication[];
  volunteers: Volunteer[];
  membershipApplications?: MembershipApplication[];
  members?: CouncilMember[];
  idCardRecords?: IdCardRecord[];
  programs: Program[];
  events: EventItem[];
  news: NewsItem[];
  team: TeamMember[];
  gallery: GalleryItem[];
  faqs?: FaqItem[];
  contacts: ContactMessage[];
  settings: WebsiteSettings;
  activityLogs: ActivityLog[];
  emailLogs?: EmailLog[];
  meetings?: Meeting[];
  meetingParticipants?: MeetingParticipant[];
  meetingMessages?: MeetingMessage[];
  supportConversations?: SupportConversation[];
  meetingCaptures?: MeetingCapture[];
  signatories?: SignatoryProfile[];
  appointmentLetters?: AppointmentLetter[];
  recommendationLetters?: RecommendationLetter[];
  eventRegistrations?: EventRegistration[];
  programRegistrations?: ProgramRegistration[];
  shortLinks?: ShortLink[];
  eventCertificates?: EventCertificate[];
  donations?: DonationRecord[];
  payments?: PaymentRecord[];
  paymentAlerts?: PaymentAlertRecord[];
  adminChatRooms?: AdminChatRoom[];
  adminChatMessages?: AdminChatMessage[];
  adminChatReadStates?: AdminChatReadState[];
  adminAiSessions?: AdminAiSession[];
  pushSubscriptions?: AdminPushSubscription[];
  designationApplications?: DesignationApplication[];
  designationsConfig?: DesignationConfig[];
  vapidKeys?: { publicKey: string; privateKey: string };
  paymentConfig?: PaymentGatewayConfig;
  minValidTokenIssuedAt?: number;
}

const PBKDF2_ITERATIONS_V2 = 120000;
const PBKDF2_ITERATIONS_LEGACY = 1000;

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(32).toString('hex');
  const derived = crypto.pbkdf2Sync(password, s, PBKDF2_ITERATIONS_V2, 64, 'sha512').toString('hex');
  return { hash: `v2$${derived}`, salt: s };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  try {
    const isV2 = hash.startsWith('v2$');
    const iterations = isV2 ? PBKDF2_ITERATIONS_V2 : PBKDF2_ITERATIONS_LEGACY;
    const expectedHex = isV2 ? hash.slice(3) : hash;
    const computedHex = crypto.pbkdf2Sync(password, salt, iterations, 64, 'sha512').toString('hex');
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function createDefaultPaymentConfig(): PaymentGatewayConfig {
  return {
    membershipFeeEnabled: true,
    membershipFeePkr: 2000,
    merchantAccountTitle: 'NexGen Council / Momna Kokab',
    merchantTillNumber: '992191268',
    easypaisaNumber: '03497100560',
    easypaisaTitle: 'Momna Kokab',
    nayapayId: 'minahil2610@nayapay',
    nayapayTitle: 'Minahil Imran',
    nayapayIban: '',
    nayapayQrPayload: '',
    qrImageUrl: '/assets/donation-qr-easypaisa.png',
    merchantCardImageUrl: '/assets/aistudio/WhatsApp_Image_2026-11-25_at_9.04.33_PM_ae4e7388.jpeg',
    autoVerifyEnabled: true,
    allowPendingSubmission: true,
    webhookSecret: crypto.randomBytes(24).toString('hex'),
    webhookAlertCount: 0,
    instructionsText:
      'Scan the Easypaisa Merchant QR code (or save QR to Gallery and upload inside Easypaisa / JazzCash / bank app) to pay the exact Membership Fee, then enter your Transaction ID (TID) to verify.'
  };
}

const defaultSettings: WebsiteSettings = {
  organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
  tagline: 'Cultivating the next generation of visionary female leaders and civic changemakers.',
  heroHeading: 'Empowering Women. Inspiring Youth. Transforming Communities.',
  heroSubheading: 'NexGen Council is an international civil society organization dedicated to accelerating female leadership, youth civic engagement, and socio-economic advancement through rigorous mentorship and grassroots innovation.',
  missionStatement: 'To dismantle socio-economic barriers by providing young women and emerging youth leaders with world-class leadership training, mentorship networks, and platforms to enact systemic change in their communities.',
  visionStatement: 'A globally equitable society where every young woman has the agency, resources, and leadership opportunities to shape policy, enterprise, and social progress.',
  coreValues: [
    { title: 'Inclusivity & Dignity', description: 'Upholding equity, safe learning spaces, and respect for diverse backgrounds across all regional chapters.' },
    { title: 'Ethical Leadership', description: 'Fostering integrity, accountability, and compassionate governance in modern public and corporate life.' },
    { title: 'Civic Innovation', description: 'Empowering grassroots changemakers with modern technology and collaborative problem-solving frameworks.' },
    { title: 'Sustainable Impact', description: 'Building enduring institutional capacity and long-term socio-economic self-reliance.' }
  ],
  historyStatement: 'Founded in 2021 by a coalition of educators, civic leaders, and youth advocates, NexGen Council began as an intensive 30-Day Leadership Series. Today, the organization has mobilized thousands of young women, supported grassroots micro-initiatives, and forged partnerships with international universities and development bodies.',
  stats: {
    volunteersCount: '1,450+',
    beneficiariesCount: '8,200+',
    programsCount: '28',
    communitiesCount: '46'
  },
  contactEmail: 'contact@nexgencouncil.org',
  contactPhone: '+1 (800) 482-9380',
  officeAddress: 'Executive Secretariat, 100 Leadership Plaza, Suite 400, Global District',
  socialLinks: {
    facebook: 'https://facebook.com',
    instagram: 'https://instagram.com',
    linkedin: 'https://linkedin.com',
    twitter: 'https://twitter.com',
    youtube: 'https://youtube.com'
  },
  announcementBanner: {
    enabled: true,
    text: 'Applications are currently open for the 2026 Leadership Development Cohort & Volunteer Network!',
    linkUrl: '#volunteer',
    linkText: 'Apply Now'
  },
  // Footer Customizations
  footerHeading: 'Ready to create transformative community change?',
  footerSubheading: 'Join thousands of emerging leaders and volunteers working across educational equity, women empowerment, and youth civic policy.',
  footerVolunteerButtonText: 'Become a Volunteer',
  footerContactButtonText: 'Contact Us',
  footerSubTitle: 'Women Empowerment & Youth Leadership',
  footerDescription: 'Cultivating the next generation of visionary female leaders and civic changemakers through structured mentorship, skill building, and grassroots advocacy.',
  footerOfficeHours: 'Monday - Friday: 9:00 AM - 6:00 PM (PKT / UTC+5)',
  registrationNumber: 'Registered Civil Society & Non-Profit Initiative #092-2024',
  footerCopyrightText: '© 2026 NexGen Women Empowerment & Youth Leadership Council. All rights reserved.',
  footerBadgeText: 'Non-Governmental Organization • Civic Leadership Initiative',
  // Contact & Legal Visibility On/Off Toggles (Enabled by default, can be toggled in Admin Panel)
  showOfficeAddress: true,
  showContactEmail: true,
  showContactPhone: true,
  showOfficeHours: true,
  showRegistrationNumber: true,
  showSocialLinks: true,
  socialLinksVisibility: {
    facebook: true,
    instagram: true,
    linkedin: true,
    twitter: true,
    youtube: true
  },
  siteUrl: 'https://nexgencouncil.bond',
  metaDescription: 'NexGen Women Empowerment & Youth Leadership Council is an international civil society organization dedicated to accelerating female leadership, youth civic engagement, and socio-economic advancement.',
  googleSiteVerification: '',
  googleAnalyticsId: '',
  directoryHeading: 'Institutional Record & Directory',
  primaryDomains: 'Women Empowerment · Youth Civic Leadership · Mentorship · Policy Dialogue',
  directoryHeadquarters: 'Sialkot, PK',
  showDirectoryCard: true,
  showDirectoryHeading: true,
  showDirectoryHeadquarters: true,
  showOfficialTitle: true,
  showPrimaryDomains: true,
  emailSenderName: 'NexGen Council',
  emailSenderEmail: 'admin@nexgencouncil.bond',
  emailReplyTo: '',
  emailLogoUrl: 'https://i.postimg.cc/5yM8rqz0/logo-(1).png',
  volunteerWhatsappGroupLink: '',
  volunteerWhatsappGroupLinkMale: '',
  volunteerWhatsappGroupLinkFemale: '',
  membershipPortalEnabled: true,
  membershipWhatsappGroupLink: '',
  membershipWhatsappGroupLinkMale: '',
  membershipWhatsappGroupLinkFemale: ''
};

export function getDefaultSeedFaqs(): FaqItem[] {
  const now = '2026-01-15T10:00:00.000Z';
  return [
    {
      id: 'faq-what-is-nexgen',
      category: 'About NexGen Council',
      question: 'What is NexGen Council (NexGen Women Empowerment & Youth Leadership Council)?',
      answer:
        'NexGen Council is an independent civil society leadership council dedicated to women empowerment, youth leadership development, civic advocacy, and grassroots community service across Pakistan and international chapters.',
      displayOrder: 1,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-leadership-headquarters',
      category: 'About NexGen Council',
      question: 'Where is NexGen Council headquartered and how is it governed?',
      answer:
        'Headquartered in Sialkot, Punjab, Pakistan, NexGen Council operates through an executive leadership board, department heads, program coordinators, and regional volunteer chapters governed by transparent institutional standards.',
      displayOrder: 2,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-founded-vision',
      category: 'About NexGen Council',
      question: 'What core impact areas guide NexGen Council initiatives?',
      answer:
        'Every initiative advances four foundational pillars: Education access & literacy, Community Healthcare outreach, Emergency Community Support, and Women & Youth Economic & Leadership Empowerment.',
      displayOrder: 3,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-volunteer-apply',
      category: 'Volunteers & Member ID',
      question: 'How can women and youth apply to join or volunteer with NexGen Council?',
      answer:
        'Complete the online application form on the Join as Volunteer page (/volunteer) with your background, skills, and preferred focus area. Every application is reviewed by the Council Secretariat.',
      displayOrder: 4,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-track-application',
      category: 'Volunteers & Member ID',
      question: 'How do I check the review status of my volunteer application?',
      answer:
        'Visit the Track Application page (/track) and enter your Application Reference ID or registered email address to view real-time status updates from Pending Review to Approved.',
      displayOrder: 5,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-member-id-card',
      category: 'Volunteers & Member ID',
      question: 'How do approved members download their official NexGen Member ID Card?',
      answer:
        'Once approved, open the Track Application portal (/track), look up your application, upload a clear portrait photo if requested, and download your official NexGen Council Member ID Card directly in PDF format.',
      displayOrder: 6,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-programs-offered',
      category: 'Programs & Events',
      question: 'What is the 30-Day Leadership Series and what other programs are offered?',
      answer:
        'Our flagship 30-Day Leadership Development Series covers public policy, ethical leadership, communication strategy, and community project execution, alongside Women in Tech workshops and entrepreneurship cohorts listed at /programs.',
      displayOrder: 7,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-events-rsvp',
      category: 'Programs & Events',
      question: 'How do I register or RSVP for upcoming conferences and workshops?',
      answer:
        'Explore upcoming workshops and leadership summits at /events, open any event card to view venue details and available seat capacity, and submit your Delegate RSVP online to confirm attendance or join the waitlist.',
      displayOrder: 8,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-certificates',
      category: 'Programs & Events',
      question: 'Do cohort fellows and active volunteers receive official certificates?',
      answer:
        'Yes. Participants who complete leadership cohorts, training workshops, or verified volunteer terms receive official NexGen Council completion or service recognition certificates recorded by the Secretariat.',
      displayOrder: 9,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-donate-how-utilization',
      category: 'Donations & Partnerships',
      question: 'How can I donate to NexGen Council and how are funds utilized?',
      answer:
        'You can donate securely via NayaPay (Minahil Imran · minahil2610@nayapay), the official Easypaisa Digital Bank / RAAST Merchant QR (Merchant Till Number: 992191268), or Easypaisa (Momna Kokab · 03497100560) on /donate. Every rupee directly funds Education, Healthcare, Community Support, and Women & Youth Empowerment.',
      displayOrder: 10,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-donate-receipt-minimum',
      category: 'Donations & Partnerships',
      question: 'Is there a minimum donation amount, and how do I get a confirmation receipt?',
      answer:
        'No contribution is too small — every rupee helps create positive change. After sending your gift, submit your email, amount, and Transaction ID (TID) on /donate to receive an official Secretariat confirmation reference.',
      displayOrder: 11,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'faq-partnerships-contact',
      category: 'Donations & Partnerships',
      question: 'How can schools, universities, NGOs, or sponsors partner with NexGen Council?',
      answer:
        'Educational institutions, NGOs, and corporate sponsors can submit co-hosting proposals, mentorship partnerships, or in-kind support requests via the Contact Secretariat portal at /contact.',
      displayOrder: 12,
      active: true,
      createdAt: now,
      updatedAt: now
    }
  ];
}

function getSeedData(): DatabaseSchema {
  const adminCreds = resolveAdminCredentials();
  const users: DatabaseSchema['users'] = [];

  if (adminCreds && (adminCreds.passwordHash || adminCreds.password)) {
    const superAdmin =
      adminCreds.passwordHash && adminCreds.salt
        ? { hash: adminCreds.passwordHash, salt: adminCreds.salt }
        : hashPassword(adminCreds.password!);

    users.push({
      id: 'usr_super_1',
      username: adminCreds.username,
      name: 'Executive Director (Super Admin)',
      email: adminCreds.email,
      role: 'SUPER_ADMIN',
      avatar: '/logo.png',
      createdAt: '2025-01-10T10:00:00.000Z',
      passwordHash: superAdmin.hash,
      salt: superAdmin.salt,
      tokenVersion: 1
    });
  }

  return {
    users,
    applications: [],
    volunteers: [],
    membershipApplications: [],
    members: [],
    programs: [
      {
        id: 'prg_1',
        title: '30-Day Leadership Development Series',
        slug: '30-day-leadership-development-series',
        category: 'Leadership & Civic Action',
        shortDescription: 'Our flagship accelerated cohort program designed to transform young women into self-aware, articulate, and action-oriented civic leaders.',
        fullDescription: 'The 30-Day Leadership Development Series is the foundational initiative of NexGen Council. Through 30 immersive days of daily modules, guest executive masterclasses, peer group circles, and civic capstone projects, participants discover their leadership voice, develop strategic negotiation techniques, and build lifelong professional solidarity networks.',
        coverImage: 'https://images.unsplash.com/photo-1573497491768-dccce02ce85f?w=900&auto=format&fit=crop&q=80',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        featured: true,
        status: 'Published',
        targetAudience: 'Young women aged 18-28 passionate about public service, social innovation, and leadership.',
        curriculumHighlights: [
          'Module 1: Emotional Intelligence & Authentic Self-Leadership',
          'Module 2: Strategic Communication & Public Narrative',
          'Module 3: Project Design, Budgeting & Community Needs Assessment',
          'Module 4: Coalition Building, Advocacy & Institutional Governance',
          'Module 5: Capstone Showcase & Certificate of Distinction'
        ],
        createdAt: '2026-01-05T08:00:00.000Z'
      },
      {
        id: 'prg_2',
        title: 'Women in Tech & Emerging AI Fellowship',
        slug: 'women-in-tech-emerging-ai-fellowship',
        category: 'Technology & STEM',
        shortDescription: 'Pairing aspiring women technologists with senior industry engineers to build open-source civic technology and AI-driven social interventions.',
        fullDescription: 'Bridging the gender gap in cutting-edge computing. The Women in Tech & Emerging AI Fellowship offers comprehensive hands-on training in modern software engineering, data analysis, and generative AI systems, matched with 1-on-1 industry mentorship from global tech leaders.',
        coverImage: 'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=900&auto=format&fit=crop&q=80',
        startDate: '2026-05-15',
        endDate: '2026-08-15',
        featured: true,
        status: 'Published',
        targetAudience: 'Female university students, recent graduates, and career-switchers in STEM disciplines.',
        curriculumHighlights: [
          'Modern Full-Stack Architectures & Cloud Deployments',
          'Responsible AI & Machine Learning Workflows',
          'Technical Interview Preparation & Portfolio Building',
          'Executive Mentorship Circles with Senior Female CTOs'
        ],
        createdAt: '2026-01-12T09:30:00.000Z'
      },
      {
        id: 'prg_3',
        title: 'Grassroots Economic Independence & Entrepreneurship',
        slug: 'grassroots-economic-independence',
        category: 'Economic Empowerment',
        shortDescription: 'Micro-grant funding, financial literacy, and digital commerce workshops for women micro-entrepreneurs in peri-urban communities.',
        fullDescription: 'Targeting economic vulnerability at its roots. This program empowers women artisans, home bakers, and service creators with mobile banking skills, bookkeeping fundamentals, product branding, and direct seed grants to scale sustainable micro-enterprises.',
        coverImage: 'https://images.unsplash.com/photo-1556740758-90de374c12ad?w=900&auto=format&fit=crop&q=80',
        startDate: '2026-06-01',
        endDate: '2026-09-30',
        featured: true,
        status: 'Published',
        targetAudience: 'Women entrepreneurs seeking to formalize and digitize their micro-enterprises.',
        curriculumHighlights: [
          'Digital Banking, E-Wallets & Micro-Credit Literacy',
          'Social Commerce & Customer Relationship Building',
          'Inventory Management & Sustainable Cashflow',
          'Seed Capital Competition with Seed Micro-Grants'
        ],
        createdAt: '2026-01-20T10:15:00.000Z'
      },
      {
        id: 'prg_4',
        title: 'Youth Civic Policy & Parliamentary Fellowship',
        slug: 'youth-civic-policy-fellowship',
        category: 'Civic Engagement',
        shortDescription: 'Equipping youth representatives with legislative drafting skills, debate etiquette, and direct interaction with policymakers.',
        fullDescription: 'An immersive fellowship providing deep exposure into public policy formulating, stakeholder consensus building, and sustainable municipal governance. Fellows shadow civil servants and draft whitepapers presented to provincial authorities.',
        coverImage: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?w=900&auto=format&fit=crop&q=80',
        startDate: '2026-07-01',
        endDate: '2026-10-31',
        featured: false,
        status: 'Published',
        targetAudience: 'Youth advocates, law students, and emerging public administration scholars.',
        curriculumHighlights: [
          'Comparative Constitutional Law & Human Rights Norms',
          'Evidence-Based Policy Analysis & Qualitative Field Research',
          'Simulated Youth Parliamentary Debates & Bill Drafting',
          'Delegation Visits to Government Ministries'
        ],
        createdAt: '2026-02-01T14:00:00.000Z'
      }
    ],
    events: [
      {
        id: 'evt_1',
        title: 'Annual Women Leadership & Social Innovation Summit 2026',
        category: 'Conference',
        description: 'Our premier annual flagship gathering bringing together over 500 delegates, diplomats, grassroots activists, and industry trailblazers for visionary keynotes, breakout strategy workshops, and the NexGen Young Changemaker Awards.',
        image: 'https://images.unsplash.com/photo-1511578314322-379afb476865?w=900&auto=format&fit=crop&q=80',
        date: '2026-05-18',
        time: '09:00 AM - 05:00 PM',
        location: 'Grand Convention Hall, Diplomatic Enclave & Live Streamed Globally',
        isVirtual: false,
        registrationUrl: '#volunteer',
        status: 'Upcoming',
        capacity: 500,
        registeredCount: 385
      },
      {
        id: 'evt_2',
        title: 'Interactive Masterclass: Breaking the Glass Ceiling in Public Governance',
        category: 'Masterclass',
        description: 'An executive seminar led by former parliamentarians and legal experts exploring institutional strategies to overcome systemic barriers and foster inclusive policy formulation.',
        image: 'https://images.unsplash.com/photo-1524178232363-1fb2b075b655?w=900&auto=format&fit=crop&q=80',
        date: '2026-04-12',
        time: '03:00 PM - 05:30 PM',
        location: 'NexGen Innovation Hub & Zoom Live',
        isVirtual: true,
        registrationUrl: '#volunteer',
        status: 'Upcoming',
        capacity: 250,
        registeredCount: 198
      },
      {
        id: 'evt_3',
        title: 'Grassroots Community Health & Wellness Clinic',
        category: 'Community Outreach',
        description: 'Mobile community medical camp offering free preventive health screenings, mental health counselling, and maternal health kits for over 400 families.',
        image: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=900&auto=format&fit=crop&q=80',
        date: '2026-03-22',
        time: '10:00 AM - 04:00 PM',
        location: 'Community Center, Sector 8-A',
        isVirtual: false,
        registrationUrl: '#volunteer',
        status: 'Upcoming',
        capacity: 400,
        registeredCount: 310
      },
      {
        id: 'evt_4',
        title: 'Graduation Ceremony: 30-Day Leadership Cohort IV',
        category: 'Graduation',
        description: 'Celebrating 120 remarkable graduates who completed our intensive leadership and community development curriculum with honors.',
        image: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=900&auto=format&fit=crop&q=80',
        date: '2025-12-10',
        time: '04:00 PM - 07:00 PM',
        location: 'National Library Auditorium',
        isVirtual: false,
        status: 'Past',
        capacity: 300,
        registeredCount: 300
      }
    ],
    news: [
      {
        id: 'news_1',
        title: 'NexGen Council Expands 30-Day Leadership Cohorts to Five New Districts',
        slug: 'nexgen-expands-leadership-cohorts-new-districts',
        category: 'Expansion',
        author: 'Council Media Office',
        authorRole: 'Communications Directorate',
        coverImage: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=900&auto=format&fit=crop&q=80',
        summary: 'In response to record participation, NexGen Council announces formal expansion across 5 additional regional zones with dedicated community hubs.',
        content: 'NexGen Women Empowerment & Youth Leadership Council is proud to announce the regional rollout of our signature civic leadership curriculum across five new metropolitan and peri-urban districts. Supported by our growing cadre of trained volunteer mentors and educational partners, this expansion will open up access for more than 2,000 new female participants over the next twelve months.',
        publishedAt: '2026-03-01T12:00:00.000Z',
        status: 'Published',
        featured: true
      },
      {
        id: 'news_2',
        title: 'Global Youth Solidarity Accord Signed with International Partners',
        slug: 'global-youth-solidarity-accord-signed',
        category: 'Partnership',
        author: 'Sarah Jenkins',
        authorRole: 'Senior Program Coordinator',
        coverImage: 'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?w=900&auto=format&fit=crop&q=80',
        summary: 'A new bilateral cooperation framework unlocks global exchange fellowships and research grants for NexGen youth leaders.',
        content: 'During the international NGO Forum on Youth and Gender Equality, NexGen Council formalized a long-term cooperation charter with youth leadership foundations across North America, Europe, and South Asia. The framework provides funding for cross-border research sabbaticals, virtual debate exchanges, and institutional mentorship.',
        publishedAt: '2026-02-18T10:00:00.000Z',
        status: 'Published',
        featured: false
      },
      {
        id: 'news_3',
        title: 'Spotlight on Grassroots Impact: Meet the 2025 NexGen Community Fellows',
        slug: 'spotlight-on-grassroots-impact-2025-fellows',
        category: 'Stories',
        author: 'Fatima Zahra',
        authorRole: 'Head of Volunteer Engagement',
        coverImage: 'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=900&auto=format&fit=crop&q=80',
        summary: 'Discover how four alumni transformed their communities through micro-water purification, digital libraries, and youth advocacy circles.',
        content: 'From creating mobile coding caravans in rural villages to launching community grievance redressal channels for female workers, our 2025 fellows demonstrate the immense transformative power of intentional, values-driven youth leadership.',
        publishedAt: '2026-01-29T14:30:00.000Z',
        status: 'Published',
        featured: false
      }
    ],
    team: [
      {
        id: 'tm_1',
        name: 'Dr. Nisha Aslam',
        position: 'Founder & Executive President',
        department: 'Executive Directorate',
        bio: 'Visionary educator, international development practitioner, and human rights advocate with over 15 years championing equitable gender policies and youth civic leadership across the region.',
        image: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=600&auto=format&fit=crop&q=80',
        displayOrder: 1,
        active: true,
        linkedinUrl: 'https://linkedin.com',
        twitterUrl: 'https://twitter.com',
        email: 'president@nexgencouncil.org'
      },
      {
        id: 'tm_2',
        name: 'Fatima Zahra',
        position: 'Director of Volunteer Operations & Youth Networks',
        department: 'Operations',
        bio: 'Community organizer and certified youth leadership trainer who has structured volunteer networks across 30+ regional chapters with an emphasis on safe, inclusive civic spaces.',
        image: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=600&auto=format&fit=crop&q=80',
        displayOrder: 2,
        active: true,
        linkedinUrl: 'https://linkedin.com',
        email: 'fatima.z@nexgencouncil.org'
      },
      {
        id: 'tm_3',
        name: 'Sarah Jenkins',
        position: 'Head of Strategic Programs & Curriculum',
        department: 'Academics & Strategy',
        bio: 'Curriculum specialist and former university lecturer focusing on experiential pedagogy, public speaking, and institutional governance.',
        image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80',
        displayOrder: 3,
        active: true,
        linkedinUrl: 'https://linkedin.com',
        email: 'sarah.j@nexgencouncil.org'
      },
      {
        id: 'tm_4',
        name: 'Ayla Malik',
        position: 'Director of Partnerships & Resource Mobilization',
        department: 'Partnerships',
        bio: 'Philanthropy strategist and institutional liaison specialized in multilateral donor cooperation, corporate sustainability, and social impact bonds.',
        image: 'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?w=600&auto=format&fit=crop&q=80',
        displayOrder: 4,
        active: true,
        linkedinUrl: 'https://linkedin.com',
        email: 'partnerships@nexgencouncil.org'
      }
    ],
    gallery: [
      {
        id: 'gal_1',
        title: '30-Day Leadership Cohort Masterclass on Public Speaking',
        category: 'Workshops',
        imageUrl: 'https://images.unsplash.com/photo-1511578314322-379afb476865?w=900&auto=format&fit=crop&q=80',
        date: '2026-02-15',
        displayOrder: 1
      },
      {
        id: 'gal_2',
        title: 'Women in Tech Civic Coding Hackathon',
        category: 'Technology',
        imageUrl: 'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=900&auto=format&fit=crop&q=80',
        date: '2026-01-20',
        displayOrder: 2
      },
      {
        id: 'gal_3',
        title: 'Annual Youth Leadership Summit Keynote Session',
        category: 'Summit',
        imageUrl: 'https://images.unsplash.com/photo-1475721027785-f74eccf877e2?w=900&auto=format&fit=crop&q=80',
        date: '2025-11-18',
        displayOrder: 3
      },
      {
        id: 'gal_4',
        title: 'Community Health Camp Volunteer Mobilization',
        category: 'Outreach',
        imageUrl: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=900&auto=format&fit=crop&q=80',
        date: '2025-10-05',
        displayOrder: 4
      },
      {
        id: 'gal_5',
        title: 'Fellows Group Discussion & Policy Drafting',
        category: 'Workshops',
        imageUrl: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=900&auto=format&fit=crop&q=80',
        date: '2025-09-12',
        displayOrder: 5
      },
      {
        id: 'gal_6',
        title: 'Graduation Day Honors & Certificate Presentation',
        category: 'Ceremony',
        imageUrl: 'https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=900&auto=format&fit=crop&q=80',
        date: '2025-08-30',
        displayOrder: 6
      }
    ],
    faqs: getDefaultSeedFaqs(),
    idCardRecords: [],
    contacts: [],
    settings: defaultSettings,
    activityLogs: [],
    emailLogs: [],
    meetings: [],
    meetingParticipants: [],
    meetingMessages: [],
    meetingCaptures: [],
    supportConversations: [],
    signatories: [],
    appointmentLetters: [],
    recommendationLetters: [],
    eventRegistrations: [],
    programRegistrations: [],
    shortLinks: [],
    eventCertificates: [],
    donations: [],
    payments: [],
    paymentAlerts: [],
    paymentConfig: createDefaultPaymentConfig(),
    designationApplications: [],
    designationsConfig: createDefaultDesignationsConfig()
  };
}

class Database {
  private data: DatabaseSchema;

  private ensureMeetingArrays() {
    if (!this.data.membershipApplications) this.data.membershipApplications = [];
    if (!this.data.members) this.data.members = [];
    if (!this.data.meetings) this.data.meetings = [];
    if (!this.data.meetingParticipants) this.data.meetingParticipants = [];
    if (!this.data.meetingMessages) this.data.meetingMessages = [];
    if (!this.data.emailLogs) this.data.emailLogs = [];
    if (!this.data.supportConversations) this.data.supportConversations = [];
    if (!this.data.meetingCaptures) this.data.meetingCaptures = [];
    if (!this.data.idCardRecords) this.data.idCardRecords = [];
    if (!Array.isArray(this.data.adminChatRooms)) this.data.adminChatRooms = [];
    if (!Array.isArray(this.data.adminChatMessages)) this.data.adminChatMessages = [];
    if (!Array.isArray(this.data.adminChatReadStates)) this.data.adminChatReadStates = [];
    if (!Array.isArray(this.data.adminAiSessions)) this.data.adminAiSessions = [];
    if (!Array.isArray(this.data.pushSubscriptions)) this.data.pushSubscriptions = [];
    if (this.data.adminChatRooms.length === 0) {
      const now = new Date().toISOString();
      this.data.adminChatRooms.push({
        id: 'chat_room_general',
        type: 'public',
        name: 'General Secretariat',
        topic: 'Council-wide announcements, coordination & daily operations across all staff.',
        createdBy: 'usr_super_1',
        createdByName: 'Executive Secretariat',
        memberIds: [],
        createdAt: now,
        updatedAt: now
      });
    }
    if (!Array.isArray(this.data.signatories)) {
      this.data.signatories = [];
    }
    if (this.data.signatories.length === 0) {
      const now = new Date().toISOString();
      this.data.signatories.push({
        id: 'sig_exec_default',
        name: 'Executive Director',
        title: 'Executive Director — Council Secretariat',
        roleType: 'Executive Director',
        department: 'Council Secretariat',
        hasSignatureImage: false,
        hasStampImage: false,
        active: true,
        isDefault: true,
        allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER'],
        createdAt: now,
        updatedAt: now,
        updatedBy: 'System Initialization'
      });
    }
    if (!Array.isArray(this.data.appointmentLetters)) {
      this.data.appointmentLetters = [];
    }
    if (!Array.isArray(this.data.recommendationLetters)) {
      this.data.recommendationLetters = [];
    }
    if (!Array.isArray(this.data.faqs)) {
      this.data.faqs = getDefaultSeedFaqs();
    }
    if (!Array.isArray(this.data.eventRegistrations)) {
      this.data.eventRegistrations = [];
    }
    if (!Array.isArray(this.data.programRegistrations)) {
      this.data.programRegistrations = [];
    }
    if (!Array.isArray(this.data.shortLinks)) {
      this.data.shortLinks = [];
    }
    if (!Array.isArray(this.data.eventCertificates)) {
      this.data.eventCertificates = [];
    }
    if (!Array.isArray(this.data.designationApplications)) {
      this.data.designationApplications = [];
    }
    const defaultDesignations = createDefaultDesignationsConfig();
    if (!Array.isArray(this.data.designationsConfig) || this.data.designationsConfig.length === 0) {
      this.data.designationsConfig = defaultDesignations;
    } else {
      // Enforce that all 5 restricted executive roles remain present and hard-locked
      const existingNorms = new Set(this.data.designationsConfig.map(d => normalizeDesignationTitle(d.title)));
      this.data.designationsConfig = this.data.designationsConfig.map(d => {
        if (isRestrictedDesignationTitle(d.title) || d.isRestricted) {
          return { ...d, isRestricted: true, isActive: false };
        }
        return d;
      });
      for (const def of defaultDesignations.filter(d => d.isRestricted)) {
        if (!existingNorms.has(normalizeDesignationTitle(def.title))) {
          this.data.designationsConfig.push(def);
        }
      }
    }
    if (!Array.isArray(this.data.donations)) {
      this.data.donations = [];
    }
    if (!Array.isArray(this.data.payments)) {
      this.data.payments = [];
    }
    if (!Array.isArray(this.data.paymentAlerts)) {
      this.data.paymentAlerts = [];
    }
    if (!this.data.paymentConfig) {
      this.data.paymentConfig = createDefaultPaymentConfig();
    } else {
      const defaults = createDefaultPaymentConfig();
      const rawCfg: any = { ...defaults, ...this.data.paymentConfig };
      delete rawCfg.jazzcashNumber;
      delete rawCfg.jazzcashTitle;
      if (!rawCfg.nayapayId) rawCfg.nayapayId = defaults.nayapayId;
      if (!rawCfg.nayapayTitle) rawCfg.nayapayTitle = defaults.nayapayTitle;
      if (rawCfg.qrImageUrl === '/assets/nayapay-donation-qr.png') {
        rawCfg.qrImageUrl = defaults.qrImageUrl;
      }
      this.data.paymentConfig = {
        ...rawCfg,
        webhookSecret:
          this.data.paymentConfig.webhookSecret && this.data.paymentConfig.webhookSecret.length >= 24
            ? this.data.paymentConfig.webhookSecret
            : defaults.webhookSecret
      };
    }
    this.backfillLegacyDonationsFromContacts();
  }

  private backfillLegacyDonationsFromContacts() {
    if (!Array.isArray(this.data.contacts) || !Array.isArray(this.data.donations)) return;
    const causeMap: Record<string, string> = {
      'women-empowerment': 'Women Leadership & Micro-Enterprise',
      'youth-scholarships': 'Youth Leadership & Scholarships',
      'flood-relief': 'Emergency Relief & Community Aid',
      'civic-advocacy': 'Civic Education & Grassroots Camps'
    };

    let changed = false;
    for (const c of this.data.contacts) {
      const subj = String(c.subject || '');
      const msg = String(c.message || '');
      const isDonationContact =
        subj.startsWith('Donation Confirmation') || msg.includes('Donation Confirmation Record');
      if (!isDonationContact) continue;

      const legacyId = `don_legacy_${c.id}`;
      const alreadyExists = this.data.donations.some(
        d => d.id === legacyId || d.legacyContactId === c.id
      );
      if (alreadyExists) continue;

      const causeMatch = msg.match(/Cause Pillar:\s*(.+)/i);
      const amountMatch = msg.match(/Amount:\s*PKR\s*([\d,]+(?:\.\d+)?)/i) || subj.match(/PKR\s*([\d,]+(?:\.\d+)?)/i);
      const channelMatch = msg.match(/Payment Channel:\s*(.+)/i);
      const tidMatch = msg.match(/Transaction ID\s*\/\s*TID:\s*(.+)/i);
      const noteMatch = msg.match(/Donor Note:\s*([\s\S]+)/i);

      const rawCauseId = (causeMatch?.[1] || 'women-empowerment').trim();
      const causeTitle = causeMap[rawCauseId] || rawCauseId;
      const parsedAmount = Number(String(amountMatch?.[1] || '0').replace(/,/g, '')) || 0;
      const rawTid = (tidMatch?.[1] || '').trim();
      const cleanTid = rawTid && rawTid.toLowerCase() !== 'not provided' ? rawTid : undefined;
      const createdIso = c.createdAt || new Date().toISOString();
      const year = new Date(createdIso).getFullYear() || new Date().getFullYear();
      const shortSuffix = String(c.id).replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase().padStart(4, '0');

      const record: DonationRecord = {
        id: legacyId,
        referenceCode: `NXG-DON-${year}-${shortSuffix}`,
        donorName: c.name || 'Donor',
        donorEmail: c.email || '',
        donorPhone: c.phone || undefined,
        causeId: rawCauseId,
        causeTitle,
        amountPkr: parsedAmount,
        paymentMethod: (channelMatch?.[1] || 'Direct Transfer').trim(),
        transactionId: cleanTid,
        donorNote: noteMatch?.[1]?.trim() || undefined,
        status: 'Pending Verification',
        source: 'Legacy Sync',
        legacyContactId: c.id,
        createdAt: createdIso,
        updatedAt: createdIso
      };

      this.data.donations.push(record);
      changed = true;
    }

    if (changed) {
      this.data.donations.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
  }

  constructor() {
    // If a persistent snapshot exists on disk, load it so restarts/rebuilds keep user modifications
    if (fs.existsSync(PERSISTENCE_FILE)) {
      try {
        const raw = fs.readFileSync(PERSISTENCE_FILE, 'utf-8');
        this.data = JSON.parse(raw);
        console.log('[Database] Loaded existing persistent records from disk cache.');
      } catch {
        this.data = getSeedData();
      }
    } else {
      this.data = getSeedData();
    }
    this.ensureMeetingArrays();
    // Only seed a Super Admin if none exists yet; NEVER overwrite already-set DB credentials
    this.syncSuperAdminFromEnv({ persistOnInit: false });
  }

  public async initFromMongo(): Promise<void> {
    try {
      if (isMongoConnected()) {
        this.data = await loadOrSeedMongo(this.data);
        this.ensureMeetingArrays();
        this.syncSuperAdminFromEnv({ persistOnInit: true });
        this.saveToFile(this.data);
        console.log('[Database] Synchronized state with real-time MongoDB collections.');
      } else {
        this.syncSuperAdminFromEnv({ persistOnInit: true });
      }
    } catch (err: any) {
      console.warn('[Database] Sync with MongoDB error:', err.message);
    }
  }

  private writeAdminConfigSnapshot(user: DatabaseSchema['users'][0]) {
    try {
      if (!fs.existsSync(PERSISTENCE_DIR)) {
        fs.mkdirSync(PERSISTENCE_DIR, { recursive: true });
      }
      fs.writeFileSync(
        ADMIN_CONFIG_FILE,
        JSON.stringify(
          {
            username: user.username,
            email: user.email,
            passwordHash: user.passwordHash,
            salt: user.salt,
            updatedAt: new Date().toISOString()
          },
          null,
          2
        ),
        { encoding: 'utf-8', mode: 0o600 }
      );
    } catch (err) {
      console.warn('[Database] Could not sync admin_credentials.json:', err);
    }
  }

  public needsInitialAdminSetup(): boolean {
    return !this.data.users.some(u => u.role === 'SUPER_ADMIN');
  }

  public getActiveSuperAdminInfo(): {
    username: string;
    email: string;
    source: 'database' | ResolvedAdminCredentials['source'] | 'setup_pending';
    isCustomConfigured: boolean;
    needsSetup: boolean;
  } {
    const existing = this.data.users.find(u => u.role === 'SUPER_ADMIN' || u.id === 'usr_super_1');
    if (existing) {
      return {
        username: existing.username,
        email: existing.email,
        source: 'database',
        isCustomConfigured: true,
        needsSetup: false
      };
    }
    const creds = resolveAdminCredentials();
    if (!creds) {
      return {
        username: '',
        email: '',
        source: 'setup_pending',
        isCustomConfigured: false,
        needsSetup: true
      };
    }
    return {
      username: creds.username,
      email: creds.email,
      source: creds.source,
      isCustomConfigured: true,
      needsSetup: false
    };
  }

  public setupInitialSuperAdmin(input: {
    username: string;
    password: string;
    email: string;
    name?: string;
  }) {
    if (!this.needsInitialAdminSetup()) {
      throw new Error('Initial Super Admin account has already been configured.');
    }

    const username = (input.username || '').trim().toLowerCase();
    const password = (input.password || '').trim();
    const email = (input.email || '').trim().toLowerCase();
    const name = (input.name || 'Executive Director (Super Admin)').trim().slice(0, 80);

    if (!username || username.length < 3 || username.length > 40 || !/^[a-z0-9._-]+$/.test(username)) {
      throw new Error('Username must be 3–40 characters (letters, numbers, dots, underscores, hyphens).');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('A valid administrator email address is required.');
    }
    if (password.length < 10) {
      throw new Error('Super Admin password must be at least 10 characters long.');
    }
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[\d\W_]/.test(password)) {
      throw new Error('Password must include uppercase, lowercase, and at least one number or symbol.');
    }
    if (/^(admin123|password|password123|12345678|qwerty123|nexgen123)/i.test(password)) {
      throw new Error('Please choose a stronger, non-trivial Super Admin password.');
    }

    const hashed = hashPassword(password);
    const superAdmin: DatabaseSchema['users'][0] = {
      id: 'usr_super_1',
      username,
      name,
      email,
      role: 'SUPER_ADMIN',
      avatar: '/logo.png',
      createdAt: new Date().toISOString(),
      passwordHash: hashed.hash,
      salt: hashed.salt,
      tokenVersion: 1
    };

    this.data.users.unshift(superAdmin);
    this.writeAdminConfigSnapshot(superAdmin);
    this.save();
    mongoUpsert('users', superAdmin.id, superAdmin).catch(() => {});
    return this.toSafeUser(superAdmin);
  }

  /**
   * Non-destructive Super Admin initializer:
   * Only seeds initial Super Admin when ZERO Super Admin exists and explicit env/config credentials exist.
   * Never seeds default weak passwords ('admin123').
   */
  public syncSuperAdminFromEnv(options?: { persistOnInit?: boolean }) {
    const persist = options?.persistOnInit !== false;
    let superAdmin = this.data.users.find(
      u => u.role === 'SUPER_ADMIN' || u.id === 'usr_super_1'
    );

    if (superAdmin) {
      superAdmin.role = 'SUPER_ADMIN';
      if (!superAdmin.tokenVersion) superAdmin.tokenVersion = 1;
      if (persist) {
        this.writeAdminConfigSnapshot(superAdmin);
      }
      return superAdmin;
    }

    const creds = resolveAdminCredentials();
    if (!creds || (!creds.passwordHash && !creds.password)) {
      return null;
    }

    const { hash, salt } =
      creds.passwordHash && creds.salt
        ? { hash: creds.passwordHash, salt: creds.salt }
        : hashPassword(creds.password!);

    superAdmin = {
      id: 'usr_super_1',
      username: creds.username,
      name: 'Executive Director (Super Admin)',
      email: creds.email,
      role: 'SUPER_ADMIN',
      avatar: '/logo.png',
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      salt,
      tokenVersion: 1
    };
    this.data.users.unshift(superAdmin);

    if (persist) {
      this.writeAdminConfigSnapshot(superAdmin);
      this.save();
      mongoUpsert('users', superAdmin.id, superAdmin).catch(() => {});
    }
    return superAdmin;
  }

  private save(dataToSave?: DatabaseSchema) {
    try {
      const data = dataToSave || this.data;
      this.saveToFile(data);
      // Persist directly and asynchronously into MongoDB collections
      syncSchemaToMongo(data).catch(() => {});
    } catch (e) {
      console.error('Error saving data:', e);
    }
  }

  private saveToFile(data: DatabaseSchema) {
    try {
      if (!fs.existsSync(PERSISTENCE_DIR)) {
        fs.mkdirSync(PERSISTENCE_DIR, { recursive: true, mode: 0o700 });
      }
      fs.writeFileSync(PERSISTENCE_FILE, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch (err) {
      console.error('[Database] Failed to write persistent backup file:', err);
    }
  }

  public async syncAllToMongo() {
    return syncSchemaToMongo(this.data);
  }

  public async purgeMockData() {
    this.data.programs = [];
    this.data.events = [];
    this.data.news = [];
    this.data.team = [];
    this.data.gallery = [];
    this.save();
    await mongoClearCollections(['programs', 'events', 'news', 'team', 'gallery']);
    this.logActivity({
      userId: 'usr_super_1',
      userName: 'Super Admin',
      userRole: 'SUPER_ADMIN',
      action: 'PURGE_MOCK_DATA',
      entityType: 'DATABASE',
      details: 'Purged all demo mock records (clean slate database)'
    });
    return { success: true, message: 'All demo and mock records have been permanently cleared from database.' };
  }

  private toSafeUser(user: DatabaseSchema['users'][0]): User {
    const {
      passwordHash: _p,
      salt: _s,
      twoFactorSecret: _sec,
      twoFactorBackupCodes: backupCodes,
      ...rest
    } = user;
    return {
      ...rest,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      twoFactorBackupCodesRemaining: Array.isArray(backupCodes) ? backupCodes.length : 0
    };
  }

  // --- Auth & Users ---
  getUsers() {
    return this.data.users.map(u => this.toSafeUser(u));
  }

  getUserById(id: string) {
    const user = this.data.users.find(u => u.id === id);
    if (!user) return null;
    return this.toSafeUser(user);
  }

  getUser2faInternal(userId: string) {
    const user = this.data.users.find(u => u.id === userId);
    if (!user) return null;
    return {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      twoFactorSecret: user.twoFactorSecret,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      twoFactorBackupCodes: Array.isArray(user.twoFactorBackupCodes) ? [...user.twoFactorBackupCodes] : []
    };
  }

  setUserPending2faSecret(userId: string, secret: string) {
    const user = this.data.users.find(u => u.id === userId);
    if (!user) return null;
    user.twoFactorSecret = secret;
    user.twoFactorEnabled = false;
    this.save();
    mongoUpsert('users', user.id, user).catch(() => {});
    return this.toSafeUser(user);
  }

  enableUser2fa(userId: string, hashedBackupCodes: string[]) {
    const user = this.data.users.find(u => u.id === userId);
    if (!user) return null;
    user.twoFactorEnabled = true;
    user.twoFactorBackupCodes = hashedBackupCodes;
    this.save();
    mongoUpsert('users', user.id, user).catch(() => {});
    return this.toSafeUser(user);
  }

  disableUser2fa(userId: string) {
    const user = this.data.users.find(u => u.id === userId);
    if (!user) return null;
    user.twoFactorEnabled = false;
    user.twoFactorSecret = '';
    user.twoFactorBackupCodes = [];
    this.save();
    mongoUpsert('users', user.id, user).catch(() => {});
    return this.toSafeUser(user);
  }

  consumeUserBackupCode(userId: string, hashedCode: string): { consumed: boolean; remaining: number } {
    const user = this.data.users.find(u => u.id === userId);
    if (!user || !Array.isArray(user.twoFactorBackupCodes) || user.twoFactorBackupCodes.length === 0) {
      return { consumed: false, remaining: 0 };
    }
    const targetBuf = Buffer.from(hashedCode, 'utf8');
    let matchIndex = -1;
    user.twoFactorBackupCodes.forEach((stored, idx) => {
      const storedBuf = Buffer.from(stored, 'utf8');
      if (storedBuf.length === targetBuf.length && crypto.timingSafeEqual(storedBuf, targetBuf)) {
        matchIndex = idx;
      }
    });
    if (matchIndex === -1) {
      return { consumed: false, remaining: user.twoFactorBackupCodes.length };
    }
    user.twoFactorBackupCodes.splice(matchIndex, 1);
    this.save();
    mongoUpsert('users', user.id, user).catch(() => {});
    return { consumed: true, remaining: user.twoFactorBackupCodes.length };
  }

  getUserTokenVersion(userId: string): number {
    const user = this.data.users.find(u => u.id === userId);
    return user?.tokenVersion || 1;
  }

  getMinValidTokenIssuedAt(): number {
    return this.data.minValidTokenIssuedAt || 0;
  }

  revokeAllSessions() {
    this.data.minValidTokenIssuedAt = Date.now();
    this.data.users.forEach(u => {
      u.tokenVersion = (u.tokenVersion || 1) + 1;
    });
    this.save();
    return this.data.minValidTokenIssuedAt;
  }

  authenticate(usernameOrEmail: string, passwordPlain: string) {
    const cleanUser = (usernameOrEmail || '').trim();
    const cleanPass = (passwordPlain || '').trim();
    if (!cleanUser || !cleanPass) return null;

    const user = this.data.users.find(
      u => u.username.toLowerCase() === cleanUser.toLowerCase() ||
           u.email.toLowerCase() === cleanUser.toLowerCase()
    );
    if (!user) return null;
    const isValid = verifyPassword(cleanPass, user.passwordHash, user.salt);
    if (!isValid) return null;

    // Seamless upgrade of legacy 1k-iter PBKDF2 hashes to 120k-iter v2$ hashes on login
    if (!user.passwordHash.startsWith('v2$')) {
      const upgraded = hashPassword(cleanPass);
      user.passwordHash = upgraded.hash;
      user.salt = upgraded.salt;
      this.save();
      mongoUpsert('users', user.id, user).catch(() => {});
    }

    return this.toSafeUser(user);
  }

  verifyUserPassword(userId: string, passwordPlain: string): boolean {
    const user = this.data.users.find(u => u.id === userId);
    if (!user) return false;
    return verifyPassword(passwordPlain, user.passwordHash, user.salt);
  }

  updateSuperAdminCredentials(newUsername: string, newPassword: string, newEmail?: string) {
    const username = newUsername.trim().toLowerCase();
    const password = newPassword.trim();
    if (!username || !password) {
      throw new Error('Admin username and password cannot be empty.');
    }
    if (password.length < 8) {
      throw new Error('Super Admin password must be at least 8 characters long.');
    }
    if (!/[a-zA-Z]/.test(password) || !/[\d\W_]/.test(password)) {
      throw new Error('Super Admin password must include letters and at least one number or symbol.');
    }
    if (/^(admin123|password|12345678|qwerty123)$/i.test(password)) {
      throw new Error('Please choose a stronger, non-trivial Super Admin password.');
    }

    let superAdmin = this.data.users.find(u => u.role === 'SUPER_ADMIN' || u.id === 'usr_super_1');
    const email = (newEmail && newEmail.trim()
      ? newEmail
      : superAdmin?.email || 'admin@nexgencouncil.org'
    ).trim().toLowerCase();

    const hashed = hashPassword(password);

    if (superAdmin) {
      superAdmin.username = username;
      superAdmin.email = email;
      superAdmin.role = 'SUPER_ADMIN';
      superAdmin.passwordHash = hashed.hash;
      superAdmin.salt = hashed.salt;
      superAdmin.tokenVersion = (superAdmin.tokenVersion || 1) + 1;
    } else {
      superAdmin = {
        id: 'usr_super_1',
        username,
        name: 'Executive Director (Super Admin)',
        email,
        role: 'SUPER_ADMIN',
        avatar: '/logo.png',
        createdAt: new Date().toISOString(),
        passwordHash: hashed.hash,
        salt: hashed.salt,
        tokenVersion: 1
      };
      this.data.users.unshift(superAdmin);
    }

    this.writeAdminConfigSnapshot(superAdmin);
    this.save();
    mongoUpsert('users', superAdmin.id, superAdmin).catch(() => {});
    return this.toSafeUser(superAdmin);
  }

  createUser(userData: { username: string; name: string; email: string; role: any; password: string; avatar?: string }) {
    const cleanUsername = userData.username.trim().toLowerCase();
    const cleanEmail = userData.email.trim().toLowerCase();

    const duplicate = this.data.users.find(
      u => u.username.toLowerCase() === cleanUsername || u.email.toLowerCase() === cleanEmail
    );
    if (duplicate) {
      throw new Error('A staff account with that username or email already exists.');
    }

    const { hash, salt } = hashPassword(userData.password);
    const newUser: DatabaseSchema['users'][0] = {
      id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      username: cleanUsername,
      name: userData.name.trim(),
      email: cleanEmail,
      role: userData.role,
      avatar: userData.avatar?.trim() || '/logo.png',
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      salt,
      tokenVersion: 1,
      twoFactorEnabled: false,
      twoFactorBackupCodes: []
    };
    this.data.users.push(newUser);
    this.save();
    mongoUpsert('users', newUser.id, newUser).catch(() => {});
    return this.toSafeUser(newUser);
  }

  deleteUser(id: string) {
    const target = this.data.users.find(u => u.id === id);
    if (!target) return false;
    if (target.role === 'SUPER_ADMIN') {
      const superAdmins = this.data.users.filter(u => u.role === 'SUPER_ADMIN');
      if (superAdmins.length <= 1) {
        throw new Error('Cannot delete the last remaining Super Admin account.');
      }
    }
    this.data.users = this.data.users.filter(u => u.id !== id);
    this.save();
    mongoDelete('users', id).catch(() => {});
    return true;
  }

  updateUser(id: string, updates: { username?: string; name?: string; email?: string; role?: any; password?: string; avatar?: string }) {
    const user = this.data.users.find(u => u.id === id);
    if (!user) return null;

    if (updates.email && updates.email.trim()) {
      const nextEmail = updates.email.trim().toLowerCase();
      if (this.data.users.some(u => u.id !== id && u.email.toLowerCase() === nextEmail)) {
        throw new Error('Email is already assigned to another staff account.');
      }
      user.email = nextEmail;
    }
    if (updates.username && updates.username.trim()) {
      const nextUsername = updates.username.trim().toLowerCase();
      if (this.data.users.some(u => u.id !== id && u.username.toLowerCase() === nextUsername)) {
        throw new Error('Username is already taken.');
      }
      user.username = nextUsername;
    }
    if (updates.name && updates.name.trim()) {
      user.name = updates.name.trim();
    }
    if (typeof updates.avatar === 'string' && updates.avatar.trim()) {
      user.avatar = updates.avatar.trim();
    }
    if (updates.role && updates.role !== user.role) {
      if (user.role === 'SUPER_ADMIN' && updates.role !== 'SUPER_ADMIN') {
        const superAdmins = this.data.users.filter(u => u.role === 'SUPER_ADMIN');
        if (superAdmins.length <= 1) {
          throw new Error('Cannot demote the last remaining Super Admin account.');
        }
      }
      user.role = updates.role;
      user.tokenVersion = (user.tokenVersion || 1) + 1; // Immediately invalidate old role tokens
    }
    if (updates.password && updates.password.trim()) {
      const { hash, salt } = hashPassword(updates.password.trim());
      user.passwordHash = hash;
      user.salt = salt;
      user.tokenVersion = (user.tokenVersion || 1) + 1; // Immediately invalidate existing sessions on password reset
    }

    this.save();
    mongoUpsert('users', user.id, user).catch(() => {});

    // Keep hashed admin_credentials.json snapshot in sync (never write plaintext credentials to .env)
    if (
      (user.role === 'SUPER_ADMIN' || user.id === 'usr_super_1') &&
      (updates.username || updates.email || updates.password)
    ) {
      this.writeAdminConfigSnapshot(user);
    }

    return this.toSafeUser(user);
  }

  // --- Volunteer Applications ---
  getApplications(query: {
    search?: string;
    status?: string;
    city?: string;
    fromDate?: string;
    toDate?: string;
    sort?: 'newest' | 'oldest';
    page?: number;
    perPage?: number;
  } = {}) {
    let list = [...this.data.applications];

    if (query.search) {
      const q = query.search.toLowerCase();
      list = list.filter(a =>
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.referenceCode.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        (a.preferredRole && a.preferredRole.toLowerCase().includes(q))
      );
    }

    if (query.status) {
      list = list.filter(a => a.status === query.status);
    }

    if (query.city) {
      list = list.filter(a => a.city.toLowerCase().includes(query.city!.toLowerCase()));
    }

    if (query.fromDate) {
      const from = new Date(query.fromDate).getTime();
      list = list.filter(a => new Date(a.createdAt).getTime() >= from);
    }

    if (query.toDate) {
      const to = new Date(query.toDate).getTime() + 86400000;
      list = list.filter(a => new Date(a.createdAt).getTime() <= to);
    }

    list.sort((a, b) => {
      const tA = new Date(a.createdAt).getTime();
      const tB = new Date(b.createdAt).getTime();
      return query.sort === 'oldest' ? tA - tB : tB - tA;
    });

    const total = list.length;
    const page = query.page && query.page > 0 ? Number(query.page) : 1;
    const perPage = query.perPage && query.perPage > 0 ? Number(query.perPage) : 10;
    const start = (page - 1) * perPage;
    const paginated = list.slice(start, start + perPage);

    return {
      data: paginated,
      total,
      page,
      perPage,
      totalPages: Math.ceil(total / perPage)
    };
  }

  getApplicationById(id: string) {
    return this.data.applications.find(a => a.id === id || a.referenceCode === id) || null;
  }

  private normalizeEmailId(email?: string): string {
    return (email || '').trim().toLowerCase();
  }

  private normalizePhoneId(phone?: string): string {
    const digits = (phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length >= 10 ? digits.slice(-10) : digits;
  }

  findDuplicateApplicationByIdentity(email?: string, phone?: string): {
    duplicate: boolean;
    matchedBy?: 'email' | 'phone' | 'both';
    existingStatus?: string;
    referenceCode?: string;
  } {
    const normEmail = this.normalizeEmailId(email);
    const normPhone = this.normalizePhoneId(phone);
    const validPhone = normPhone.length >= 10 ? normPhone : '';

    let matchedEmail = false;
    let matchedPhone = false;
    let existingStatus: string | undefined;
    let referenceCode: string | undefined;

    for (const a of this.data.applications) {
      if (a.status === 'Rejected' || (a.status as string) === 'Withdrawn') continue;
      const eMatch = Boolean(normEmail && this.normalizeEmailId(a.email) === normEmail);
      const aPhone = this.normalizePhoneId(a.phone);
      const pMatch = Boolean(validPhone && aPhone.length >= 10 && aPhone === validPhone);
      if (eMatch || pMatch) {
        if (eMatch) matchedEmail = true;
        if (pMatch) matchedPhone = true;
        if (!existingStatus) existingStatus = a.status;
        if (!referenceCode) referenceCode = a.referenceCode;
      }
    }

    for (const v of this.data.volunteers) {
      const eMatch = Boolean(normEmail && this.normalizeEmailId(v.email) === normEmail);
      const vPhone = this.normalizePhoneId(v.phone);
      const pMatch = Boolean(validPhone && vPhone.length >= 10 && vPhone === validPhone);
      if (eMatch || pMatch) {
        if (eMatch) matchedEmail = true;
        if (pMatch) matchedPhone = true;
        if (!existingStatus) existingStatus = 'Approved';
        if (!referenceCode) referenceCode = `NG-VOL-${v.id.slice(-6).toUpperCase()}`;
      }
    }

    if (matchedEmail && matchedPhone) return { duplicate: true, matchedBy: 'both', existingStatus, referenceCode };
    if (matchedEmail) return { duplicate: true, matchedBy: 'email', existingStatus, referenceCode };
    if (matchedPhone) return { duplicate: true, matchedBy: 'phone', existingStatus, referenceCode };
    return { duplicate: false };
  }

  createApplication(payload: Omit<VolunteerApplication, 'id' | 'referenceCode' | 'status' | 'createdAt' | 'updatedAt'>) {
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const referenceCode = `NXG-${year}-${randomSuffix}`;
    const now = new Date().toISOString();

    const application: VolunteerApplication = {
      ...payload,
      id: `app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceCode,
      status: 'Pending',
      createdAt: now,
      updatedAt: now
    };

    this.data.applications.unshift(application);
    this.save();
    mongoUpsert('applications', application.id, application).catch(() => {});
    return application;
  }

  updateApplication(id: string, updates: Partial<VolunteerApplication>) {
    const idx = this.data.applications.findIndex(a => a.id === id);
    if (idx === -1) return null;
    this.data.applications[idx] = {
      ...this.data.applications[idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.save();
    mongoUpsert('applications', id, this.data.applications[idx]).catch(() => {});
    return this.data.applications[idx];
  }

  updateApplicationStatus(id: string, status: VolunteerApplication['status'], internalNotes?: string, reviewer?: { name: string; id: string }) {
    const app = this.getApplicationById(id);
    if (!app) return null;

    app.status = status;
    if (internalNotes !== undefined) app.internalNotes = internalNotes;
    if (reviewer) {
      app.reviewerName = reviewer.name;
      app.reviewedAt = new Date().toISOString();
    }
    app.updatedAt = new Date().toISOString();

    // If approved, verify if already converted to volunteer, else add to volunteers table
    if (status === 'Approved') {
      const existingVol = this.data.volunteers.find(v => v.applicationId === app.id || v.email === app.email);
      if (!existingVol) {
        const newVolunteer: Volunteer = {
          id: `vol_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          applicationId: app.id,
          fullName: app.fullName,
          email: app.email,
          phone: app.phone,
          city: app.city,
          skills: app.skills || [],
          assignedRole: app.preferredRole || 'General Volunteer',
          assignedProgram: '30-Day Leadership Development Series',
          hoursLogged: 0,
          joinedDate: new Date().toISOString().split('T')[0],
          status: 'Active',
          avatar: app.avatar,
          emergencyContact: app.emergencyContactName ? `${app.emergencyContactName} (${app.emergencyContactPhone || ''})` : undefined
        };
        this.data.volunteers.unshift(newVolunteer);
        mongoUpsert('volunteers', newVolunteer.id, newVolunteer).catch(() => {});
      }
    }

    this.save();
    mongoUpsert('applications', app.id, app).catch(() => {});
    return app;
  }

  deleteApplication(id: string) {
    const initialLen = this.data.applications.length;
    this.data.applications = this.data.applications.filter(a => a.id !== id);
    this.save();
    mongoDelete('applications', id).catch(() => {});
    return this.data.applications.length < initialLen;
  }

  // --- Volunteers Directory ---
  getVolunteers(search?: string, status?: string) {
    let list = [...this.data.volunteers];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(v =>
        v.fullName.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.city.toLowerCase().includes(q) ||
        v.assignedRole.toLowerCase().includes(q) ||
        v.skills.some(s => s.toLowerCase().includes(q))
      );
    }
    if (status) {
      list = list.filter(v => v.status === status);
    }
    return list;
  }

  createVolunteer(data: Partial<Volunteer> & { fullName: string; email: string }) {
    const newVol: Volunteer = {
      id: 'vol_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      applicationId: data.applicationId || '',
      fullName: data.fullName,
      email: data.email,
      phone: data.phone || '',
      city: data.city || 'National Secretariat',
      assignedRole: data.assignedRole || 'Youth Leadership Volunteer',
      assignedProgram: data.assignedProgram,
      joinedDate: data.joinedDate || new Date().toISOString(),
      hoursContributed: data.hoursContributed || 0,
      status: data.status || 'Active',
      avatar: data.avatar,
      membershipTier: data.membershipTier,
      skills: data.skills || ['Community Outreach']
    };
    this.data.volunteers.unshift(newVol);
    this.save();
    mongoUpsert('volunteers', newVol.id, newVol).catch(() => {});
    return newVol;
  }

  updateVolunteer(id: string, updates: Partial<Volunteer>) {
    const idx = this.data.volunteers.findIndex(v => v.id === id);
    if (idx === -1) return null;
    this.data.volunteers[idx] = { ...this.data.volunteers[idx], ...updates };
    this.save();
    mongoUpsert('volunteers', id, this.data.volunteers[idx]).catch(() => {});
    return this.data.volunteers[idx];
  }

  deleteVolunteer(id: string) {
    const initialLen = this.data.volunteers.length;
    this.data.volunteers = this.data.volunteers.filter(v => v.id !== id);
    this.save();
    mongoDelete('volunteers', id).catch(() => {});
    return this.data.volunteers.length < initialLen;
  }

  // --- Membership Applications ---
  getMembershipApplications(query: {
    search?: string;
    status?: string;
    tier?: string;
    committee?: string;
    city?: string;
    sort?: 'newest' | 'oldest';
    page?: number;
    perPage?: number;
  } = {}) {
    this.ensureMeetingArrays();
    let list = [...(this.data.membershipApplications || [])];

    if (query.search) {
      const q = query.search.toLowerCase();
      list = list.filter(a =>
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.referenceCode.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        (a.institutionOrOrg && a.institutionOrOrg.toLowerCase().includes(q)) ||
        (a.membershipTier && a.membershipTier.toLowerCase().includes(q)) ||
        (a.preferredCommittee && a.preferredCommittee.toLowerCase().includes(q))
      );
    }

    if (query.status && query.status !== 'All') {
      list = list.filter(a => a.status === query.status);
    }

    if (query.tier && query.tier !== 'All') {
      list = list.filter(a => a.membershipTier === query.tier);
    }

    if (query.committee && query.committee !== 'All') {
      list = list.filter(a => a.preferredCommittee === query.committee);
    }

    if (query.city && query.city !== 'All') {
      list = list.filter(a => a.city.toLowerCase().includes(query.city!.toLowerCase()));
    }

    list.sort((a, b) => {
      const tA = new Date(a.createdAt).getTime();
      const tB = new Date(b.createdAt).getTime();
      return query.sort === 'oldest' ? tA - tB : tB - tA;
    });

    const total = list.length;
    const page = query.page && query.page > 0 ? Number(query.page) : 1;
    const perPage = query.perPage && query.perPage > 0 ? Number(query.perPage) : 50;
    const start = (page - 1) * perPage;
    const paginated = list.slice(start, start + perPage);

    return {
      data: paginated,
      total,
      page,
      perPage,
      totalPages: Math.ceil(total / perPage)
    };
  }

  getMembershipApplicationById(id: string): MembershipApplication | null {
    this.ensureMeetingArrays();
    return (
      (this.data.membershipApplications || []).find(
        a => a.id === id || a.referenceCode.toUpperCase() === id.trim().toUpperCase()
      ) || null
    );
  }

  findDuplicateMembershipByIdentity(email?: string, phone?: string): {
    duplicate: boolean;
    matchedBy?: 'email' | 'phone' | 'both';
    existingStatus?: string;
    referenceCode?: string;
  } {
    this.ensureMeetingArrays();
    const normEmail = this.normalizeEmailId(email);
    const normPhone = this.normalizePhoneId(phone);
    const validPhone = normPhone.length >= 10 ? normPhone : '';

    let matchedEmail = false;
    let matchedPhone = false;
    let existingStatus: string | undefined;
    let referenceCode: string | undefined;

    for (const a of this.data.membershipApplications || []) {
      if (a.status === 'Rejected' || (a.status as string) === 'Withdrawn') continue;
      const eMatch = Boolean(normEmail && this.normalizeEmailId(a.email) === normEmail);
      const aPhone = this.normalizePhoneId(a.phone);
      const pMatch = Boolean(validPhone && aPhone.length >= 10 && aPhone === validPhone);
      if (eMatch || pMatch) {
        if (eMatch) matchedEmail = true;
        if (pMatch) matchedPhone = true;
        if (!existingStatus) existingStatus = a.status;
        if (!referenceCode) referenceCode = a.referenceCode;
      }
    }

    for (const m of this.data.members || []) {
      const eMatch = Boolean(normEmail && this.normalizeEmailId(m.email) === normEmail);
      const mPhone = this.normalizePhoneId(m.phone);
      const pMatch = Boolean(validPhone && mPhone.length >= 10 && mPhone === validPhone);
      if (eMatch || pMatch) {
        if (eMatch) matchedEmail = true;
        if (pMatch) matchedPhone = true;
        if (!existingStatus) existingStatus = 'Approved';
        if (!referenceCode) referenceCode = m.referenceCode || m.membershipNumber;
      }
    }

    if (matchedEmail && matchedPhone) return { duplicate: true, matchedBy: 'both', existingStatus, referenceCode };
    if (matchedEmail) return { duplicate: true, matchedBy: 'email', existingStatus, referenceCode };
    if (matchedPhone) return { duplicate: true, matchedBy: 'phone', existingStatus, referenceCode };
    return { duplicate: false };
  }

  createMembershipApplication(
    payload: Omit<MembershipApplication, 'id' | 'referenceCode' | 'status' | 'createdAt' | 'updatedAt'>
  ): MembershipApplication {
    this.ensureMeetingArrays();
    const year = new Date().getFullYear();
    let referenceCode = `NXG-MEM-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    while ((this.data.membershipApplications || []).some(a => a.referenceCode === referenceCode)) {
      referenceCode = `NXG-MEM-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    const now = new Date().toISOString();

    const application: MembershipApplication = {
      ...payload,
      id: `memapp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceCode,
      status: 'Pending',
      submittedAt: now,
      createdAt: now,
      updatedAt: now
    };

    this.data.membershipApplications!.unshift(application);
    this.save();
    mongoUpsert('membershipApplications', application.id, application).catch(() => {});
    return application;
  }

  updateMembershipApplication(id: string, updates: Partial<MembershipApplication>) {
    this.ensureMeetingArrays();
    const idx = (this.data.membershipApplications || []).findIndex(a => a.id === id);
    if (idx === -1) return null;
    this.data.membershipApplications![idx] = {
      ...this.data.membershipApplications![idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.save();
    mongoUpsert('membershipApplications', id, this.data.membershipApplications![idx]).catch(() => {});
    return this.data.membershipApplications![idx];
  }

  updateMembershipApplicationStatus(
    id: string,
    status: MembershipApplication['status'],
    internalNotes?: string,
    reviewer?: { name: string; id: string }
  ) {
    this.ensureMeetingArrays();
    const app = this.getMembershipApplicationById(id);
    if (!app) return null;

    app.status = status;
    if (internalNotes !== undefined) {
      app.internalNotes = internalNotes;
      app.reviewNotes = internalNotes;
    }
    if (reviewer) {
      app.reviewerName = reviewer.name;
      app.reviewedAt = new Date().toISOString();
    }
    app.updatedAt = new Date().toISOString();

    if (status === 'Approved') {
      const existingMember = (this.data.members || []).find(
        m =>
          m.applicationId === app.id ||
          (this.normalizeEmailId(m.email) &&
            this.normalizeEmailId(m.email) === this.normalizeEmailId(app.email))
      );
      if (!existingMember) {
        const nowDate = new Date();
        const year = nowDate.getFullYear();
        const renewalDate = new Date(nowDate);
        renewalDate.setFullYear(renewalDate.getFullYear() + 1);
        let membershipNumber = `NXG-M-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
        while ((this.data.members || []).some(m => m.membershipNumber === membershipNumber)) {
          membershipNumber = `NXG-M-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
        }
        const nowIso = nowDate.toISOString();
        const newMember: CouncilMember = {
          id: `mbr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          applicationId: app.id,
          membershipNumber,
          referenceCode: app.referenceCode,
          fullName: app.fullName,
          email: app.email,
          phone: app.phone,
          country: app.country || 'Pakistan',
          city: app.city,
          institutionOrOrg: app.institutionOrOrg,
          profession: app.profession,
          membershipTier: app.membershipTier || 'General Member',
          committee: app.preferredCommittee || 'Women Empowerment & Leadership Wing',
          competencies: app.competencies || [],
          engagementMode: app.engagementMode || 'Hybrid',
          joinedDate: nowIso.split('T')[0],
          renewalDate: renewalDate.toISOString().split('T')[0],
          status: 'Active',
          avatar: app.idCardPhotoUrl || app.avatar,
          idCardIssued: app.idCardIssued,
          idCardIssuedAt: app.idCardIssuedAt,
          idCardPhotoUrl: app.idCardPhotoUrl,
          idCardPhotoLocked: app.idCardPhotoLocked,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        this.data.members!.unshift(newMember);
        mongoUpsert('members', newMember.id, newMember).catch(() => {});
      }
    }

    this.save();
    mongoUpsert('membershipApplications', app.id, app).catch(() => {});
    return app;
  }

  deleteMembershipApplication(id: string) {
    this.ensureMeetingArrays();
    const initialLen = (this.data.membershipApplications || []).length;
    this.data.membershipApplications = (this.data.membershipApplications || []).filter(a => a.id !== id);
    this.save();
    mongoDelete('membershipApplications', id).catch(() => {});
    return (this.data.membershipApplications || []).length < initialLen;
  }

  // --- Official Council Members Directory ---
  getMembers(search?: string, status?: string, tier?: string, committee?: string): CouncilMember[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.members || [])];
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(m =>
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.city.toLowerCase().includes(q) ||
        m.membershipNumber.toLowerCase().includes(q) ||
        (m.referenceCode && m.referenceCode.toLowerCase().includes(q)) ||
        (m.membershipTier && m.membershipTier.toLowerCase().includes(q)) ||
        (m.committee && m.committee.toLowerCase().includes(q)) ||
        (m.institutionOrOrg && m.institutionOrOrg.toLowerCase().includes(q))
      );
    }
    if (status && status !== 'All') {
      list = list.filter(m => m.status === status);
    }
    if (tier && tier !== 'All') {
      list = list.filter(m => m.membershipTier === tier);
    }
    if (committee && committee !== 'All') {
      list = list.filter(m => m.committee === committee);
    }
    return list;
  }

  createMember(data: Partial<CouncilMember> & { fullName: string; email: string }): CouncilMember {
    this.ensureMeetingArrays();
    const nowDate = new Date();
    const year = nowDate.getFullYear();
    const renewalDate = new Date(nowDate);
    renewalDate.setFullYear(renewalDate.getFullYear() + 1);
    let membershipNumber =
      (data.membershipNumber || '').trim().toUpperCase() ||
      `NXG-M-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    while ((this.data.members || []).some(m => m.membershipNumber === membershipNumber)) {
      membershipNumber = `NXG-M-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    const nowIso = nowDate.toISOString();
    const newMember: CouncilMember = {
      id: `mbr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      applicationId: data.applicationId || undefined,
      membershipNumber,
      referenceCode: data.referenceCode || membershipNumber,
      fullName: data.fullName.trim(),
      email: data.email.trim().toLowerCase(),
      phone: (data.phone || '').trim(),
      country: (data.country || 'Pakistan').trim(),
      city: (data.city || 'Sialkot').trim(),
      institutionOrOrg: data.institutionOrOrg?.trim(),
      profession: data.profession?.trim(),
      membershipTier: data.membershipTier || 'General Member',
      committee: data.committee || 'Women Empowerment & Leadership Wing',
      competencies: Array.isArray(data.competencies) ? data.competencies : [],
      engagementMode: data.engagementMode || 'Hybrid',
      joinedDate: data.joinedDate || nowIso.split('T')[0],
      renewalDate: data.renewalDate || renewalDate.toISOString().split('T')[0],
      status: data.status || 'Active',
      notes: data.notes,
      avatar: data.avatar,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    this.data.members!.unshift(newMember);
    this.save();
    mongoUpsert('members', newMember.id, newMember).catch(() => {});
    return newMember;
  }

  updateMember(id: string, updates: Partial<CouncilMember>): CouncilMember | null {
    this.ensureMeetingArrays();
    const idx = (this.data.members || []).findIndex(m => m.id === id);
    if (idx === -1) return null;
    this.data.members![idx] = {
      ...this.data.members![idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.save();
    mongoUpsert('members', id, this.data.members![idx]).catch(() => {});
    return this.data.members![idx];
  }

  deleteMember(id: string): boolean {
    this.ensureMeetingArrays();
    const initialLen = (this.data.members || []).length;
    this.data.members = (this.data.members || []).filter(m => m.id !== id);
    this.save();
    mongoDelete('members', id).catch(() => {});
    return (this.data.members || []).length < initialLen;
  }

  // --- Official ID Card Records (Single-Upload & One-Time Cross-ID Submission Lock) ---
  resolveHolderByRefCode(refCode: string) {
    this.ensureMeetingArrays();
    const clean = (refCode || '').trim();
    const normalized = clean.toUpperCase();
    let appItem =
      this.data.applications.find(
        a => a.referenceCode.toUpperCase() === normalized || a.id.toUpperCase() === normalized
      ) || null;

    let memAppItem =
      (this.data.membershipApplications || []).find(
        a => a.referenceCode.toUpperCase() === normalized || a.id.toUpperCase() === normalized
      ) || null;

    let memberMatch =
      (memAppItem
        ? (this.data.members || []).find(
            m =>
              m.applicationId === memAppItem!.id ||
              (this.normalizeEmailId(m.email) &&
                this.normalizeEmailId(m.email) === this.normalizeEmailId(memAppItem!.email))
          )
        : (this.data.members || []).find(
            m =>
              m.membershipNumber.toUpperCase() === normalized ||
              (m.referenceCode && m.referenceCode.toUpperCase() === normalized) ||
              m.id.toUpperCase() === normalized
          )) || null;

    if (memberMatch && !memAppItem) {
      memAppItem =
        (this.data.membershipApplications || []).find(
          a =>
            a.id === memberMatch!.applicationId ||
            (this.normalizeEmailId(a.email) &&
              this.normalizeEmailId(a.email) === this.normalizeEmailId(memberMatch!.email))
        ) || null;
    }

    let volMatch =
      (appItem
        ? this.data.volunteers.find(
            v =>
              v.applicationId === appItem!.id ||
              (this.normalizeEmailId(v.email) &&
                this.normalizeEmailId(v.email) === this.normalizeEmailId(appItem!.email))
          )
        : null) || null;

    if (!volMatch && !memAppItem && !memberMatch) {
      const nxgMatch = normalized.match(/^NXG-\d{4}-([A-Z0-9]{4,8})$/);
      const nxgSuffix = nxgMatch ? nxgMatch[1] : '';
      volMatch =
        this.data.volunteers.find(v => {
          const volCode = `NG-VOL-${v.id.slice(-6).toUpperCase()}`;
          const legacyCardCode = `NXG-${new Date(v.joinedDate || Date.now()).getFullYear()}-${v.id.slice(-4).toUpperCase()}`;
          return (
            v.id.toUpperCase() === normalized ||
            volCode === normalized ||
            legacyCardCode === normalized ||
            (nxgSuffix.length >= 4 && v.id.slice(-nxgSuffix.length).toUpperCase() === nxgSuffix)
          );
        }) || null;
    }

    // Also resolve directly via persisted official ID card records if present
    const directCardRecord = (this.data.idCardRecords || []).find(
      r => r.referenceCode.toUpperCase() === normalized
    );
    if (directCardRecord) {
      if (!appItem && directCardRecord.applicationId) {
        appItem =
          this.data.applications.find(a => a.id === directCardRecord.applicationId) || null;
      }
      if (!memAppItem && directCardRecord.applicationId) {
        memAppItem =
          (this.data.membershipApplications || []).find(a => a.id === directCardRecord.applicationId) || null;
      }
      if (!volMatch && directCardRecord.volunteerId) {
        volMatch =
          this.data.volunteers.find(v => v.id === directCardRecord.volunteerId) || null;
      }
      if (!memberMatch && directCardRecord.volunteerId) {
        memberMatch =
          (this.data.members || []).find(m => m.id === directCardRecord.volunteerId) || null;
      }
      if (!appItem && !memAppItem && directCardRecord.email) {
        const recEmail = this.normalizeEmailId(directCardRecord.email);
        appItem =
          this.data.applications.find(a => this.normalizeEmailId(a.email) === recEmail) || null;
        if (!appItem) {
          memAppItem =
            (this.data.membershipApplications || []).find(a => this.normalizeEmailId(a.email) === recEmail) || null;
        }
      }
      if (!volMatch && !memberMatch && directCardRecord.email) {
        const recEmail = this.normalizeEmailId(directCardRecord.email);
        volMatch =
          this.data.volunteers.find(v => this.normalizeEmailId(v.email) === recEmail) || null;
        if (!volMatch) {
          memberMatch =
            (this.data.members || []).find(m => this.normalizeEmailId(m.email) === recEmail) || null;
        }
      }
    }

    // Reverse resolve appItem if lookup started from a volunteer code (NG-VOL-...)
    if (volMatch && !appItem) {
      appItem =
        this.data.applications.find(
          a =>
            a.id === volMatch!.applicationId ||
            (this.normalizeEmailId(a.email) &&
              this.normalizeEmailId(a.email) === this.normalizeEmailId(volMatch!.email))
        ) || null;
    }

    const canonicalCode = appItem
      ? appItem.referenceCode
      : memAppItem
      ? memAppItem.referenceCode
      : memberMatch
      ? (memberMatch.referenceCode || memberMatch.membershipNumber)
      : volMatch
      ? `NG-VOL-${volMatch.id.slice(-6).toUpperCase()}`
      : directCardRecord
      ? directCardRecord.referenceCode
      : normalized;

    const resolvedEmail = this.normalizeEmailId(
      volMatch?.email || appItem?.email || memberMatch?.email || memAppItem?.email || directCardRecord?.email
    );
    const resolvedPhone = this.normalizePhoneId(
      volMatch?.phone || appItem?.phone || memberMatch?.phone || memAppItem?.phone || directCardRecord?.phone
    );

    return { appItem, volMatch, memAppItem, memberMatch, canonicalCode, resolvedEmail, resolvedPhone };
  }

  getIdCardRecords(search?: string): IdCardRecord[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.idCardRecords || [])];
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        r =>
          r.fullName.toLowerCase().includes(q) ||
          r.referenceCode.toLowerCase().includes(q) ||
          (r.email && r.email.toLowerCase().includes(q)) ||
          (r.phone && r.phone.toLowerCase().includes(q)) ||
          (r.city && r.city.toLowerCase().includes(q)) ||
          (r.assignedRole && r.assignedRole.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  }

  getIdCardRecordByCode(refCode: string, extraPhone?: string): IdCardRecord | null {
    this.ensureMeetingArrays();
    const clean = (refCode || '').trim().toUpperCase();
    if (!clean) return null;
    const { appItem, volMatch, canonicalCode, resolvedEmail, resolvedPhone } = this.resolveHolderByRefCode(refCode);
    const volCode = volMatch ? `NG-VOL-${volMatch.id.slice(-6).toUpperCase()}` : '';
    const extraNormPhone = this.normalizePhoneId(extraPhone);

    // Prefer locked match if multiple exist for same identity
    const matches = (this.data.idCardRecords || []).filter(r => {
      const rCode = r.referenceCode.toUpperCase();
      const codeMatch =
        rCode === clean ||
        rCode === canonicalCode.toUpperCase() ||
        (volCode && rCode === volCode);
      const idMatch =
        Boolean(appItem && r.applicationId === appItem.id) ||
        Boolean(volMatch && r.volunteerId === volMatch.id);
      const emailMatch = Boolean(resolvedEmail && this.normalizeEmailId(r.email) === resolvedEmail);
      const rPhoneNorm = this.normalizePhoneId(r.phone);
      const phoneMatch = Boolean(
        rPhoneNorm &&
          ((resolvedPhone && rPhoneNorm === resolvedPhone) || (extraNormPhone && rPhoneNorm === extraNormPhone))
      );
      return codeMatch || idMatch || emailMatch || phoneMatch;
    });

    if (matches.length === 0) return null;
    return matches.find(m => m.locked) || matches[0];
  }

  getIdCardRecordById(id: string): IdCardRecord | null {
    this.ensureMeetingArrays();
    return (this.data.idCardRecords || []).find(r => r.id === id) || null;
  }

  canUploadMemberIdPhoto(refCode: string): {
    allowed: boolean;
    reason?: 'not_found' | 'not_approved' | 'already_issued' | 'photo_already_uploaded';
    existingRecord?: IdCardRecord | null;
    existingPhotoUrl?: string;
    canonicalCode?: string;
  } {
    const { appItem, volMatch, memAppItem, memberMatch, canonicalCode } = this.resolveHolderByRefCode(refCode);
    if (!appItem && !volMatch && !memAppItem && !memberMatch) {
      return { allowed: false, reason: 'not_found' };
    }
    if (appItem && appItem.status !== 'Approved') {
      return { allowed: false, reason: 'not_approved' };
    }
    if (memAppItem && memAppItem.status !== 'Approved' && !appItem && !volMatch && !memberMatch) {
      return { allowed: false, reason: 'not_approved' };
    }

    const existing = this.getIdCardRecordByCode(canonicalCode);
    if (existing && existing.locked) {
      return {
        allowed: false,
        reason: 'already_issued',
        existingRecord: existing,
        existingPhotoUrl: existing.photoUrl,
        canonicalCode
      };
    }

    const photoLocked = Boolean(
      existing?.photoLocked ||
        appItem?.idCardPhotoLocked ||
        volMatch?.idCardPhotoLocked ||
        memAppItem?.idCardPhotoLocked ||
        memberMatch?.idCardPhotoLocked
    );
    const existingPhotoUrl =
      existing?.photoUrl ||
      volMatch?.idCardPhotoUrl ||
      appItem?.idCardPhotoUrl ||
      memberMatch?.idCardPhotoUrl ||
      memAppItem?.idCardPhotoUrl ||
      volMatch?.avatar ||
      appItem?.avatar ||
      memberMatch?.avatar ||
      memAppItem?.avatar;

    if (photoLocked && existingPhotoUrl) {
      return {
        allowed: false,
        reason: 'photo_already_uploaded',
        existingRecord: existing,
        existingPhotoUrl,
        canonicalCode
      };
    }

    return { allowed: true, existingRecord: existing, canonicalCode };
  }

  lockMemberIdCardPhoto(params: { refCode: string; photoUrl: string }): {
    ok: boolean;
    reason?: 'not_found' | 'not_approved' | 'already_issued' | 'photo_already_uploaded';
    photoUrl?: string;
  } {
    this.ensureMeetingArrays();
    const eligibility = this.canUploadMemberIdPhoto(params.refCode);
    if (!eligibility.allowed) {
      return {
        ok: false,
        reason: eligibility.reason,
        photoUrl: eligibility.existingPhotoUrl
      };
    }

    const { appItem, volMatch, memAppItem, memberMatch, resolvedEmail, resolvedPhone } =
      this.resolveHolderByRefCode(params.refCode);
    const nowIso = new Date().toISOString();

    if (appItem) {
      appItem.avatar = params.photoUrl;
      appItem.idCardPhotoUrl = params.photoUrl;
      appItem.idCardPhotoLocked = true;
      appItem.updatedAt = nowIso;
      mongoUpsert('applications', appItem.id, appItem).catch(() => {});
    }

    if (volMatch) {
      volMatch.avatar = params.photoUrl;
      volMatch.idCardPhotoUrl = params.photoUrl;
      volMatch.idCardPhotoLocked = true;
      mongoUpsert('volunteers', volMatch.id, volMatch).catch(() => {});
    }

    if (memAppItem) {
      memAppItem.avatar = params.photoUrl;
      memAppItem.idCardPhotoUrl = params.photoUrl;
      memAppItem.idCardPhotoLocked = true;
      memAppItem.updatedAt = nowIso;
      mongoUpsert('membershipApplications', memAppItem.id, memAppItem).catch(() => {});
    }

    if (memberMatch) {
      memberMatch.avatar = params.photoUrl;
      memberMatch.idCardPhotoUrl = params.photoUrl;
      memberMatch.idCardPhotoLocked = true;
      memberMatch.updatedAt = nowIso;
      mongoUpsert('members', memberMatch.id, memberMatch).catch(() => {});
    }

    // Lock photo on any existing unlocked re-issue record sharing identity
    if (eligibility.existingRecord && !eligibility.existingRecord.locked) {
      eligibility.existingRecord.photoUrl = params.photoUrl;
      eligibility.existingRecord.photoLocked = true;
      eligibility.existingRecord.updatedAt = nowIso;
      mongoUpsert('idCardRecords', eligibility.existingRecord.id, eligibility.existingRecord).catch(() => {});
    }

    // Also mark sibling application/volunteer sharing identical email/phone so user cannot upload again via secondary code
    for (const a of this.data.applications) {
      if (a.id === appItem?.id) continue;
      const sameEmail = Boolean(resolvedEmail && this.normalizeEmailId(a.email) === resolvedEmail);
      const samePhone = Boolean(resolvedPhone && this.normalizePhoneId(a.phone) === resolvedPhone);
      if (sameEmail || samePhone) {
        a.idCardPhotoUrl = params.photoUrl;
        a.idCardPhotoLocked = true;
        a.updatedAt = nowIso;
        mongoUpsert('applications', a.id, a).catch(() => {});
      }
    }

    for (const ma of this.data.membershipApplications || []) {
      if (ma.id === memAppItem?.id) continue;
      const sameEmail = Boolean(resolvedEmail && this.normalizeEmailId(ma.email) === resolvedEmail);
      const samePhone = Boolean(resolvedPhone && this.normalizePhoneId(ma.phone) === resolvedPhone);
      if (sameEmail || samePhone) {
        ma.idCardPhotoUrl = params.photoUrl;
        ma.idCardPhotoLocked = true;
        ma.updatedAt = nowIso;
        mongoUpsert('membershipApplications', ma.id, ma).catch(() => {});
      }
    }

    this.save();
    return { ok: true, photoUrl: params.photoUrl };
  }

  canIssueMemberIdCard(refCode: string, extraPhone?: string): {
    allowed: boolean;
    reason?: 'not_found' | 'not_approved' | 'already_issued';
    existingRecord?: IdCardRecord | null;
    canonicalCode?: string;
    lockedPhotoUrl?: string;
    isPhotoLocked?: boolean;
  } {
    const { appItem, volMatch, memAppItem, memberMatch, canonicalCode } = this.resolveHolderByRefCode(refCode);
    if (!appItem && !volMatch && !memAppItem && !memberMatch) {
      return { allowed: false, reason: 'not_found' };
    }
    if (appItem && appItem.status !== 'Approved') {
      return { allowed: false, reason: 'not_approved' };
    }
    if (memAppItem && memAppItem.status !== 'Approved' && !appItem && !volMatch && !memberMatch) {
      return { allowed: false, reason: 'not_approved' };
    }
    const existing = this.getIdCardRecordByCode(canonicalCode, extraPhone);
    if (existing && existing.locked) {
      return { allowed: false, reason: 'already_issued', existingRecord: existing, canonicalCode };
    }

    const isPhotoLocked = Boolean(
      existing?.photoLocked ||
        appItem?.idCardPhotoLocked ||
        volMatch?.idCardPhotoLocked ||
        memAppItem?.idCardPhotoLocked ||
        memberMatch?.idCardPhotoLocked
    );
    const lockedPhotoUrl = isPhotoLocked
      ? existing?.photoUrl ||
        volMatch?.idCardPhotoUrl ||
        appItem?.idCardPhotoUrl ||
        memberMatch?.idCardPhotoUrl ||
        memAppItem?.idCardPhotoUrl
      : undefined;

    return {
      allowed: true,
      existingRecord: existing,
      canonicalCode,
      lockedPhotoUrl,
      isPhotoLocked
    };
  }

  issueMemberIdCard(params: {
    refCode: string;
    photoUrl: string;
    city?: string;
    phone?: string;
    format?: 'pdf' | 'dual' | 'front' | 'print';
  }): {
    ok: boolean;
    reason?: 'not_found' | 'not_approved' | 'already_issued';
    record?: IdCardRecord;
  } {
    this.ensureMeetingArrays();
    const { appItem, volMatch, memAppItem, memberMatch, canonicalCode, resolvedEmail, resolvedPhone: holderNormPhone } =
      this.resolveHolderByRefCode(params.refCode);
    if (!appItem && !volMatch && !memAppItem && !memberMatch) {
      return { ok: false, reason: 'not_found' };
    }
    if (appItem && appItem.status !== 'Approved') {
      return { ok: false, reason: 'not_approved' };
    }
    if (memAppItem && memAppItem.status !== 'Approved' && !appItem && !volMatch && !memberMatch) {
      return { ok: false, reason: 'not_approved' };
    }

    const existing = this.getIdCardRecordByCode(canonicalCode, params.phone);
    if (existing && existing.locked) {
      return { ok: false, reason: 'already_issued', record: existing };
    }

    const nowIso = new Date().toISOString();
    const resolvedCity =
      (params.city && params.city.trim()) ||
      volMatch?.city ||
      appItem?.city ||
      memberMatch?.city ||
      memAppItem?.city ||
      'National Chapter';
    const resolvedPhone =
      (params.phone && params.phone.trim()) ||
      volMatch?.phone ||
      appItem?.phone ||
      memberMatch?.phone ||
      memAppItem?.phone ||
      '';
    const resolvedName =
      volMatch?.fullName || appItem?.fullName || memberMatch?.fullName || memAppItem?.fullName || 'Council Member';
    const recordEmail =
      volMatch?.email || appItem?.email || memberMatch?.email || memAppItem?.email || '';
    const resolvedRole =
      volMatch?.assignedRole ||
      appItem?.preferredRole ||
      memberMatch?.committee ||
      memAppItem?.preferredCommittee ||
      'MEMBER NEXGEN COUNCIL';

    // If a single portrait photo was already locked on first upload, preserve it strictly
    const finalPhotoUrl =
      existing?.photoLocked && existing.photoUrl
        ? existing.photoUrl
        : appItem?.idCardPhotoLocked && appItem.idCardPhotoUrl
        ? appItem.idCardPhotoUrl
        : volMatch?.idCardPhotoLocked && volMatch.idCardPhotoUrl
        ? volMatch.idCardPhotoUrl
        : memAppItem?.idCardPhotoLocked && memAppItem.idCardPhotoUrl
        ? memAppItem.idCardPhotoUrl
        : memberMatch?.idCardPhotoLocked && memberMatch.idCardPhotoUrl
        ? memberMatch.idCardPhotoUrl
        : params.photoUrl;

    if (appItem) {
      appItem.avatar = finalPhotoUrl;
      appItem.idCardPhotoUrl = finalPhotoUrl;
      appItem.idCardPhotoLocked = true;
      appItem.idCardIssued = true;
      appItem.idCardIssuedAt = nowIso;
      appItem.city = resolvedCity;
      if (resolvedPhone) appItem.phone = resolvedPhone;
      appItem.updatedAt = nowIso;
      mongoUpsert('applications', appItem.id, appItem).catch(() => {});
    }

    if (volMatch) {
      volMatch.avatar = finalPhotoUrl;
      volMatch.idCardPhotoUrl = finalPhotoUrl;
      volMatch.idCardPhotoLocked = true;
      volMatch.idCardIssued = true;
      volMatch.idCardIssuedAt = nowIso;
      volMatch.city = resolvedCity;
      if (resolvedPhone) volMatch.phone = resolvedPhone;
      mongoUpsert('volunteers', volMatch.id, volMatch).catch(() => {});
    }

    if (memAppItem) {
      memAppItem.avatar = finalPhotoUrl;
      memAppItem.idCardPhotoUrl = finalPhotoUrl;
      memAppItem.idCardPhotoLocked = true;
      memAppItem.idCardIssued = true;
      memAppItem.idCardIssuedAt = nowIso;
      memAppItem.city = resolvedCity;
      if (resolvedPhone) memAppItem.phone = resolvedPhone;
      memAppItem.updatedAt = nowIso;
      mongoUpsert('membershipApplications', memAppItem.id, memAppItem).catch(() => {});
    }

    if (memberMatch) {
      memberMatch.avatar = finalPhotoUrl;
      memberMatch.idCardPhotoUrl = finalPhotoUrl;
      memberMatch.idCardPhotoLocked = true;
      memberMatch.idCardIssued = true;
      memberMatch.idCardIssuedAt = nowIso;
      memberMatch.city = resolvedCity;
      if (resolvedPhone) memberMatch.phone = resolvedPhone;
      memberMatch.updatedAt = nowIso;
      mongoUpsert('members', memberMatch.id, memberMatch).catch(() => {});
    }

    // Also lock any matching email/phone sibling applications or volunteers
    const submittedNormPhone = this.normalizePhoneId(resolvedPhone);
    for (const a of this.data.applications) {
      if (a.id === appItem?.id) continue;
      const sameEmail = Boolean(resolvedEmail && this.normalizeEmailId(a.email) === resolvedEmail);
      const aPhone = this.normalizePhoneId(a.phone);
      const samePhone = Boolean(
        aPhone && ((holderNormPhone && aPhone === holderNormPhone) || (submittedNormPhone && aPhone === submittedNormPhone))
      );
      if (sameEmail || samePhone) {
        a.idCardIssued = true;
        a.idCardIssuedAt = nowIso;
        a.idCardPhotoUrl = finalPhotoUrl;
        a.idCardPhotoLocked = true;
        a.updatedAt = nowIso;
        mongoUpsert('applications', a.id, a).catch(() => {});
      }
    }

    for (const ma of this.data.membershipApplications || []) {
      if (ma.id === memAppItem?.id) continue;
      const sameEmail = Boolean(resolvedEmail && this.normalizeEmailId(ma.email) === resolvedEmail);
      const aPhone = this.normalizePhoneId(ma.phone);
      const samePhone = Boolean(
        aPhone && ((holderNormPhone && aPhone === holderNormPhone) || (submittedNormPhone && aPhone === submittedNormPhone))
      );
      if (sameEmail || samePhone) {
        ma.idCardIssued = true;
        ma.idCardIssuedAt = nowIso;
        ma.idCardPhotoUrl = finalPhotoUrl;
        ma.idCardPhotoLocked = true;
        ma.updatedAt = nowIso;
        mongoUpsert('membershipApplications', ma.id, ma).catch(() => {});
      }
    }

    const record: IdCardRecord = {
      id: existing?.id || `idc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceCode: canonicalCode,
      applicationId: appItem?.id || memAppItem?.id || existing?.applicationId,
      volunteerId: volMatch?.id || memberMatch?.id || existing?.volunteerId,
      fullName: resolvedName,
      email: recordEmail,
      phone: resolvedPhone,
      city: resolvedCity,
      assignedRole: resolvedRole,
      assignedProgram: volMatch?.assignedProgram || memberMatch?.committee || existing?.assignedProgram,
      membershipTier:
        volMatch?.membershipTier ||
        memberMatch?.membershipTier ||
        memAppItem?.membershipTier ||
        existing?.membershipTier ||
        'Active Volunteer Scholar',
      photoUrl: finalPhotoUrl,
      photoLocked: true,
      issuedAt: nowIso,
      issuedFormat: params.format || 'pdf',
      downloadCount: (existing?.downloadCount || 0) + 1,
      locked: true,
      resetByAdminAt: existing?.resetByAdminAt,
      resetByAdminName: existing?.resetByAdminName,
      updatedAt: nowIso
    };

    if (existing) {
      this.data.idCardRecords = (this.data.idCardRecords || []).map(r => (r.id === existing.id ? record : r));
    } else {
      this.data.idCardRecords!.unshift(record);
    }

    this.save();
    mongoUpsert('idCardRecords', record.id, record).catch(() => {});
    return { ok: true, record };
  }

  resetIdCardLock(id: string, adminName: string): IdCardRecord | null {
    this.ensureMeetingArrays();
    const record = (this.data.idCardRecords || []).find(
      r => r.id === id || r.referenceCode.toUpperCase() === id.trim().toUpperCase()
    );
    if (!record) return null;

    const nowIso = new Date().toISOString();
    record.locked = false;
    record.photoLocked = false;
    record.resetByAdminAt = nowIso;
    record.resetByAdminName = adminName;
    record.updatedAt = nowIso;

    const recEmail = this.normalizeEmailId(record.email);
    const recPhone = this.normalizePhoneId(record.phone);

    for (const appItem of this.data.applications) {
      const match =
        appItem.id === record.applicationId ||
        (recEmail && this.normalizeEmailId(appItem.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(appItem.phone) === recPhone);
      if (match) {
        appItem.idCardIssued = false;
        appItem.idCardPhotoLocked = false;
        appItem.updatedAt = nowIso;
        mongoUpsert('applications', appItem.id, appItem).catch(() => {});
      }
    }

    for (const vol of this.data.volunteers) {
      const match =
        vol.id === record.volunteerId ||
        (recEmail && this.normalizeEmailId(vol.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(vol.phone) === recPhone);
      if (match) {
        vol.idCardIssued = false;
        vol.idCardPhotoLocked = false;
        mongoUpsert('volunteers', vol.id, vol).catch(() => {});
      }
    }

    for (const memApp of this.data.membershipApplications || []) {
      const match =
        memApp.id === record.applicationId ||
        (recEmail && this.normalizeEmailId(memApp.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(memApp.phone) === recPhone);
      if (match) {
        memApp.idCardIssued = false;
        memApp.idCardPhotoLocked = false;
        memApp.updatedAt = nowIso;
        mongoUpsert('membershipApplications', memApp.id, memApp).catch(() => {});
      }
    }

    for (const mbr of this.data.members || []) {
      const match =
        mbr.id === record.volunteerId ||
        (recEmail && this.normalizeEmailId(mbr.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(mbr.phone) === recPhone);
      if (match) {
        mbr.idCardIssued = false;
        mbr.idCardPhotoLocked = false;
        mbr.updatedAt = nowIso;
        mongoUpsert('members', mbr.id, mbr).catch(() => {});
      }
    }

    this.save();
    mongoUpsert('idCardRecords', record.id, record).catch(() => {});
    return record;
  }

  deleteIdCardRecord(id: string): boolean {
    this.ensureMeetingArrays();
    const record = (this.data.idCardRecords || []).find(r => r.id === id);
    if (!record) return false;

    this.data.idCardRecords = (this.data.idCardRecords || []).filter(r => r.id !== id);
    const nowIso = new Date().toISOString();
    const recEmail = this.normalizeEmailId(record.email);
    const recPhone = this.normalizePhoneId(record.phone);

    for (const appItem of this.data.applications) {
      const match =
        appItem.id === record.applicationId ||
        (recEmail && this.normalizeEmailId(appItem.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(appItem.phone) === recPhone);
      if (match) {
        appItem.idCardIssued = false;
        appItem.idCardIssuedAt = undefined;
        appItem.idCardPhotoLocked = false;
        appItem.updatedAt = nowIso;
        mongoUpsert('applications', appItem.id, appItem).catch(() => {});
      }
    }

    for (const vol of this.data.volunteers) {
      const match =
        vol.id === record.volunteerId ||
        (recEmail && this.normalizeEmailId(vol.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(vol.phone) === recPhone);
      if (match) {
        vol.idCardIssued = false;
        vol.idCardIssuedAt = undefined;
        vol.idCardPhotoLocked = false;
        mongoUpsert('volunteers', vol.id, vol).catch(() => {});
      }
    }

    for (const memApp of this.data.membershipApplications || []) {
      const match =
        memApp.id === record.applicationId ||
        (recEmail && this.normalizeEmailId(memApp.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(memApp.phone) === recPhone);
      if (match) {
        memApp.idCardIssued = false;
        memApp.idCardIssuedAt = undefined;
        memApp.idCardPhotoLocked = false;
        memApp.updatedAt = nowIso;
        mongoUpsert('membershipApplications', memApp.id, memApp).catch(() => {});
      }
    }

    for (const mbr of this.data.members || []) {
      const match =
        mbr.id === record.volunteerId ||
        (recEmail && this.normalizeEmailId(mbr.email) === recEmail) ||
        (recPhone && this.normalizePhoneId(mbr.phone) === recPhone);
      if (match) {
        mbr.idCardIssued = false;
        mbr.idCardIssuedAt = undefined;
        mbr.idCardPhotoLocked = false;
        mbr.updatedAt = nowIso;
        mongoUpsert('members', mbr.id, mbr).catch(() => {});
      }
    }

    this.save();
    mongoDelete('idCardRecords', id).catch(() => {});
    return true;
  }

  // --- Signatories & Protected Institutional Stamps ---
  private normalizeSignatoryRoleList(roles: unknown): string[] {
    const valid = ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER'];
    if (!Array.isArray(roles)) return ['SUPER_ADMIN', 'ADMIN'];
    const filtered = Array.from(
      new Set(
        roles
          .map(r => String(r || '').trim().toUpperCase())
          .filter(r => valid.includes(r))
      )
    );
    if (!filtered.includes('SUPER_ADMIN')) filtered.unshift('SUPER_ADMIN');
    return filtered;
  }

  getSignatories(options?: { activeOnly?: boolean; userRole?: string }): SignatoryProfile[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.signatories || [])];
    if (options?.activeOnly) {
      list = list.filter(s => s.active);
    }
    if (options?.userRole) {
      const roleNorm = options.userRole.trim().toUpperCase();
      if (roleNorm !== 'SUPER_ADMIN') {
        list = list.filter(s => Array.isArray(s.allowedRoles) && s.allowedRoles.includes(roleNorm));
      }
    }
    return list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  }

  getSignatoryById(id?: string): SignatoryProfile | null {
    this.ensureMeetingArrays();
    if (!id) return null;
    return (this.data.signatories || []).find(s => s.id === id) || null;
  }

  createSignatory(
    input: Partial<SignatoryProfile> & { name: string; title: string },
    actorName: string
  ): SignatoryProfile {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();
    const validRoleTypes: SignatoryProfile['roleType'][] = [
      'Executive Director',
      'President',
      'Director',
      'Authorized Signatory'
    ];
    const roleType = validRoleTypes.includes(input.roleType as any)
      ? (input.roleType as SignatoryProfile['roleType'])
      : 'Authorized Signatory';

    const shouldBeDefault = Boolean(input.isDefault) || this.data.signatories!.length === 0;
    if (shouldBeDefault) {
      for (const s of this.data.signatories!) {
        if (s.isDefault) {
          s.isDefault = false;
          mongoUpsert('signatories', s.id, s).catch(() => {});
        }
      }
    }

    const sig: SignatoryProfile = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim(),
      title: input.title.trim(),
      roleType,
      department: input.department?.trim() || 'Council Secretariat',
      signatureAssetFilename: input.signatureAssetFilename?.trim() || undefined,
      stampAssetFilename: input.stampAssetFilename?.trim() || undefined,
      hasSignatureImage: Boolean(input.signatureAssetFilename?.trim()),
      hasStampImage: Boolean(input.stampAssetFilename?.trim()),
      active: input.active !== false,
      isDefault: shouldBeDefault,
      allowedRoles: this.normalizeSignatoryRoleList(input.allowedRoles),
      createdAt: now,
      updatedAt: now,
      updatedBy: actorName
    };

    this.data.signatories!.unshift(sig);
    this.save();
    mongoUpsert('signatories', sig.id, sig).catch(() => {});
    return sig;
  }

  updateSignatory(
    id: string,
    updates: Partial<SignatoryProfile>,
    actorName: string
  ): SignatoryProfile | null {
    this.ensureMeetingArrays();
    const idx = (this.data.signatories || []).findIndex(s => s.id === id);
    if (idx === -1) return null;
    const current = this.data.signatories![idx];
    const now = new Date().toISOString();

    const validRoleTypes: SignatoryProfile['roleType'][] = [
      'Executive Director',
      'President',
      'Director',
      'Authorized Signatory'
    ];

    if (updates.isDefault === true) {
      for (const s of this.data.signatories!) {
        if (s.id !== id && s.isDefault) {
          s.isDefault = false;
          mongoUpsert('signatories', s.id, s).catch(() => {});
        }
      }
    }

    const nextSigFilename =
      updates.signatureAssetFilename !== undefined
        ? updates.signatureAssetFilename?.trim() || undefined
        : current.signatureAssetFilename;
    const nextStampFilename =
      updates.stampAssetFilename !== undefined
        ? updates.stampAssetFilename?.trim() || undefined
        : current.stampAssetFilename;

    const updated: SignatoryProfile = {
      ...current,
      name: typeof updates.name === 'string' && updates.name.trim() ? updates.name.trim() : current.name,
      title: typeof updates.title === 'string' && updates.title.trim() ? updates.title.trim() : current.title,
      roleType: validRoleTypes.includes(updates.roleType as any)
        ? (updates.roleType as SignatoryProfile['roleType'])
        : current.roleType,
      department:
        typeof updates.department === 'string'
          ? updates.department.trim() || 'Council Secretariat'
          : current.department,
      signatureAssetFilename: nextSigFilename,
      stampAssetFilename: nextStampFilename,
      hasSignatureImage: Boolean(nextSigFilename),
      hasStampImage: Boolean(nextStampFilename),
      active: typeof updates.active === 'boolean' ? updates.active : current.active,
      isDefault: typeof updates.isDefault === 'boolean' ? updates.isDefault : current.isDefault,
      allowedRoles:
        updates.allowedRoles !== undefined
          ? this.normalizeSignatoryRoleList(updates.allowedRoles)
          : current.allowedRoles,
      updatedAt: now,
      updatedBy: actorName
    };

    this.data.signatories![idx] = updated;
    this.save();
    mongoUpsert('signatories', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteSignatory(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.signatories || [];
    if (list.length <= 1) return false;
    const target = list.find(s => s.id === id);
    if (!target) return false;

    this.data.signatories = list.filter(s => s.id !== id);
    if (target.isDefault && this.data.signatories.length > 0) {
      this.data.signatories[0].isDefault = true;
      mongoUpsert('signatories', this.data.signatories[0].id, this.data.signatories[0]).catch(() => {});
    }
    this.save();
    mongoDelete('signatories', id).catch(() => {});
    return true;
  }

  // --- Official Appointment Letters & QR Verification ---
  getEffectiveAppointmentStatus(letter: AppointmentLetter): EffectiveAppointmentStatus {
    if (letter.status === 'Revoked') return 'REVOKED';
    if (letter.expiryDate && letter.expiryDate.trim()) {
      const expTime = new Date(`${letter.expiryDate.trim()}T23:59:59Z`).getTime();
      if (!Number.isNaN(expTime) && Date.now() > expTime) {
        return 'EXPIRED';
      }
    }
    return 'ACTIVE';
  }

  private hydrateAppointmentLetter(letter: AppointmentLetter): AppointmentLetter {
    return {
      ...letter,
      effectiveStatus: this.getEffectiveAppointmentStatus(letter)
    };
  }

  private generateUniqueAppointmentNumber(): string {
    const year = new Date().getFullYear();
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < 25; attempt++) {
      let suffix = '';
      for (let i = 0; i < 4; i++) {
        suffix += chars[crypto.randomInt(0, chars.length)];
      }
      const candidate = `NXG-APT-${year}-${suffix}`;
      if (!(this.data.appointmentLetters || []).some(l => l.letterNumber.toUpperCase() === candidate)) {
        return candidate;
      }
    }
    return `NXG-APT-${year}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  getAppointmentLetters(filters?: {
    search?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
  }): AppointmentLetter[] {
    this.ensureMeetingArrays();
    let list = (this.data.appointmentLetters || []).map(l => this.hydrateAppointmentLetter(l));

    if (filters?.status && filters.status !== 'All') {
      const st = filters.status.toUpperCase();
      list = list.filter(l => l.effectiveStatus === st);
    }

    if (filters?.fromDate) {
      const fromTs = new Date(filters.fromDate).getTime();
      if (!Number.isNaN(fromTs)) {
        list = list.filter(l => new Date(l.issuedAt).getTime() >= fromTs);
      }
    }

    if (filters?.toDate) {
      const toTs = new Date(`${filters.toDate}T23:59:59Z`).getTime();
      if (!Number.isNaN(toTs)) {
        list = list.filter(l => new Date(l.issuedAt).getTime() <= toTs);
      }
    }

    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        l =>
          l.letterNumber.toLowerCase().includes(q) ||
          l.referenceCode.toLowerCase().includes(q) ||
          l.appointeeName.toLowerCase().includes(q) ||
          l.designation.toLowerCase().includes(q) ||
          l.department.toLowerCase().includes(q) ||
          l.chapter.toLowerCase().includes(q) ||
          l.signatoryName.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  }

  getAppointmentLetterById(id: string): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const found = (this.data.appointmentLetters || []).find(
      l => l.id === id || l.letterNumber.toUpperCase() === id.trim().toUpperCase()
    );
    return found ? this.hydrateAppointmentLetter(found) : null;
  }

  getAppointmentLetterByToken(token: string): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const clean = (token || '').trim();
    if (!clean || clean.length < 16) return null;
    const tokenBuf = Buffer.from(clean, 'utf8');
    const found = (this.data.appointmentLetters || []).find(l => {
      if (!l.verificationToken) return false;
      const storedBuf = Buffer.from(l.verificationToken, 'utf8');
      return storedBuf.length === tokenBuf.length && crypto.timingSafeEqual(storedBuf, tokenBuf);
    });
    return found ? this.hydrateAppointmentLetter(found) : null;
  }

  getAppointmentLetterByRefCode(refCode: string): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const { appItem, volMatch, canonicalCode } = this.resolveHolderByRefCode(refCode);
    const cleanUpper = (refCode || '').trim().toUpperCase();
    const matches = (this.data.appointmentLetters || []).filter(l => {
      return (
        l.referenceCode.toUpperCase() === cleanUpper ||
        l.referenceCode.toUpperCase() === canonicalCode.toUpperCase() ||
        l.letterNumber.toUpperCase() === cleanUpper ||
        Boolean(appItem && l.applicationId === appItem.id) ||
        Boolean(volMatch && l.volunteerId === volMatch.id)
      );
    });
    if (matches.length === 0) return null;
    const hydrated = matches.map(m => this.hydrateAppointmentLetter(m));
    hydrated.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
    return hydrated.find(m => m.effectiveStatus === 'ACTIVE') || hydrated[0];
  }

  getEligibleApprovedApplications(): Array<{
    applicationId: string;
    volunteerId?: string;
    referenceCode: string;
    fullName: string;
    email: string;
    phone: string;
    city: string;
    preferredRole: string;
    photoUrl?: string;
    approvedAt: string;
    hasActiveLetter: boolean;
    latestLetterId?: string;
    latestLetterNumber?: string;
    latestLetterStatus?: EffectiveAppointmentStatus;
  }> {
    this.ensureMeetingArrays();
    const approvedApps = this.data.applications.filter(a => a.status === 'Approved');
    const volunteerEligible = approvedApps.map(app => {
      const vol = this.data.volunteers.find(
        v =>
          v.applicationId === app.id ||
          (this.normalizeEmailId(v.email) &&
            this.normalizeEmailId(v.email) === this.normalizeEmailId(app.email))
      );
      const letter = this.getAppointmentLetterByRefCode(app.referenceCode);
      return {
        applicationId: app.id,
        volunteerId: vol?.id,
        referenceCode: app.referenceCode,
        fullName: vol?.fullName || app.fullName,
        email: app.email,
        phone: vol?.phone || app.phone,
        city: vol?.city || app.city,
        preferredRole: vol?.assignedRole || app.preferredRole || 'Council Volunteer',
        photoUrl: vol?.idCardPhotoUrl || app.idCardPhotoUrl || vol?.avatar || app.avatar,
        approvedAt: app.reviewedAt || app.updatedAt || app.createdAt,
        hasActiveLetter: Boolean(letter && letter.effectiveStatus === 'ACTIVE'),
        latestLetterId: letter?.id,
        latestLetterNumber: letter?.letterNumber,
        latestLetterStatus: letter?.effectiveStatus
      };
    });

    const approvedMembers = (this.data.membershipApplications || []).filter(a => a.status === 'Approved');
    const memberEligible = approvedMembers.map(app => {
      const mbr = (this.data.members || []).find(
        m =>
          m.applicationId === app.id ||
          (this.normalizeEmailId(m.email) &&
            this.normalizeEmailId(m.email) === this.normalizeEmailId(app.email))
      );
      const letter = this.getAppointmentLetterByRefCode(app.referenceCode);
      return {
        applicationId: app.id,
        volunteerId: mbr?.id,
        referenceCode: app.referenceCode,
        fullName: mbr?.fullName || app.fullName,
        email: app.email,
        phone: mbr?.phone || app.phone,
        city: mbr?.city || app.city,
        preferredRole: mbr?.membershipTier || app.membershipTier || 'Council Member',
        photoUrl: mbr?.idCardPhotoUrl || app.idCardPhotoUrl || mbr?.avatar || app.avatar,
        approvedAt: app.reviewedAt || app.updatedAt || app.createdAt,
        hasActiveLetter: Boolean(letter && letter.effectiveStatus === 'ACTIVE'),
        latestLetterId: letter?.id,
        latestLetterNumber: letter?.letterNumber,
        latestLetterStatus: letter?.effectiveStatus
      };
    });

    return [...volunteerEligible, ...memberEligible];
  }

  createAppointmentLetter(params: {
    applicationId?: string;
    volunteerId?: string;
    referenceCode: string;
    appointeeName?: string;
    appointeeEmail?: string;
    appointeePhone?: string;
    appointeePhotoUrl?: string;
    country?: string;
    designation: string;
    department: string;
    chapter: string;
    appointmentType: AppointmentType;
    membershipTier: string;
    effectiveDate: string;
    expiryDate?: string;
    tenure: string;
    renewalEligibility: string;
    reportingAuthority: string;
    customNotes?: string;
    signatoryId?: string;
    issuer: { userId: string; name: string; role: string };
  }): { ok: true; letter: AppointmentLetter } | { ok: false; error: string; status: number } {
    this.ensureMeetingArrays();
    const { appItem, volMatch, memAppItem, memberMatch, canonicalCode } = this.resolveHolderByRefCode(
      params.referenceCode || params.applicationId || params.volunteerId || ''
    );

    const targetApp =
      (params.applicationId ? this.getApplicationById(params.applicationId) : null) || appItem;
    const targetMemApp =
      (params.applicationId ? this.getMembershipApplicationById(params.applicationId) : null) || memAppItem;
    const targetVol =
      (params.volunteerId ? this.data.volunteers.find(v => v.id === params.volunteerId) : null) ||
      volMatch;
    const targetMember =
      (params.volunteerId ? (this.data.members || []).find(m => m.id === params.volunteerId) : null) ||
      memberMatch;

    if (!targetApp && !targetVol && !targetMemApp && !targetMember) {
      return { ok: false, status: 404, error: 'Referenced approved application, volunteer, or member was not found.' };
    }
    if (targetApp && targetApp.status !== 'Approved') {
      return {
        ok: false,
        status: 403,
        error: 'Appointment letters may only be generated for Approved applications.'
      };
    }
    if (targetMemApp && targetMemApp.status !== 'Approved' && !targetApp && !targetVol && !targetMember) {
      return {
        ok: false,
        status: 403,
        error: 'Appointment letters may only be generated for Approved membership applications.'
      };
    }

    // Resolve signatory & permission
    const allSignatories = this.getSignatories({ activeOnly: false });
    const chosenSignatory =
      (params.signatoryId ? allSignatories.find(s => s.id === params.signatoryId) : null) ||
      allSignatories.find(s => s.active && s.isDefault) ||
      allSignatories.find(s => s.active);

    if (!chosenSignatory) {
      return { ok: false, status: 400, error: 'No active authorized signatory configured.' };
    }
    if (!chosenSignatory.active) {
      return { ok: false, status: 400, error: 'Selected signatory is currently inactive.' };
    }
    const issuerRoleNorm = params.issuer.role.trim().toUpperCase();
    if (
      issuerRoleNorm !== 'SUPER_ADMIN' &&
      Array.isArray(chosenSignatory.allowedRoles) &&
      !chosenSignatory.allowedRoles.includes(issuerRoleNorm)
    ) {
      return {
        ok: false,
        status: 403,
        error: `Your role (${params.issuer.role}) does not have permission to issue letters under signatory ${chosenSignatory.name}.`
      };
    }

    const nowIso = new Date().toISOString();
    const letter: AppointmentLetter = {
      id: `apt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      applicationId: targetApp?.id || targetMemApp?.id,
      volunteerId: targetVol?.id || targetMember?.id,
      referenceCode:
        targetApp?.referenceCode ||
        targetMemApp?.referenceCode ||
        canonicalCode ||
        params.referenceCode.trim().toUpperCase(),
      letterNumber: this.generateUniqueAppointmentNumber(),
      verificationToken: crypto.randomBytes(24).toString('hex'),
      appointeeName: (
        params.appointeeName ||
        targetVol?.fullName ||
        targetApp?.fullName ||
        targetMember?.fullName ||
        targetMemApp?.fullName ||
        'Council Member'
      ).trim(),
      appointeeEmail: (
        params.appointeeEmail ||
        targetVol?.email ||
        targetApp?.email ||
        targetMember?.email ||
        targetMemApp?.email ||
        ''
      )
        .trim()
        .toLowerCase(),
      appointeePhone: (
        params.appointeePhone ||
        targetVol?.phone ||
        targetApp?.phone ||
        targetMember?.phone ||
        targetMemApp?.phone ||
        ''
      ).trim(),
      appointeePhotoUrl:
        params.appointeePhotoUrl ||
        targetVol?.idCardPhotoUrl ||
        targetApp?.idCardPhotoUrl ||
        targetMember?.idCardPhotoUrl ||
        targetMemApp?.idCardPhotoUrl ||
        targetVol?.avatar ||
        targetApp?.avatar ||
        targetMember?.avatar ||
        targetMemApp?.avatar,
      country: (params.country || targetMember?.country || targetMemApp?.country || 'Pakistan').trim(),
      designation: params.designation.trim().slice(0, 100),
      department: params.department.trim(),
      chapter: (
        params.chapter ||
        targetVol?.city ||
        targetApp?.city ||
        targetMember?.city ||
        targetMemApp?.city ||
        'Sialkot'
      ).trim(),
      appointmentType: params.appointmentType || 'Volunteer',
      membershipTier: (
        params.membershipTier ||
        targetVol?.membershipTier ||
        targetMember?.membershipTier ||
        targetMemApp?.membershipTier ||
        'Active Volunteer Scholar'
      ).trim(),
      effectiveDate: (params.effectiveDate || nowIso.split('T')[0]).trim(),
      expiryDate: params.expiryDate?.trim() || undefined,
      tenure: (params.tenure || '12 Months (Renewable)').trim(),
      renewalEligibility: (params.renewalEligibility || 'Eligible upon satisfactory performance review').trim(),
      reportingAuthority: (params.reportingAuthority || 'Director of Operations & Council Secretariat').trim(),
      customNotes: params.customNotes?.trim() || '',
      signatoryId: chosenSignatory.id,
      signatoryName: chosenSignatory.name,
      signatoryTitle: chosenSignatory.title,
      signatoryRoleType: chosenSignatory.roleType,
      issuedBy: params.issuer.userId,
      issuedByName: params.issuer.name,
      issuedByRole: params.issuer.role,
      issuedAt: nowIso,
      updatedAt: nowIso,
      downloadCount: 0,
      status: 'Active',
      emailNotificationCount: 0
    };

    this.data.appointmentLetters!.unshift(letter);
    this.save();
    mongoUpsert('appointmentLetters', letter.id, letter).catch(() => {});
    return { ok: true, letter: this.hydrateAppointmentLetter(letter) };
  }

  updateAppointmentLetter(
    id: string,
    updates: Partial<AppointmentLetter>,
    editorRole: string
  ): { ok: true; letter: AppointmentLetter } | { ok: false; status: number; error: string } {
    this.ensureMeetingArrays();
    const idx = (this.data.appointmentLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return { ok: false, status: 404, error: 'Appointment letter not found.' };
    const current = this.data.appointmentLetters![idx];

    let nextSignatoryName = current.signatoryName;
    let nextSignatoryTitle = current.signatoryTitle;
    let nextSignatoryRoleType = current.signatoryRoleType;
    let nextSignatoryId = current.signatoryId;

    if (updates.signatoryId && updates.signatoryId !== current.signatoryId) {
      const sig = this.getSignatoryById(updates.signatoryId);
      if (!sig || !sig.active) {
        return { ok: false, status: 400, error: 'Selected signatory is invalid or inactive.' };
      }
      const roleNorm = editorRole.trim().toUpperCase();
      if (roleNorm !== 'SUPER_ADMIN' && Array.isArray(sig.allowedRoles) && !sig.allowedRoles.includes(roleNorm)) {
        return { ok: false, status: 403, error: `Role ${editorRole} is not authorized to assign signatory ${sig.name}.` };
      }
      nextSignatoryId = sig.id;
      nextSignatoryName = sig.name;
      nextSignatoryTitle = sig.title;
      nextSignatoryRoleType = sig.roleType;
    }

    // Strict immutability protection: never allow client mutation of letterNumber, verificationToken, issuedBy*, issuedAt
    const updated: AppointmentLetter = {
      ...current,
      appointeeName:
        typeof updates.appointeeName === 'string' && updates.appointeeName.trim()
          ? updates.appointeeName.trim()
          : current.appointeeName,
      country: typeof updates.country === 'string' ? updates.country.trim() || current.country : current.country,
      designation:
        typeof updates.designation === 'string' && updates.designation.trim()
          ? updates.designation.trim()
          : current.designation,
      department:
        typeof updates.department === 'string' && updates.department.trim()
          ? updates.department.trim()
          : current.department,
      chapter:
        typeof updates.chapter === 'string' && updates.chapter.trim()
          ? updates.chapter.trim()
          : current.chapter,
      appointmentType: updates.appointmentType || current.appointmentType,
      membershipTier:
        typeof updates.membershipTier === 'string' && updates.membershipTier.trim()
          ? updates.membershipTier.trim()
          : current.membershipTier,
      effectiveDate:
        typeof updates.effectiveDate === 'string' && updates.effectiveDate.trim()
          ? updates.effectiveDate.trim()
          : current.effectiveDate,
      expiryDate: updates.expiryDate !== undefined ? updates.expiryDate?.trim() || undefined : current.expiryDate,
      tenure:
        typeof updates.tenure === 'string' && updates.tenure.trim() ? updates.tenure.trim() : current.tenure,
      renewalEligibility:
        typeof updates.renewalEligibility === 'string' && updates.renewalEligibility.trim()
          ? updates.renewalEligibility.trim()
          : current.renewalEligibility,
      reportingAuthority:
        typeof updates.reportingAuthority === 'string' && updates.reportingAuthority.trim()
          ? updates.reportingAuthority.trim()
          : current.reportingAuthority,
      customNotes: updates.customNotes !== undefined ? updates.customNotes.trim() : current.customNotes,
      signatoryId: nextSignatoryId,
      signatoryName: nextSignatoryName,
      signatoryTitle: nextSignatoryTitle,
      signatoryRoleType: nextSignatoryRoleType,
      updatedAt: new Date().toISOString()
    };

    this.data.appointmentLetters![idx] = updated;
    this.save();
    mongoUpsert('appointmentLetters', updated.id, updated).catch(() => {});
    return { ok: true, letter: this.hydrateAppointmentLetter(updated) };
  }

  updateAppointmentLetterStatus(
    id: string,
    status: AppointmentLetterStatus,
    actor: { userId: string; name: string },
    reason?: string
  ): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.appointmentLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.appointmentLetters![idx];
    const nowIso = new Date().toISOString();

    const updated: AppointmentLetter = {
      ...current,
      status,
      updatedAt: nowIso,
      ...(status === 'Revoked'
        ? {
            revokedBy: actor.userId,
            revokedByName: actor.name,
            revokedAt: nowIso,
            revocationReason: (reason || 'Revoked by authorized Secretariat administrator.').trim()
          }
        : {
            revokedBy: undefined,
            revokedByName: undefined,
            revokedAt: undefined,
            revocationReason: undefined
          })
    };

    this.data.appointmentLetters![idx] = updated;
    this.save();
    mongoUpsert('appointmentLetters', updated.id, updated).catch(() => {});
    return this.hydrateAppointmentLetter(updated);
  }

  incrementAppointmentLetterDownload(id: string): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.appointmentLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.appointmentLetters![idx];
    current.downloadCount = (current.downloadCount || 0) + 1;
    this.save();
    mongoUpsert('appointmentLetters', current.id, current).catch(() => {});
    return this.hydrateAppointmentLetter(current);
  }

  markAppointmentEmailSent(id: string): AppointmentLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.appointmentLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.appointmentLetters![idx];
    current.lastEmailSentAt = new Date().toISOString();
    current.emailNotificationCount = (current.emailNotificationCount || 0) + 1;
    this.save();
    mongoUpsert('appointmentLetters', current.id, current).catch(() => {});
    return this.hydrateAppointmentLetter(current);
  }
    deleteAppointmentLetter(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.appointmentLetters || [];
    const target = list.find(
      l => l.id === id || l.letterNumber.toUpperCase() === id.trim().toUpperCase()
    );
    if (!target) return false;

    this.data.appointmentLetters = list.filter(l => l.id !== target.id);
    this.save();
    mongoDelete('appointmentLetters', target.id).catch(() => {});
    return true;
  }

  // --- Official Recommendation Letters & QR Verification ---
  getEffectiveRecommendationStatus(letter: RecommendationLetter): EffectiveRecommendationStatus {
    if (letter.status === 'Revoked') return 'REVOKED';
    if (letter.validUntil && letter.validUntil.trim()) {
      const expTime = new Date(`${letter.validUntil.trim()}T23:59:59Z`).getTime();
      if (!Number.isNaN(expTime) && Date.now() > expTime) {
        return 'EXPIRED';
      }
    }
    return 'ACTIVE';
  }

  private hydrateRecommendationLetter(letter: RecommendationLetter): RecommendationLetter {
    return {
      ...letter,
      effectiveStatus: this.getEffectiveRecommendationStatus(letter)
    };
  }

  private generateUniqueRecommendationNumber(): string {
    const year = new Date().getFullYear();
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < 25; attempt++) {
      let suffix = '';
      for (let i = 0; i < 4; i++) {
        suffix += chars[crypto.randomInt(0, chars.length)];
      }
      const candidate = `NXG-REC-${year}-${suffix}`;
      if (!(this.data.recommendationLetters || []).some(l => l.letterNumber.toUpperCase() === candidate)) {
        return candidate;
      }
    }
    return `NXG-REC-${year}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  getRecommendationLetters(filters?: {
    search?: string;
    status?: string;
  }): RecommendationLetter[] {
    this.ensureMeetingArrays();
    let list = (this.data.recommendationLetters || []).map(l => this.hydrateRecommendationLetter(l));

    if (filters?.status && filters.status !== 'All') {
      const st = filters.status.toUpperCase();
      list = list.filter(l => l.effectiveStatus === st);
    }

    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        l =>
          l.letterNumber.toLowerCase().includes(q) ||
          l.recipientName.toLowerCase().includes(q) ||
          (l.recipientEmail || '').toLowerCase().includes(q) ||
          (l.letterCategory || '').toLowerCase().includes(q) ||
          (l.documentTitle || '').toLowerCase().includes(q) ||
          l.organizationRole.toLowerCase().includes(q) ||
          l.programOrPurpose.toLowerCase().includes(q) ||
          l.signatoryName.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  }

  getRecommendationLetterById(id: string): RecommendationLetter | null {
    this.ensureMeetingArrays();
    const clean = (id || '').trim();
    if (!clean) return null;
    const found = (this.data.recommendationLetters || []).find(
      l => l.id === clean || l.letterNumber.toUpperCase() === clean.toUpperCase()
    );
    return found ? this.hydrateRecommendationLetter(found) : null;
  }

  getRecommendationLetterByToken(token: string): RecommendationLetter | null {
    this.ensureMeetingArrays();
    const clean = (token || '').trim();
    if (!clean || clean.length < 16) return null;
    const tokenBuf = Buffer.from(clean, 'utf8');
    const found = (this.data.recommendationLetters || []).find(l => {
      if (!l.verificationToken) return false;
      const storedBuf = Buffer.from(l.verificationToken, 'utf8');
      return storedBuf.length === tokenBuf.length && crypto.timingSafeEqual(storedBuf, tokenBuf);
    });
    return found ? this.hydrateRecommendationLetter(found) : null;
  }

  createRecommendationLetter(params: {
    referenceCode?: string;
    letterCategory?: string;
    documentTitle?: string;
    tableHeading?: string;
    purposeLabel?: string;
    recipientTitle?: string;
    recipientName: string;
    recipientEmail?: string;
    recipientPhone?: string;
    location?: string;
    nationality?: string;
    organizationRole: string;
    programOrPurpose: string;
    scholarshipDetail?: string;
    addressee?: string;
    subjectLine?: string;
    salutation?: string;
    bodyParagraphs?: string[];
    organizationName?: string;
    organizationSubtitle?: string;
    organizationAddress?: string;
    organizationEmail?: string;
    organizationPhone?: string;
    organizationWebsite?: string;
    registrationNumber?: string;
    issueDate?: string;
    validUntil?: string;
    signatoryId?: string;
    signatoryName?: string;
    signatoryTitle?: string;
    includeOfficialSeal?: boolean;
    includeQrVerification?: boolean;
    issuer: { userId: string; name: string; role: string };
  }): { ok: true; letter: RecommendationLetter } | { ok: false; error: string; status: number } {
    this.ensureMeetingArrays();

    const recipientName = String(params.recipientName || '').trim();
    if (!recipientName) {
      return { ok: false, error: 'Recipient / applicant full name is required.', status: 400 };
    }

    const organizationRole = String(params.organizationRole || '').trim();
    if (!organizationRole) {
      return { ok: false, error: 'Organizational position / role is required.', status: 400 };
    }

    const programOrPurpose = String(params.programOrPurpose || '').trim();
    if (!programOrPurpose) {
      return { ok: false, error: 'Scholarship / program purpose is required.', status: 400 };
    }

    const rawParagraphs = Array.isArray(params.bodyParagraphs)
      ? params.bodyParagraphs.map(p => String(p || '').trim()).filter(Boolean)
      : [];
    if (rawParagraphs.length === 0) {
      return { ok: false, error: 'At least one recommendation letter body paragraph is required.', status: 400 };
    }

    const allSignatories = this.getSignatories({ activeOnly: false });
    let signatory: SignatoryProfile | undefined;
    if (params.signatoryId) {
      signatory = allSignatories.find(s => s.id === params.signatoryId && s.active) || allSignatories.find(s => s.id === params.signatoryId);
    }
    if (!signatory) {
      signatory = allSignatories.find(s => s.isDefault && s.active) || allSignatories.find(s => s.active) || allSignatories[0];
    }

    const settings = this.getSettings();
    const nowIso = new Date().toISOString();
    const recipientTitle = params.recipientTitle !== undefined ? String(params.recipientTitle).trim() : 'Ms.';
    const displayRecipient = recipientTitle ? `${recipientTitle} ${recipientName}` : recipientName;

    const letter: RecommendationLetter = {
      id: `rec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      letterNumber: this.generateUniqueRecommendationNumber(),
      verificationToken: crypto.randomBytes(24).toString('hex'),
      referenceCode: params.referenceCode?.trim() || undefined,
      letterCategory: String(params.letterCategory || 'Recommendation Letter').trim(),
      documentTitle: String(params.documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION').trim(),
      tableHeading: String(params.tableHeading || 'APPLICANT INFORMATION').trim(),
      purposeLabel: String(params.purposeLabel || 'Scholarship / Program:').trim(),
      recipientTitle,
      recipientName,
      recipientEmail: params.recipientEmail?.trim() || undefined,
      recipientPhone: params.recipientPhone?.trim() || undefined,
      location: String(params.location || 'Pakistan').trim(),
      nationality: String(params.nationality || 'Pakistani').trim(),
      organizationRole,
      programOrPurpose,
      scholarshipDetail: String(params.scholarshipDetail || programOrPurpose).trim(),
      addressee: String(params.addressee || 'To Whom It May Concern').trim(),
      subjectLine: String(params.subjectLine || `Official Recommendation for ${displayRecipient}`).trim(),
      salutation: String(params.salutation || 'Dear Members of the Selection Committee,').trim(),
      bodyParagraphs: rawParagraphs,
      organizationName: String(params.organizationName || settings.organizationName || 'NexGen Women Empowerment & Youth Leadership Council').trim(),
      organizationSubtitle: String(params.organizationSubtitle || settings.tagline || 'Council Secretariat · Women Empowerment & Youth Leadership').trim(),
      organizationAddress: String(params.organizationAddress || settings.officeAddress || 'Executive Secretariat, Sialkot, Pakistan').trim(),
      organizationEmail: String(params.organizationEmail || settings.contactEmail || settings.emailSenderEmail || 'admin@nexgencouncil.bond').trim(),
      organizationPhone: String(params.organizationPhone || settings.contactPhone || '+1 (800) 482-9380').trim(),
      organizationWebsite: String(params.organizationWebsite || settings.siteUrl || 'https://nexgencouncil.bond').trim(),
      registrationNumber: String(params.registrationNumber || settings.registrationNumber || 'Registered Civil Society & Non-Profit Initiative #092-2024').trim(),
      issueDate: params.issueDate?.trim() || nowIso.split('T')[0],
      validUntil: params.validUntil?.trim() || undefined,
      signatoryId: signatory?.id,
      signatoryName: String(params.signatoryName || signatory?.name || 'Minahil Imran Awan').trim(),
      signatoryTitle: String(params.signatoryTitle || signatory?.title || 'Founder & Executive Director').trim(),
      signatoryRoleType: signatory?.roleType || 'Authorized Signatory',
      includeOfficialSeal: params.includeOfficialSeal !== false,
      includeQrVerification: params.includeQrVerification !== false,
      issuedBy: params.issuer.userId,
      issuedByName: params.issuer.name,
      issuedByRole: params.issuer.role,
      issuedAt: nowIso,
      updatedAt: nowIso,
      downloadCount: 0,
      status: 'Active',
      emailNotificationCount: 0
    };

    this.data.recommendationLetters!.unshift(letter);
    this.save();
    mongoUpsert('recommendationLetters', letter.id, letter).catch(() => {});
    return { ok: true, letter: this.hydrateRecommendationLetter(letter) };
  }

  updateRecommendationLetter(
    id: string,
    updates: Partial<RecommendationLetter>
  ): { ok: true; letter: RecommendationLetter } | { ok: false; status: number; error: string } {
    this.ensureMeetingArrays();
    const idx = (this.data.recommendationLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return { ok: false, status: 404, error: 'Recommendation letter not found.' };
    const current = this.data.recommendationLetters![idx];

    let resolvedSignatory: SignatoryProfile | undefined;
    if (updates.signatoryId && updates.signatoryId !== current.signatoryId) {
      resolvedSignatory = this.getSignatoryById(updates.signatoryId) || undefined;
    }

    const updated: RecommendationLetter = {
      ...current,
      ...(updates.referenceCode !== undefined ? { referenceCode: updates.referenceCode?.trim() || undefined } : {}),
      ...(updates.letterCategory !== undefined ? { letterCategory: updates.letterCategory.trim() || 'Recommendation Letter' } : {}),
      ...(updates.documentTitle !== undefined ? { documentTitle: updates.documentTitle.trim() || 'OFFICIAL LETTER OF RECOMMENDATION' } : {}),
      ...(updates.tableHeading !== undefined ? { tableHeading: updates.tableHeading.trim() || 'APPLICANT INFORMATION' } : {}),
      ...(updates.purposeLabel !== undefined ? { purposeLabel: updates.purposeLabel.trim() || 'Scholarship / Program:' } : {}),
      ...(updates.recipientTitle !== undefined ? { recipientTitle: updates.recipientTitle?.trim() || '' } : {}),
      ...(updates.recipientName !== undefined && updates.recipientName.trim()
        ? { recipientName: updates.recipientName.trim() }
        : {}),
      ...(updates.recipientEmail !== undefined ? { recipientEmail: updates.recipientEmail?.trim() || undefined } : {}),
      ...(updates.recipientPhone !== undefined ? { recipientPhone: updates.recipientPhone?.trim() || undefined } : {}),
      ...(updates.location !== undefined ? { location: updates.location.trim() } : {}),
      ...(updates.nationality !== undefined ? { nationality: updates.nationality.trim() } : {}),
      ...(updates.organizationRole !== undefined && updates.organizationRole.trim()
        ? { organizationRole: updates.organizationRole.trim() }
        : {}),
      ...(updates.programOrPurpose !== undefined && updates.programOrPurpose.trim()
        ? { programOrPurpose: updates.programOrPurpose.trim() }
        : {}),
      ...(updates.scholarshipDetail !== undefined ? { scholarshipDetail: updates.scholarshipDetail.trim() } : {}),
      ...(updates.addressee !== undefined ? { addressee: updates.addressee.trim() } : {}),
      ...(updates.subjectLine !== undefined ? { subjectLine: updates.subjectLine.trim() } : {}),
      ...(updates.salutation !== undefined ? { salutation: updates.salutation.trim() } : {}),
      ...(Array.isArray(updates.bodyParagraphs) && updates.bodyParagraphs.length > 0
        ? { bodyParagraphs: updates.bodyParagraphs.map(p => String(p || '').trim()).filter(Boolean) }
        : {}),
      ...(updates.organizationName !== undefined ? { organizationName: updates.organizationName.trim() } : {}),
      ...(updates.organizationSubtitle !== undefined ? { organizationSubtitle: updates.organizationSubtitle.trim() } : {}),
      ...(updates.organizationAddress !== undefined ? { organizationAddress: updates.organizationAddress.trim() } : {}),
      ...(updates.organizationEmail !== undefined ? { organizationEmail: updates.organizationEmail.trim() } : {}),
      ...(updates.organizationPhone !== undefined ? { organizationPhone: updates.organizationPhone.trim() } : {}),
      ...(updates.organizationWebsite !== undefined ? { organizationWebsite: updates.organizationWebsite.trim() } : {}),
      ...(updates.registrationNumber !== undefined ? { registrationNumber: updates.registrationNumber.trim() } : {}),
      ...(updates.issueDate !== undefined ? { issueDate: updates.issueDate.trim() } : {}),
      ...(updates.validUntil !== undefined ? { validUntil: updates.validUntil?.trim() || undefined } : {}),
      ...(updates.includeOfficialSeal !== undefined ? { includeOfficialSeal: Boolean(updates.includeOfficialSeal) } : {}),
      ...(updates.includeQrVerification !== undefined ? { includeQrVerification: Boolean(updates.includeQrVerification) } : {}),
      ...(resolvedSignatory
        ? {
            signatoryId: resolvedSignatory.id,
            signatoryName: updates.signatoryName?.trim() || resolvedSignatory.name,
            signatoryTitle: updates.signatoryTitle?.trim() || resolvedSignatory.title,
            signatoryRoleType: resolvedSignatory.roleType
          }
        : {
            ...(updates.signatoryId !== undefined ? { signatoryId: updates.signatoryId || undefined } : {}),
            ...(updates.signatoryName !== undefined && updates.signatoryName.trim()
              ? { signatoryName: updates.signatoryName.trim() }
              : {}),
            ...(updates.signatoryTitle !== undefined && updates.signatoryTitle.trim()
              ? { signatoryTitle: updates.signatoryTitle.trim() }
              : {})
          }),
      updatedAt: new Date().toISOString()
    };

    this.data.recommendationLetters![idx] = updated;
    this.save();
    mongoUpsert('recommendationLetters', updated.id, updated).catch(() => {});
    return { ok: true, letter: this.hydrateRecommendationLetter(updated) };
  }

  updateRecommendationLetterStatus(
    id: string,
    status: RecommendationLetterStatus,
    actor: { userId: string; name: string },
    reason?: string
  ): RecommendationLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.recommendationLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.recommendationLetters![idx];
    const nowIso = new Date().toISOString();

    const updated: RecommendationLetter = {
      ...current,
      status,
      updatedAt: nowIso,
      ...(status === 'Revoked'
        ? {
            revokedBy: actor.userId,
            revokedByName: actor.name,
            revokedAt: nowIso,
            revocationReason: (reason || 'Revoked by authorized Secretariat administrator.').trim()
          }
        : {
            revokedBy: undefined,
            revokedByName: undefined,
            revokedAt: undefined,
            revocationReason: undefined
          })
    };

    this.data.recommendationLetters![idx] = updated;
    this.save();
    mongoUpsert('recommendationLetters', updated.id, updated).catch(() => {});
    return this.hydrateRecommendationLetter(updated);
  }

  incrementRecommendationLetterDownload(id: string): RecommendationLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.recommendationLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.recommendationLetters![idx];
    current.downloadCount = (current.downloadCount || 0) + 1;
    this.save();
    mongoUpsert('recommendationLetters', current.id, current).catch(() => {});
    return this.hydrateRecommendationLetter(current);
  }

  markRecommendationEmailSent(id: string, recipientEmail?: string): RecommendationLetter | null {
    this.ensureMeetingArrays();
    const idx = (this.data.recommendationLetters || []).findIndex(l => l.id === id);
    if (idx === -1) return null;
    const current = this.data.recommendationLetters![idx];
    current.lastEmailSentAt = new Date().toISOString();
    if (recipientEmail) {
      current.lastEmailRecipient = recipientEmail;
    }
    current.emailNotificationCount = (current.emailNotificationCount || 0) + 1;
    this.save();
    mongoUpsert('recommendationLetters', current.id, current).catch(() => {});
    return this.hydrateRecommendationLetter(current);
  }

  deleteRecommendationLetter(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.recommendationLetters || [];
    const target = list.find(
      l => l.id === id || l.letterNumber.toUpperCase() === id.trim().toUpperCase()
    );
    if (!target) return false;

    this.data.recommendationLetters = list.filter(l => l.id !== target.id);
    this.save();
    mongoDelete('recommendationLetters', target.id).catch(() => {});
    return true;
  }

  // --- Programs ---
  getPrograms(publishedOnly = false) {
    if (publishedOnly) {
      return this.data.programs.filter(p => p.status === 'Published');
    }
    return this.data.programs;
  }

  getProgramBySlugOrId(identifier: string) {
    const clean = (identifier || '').trim().toLowerCase();
    return this.data.programs.find(
      p => p.id.toLowerCase() === clean || (p.slug && p.slug.toLowerCase() === clean)
    ) || null;
  }

  getProgramBySlug(slug: string) {
    const clean = (slug || '').trim().toLowerCase();
    return this.data.programs.find(
      p => (p.slug && p.slug.toLowerCase() === clean) || p.id.toLowerCase() === clean
    ) || null;
  }

  private normalizeProgramFields(raw: Partial<Program>): Partial<Program> {
    const out: Partial<Program> = { ...raw };
    if (typeof out.fullDescription === 'string') {
      out.fullDescription = sanitizeRichHtmlServer(out.fullDescription);
    }
    if (out.registrationForm !== undefined) {
      out.registrationForm = this.sanitizeRegistrationFormConfig(out.registrationForm);
    }
    if (out.applicationStatus !== undefined) {
      out.applicationStatus =
        out.applicationStatus === 'coming_soon' || out.applicationStatus === 'closed'
          ? out.applicationStatus
          : 'open';
    }
    if (typeof out.applyButtonText === 'string') {
      out.applyButtonText = out.applyButtonText.trim().slice(0, 60);
    }
    if (typeof out.applicationStatusNote === 'string') {
      out.applicationStatusNote = out.applicationStatusNote.trim().slice(0, 240);
    }
    if (out.capacity !== undefined) {
      out.capacity = Math.max(0, Math.floor(Number(out.capacity) || 0));
    }
    if (out.registeredCount !== undefined) {
      out.registeredCount = Math.max(0, Math.floor(Number(out.registeredCount) || 0));
    }
    return out;
  }

  createProgram(programData: Omit<Program, 'id' | 'createdAt'>) {
    const normalized = this.normalizeProgramFields(programData);
    const now = new Date().toISOString();
    const newProgram: Program = {
      ...(normalized as Omit<Program, 'id' | 'createdAt'>),
      id: `prg_${Date.now()}`,
      registeredCount: normalized.registeredCount ?? 0,
      showCapacity: normalized.showCapacity !== undefined ? normalized.showCapacity : true,
      waitlistEnabled: Boolean(normalized.waitlistEnabled),
      createdAt: now,
      updatedAt: now
    };
    this.data.programs.unshift(newProgram);
    this.save();
    mongoUpsert('programs', newProgram.id, newProgram).catch(() => {});
    return newProgram;
  }

  updateProgram(id: string, updates: Partial<Program>) {
    const idx = this.data.programs.findIndex(p => p.id === id);
    if (idx === -1) return null;
    const normalized = this.normalizeProgramFields(updates);
    this.data.programs[idx] = {
      ...this.data.programs[idx],
      ...normalized,
      updatedAt: new Date().toISOString()
    };
    this.save();
    mongoUpsert('programs', id, this.data.programs[idx]).catch(() => {});
    return this.data.programs[idx];
  }

  deleteProgram(id: string) {
    this.data.programs = this.data.programs.filter(p => p.id !== id);
    this.save();
    mongoDelete('programs', id).catch(() => {});
  }

  // --- Program Registrations & Form Builder ---
  getProgramRegistrations(programId?: string): ProgramRegistration[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.programRegistrations || [])];
    if (programId && programId.trim() && programId !== 'all') {
      list = list.filter(r => r.programId === programId);
    }
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  getProgramRegistrationById(id: string): ProgramRegistration | null {
    this.ensureMeetingArrays();
    return (this.data.programRegistrations || []).find(r => r.id === id) || null;
  }

  registerProgramWithForm(
    programId: string,
    payload: {
      fullName: string;
      email: string;
      phone?: string;
      organization?: string;
      city?: string;
      answers: Record<string, string | string[] | boolean>;
      fieldLabels: Record<string, string>;
    }
  ): {
    status: 'ok' | 'waitlisted' | 'full' | 'not_found' | 'duplicate' | 'coming_soon' | 'closed';
    program?: Program;
    registration?: ProgramRegistration;
  } {
    this.ensureMeetingArrays();
    const cleanId = (programId || '').trim().toLowerCase();
    const idx = this.data.programs.findIndex(
      p => p.id.toLowerCase() === cleanId || (p.slug && p.slug.toLowerCase() === cleanId)
    );
    if (idx === -1) return { status: 'not_found' };

    const prg = this.data.programs[idx];
    if (prg.applicationStatus === 'coming_soon') {
      return { status: 'coming_soon', program: prg };
    }
    if (prg.applicationStatus === 'closed' || prg.registrationForm?.enabled === false) {
      return { status: 'closed', program: prg };
    }
    const cleanEmail = payload.email.trim().toLowerCase();

    const duplicate = (this.data.programRegistrations || []).find(
      r =>
        r.programId === prg.id &&
        r.status !== 'Cancelled' &&
        r.email.trim().toLowerCase() === cleanEmail
    );
    if (duplicate) {
      return { status: 'duplicate', program: prg, registration: duplicate };
    }

    const cap = Number(prg.capacity || 0);
    const currentReg = Number(prg.registeredCount || 0);
    let isWaitlisted = false;

    if (cap > 0 && currentReg >= cap) {
      if (!prg.waitlistEnabled) {
        return { status: 'full', program: prg };
      }
      isWaitlisted = true;
    }

    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    const codeToken = crypto.randomBytes(2).toString('hex').toUpperCase();
    const registrationCode = `NXG-PRG-${year}-${codeToken}`;

    const registration: ProgramRegistration = {
      id: `preg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      registrationCode,
      programId: prg.id,
      programTitle: prg.title,
      programStartDate: prg.startDate,
      fullName: payload.fullName.trim(),
      email: cleanEmail,
      phone: payload.phone?.trim() || undefined,
      organization: payload.organization?.trim() || undefined,
      city: payload.city?.trim() || undefined,
      answers: payload.answers || {},
      fieldLabels: payload.fieldLabels || {},
      status: isWaitlisted ? 'Waitlisted' : 'Pending',
      createdAt: now,
      updatedAt: now
    };

    const updatedProgram: Program = {
      ...prg,
      registeredCount: currentReg + 1,
      updatedAt: now
    };

    this.data.programs[idx] = updatedProgram;
    this.data.programRegistrations!.unshift(registration);
    this.save();
    mongoUpsert('programs', updatedProgram.id, updatedProgram).catch(() => {});
    mongoUpsert('programRegistrations', registration.id, registration).catch(() => {});

    return {
      status: isWaitlisted ? 'waitlisted' : 'ok',
      program: updatedProgram,
      registration
    };
  }

  updateProgramRegistration(
    id: string,
    updates: { status?: ProgramRegistrationStatus; notes?: string }
  ): ProgramRegistration | null {
    this.ensureMeetingArrays();
    const list = this.data.programRegistrations || [];
    const idx = list.findIndex(r => r.id === id);
    if (idx === -1) return null;

    const existing = list[idx];
    const now = new Date().toISOString();
    const nextStatus = updates.status || existing.status;

    if (nextStatus !== existing.status) {
      const prgIdx = this.data.programs.findIndex(p => p.id === existing.programId);
      if (prgIdx !== -1) {
        const prg = this.data.programs[prgIdx];
        const cur = Number(prg.registeredCount || 0);
        let nextCount = cur;
        if (existing.status !== 'Cancelled' && nextStatus === 'Cancelled') {
          nextCount = Math.max(0, cur - 1);
        } else if (existing.status === 'Cancelled' && nextStatus !== 'Cancelled') {
          nextCount = cur + 1;
        }
        if (nextCount !== cur) {
          this.data.programs[prgIdx] = { ...prg, registeredCount: nextCount, updatedAt: now };
          mongoUpsert('programs', prg.id, this.data.programs[prgIdx]).catch(() => {});
        }
      }
    }

    const updated: ProgramRegistration = {
      ...existing,
      status: nextStatus,
      notes: updates.notes !== undefined ? updates.notes.trim() : existing.notes,
      updatedAt: now
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('programRegistrations', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteProgramRegistration(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.programRegistrations || [];
    const target = list.find(r => r.id === id);
    if (!target) return false;

    if (target.status !== 'Cancelled') {
      const prgIdx = this.data.programs.findIndex(p => p.id === target.programId);
      if (prgIdx !== -1) {
        const prg = this.data.programs[prgIdx];
        const nextCount = Math.max(0, Number(prg.registeredCount || 0) - 1);
        this.data.programs[prgIdx] = {
          ...prg,
          registeredCount: nextCount,
          updatedAt: new Date().toISOString()
        };
        mongoUpsert('programs', prg.id, this.data.programs[prgIdx]).catch(() => {});
      }
    }

    this.data.programRegistrations = list.filter(r => r.id !== id);
    this.save();
    mongoDelete('programRegistrations', id).catch(() => {});
    return true;
  }

  applyProgramFormToAll(
    formConfig: EventRegistrationFormConfig,
    targetProgramIds?: string[]
  ): number {
    const cleanConfig = this.sanitizeRegistrationFormConfig(formConfig);
    if (!cleanConfig) return 0;

    const now = new Date().toISOString();
    let count = 0;
    const idSet =
      Array.isArray(targetProgramIds) && targetProgramIds.length > 0 ? new Set(targetProgramIds) : null;

    this.data.programs = this.data.programs.map(prg => {
      const shouldUpdate = idSet ? idSet.has(prg.id) : prg.status === 'Published';
      if (!shouldUpdate) return prg;
      count++;
      const updated: Program = {
        ...prg,
        registrationForm: cleanConfig,
        updatedAt: now
      };
      mongoUpsert('programs', updated.id, updated).catch(() => {});
      return updated;
    });

    if (count > 0) {
      this.save();
    }
    return count;
  }

  // --- Link Shortener & Click Analytics ---
  private static readonly RESERVED_SHORT_CODES = new Set([
    'api',
    'admin',
    'login',
    'events',
    'programs',
    'news',
    'gallery',
    'team',
    'volunteer',
    'membership',
    'track',
    'contact',
    'donate',
    'faq',
    'terms',
    'privacy',
    'privacy-policy',
    'cookies',
    'cookie-policy',
    'safeguarding',
    'safeguarding-policy',
    'donation-policy',
    'refund-policy',
    'disclaimer',
    'legal',
    'meetings',
    'meeting',
    'room',
    'meet',
    'go',
    'uploads',
    'assets',
    '404'
  ]);

  getShortLinks(): ShortLink[] {
    this.ensureMeetingArrays();
    return [...(this.data.shortLinks || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  getShortLinkById(id: string): ShortLink | null {
    this.ensureMeetingArrays();
    return (this.data.shortLinks || []).find(l => l.id === id) || null;
  }

  getShortLinkByCode(code: string): ShortLink | null {
    this.ensureMeetingArrays();
    const clean = (code || '').trim().toLowerCase();
    if (!clean) return null;
    return (this.data.shortLinks || []).find(l => l.code.toLowerCase() === clean) || null;
  }

  normalizeShortCode(raw?: string): string {
    if (!raw || typeof raw !== 'string') return '';
    return raw
      .trim()
      .replace(/^\/?(go\/)?/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
  }

  generateUniqueShortCode(preferred?: string): string {
    this.ensureMeetingArrays();
    const existing = new Set((this.data.shortLinks || []).map(l => l.code.toLowerCase()));
    const normalizedPref = this.normalizeShortCode(preferred);
    if (
      normalizedPref &&
      normalizedPref.length >= 2 &&
      !Database.RESERVED_SHORT_CODES.has(normalizedPref.toLowerCase()) &&
      !existing.has(normalizedPref.toLowerCase())
    ) {
      return normalizedPref;
    }

    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    for (let attempt = 0; attempt < 40; attempt++) {
      let candidate = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        candidate += alphabet[bytes[i] % alphabet.length];
      }
      if (!existing.has(candidate) && !Database.RESERVED_SHORT_CODES.has(candidate)) {
        return candidate;
      }
    }
    return `go${Date.now().toString(36).slice(-5)}`;
  }

  createShortLink(input: {
    title?: string;
    targetUrl: string;
    customCode?: string;
    category?: ShortLinkCategory;
    linkedEntityType?: 'event' | 'program' | 'meeting' | 'other';
    linkedEntityId?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    expiresAt?: string;
    status?: 'Active' | 'Paused';
    createdBy?: string;
    createdByName?: string;
  }): { ok: boolean; link?: ShortLink; error?: string } {
    this.ensureMeetingArrays();
    const safeUrl = sanitizeSafeUrl(input.targetUrl);
    if (!safeUrl || safeUrl.startsWith('//')) {
      return { ok: false, error: 'Please provide a valid http://, https://, or internal / URL.' };
    }

    const existing = new Set((this.data.shortLinks || []).map(l => l.code.toLowerCase()));
    let code = '';
    if (input.customCode && input.customCode.trim()) {
      const normalized = this.normalizeShortCode(input.customCode);
      if (normalized.length < 2) {
        return { ok: false, error: 'Custom alias must be at least 2 characters (letters, numbers, - or _).' };
      }
      if (Database.RESERVED_SHORT_CODES.has(normalized.toLowerCase())) {
        return { ok: false, error: `"${normalized}" is a reserved system path. Choose another alias.` };
      }
      if (existing.has(normalized.toLowerCase())) {
        return { ok: false, error: `The short alias "${normalized}" is already in use.` };
      }
      code = normalized;
    } else {
      code = this.generateUniqueShortCode();
    }

    const now = new Date().toISOString();
    const link: ShortLink = {
      id: `lnk_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      code,
      title: (input.title || '').trim().slice(0, 140) || safeUrl.slice(0, 80),
      targetUrl: safeUrl,
      category: input.category || 'General',
      linkedEntityType: input.linkedEntityType,
      linkedEntityId: input.linkedEntityId,
      utmSource: input.utmSource?.trim().slice(0, 60) || undefined,
      utmMedium: input.utmMedium?.trim().slice(0, 60) || undefined,
      utmCampaign: input.utmCampaign?.trim().slice(0, 80) || undefined,
      status: input.status === 'Paused' ? 'Paused' : 'Active',
      expiresAt: input.expiresAt && input.expiresAt.trim() ? input.expiresAt.trim() : undefined,
      totalClicks: 0,
      uniqueVisitors: 0,
      createdBy: input.createdBy,
      createdByName: input.createdByName,
      createdAt: now,
      updatedAt: now,
      recentClicks: []
    };

    this.data.shortLinks!.unshift(link);
    this.save();
    mongoUpsert('shortLinks', link.id, link).catch(() => {});
    return { ok: true, link };
  }

  updateShortLink(
    id: string,
    updates: Partial<{
      title: string;
      targetUrl: string;
      customCode: string;
      category: ShortLinkCategory;
      utmSource: string;
      utmMedium: string;
      utmCampaign: string;
      expiresAt: string;
      status: 'Active' | 'Paused';
    }>
  ): { ok: boolean; link?: ShortLink; error?: string } {
    this.ensureMeetingArrays();
    const list = this.data.shortLinks || [];
    const idx = list.findIndex(l => l.id === id);
    if (idx === -1) return { ok: false, error: 'Short link not found.' };

    const current = list[idx];
    let nextTarget = current.targetUrl;
    if (updates.targetUrl !== undefined) {
      const safe = sanitizeSafeUrl(updates.targetUrl);
      if (!safe || safe.startsWith('//')) {
        return { ok: false, error: 'Please provide a valid http://, https://, or internal / URL.' };
      }
      nextTarget = safe;
    }

    let nextCode = current.code;
    if (updates.customCode !== undefined && updates.customCode.trim()) {
      const normalized = this.normalizeShortCode(updates.customCode);
      if (normalized.length < 2) {
        return { ok: false, error: 'Custom alias must be at least 2 characters.' };
      }
      if (Database.RESERVED_SHORT_CODES.has(normalized.toLowerCase())) {
        return { ok: false, error: `"${normalized}" is a reserved system path.` };
      }
      const conflict = list.some(
        l => l.id !== id && l.code.toLowerCase() === normalized.toLowerCase()
      );
      if (conflict) {
        return { ok: false, error: `The short alias "${normalized}" is already in use.` };
      }
      nextCode = normalized;
    }

    const updated: ShortLink = {
      ...current,
      code: nextCode,
      title:
        updates.title !== undefined
          ? updates.title.trim().slice(0, 140) || current.title
          : current.title,
      targetUrl: nextTarget,
      category: updates.category || current.category,
      utmSource:
        updates.utmSource !== undefined ? updates.utmSource.trim().slice(0, 60) || undefined : current.utmSource,
      utmMedium:
        updates.utmMedium !== undefined ? updates.utmMedium.trim().slice(0, 60) || undefined : current.utmMedium,
      utmCampaign:
        updates.utmCampaign !== undefined
          ? updates.utmCampaign.trim().slice(0, 80) || undefined
          : current.utmCampaign,
      expiresAt:
        updates.expiresAt !== undefined ? updates.expiresAt.trim() || undefined : current.expiresAt,
      status:
        updates.status === 'Paused' ? 'Paused' : updates.status === 'Active' ? 'Active' : current.status,
      updatedAt: new Date().toISOString()
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('shortLinks', updated.id, updated).catch(() => {});
    return { ok: true, link: updated };
  }

  resetShortLinkStats(id: string): ShortLink | null {
    this.ensureMeetingArrays();
    const list = this.data.shortLinks || [];
    const idx = list.findIndex(l => l.id === id);
    if (idx === -1) return null;

    const updated: ShortLink = {
      ...list[idx],
      totalClicks: 0,
      uniqueVisitors: 0,
      lastClickedAt: undefined,
      recentClicks: [],
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('shortLinks', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteShortLink(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.shortLinks || [];
    if (!list.some(l => l.id === id)) return false;
    this.data.shortLinks = list.filter(l => l.id !== id);
    this.save();
    mongoDelete('shortLinks', id).catch(() => {});
    return true;
  }

  private parseClickUserAgent(ua: string): {
    device: 'Desktop' | 'Mobile' | 'Tablet' | 'Bot';
    browser: string;
    os: string;
  } {
    const s = ua || '';
    if (/bot|crawler|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|preview/i.test(s)) {
      const browser = /whatsapp/i.test(s)
        ? 'WhatsApp Preview'
        : /facebookexternalhit/i.test(s)
        ? 'Facebook Crawler'
        : /telegram/i.test(s)
        ? 'Telegram Bot'
        : 'Link Preview / Bot';
      return { device: 'Bot', browser, os: 'Automated' };
    }

    let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Desktop';
    if (/ipad|tablet|playbook|silk/i.test(s) || (/android/i.test(s) && !/mobile/i.test(s))) {
      device = 'Tablet';
    } else if (/iphone|ipod|android.*mobile|blackberry|iemobile|opera mini|mobile/i.test(s)) {
      device = 'Mobile';
    }

    let browser = 'Other';
    if (/edg\//i.test(s)) browser = 'Edge';
    else if (/opr\/|opera/i.test(s)) browser = 'Opera';
    else if (/samsungbrowser/i.test(s)) browser = 'Samsung Internet';
    else if (/chrome|crios/i.test(s) && !/edg\//i.test(s)) browser = 'Chrome';
    else if (/firefox|fxios/i.test(s)) browser = 'Firefox';
    else if (/safari/i.test(s) && !/chrome|crios/i.test(s)) browser = 'Safari';

    let os = 'Other';
    if (/windows/i.test(s)) os = 'Windows';
    else if (/iphone|ipad|ipod/i.test(s)) os = 'iOS';
    else if (/android/i.test(s)) os = 'Android';
    else if (/mac os x|macintosh/i.test(s)) os = 'macOS';
    else if (/linux/i.test(s)) os = 'Linux';

    return { device, browser, os };
  }

  recordShortLinkClick(
    id: string,
    meta: { userAgent?: string; referer?: string; ip?: string }
  ): ShortLink | null {
    this.ensureMeetingArrays();
    const list = this.data.shortLinks || [];
    const idx = list.findIndex(l => l.id === id);
    if (idx === -1) return null;

    const current = list[idx];
    const now = new Date().toISOString();
    const ua = String(meta.userAgent || '');
    const { device, browser, os } = this.parseClickUserAgent(ua);

    let refererHost = 'Direct';
    if (meta.referer && meta.referer.trim()) {
      try {
        refererHost = new URL(meta.referer.trim()).hostname.replace(/^www\./i, '') || 'Direct';
      } catch {
        refererHost = 'Direct';
      }
    }

    const visitorHash = crypto
      .createHash('sha256')
      .update(`${current.id}|${meta.ip || 'anon'}|${ua.slice(0, 120)}`)
      .digest('hex')
      .slice(0, 16);

    const existingClicks = Array.isArray(current.recentClicks) ? [...current.recentClicks] : [];
    const alreadySeenHash = existingClicks.some(c => c.visitorHash === visitorHash);

    const clickEvt: ShortLinkClickEvent = {
      id: `clk_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      clickedAt: now,
      device,
      browser,
      os,
      referer: refererHost,
      visitorHash
    };

    const nextRecent = [clickEvt, ...existingClicks].slice(0, 500);
    const nextUnique = alreadySeenHash
      ? Math.max(1, current.uniqueVisitors || 0)
      : (current.uniqueVisitors || 0) + 1;

    const updated: ShortLink = {
      ...current,
      totalClicks: (current.totalClicks || 0) + 1,
      uniqueVisitors: nextUnique,
      lastClickedAt: now,
      recentClicks: nextRecent
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('shortLinks', updated.id, updated).catch(() => {});
    return updated;
  }

  // --- Events ---
  getEvents(filter?: 'Upcoming' | 'Past' | 'All') {
    if (filter === 'Upcoming') {
      return this.data.events.filter(e => e.status === 'Upcoming');
    }
    if (filter === 'Past') {
      return this.data.events.filter(e => e.status === 'Past');
    }
    return this.data.events;
  }

  getEventBySlug(slug: string) {
    const clean = (slug || '').trim().toLowerCase();
    return this.data.events.find(
      e => (e.slug && e.slug.toLowerCase() === clean) || e.id.toLowerCase() === clean
    ) || null;
  }

  private sanitizeKeywordList(input: unknown, maxItems = 25): string[] {
    if (Array.isArray(input)) {
      return Array.from(
        new Set(
          input
            .map(v => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
        )
      ).slice(0, maxItems);
    }
    if (typeof input === 'string') {
      return Array.from(
        new Set(
          input
            .split(',')
            .map(v => v.trim())
            .filter(Boolean)
        )
      ).slice(0, maxItems);
    }
    return [];
  }

  private normalizeEventFields(raw: Partial<EventItem>): Partial<EventItem> {
    const out: Partial<EventItem> = { ...raw };
    const cleanImg = (val: unknown): string | undefined => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      if (!trimmed) return '';
      return trimmed.startsWith('uploads/') ? `/${trimmed}` : trimmed;
    };
    const cleanedCover = cleanImg(out.coverImage);
    const cleanedImage = cleanImg(out.image);
    if (cleanedCover !== undefined || cleanedImage !== undefined) {
      const resolved = cleanedCover !== undefined && cleanedCover !== '' ? cleanedCover : cleanedImage ?? '';
      out.coverImage = resolved;
      out.image = cleanedImage !== undefined && cleanedImage !== '' ? cleanedImage : resolved;
    }
    if (out.capacity !== undefined) {
      const cap = Number(out.capacity);
      out.capacity = Number.isFinite(cap) && cap > 0 ? Math.min(100000, Math.floor(cap)) : 0;
    }
    if (out.registeredCount !== undefined) {
      const reg = Number(out.registeredCount);
      out.registeredCount = Number.isFinite(reg) && reg >= 0 ? Math.min(100000, Math.floor(reg)) : 0;
    }
    if (out.showCapacity !== undefined) {
      out.showCapacity = Boolean(out.showCapacity);
    }
    if (out.waitlistEnabled !== undefined) {
      out.waitlistEnabled = Boolean(out.waitlistEnabled);
    }
    if (out.autoIssueCertificate !== undefined) {
      out.autoIssueCertificate = Boolean(out.autoIssueCertificate);
    }
    if (out.certificateDefaultType !== undefined) {
      const allowedTypes = new Set<EventCertificateCategory>([
        'Participation',
        'Achievement',
        'Appreciation',
        'Leadership',
        'Speaker',
        'Organizer'
      ]);
      out.certificateDefaultType = allowedTypes.has(out.certificateDefaultType as EventCertificateCategory)
        ? (out.certificateDefaultType as EventCertificateCategory)
        : 'Participation';
    }
    if (typeof out.certificateDefaultRole === 'string') {
      out.certificateDefaultRole = out.certificateDefaultRole.trim().slice(0, 80);
    }
    if (typeof out.certificateGuestSpeakerName === 'string') {
      out.certificateGuestSpeakerName = out.certificateGuestSpeakerName.trim().slice(0, 100);
    }
    if (typeof out.certificateGuestSpeakerTitle === 'string') {
      out.certificateGuestSpeakerTitle = out.certificateGuestSpeakerTitle.trim().slice(0, 140);
    }
    if (out.certificateGuestSpeakerSignatureUrl !== undefined) {
      out.certificateGuestSpeakerSignatureUrl = this.sanitizeCertificateSignatureUrl(
        out.certificateGuestSpeakerSignatureUrl
      );
    }
    if (out.registrationForm !== undefined) {
      out.registrationForm = this.sanitizeRegistrationFormConfig(out.registrationForm);
    }
    if (typeof out.description === 'string') {
      out.description = sanitizeRichHtmlServer(out.description);
    }
    return out;
  }

  public sanitizeCertificateSignatureUrl(rawVal?: unknown): string | undefined {
    if (typeof rawVal !== 'string') return undefined;
    const trimmed = rawVal.trim();
    if (!trimmed) return undefined;
    if (/^data:image\/(png|jpeg|jpg|webp)(?:;[^;,=]+=[^;,]+)*;base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
      return trimmed.length <= 2_000_000 ? trimmed : undefined;
    }
    if (trimmed.startsWith('uploads/') || trimmed.startsWith('assets/')) {
      return `/${trimmed}`;
    }
    const safe = sanitizeSafeUrl(trimmed);
    if (!safe) return undefined;
    if (safe.startsWith('/') || /^https?:\/\//i.test(safe)) {
      return safe.slice(0, 1000);
    }
    return undefined;
  }

  public sanitizeRegistrationFormConfig(raw: any): EventRegistrationFormConfig | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const allowedTypes = new Set<EventFormFieldType>([
      'text',
      'email',
      'phone',
      'number',
      'textarea',
      'select',
      'radio',
      'checkbox',
      'multi_checkbox',
      'date',
      'url'
    ]);
    const allowedSysKeys = new Set(['fullName', 'email', 'phone', 'organization', 'city']);

    const rawFields = Array.isArray(raw.fields) ? raw.fields.slice(0, 30) : [];
    const fields: EventFormField[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < rawFields.length; i++) {
      const f = rawFields[i];
      if (!f || typeof f !== 'object') continue;
      const label = typeof f.label === 'string' ? f.label.trim().slice(0, 140) : '';
      if (!label) continue;

      const rawType = typeof f.type === 'string' ? f.type.trim() : 'text';
      const type: EventFormFieldType = allowedTypes.has(rawType as EventFormFieldType)
        ? (rawType as EventFormFieldType)
        : 'text';

      let id = typeof f.id === 'string'
        ? f.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)
        : '';
      if (!id || seenIds.has(id)) {
        id = `fld_${i + 1}_${Math.random().toString(36).slice(2, 6)}`;
      }
      seenIds.add(id);

      const options = Array.isArray(f.options)
        ? f.options
            .map((o: unknown) => (typeof o === 'string' ? o.trim().slice(0, 140) : ''))
            .filter(Boolean)
            .slice(0, 40)
        : undefined;

      const sysKey =
        typeof f.systemKey === 'string' && allowedSysKeys.has(f.systemKey)
          ? (f.systemKey as EventFormField['systemKey'])
          : undefined;

      fields.push({
        id,
        label,
        type,
        required: Boolean(f.required),
        placeholder: typeof f.placeholder === 'string' ? f.placeholder.trim().slice(0, 180) : undefined,
        helpText: typeof f.helpText === 'string' ? f.helpText.trim().slice(0, 260) : undefined,
        options: options && options.length > 0 ? options : undefined,
        width: f.width === 'half' ? 'half' : 'full',
        systemKey: sysKey
      });
    }

    return {
      enabled: raw.enabled !== false,
      formTitle: typeof raw.formTitle === 'string' ? raw.formTitle.trim().slice(0, 140) : undefined,
      formSubtitle: typeof raw.formSubtitle === 'string' ? raw.formSubtitle.trim().slice(0, 400) : undefined,
      submitButtonLabel:
        typeof raw.submitButtonLabel === 'string' ? raw.submitButtonLabel.trim().slice(0, 80) : undefined,
      confirmationMessage:
        typeof raw.confirmationMessage === 'string'
          ? sanitizeRichHtmlServer(raw.confirmationMessage).slice(0, 4000) || undefined
          : undefined,
      requireTermsAgreement: Boolean(raw.requireTermsAgreement),
      termsText: typeof raw.termsText === 'string' ? raw.termsText.trim().slice(0, 320) : undefined,
      fields,
      updatedAt: new Date().toISOString()
    };
  }

  createEvent(eventData: Omit<EventItem, 'id'>) {
    const normalized = this.normalizeEventFields(eventData);
    const now = new Date().toISOString();
    const newEvent: EventItem = {
      ...(normalized as Omit<EventItem, 'id'>),
      id: `evt_${Date.now()}`,
      slug:
        normalized.slug ||
        (normalized.title || 'event')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, ''),
      showCapacity: normalized.showCapacity !== undefined ? normalized.showCapacity : true,
      waitlistEnabled: Boolean(normalized.waitlistEnabled),
      registeredCount: normalized.registeredCount ?? 0,
      createdAt: now,
      updatedAt: now
    };
    this.data.events.unshift(newEvent);
    this.save();
    mongoUpsert('events', newEvent.id, newEvent).catch(() => {});
    return newEvent;
  }

  updateEvent(id: string, updates: Partial<EventItem>) {
    const idx = this.data.events.findIndex(e => e.id === id);
    if (idx === -1) return null;
    const normalized = this.normalizeEventFields(updates);
    this.data.events[idx] = {
      ...this.data.events[idx],
      ...normalized,
      updatedAt: new Date().toISOString()
    };
    this.save();
    mongoUpsert('events', id, this.data.events[idx]).catch(() => {});
    return this.data.events[idx];
  }

  registerEventRsvp(id: string): {
    status: 'ok' | 'waitlisted' | 'full' | 'not_found';
    event?: EventItem;
  } {
    const idx = this.data.events.findIndex(e => e.id === id || e.slug === id);
    if (idx === -1) return { status: 'not_found' };
    const evt = this.data.events[idx];
    const cap = Number(evt.capacity || 0);
    const currentReg = Number(evt.registeredCount || 0);

    if (cap > 0 && currentReg >= cap) {
      if (!evt.waitlistEnabled) {
        return { status: 'full', event: evt };
      }
      const updated: EventItem = {
        ...evt,
        registeredCount: currentReg + 1,
        updatedAt: new Date().toISOString()
      };
      this.data.events[idx] = updated;
      this.save();
      mongoUpsert('events', updated.id, updated).catch(() => {});
      return { status: 'waitlisted', event: updated };
    }

    const updated: EventItem = {
      ...evt,
      registeredCount: currentReg + 1,
      updatedAt: new Date().toISOString()
    };
    this.data.events[idx] = updated;
    this.save();
    mongoUpsert('events', updated.id, updated).catch(() => {});
    return { status: 'ok', event: updated };
  }

  deleteEvent(id: string) {
    this.data.events = this.data.events.filter(e => e.id !== id);
    this.save();
    mongoDelete('events', id).catch(() => {});
  }

  // --- Event Registrations (Dynamic Delegate Forms) ---
  private enrichRegistrationWithCertificate(reg: EventRegistration): EventRegistration {
    const cert = (this.data.eventCertificates || []).find(
      c =>
        (c.registrationId && c.registrationId === reg.id) ||
        (c.registrationCode &&
          c.registrationCode.toUpperCase() === reg.registrationCode.toUpperCase())
    );
    if (!cert) return reg;
    return {
      ...reg,
      certificateId: cert.id,
      certificateCode: cert.certificateCode,
      certificateStatus: cert.status,
      certificateIssuedAt: cert.issuedAt
    };
  }

  getEventRegistrations(eventId?: string): EventRegistration[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.eventRegistrations || [])];
    if (eventId && eventId.trim() && eventId !== 'all') {
      list = list.filter(r => r.eventId === eventId);
    }
    return list
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map(r => this.enrichRegistrationWithCertificate(r));
  }

  getEventRegistrationById(id: string): EventRegistration | null {
    this.ensureMeetingArrays();
    const found = (this.data.eventRegistrations || []).find(r => r.id === id) || null;
    return found ? this.enrichRegistrationWithCertificate(found) : null;
  }

  getEventRegistrationByCode(code: string): EventRegistration | null {
    this.ensureMeetingArrays();
    const clean = (code || '').trim().toUpperCase();
    if (!clean) return null;
    const found =
      (this.data.eventRegistrations || []).find(
        r => (r.registrationCode || '').trim().toUpperCase() === clean
      ) || null;
    return found ? this.enrichRegistrationWithCertificate(found) : null;
  }

  registerEventWithForm(
    eventId: string,
    payload: {
      fullName: string;
      email: string;
      phone?: string;
      organization?: string;
      city?: string;
      answers: Record<string, string | string[] | boolean>;
      fieldLabels: Record<string, string>;
    }
  ): {
    status: 'ok' | 'waitlisted' | 'full' | 'not_found' | 'duplicate';
    event?: EventItem;
    registration?: EventRegistration;
  } {
    this.ensureMeetingArrays();
    const cleanId = (eventId || '').trim().toLowerCase();
    const idx = this.data.events.findIndex(
      e => e.id.toLowerCase() === cleanId || (e.slug && e.slug.toLowerCase() === cleanId)
    );
    if (idx === -1) return { status: 'not_found' };

    const evt = this.data.events[idx];
    const cleanEmail = payload.email.trim().toLowerCase();

    const duplicate = (this.data.eventRegistrations || []).find(
      r =>
        r.eventId === evt.id &&
        r.status !== 'Cancelled' &&
        r.email.trim().toLowerCase() === cleanEmail
    );
    if (duplicate) {
      return { status: 'duplicate', event: evt, registration: duplicate };
    }

    const cap = Number(evt.capacity || 0);
    const currentReg = Number(evt.registeredCount || 0);
    let isWaitlisted = false;

    if (cap > 0 && currentReg >= cap) {
      if (!evt.waitlistEnabled) {
        return { status: 'full', event: evt };
      }
      isWaitlisted = true;
    }

    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    const codeToken = crypto.randomBytes(2).toString('hex').toUpperCase();
    const registrationCode = `NXG-EVT-${year}-${codeToken}`;

    const registration: EventRegistration = {
      id: `ereg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      registrationCode,
      eventId: evt.id,
      eventTitle: evt.title,
      eventDate: evt.date,
      eventLocation: evt.location,
      fullName: payload.fullName.trim(),
      email: cleanEmail,
      phone: payload.phone?.trim() || undefined,
      organization: payload.organization?.trim() || undefined,
      city: payload.city?.trim() || undefined,
      answers: payload.answers || {},
      fieldLabels: payload.fieldLabels || {},
      status: isWaitlisted ? 'Waitlisted' : 'Confirmed',
      createdAt: now,
      updatedAt: now
    };

    const updatedEvent: EventItem = {
      ...evt,
      registeredCount: currentReg + 1,
      updatedAt: now
    };

    this.data.events[idx] = updatedEvent;
    this.data.eventRegistrations!.unshift(registration);
    this.save();
    mongoUpsert('events', updatedEvent.id, updatedEvent).catch(() => {});
    mongoUpsert('eventRegistrations', registration.id, registration).catch(() => {});

    return {
      status: isWaitlisted ? 'waitlisted' : 'ok',
      event: updatedEvent,
      registration
    };
  }

  updateEventRegistration(
    id: string,
    updates: { status?: EventRegistrationStatus; notes?: string }
  ): EventRegistration | null {
    this.ensureMeetingArrays();
    const list = this.data.eventRegistrations || [];
    const idx = list.findIndex(r => r.id === id);
    if (idx === -1) return null;

    const existing = list[idx];
    const now = new Date().toISOString();
    const nextStatus = updates.status || existing.status;

    if (nextStatus !== existing.status) {
      const evtIdx = this.data.events.findIndex(e => e.id === existing.eventId);
      if (evtIdx !== -1) {
        const evt = this.data.events[evtIdx];
        const cur = Number(evt.registeredCount || 0);
        let nextCount = cur;
        if (existing.status !== 'Cancelled' && nextStatus === 'Cancelled') {
          nextCount = Math.max(0, cur - 1);
        } else if (existing.status === 'Cancelled' && nextStatus !== 'Cancelled') {
          nextCount = cur + 1;
        }
        if (nextCount !== cur) {
          this.data.events[evtIdx] = { ...evt, registeredCount: nextCount, updatedAt: now };
          mongoUpsert('events', evt.id, this.data.events[evtIdx]).catch(() => {});
        }
      }
    }

    const updated: EventRegistration = {
      ...existing,
      status: nextStatus,
      checkedInAt:
        nextStatus === 'Checked In' && !existing.checkedInAt ? now : existing.checkedInAt,
      notes: updates.notes !== undefined ? updates.notes.trim() : existing.notes,
      updatedAt: now
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('eventRegistrations', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteEventRegistration(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.eventRegistrations || [];
    const target = list.find(r => r.id === id);
    if (!target) return false;

    if (target.status !== 'Cancelled') {
      const evtIdx = this.data.events.findIndex(e => e.id === target.eventId);
      if (evtIdx !== -1) {
        const evt = this.data.events[evtIdx];
        const nextCount = Math.max(0, Number(evt.registeredCount || 0) - 1);
        this.data.events[evtIdx] = {
          ...evt,
          registeredCount: nextCount,
          updatedAt: new Date().toISOString()
        };
        mongoUpsert('events', evt.id, this.data.events[evtIdx]).catch(() => {});
      }
    }

    this.data.eventRegistrations = list.filter(r => r.id !== id);
    this.save();
    mongoDelete('eventRegistrations', id).catch(() => {});
    return true;
  }

  // --- Event E-Certificates System ---
  private generateUniqueEventCertificateCode(year?: number): string {
    const yr = year || new Date().getFullYear();
    const existing = new Set(
      (this.data.eventCertificates || []).map(c => c.certificateCode.toUpperCase())
    );
    for (let i = 0; i < 30; i++) {
      const token = crypto.randomBytes(2).toString('hex').toUpperCase();
      const candidate = `NXG-CERT-${yr}-${token}`;
      if (!existing.has(candidate)) return candidate;
    }
    return `NXG-CERT-${yr}-${Date.now().toString(36).slice(-5).toUpperCase()}`;
  }

  private buildDefaultCertificateCitation(opts: {
    certificateType: EventCertificateCategory;
    roleLabel: string;
    eventTitle: string;
    eventDate: string;
    eventLocation: string;
  }): string {
    const formattedDate = (() => {
      const d = new Date(opts.eventDate);
      if (Number.isNaN(d.getTime())) return opts.eventDate;
      return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    })();
    const loc = opts.eventLocation || 'National Secretariat';
    switch (opts.certificateType) {
      case 'Speaker':
        return `In grateful recognition of distinguished contributions as ${opts.roleLabel} at "${opts.eventTitle}", held on ${formattedDate} at ${loc}, inspiring emerging leaders through NexGen Council.`;
      case 'Leadership':
        return `For exemplary leadership, civic vision, and dedicated service as ${opts.roleLabel} during "${opts.eventTitle}", held on ${formattedDate} at ${loc}.`;
      case 'Appreciation':
        return `With sincere appreciation for valuable support and dedicated involvement as ${opts.roleLabel} in "${opts.eventTitle}", held on ${formattedDate} at ${loc}.`;
      case 'Organizer':
        return `In recognition of outstanding organizational commitment and operational excellence as ${opts.roleLabel} for "${opts.eventTitle}", held on ${formattedDate} at ${loc}.`;
      case 'Achievement':
        return `Awarded for outstanding merit, active commitment, and successful completion as ${opts.roleLabel} in "${opts.eventTitle}", held on ${formattedDate} at ${loc}.`;
      case 'Participation':
      default:
        return `In recognition of active participation and meaningful engagement as ${opts.roleLabel} during "${opts.eventTitle}", held on ${formattedDate} at ${loc}.`;
    }
  }

  getEventCertificates(filters?: {
    eventId?: string;
    status?: string;
    search?: string;
    source?: string;
  }): EventCertificate[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.eventCertificates || [])];
    if (filters?.eventId && filters.eventId !== 'All' && filters.eventId !== 'all') {
      list = list.filter(c => c.eventId === filters.eventId);
    }
    if (filters?.source === 'standalone') {
      list = list.filter(c => Boolean(c.isStandalone) || c.eventId === 'custom');
    } else if (filters?.source === 'event') {
      list = list.filter(c => !c.isStandalone && c.eventId !== 'custom');
    }
    if (filters?.status && filters.status !== 'All') {
      list = list.filter(c => c.status === filters.status);
    }
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        c =>
          c.recipientName.toLowerCase().includes(q) ||
          c.certificateCode.toLowerCase().includes(q) ||
          (c.registrationCode || '').toLowerCase().includes(q) ||
          (c.recipientEmail || '').toLowerCase().includes(q) ||
          (c.eventTitle || '').toLowerCase().includes(q) ||
          (c.awardLabel || '').toLowerCase().includes(q) ||
          (c.certificateType || '').toLowerCase().includes(q) ||
          (c.roleLabel || '').toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  }

  getEventCertificateById(id: string): EventCertificate | null {
    this.ensureMeetingArrays();
    return (this.data.eventCertificates || []).find(c => c.id === id) || null;
  }

  getEventCertificateByCode(code: string): EventCertificate | null {
    this.ensureMeetingArrays();
    const clean = (code || '').trim().toUpperCase();
    if (!clean) return null;
    return (
      (this.data.eventCertificates || []).find(
        c =>
          c.certificateCode.trim().toUpperCase() === clean ||
          (c.registrationCode && c.registrationCode.trim().toUpperCase() === clean)
      ) || null
    );
  }

  getEventCertificateByToken(token: string): EventCertificate | null {
    this.ensureMeetingArrays();
    const clean = (token || '').trim();
    if (!clean) return null;
    return (
      (this.data.eventCertificates || []).find(
        c => c.verificationToken === clean || c.certificateCode.toUpperCase() === clean.toUpperCase()
      ) || null
    );
  }

  getEventCertificateByRegistrationId(registrationId: string): EventCertificate | null {
    this.ensureMeetingArrays();
    return (
      (this.data.eventCertificates || []).find(c => c.registrationId === registrationId) || null
    );
  }

  issueEventCertificate(input: {
    eventId: string;
    registrationId?: string;
    recipientName?: string;
    recipientEmail?: string;
    organization?: string;
    city?: string;
    certificateType?: EventCertificateCategory;
    roleLabel?: string;
    citationText?: string;
    signatoryName?: string;
    signatoryTitle?: string;
    signatorySignatureUrl?: string;
    coSignatoryName?: string;
    coSignatoryTitle?: string;
    coSignatorySignatureUrl?: string;
    issuedBy?: string;
    issuedByName?: string;
  }): { ok: boolean; certificate?: EventCertificate; alreadyExisted?: boolean; error?: string } {
    this.ensureMeetingArrays();
    const evt = this.getEventBySlug(input.eventId);
    if (!evt) {
      return { ok: false, error: 'Event not found.' };
    }

    let reg: EventRegistration | null = null;
    if (input.registrationId) {
      reg = (this.data.eventRegistrations || []).find(r => r.id === input.registrationId) || null;
      if (!reg) {
        return { ok: false, error: 'Delegate registration record not found.' };
      }
      const existing = (this.data.eventCertificates || []).find(
        c => c.registrationId === reg!.id
      );
      if (existing) {
        return { ok: true, certificate: existing, alreadyExisted: true };
      }
    }

    const recipientName = (input.recipientName || reg?.fullName || '').trim();
    if (recipientName.length < 2) {
      return { ok: false, error: 'Recipient full name is required (at least 2 characters).' };
    }

    const certificateType: EventCertificateCategory =
      input.certificateType || evt.certificateDefaultType || 'Participation';
    const roleLabel = (
      input.roleLabel ||
      evt.certificateDefaultRole ||
      'Official Delegate'
    ).trim();

    const resolvedCoSignatoryName =
      input.coSignatoryName?.trim() || evt.certificateGuestSpeakerName?.trim() || undefined;
    const resolvedCoSignatoryTitle =
      input.coSignatoryTitle?.trim() || evt.certificateGuestSpeakerTitle?.trim() || undefined;
    const resolvedCoSignatorySig =
      this.sanitizeCertificateSignatureUrl(input.coSignatorySignatureUrl) ||
      this.sanitizeCertificateSignatureUrl(evt.certificateGuestSpeakerSignatureUrl) ||
      undefined;

    const now = new Date().toISOString();
    const cert: EventCertificate = {
      id: `ecert_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      certificateCode: this.generateUniqueEventCertificateCode(),
      verificationToken: crypto.randomBytes(16).toString('hex'),
      eventId: evt.id,
      eventTitle: evt.title,
      eventCategory: evt.category,
      eventDate: evt.date,
      eventLocation: evt.location,
      registrationId: reg?.id,
      registrationCode: reg?.registrationCode,
      recipientName,
      recipientEmail: (input.recipientEmail || reg?.email || '').trim().toLowerCase() || undefined,
      organization: (input.organization || reg?.organization || '').trim() || undefined,
      city: (input.city || reg?.city || '').trim() || undefined,
      certificateType,
      roleLabel,
      citationText:
        (input.citationText && input.citationText.trim()) ||
        this.buildDefaultCertificateCitation({
          certificateType,
          roleLabel,
          eventTitle: evt.title,
          eventDate: evt.date,
          eventLocation: evt.location
        }),
      signatoryName: (input.signatoryName || 'Minahil Imran Awan').trim(),
      signatoryTitle: (
        input.signatoryTitle || 'Founder & Director, NexGen Women Empowerment & Youth Leadership Council'
      ).trim(),
      signatorySignatureUrl: this.sanitizeCertificateSignatureUrl(input.signatorySignatureUrl),
      coSignatoryName: resolvedCoSignatoryName,
      coSignatoryTitle: resolvedCoSignatoryTitle,
      coSignatorySignatureUrl: resolvedCoSignatorySig,
      issuedBy: input.issuedBy || 'system',
      issuedByName: input.issuedByName || 'Council Secretariat',
      issuedAt: now,
      status: 'Active',
      downloadCount: 0,
      updatedAt: now
    };

    this.data.eventCertificates!.unshift(cert);
    this.save();
    mongoUpsert('eventCertificates', cert.id, cert).catch(() => {});

    return { ok: true, certificate: cert, alreadyExisted: false };
  }

  issueCustomCertificate(input: {
    recipientTitle?: string;
    recipientName: string;
    recipientEmail?: string;
    organization?: string;
    city?: string;
    certificateType?: EventCertificateCategory;
    templateTheme?: EventCertificate['templateTheme'];
    roleLabel?: string;
    eventTitle?: string;
    eventDate?: string;
    eventLocation?: string;
    issueDate?: string;
    customTitle?: string;
    customSubtitle?: string;
    customKicker?: string;
    customRibbonText?: string;
    customFootnote?: string;
    awardLabel?: string;
    organizationHeader?: string;
    organizationSubheader?: string;
    citationText?: string;
    includeGoldSeal?: boolean;
    includeQrVerification?: boolean;
    signatureCount?: 1 | 2;
    signatoryId?: string;
    signatoryName?: string;
    signatoryTitle?: string;
    signatorySignatureUrl?: string;
    coSignatoryId?: string;
    coSignatoryName?: string;
    coSignatoryTitle?: string;
    coSignatorySignatureUrl?: string;
    issuedBy?: string;
    issuedByName?: string;
  }): { ok: boolean; certificate?: EventCertificate; error?: string } {
    this.ensureMeetingArrays();
    const recipientName = String(input.recipientName || '').trim();
    if (recipientName.length < 2) {
      return { ok: false, error: 'Recipient full name is required (at least 2 characters).' };
    }

    const resolvedSig = input.signatoryId ? this.getSignatoryById(input.signatoryId) : null;
    const resolvedCoSig = input.coSignatoryId ? this.getSignatoryById(input.coSignatoryId) : null;

    const certificateType: EventCertificateCategory = input.certificateType || 'Appreciation';
    const roleLabel = (input.roleLabel || 'Honored Member').trim();
    const occasionTitle = (input.eventTitle || 'Community Leadership & Impact Initiative').trim();
    const occasionDate = (input.eventDate || input.issueDate || new Date().toISOString().slice(0, 10)).trim();
    const occasionLocation = (input.eventLocation || 'National Secretariat').trim();

    const now = new Date().toISOString();
    const cert: EventCertificate = {
      id: `cert_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      certificateCode: this.generateUniqueEventCertificateCode(),
      verificationToken: crypto.randomBytes(16).toString('hex'),
      isStandalone: true,
      eventId: 'custom',
      eventTitle: occasionTitle,
      eventCategory: certificateType,
      eventDate: occasionDate,
      eventLocation: occasionLocation,
      recipientTitle: input.recipientTitle?.trim() || undefined,
      recipientName,
      recipientEmail: input.recipientEmail?.trim().toLowerCase() || undefined,
      organization: input.organization?.trim() || undefined,
      city: input.city?.trim() || undefined,
      certificateType,
      templateTheme: input.templateTheme || 'royal-ivory',
      roleLabel,
      customTitle: input.customTitle?.trim() || undefined,
      customSubtitle: input.customSubtitle?.trim() || undefined,
      customKicker: input.customKicker?.trim() || undefined,
      customRibbonText: input.customRibbonText?.trim() || undefined,
      customFootnote: input.customFootnote?.trim() || undefined,
      awardLabel: input.awardLabel?.trim() || undefined,
      organizationHeader: input.organizationHeader?.trim() || undefined,
      organizationSubheader: input.organizationSubheader?.trim() || undefined,
      issueDate: input.issueDate?.trim() || occasionDate,
      includeGoldSeal: input.includeGoldSeal !== false,
      includeQrVerification: input.includeQrVerification !== false,
      signatureCount: input.signatureCount === 2 ? 2 : 1,
      citationText:
        (input.citationText && input.citationText.trim()) ||
        this.buildDefaultCertificateCitation({
          certificateType,
          roleLabel,
          eventTitle: occasionTitle,
          eventDate: occasionDate,
          eventLocation: occasionLocation
        }),
      signatoryId: resolvedSig?.id || input.signatoryId?.trim() || undefined,
      signatoryName: (input.signatoryName || resolvedSig?.name || 'Minahil Imran Awan').trim(),
      signatoryTitle: (
        input.signatoryTitle ||
        resolvedSig?.title ||
        'Founder & Director, NexGen Women Empowerment & Youth Leadership Council'
      ).trim(),
      signatorySignatureUrl: this.sanitizeCertificateSignatureUrl(input.signatorySignatureUrl),
      coSignatoryId: input.signatureCount === 1 ? undefined : resolvedCoSig?.id || input.coSignatoryId?.trim() || undefined,
      coSignatoryName:
        input.signatureCount === 1 ? undefined : (input.coSignatoryName || resolvedCoSig?.name || '').trim() || undefined,
      coSignatoryTitle:
        input.signatureCount === 1 ? undefined : (input.coSignatoryTitle || resolvedCoSig?.title || '').trim() || undefined,
      coSignatorySignatureUrl:
        input.signatureCount === 1 ? undefined : this.sanitizeCertificateSignatureUrl(input.coSignatorySignatureUrl),
      issuedBy: input.issuedBy || 'system',
      issuedByName: input.issuedByName || 'Council Secretariat',
      issuedAt: now,
      status: 'Active',
      downloadCount: 0,
      emailNotificationCount: 0,
      updatedAt: now
    };

    this.data.eventCertificates!.unshift(cert);
    this.save();
    mongoUpsert('eventCertificates', cert.id, cert).catch(() => {});

    return { ok: true, certificate: cert };
  }

  bulkIssueEventCertificates(
    eventId: string,
    opts: {
      eligibleStatuses?: EventRegistrationStatus[];
      certificateType?: EventCertificateCategory;
      roleLabel?: string;
      citationText?: string;
      signatoryName?: string;
      signatoryTitle?: string;
      signatorySignatureUrl?: string;
      coSignatoryName?: string;
      coSignatoryTitle?: string;
      coSignatorySignatureUrl?: string;
      issuedBy?: string;
      issuedByName?: string;
    } = {}
  ): {
    ok: boolean;
    issued: EventCertificate[];
    alreadyIssuedCount: number;
    skippedCount: number;
    error?: string;
  } {
    this.ensureMeetingArrays();
    const evt = this.getEventBySlug(eventId);
    if (!evt) {
      return { ok: false, issued: [], alreadyIssuedCount: 0, skippedCount: 0, error: 'Event not found.' };
    }

    const allowed = new Set<EventRegistrationStatus>(
      opts.eligibleStatuses && opts.eligibleStatuses.length > 0
        ? opts.eligibleStatuses
        : ['Confirmed', 'Checked In']
    );

    const regs = (this.data.eventRegistrations || []).filter(r => r.eventId === evt.id);
    const issued: EventCertificate[] = [];
    let alreadyIssuedCount = 0;
    let skippedCount = 0;

    for (const reg of regs) {
      if (!allowed.has(reg.status)) {
        skippedCount++;
        continue;
      }
      const res = this.issueEventCertificate({
        eventId: evt.id,
        registrationId: reg.id,
        certificateType: opts.certificateType,
        roleLabel: opts.roleLabel,
        citationText: opts.citationText,
        signatoryName: opts.signatoryName,
        signatoryTitle: opts.signatoryTitle,
        signatorySignatureUrl: opts.signatorySignatureUrl,
        coSignatoryName: opts.coSignatoryName,
        coSignatoryTitle: opts.coSignatoryTitle,
        coSignatorySignatureUrl: opts.coSignatorySignatureUrl,
        issuedBy: opts.issuedBy,
        issuedByName: opts.issuedByName
      });
      if (res.ok && res.certificate) {
        if (res.alreadyExisted) alreadyIssuedCount++;
        else issued.push(res.certificate);
      }
    }

    return { ok: true, issued, alreadyIssuedCount, skippedCount };
  }

  updateEventCertificate(
    id: string,
    updates: Partial<
      Pick<
        EventCertificate,
        | 'recipientTitle'
        | 'recipientName'
        | 'recipientEmail'
        | 'organization'
        | 'city'
        | 'eventTitle'
        | 'eventDate'
        | 'eventLocation'
        | 'issueDate'
        | 'certificateType'
        | 'templateTheme'
        | 'roleLabel'
        | 'customTitle'
        | 'customSubtitle'
        | 'customKicker'
        | 'customRibbonText'
        | 'customFootnote'
        | 'awardLabel'
        | 'organizationHeader'
        | 'organizationSubheader'
        | 'includeGoldSeal'
        | 'includeQrVerification'
        | 'signatureCount'
        | 'citationText'
        | 'signatoryId'
        | 'signatoryName'
        | 'signatoryTitle'
        | 'signatorySignatureUrl'
        | 'coSignatoryId'
        | 'coSignatoryName'
        | 'coSignatoryTitle'
        | 'coSignatorySignatureUrl'
      >
    >
  ): EventCertificate | null {
    this.ensureMeetingArrays();
    const list = this.data.eventCertificates || [];
    const idx = list.findIndex(c => c.id === id);
    if (idx === -1) return null;

    const current = list[idx];
    const cleanUpdates: Partial<EventCertificate> = { ...updates };

    if (updates.customRibbonText !== undefined) {
      cleanUpdates.customRibbonText = updates.customRibbonText.trim() || undefined;
    }
    if (updates.customFootnote !== undefined) {
      cleanUpdates.customFootnote = updates.customFootnote.trim() || undefined;
    }
    if (updates.signatoryId !== undefined) {
      cleanUpdates.signatoryId = updates.signatoryId.trim() || undefined;
    }
    if (updates.signatorySignatureUrl !== undefined) {
      cleanUpdates.signatorySignatureUrl =
        updates.signatorySignatureUrl === ''
          ? undefined
          : this.sanitizeCertificateSignatureUrl(updates.signatorySignatureUrl);
    }
    if (updates.signatureCount === 1) {
      cleanUpdates.signatureCount = 1;
      cleanUpdates.coSignatoryId = undefined;
      cleanUpdates.coSignatoryName = undefined;
      cleanUpdates.coSignatoryTitle = undefined;
      cleanUpdates.coSignatorySignatureUrl = undefined;
    } else {
      if (updates.coSignatoryId !== undefined) {
        cleanUpdates.coSignatoryId = updates.coSignatoryId.trim() || undefined;
      }
      if (updates.coSignatoryName !== undefined) {
        cleanUpdates.coSignatoryName = updates.coSignatoryName.trim() || undefined;
      }
      if (updates.coSignatoryTitle !== undefined) {
        cleanUpdates.coSignatoryTitle = updates.coSignatoryTitle.trim() || undefined;
      }
      if (updates.coSignatorySignatureUrl !== undefined) {
        cleanUpdates.coSignatorySignatureUrl =
          updates.coSignatorySignatureUrl === ''
            ? undefined
            : this.sanitizeCertificateSignatureUrl(updates.coSignatorySignatureUrl);
      }
    }

    const updated: EventCertificate = {
      ...current,
      ...cleanUpdates,
      recipientName:
        typeof updates.recipientName === 'string' && updates.recipientName.trim()
          ? updates.recipientName.trim()
          : current.recipientName,
      updatedAt: new Date().toISOString()
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('eventCertificates', updated.id, updated).catch(() => {});
    return updated;
  }

  applyEventCoSignatoryToCertificates(
    eventId: string,
    coSignatory: {
      coSignatoryName?: string;
      coSignatoryTitle?: string;
      coSignatorySignatureUrl?: string;
    }
  ): { ok: boolean; updatedCount: number; error?: string } {
    this.ensureMeetingArrays();
    const evt = this.getEventBySlug(eventId);
    if (!evt) {
      return { ok: false, updatedCount: 0, error: 'Event not found.' };
    }

    const cleanName = typeof coSignatory.coSignatoryName === 'string'
      ? coSignatory.coSignatoryName.trim() || undefined
      : undefined;
    const cleanTitle = typeof coSignatory.coSignatoryTitle === 'string'
      ? coSignatory.coSignatoryTitle.trim() || undefined
      : undefined;
    const cleanSig = coSignatory.coSignatorySignatureUrl === ''
      ? undefined
      : this.sanitizeCertificateSignatureUrl(coSignatory.coSignatorySignatureUrl);

    const now = new Date().toISOString();
    const list = this.data.eventCertificates || [];
    let updatedCount = 0;

    for (let i = 0; i < list.length; i++) {
      if (list[i].eventId === evt.id) {
        const nextCert: EventCertificate = {
          ...list[i],
          coSignatoryName: cleanName,
          coSignatoryTitle: cleanTitle,
          coSignatorySignatureUrl: cleanSig,
          updatedAt: now
        };
        list[i] = nextCert;
        updatedCount++;
        mongoUpsert('eventCertificates', nextCert.id, nextCert).catch(() => {});
      }
    }

    if (updatedCount > 0) {
      this.save();
    }
    return { ok: true, updatedCount };
  }

  updateEventCertificateStatus(
    id: string,
    status: EventCertificateStatus,
    actor?: { userId?: string; name?: string },
    reason?: string
  ): EventCertificate | null {
    this.ensureMeetingArrays();
    const list = this.data.eventCertificates || [];
    const idx = list.findIndex(c => c.id === id);
    if (idx === -1) return null;

    const now = new Date().toISOString();
    const current = list[idx];
    const updated: EventCertificate = {
      ...current,
      status,
      revokedAt: status === 'Revoked' ? now : undefined,
      revokedBy: status === 'Revoked' ? actor?.userId : undefined,
      revokedByName: status === 'Revoked' ? actor?.name : undefined,
      revokedReason: status === 'Revoked' ? (reason || 'Revoked by administrator').trim() : undefined,
      updatedAt: now
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('eventCertificates', updated.id, updated).catch(() => {});
    return updated;
  }

  incrementEventCertificateDownload(id: string): void {
    this.ensureMeetingArrays();
    const list = this.data.eventCertificates || [];
    const idx = list.findIndex(c => c.id === id);
    if (idx === -1) return;
    list[idx] = {
      ...list[idx],
      downloadCount: (list[idx].downloadCount || 0) + 1
    };
    this.save();
    mongoUpsert('eventCertificates', list[idx].id, list[idx]).catch(() => {});
  }

  markEventCertificateEmailSent(id: string, recipientEmail?: string): EventCertificate | null {
    this.ensureMeetingArrays();
    const list = this.data.eventCertificates || [];
    const idx = list.findIndex(c => c.id === id);
    if (idx === -1) return null;
    const now = new Date().toISOString();
    list[idx] = {
      ...list[idx],
      lastEmailSentAt: now,
      emailNotificationCount: (list[idx].emailNotificationCount || 0) + 1,
      lastEmailRecipient: recipientEmail || list[idx].lastEmailRecipient || list[idx].recipientEmail,
      updatedAt: now
    };
    this.save();
    mongoUpsert('eventCertificates', list[idx].id, list[idx]).catch(() => {});
    return list[idx];
  }

  deleteEventCertificate(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.eventCertificates || [];
    const exists = list.some(c => c.id === id);
    if (!exists) return false;
    this.data.eventCertificates = list.filter(c => c.id !== id);
    this.save();
    mongoDelete('eventCertificates', id).catch(() => {});
    return true;
  }

  applyEventFormToUpcoming(
    formConfig: EventRegistrationFormConfig,
    targetEventIds?: string[]
  ): number {
    const cleanConfig = this.sanitizeRegistrationFormConfig(formConfig);
    if (!cleanConfig) return 0;

    const now = new Date().toISOString();
    let count = 0;
    const idSet = Array.isArray(targetEventIds) && targetEventIds.length > 0 ? new Set(targetEventIds) : null;

    this.data.events = this.data.events.map(evt => {
      const shouldUpdate = idSet ? idSet.has(evt.id) : evt.status === 'Upcoming';
      if (!shouldUpdate) return evt;
      count++;
      const updated = {
        ...evt,
        registrationForm: cleanConfig,
        updatedAt: now
      };
      mongoUpsert('events', updated.id, updated).catch(() => {});
      return updated;
    });

    if (count > 0) {
      this.save();
    }
    return count;
  }

  // --- Donations Registry ---
  getDonations(): DonationRecord[] {
    this.ensureMeetingArrays();
    return [...(this.data.donations || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  getDonationById(id: string): DonationRecord | null {
    this.ensureMeetingArrays();
    return (this.data.donations || []).find(d => d.id === id) || null;
  }

  createDonation(data: {
    donorName: string;
    donorEmail: string;
    donorPhone?: string;
    causeId: string;
    causeTitle: string;
    amountPkr: number;
    paymentMethod: string;
    transactionId?: string;
    donorNote?: string;
    source?: DonationRecord['source'];
    status?: DonationStatus;
    verifiedBy?: string;
    adminNotes?: string;
  }): DonationRecord {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    const codeToken = crypto.randomBytes(2).toString('hex').toUpperCase();
    const status: DonationStatus = data.status || 'Pending Verification';
    const isAlreadyVerified = status === 'Verified' || status === 'Receipt Sent';

    const record: DonationRecord = {
      id: `don_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceCode: `NXG-DON-${year}-${codeToken}`,
      donorName: data.donorName.trim(),
      donorEmail: data.donorEmail.trim().toLowerCase(),
      donorPhone: data.donorPhone?.trim() || undefined,
      causeId: data.causeId.trim(),
      causeTitle: data.causeTitle.trim(),
      amountPkr: Math.max(1, Math.round(Number(data.amountPkr) || 0)),
      paymentMethod: data.paymentMethod.trim(),
      transactionId: data.transactionId?.trim() || undefined,
      donorNote: data.donorNote?.trim() || undefined,
      status,
      adminNotes: data.adminNotes?.trim() || undefined,
      verifiedBy: isAlreadyVerified ? data.verifiedBy || 'Council Secretariat' : undefined,
      verifiedAt: isAlreadyVerified ? now : undefined,
      receiptSentAt: status === 'Receipt Sent' ? now : undefined,
      receiptCount: status === 'Receipt Sent' ? 1 : 0,
      source: data.source || 'Donate Page',
      createdAt: now,
      updatedAt: now
    };

    this.data.donations!.unshift(record);
    this.save();
    mongoUpsert('donations', record.id, record).catch(() => {});
    return record;
  }

  updateDonation(
    id: string,
    updates: {
      status?: DonationStatus;
      adminNotes?: string;
      amountPkr?: number;
      transactionId?: string;
      causeId?: string;
      causeTitle?: string;
      paymentMethod?: string;
      verifiedBy?: string;
    }
  ): DonationRecord | null {
    this.ensureMeetingArrays();
    const list = this.data.donations || [];
    const idx = list.findIndex(d => d.id === id);
    if (idx === -1) return null;

    const existing = list[idx];
    const now = new Date().toISOString();
    const nextStatus = updates.status || existing.status;
    const becomesVerified =
      (nextStatus === 'Verified' || nextStatus === 'Receipt Sent') && !existing.verifiedAt;

    const updated: DonationRecord = {
      ...existing,
      status: nextStatus,
      adminNotes: updates.adminNotes !== undefined ? updates.adminNotes.trim() : existing.adminNotes,
      amountPkr:
        updates.amountPkr !== undefined && Number.isFinite(Number(updates.amountPkr)) && Number(updates.amountPkr) > 0
          ? Math.round(Number(updates.amountPkr))
          : existing.amountPkr,
      transactionId:
        updates.transactionId !== undefined ? updates.transactionId.trim() || undefined : existing.transactionId,
      causeId: updates.causeId ? updates.causeId.trim() : existing.causeId,
      causeTitle: updates.causeTitle ? updates.causeTitle.trim() : existing.causeTitle,
      paymentMethod: updates.paymentMethod ? updates.paymentMethod.trim() : existing.paymentMethod,
      verifiedBy: becomesVerified ? updates.verifiedBy || 'Council Secretariat' : existing.verifiedBy,
      verifiedAt: becomesVerified ? now : existing.verifiedAt,
      updatedAt: now
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('donations', updated.id, updated).catch(() => {});
    return updated;
  }

  markDonationReceiptSent(id: string, actorName: string): DonationRecord | null {
    this.ensureMeetingArrays();
    const list = this.data.donations || [];
    const idx = list.findIndex(d => d.id === id);
    if (idx === -1) return null;

    const existing = list[idx];
    const now = new Date().toISOString();
    const updated: DonationRecord = {
      ...existing,
      status: existing.status === 'Flagged' ? 'Flagged' : 'Receipt Sent',
      verifiedAt: existing.verifiedAt || now,
      verifiedBy: existing.verifiedBy || actorName,
      receiptSentAt: now,
      receiptCount: (existing.receiptCount || 0) + 1,
      updatedAt: now
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('donations', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteDonation(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.donations || [];
    const exists = list.some(d => d.id === id);
    if (!exists) return false;
    this.data.donations = list.filter(d => d.id !== id);
    this.save();
    mongoDelete('donations', id).catch(() => {});
    return true;
  }

  // --- Payment Gateway Config, Invoices, Receipts & Email Alerts ---
  getPaymentConfig(): PaymentGatewayConfig {
    this.ensureMeetingArrays();
    return { ...this.data.paymentConfig! };
  }

  getPublicPaymentConfig(): Omit<PaymentGatewayConfig, 'webhookSecret'> {
    const cfg = this.getPaymentConfig();
    const { webhookSecret: _secret, ...publicCfg } = cfg;
    return publicCfg;
  }

  updatePaymentConfig(
    updates: Partial<Omit<PaymentGatewayConfig, 'webhookSecret'>>,
    regenerateSecret = false
  ): PaymentGatewayConfig {
    this.ensureMeetingArrays();
    const current = this.data.paymentConfig!;
    const feeRaw = updates.membershipFeePkr !== undefined ? Number(updates.membershipFeePkr) : current.membershipFeePkr;
    const updated: PaymentGatewayConfig = {
      ...current,
      ...updates,
      membershipFeePkr: Number.isFinite(feeRaw) && feeRaw >= 1 ? Math.round(feeRaw) : current.membershipFeePkr,
      webhookSecret: regenerateSecret ? crypto.randomBytes(24).toString('hex') : current.webhookSecret
    };
    this.data.paymentConfig = updated;
    this.save();
    return { ...updated };
  }

  recordWebhookPing() {
    this.ensureMeetingArrays();
    this.data.paymentConfig = {
      ...this.data.paymentConfig!,
      lastWebhookPingAt: new Date().toISOString(),
      webhookAlertCount: (this.data.paymentConfig?.webhookAlertCount || 0) + 1
    };
    this.save();
  }

  getPayments(): PaymentRecord[] {
    this.ensureMeetingArrays();
    return [...(this.data.payments || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  getPaymentById(id: string): PaymentRecord | null {
    this.ensureMeetingArrays();
    return (this.data.payments || []).find(p => p.id === id) || null;
  }

  getPaymentByInvoiceOrRef(code: string): PaymentRecord | null {
    this.ensureMeetingArrays();
    const clean = (code || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      (this.data.payments || []).find(
        p =>
          p.invoiceNumber.toLowerCase() === clean ||
          (p.receiptNumber && p.receiptNumber.toLowerCase() === clean) ||
          (p.referenceCode && p.referenceCode.toLowerCase() === clean) ||
          p.id.toLowerCase() === clean
      ) || null
    );
  }

  isTidAlreadyConsumed(tid: string, excludePaymentId?: string): { used: boolean; reason?: string } {
    this.ensureMeetingArrays();
    const norm = normalizeTid(tid);
    if (!norm || norm.length < 4) return { used: false };

    const matchingPayment = (this.data.payments || []).find(
      p =>
        p.id !== excludePaymentId &&
        p.status !== 'Rejected' &&
        (p.transactionIdNormalized === norm || normalizeTid(p.transactionId || '') === norm) &&
        (p.status === 'Verified' || p.status === 'Pending Verification')
    );
    if (matchingPayment) {
      return {
        used: true,
        reason: `Transaction ID (${tid.trim()}) is already linked to invoice ${matchingPayment.invoiceNumber}.`
      };
    }

    const matchingDonation = (this.data.donations || []).find(
      d =>
        d.status !== 'Flagged' &&
        d.transactionId &&
        normalizeTid(d.transactionId) === norm &&
        (d.status === 'Verified' || d.status === 'Receipt Sent')
    );
    if (matchingDonation) {
      return {
        used: true,
        reason: `Transaction ID (${tid.trim()}) has already been redeemed for record ${matchingDonation.referenceCode}.`
      };
    }

    return { used: false };
  }

  private generateInvoiceNumber(): string {
    const year = new Date().getFullYear();
    let code = `INV-NG-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    while ((this.data.payments || []).some(p => p.invoiceNumber === code)) {
      code = `INV-NG-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    return code;
  }

  private generateReceiptNumber(): string {
    const year = new Date().getFullYear();
    let code = `RCPT-NG-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    while ((this.data.payments || []).some(p => p.receiptNumber === code)) {
      code = `RCPT-NG-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    return code;
  }

  upsertProformaInvoice(payload: {
    invoiceId?: string;
    payerName: string;
    payerEmail: string;
    payerPhone?: string;
    payerCity?: string;
    sourceType?: PaymentSourceType;
    amountPkr?: number;
    channel?: string;
    purpose?: string;
  }): PaymentRecord {
    this.ensureMeetingArrays();
    const cfg = this.getPaymentConfig();
    const now = new Date().toISOString();
    const amountPkr =
      payload.amountPkr && Number(payload.amountPkr) > 0
        ? Math.round(Number(payload.amountPkr))
        : cfg.membershipFeePkr;

    if (payload.invoiceId) {
      const existing = this.getPaymentById(payload.invoiceId);
      if (existing && existing.status === 'Awaiting Payment') {
        existing.payerName = payload.payerName.trim() || existing.payerName;
        existing.payerEmail = payload.payerEmail.trim().toLowerCase() || existing.payerEmail;
        if (payload.payerPhone !== undefined) existing.payerPhone = payload.payerPhone.trim() || undefined;
        if (payload.payerCity !== undefined) existing.payerCity = payload.payerCity.trim() || undefined;
        if (payload.channel) existing.channel = payload.channel.trim();
        if (payload.purpose) existing.purpose = payload.purpose.trim();
        existing.amountPkr = amountPkr;
        existing.updatedAt = now;
        this.save();
        mongoUpsert('payments', existing.id, existing).catch(() => {});
        return existing;
      }
      if (existing) {
        return existing;
      }
    }

    const record: PaymentRecord = {
      id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      invoiceNumber: this.generateInvoiceNumber(),
      sourceType: payload.sourceType || 'membership',
      payerName: payload.payerName.trim() || 'Applicant',
      payerEmail: payload.payerEmail.trim().toLowerCase(),
      payerPhone: payload.payerPhone?.trim() || undefined,
      payerCity: payload.payerCity?.trim() || undefined,
      purpose: payload.purpose?.trim() || 'Official Council Membership Fee',
      amountPkr,
      channel: payload.channel?.trim() || 'Easypaisa Merchant QR',
      status: 'Awaiting Payment',
      receiptEmailCount: 0,
      createdAt: now,
      updatedAt: now
    };

    this.data.payments!.unshift(record);
    this.save();
    mongoUpsert('payments', record.id, record).catch(() => {});
    return record;
  }

  createPayment(payload: {
    sourceType: PaymentSourceType;
    referenceId?: string;
    referenceCode?: string;
    payerName: string;
    payerEmail: string;
    payerPhone?: string;
    payerCity?: string;
    purpose: string;
    amountPkr: number;
    channel: string;
    transactionId?: string;
    proofImageUrl?: string;
    payerNote?: string;
    status?: PaymentStatus;
    verificationMethod?: PaymentVerificationMethod;
    verifiedBy?: string;
    adminNotes?: string;
  }): PaymentRecord {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();
    const status: PaymentStatus = payload.status || 'Pending Verification';
    const isVerified = status === 'Verified';
    const tidNorm = payload.transactionId ? normalizeTid(payload.transactionId) : undefined;

    const record: PaymentRecord = {
      id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      invoiceNumber: this.generateInvoiceNumber(),
      receiptNumber: isVerified ? this.generateReceiptNumber() : undefined,
      sourceType: payload.sourceType,
      referenceId: payload.referenceId,
      referenceCode: payload.referenceCode,
      payerName: payload.payerName.trim(),
      payerEmail: payload.payerEmail.trim().toLowerCase(),
      payerPhone: payload.payerPhone?.trim() || undefined,
      payerCity: payload.payerCity?.trim() || undefined,
      purpose: payload.purpose.trim(),
      amountPkr: Math.max(1, Math.round(Number(payload.amountPkr) || 0)),
      channel: payload.channel.trim(),
      transactionId: payload.transactionId?.trim() || undefined,
      transactionIdNormalized: tidNorm || undefined,
      proofImageUrl: payload.proofImageUrl || undefined,
      payerNote: payload.payerNote?.trim() || undefined,
      status,
      verificationMethod: isVerified ? payload.verificationMethod || 'Manual Admin' : undefined,
      verifiedBy: isVerified ? payload.verifiedBy || 'Council Secretariat' : undefined,
      verifiedAt: isVerified ? now : undefined,
      adminNotes: payload.adminNotes?.trim() || undefined,
      receiptEmailCount: 0,
      createdAt: now,
      updatedAt: now
    };

    this.data.payments!.unshift(record);
    this.save();
    mongoUpsert('payments', record.id, record).catch(() => {});
    return record;
  }

  updatePayment(id: string, updates: Partial<PaymentRecord>): PaymentRecord | null {
    this.ensureMeetingArrays();
    const idx = (this.data.payments || []).findIndex(p => p.id === id);
    if (idx === -1) return null;
    const current = this.data.payments![idx];
    const nextTid = updates.transactionId !== undefined ? updates.transactionId?.trim() : current.transactionId;
    const nextNorm = nextTid ? normalizeTid(nextTid) : undefined;
    const updated: PaymentRecord = {
      ...current,
      ...updates,
      transactionId: nextTid || undefined,
      transactionIdNormalized: nextNorm || undefined,
      updatedAt: new Date().toISOString()
    };
    this.data.payments![idx] = updated;
    this.save();
    mongoUpsert('payments', updated.id, updated).catch(() => {});
    return updated;
  }

  private syncLinkedRecordsFromPayment(payment: PaymentRecord) {
    if (payment.referenceId && payment.sourceType === 'membership') {
      const app = (this.data.membershipApplications || []).find(a => a.id === payment.referenceId);
      if (app) {
        app.paymentId = payment.id;
        app.paymentInvoiceNumber = payment.invoiceNumber;
        app.paymentReceiptNumber = payment.receiptNumber;
        app.paymentAmountPkr = payment.amountPkr;
        app.paymentChannel = payment.channel;
        app.paymentTransactionId = payment.transactionId;
        app.paymentProofUrl = payment.proofImageUrl;
        app.paymentStatus = payment.status;
        app.paymentVerificationMethod = payment.verificationMethod;
        app.paymentVerifiedAt = payment.verifiedAt;
        app.updatedAt = new Date().toISOString();
        mongoUpsert('membershipApplications', app.id, app).catch(() => {});
      }
    } else if (payment.referenceId && payment.sourceType === 'donation') {
      const don = (this.data.donations || []).find(d => d.id === payment.referenceId);
      if (don) {
        don.status =
          payment.status === 'Verified'
            ? don.receiptSentAt
              ? 'Receipt Sent'
              : 'Verified'
            : payment.status === 'Rejected'
            ? 'Flagged'
            : 'Pending Verification';
        if (payment.verifiedAt) don.verifiedAt = payment.verifiedAt;
        if (payment.verifiedBy) don.verifiedBy = payment.verifiedBy;
        if (payment.transactionId) don.transactionId = payment.transactionId;
        don.updatedAt = new Date().toISOString();
        mongoUpsert('donations', don.id, don).catch(() => {});
      }
    }
  }

  approveOrRejectPayment(
    paymentId: string,
    decision: 'Verified' | 'Rejected' | 'Pending Verification',
    actorName: string,
    adminNotes?: string,
    method: PaymentVerificationMethod = 'Manual Admin'
  ): PaymentRecord | null {
    this.ensureMeetingArrays();
    const payment = this.getPaymentById(paymentId);
    if (!payment) return null;

    const now = new Date().toISOString();
    payment.status = decision;
    if (adminNotes !== undefined) {
      payment.adminNotes = adminNotes.trim() || undefined;
    }

    if (decision === 'Verified') {
      payment.receiptNumber = payment.receiptNumber || this.generateReceiptNumber();
      payment.verificationMethod = payment.verificationMethod || method;
      payment.verifiedBy = actorName;
      payment.verifiedAt = payment.verifiedAt || now;
    } else if (decision === 'Rejected') {
      payment.verifiedBy = actorName;
      payment.verifiedAt = undefined;
    }
    payment.updatedAt = now;

    this.syncLinkedRecordsFromPayment(payment);
    this.save();
    mongoUpsert('payments', payment.id, payment).catch(() => {});
    return payment;
  }

  markPaymentReceiptSent(paymentId: string): PaymentRecord | null {
    this.ensureMeetingArrays();
    const payment = this.getPaymentById(paymentId);
    if (!payment) return null;
    const now = new Date().toISOString();
    payment.receiptNumber = payment.receiptNumber || this.generateReceiptNumber();
    payment.receiptEmailSentAt = now;
    payment.receiptEmailCount = (payment.receiptEmailCount || 0) + 1;
    payment.updatedAt = now;
    this.syncLinkedRecordsFromPayment(payment);
    this.save();
    mongoUpsert('payments', payment.id, payment).catch(() => {});
    return payment;
  }

  deletePayment(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.payments || [];
    const exists = list.some(p => p.id === id);
    if (!exists) return false;
    this.data.payments = list.filter(p => p.id !== id);
    this.save();
    mongoDelete('payments', id).catch(() => {});
    return true;
  }

  // --- Payment Email Alerts & Auto-Reconciliation ---
  getPaymentAlerts(): PaymentAlertRecord[] {
    this.ensureMeetingArrays();
    return [...(this.data.paymentAlerts || [])].sort(
      (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
    );
  }

  addPaymentAlert(payload: {
    messageId: string;
    sender: string;
    subject: string;
    bodySnippet: string;
    rawText?: string;
    provider: PaymentAlertRecord['provider'];
    parsedAmountPkr?: number;
    parsedTid?: string;
    parsedTidNormalized?: string;
    parsedSenderAccount?: string;
    emailDate?: string;
  }): { alert: PaymentAlertRecord; duplicate: boolean } {
    this.ensureMeetingArrays();
    const cleanMsgId = (payload.messageId || '').trim();
    if (cleanMsgId) {
      const existing = (this.data.paymentAlerts || []).find(a => a.messageId === cleanMsgId);
      if (existing) {
        return { alert: existing, duplicate: true };
      }
    }

    const now = new Date().toISOString();
    const alert: PaymentAlertRecord = {
      id: `pal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      messageId: cleanMsgId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: payload.sender.trim(),
      subject: payload.subject.trim(),
      bodySnippet: payload.bodySnippet.slice(0, 1200),
      rawText: (payload.rawText || payload.bodySnippet || '').slice(0, 4000),
      provider: payload.provider,
      parsedAmountPkr: payload.parsedAmountPkr,
      parsedTid: payload.parsedTid,
      parsedTidNormalized: payload.parsedTidNormalized || (payload.parsedTid ? normalizeTid(payload.parsedTid) : undefined),
      parsedSenderAccount: payload.parsedSenderAccount,
      matchedStatus: 'Unmatched',
      emailDate: payload.emailDate || now,
      receivedAt: now
    };

    this.data.paymentAlerts!.unshift(alert);
    // Keep up to 1500 recent email alerts cleanly
    if (this.data.paymentAlerts!.length > 1500) {
      this.data.paymentAlerts = this.data.paymentAlerts!.slice(0, 1500);
    }
    this.save();
    mongoUpsert('paymentAlerts', alert.id, alert).catch(() => {});
    return { alert, duplicate: false };
  }

  deletePaymentAlert(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.paymentAlerts || [];
    const exists = list.some(a => a.id === id);
    if (!exists) return false;
    this.data.paymentAlerts = list.filter(a => a.id !== id);
    this.save();
    mongoDelete('paymentAlerts', id).catch(() => {});
    return true;
  }

  reconcileTidForPayment(paymentId: string): {
    matched: boolean;
    payment: PaymentRecord | null;
    alert?: PaymentAlertRecord;
  } {
    this.ensureMeetingArrays();
    const cfg = this.getPaymentConfig();
    const payment = this.getPaymentById(paymentId);
    if (!payment || !payment.transactionIdNormalized) {
      return { matched: false, payment };
    }
    if (payment.status === 'Verified') {
      return { matched: true, payment };
    }
    if (!cfg.autoVerifyEnabled) {
      return { matched: false, payment };
    }

    const matchingAlert = (this.data.paymentAlerts || []).find(
      a =>
        a.matchedStatus === 'Unmatched' &&
        a.parsedTidNormalized === payment.transactionIdNormalized &&
        a.parsedAmountPkr !== undefined &&
        a.parsedAmountPkr >= payment.amountPkr
    );

    if (!matchingAlert) {
      return { matched: false, payment };
    }

    const now = new Date().toISOString();
    payment.status = 'Verified';
    payment.receiptNumber = payment.receiptNumber || this.generateReceiptNumber();
    payment.verificationMethod = 'Auto Email Webhook';
    payment.verifiedBy = `Email Webhook (${matchingAlert.provider})`;
    payment.verifiedAt = now;
    payment.matchedAlertId = matchingAlert.id;
    payment.updatedAt = now;

    matchingAlert.matchedStatus = 'Matched';
    matchingAlert.matchedPaymentId = payment.id;
    matchingAlert.matchedInvoiceNumber = payment.invoiceNumber;

    this.syncLinkedRecordsFromPayment(payment);
    this.save();
    mongoUpsert('payments', payment.id, payment).catch(() => {});
    mongoUpsert('paymentAlerts', matchingAlert.id, matchingAlert).catch(() => {});
    return { matched: true, payment, alert: matchingAlert };
  }

  reconcileAlertAgainstPending(alertId: string): {
    matched: boolean;
    payment?: PaymentRecord;
    donation?: DonationRecord;
    alert?: PaymentAlertRecord;
  } {
    this.ensureMeetingArrays();
    const cfg = this.getPaymentConfig();
    const alert = (this.data.paymentAlerts || []).find(a => a.id === alertId);
    if (!alert || alert.matchedStatus !== 'Unmatched' || !alert.parsedTidNormalized || !cfg.autoVerifyEnabled) {
      return { matched: false, alert: alert || undefined };
    }

    if (alert.parsedAmountPkr === undefined || alert.parsedAmountPkr <= 0) {
      return { matched: false, alert };
    }

    // 1. Match against PaymentRecords first
    const candidatePayment = (this.data.payments || []).find(
      p =>
        (p.status === 'Pending Verification' || p.status === 'Awaiting Payment') &&
        p.transactionIdNormalized === alert.parsedTidNormalized &&
        alert.parsedAmountPkr! >= p.amountPkr
    );

    if (candidatePayment) {
      const now = new Date().toISOString();
      candidatePayment.status = 'Verified';
      candidatePayment.receiptNumber = candidatePayment.receiptNumber || this.generateReceiptNumber();
      candidatePayment.verificationMethod = 'Auto Email Webhook';
      candidatePayment.verifiedBy = `Email Webhook (${alert.provider})`;
      candidatePayment.verifiedAt = now;
      candidatePayment.matchedAlertId = alert.id;
      candidatePayment.updatedAt = now;

      alert.matchedStatus = 'Matched';
      alert.matchedPaymentId = candidatePayment.id;
      alert.matchedInvoiceNumber = candidatePayment.invoiceNumber;

      this.syncLinkedRecordsFromPayment(candidatePayment);
      this.save();
      mongoUpsert('payments', candidatePayment.id, candidatePayment).catch(() => {});
      mongoUpsert('paymentAlerts', alert.id, alert).catch(() => {});
      return { matched: true, payment: candidatePayment, alert };
    }

    // 2. Match against standalone Pending Verification Donations
    const candidateDonation = (this.data.donations || []).find(
      d =>
        d.status === 'Pending Verification' &&
        d.transactionId &&
        normalizeTid(d.transactionId) === alert.parsedTidNormalized &&
        alert.parsedAmountPkr! >= d.amountPkr
    );

    if (candidateDonation) {
      const now = new Date().toISOString();
      candidateDonation.status = 'Verified';
      candidateDonation.verifiedBy = `Email Webhook (${alert.provider})`;
      candidateDonation.verifiedAt = now;
      candidateDonation.updatedAt = now;

      alert.matchedStatus = 'Matched';
      alert.matchedInvoiceNumber = candidateDonation.referenceCode;

      this.save();
      mongoUpsert('donations', candidateDonation.id, candidateDonation).catch(() => {});
      mongoUpsert('paymentAlerts', alert.id, alert).catch(() => {});
      return { matched: true, donation: candidateDonation, alert };
    }

    return { matched: false, alert };
  }

  manuallyMatchAlertToPayment(
    alertId: string,
    paymentId: string,
    actorName: string
  ): { payment: PaymentRecord; alert: PaymentAlertRecord } | null {
    this.ensureMeetingArrays();
    const alert = (this.data.paymentAlerts || []).find(a => a.id === alertId);
    const payment = this.getPaymentById(paymentId);
    if (!alert || !payment) return null;

    const now = new Date().toISOString();
    if (!payment.transactionId && alert.parsedTid) {
      payment.transactionId = alert.parsedTid;
      payment.transactionIdNormalized = alert.parsedTidNormalized;
    }
    payment.status = 'Verified';
    payment.receiptNumber = payment.receiptNumber || this.generateReceiptNumber();
    payment.verificationMethod = 'Manual Admin';
    payment.verifiedBy = actorName;
    payment.verifiedAt = now;
    payment.matchedAlertId = alert.id;
    payment.updatedAt = now;

    alert.matchedStatus = 'Matched';
    alert.matchedPaymentId = payment.id;
    alert.matchedInvoiceNumber = payment.invoiceNumber;

    this.syncLinkedRecordsFromPayment(payment);
    this.save();
    mongoUpsert('payments', payment.id, payment).catch(() => {});
    mongoUpsert('paymentAlerts', alert.id, alert).catch(() => {});
    return { payment, alert };
  }

  linkPaymentToApplication(opts: {
    paymentId?: string;
    alertId?: string;
    applicationId: string;
    actorName: string;
    verify?: boolean;
    adminNotes?: string;
    transactionId?: string;
  }): { payment: PaymentRecord; application: MembershipApplication; alert?: PaymentAlertRecord } | null {
    this.ensureMeetingArrays();
    const application = this.getMembershipApplicationById(opts.applicationId);
    if (!application) return null;

    const alert = opts.alertId
      ? (this.data.paymentAlerts || []).find(a => a.id === opts.alertId)
      : undefined;
    if (opts.alertId && !alert) return null;

    let payment: PaymentRecord | null = opts.paymentId ? this.getPaymentById(opts.paymentId) : null;
    if (opts.paymentId && !payment) return null;

    const now = new Date().toISOString();
    const cfg = this.getPaymentConfig();

    if (!payment && application.paymentId) {
      payment = this.getPaymentById(application.paymentId);
    }

    if (!payment) {
      const channel =
        alert?.provider === 'Easypaisa'
          ? 'Easypaisa Merchant QR'
          : alert?.provider === 'JazzCash'
          ? 'JazzCash'
          : alert?.provider === 'Raast'
          ? 'Raast / Bank Transfer'
          : alert?.provider === 'Bank'
          ? 'Bank Transfer'
          : 'Easypaisa Merchant QR';
      payment = this.createPayment({
        sourceType: 'membership',
        referenceId: application.id,
        referenceCode: application.referenceCode,
        payerName: application.fullName,
        payerEmail: application.email,
        payerPhone: application.phone,
        payerCity: application.city,
        purpose: `Official Membership Fee — ${application.membershipTier}`,
        amountPkr: alert?.parsedAmountPkr || cfg.membershipFeePkr || 2000,
        channel,
        transactionId: (opts.transactionId || alert?.parsedTid || '').trim() || undefined,
        status: opts.verify ? 'Verified' : 'Pending Verification',
        verificationMethod: opts.verify ? 'Manual Admin' : undefined,
        verifiedBy: opts.verify ? opts.actorName : undefined,
        adminNotes: opts.adminNotes
      });
    } else {
      payment.sourceType = 'membership';
      payment.referenceId = application.id;
      payment.referenceCode = application.referenceCode;
      if (opts.transactionId !== undefined && opts.transactionId.trim()) {
        payment.transactionId = opts.transactionId.trim();
        payment.transactionIdNormalized = normalizeTid(opts.transactionId.trim());
      } else if (!payment.transactionId && alert?.parsedTid) {
        payment.transactionId = alert.parsedTid;
        payment.transactionIdNormalized = alert.parsedTidNormalized || normalizeTid(alert.parsedTid);
      }
      if (opts.adminNotes !== undefined) {
        payment.adminNotes = opts.adminNotes.trim() || undefined;
      }
      if (opts.verify) {
        payment.status = 'Verified';
        payment.receiptNumber = payment.receiptNumber || this.generateReceiptNumber();
        payment.verificationMethod = payment.verificationMethod || 'Manual Admin';
        payment.verifiedBy = opts.actorName;
        payment.verifiedAt = payment.verifiedAt || now;
      }
      payment.updatedAt = now;
    }

    if (alert) {
      payment.matchedAlertId = alert.id;
      payment.matchedEmailSubject = alert.subject;
      alert.matchedStatus = 'Matched';
      alert.matchedPaymentId = payment.id;
      alert.matchedInvoiceNumber = payment.invoiceNumber;
      alert.matchedBy = 'Manual Admin Match';
    }

    this.syncLinkedRecordsFromPayment(payment);
    this.save();
    mongoUpsert('payments', payment.id, payment).catch(() => {});
    if (alert) {
      mongoUpsert('paymentAlerts', alert.id, alert).catch(() => {});
    }

    return {
      payment,
      application: this.getMembershipApplicationById(application.id) || application,
      alert
    };
  }

  // --- News ---
  getNews(publishedOnly = false) {
    if (publishedOnly) {
      return this.data.news.filter(n => n.status === 'Published');
    }
    return this.data.news;
  }

  getNewsBySlug(slug: string) {
    const clean = (slug || '').trim().toLowerCase();
    return this.data.news.find(
      n => (n.slug && n.slug.toLowerCase() === clean) || n.id.toLowerCase() === clean
    ) || null;
  }

  private normalizeNewsFields(raw: Partial<NewsItem>): Partial<NewsItem> {
    const out: Partial<NewsItem> = { ...raw };
    if (typeof out.slug === 'string' && out.slug.trim()) {
      out.slug = out.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/(^-|-$)/g, '');
    }
    if (out.tags !== undefined) {
      out.tags = this.sanitizeKeywordList(out.tags, 15);
    }
    if (out.seoKeywords !== undefined) {
      out.seoKeywords = this.sanitizeKeywordList(out.seoKeywords, 30);
    }
    if (typeof out.seoTitle === 'string') {
      out.seoTitle = out.seoTitle.trim().slice(0, 120);
    }
    if (typeof out.seoDescription === 'string') {
      out.seoDescription = out.seoDescription.trim().slice(0, 320);
    }
    if (typeof out.canonicalUrl === 'string') {
      const c = out.canonicalUrl.trim();
      out.canonicalUrl = !c || /^(\/|https?:\/\/)/i.test(c) ? c : '';
    }
    if (typeof out.coverImage === 'string') {
      const cleaned = out.coverImage.trim();
      out.coverImage = cleaned.startsWith('uploads/') ? `/${cleaned}` : cleaned;
    }
    if (out.readTimeMinutes !== undefined) {
      const rt = Number(out.readTimeMinutes);
      out.readTimeMinutes = Number.isFinite(rt) && rt > 0 ? Math.min(120, Math.round(rt)) : undefined;
    }
    if (typeof out.summary === 'string') {
      out.summary = sanitizeRichHtmlServer(out.summary);
    }
    if (typeof out.content === 'string') {
      out.content = sanitizeRichHtmlServer(out.content);
    }
    return out;
  }

  createNews(newsData: Omit<NewsItem, 'id'>) {
    const normalized = this.normalizeNewsFields(newsData);
    const now = new Date().toISOString();
    const item: NewsItem = {
      ...(normalized as Omit<NewsItem, 'id'>),
      id: `news_${Date.now()}`,
      createdAt: (normalized as any).createdAt || now,
      updatedAt: now
    };
    this.data.news.unshift(item);
    this.save();
    mongoUpsert('news', item.id, item).catch(() => {});
    return item;
  }

  updateNews(id: string, updates: Partial<NewsItem>) {
    const idx = this.data.news.findIndex(n => n.id === id);
    if (idx === -1) return null;
    const normalized = this.normalizeNewsFields(updates);
    const now = new Date().toISOString();
    this.data.news[idx] = {
      ...this.data.news[idx],
      ...normalized,
      createdAt: this.data.news[idx].createdAt || this.data.news[idx].publishedAt || now,
      updatedAt: now
    };
    this.save();
    mongoUpsert('news', id, this.data.news[idx]).catch(() => {});
    return this.data.news[idx];
  }

  deleteNews(id: string) {
    this.data.news = this.data.news.filter(n => n.id !== id);
    this.save();
    mongoDelete('news', id).catch(() => {});
  }

  // --- Team ---
  getTeam(activeOnly = false) {
    let list = this.data.team.map((t, idx) => ({
      ...t,
      displayOrder: Number.isFinite(Number(t.displayOrder ?? (t as any).order))
        ? Number(t.displayOrder ?? (t as any).order)
        : idx + 1
    }));
    if (activeOnly) {
      list = list.filter(t => t.active);
    }
    return list.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  createTeamMember(member: Omit<TeamMember, 'id'>) {
    const rawOrder = member.displayOrder ?? (member as any).order;
    const displayOrder = Number.isFinite(Number(rawOrder)) && Number(rawOrder) > 0
      ? Number(rawOrder)
      : this.data.team.length + 1;
    const now = new Date().toISOString();
    const newMember: TeamMember = {
      ...member,
      displayOrder,
      linkedinUrl: member.linkedinUrl || (member as any).linkedin || '',
      id: `tm_${Date.now()}`,
      createdAt: member.createdAt || now,
      updatedAt: now
    };
    delete (newMember as any).order;
    delete (newMember as any).linkedin;
    this.data.team.push(newMember);
    this.save();
    mongoUpsert('team', newMember.id, newMember).catch(() => {});
    return newMember;
  }

  updateTeamMember(id: string, updates: Partial<TeamMember>) {
    const idx = this.data.team.findIndex(t => t.id === id);
    if (idx === -1) return null;
    const normalizedUpdates: Partial<TeamMember> = { ...updates };
    const rawOrder = normalizedUpdates.displayOrder ?? (normalizedUpdates as any).order;
    if (rawOrder !== undefined && Number.isFinite(Number(rawOrder))) {
      normalizedUpdates.displayOrder = Number(rawOrder);
    }
    if ((normalizedUpdates as any).linkedin !== undefined && !normalizedUpdates.linkedinUrl) {
      normalizedUpdates.linkedinUrl = (normalizedUpdates as any).linkedin;
    }
    delete (normalizedUpdates as any).order;
    delete (normalizedUpdates as any).linkedin;
    const now = new Date().toISOString();

    this.data.team[idx] = {
      ...this.data.team[idx],
      ...normalizedUpdates,
      createdAt: this.data.team[idx].createdAt || now,
      updatedAt: now
    };
    this.save();
    mongoUpsert('team', id, this.data.team[idx]).catch(() => {});
    return this.data.team[idx];
  }

  reorderTeamMembers(orderedIds: string[]) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return this.getTeam(false);
    }

    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, index) => {
      if (!orderMap.has(id)) {
        orderMap.set(id, index + 1);
      }
    });

    let nextOrder = orderMap.size + 1;
    const sortedCurrent = this.getTeam(false);

    this.data.team = sortedCurrent.map((member) => {
      const assignedOrder = orderMap.has(member.id)
        ? orderMap.get(member.id)!
        : nextOrder++;
      const updatedMember: TeamMember = {
        ...member,
        displayOrder: assignedOrder
      };
      delete (updatedMember as any).order;
      return updatedMember;
    });

    this.data.team.sort((a, b) => a.displayOrder - b.displayOrder);
    this.save();

    for (const member of this.data.team) {
      mongoUpsert('team', member.id, member).catch(() => {});
    }

    return this.getTeam(false);
  }

  deleteTeamMember(id: string) {
    this.data.team = this.data.team.filter(t => t.id !== id);
    this.save();
    mongoDelete('team', id).catch(() => {});
  }

  // --- Gallery ---
  getGallery() {
    return [...this.data.gallery].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  getGalleryBySlug(slug: string) {
    const clean = (slug || '').trim().toLowerCase();
    return this.data.gallery.find(
      g => (g.slug && g.slug.toLowerCase() === clean) || g.id.toLowerCase() === clean
    ) || null;
  }

  private slugifyTitle(title: string): string {
    return (title || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  createGalleryItem(item: Omit<GalleryItem, 'id'>) {
    const title = (item.title || 'Untitled Photo').trim();
    const slug = (item.slug && item.slug.trim()) ? this.slugifyTitle(item.slug) : this.slugifyTitle(title);
    const newItem: GalleryItem = {
      ...item,
      title,
      slug,
      date: item.date || new Date().toISOString().split('T')[0],
      displayOrder: typeof item.displayOrder === 'number' ? item.displayOrder : this.data.gallery.length + 1,
      id: `gal_${Date.now()}`
    };
    this.data.gallery.push(newItem);
    this.save();
    mongoUpsert('gallery', newItem.id, newItem).catch(() => {});
    return newItem;
  }

  updateGalleryItem(id: string, updates: Partial<GalleryItem>) {
    const idx = this.data.gallery.findIndex(g => g.id === id);
    if (idx === -1) return null;
    const current = this.data.gallery[idx];
    const newTitle = typeof updates.title === 'string' && updates.title.trim() ? updates.title.trim() : current.title;
    const newSlug = updates.slug !== undefined
      ? (updates.slug ? this.slugifyTitle(updates.slug) : this.slugifyTitle(newTitle))
      : (updates.title ? this.slugifyTitle(newTitle) : current.slug);

    const updated: GalleryItem = {
      ...current,
      title: newTitle,
      slug: newSlug,
      ...(typeof updates.category === 'string' && updates.category.trim() ? { category: updates.category.trim() } : {}),
      ...(typeof updates.imageUrl === 'string' && updates.imageUrl.trim() ? { imageUrl: updates.imageUrl.trim() } : {}),
      ...(typeof updates.imageAlt === 'string'
        ? { imageAlt: updates.imageAlt.trim() ? updates.imageAlt.trim().slice(0, 220) : undefined }
        : {}),
      ...(typeof updates.caption === 'string' ? { caption: updates.caption.trim() } : {}),
      ...(typeof updates.date === 'string' && updates.date.trim() ? { date: updates.date.trim() } : {}),
      ...(typeof updates.seoTitle === 'string' ? { seoTitle: updates.seoTitle.trim().slice(0, 120) } : {}),
      ...(typeof updates.seoDescription === 'string' ? { seoDescription: updates.seoDescription.trim().slice(0, 320) } : {}),
      ...(typeof updates.displayOrder === 'number' && !Number.isNaN(updates.displayOrder)
        ? { displayOrder: updates.displayOrder }
        : {})
    };
    this.data.gallery[idx] = updated;
    this.save();
    mongoUpsert('gallery', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteGalleryItem(id: string) {
    this.data.gallery = this.data.gallery.filter(g => g.id !== id);
    this.save();
    mongoDelete('gallery', id).catch(() => {});
  }

  // --- FAQs ---
  getFaqs(activeOnly = false): FaqItem[] {
    const list = Array.isArray(this.data.faqs) ? this.data.faqs : getDefaultSeedFaqs();
    const mapped = list.map((f, idx) => ({
      ...f,
      category: (f.category || 'About NexGen Council').trim(),
      question: (f.question || '').trim(),
      answer: (f.answer || '').trim(),
      displayOrder: Number.isFinite(Number(f.displayOrder)) ? Number(f.displayOrder) : idx + 1,
      active: f.active !== false
    }));
    const filtered = activeOnly ? mapped.filter(f => f.active) : mapped;
    return filtered.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  createFaq(item: Omit<FaqItem, 'id' | 'createdAt' | 'updatedAt'>): FaqItem {
    if (!Array.isArray(this.data.faqs)) {
      this.data.faqs = getDefaultSeedFaqs();
    }
    const now = new Date().toISOString();
    const maxOrder = this.data.faqs.reduce((m, f) => Math.max(m, Number(f.displayOrder || 0)), 0);
    const newFaq: FaqItem = {
      id: `faq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: (item.category || 'About NexGen Council').trim(),
      question: (item.question || '').trim(),
      answer: (item.answer || '').trim(),
      displayOrder:
        typeof item.displayOrder === 'number' && Number.isFinite(item.displayOrder) && item.displayOrder > 0
          ? Math.floor(item.displayOrder)
          : maxOrder + 1,
      active: item.active !== false,
      createdAt: now,
      updatedAt: now
    };
    this.data.faqs.push(newFaq);
    this.save();
    mongoUpsert('faqs', newFaq.id, newFaq).catch(() => {});
    return newFaq;
  }

  updateFaq(id: string, updates: Partial<FaqItem>): FaqItem | null {
    if (!Array.isArray(this.data.faqs)) {
      this.data.faqs = getDefaultSeedFaqs();
    }
    const idx = this.data.faqs.findIndex(f => f.id === id);
    if (idx === -1) return null;
    const current = this.data.faqs[idx];
    const updated: FaqItem = {
      ...current,
      ...(typeof updates.category === 'string' && updates.category.trim()
        ? { category: updates.category.trim() }
        : {}),
      ...(typeof updates.question === 'string' && updates.question.trim()
        ? { question: updates.question.trim() }
        : {}),
      ...(typeof updates.answer === 'string' && updates.answer.trim()
        ? { answer: updates.answer.trim() }
        : {}),
      ...(typeof updates.displayOrder === 'number' && Number.isFinite(updates.displayOrder) && updates.displayOrder > 0
        ? { displayOrder: Math.floor(updates.displayOrder) }
        : {}),
      ...(typeof updates.active === 'boolean' ? { active: updates.active } : {}),
      updatedAt: new Date().toISOString()
    };
    this.data.faqs[idx] = updated;
    this.save();
    mongoUpsert('faqs', updated.id, updated).catch(() => {});
    return updated;
  }

  reorderFaqs(orderedIds: string[]): FaqItem[] {
    if (!Array.isArray(this.data.faqs)) {
      this.data.faqs = getDefaultSeedFaqs();
    }
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return this.getFaqs(false);
    }
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, index) => {
      if (!orderMap.has(id)) {
        orderMap.set(id, index + 1);
      }
    });
    let nextOrder = orderMap.size + 1;
    const sorted = this.getFaqs(false);
    this.data.faqs = sorted.map(f => ({
      ...f,
      displayOrder: orderMap.has(f.id) ? orderMap.get(f.id)! : nextOrder++,
      updatedAt: new Date().toISOString()
    }));
    this.data.faqs.sort((a, b) => a.displayOrder - b.displayOrder);
    this.save();
    for (const faq of this.data.faqs) {
      mongoUpsert('faqs', faq.id, faq).catch(() => {});
    }
    return this.getFaqs(false);
  }

  deleteFaq(id: string): boolean {
    if (!Array.isArray(this.data.faqs)) {
      this.data.faqs = getDefaultSeedFaqs();
    }
    const before = this.data.faqs.length;
    this.data.faqs = this.data.faqs.filter(f => f.id !== id);
    if (this.data.faqs.length === before) return false;
    this.save();
    mongoDelete('faqs', id).catch(() => {});
    return true;
  }

  // --- Contacts ---
  private normalizeContactSource(
    contact: Partial<ContactMessage>
  ): 'Support Widget' | 'Contact Page' {
    const rawSource = typeof contact.source === 'string' ? contact.source.trim().toLowerCase() : '';
    if (rawSource.includes('widget')) return 'Support Widget';
    if (rawSource.includes('contact')) return 'Contact Page';

    const hasWhatsapp = typeof contact.whatsapp === 'string' && contact.whatsapp.trim().length > 0;
    if (hasWhatsapp) return 'Support Widget';

    const widgetOnlySubjects = [
      'Certificate / Cohort Verification',
      'Volunteer / Fellowship Application',
      'Event / Meeting Access Issue',
      'Website / Portal Bug Report'
    ];
    if (contact.subject && widgetOnlySubjects.includes(contact.subject.trim())) {
      return 'Support Widget';
    }

    return 'Contact Page';
  }

  private normalizeTicketStatus(msg: Partial<ContactMessage>): TicketStatus {
    if (msg.ticketStatus === 'Open' || msg.ticketStatus === 'In Review' || msg.ticketStatus === 'Resolved') {
      return msg.ticketStatus;
    }
    if (msg.status === 'Resolved' || msg.status === 'Replied') return 'Resolved';
    if (msg.status === 'In Review' || msg.status === 'Read') return 'In Review';
    return 'Open';
  }

  private generateUniqueTicketNumber(): string {
    const year = new Date().getFullYear();
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < 15; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += chars[crypto.randomInt(0, chars.length)];
      }
      const candidate = `NXG-TKT-${year}-${code}`;
      if (!this.data.contacts.some(c => c.ticketNumber?.toUpperCase() === candidate)) {
        return candidate;
      }
    }
    return `NXG-TKT-${year}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  private deriveLegacyTicketNumber(msg: ContactMessage): string {
    if (msg.ticketNumber && msg.ticketNumber.trim()) return msg.ticketNumber.trim().toUpperCase();
    const year = new Date(msg.createdAt || Date.now()).getFullYear() || new Date().getFullYear();
    const suffix = (msg.id || '0000').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase().padStart(4, '0');
    return `NXG-TKT-${year}-${suffix}`;
  }

  private hydrateContactTicket(c: ContactMessage): ContactMessage {
    return {
      ...c,
      source: this.normalizeContactSource(c),
      ticketNumber: this.deriveLegacyTicketNumber(c),
      ticketStatus: this.normalizeTicketStatus(c),
      priority: c.priority === 'Urgent' ? 'Urgent' : 'Normal',
      replies: Array.isArray(c.replies) ? c.replies : []
    };
  }

  getContacts() {
    return [...this.data.contacts]
      .map(c => this.hydrateContactTicket(c))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  getContactByTicketNumber(rawTicketNumber: string): ContactMessage | null {
    const clean = (rawTicketNumber || '').trim().replace(/^#/, '').toUpperCase();
    if (!clean) return null;
    const match = this.data.contacts.find(c => {
      const hydrated = this.hydrateContactTicket(c);
      return (
        hydrated.ticketNumber?.toUpperCase() === clean ||
        c.id.toUpperCase() === clean
      );
    });
    return match ? this.hydrateContactTicket(match) : null;
  }

  createContact(
    contact: Omit<ContactMessage, 'id' | 'status' | 'createdAt' | 'ticketNumber' | 'ticketStatus' | 'replies'> & {
      priority?: 'Normal' | 'Urgent';
    }
  ) {
    const normalizedSource = this.normalizeContactSource(contact);
    const nowIso = new Date().toISOString();
    const ticketNumber = this.generateUniqueTicketNumber();
    const newMsg: ContactMessage = {
      ...contact,
      source: normalizedSource,
      id: `cnt_${Date.now()}`,
      ticketNumber,
      status: 'Unread',
      ticketStatus: 'Open',
      priority: contact.priority === 'Urgent' ? 'Urgent' : 'Normal',
      replies: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    this.data.contacts.unshift(newMsg);
    this.save();
    mongoUpsert('contacts', newMsg.id, newMsg).catch(() => {});
    return newMsg;
  }

  updateContactStatus(idOrTicket: string, rawStatus: ContactMessage['status'] | TicketStatus) {
    const clean = (idOrTicket || '').trim();
    const msg = this.data.contacts.find(
      c => c.id === clean || this.deriveLegacyTicketNumber(c) === clean.toUpperCase()
    );
    if (!msg) return null;

    const nowIso = new Date().toISOString();
    let mappedTicketStatus: TicketStatus = 'Open';
    let mappedLegacyStatus: ContactMessage['status'] = 'Unread';

    if (rawStatus === 'Resolved' || rawStatus === 'Replied') {
      mappedTicketStatus = 'Resolved';
      mappedLegacyStatus = 'Replied';
      msg.resolvedAt = nowIso;
    } else if (rawStatus === 'In Review' || rawStatus === 'Read') {
      mappedTicketStatus = 'In Review';
      mappedLegacyStatus = 'Read';
      msg.resolvedAt = undefined;
    } else {
      mappedTicketStatus = 'Open';
      mappedLegacyStatus = 'Unread';
      msg.resolvedAt = undefined;
    }

    if (!msg.ticketNumber) {
      msg.ticketNumber = this.deriveLegacyTicketNumber(msg);
    }
    msg.ticketStatus = mappedTicketStatus;
    msg.status = mappedLegacyStatus;
    msg.updatedAt = nowIso;

    this.save();
    mongoUpsert('contacts', msg.id, msg).catch(() => {});
    return this.hydrateContactTicket(msg);
  }

  addTicketReply(
    idOrTicket: string,
    payload: { senderRole: 'visitor' | 'admin'; senderName: string; message: string },
    nextStatus?: TicketStatus
  ): { ticket: ContactMessage; reply: SupportTicketReply } | null {
    const clean = (idOrTicket || '').trim().replace(/^#/, '');
    const msg = this.data.contacts.find(
      c =>
        c.id === clean ||
        this.deriveLegacyTicketNumber(c).toUpperCase() === clean.toUpperCase()
    );
    if (!msg) return null;

    const nowIso = new Date().toISOString();
    if (!msg.ticketNumber) {
      msg.ticketNumber = this.deriveLegacyTicketNumber(msg);
    }
    if (!Array.isArray(msg.replies)) {
      msg.replies = [];
    }

    const reply: SupportTicketReply = {
      id: `trep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole: payload.senderRole,
      senderName: payload.senderName.trim() || (payload.senderRole === 'admin' ? 'Council Secretariat' : msg.name),
      message: payload.message.trim(),
      createdAt: nowIso
    };

    msg.replies.push(reply);
    msg.updatedAt = nowIso;

    const currentTicketStatus = this.normalizeTicketStatus(msg);
    if (payload.senderRole === 'admin') {
      msg.assignedTo = reply.senderName;
      const targetStatus: TicketStatus =
        nextStatus || (currentTicketStatus === 'Open' ? 'In Review' : currentTicketStatus);
      msg.ticketStatus = targetStatus;
      msg.status = targetStatus === 'Resolved' ? 'Replied' : 'Read';
      if (targetStatus === 'Resolved') {
        msg.resolvedAt = nowIso;
      } else {
        msg.resolvedAt = undefined;
      }
    } else {
      // Visitor follow-up reopens a Resolved ticket so admins see it cleanly in queue
      if (currentTicketStatus === 'Resolved') {
        msg.ticketStatus = 'Open';
        msg.status = 'Unread';
        msg.resolvedAt = undefined;
      }
    }

    this.save();
    mongoUpsert('contacts', msg.id, msg).catch(() => {});
    return { ticket: this.hydrateContactTicket(msg), reply };
  }

  deleteContact(id: string) {
    this.data.contacts = this.data.contacts.filter(c => c.id !== id);
    this.save();
    mongoDelete('contacts', id).catch(() => {});
  }

  // --- AI Support Widget 7-Day Conversation Memory & Admin Logs ---
  purgeExpiredSupportConversations(): number {
    this.ensureMeetingArrays();
    const retentionMs = 7 * 24 * 60 * 60 * 1000;
    const cutoffMs = Date.now() - retentionMs;
    const prevList = this.data.supportConversations || [];
    if (prevList.length === 0) return 0;

    let changed = false;
    let deletedCount = 0;
    const surviving: SupportConversation[] = [];

    for (const conv of prevList) {
      const recentMsgs = (conv.messages || []).filter(m => {
        const t = new Date(m.timestamp).getTime();
        return !Number.isNaN(t) && t >= cutoffMs;
      });
      const updatedMs = new Date(conv.updatedAt || conv.createdAt).getTime();

      if (recentMsgs.length === 0 || Number.isNaN(updatedMs) || updatedMs < cutoffMs) {
        changed = true;
        deletedCount++;
        mongoDelete('supportConversations', conv.id).catch(() => {});
        continue;
      }

      if (recentMsgs.length !== (conv.messages || []).length) {
        changed = true;
        const latestTs = recentMsgs[recentMsgs.length - 1]?.timestamp || conv.updatedAt;
        const updatedConv: SupportConversation = {
          ...conv,
          messages: recentMsgs,
          updatedAt: latestTs,
          expiresAt: new Date(new Date(latestTs).getTime() + retentionMs).toISOString()
        };
        surviving.push(updatedConv);
        mongoUpsert('supportConversations', updatedConv.id, updatedConv).catch(() => {});
      } else {
        surviving.push(conv);
      }
    }

    if (changed) {
      this.data.supportConversations = surviving;
      this.save();
    }
    return deletedCount;
  }

  getSupportConversations(search?: string): SupportConversation[] {
    this.purgeExpiredSupportConversations();
    let list = [...(this.data.supportConversations || [])];
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        c =>
          (c.visitorName || '').toLowerCase().includes(q) ||
          (c.visitorEmail || '').toLowerCase().includes(q) ||
          (c.visitorWhatsapp || '').toLowerCase().includes(q) ||
          c.sessionId.toLowerCase().includes(q) ||
          (c.messages || []).some(m => m.text.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  getSupportConversationBySession(sessionId: string): SupportConversation | null {
    this.purgeExpiredSupportConversations();
    return (this.data.supportConversations || []).find(c => c.sessionId === sessionId) || null;
  }

  getSupportConversationById(id: string): SupportConversation | null {
    this.purgeExpiredSupportConversations();
    return (this.data.supportConversations || []).find(c => c.id === id) || null;
  }

  appendSupportExchange(params: {
    sessionId: string;
    userText: string;
    assistantText: string;
    visitorName?: string;
    visitorEmail?: string;
    visitorWhatsapp?: string;
    escalatedToHuman?: boolean;
    linkedContactId?: string;
  }): SupportConversation {
    this.purgeExpiredSupportConversations();
    const now = Date.now();
    const retentionMs = 7 * 24 * 60 * 60 * 1000;
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const userMsg: SupportChatMessage = {
      id: `msg_u_${now}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: params.userText,
      timestamp: nowIso
    };

    const assistantMsg: SupportChatMessage = {
      id: `msg_a_${now + 1}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      text: params.assistantText,
      timestamp: new Date(now + 1).toISOString(),
      escalatedTicketId: params.linkedContactId
    };

    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.sessionId === params.sessionId);

    if (idx !== -1) {
      const existing = list[idx];
      const updatedMsgs = [...existing.messages, userMsg, assistantMsg].slice(-100);
      const updated: SupportConversation = {
        ...existing,
        visitorName: params.visitorName || existing.visitorName,
        visitorEmail: params.visitorEmail || existing.visitorEmail,
        visitorWhatsapp: params.visitorWhatsapp || existing.visitorWhatsapp,
        escalatedToHuman: Boolean(params.escalatedToHuman || existing.escalatedToHuman),
        linkedContactId: params.linkedContactId || existing.linkedContactId,
        messages: updatedMsgs,
        updatedAt: nowIso,
        expiresAt
      };
      list[idx] = updated;
      this.save();
      mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
      return updated;
    }

    const created: SupportConversation = {
      id: `conv_${now}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: params.sessionId,
      visitorName: params.visitorName,
      visitorEmail: params.visitorEmail,
      visitorWhatsapp: params.visitorWhatsapp,
      escalatedToHuman: Boolean(params.escalatedToHuman),
      linkedContactId: params.linkedContactId,
      messages: [userMsg, assistantMsg],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt
    };

    list.unshift(created);
    if (list.length > 500) {
      const dropped = list.pop();
      if (dropped) mongoDelete('supportConversations', dropped.id).catch(() => {});
    }
    this.save();
    mongoUpsert('supportConversations', created.id, created).catch(() => {});
    return created;
  }

  // --- Live Human Support Chat Methods ---
  requestHumanSupportHandoff(params: {
    sessionId: string;
    visitorName?: string;
    visitorEmail?: string;
    visitorWhatsapp?: string;
    initialMessage?: string;
  }): { conversation: SupportConversation; message: SupportChatMessage | null } {
    this.purgeExpiredSupportConversations();
    this.ensureMeetingArrays();
    const now = Date.now();
    const retentionMs = 7 * 24 * 60 * 60 * 1000;
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.sessionId === params.sessionId);

    const newMessages: SupportChatMessage[] = [];
    let visitorMsg: SupportChatMessage | null = null;
    if (params.initialMessage && params.initialMessage.trim()) {
      visitorMsg = {
        id: `msg_u_${now}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: params.initialMessage.trim(),
        senderName: params.visitorName?.trim() || 'Website Visitor',
        timestamp: nowIso
      };
      newMessages.push(visitorMsg);
    }

    const systemNotice: SupportChatMessage = {
      id: `msg_sys_${now + 1}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'agent',
      senderName: 'NexGen Support Desk',
      text: 'You are now connected to Live Human Support. A Secretariat coordinator has been notified and will reply here in real time.',
      timestamp: new Date(now + 1).toISOString()
    };
    newMessages.push(systemNotice);

    if (idx !== -1) {
      const existing = list[idx];
      const updated: SupportConversation = {
        ...existing,
        visitorName: params.visitorName?.trim() || existing.visitorName,
        visitorEmail: params.visitorEmail?.trim() || existing.visitorEmail,
        visitorWhatsapp: params.visitorWhatsapp?.trim() || existing.visitorWhatsapp,
        mode: 'human',
        status: 'open',
        humanRequestedAt: nowIso,
        escalatedToHuman: true,
        assignedAgentName: undefined,
        unreadByAgent: (existing.unreadByAgent || 0) + 1,
        messages: [...(existing.messages || []), ...newMessages].slice(-150),
        updatedAt: nowIso,
        expiresAt
      };
      list[idx] = updated;
      this.save();
      mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
      return { conversation: updated, message: visitorMsg || systemNotice };
    }

    const created: SupportConversation = {
      id: `conv_${now}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: params.sessionId,
      visitorName: params.visitorName?.trim() || 'Website Visitor',
      visitorEmail: params.visitorEmail?.trim(),
      visitorWhatsapp: params.visitorWhatsapp?.trim(),
      mode: 'human',
      status: 'open',
      humanRequestedAt: nowIso,
      assignedAgentName: undefined,
      unreadByAgent: 1,
      escalatedToHuman: true,
      messages: newMessages,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt
    };

    list.unshift(created);
    if (list.length > 500) {
      const dropped = list.pop();
      if (dropped) mongoDelete('supportConversations', dropped.id).catch(() => {});
    }
    this.save();
    mongoUpsert('supportConversations', created.id, created).catch(() => {});
    return { conversation: created, message: visitorMsg || systemNotice };
  }

  addVisitorLiveMessage(params: {
    sessionId: string;
    text: string;
    visitorName?: string;
    visitorEmail?: string;
    visitorWhatsapp?: string;
  }): { conversation: SupportConversation; message: SupportChatMessage } {
    this.purgeExpiredSupportConversations();
    this.ensureMeetingArrays();
    const now = Date.now();
    const retentionMs = 7 * 24 * 60 * 60 * 1000;
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.sessionId === params.sessionId);

    const visitorMsg: SupportChatMessage = {
      id: `msg_u_${now}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: params.text.trim(),
      senderName: params.visitorName?.trim() || (idx !== -1 ? list[idx].visitorName : undefined) || 'Website Visitor',
      timestamp: nowIso
    };

    if (idx !== -1) {
      const existing = list[idx];
      const updated: SupportConversation = {
        ...existing,
        visitorName: params.visitorName?.trim() || existing.visitorName,
        visitorEmail: params.visitorEmail?.trim() || existing.visitorEmail,
        visitorWhatsapp: params.visitorWhatsapp?.trim() || existing.visitorWhatsapp,
        mode: 'human',
        status: 'open',
        humanRequestedAt: existing.humanRequestedAt || nowIso,
        escalatedToHuman: true,
        unreadByAgent: (existing.unreadByAgent || 0) + 1,
        messages: [...(existing.messages || []), visitorMsg].slice(-150),
        updatedAt: nowIso,
        expiresAt
      };
      list[idx] = updated;
      this.save();
      mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
      return { conversation: updated, message: visitorMsg };
    }

    const created: SupportConversation = {
      id: `conv_${now}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: params.sessionId,
      visitorName: params.visitorName?.trim() || 'Website Visitor',
      visitorEmail: params.visitorEmail?.trim(),
      visitorWhatsapp: params.visitorWhatsapp?.trim(),
      mode: 'human',
      status: 'open',
      humanRequestedAt: nowIso,
      unreadByAgent: 1,
      escalatedToHuman: true,
      messages: [visitorMsg],
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt
    };

    list.unshift(created);
    if (list.length > 500) {
      const dropped = list.pop();
      if (dropped) mongoDelete('supportConversations', dropped.id).catch(() => {});
    }
    this.save();
    mongoUpsert('supportConversations', created.id, created).catch(() => {});
    return { conversation: created, message: visitorMsg };
  }

  addAgentLiveReply(params: {
    conversationId: string;
    text: string;
    agentName: string;
  }): { conversation: SupportConversation; message: SupportChatMessage } | null {
    this.purgeExpiredSupportConversations();
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.id === params.conversationId || c.sessionId === params.conversationId);
    if (idx === -1) return null;

    const existing = list[idx];
    const now = Date.now();
    const retentionMs = 7 * 24 * 60 * 60 * 1000;
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const agentMsg: SupportChatMessage = {
      id: `msg_agent_${now}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'agent',
      text: params.text.trim(),
      senderName: params.agentName || 'Council Coordinator',
      timestamp: nowIso
    };

    const updated: SupportConversation = {
      ...existing,
      mode: 'human',
      status: 'open',
      escalatedToHuman: true,
      assignedAgentName: existing.assignedAgentName || params.agentName || 'Council Coordinator',
      unreadByAgent: 0,
      messages: [...(existing.messages || []), agentMsg].slice(-150),
      updatedAt: nowIso,
      expiresAt
    };

    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return { conversation: updated, message: agentMsg };
  }

  markSupportConversationRead(conversationId: string): SupportConversation | null {
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.id === conversationId || c.sessionId === conversationId);
    if (idx === -1) return null;
    const existing = list[idx];
    const nowIso = new Date().toISOString();
    let changed = false;
    const updatedMessages = (existing.messages || []).map(m => {
      if (m.role === 'agent' && !m.isRead) {
        changed = true;
        return { ...m, isRead: true, readAt: nowIso };
      }
      return m;
    });

    if ((existing.unreadByAgent || 0) === 0 && !changed) return existing;

    const updated: SupportConversation = {
      ...existing,
      unreadByAgent: 0,
      messages: updatedMessages
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return updated;
  }

  assignSupportConversation(conversationId: string, agentName: string): SupportConversation | null {
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.id === conversationId || c.sessionId === conversationId);
    if (idx === -1) return null;
    const existing = list[idx];
    const updated: SupportConversation = {
      ...existing,
      assignedAgentName: agentName.trim() || undefined,
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return updated;
  }

  updateSupportConversationStatus(
    conversationId: string,
    status: 'open' | 'resolved',
    mode?: 'ai' | 'human'
  ): SupportConversation | null {
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.id === conversationId || c.sessionId === conversationId);
    if (idx === -1) return null;
    const updated: SupportConversation = {
      ...list[idx],
      status,
      ...(mode ? { mode } : {}),
      unreadByAgent: status === 'resolved' ? 0 : list[idx].unreadByAgent,
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return updated;
  }

  rateSupportConversation(sessionId: string, rating: number, feedback?: string): SupportConversation | null {
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.sessionId === sessionId || c.id === sessionId);
    if (idx === -1) return null;
    const existing = list[idx];
    const updated: SupportConversation = {
      ...existing,
      satisfactionRating: Math.max(1, Math.min(5, rating)),
      satisfactionFeedback: feedback?.trim() || undefined,
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return updated;
  }

  switchSupportConversationMode(sessionId: string, mode: 'ai' | 'human'): SupportConversation | null {
    this.ensureMeetingArrays();
    const list = this.data.supportConversations!;
    const idx = list.findIndex(c => c.sessionId === sessionId);
    if (idx === -1) return null;
    const updated: SupportConversation = {
      ...list[idx],
      mode,
      status: 'open',
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('supportConversations', updated.id, updated).catch(() => {});
    return updated;
  }

  deleteSupportConversation(id: string): boolean {
    this.ensureMeetingArrays();
    const prevLen = this.data.supportConversations!.length;
    this.data.supportConversations = this.data.supportConversations!.filter(c => c.id !== id);
    if (this.data.supportConversations!.length < prevLen) {
      this.save();
      mongoDelete('supportConversations', id).catch(() => {});
      return true;
    }
    return false;
  }

  // --- Settings ---
  getSettings() {
    const siteUrl = this.data.settings?.siteUrl || process.env.SITE_URL || 'https://nexgencouncil.bond';
    return { ...defaultSettings, siteUrl, ...this.data.settings };
  }

  updateSettings(updates: Partial<WebsiteSettings>) {
    const cleanUpdates: Record<string, any> = {};
    const raw = (updates && typeof updates === 'object') ? updates as Record<string, any> : {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      cleanUpdates[k] = v;
    }

    if (cleanUpdates.socialLinks && typeof cleanUpdates.socialLinks === 'object') {
      const sanitizedLinks: Record<string, string> = { ...(this.data.settings?.socialLinks || {}) };
      for (const platform of ['facebook', 'instagram', 'linkedin', 'twitter', 'youtube']) {
        if (typeof cleanUpdates.socialLinks[platform] === 'string') {
          const val = cleanUpdates.socialLinks[platform].trim();
          if (!val) {
            sanitizedLinks[platform] = '';
          } else if (/^https?:\/\//i.test(val)) {
            sanitizedLinks[platform] = val;
          }
        }
      }
      cleanUpdates.socialLinks = sanitizedLinks;
    }

    if (cleanUpdates.socialLinksVisibility && typeof cleanUpdates.socialLinksVisibility === 'object') {
      const vis: Record<string, boolean> = { ...(this.data.settings?.socialLinksVisibility || {}) };
      for (const platform of ['facebook', 'instagram', 'linkedin', 'twitter', 'youtube']) {
        if (typeof cleanUpdates.socialLinksVisibility[platform] === 'boolean') {
          vis[platform] = cleanUpdates.socialLinksVisibility[platform];
        }
      }
      cleanUpdates.socialLinksVisibility = vis;
    }
    if (typeof cleanUpdates.siteUrl === 'string') {
      const s = cleanUpdates.siteUrl.trim();
      if (!s || /^https?:\/\//i.test(s)) {
        cleanUpdates.siteUrl = s;
      } else {
        delete cleanUpdates.siteUrl;
      }
    }
    if (typeof cleanUpdates.emailLogoUrl === 'string') {
      const l = cleanUpdates.emailLogoUrl.trim();
      if (!l || /^(\/|https?:\/\/)/i.test(l)) {
        cleanUpdates.emailLogoUrl = l;
      } else {
        delete cleanUpdates.emailLogoUrl;
      }
    }
    if (cleanUpdates.showSocialLinks !== undefined) {
      cleanUpdates.showSocialLinks = Boolean(cleanUpdates.showSocialLinks);
    }
    if (cleanUpdates.membershipPortalEnabled !== undefined) {
      cleanUpdates.membershipPortalEnabled = Boolean(cleanUpdates.membershipPortalEnabled);
    }
    if (typeof cleanUpdates.newsSeoTitle === 'string') {
      cleanUpdates.newsSeoTitle = cleanUpdates.newsSeoTitle.trim().slice(0, 120);
    }
    if (typeof cleanUpdates.newsSeoDescription === 'string') {
      cleanUpdates.newsSeoDescription = cleanUpdates.newsSeoDescription.trim().slice(0, 320);
    }
    if (cleanUpdates.newsSeoKeywords !== undefined) {
      cleanUpdates.newsSeoKeywords = this.sanitizeKeywordList(cleanUpdates.newsSeoKeywords, 35);
    }

    this.data.settings = { ...defaultSettings, ...this.data.settings, ...cleanUpdates };
    this.save();
    mongoUpsert('settings', 'global_settings', this.data.settings).catch(() => {});
    return this.getSettings();
  }

  // --- Activity Logs ---
  logActivity(log: Omit<ActivityLog, 'id' | 'timestamp'>) {
    const item: ActivityLog = {
      ...log,
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: new Date().toISOString()
    };
    this.data.activityLogs.unshift(item);
    if (this.data.activityLogs.length > 2000) {
      this.data.activityLogs.pop();
    }
    this.save();
    mongoUpsert('activityLogs', item.id, item).catch(() => {});
    return item;
  }

  getActivityLogs(limit = 50) {
    return this.data.activityLogs.slice(0, limit);
  }

  queryActivityLogs(options: {
    user?: string;
    action?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const cleanUser = typeof options.user === 'string' ? options.user.trim() : '';
    const cleanAction = typeof options.action === 'string' ? options.action.trim() : '';
    const cleanSearch = typeof options.search === 'string' ? options.search.trim().toLowerCase() : '';

    const parseBound = (raw: string | undefined, endOfDay: boolean): number | null => {
      if (!raw || typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? `${trimmed}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
        : trimmed;
      const ms = new Date(iso).getTime();
      return Number.isNaN(ms) ? null : ms;
    };

    const fromMs = parseBound(options.fromDate, false);
    const toMs = parseBound(options.toDate, true);

    const all = this.data.activityLogs;
    const actionSet = new Set<string>();
    const userMap = new Map<string, { userId: string; userName: string; userRole: string }>();

    for (const l of all) {
      if (l.action) actionSet.add(l.action);
      const uid = String(l.userId || '').trim();
      const uname = String(l.userName || '').trim();
      if (uid || uname) {
        const key = `${uid}::${uname.toLowerCase()}`;
        if (!userMap.has(key)) {
          userMap.set(key, {
            userId: uid || uname,
            userName: uname || uid,
            userRole: String(l.userRole || '').trim()
          });
        }
      }
    }

    const filtered = all.filter(l => {
      if (cleanUser && cleanUser.toUpperCase() !== 'ALL') {
        const matchId = String(l.userId || '').trim() === cleanUser;
        const matchName = String(l.userName || '').trim().toLowerCase() === cleanUser.toLowerCase();
        if (!matchId && !matchName) return false;
      }
      if (cleanAction && cleanAction.toUpperCase() !== 'ALL') {
        if (String(l.action || '').trim() !== cleanAction) return false;
      }
      if (fromMs !== null || toMs !== null) {
        const tsMs = new Date(l.timestamp).getTime();
        if (Number.isNaN(tsMs)) return false;
        if (fromMs !== null && tsMs < fromMs) return false;
        if (toMs !== null && tsMs > toMs) return false;
      }
      if (cleanSearch) {
        const haystack = [
          l.userName,
          l.userRole,
          l.userId,
          l.action,
          l.entityType,
          l.entityId,
          l.details,
          l.ipAddress
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(cleanSearch)) return false;
      }
      return true;
    });

    const limit = Math.min(5000, Math.max(1, Number(options.limit || 100)));
    const page = Math.max(1, Number(options.page || 1));
    const start = (page - 1) * limit;
    const logs = filtered.slice(start, start + limit);
    const total = filtered.length;

    return {
      logs,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      facets: {
        users: Array.from(userMap.values()).sort((a, b) => a.userName.localeCompare(b.userName)),
        actions: Array.from(actionSet).sort((a, b) => a.localeCompare(b))
      }
    };
  }

  // --- Email Sender Config & Sent History ---
  getEmailSenderConfig() {
    const s = this.getSettings();
    return {
      senderName: (s.emailSenderName || 'NexGen Council').trim(),
      senderEmail: (s.emailSenderEmail || 'admin@nexgencouncil.bond').trim().toLowerCase(),
      replyTo: (s.emailReplyTo || '').trim(),
      logoUrl: (s.emailLogoUrl ?? 'https://i.postimg.cc/5yM8rqz0/logo-(1).png').trim()
    };
  }

  updateEmailSenderConfig(updates: {
    senderName?: string;
    senderEmail?: string;
    replyTo?: string;
    logoUrl?: string;
  }) {
    const current = this.getEmailSenderConfig();
    const senderName = updates.senderName !== undefined ? updates.senderName.trim() : current.senderName;
    const senderEmail = updates.senderEmail !== undefined ? updates.senderEmail.trim().toLowerCase() : current.senderEmail;
    const replyTo = updates.replyTo !== undefined ? updates.replyTo.trim() : current.replyTo;
    const logoUrl = updates.logoUrl !== undefined ? updates.logoUrl.trim() : current.logoUrl;

    this.updateSettings({
      emailSenderName: senderName || 'NexGen Council',
      emailSenderEmail: senderEmail || 'admin@nexgencouncil.bond',
      emailReplyTo: replyTo,
      emailLogoUrl: logoUrl
    });

    return this.getEmailSenderConfig();
  }

  getEmailLogs(limit = 200): EmailLog[] {
    this.ensureMeetingArrays();
    return [...(this.data.emailLogs || [])]
      .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())
      .slice(0, limit);
  }

  addEmailLog(entry: Omit<EmailLog, 'id' | 'sentAt'> & { sentAt?: string }): EmailLog {
    this.ensureMeetingArrays();
    const logItem: EmailLog = {
      ...entry,
      id: `eml_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sentAt: entry.sentAt || new Date().toISOString()
    };
    this.data.emailLogs!.unshift(logItem);
    if (this.data.emailLogs!.length > 500) {
      this.data.emailLogs!.pop();
    }
    this.save();
    mongoUpsert('emailLogs', logItem.id, logItem).catch(() => {});
    return logItem;
  }

  deleteEmailLog(id: string): boolean {
    this.ensureMeetingArrays();
    const prevLen = this.data.emailLogs!.length;
    this.data.emailLogs = this.data.emailLogs!.filter(e => e.id !== id);
    this.save();
    mongoDelete('emailLogs', id).catch(() => {});
    return this.data.emailLogs!.length < prevLen;
  }

  // --- Analytics & Stats ---
  getDashboardStats(): DashboardStats {
    this.ensureMeetingArrays();
    const apps = this.data.applications;
    const memApps = this.data.membershipApplications || [];
    const members = this.data.members || [];
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    const pending = apps.filter(a => a.status === 'Pending').length;
    const approved = apps.filter(a => a.status === 'Approved').length;
    const rejected = apps.filter(a => a.status === 'Rejected').length;
    const today = apps.filter(a => a.createdAt.startsWith(todayStr)).length;
    const pendingMemApps = memApps.filter(a => a.status === 'Pending').length;
    const approvedMemApps = memApps.filter(a => a.status === 'Approved').length;
    const activeMembers = members.filter(m => m.status === 'Active').length;

    // Monthly breakdown for the last 6 months
    const monthsMap = new Map<string, number>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toLocaleString('default', { month: 'short' });
      monthsMap.set(key, 0);
    }
    apps.forEach(a => {
      const d = new Date(a.createdAt);
      const key = d.toLocaleString('default', { month: 'short' });
      if (monthsMap.has(key)) {
        monthsMap.set(key, (monthsMap.get(key) || 0) + 1);
      }
    });

    const monthlyApplications = Array.from(monthsMap.entries()).map(([month, count]) => ({
      month,
      count
    }));

    // Interest distribution
    const interestCounts: Record<string, number> = {};
    apps.forEach(a => {
      (a.interestAreas || []).forEach(ia => {
        interestCounts[ia] = (interestCounts[ia] || 0) + 1;
      });
    });

    const interestDistribution = Object.entries(interestCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      totalVolunteers: this.data.volunteers.length,
      totalApplications: apps.length,
      pendingApplications: pending,
      approvedApplications: approved,
      rejectedApplications: rejected,
      newApplicationsToday: today,
      totalMembershipApplications: memApps.length,
      pendingMembershipApplications: pendingMemApps,
      approvedMembershipApplications: approvedMemApps,
      totalMembers: members.length,
      activeMembers,
      totalPrograms: this.data.programs.length,
      totalEvents: this.data.events.length,
      totalNewsPosts: this.data.news.length,
      totalInquiries: this.data.contacts.length,
      unreadInquiries: this.data.contacts.filter(
        c => this.normalizeTicketStatus(c) === 'Open' || c.status === 'Unread'
      ).length,
      totalDonations: (this.data.donations || []).length,
      pendingDonations: (this.data.donations || []).filter(d => d.status === 'Pending Verification').length,
      totalVerifiedDonationsAmount: (this.data.donations || [])
        .filter(d => d.status === 'Verified' || d.status === 'Receipt Sent')
        .reduce((acc, d) => acc + (Number(d.amountPkr) || 0), 0),
      totalPayments: (this.data.payments || []).filter(p => p.status !== 'Awaiting Payment').length,
      pendingPayments: (this.data.payments || []).filter(p => p.status === 'Pending Verification').length,
      totalVerifiedPaymentsAmount: (this.data.payments || [])
        .filter(p => p.status === 'Verified')
        .reduce((acc, p) => acc + (Number(p.amountPkr) || 0), 0),
      totalPaymentAlerts: (this.data.paymentAlerts || []).length,
      totalEventRegistrations: (this.data.eventRegistrations || []).filter(r => r.status !== 'Cancelled').length,
      totalDrafts:
        this.data.events.filter(e => e.status === 'Draft').length +
        this.data.news.filter(n => n.status === 'Draft').length +
        this.data.programs.filter(p => p.status === 'Draft').length +
        this.data.team.filter(t => t.active === false).length +
        (this.data.faqs || []).filter(f => f.active === false).length,
      recentActivity: this.data.activityLogs.slice(0, 8),
      monthlyApplications,
      interestDistribution
    };
  }

  getAnalyticsOrgContext() {
    this.ensureMeetingArrays();
    const apps = this.data.applications || [];
    const vols = this.data.volunteers || [];
    const contacts = this.data.contacts || [];
    const meetings = this.data.meetings || [];
    const emailLogs = this.data.emailLogs || [];
    const nowMs = Date.now();
    const oneDayAgoMs = nowMs - 24 * 60 * 60 * 1000;

    const pendingApplications = apps.filter(a => a.status === 'Pending').length;
    const underReviewApplications = apps.filter(a => a.status === 'Under Review').length;
    const approvedApplications = apps.filter(a => a.status === 'Approved').length;
    const rejectedApplications = apps.filter(a => a.status === 'Rejected').length;

    const activeVolunteers = vols.filter(v => v.status === 'Active').length;
    const unreadInquiries = contacts.filter(
      c => this.normalizeTicketStatus(c) === 'Open' || c.status === 'Unread'
    ).length;
    const widgetInquiries = contacts.filter(c => c.source === 'Support Widget').length;
    const contactPageInquiries = contacts.filter(c => c.source !== 'Support Widget').length;

    const liveMeetings = meetings.filter(m => m.status === 'Active').length;
    const recentEmailLogs24h = emailLogs.filter(e => {
      const t = new Date(e.sentAt).getTime();
      return !Number.isNaN(t) && t >= oneDayAgoMs;
    }).length;

    const interestCounts: Record<string, number> = {};
    const cityCounts: Record<string, number> = {};
    apps.forEach(a => {
      (a.interestAreas || []).forEach(ia => {
        if (ia) interestCounts[ia] = (interestCounts[ia] || 0) + 1;
      });
      const rawCity = (a.city || '').trim();
      if (rawCity) {
        const normalizedCity = rawCity.charAt(0).toUpperCase() + rawCity.slice(1);
        cityCounts[normalizedCity] = (cityCounts[normalizedCity] || 0) + 1;
      }
    });

    vols.forEach(v => {
      const rawCity = (v.city || '').trim();
      if (rawCity && apps.length === 0) {
        const normalizedCity = rawCity.charAt(0).toUpperCase() + rawCity.slice(1);
        cityCounts[normalizedCity] = (cityCounts[normalizedCity] || 0) + 1;
      }
    });

    return {
      totalApplications: apps.length,
      pendingApplications,
      underReviewApplications,
      approvedApplications,
      rejectedApplications,
      totalVolunteers: vols.length,
      activeVolunteers,
      totalInquiries: contacts.length,
      unreadInquiries,
      widgetInquiries,
      contactPageInquiries,
      totalPrograms: (this.data.programs || []).length,
      totalEvents: (this.data.events || []).length,
      totalNews: (this.data.news || []).length,
      totalMeetings: meetings.length,
      liveMeetings,
      totalEmailsSent: emailLogs.length,
      recentEmailLogs24h,
      interestDistribution: Object.entries(interestCounts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
      cityDistribution: Object.entries(cityCounts)
        .map(([city, count]) => ({ city, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6)
    };
  }

  // ----------------------------------------------------
  // SELF-HOSTED JITSI MEETINGS ENGINE
  // ----------------------------------------------------

  getMeetings(statusFilter?: string, search?: string): Meeting[] {
    this.ensureMeetingArrays();
    let list = [...(this.data.meetings || [])];

    if (statusFilter && statusFilter !== 'All') {
      list = list.filter(m => m.status === statusFilter);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(m =>
        m.title.toLowerCase().includes(q) ||
        m.meetingCode.toLowerCase().includes(q) ||
        m.hostName.toLowerCase().includes(q) ||
        (m.description && m.description.toLowerCase().includes(q))
      );
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  getMeetingById(id: string): Meeting | null {
    this.ensureMeetingArrays();
    return this.data.meetings?.find(m => m.id === id || m.meetingCode === id || m.roomName === id) || null;
  }

  getMeetingByCode(code: string): Meeting | null {
    this.ensureMeetingArrays();
    const clean = code.trim().toLowerCase();
    return this.data.meetings?.find(m => m.meetingCode.toLowerCase() === clean || m.roomName.toLowerCase() === clean || m.id === clean) || null;
  }

  createMeeting(meetingData: {
    title: string;
    roomSlug?: string;
    description?: string;
    hostId: string;
    hostName: string;
    scheduledStart?: string;
    scheduledEnd?: string;
    password?: string;
    waitingRoomEnabled?: boolean;
    screenShareEnabled?: boolean;
    startWithAudioMuted?: boolean;
    startWithVideoMuted?: boolean;
    maxParticipants?: number;
    status?: Meeting['status'];
    linkWithEvent?: boolean;
    linkedEventId?: string;
    linkedEventTitle?: string;
    requireEventRegistration?: boolean;
    minAttendanceMinutes?: number;
    autoIssueCertificateOnAttendance?: boolean;
  }): Meeting {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();

    const sanitizeSlug = (val: string) =>
      val
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/(^-|-$)/g, '');

    let baseSlug = meetingData.roomSlug ? sanitizeSlug(meetingData.roomSlug) : '';
    if (!baseSlug) {
      const titlePart = sanitizeSlug(meetingData.title).slice(0, 28);
      const randSuffix = Math.random().toString(36).substring(2, 6);
      baseSlug = titlePart ? `${titlePart}-${randSuffix}` : `nex-${Math.random().toString(36).substring(2, 6)}-${randSuffix}`;
    }

    let meetingCode = baseSlug;
    let counter = 2;
    while (this.data.meetings?.some(m => m.meetingCode.toLowerCase() === meetingCode.toLowerCase())) {
      meetingCode = `${baseSlug}-${counter}`;
      counter++;
    }

    const roomName = `nexgencouncil-${meetingCode}`;

    let passwordHash: string | undefined = undefined;
    let hasPassword = false;
    if (meetingData.password && meetingData.password.trim()) {
      const hp = hashPassword(meetingData.password.trim());
      passwordHash = hp.hash + ':' + hp.salt;
      hasPassword = true;
    }

    const rawMax = Number(meetingData.maxParticipants);
    const maxParticipants = Number.isFinite(rawMax) && rawMax >= 2 ? Math.min(1000, Math.round(rawMax)) : 50;

    const isEventLinked = Boolean(meetingData.linkWithEvent && meetingData.linkedEventId);
    const linkedEvt = isEventLinked ? this.getEventBySlug(meetingData.linkedEventId!) : null;
    const rawMinMins = Number(meetingData.minAttendanceMinutes);
    const minAttendanceMinutes = Number.isFinite(rawMinMins)
      ? Math.max(0, Math.min(240, Math.round(rawMinMins)))
      : 5;

    const newMeeting: Meeting = {
      id: `mtg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      meetingCode,
      roomName,
      title: meetingData.title.trim(),
      description: meetingData.description?.trim() || '',
      hostId: meetingData.hostId,
      hostName: meetingData.hostName,
      scheduledStart: meetingData.scheduledStart || now,
      scheduledEnd: meetingData.scheduledEnd,
      status: meetingData.status || 'Scheduled',
      passwordHash,
      hasPassword,
      waitingRoomEnabled: meetingData.waitingRoomEnabled !== undefined ? meetingData.waitingRoomEnabled : false,
      screenShareEnabled: meetingData.screenShareEnabled !== undefined ? meetingData.screenShareEnabled : true,
      startWithAudioMuted: meetingData.startWithAudioMuted !== undefined ? meetingData.startWithAudioMuted : false,
      startWithVideoMuted: meetingData.startWithVideoMuted !== undefined ? meetingData.startWithVideoMuted : false,
      maxParticipants,
      isLocked: false,
      guestInviteKey: `gkey_${crypto.randomBytes(6).toString('hex')}`,
      ...(isEventLinked && linkedEvt
        ? {
            linkWithEvent: true,
            linkedEventId: linkedEvt.id,
            linkedEventTitle: linkedEvt.title,
            requireEventRegistration: meetingData.requireEventRegistration !== false,
            minAttendanceMinutes,
            autoIssueCertificateOnAttendance: meetingData.autoIssueCertificateOnAttendance !== false
          }
        : {
            linkWithEvent: false
          }),
      createdAt: now,
      updatedAt: now
    };

    this.data.meetings!.unshift(newMeeting);
    this.save();
    mongoUpsert('meetings', newMeeting.id, newMeeting).catch(() => {});
    return newMeeting;
  }

  updateMeeting(id: string, updates: Partial<Meeting> & { password?: string; regenerateGuestKey?: boolean }): Meeting | null {
    this.ensureMeetingArrays();
    const index = this.data.meetings!.findIndex(m => m.id === id || m.meetingCode === id);
    if (index === -1) return null;

    const current = this.data.meetings![index];
    let passwordHash = current.passwordHash;
    let hasPassword = current.hasPassword;

    if (updates.password !== undefined) {
      if (updates.password && updates.password.trim()) {
        const hp = hashPassword(updates.password.trim());
        passwordHash = hp.hash + ':' + hp.salt;
        hasPassword = true;
      } else {
        passwordHash = undefined;
        hasPassword = false;
      }
    }

    const nextGuestKey = updates.regenerateGuestKey
      ? `gkey_${crypto.randomBytes(6).toString('hex')}`
      : current.guestInviteKey || `gkey_${crypto.randomBytes(6).toString('hex')}`;

    const { password, regenerateGuestKey: _reg, maxParticipants: rawUpdateMax, ...restUpdates } = updates;
    let nextMaxParticipants = current.maxParticipants || 50;
    if (rawUpdateMax !== undefined) {
      const parsedMax = Number(rawUpdateMax);
      if (Number.isFinite(parsedMax)) {
        nextMaxParticipants = Math.max(2, Math.min(1000, Math.round(parsedMax)));
      }
    }

    const updated: Meeting = {
      ...current,
      ...restUpdates,
      maxParticipants: nextMaxParticipants,
      passwordHash,
      hasPassword,
      guestInviteKey: nextGuestKey,
      updatedAt: new Date().toISOString()
    };

    this.data.meetings![index] = updated;
    this.save();
    mongoUpsert('meetings', updated.id, updated).catch(() => {});
    return updated;
  }

  verifyMeetingPassword(meeting: Meeting, passwordAttempt: string): boolean {
    if (!meeting.hasPassword || !meeting.passwordHash) return true;
    const parts = meeting.passwordHash.split(':');
    if (parts.length !== 2) return false;
    return verifyPassword(passwordAttempt, parts[0], parts[1]);
  }

  deleteMeeting(id: string): boolean {
    this.ensureMeetingArrays();
    const initLen = this.data.meetings!.length;
    this.data.meetings = this.data.meetings!.filter(m => m.id !== id && m.meetingCode !== id);
    this.save();
    mongoDelete('meetings', id).catch(() => {});
    return this.data.meetings!.length < initLen;
  }

  // --- Meeting Participants ---
  getMeetingParticipants(meetingId: string): MeetingParticipant[] {
    this.ensureMeetingArrays();
    return (this.data.meetingParticipants || []).filter(p => p.meetingId === meetingId);
  }

  upsertMeetingParticipant(meetingId: string, participantData: {
    userId?: string;
    displayName: string;
    email?: string;
    role?: MeetingParticipant['role'];
    admissionStatus?: AdmissionStatus;
    connectionStatus?: MeetingParticipant['connectionStatus'];
    identity?: string;
    eventRegistrationId?: string;
    eventRegistrationCode?: string;
  }): MeetingParticipant {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();
    const cleanEmail = participantData.email ? participantData.email.trim().toLowerCase() : '';
    let participant = this.data.meetingParticipants!.find(
      p =>
        p.meetingId === meetingId &&
        ((participantData.userId && p.userId === participantData.userId) ||
          (participantData.eventRegistrationId &&
            p.eventRegistrationId === participantData.eventRegistrationId) ||
          (cleanEmail && p.email && p.email.toLowerCase() === cleanEmail) ||
          (participantData.identity && p.identity === participantData.identity))
    );

    if (participant) {
      const wasDisconnected = participant.connectionStatus === 'disconnected';
      if (participantData.displayName) participant.displayName = participantData.displayName;
      if (cleanEmail) participant.email = cleanEmail;
      if (participantData.admissionStatus) participant.admissionStatus = participantData.admissionStatus;
      if (participantData.connectionStatus) participant.connectionStatus = participantData.connectionStatus;
      if (participantData.role) participant.role = participantData.role;
      if (participantData.identity) participant.identity = participantData.identity;
      if (participantData.eventRegistrationId) {
        participant.eventRegistrationId = participantData.eventRegistrationId;
      }
      if (participantData.eventRegistrationCode) {
        participant.eventRegistrationCode = participantData.eventRegistrationCode;
      }
      if (wasDisconnected && participantData.connectionStatus === 'connected') {
        participant.joinedAt = now;
        participant.leftAt = undefined;
      } else {
        participant.joinedAt = participant.joinedAt || now;
      }
    } else {
      participant = {
        id: `mpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        meetingId,
        userId: participantData.userId,
        displayName: participantData.displayName,
        email: cleanEmail || undefined,
        role: participantData.role || 'participant',
        joinedAt: now,
        admissionStatus: participantData.admissionStatus || 'waiting',
        connectionStatus: participantData.connectionStatus || 'waiting',
        identity: participantData.identity || `user_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        eventRegistrationId: participantData.eventRegistrationId,
        eventRegistrationCode: participantData.eventRegistrationCode,
        accumulatedSeconds: 0
      };
      this.data.meetingParticipants!.push(participant);
    }

    this.save();
    mongoUpsert('meeting_participants', participant.id, participant).catch(() => {});
    return participant;
  }

  updateParticipantAdmission(meetingId: string, participantId: string, status: AdmissionStatus): MeetingParticipant | null {
    this.ensureMeetingArrays();
    const matches = this.data.meetingParticipants!.filter(
      item =>
        item.meetingId === meetingId &&
        (item.id === participantId ||
          (item.userId && item.userId === participantId) ||
          item.identity === participantId)
    );
    if (matches.length === 0) return null;

    const now = new Date().toISOString();
    const nowMs = Date.now();
    for (const p of matches) {
      const wasConnectedAdmitted =
        p.admissionStatus === 'admitted' && p.connectionStatus === 'connected';
      if (wasConnectedAdmitted && (status === 'rejected' || status === 'waiting') && p.joinedAt) {
        const joinedMs = new Date(p.joinedAt).getTime();
        if (!Number.isNaN(joinedMs)) {
          const stint = Math.max(0, Math.min(86400, Math.round((nowMs - joinedMs) / 1000)));
          p.accumulatedSeconds = (p.accumulatedSeconds || 0) + stint;
        }
      }
      p.admissionStatus = status;
      p.connectionStatus =
        status === 'admitted' ? 'connected' : status === 'waiting' ? 'waiting' : 'disconnected';
      if (status === 'rejected') {
        p.leftAt = now;
      } else if (status === 'admitted') {
        p.joinedAt = now;
        p.leftAt = undefined;
      }
      mongoUpsert('meeting_participants', p.id, p).catch(() => {});
    }
    this.save();
    return matches[matches.length - 1];
  }

  updateParticipantRole(
    meetingId: string,
    participantIdOrIdentity: string,
    role: MeetingParticipant['role']
  ): MeetingParticipant | null {
    this.ensureMeetingArrays();
    const p = this.data.meetingParticipants!.find(
      item =>
        item.meetingId === meetingId &&
        (item.id === participantIdOrIdentity ||
          item.userId === participantIdOrIdentity ||
          item.identity === participantIdOrIdentity)
    );
    if (!p) return null;

    p.role = role;
    this.save();
    mongoUpsert('meeting_participants', p.id, p).catch(() => {});
    return p;
  }

  markParticipantLeft(meetingId: string, participantIdOrIdentity: string): MeetingParticipant | null {
    this.ensureMeetingArrays();
    if (!participantIdOrIdentity) return null;
    const now = new Date().toISOString();
    const nowMs = Date.now();
    const matches = this.data.meetingParticipants!.filter(
      item =>
        item.meetingId === meetingId &&
        item.connectionStatus !== 'disconnected' &&
        (item.id === participantIdOrIdentity ||
          (item.userId && item.userId === participantIdOrIdentity) ||
          item.identity === participantIdOrIdentity)
    );
    if (matches.length === 0) return null;

    for (const p of matches) {
      if (p.admissionStatus === 'admitted' && p.connectionStatus === 'connected' && p.joinedAt) {
        const joinedMs = new Date(p.joinedAt).getTime();
        if (!Number.isNaN(joinedMs)) {
          const stint = Math.max(0, Math.min(86400, Math.round((nowMs - joinedMs) / 1000)));
          p.accumulatedSeconds = (p.accumulatedSeconds || 0) + stint;
        }
      }
      p.connectionStatus = 'disconnected';
      p.leftAt = now;
      mongoUpsert('meeting_participants', p.id, p).catch(() => {});
    }
    this.save();
    return matches[matches.length - 1];
  }

  markAllMeetingParticipantsDisconnected(meetingId: string): void {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();
    const nowMs = Date.now();
    let changed = false;
    for (const p of this.data.meetingParticipants || []) {
      if (p.meetingId === meetingId && p.connectionStatus !== 'disconnected') {
        if (p.admissionStatus === 'admitted' && p.connectionStatus === 'connected' && p.joinedAt) {
          const joinedMs = new Date(p.joinedAt).getTime();
          if (!Number.isNaN(joinedMs)) {
            const stint = Math.max(0, Math.min(86400, Math.round((nowMs - joinedMs) / 1000)));
            p.accumulatedSeconds = (p.accumulatedSeconds || 0) + stint;
          }
        }
        p.connectionStatus = 'disconnected';
        p.leftAt = now;
        changed = true;
        mongoUpsert('meeting_participants', p.id, p).catch(() => {});
      }
    }
    if (changed) {
      this.save();
    }
  }

  getParticipantTotalSeconds(p: MeetingParticipant, nowMs = Date.now()): number {
    const base = Math.max(0, Number(p.accumulatedSeconds || 0));
    if (p.admissionStatus === 'admitted' && p.connectionStatus === 'connected' && p.joinedAt) {
      const joinedMs = new Date(p.joinedAt).getTime();
      if (!Number.isNaN(joinedMs)) {
        return base + Math.max(0, Math.min(86400, Math.round((nowMs - joinedMs) / 1000)));
      }
    }
    return base;
  }

  getMeetingLinkedToEvent(eventId: string): Meeting | null {
    this.ensureMeetingArrays();
    const evt = this.getEventBySlug(eventId);
    const targetId = evt?.id || eventId;
    const matches = (this.data.meetings || []).filter(
      m => m.linkWithEvent && m.linkedEventId === targetId && m.status !== 'Cancelled'
    );
    if (matches.length === 0) return null;
    const active = matches.find(m => m.status === 'Active');
    if (active) return active;
    const scheduled = matches.find(m => m.status === 'Scheduled');
    return scheduled || matches[0];
  }

  evaluateAndProcessMeetingAttendance(
    meetingId: string,
    targetIdentityOrId?: string,
    opts?: {
      actorId?: string;
      actorName?: string;
      forceIssue?: boolean;
      minSecondsOverride?: number;
    }
  ): {
    requiredSeconds: number;
    qualified: MeetingParticipant[];
    newlyIssued: EventCertificate[];
  } {
    this.ensureMeetingArrays();
    const meeting = this.getMeetingById(meetingId);
    if (!meeting || !meeting.linkWithEvent || !meeting.linkedEventId) {
      return { requiredSeconds: 0, qualified: [], newlyIssued: [] };
    }

    const requiredSeconds =
      opts?.minSecondsOverride !== undefined
        ? Math.max(0, Math.round(opts.minSecondsOverride))
        : Math.max(0, Math.round(Number(meeting.minAttendanceMinutes ?? 5) * 60));

    const evtRegs = (this.data.eventRegistrations || []).filter(
      r => r.eventId === meeting.linkedEventId && r.status !== 'Cancelled'
    );

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const qualified: MeetingParticipant[] = [];
    const newlyIssued: EventCertificate[] = [];
    let dirty = false;

    for (const p of this.data.meetingParticipants || []) {
      if (p.meetingId !== meetingId) continue;
      if (
        targetIdentityOrId &&
        p.id !== targetIdentityOrId &&
        p.identity !== targetIdentityOrId &&
        p.userId !== targetIdentityOrId
      ) {
        continue;
      }

      if (p.admissionStatus !== 'admitted' && !(p.accumulatedSeconds && p.accumulatedSeconds > 0)) {
        continue;
      }

      let reg =
        (p.eventRegistrationId ? evtRegs.find(r => r.id === p.eventRegistrationId) : undefined) ||
        (p.eventRegistrationCode
          ? evtRegs.find(
              r => r.registrationCode.toUpperCase() === p.eventRegistrationCode!.trim().toUpperCase()
            )
          : undefined) ||
        (p.email
          ? evtRegs.find(r => r.email.toLowerCase() === p.email!.trim().toLowerCase())
          : undefined);

      if (!reg) continue;

      if (!p.eventRegistrationId || !p.eventRegistrationCode) {
        p.eventRegistrationId = reg.id;
        p.eventRegistrationCode = reg.registrationCode;
        dirty = true;
      }

      const totalSeconds = this.getParticipantTotalSeconds(p, nowMs);
      const meetsDuration = totalSeconds >= requiredSeconds || Boolean(p.attendanceQualified);
      if (!meetsDuration || reg.status === 'Waitlisted') continue;

      if (!p.attendanceQualified) {
        p.attendanceQualified = true;
        p.attendanceQualifiedAt = nowIso;
        dirty = true;
      }

      if (reg.status !== 'Checked In') {
        const updatedReg = this.updateEventRegistration(reg.id, { status: 'Checked In' });
        if (updatedReg) reg = updatedReg;
      }

      const existingCert = this.getEventCertificateByRegistrationId(reg.id);
      if (existingCert) {
        if (p.certificateId !== existingCert.id || p.certificateCode !== existingCert.certificateCode) {
          p.certificateId = existingCert.id;
          p.certificateCode = existingCert.certificateCode;
          dirty = true;
        }
      } else if (meeting.autoIssueCertificateOnAttendance !== false || opts?.forceIssue) {
        const certRes = this.issueEventCertificate({
          eventId: meeting.linkedEventId,
          registrationId: reg.id,
          issuedBy: opts?.actorId || 'meeting_attendance',
          issuedByName: opts?.actorName || 'Online Session Attendance Verifier'
        });
        if (certRes.ok && certRes.certificate) {
          p.certificateId = certRes.certificate.id;
          p.certificateCode = certRes.certificate.certificateCode;
          dirty = true;
          if (!certRes.alreadyExisted) {
            newlyIssued.push(certRes.certificate);
          }
        }
      }

      qualified.push(p);
      if (dirty) {
        mongoUpsert('meeting_participants', p.id, p).catch(() => {});
      }
    }

    if (dirty) {
      this.save();
    }

    return { requiredSeconds, qualified, newlyIssued };
  }

  // --- Meeting Messages ---
  getMeetingMessages(meetingId: string): MeetingMessage[] {
    this.ensureMeetingArrays();
    return (this.data.meetingMessages || [])
      .filter(m => m.meetingId === meetingId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  addMeetingMessage(meetingId: string, senderId: string, senderName: string, message: string): MeetingMessage {
    this.ensureMeetingArrays();
    const newMsg: MeetingMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      meetingId,
      senderId,
      senderName,
      message: message.trim(),
      createdAt: new Date().toISOString()
    };

    this.data.meetingMessages!.push(newMsg);
    this.save();
    mongoUpsert('meeting_messages', newMsg.id, newMsg).catch(() => {});
    return newMsg;
  }

  // --- Meeting Captures (Recordings & Screenshots with 3-Day TTL Auto-Delete) ---
  purgeExpiredMeetingCaptures(): number {
    this.ensureMeetingArrays();
    const retentionMs = 3 * 24 * 60 * 60 * 1000;
    const cutoffMs = Date.now() - retentionMs;
    const list = this.data.meetingCaptures || [];
    if (list.length === 0) return 0;

    const surviving: MeetingCapture[] = [];
    let deletedCount = 0;

    for (const cap of list) {
      const t = new Date(cap.createdAt).getTime();
      if (Number.isNaN(t) || t < cutoffMs) {
        deletedCount++;
        mongoDelete('meetingCaptures', cap.id).catch(() => {});
        const relPath = cap.filename.startsWith('/') ? cap.filename.slice(1) : cap.filename;
        for (const baseDir of ['public', 'data']) {
          try {
            const filePath = path.join(process.cwd(), baseDir, relPath);
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
          } catch {}
        }
      } else {
        surviving.push(cap);
      }
    }

    if (deletedCount > 0) {
      this.data.meetingCaptures = surviving;
      this.save();
    }
    return deletedCount;
  }

  getMeetingCaptures(meetingId?: string): MeetingCapture[] {
    this.purgeExpiredMeetingCaptures();
    this.ensureMeetingArrays();
    let list = [...(this.data.meetingCaptures || [])];
    if (meetingId) {
      list = list.filter(c => c.meetingId === meetingId);
    }
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  addMeetingCapture(data: {
    meetingId: string;
    meetingCode: string;
    meetingTitle: string;
    kind: 'recording' | 'screenshot';
    filename: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    durationSeconds?: number;
    capturedBy: string;
    hasAudio?: boolean;
    hasVideo?: boolean;
  }): MeetingCapture {
    this.purgeExpiredMeetingCaptures();
    this.ensureMeetingArrays();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const retentionMs = 3 * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(now + retentionMs).toISOString();

    const capture: MeetingCapture = {
      id: `cap_${now}_${Math.random().toString(36).slice(2, 6)}`,
      ...data,
      createdAt: nowIso,
      expiresAt
    };

    this.data.meetingCaptures!.unshift(capture);
    this.save();
    mongoUpsert('meetingCaptures', capture.id, capture).catch(() => {});
    return capture;
  }

  deleteMeetingCapture(id: string): boolean {
    this.ensureMeetingArrays();
    const list = this.data.meetingCaptures || [];
    const target = list.find(c => c.id === id);
    if (!target) return false;

    this.data.meetingCaptures = list.filter(c => c.id !== id);
    this.save();
    mongoDelete('meetingCaptures', id).catch(() => {});
    const relPath = target.filename.startsWith('/') ? target.filename.slice(1) : target.filename;
    for (const baseDir of ['public', 'data']) {
      try {
        const filePath = path.join(process.cwd(), baseDir, relPath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
    }
    return true;
  }

  // =========================================================================
  // FULL DATABASE STUDIO: EXPLORER, CRUD, BACKUPS, SNAPSHOTS & INTEGRITY
  // =========================================================================

  private static readonly BACKUPS_DIR = path.join(PERSISTENCE_DIR, 'backups');

  public static readonly COLLECTION_DEFS: ReadonlyArray<{
    key: keyof DatabaseSchema;
    mongoName: string;
    label: string;
    category: 'Core Operations' | 'Finance & Payments' | 'Content & CMS' | 'Communications & Meetings' | 'System & Audit';
    kind: 'array' | 'singleton';
    protectedClear?: boolean;
    idPrefix: string;
  }> = [
    { key: 'membershipApplications', mongoName: 'membershipApplications', label: 'Membership Applications', category: 'Core Operations', kind: 'array', idPrefix: 'memapp' },
    { key: 'members', mongoName: 'members', label: 'Official Members', category: 'Core Operations', kind: 'array', idPrefix: 'mem' },
    { key: 'applications', mongoName: 'applications', label: 'Volunteer Applications', category: 'Core Operations', kind: 'array', idPrefix: 'app' },
    { key: 'volunteers', mongoName: 'volunteers', label: 'Active Volunteers', category: 'Core Operations', kind: 'array', idPrefix: 'vol' },
    { key: 'idCardRecords', mongoName: 'idCardRecords', label: 'ID Card Records', category: 'Core Operations', kind: 'array', idPrefix: 'idc' },
    { key: 'appointmentLetters', mongoName: 'appointmentLetters', label: 'Appointment Letters', category: 'Core Operations', kind: 'array', idPrefix: 'apl' },
    { key: 'recommendationLetters', mongoName: 'recommendationLetters', label: 'Recommendation Letters', category: 'Core Operations', kind: 'array', idPrefix: 'rec' },
    { key: 'signatories', mongoName: 'signatories', label: 'Authorized Signatories', category: 'Core Operations', kind: 'array', idPrefix: 'sig' },
    { key: 'payments', mongoName: 'payments', label: 'Payment Transactions', category: 'Finance & Payments', kind: 'array', idPrefix: 'pay' },
    { key: 'paymentAlerts', mongoName: 'paymentAlerts', label: 'Payment Notifications & Alerts', category: 'Finance & Payments', kind: 'array', idPrefix: 'palert' },
    { key: 'donations', mongoName: 'donations', label: 'Donations', category: 'Finance & Payments', kind: 'array', idPrefix: 'don' },
    { key: 'paymentConfig', mongoName: 'settings', label: 'Payment Gateway Config', category: 'Finance & Payments', kind: 'singleton', protectedClear: true, idPrefix: 'paycfg' },
    { key: 'programs', mongoName: 'programs', label: 'Programs & Initiatives', category: 'Content & CMS', kind: 'array', idPrefix: 'prog' },
    { key: 'programRegistrations', mongoName: 'programRegistrations', label: 'Program Applications & Enrollments', category: 'Content & CMS', kind: 'array', idPrefix: 'preg' },
    { key: 'events', mongoName: 'events', label: 'Events', category: 'Content & CMS', kind: 'array', idPrefix: 'evt' },
    { key: 'eventRegistrations', mongoName: 'eventRegistrations', label: 'Event Registrations', category: 'Content & CMS', kind: 'array', idPrefix: 'evreg' },
    { key: 'eventCertificates', mongoName: 'eventCertificates', label: 'Event E-Certificates', category: 'Content & CMS', kind: 'array', idPrefix: 'ecert' },
    { key: 'shortLinks', mongoName: 'shortLinks', label: 'Shortened Links & Analytics', category: 'Content & CMS', kind: 'array', idPrefix: 'lnk' },
    { key: 'news', mongoName: 'news', label: 'News & Announcements', category: 'Content & CMS', kind: 'array', idPrefix: 'news' },
    { key: 'team', mongoName: 'team', label: 'Team & Leadership', category: 'Content & CMS', kind: 'array', idPrefix: 'team' },
    { key: 'gallery', mongoName: 'gallery', label: 'Media Gallery', category: 'Content & CMS', kind: 'array', idPrefix: 'gal' },
    { key: 'faqs', mongoName: 'faqs', label: 'FAQs & Knowledge Base', category: 'Content & CMS', kind: 'array', idPrefix: 'faq' },
    { key: 'contacts', mongoName: 'contacts', label: 'Contact Inquiries', category: 'Communications & Meetings', kind: 'array', idPrefix: 'cnt' },
    { key: 'supportConversations', mongoName: 'supportConversations', label: 'Support Tickets & Chats', category: 'Communications & Meetings', kind: 'array', idPrefix: 'sup' },
    { key: 'emailLogs', mongoName: 'emailLogs', label: 'Sent Email Logs', category: 'Communications & Meetings', kind: 'array', idPrefix: 'eml' },
    { key: 'meetings', mongoName: 'meetings', label: 'Video Meetings', category: 'Communications & Meetings', kind: 'array', idPrefix: 'mtg' },
    { key: 'meetingParticipants', mongoName: 'meeting_participants', label: 'Meeting Participants', category: 'Communications & Meetings', kind: 'array', idPrefix: 'mpart' },
    { key: 'meetingMessages', mongoName: 'meeting_messages', label: 'Meeting Chat Messages', category: 'Communications & Meetings', kind: 'array', idPrefix: 'mmsg' },
    { key: 'meetingCaptures', mongoName: 'meetingCaptures', label: 'Meeting Captures', category: 'Communications & Meetings', kind: 'array', idPrefix: 'cap' },
    { key: 'adminChatRooms', mongoName: 'adminChatRooms', label: 'Admin Team Chat Rooms', category: 'Communications & Meetings', kind: 'array', idPrefix: 'croom' },
    { key: 'adminChatMessages', mongoName: 'adminChatMessages', label: 'Admin Team Chat Messages', category: 'Communications & Meetings', kind: 'array', idPrefix: 'cmsg' },
    { key: 'adminChatReadStates', mongoName: 'adminChatReadStates', label: 'Admin Chat Read States', category: 'Communications & Meetings', kind: 'array', idPrefix: 'cread' },
    { key: 'adminAiSessions', mongoName: 'adminAiSessions', label: 'Admin AI 3-Day Chat History', category: 'Communications & Meetings', kind: 'array', idPrefix: 'aisess' },
    { key: 'pushSubscriptions', mongoName: 'pushSubscriptions', label: 'Admin Push Subscriptions', category: 'Communications & Meetings', kind: 'array', idPrefix: 'push' },
    { key: 'users', mongoName: 'users', label: 'Users & Staff Accounts', category: 'System & Audit', kind: 'array', protectedClear: true, idPrefix: 'usr' },
    { key: 'activityLogs', mongoName: 'activityLogs', label: 'Admin Activity Logs', category: 'System & Audit', kind: 'array', idPrefix: 'act' },
    { key: 'settings', mongoName: 'settings', label: 'Global Website Settings', category: 'System & Audit', kind: 'singleton', protectedClear: true, idPrefix: 'settings' }
  ];

  private getCollectionDef(collectionKey: string) {
    return Database.COLLECTION_DEFS.find(c => c.key === collectionKey) || null;
  }

  private stripDangerousKeys<T>(input: T): T {
    if (Array.isArray(input)) {
      return input.map(item => this.stripDangerousKeys(item)) as unknown as T;
    }
    if (input && typeof input === 'object') {
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(input as Record<string, any>)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k === '_id') continue;
        clean[k] = this.stripDangerousKeys(v);
      }
      return clean as T;
    }
    return input;
  }

  private sanitizeRecordForClient(collectionKey: string, record: any): any {
    if (!record || typeof record !== 'object') return record;
    const copy = this.stripDangerousKeys(record);
    if (collectionKey === 'users') {
      const {
        passwordHash: _p,
        salt: _s,
        twoFactorSecret: _sec,
        twoFactorBackupCodes: backupCodes,
        ...rest
      } = copy;
      return {
        ...rest,
        twoFactorEnabled: Boolean(copy.twoFactorEnabled),
        twoFactorBackupCodesRemaining: Array.isArray(backupCodes) ? backupCodes.length : 0
      };
    }
    if (collectionKey === 'paymentConfig') {
      return {
        ...copy,
        webhookSecret: copy.webhookSecret ? '••••••••' : '',
        hasWebhookSecret: Boolean(copy.webhookSecret)
      };
    }
    return copy;
  }

  public getDatabaseDiskStats(): {
    persistentDbBytes: number;
    persistentDbUpdatedAt: string | null;
    backupsCount: number;
    totalRecords: number;
  } {
    let persistentDbBytes = 0;
    let persistentDbUpdatedAt: string | null = null;
    try {
      if (fs.existsSync(PERSISTENCE_FILE)) {
        const st = fs.statSync(PERSISTENCE_FILE);
        persistentDbBytes = st.size;
        persistentDbUpdatedAt = st.mtime.toISOString();
      }
    } catch {}

    let backupsCount = 0;
    try {
      if (fs.existsSync(Database.BACKUPS_DIR)) {
        backupsCount = fs.readdirSync(Database.BACKUPS_DIR).filter(f => f.endsWith('.json')).length;
      }
    } catch {}

    let totalRecords = 0;
    for (const def of Database.COLLECTION_DEFS) {
      if (def.kind === 'array') {
        const arr = (this.data as any)[def.key];
        if (Array.isArray(arr)) totalRecords += arr.length;
      } else if ((this.data as any)[def.key]) {
        totalRecords += 1;
      }
    }

    return { persistentDbBytes, persistentDbUpdatedAt, backupsCount, totalRecords };
  }

  public getDatabaseExplorerOverview() {
    return Database.COLLECTION_DEFS.map(def => {
      const rawVal = (this.data as any)[def.key];
      const count = def.kind === 'singleton' ? (rawVal ? 1 : 0) : Array.isArray(rawVal) ? rawVal.length : 0;
      let lastUpdated: string | null = null;
      if (def.kind === 'array' && Array.isArray(rawVal) && rawVal.length > 0) {
        const tsList = rawVal
          .map((item: any) => item?.updatedAt || item?.createdAt || item?.timestamp || item?.sentAt || item?.issuedAt || item?.receivedAt)
          .filter((v: any) => typeof v === 'string' && v.length > 0)
          .sort((a: string, b: string) => b.localeCompare(a));
        lastUpdated = tsList[0] || null;
      } else if (def.kind === 'singleton' && rawVal?.updatedAt) {
        lastUpdated = String(rawVal.updatedAt);
      }

      return {
        key: def.key,
        mongoName: def.mongoName,
        label: def.label,
        category: def.category,
        kind: def.kind,
        count,
        protectedClear: Boolean(def.protectedClear),
        lastUpdated
      };
    });
  }

  public queryCollectionRecords(
    collectionKey: string,
    opts?: { search?: string; page?: number; limit?: number; sortBy?: string; sortDir?: 'asc' | 'desc' }
  ) {
    const def = this.getCollectionDef(collectionKey);
    if (!def) {
      throw new Error('Invalid database collection specified.');
    }

    const search = String(opts?.search || '').trim().toLowerCase();
    const page = Math.max(1, Number(opts?.page || 1));
    const limit = Math.min(200, Math.max(1, Number(opts?.limit || 25)));
    const sortDir = opts?.sortDir === 'asc' ? 'asc' : 'desc';
    const sortBy = String(opts?.sortBy || '').trim();

    if (def.kind === 'singleton') {
      const rawObj = (this.data as any)[def.key] || {};
      const sanitized = this.sanitizeRecordForClient(collectionKey, { id: def.key, ...rawObj });
      return {
        collection: def,
        total: 1,
        page: 1,
        limit: 1,
        items: [sanitized]
      };
    }

    const rawArr: any[] = Array.isArray((this.data as any)[def.key]) ? [...(this.data as any)[def.key]] : [];
    let sanitizedArr = rawArr.map(item => this.sanitizeRecordForClient(collectionKey, item));

    if (search) {
      sanitizedArr = sanitizedArr.filter(item => {
        try {
          return JSON.stringify(item).toLowerCase().includes(search);
        } catch {
          return false;
        }
      });
    }

    const getSortValue = (item: any): string => {
      if (sortBy && item && item[sortBy] !== undefined && item[sortBy] !== null) {
        return String(item[sortBy]);
      }
      return String(
        item?.updatedAt ||
        item?.createdAt ||
        item?.sentAt ||
        item?.issuedAt ||
        item?.receivedAt ||
        item?.timestamp ||
        item?.id ||
        ''
      );
    };

    sanitizedArr.sort((a, b) => {
      const va = getSortValue(a);
      const vb = getSortValue(b);
      const cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    });

    const total = sanitizedArr.length;
    const offset = (page - 1) * limit;
    const items = sanitizedArr.slice(offset, offset + limit);

    return {
      collection: def,
      total,
      page,
      limit,
      items
    };
  }

  public createCollectionRecord(collectionKey: string, rawDoc: Record<string, any>) {
    const def = this.getCollectionDef(collectionKey);
    if (!def) throw new Error('Invalid database collection specified.');
    if (def.kind !== 'array') throw new Error('Cannot insert new rows into a singleton configuration collection.');
    if (collectionKey === 'users') {
      throw new Error('Create user & staff accounts via Access Control so passwords are securely hashed.');
    }
    if (collectionKey === 'activityLogs' || collectionKey === 'emailLogs') {
      throw new Error('Audit and email delivery logs are immutable and cannot be inserted manually.');
    }
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
      throw new Error('Document payload must be a JSON object.');
    }

    let clean = this.stripDangerousKeys({ ...rawDoc });
    if (collectionKey === 'news') {
      clean = this.normalizeNewsFields(clean);
    } else if (collectionKey === 'events') {
      clean = this.normalizeEventFields(clean);
    }
    const existingArr: any[] = Array.isArray((this.data as any)[def.key]) ? (this.data as any)[def.key] : [];
    const targetId =
      typeof clean.id === 'string' && clean.id.trim()
        ? clean.id.trim()
        : `${def.idPrefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    if (existingArr.some(r => String(r?.id) === targetId)) {
      throw new Error(`A document with id "${targetId}" already exists in ${def.label}.`);
    }

    const nowIso = new Date().toISOString();
    const finalDoc = {
      ...clean,
      id: targetId,
      createdAt: clean.createdAt || nowIso
    };

    if (!Array.isArray((this.data as any)[def.key])) {
      (this.data as any)[def.key] = [];
    }
    (this.data as any)[def.key].unshift(finalDoc);
    this.save();
    mongoUpsert(def.mongoName, finalDoc.id, finalDoc).catch(() => {});
    return this.sanitizeRecordForClient(collectionKey, finalDoc);
  }

  public updateCollectionRecord(collectionKey: string, recordId: string, rawDoc: Record<string, any>) {
    const def = this.getCollectionDef(collectionKey);
    if (!def) throw new Error('Invalid database collection specified.');
    if (collectionKey === 'activityLogs' || collectionKey === 'emailLogs') {
      throw new Error('Audit and email delivery logs are immutable.');
    }
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
      throw new Error('Document payload must be a JSON object.');
    }

    let clean = this.stripDangerousKeys({ ...rawDoc });
    if (collectionKey === 'news') {
      clean = this.normalizeNewsFields(clean);
    } else if (collectionKey === 'events') {
      clean = this.normalizeEventFields(clean);
    }

    if (def.kind === 'singleton') {
      const current = { ...((this.data as any)[def.key] || {}) };
      delete clean.id;
      if (collectionKey === 'paymentConfig') {
        delete clean.hasWebhookSecret;
        if (clean.webhookSecret === '••••••••' || clean.webhookSecret === undefined) {
          clean.webhookSecret = current.webhookSecret;
        }
        const merged = { ...current, ...clean, updatedAt: new Date().toISOString() };
        (this.data as any).paymentConfig = merged;
        this.save();
        return this.sanitizeRecordForClient(collectionKey, { id: def.key, ...merged });
      }
      const merged = { ...current, ...clean };
      (this.data as any)[def.key] = merged;
      this.save();
      mongoUpsert(def.mongoName, 'global_settings', merged).catch(() => {});
      return this.sanitizeRecordForClient(collectionKey, { id: def.key, ...merged });
    }

    const arr: any[] = Array.isArray((this.data as any)[def.key]) ? (this.data as any)[def.key] : [];
    const idx = arr.findIndex(item => String(item?.id) === String(recordId));
    if (idx === -1) {
      throw new Error(`Document "${recordId}" was not found in ${def.label}.`);
    }

    const existing = arr[idx];
    let updatedDoc: any;

    if (collectionKey === 'users') {
      // Preserve authentication secrets & prevent role lockout from raw JSON editor
      delete clean.passwordHash;
      delete clean.salt;
      delete clean.twoFactorSecret;
      delete clean.twoFactorBackupCodes;
      delete clean.twoFactorBackupCodesRemaining;
      delete clean.tokenVersion;
      if (existing.role === 'SUPER_ADMIN' && clean.role && clean.role !== 'SUPER_ADMIN') {
        const superCount = arr.filter(u => u.role === 'SUPER_ADMIN').length;
        if (superCount <= 1) {
          throw new Error('Cannot demote the only remaining Super Admin account.');
        }
      }
      updatedDoc = {
        ...existing,
        ...clean,
        id: existing.id
      };
    } else {
      updatedDoc = {
        ...clean,
        id: existing.id
      };
    }

    arr[idx] = updatedDoc;
    this.save();
    mongoUpsert(def.mongoName, updatedDoc.id, updatedDoc).catch(() => {});
    return this.sanitizeRecordForClient(collectionKey, updatedDoc);
  }

  public deleteCollectionRecords(collectionKey: string, ids: string[], actingUserId?: string): { deletedCount: number } {
    const def = this.getCollectionDef(collectionKey);
    if (!def) throw new Error('Invalid database collection specified.');
    if (def.kind !== 'array') throw new Error('Singleton configuration documents cannot be deleted.');

    const cleanIds = Array.from(new Set((ids || []).map(v => String(v || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return { deletedCount: 0 };

    const arr: any[] = Array.isArray((this.data as any)[def.key]) ? (this.data as any)[def.key] : [];
    if (collectionKey === 'users') {
      if (actingUserId && cleanIds.includes(actingUserId)) {
        throw new Error('Cannot delete your own currently signed-in Super Admin account.');
      }
      const remainingSuperAdmins = arr.filter(u => u.role === 'SUPER_ADMIN' && !cleanIds.includes(String(u.id)));
      if (remainingSuperAdmins.length === 0) {
        throw new Error('At least one Super Admin account must remain in the database.');
      }
    }

    const idSet = new Set(cleanIds);
    const toDelete = arr.filter(item => idSet.has(String(item?.id)));
    if (toDelete.length === 0) return { deletedCount: 0 };

    (this.data as any)[def.key] = arr.filter(item => !idSet.has(String(item?.id)));
    this.save();

    for (const doc of toDelete) {
      if (doc?.id) {
        mongoDelete(def.mongoName, String(doc.id)).catch(() => {});
      }
    }

    return { deletedCount: toDelete.length };
  }

  public async clearSingleCollection(collectionKey: string): Promise<{ clearedCount: number }> {
    const def = this.getCollectionDef(collectionKey);
    if (!def) throw new Error('Invalid database collection specified.');
    if (def.protectedClear || def.kind !== 'array') {
      throw new Error(`Collection "${def.label}" is protected and cannot be emptied in bulk.`);
    }
    const current: any[] = Array.isArray((this.data as any)[def.key]) ? (this.data as any)[def.key] : [];
    const clearedCount = current.length;
    (this.data as any)[def.key] = [];
    this.save();
    await mongoClearCollections([def.mongoName]);
    return { clearedCount };
  }

  public exportSanitizedDatabase(collectionKeys?: string[]) {
    const requested = Array.isArray(collectionKeys) && collectionKeys.length > 0
      ? new Set(collectionKeys)
      : null;

    const collections: Record<string, any> = {};
    for (const def of Database.COLLECTION_DEFS) {
      if (requested && !requested.has(def.key)) continue;
      const val = (this.data as any)[def.key];
      if (def.kind === 'singleton') {
        collections[def.key] = this.sanitizeRecordForClient(def.key, val || {});
      } else {
        const list = Array.isArray(val) ? val : [];
        collections[def.key] = list.map(item => this.sanitizeRecordForClient(def.key, item));
      }
    }

    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: 2,
      application: 'NexGen Council Platform',
      collections
    };
  }

  public async importDatabasePayload(
    rawPayload: any,
    options?: { mode?: 'merge' | 'replace'; collections?: string[] }
  ): Promise<{ importedCollections: string[]; totalRecordsImported: number }> {
    if (!rawPayload || typeof rawPayload !== 'object') {
      throw new Error('Backup JSON payload must be an object.');
    }

    const mode = options?.mode === 'replace' ? 'replace' : 'merge';
    const sourceCollections =
      rawPayload.collections && typeof rawPayload.collections === 'object'
        ? rawPayload.collections
        : rawPayload;

    const selectedSet =
      Array.isArray(options?.collections) && options.collections.length > 0
        ? new Set(options.collections)
        : null;

    const importedCollections: string[] = [];
    let totalRecordsImported = 0;

    for (const def of Database.COLLECTION_DEFS) {
      if (selectedSet && !selectedSet.has(def.key)) continue;
      const incoming = sourceCollections[def.key];
      if (incoming === undefined) continue;

      if (def.kind === 'singleton') {
        if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
          const cleanObj = this.stripDangerousKeys({ ...incoming });
          if (def.key === 'paymentConfig') {
            if (cleanObj.webhookSecret === '••••••••' || !cleanObj.webhookSecret) {
              cleanObj.webhookSecret = this.data.paymentConfig?.webhookSecret;
            }
            delete cleanObj.hasWebhookSecret;
          }
          delete cleanObj.id;
          (this.data as any)[def.key] = { ...((this.data as any)[def.key] || {}), ...cleanObj };
          importedCollections.push(def.key);
          totalRecordsImported += 1;
        }
        continue;
      }

      if (!Array.isArray(incoming)) continue;

      if (def.key === 'users') {
        // Never overwrite passwordHash/salt/2FA secrets from an external JSON import; only safely merge profile metadata for matching IDs
        const currentUsers = this.data.users || [];
        let touched = 0;
        for (const item of incoming) {
          if (!item || typeof item !== 'object' || !item.id) continue;
          const clean = this.stripDangerousKeys({ ...item });
          const idx = currentUsers.findIndex(u => u.id === clean.id);
          if (idx >= 0) {
            currentUsers[idx] = {
              ...currentUsers[idx],
              name: typeof clean.name === 'string' ? clean.name : currentUsers[idx].name,
              email: typeof clean.email === 'string' ? clean.email : currentUsers[idx].email,
              avatar: typeof clean.avatar === 'string' ? clean.avatar : currentUsers[idx].avatar
            };
            touched++;
          }
        }
        if (touched > 0) {
          importedCollections.push(def.key);
          totalRecordsImported += touched;
        }
        continue;
      }

      const cleanIncoming = incoming
        .filter(item => item && typeof item === 'object' && !Array.isArray(item))
        .map((item, idx) => {
          const c = this.stripDangerousKeys({ ...item });
          if (!c.id || typeof c.id !== 'string') {
            c.id = `${def.idPrefix}_imp_${Date.now()}_${idx}`;
          }
          return c;
        });

      if (mode === 'replace') {
        (this.data as any)[def.key] = cleanIncoming;
        totalRecordsImported += cleanIncoming.length;
      } else {
        const existing: any[] = Array.isArray((this.data as any)[def.key]) ? [...(this.data as any)[def.key]] : [];
        const byId = new Map<string, any>();
        for (const row of existing) {
          if (row?.id) byId.set(String(row.id), row);
        }
        for (const row of cleanIncoming) {
          byId.set(String(row.id), row);
        }
        (this.data as any)[def.key] = Array.from(byId.values());
        totalRecordsImported += cleanIncoming.length;
      }
      importedCollections.push(def.key);
    }

    this.ensureMeetingArrays();
    this.save();
    await this.syncAllToMongo();
    return { importedCollections, totalRecordsImported };
  }

  private resolveSafeSnapshotPath(filename: string): string {
    const base = path.basename(String(filename || '').trim());
    if (!/^backup_[a-zA-Z0-9._-]+\.json$/.test(base)) {
      throw new Error('Invalid snapshot filename.');
    }
    const dirResolved = path.resolve(Database.BACKUPS_DIR);
    const targetResolved = path.resolve(dirResolved, base);
    if (!targetResolved.startsWith(dirResolved + path.sep)) {
      throw new Error('Snapshot path outside allowed directory.');
    }
    return targetResolved;
  }

  public listDatabaseSnapshots(): Array<{
    filename: string;
    sizeBytes: number;
    createdAt: string;
    totalRecords?: number;
  }> {
    try {
      if (!fs.existsSync(Database.BACKUPS_DIR)) {
        return [];
      }
      const files = fs
        .readdirSync(Database.BACKUPS_DIR)
        .filter(f => /^backup_[a-zA-Z0-9._-]+\.json$/.test(f));

      return files
        .map(filename => {
          const full = this.resolveSafeSnapshotPath(filename);
          const stat = fs.statSync(full);
          let totalRecords: number | undefined;
          try {
            const parsed = JSON.parse(fs.readFileSync(full, 'utf-8'));
            if (typeof parsed?.totalRecords === 'number') {
              totalRecords = parsed.totalRecords;
            }
          } catch {}
          return {
            filename,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
            totalRecords
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      return [];
    }
  }

  public createDatabaseSnapshot(label?: string): {
    filename: string;
    sizeBytes: number;
    createdAt: string;
    totalRecords: number;
  } {
    if (!fs.existsSync(Database.BACKUPS_DIR)) {
      fs.mkdirSync(Database.BACKUPS_DIR, { recursive: true });
    }
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safeLabel = String(label || 'manual')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'manual';
    const filename = `backup_${stamp}_${safeLabel}.json`;
    const targetPath = this.resolveSafeSnapshotPath(filename);

    const diskStats = this.getDatabaseDiskStats();
    const snapshotPayload = {
      snapshotVersion: 2,
      createdAt: now.toISOString(),
      label: safeLabel,
      totalRecords: diskStats.totalRecords,
      data: this.data
    };

    const jsonText = JSON.stringify(snapshotPayload, null, 2);
    fs.writeFileSync(targetPath, jsonText, { encoding: 'utf-8', mode: 0o600 });
    const stat = fs.statSync(targetPath);

    return {
      filename,
      sizeBytes: stat.size,
      createdAt: now.toISOString(),
      totalRecords: diskStats.totalRecords
    };
  }

  public readSnapshotFile(filename: string): string {
    const targetPath = this.resolveSafeSnapshotPath(filename);
    if (!fs.existsSync(targetPath)) {
      throw new Error('Snapshot file not found.');
    }
    return fs.readFileSync(targetPath, 'utf-8');
  }

  public async restoreDatabaseSnapshot(filename: string): Promise<{ restoredRecords: number }> {
    const raw = this.readSnapshotFile(filename);
    const parsed = JSON.parse(raw);
    const restoredData: DatabaseSchema = parsed?.data && parsed.data.users ? parsed.data : parsed;
    if (!restoredData || !Array.isArray(restoredData.users) || restoredData.users.length === 0) {
      throw new Error('Snapshot file does not contain a valid database schema.');
    }

    // Create a safety auto-snapshot before overwriting current live DB
    try {
      this.createDatabaseSnapshot('pre_restore');
    } catch {}

    this.data = this.stripDangerousKeys(restoredData);
    this.ensureMeetingArrays();
    this.syncSuperAdminFromEnv({ persistOnInit: true });
    this.save();
    await this.syncAllToMongo();

    const stats = this.getDatabaseDiskStats();
    return { restoredRecords: stats.totalRecords };
  }

  public deleteDatabaseSnapshot(filename: string): boolean {
    const targetPath = this.resolveSafeSnapshotPath(filename);
    if (!fs.existsSync(targetPath)) return false;
    fs.unlinkSync(targetPath);
    return true;
  }

  public pruneOldLogs(collectionKey: 'activityLogs' | 'emailLogs' | 'paymentAlerts', keepLatest: number): {
    removedCount: number;
    remainingCount: number;
  } {
    const keep = Math.max(0, Math.min(5000, Math.floor(Number(keepLatest) || 100)));
    const arr: any[] = Array.isArray((this.data as any)[collectionKey]) ? [...(this.data as any)[collectionKey]] : [];
    if (arr.length <= keep) {
      return { removedCount: 0, remainingCount: arr.length };
    }
    arr.sort((a, b) => {
      const ta = String(a?.timestamp || a?.sentAt || a?.receivedAt || a?.createdAt || '');
      const tb = String(b?.timestamp || b?.sentAt || b?.receivedAt || b?.createdAt || '');
      return tb.localeCompare(ta);
    });
    const kept = arr.slice(0, keep);
    const removed = arr.slice(keep);
    (this.data as any)[collectionKey] = kept;
    this.save();
    for (const item of removed) {
      if (item?.id) {
        mongoDelete(collectionKey, String(item.id)).catch(() => {});
      }
    }
    return { removedCount: removed.length, remainingCount: kept.length };
  }

  public runDatabaseIntegrityCheck(repair = false): {
    healthy: boolean;
    totalCollectionsChecked: number;
    totalDocumentsChecked: number;
    issues: Array<{ collection: string; issue: string; count: number; repaired: boolean }>;
  } {
    const issues: Array<{ collection: string; issue: string; count: number; repaired: boolean }> = [];
    let totalDocumentsChecked = 0;
    let totalCollectionsChecked = 0;
    let mutated = false;

    for (const def of Database.COLLECTION_DEFS) {
      if (def.kind !== 'array') continue;
      totalCollectionsChecked++;
      const arr: any[] = Array.isArray((this.data as any)[def.key]) ? (this.data as any)[def.key] : [];
      totalDocumentsChecked += arr.length;

      let missingIdCount = 0;
      let duplicateIdCount = 0;
      const seen = new Set<string>();

      for (let i = 0; i < arr.length; i++) {
        const doc = arr[i];
        if (!doc || typeof doc !== 'object') continue;
        if (!doc.id || typeof doc.id !== 'string' || !doc.id.trim()) {
          missingIdCount++;
          if (repair) {
            doc.id = `${def.idPrefix}_rep_${Date.now()}_${i}`;
            mutated = true;
          }
        } else if (seen.has(doc.id)) {
          duplicateIdCount++;
          if (repair) {
            doc.id = `${doc.id}_dup_${i}`;
            mutated = true;
          }
        }
        if (doc.id) seen.add(doc.id);
      }

      if (missingIdCount > 0) {
        issues.push({
          collection: def.key,
          issue: 'Documents missing unique ID',
          count: missingIdCount,
          repaired: repair
        });
      }
      if (duplicateIdCount > 0) {
        issues.push({
          collection: def.key,
          issue: 'Duplicate document IDs detected',
          count: duplicateIdCount,
          repaired: repair
        });
      }
    }

    if (mutated) {
      this.save();
    }

    return {
      healthy: issues.length === 0,
      totalCollectionsChecked,
      totalDocumentsChecked,
      issues
    };
  }

  // =========================================================================
  // ADMIN TEAM CHAT ROOMS, DIRECT MESSAGES, ATTACHMENTS & READ CURSORS
  // =========================================================================

  public getAdminChatStaffDirectory(onlineUserIds?: Set<string>): AdminChatStaffMember[] {
    return this.data.users.map(u => ({
      id: u.id,
      username: u.username,
      name: u.name,
      email: u.email,
      role: u.role,
      avatar: u.avatar,
      online: onlineUserIds ? onlineUserIds.has(u.id) : false
    }));
  }

  public getAdminChatRoomById(roomId: string): AdminChatRoom | null {
    this.ensureMeetingArrays();
    return (this.data.adminChatRooms || []).find(r => r.id === roomId) || null;
  }

  public canUserAccessAdminChatRoom(room: AdminChatRoom | null | undefined, userId: string): boolean {
    if (!room || !userId) return false;
    if (room.type === 'public') return true;
    return Array.isArray(room.memberIds) && room.memberIds.includes(userId);
  }

  private formatRoomForViewer(room: AdminChatRoom, viewerId: string): AdminChatRoom {
    const readState = (this.data.adminChatReadStates || []).find(
      rs => rs.userId === viewerId && rs.roomId === room.id
    );
    const lastReadMs = readState?.lastReadAt ? new Date(readState.lastReadAt).getTime() : 0;
    const messages = (this.data.adminChatMessages || []).filter(
      m => m.roomId === room.id && !m.deletedAt
    );
    const unreadCount = messages.filter(m => {
      if (m.senderId === viewerId) return false;
      const t = new Date(m.createdAt).getTime();
      return Number.isFinite(t) && t > lastReadMs;
    }).length;

    let displayName = room.name;
    let displayTopic = room.topic;
    if (room.type === 'dm') {
      const otherId = (room.memberIds || []).find(id => id !== viewerId) || viewerId;
      const otherUser = this.data.users.find(u => u.id === otherId);
      if (otherUser) {
        displayName = otherUser.name;
        displayTopic = `${String(otherUser.role || '').replace(/_/g, ' ')} · @${otherUser.username}`;
      }
    }

    return {
      ...room,
      name: displayName,
      topic: displayTopic,
      unreadCount
    };
  }

  public getAdminChatRoomsForUser(userId: string): AdminChatRoom[] {
    this.ensureMeetingArrays();
    const rooms = (this.data.adminChatRooms || []).filter(r => this.canUserAccessAdminChatRoom(r, userId));
    const formatted = rooms.map(r => this.formatRoomForViewer(r, userId));
    return formatted.sort((a, b) => {
      const ta = String(a.lastMessageAt || a.updatedAt || a.createdAt || '');
      const tb = String(b.lastMessageAt || b.updatedAt || b.createdAt || '');
      return tb.localeCompare(ta);
    });
  }

  public createAdminChatRoom(input: {
    type: AdminChatRoomType;
    name?: string;
    topic?: string;
    createdBy: string;
    createdByName: string;
    memberIds?: string[];
    targetUserId?: string;
  }): { room: AdminChatRoom; created: boolean } {
    this.ensureMeetingArrays();
    const now = new Date().toISOString();

    if (input.type === 'dm') {
      const targetId = String(input.targetUserId || '').trim();
      const targetUser = this.data.users.find(u => u.id === targetId);
      if (!targetUser) {
        throw new Error('Selected staff member was not found.');
      }
      const pairIds = Array.from(new Set([input.createdBy, targetUser.id])).sort();
      const dmPairKey = pairIds.join('__');
      const existingDm = (this.data.adminChatRooms || []).find(
        r => r.type === 'dm' && r.dmPairKey === dmPairKey
      );
      if (existingDm) {
        return { room: this.formatRoomForViewer(existingDm, input.createdBy), created: false };
      }
      const newDm: AdminChatRoom = {
        id: `croom_dm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        type: 'dm',
        name: targetUser.name,
        topic: `Direct message`,
        createdBy: input.createdBy,
        createdByName: input.createdByName,
        memberIds: pairIds,
        dmPairKey,
        createdAt: now,
        updatedAt: now
      };
      this.data.adminChatRooms!.unshift(newDm);
      this.save();
      mongoUpsert('adminChatRooms', newDm.id, newDm).catch(() => {});
      return { room: this.formatRoomForViewer(newDm, input.createdBy), created: true };
    }

    const cleanName = String(input.name || '').trim().slice(0, 60);
    if (!cleanName) {
      throw new Error('Please enter a room name.');
    }
    const cleanTopic = typeof input.topic === 'string' ? input.topic.trim().slice(0, 180) : '';
    const roomType: AdminChatRoomType = input.type === 'private' ? 'private' : 'public';
    const validUserIds = new Set(this.data.users.map(u => u.id));
    const memberSet = new Set<string>([input.createdBy]);
    if (Array.isArray(input.memberIds)) {
      for (const uid of input.memberIds) {
        if (validUserIds.has(String(uid))) {
          memberSet.add(String(uid));
        }
      }
    }

    const room: AdminChatRoom = {
      id: `croom_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      type: roomType,
      name: cleanName,
      topic: cleanTopic,
      createdBy: input.createdBy,
      createdByName: input.createdByName,
      memberIds: Array.from(memberSet),
      createdAt: now,
      updatedAt: now
    };

    this.data.adminChatRooms!.unshift(room);
    this.markAdminChatRoomRead(room.id, input.createdBy);
    this.save();
    mongoUpsert('adminChatRooms', room.id, room).catch(() => {});
    return { room: this.formatRoomForViewer(room, input.createdBy), created: true };
  }

  public updateAdminChatRoom(
    roomId: string,
    actingUserId: string,
    actingUserRole: string,
    patch: { name?: string; topic?: string; memberIds?: string[] }
  ): AdminChatRoom {
    this.ensureMeetingArrays();
    const room = (this.data.adminChatRooms || []).find(r => r.id === roomId);
    if (!room) throw new Error('Chat room not found.');
    if (!this.canUserAccessAdminChatRoom(room, actingUserId)) {
      throw new Error('You do not have access to this room.');
    }
    if (room.type === 'dm') {
      throw new Error('Direct message threads cannot be renamed or edited.');
    }
    const isSuper = String(actingUserRole || '').toUpperCase().replace(/[\s-]+/g, '_') === 'SUPER_ADMIN';
    if (room.type === 'private' && room.createdBy !== actingUserId && !isSuper) {
      throw new Error('Only the room creator or Super Admin can modify private room settings.');
    }

    if (typeof patch.name === 'string' && patch.name.trim()) {
      room.name = patch.name.trim().slice(0, 60);
    }
    if (typeof patch.topic === 'string') {
      room.topic = patch.topic.trim().slice(0, 180);
    }
    if (Array.isArray(patch.memberIds) && room.type === 'private') {
      const validIds = new Set(this.data.users.map(u => u.id));
      const nextMembers = new Set<string>([room.createdBy]);
      for (const uid of patch.memberIds) {
        if (validIds.has(String(uid))) nextMembers.add(String(uid));
      }
      room.memberIds = Array.from(nextMembers);
    }
    room.updatedAt = new Date().toISOString();
    this.save();
    mongoUpsert('adminChatRooms', room.id, room).catch(() => {});
    return this.formatRoomForViewer(room, actingUserId);
  }

  public deleteAdminChatRoom(roomId: string, actingUserId: string, actingUserRole: string): boolean {
    this.ensureMeetingArrays();
    if (roomId === 'chat_room_general') {
      throw new Error('The default General Secretariat room cannot be deleted (you can clear its messages instead).');
    }
    const room = (this.data.adminChatRooms || []).find(r => r.id === roomId);
    if (!room) throw new Error('Chat room not found.');

    const normalizedRole = String(actingUserRole || '').toUpperCase().replace(/[\s-]+/g, '_');
    const isAdminOrSuper = normalizedRole === 'SUPER_ADMIN' || normalizedRole === 'ADMIN';
    const isDmParticipant = room.type === 'dm' && Array.isArray(room.memberIds) && room.memberIds.includes(actingUserId);

    if (room.createdBy !== actingUserId && !isAdminOrSuper && !isDmParticipant) {
      throw new Error('Only the room creator, DM participant, or Admin can delete this room.');
    }

    this.data.adminChatRooms = (this.data.adminChatRooms || []).filter(r => r.id !== roomId);
    this.data.adminChatMessages = (this.data.adminChatMessages || []).filter(m => m.roomId !== roomId);
    this.data.adminChatReadStates = (this.data.adminChatReadStates || []).filter(rs => rs.roomId !== roomId);
    this.save();

    mongoDelete('adminChatRooms', roomId).catch(() => {});
    mongoDeleteManyByRoomId('adminChatMessages', roomId).catch(() => {});
    mongoDeleteManyByRoomId('adminChatReadStates', roomId).catch(() => {});
    return true;
  }

  public clearAdminChatRoomMessages(roomId: string, actingUserId: string, actingUserRole: string): AdminChatRoom {
    this.ensureMeetingArrays();
    const room = (this.data.adminChatRooms || []).find(r => r.id === roomId);
    if (!room) throw new Error('Chat room not found.');
    const normalizedRole = String(actingUserRole || '').toUpperCase().replace(/[\s-]+/g, '_');
    const isAdminOrSuper = normalizedRole === 'SUPER_ADMIN' || normalizedRole === 'ADMIN';
    const isDmParticipant = room.type === 'dm' && Array.isArray(room.memberIds) && room.memberIds.includes(actingUserId);
    if (room.createdBy !== actingUserId && !isAdminOrSuper && !isDmParticipant) {
      throw new Error('Only the room creator or Admin can clear messages in this room.');
    }

    this.data.adminChatMessages = (this.data.adminChatMessages || []).filter(m => m.roomId !== roomId);
    room.lastMessageAt = undefined;
    room.lastMessagePreview = undefined;
    room.lastMessageSenderName = undefined;
    room.updatedAt = new Date().toISOString();
    this.save();

    mongoDeleteManyByRoomId('adminChatMessages', roomId).catch(() => {});
    mongoUpsert('adminChatRooms', room.id, room).catch(() => {});
    return room;
  }

  public getAdminChatMessages(
    roomId: string,
    userId: string,
    opts?: { limit?: number; before?: string }
  ): { messages: AdminChatMessage[]; hasMore: boolean } {
    this.ensureMeetingArrays();
    const room = this.getAdminChatRoomById(roomId);
    if (!this.canUserAccessAdminChatRoom(room, userId)) {
      throw new Error('Access denied to this chat room.');
    }
    const limit = Math.min(150, Math.max(10, Number(opts?.limit || 60)));
    let list = (this.data.adminChatMessages || [])
      .filter(m => m.roomId === roomId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    if (opts?.before) {
      list = list.filter(m => m.createdAt < opts.before!);
    }

    const hasMore = list.length > limit;
    const sliced = hasMore ? list.slice(list.length - limit) : list;

    const readStates = (this.data.adminChatReadStates || []).filter(rs => rs.roomId === roomId);
    const readMap = new Map<string, string>();
    for (const rs of readStates) {
      readMap.set(rs.userId, rs.lastReadAt);
    }

    const candidateUserIds = room.type === 'public'
      ? (this.data.users || []).map(u => u.id)
      : (room.memberIds || []);

    const enriched = sliced.map(m => {
      const seenBy: { userId: string; name: string; readAt: string }[] = [];
      for (const uid of candidateUserIds) {
        if (uid === m.senderId) continue;
        const lastRead = readMap.get(uid);
        if (lastRead && lastRead >= m.createdAt) {
          const userRec = (this.data.users || []).find(u => u.id === uid);
          if (userRec) {
            seenBy.push({
              userId: uid,
              name: userRec.name,
              readAt: lastRead
            });
          }
        }
      }
      return {
        ...m,
        seenBy
      };
    });

    return { messages: enriched, hasMore };
  }

  public addAdminChatMessage(
    roomId: string,
    sender: { userId: string; name: string; role: string; avatar?: string },
    payload: {
      text?: string;
      replyToId?: string;
      mentions?: string[];
      attachments?: AdminChatAttachment[];
    }
  ): { message: AdminChatMessage; room: AdminChatRoom } {
    this.ensureMeetingArrays();
    const room = (this.data.adminChatRooms || []).find(r => r.id === roomId);
    if (!this.canUserAccessAdminChatRoom(room, sender.userId)) {
      throw new Error('Access denied to this chat room.');
    }

    const cleanText = String(payload.text || '').trim().slice(0, 4000);
    const safeAttachments: AdminChatAttachment[] = Array.isArray(payload.attachments)
      ? payload.attachments.slice(0, 6).map(a => ({
          id: String(a.id || `att_${Date.now()}`),
          filename: path.basename(String(a.filename || '')),
          originalName: String(a.originalName || 'file').slice(0, 120),
          url: String(a.url || ''),
          mimeType: String(a.mimeType || 'application/octet-stream'),
          sizeBytes: Number(a.sizeBytes || 0),
          isImage: Boolean(a.isImage)
        }))
      : [];

    if (!cleanText && safeAttachments.length === 0) {
      throw new Error('Message text or an attachment is required.');
    }

    let replyToId: string | undefined;
    let replyToSenderName: string | undefined;
    let replyToSnippet: string | undefined;
    if (payload.replyToId) {
      const parent = (this.data.adminChatMessages || []).find(
        m => m.id === payload.replyToId && m.roomId === roomId && !m.deletedAt
      );
      if (parent) {
        replyToId = parent.id;
        replyToSenderName = parent.senderName;
        replyToSnippet = (parent.text || (parent.attachments?.length ? '[Attachment]' : '')).slice(0, 140);
      }
    }

    const validUserIds = new Set(this.data.users.map(u => u.id));
    const mentions = Array.isArray(payload.mentions)
      ? Array.from(new Set(payload.mentions.map(String).filter(uid => validUserIds.has(uid))))
      : [];

    const now = new Date().toISOString();
    const senderRecord = this.data.users.find(u => u.id === sender.userId);
    const msg: AdminChatMessage = {
      id: `cmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      roomId,
      senderId: sender.userId,
      senderName: senderRecord?.name || sender.name,
      senderRole: senderRecord?.role || sender.role,
      senderAvatar: senderRecord?.avatar || sender.avatar,
      text: cleanText,
      replyToId,
      replyToSenderName,
      replyToSnippet,
      mentions,
      attachments: safeAttachments,
      createdAt: now
    };

    this.data.adminChatMessages!.push(msg);

    const previewText = cleanText
      ? cleanText.slice(0, 90)
      : safeAttachments.length > 0
      ? `Sent ${safeAttachments.length} attachment${safeAttachments.length > 1 ? 's' : ''}`
      : 'New message';

    room!.lastMessageAt = now;
    room!.lastMessagePreview = previewText;
    room!.lastMessageSenderName = msg.senderName;
    room!.updatedAt = now;

    this.markAdminChatRoomRead(roomId, sender.userId, now);
    this.save();

    mongoUpsert('adminChatMessages', msg.id, msg).catch(() => {});
    mongoUpsert('adminChatRooms', room!.id, room!).catch(() => {});

    return { message: msg, room: room! };
  }

  public editAdminChatMessage(messageId: string, userId: string, newText: string): AdminChatMessage {
    this.ensureMeetingArrays();
    const msg = (this.data.adminChatMessages || []).find(m => m.id === messageId);
    if (!msg || msg.deletedAt) throw new Error('Message not found.');
    if (msg.senderId !== userId) throw new Error('You can only edit your own messages.');

    const clean = String(newText || '').trim().slice(0, 4000);
    if (!clean && (!msg.attachments || msg.attachments.length === 0)) {
      throw new Error('Message text cannot be empty.');
    }

    msg.text = clean;
    msg.editedAt = new Date().toISOString();
    this.save();
    mongoUpsert('adminChatMessages', msg.id, msg).catch(() => {});
    return msg;
  }

  public deleteAdminChatMessage(messageId: string, userId: string, userRole: string): AdminChatMessage {
    this.ensureMeetingArrays();
    const msg = (this.data.adminChatMessages || []).find(m => m.id === messageId);
    if (!msg) throw new Error('Message not found.');
    const normalizedRole = String(userRole || '').toUpperCase().replace(/[\s-]+/g, '_');
    const isAdminOrSuper = normalizedRole === 'SUPER_ADMIN' || normalizedRole === 'ADMIN';
    if (msg.senderId !== userId && !isAdminOrSuper) {
      throw new Error('You can only delete your own messages.');
    }
    msg.deletedAt = new Date().toISOString();
    msg.text = '';
    msg.attachments = [];
    msg.reactions = undefined;
    msg.pinnedAt = undefined;
    msg.pinnedById = undefined;
    msg.pinnedByName = undefined;
    this.save();
    mongoUpsert('adminChatMessages', msg.id, msg).catch(() => {});
    return msg;
  }

  public toggleAdminChatMessageReaction(messageId: string, userId: string, emoji: string): AdminChatMessage {
    this.ensureMeetingArrays();
    const msg = (this.data.adminChatMessages || []).find(m => m.id === messageId);
    if (!msg || msg.deletedAt) throw new Error('Message not found.');
    const room = this.getAdminChatRoomById(msg.roomId);
    if (!this.canUserAccessAdminChatRoom(room, userId)) {
      throw new Error('Access denied.');
    }
    const cleanEmoji = String(emoji || '').trim().slice(0, 12);
    if (!cleanEmoji) throw new Error('Invalid reaction emoji.');

    const reactions: Record<string, string[]> = { ...(msg.reactions || {}) };
    const currentUsers = Array.isArray(reactions[cleanEmoji]) ? [...reactions[cleanEmoji]] : [];
    const idx = currentUsers.indexOf(userId);
    if (idx >= 0) {
      currentUsers.splice(idx, 1);
    } else {
      currentUsers.push(userId);
    }
    if (currentUsers.length === 0) {
      delete reactions[cleanEmoji];
    } else {
      reactions[cleanEmoji] = currentUsers;
    }

    msg.reactions = reactions;
    this.save();
    mongoUpsert('adminChatMessages', msg.id, msg).catch(() => {});
    return msg;
  }

  public togglePinAdminChatMessage(
    messageId: string,
    userId: string,
    userName: string
  ): AdminChatMessage {
    this.ensureMeetingArrays();
    const msg = (this.data.adminChatMessages || []).find(m => m.id === messageId);
    if (!msg || msg.deletedAt) throw new Error('Message not found.');
    const room = this.getAdminChatRoomById(msg.roomId);
    if (!this.canUserAccessAdminChatRoom(room, userId)) {
      throw new Error('Access denied.');
    }

    if (msg.pinnedAt) {
      msg.pinnedAt = undefined;
      msg.pinnedById = undefined;
      msg.pinnedByName = undefined;
    } else {
      msg.pinnedAt = new Date().toISOString();
      msg.pinnedById = userId;
      msg.pinnedByName = userName;
    }

    this.save();
    mongoUpsert('adminChatMessages', msg.id, msg).catch(() => {});
    return msg;
  }

  public markAdminChatRoomRead(roomId: string, userId: string, readAtIso?: string): AdminChatReadState {
    this.ensureMeetingArrays();
    const now = readAtIso || new Date().toISOString();
    const stateId = `cread_${userId}__${roomId}`;
    let existing = (this.data.adminChatReadStates || []).find(
      rs => rs.userId === userId && rs.roomId === roomId
    );
    if (!existing) {
      existing = {
        id: stateId,
        userId,
        roomId,
        lastReadAt: now,
        updatedAt: now
      };
      this.data.adminChatReadStates!.push(existing);
    } else {
      existing.lastReadAt = now;
      existing.updatedAt = now;
    }
    this.save();
    mongoUpsert('adminChatReadStates', existing.id, existing).catch(() => {});
    return existing;
  }

  // --- Admin AI Assistant 3-Day Persisted Chat History ---
  public purgeExpiredAdminAiSessions(): number {
    this.ensureMeetingArrays();
    const retentionMs = 3 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const cutoffMs = nowMs - retentionMs;
    const prevList = this.data.adminAiSessions || [];
    if (prevList.length === 0) return 0;

    let changed = false;
    let deletedCount = 0;
    const surviving: AdminAiSession[] = [];

    for (const sess of prevList) {
      const expiresMs = sess.expiresAt ? new Date(sess.expiresAt).getTime() : NaN;
      const updatedMs = new Date(sess.updatedAt || sess.createdAt).getTime();
      const recentMsgs = (sess.messages || []).filter(m => {
        const t = new Date(m.timestamp).getTime();
        return !Number.isNaN(t) && t >= cutoffMs;
      });

      const isExpired =
        (!Number.isNaN(expiresMs) && expiresMs <= nowMs) ||
        Number.isNaN(updatedMs) ||
        updatedMs < cutoffMs ||
        recentMsgs.length === 0;

      if (isExpired) {
        changed = true;
        deletedCount++;
        mongoDelete('adminAiSessions', sess.id).catch(() => {});
        continue;
      }

      if (recentMsgs.length !== (sess.messages || []).length) {
        changed = true;
        const latestTs = recentMsgs[recentMsgs.length - 1]?.timestamp || sess.updatedAt;
        const updatedSess: AdminAiSession = {
          ...sess,
          messages: recentMsgs,
          updatedAt: latestTs,
          expiresAt: new Date(new Date(latestTs).getTime() + retentionMs).toISOString()
        };
        surviving.push(updatedSess);
        mongoUpsert('adminAiSessions', updatedSess.id, updatedSess).catch(() => {});
      } else {
        surviving.push(sess);
      }
    }

    if (changed) {
      this.data.adminAiSessions = surviving;
      this.save();
    }
    return deletedCount;
  }

  public getAdminAiSessions(userId: string): AdminAiSession[] {
    this.purgeExpiredAdminAiSessions();
    return (this.data.adminAiSessions || [])
      .filter(s => s.userId === userId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  public getAdminAiSessionById(id: string, userId: string): AdminAiSession | null {
    this.purgeExpiredAdminAiSessions();
    const cleanId = (id || '').trim();
    if (!cleanId) return null;
    return (this.data.adminAiSessions || []).find(s => s.id === cleanId && s.userId === userId) || null;
  }

  public appendAdminAiExchange(params: {
    sessionId?: string;
    userId: string;
    userName: string;
    userText: string;
    modelText: string;
    imageUrl?: string;
    pendingActionType?: string;
    executedActions?: any[];
  }): AdminAiSession {
    this.purgeExpiredAdminAiSessions();
    this.ensureMeetingArrays();
    const retentionMs = 3 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const cleanUserText = (params.userText || '').trim();
    const cleanModelText = (params.modelText || '').trim();
    const newMessages: AdminAiMessage[] = [];

    if (cleanUserText || params.imageUrl) {
      newMessages.push({
        id: `aimsg_u_${now}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: cleanUserText || (params.imageUrl ? 'Attached image' : ''),
        ...(params.imageUrl ? { imageUrl: params.imageUrl } : {}),
        timestamp: nowIso
      });
    }

    if (cleanModelText || (params.executedActions && params.executedActions.length > 0)) {
      newMessages.push({
        id: `aimsg_m_${now + 1}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'model',
        text: cleanModelText,
        ...(params.pendingActionType ? { pendingActionType: params.pendingActionType } : {}),
        ...(params.executedActions?.length ? { executedActions: params.executedActions } : {}),
        timestamp: new Date(now + 1).toISOString()
      });
    }

    const list = this.data.adminAiSessions!;
    const cleanSessionId = (params.sessionId || '').trim();
    const idx = cleanSessionId
      ? list.findIndex(s => s.id === cleanSessionId && s.userId === params.userId)
      : -1;

    if (idx !== -1) {
      const existing = list[idx];
      const updated: AdminAiSession = {
        ...existing,
        userName: params.userName || existing.userName,
        messages: [...(existing.messages || []), ...newMessages].slice(-120),
        updatedAt: nowIso,
        expiresAt
      };
      list[idx] = updated;
      this.save();
      mongoUpsert('adminAiSessions', updated.id, updated).catch(() => {});
      return updated;
    }

    const rawTitle = (cleanUserText || 'Image & Admin Task').replace(/\s+/g, ' ').trim();
    const title = rawTitle.length > 56 ? `${rawTitle.slice(0, 53)}...` : rawTitle;
    const generatedId = `aisess_${now}_${Math.random().toString(36).slice(2, 7)}`;

    const created: AdminAiSession = {
      id: generatedId,
      userId: params.userId,
      userName: params.userName || 'Admin',
      title: title || 'Admin AI Session',
      messages: newMessages,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt
    };

    list.unshift(created);
    if (list.length > 500) {
      const dropped = list.pop();
      if (dropped) mongoDelete('adminAiSessions', dropped.id).catch(() => {});
    }
    this.save();
    mongoUpsert('adminAiSessions', created.id, created).catch(() => {});
    return created;
  }

  public appendAdminAiActionConfirmation(params: {
    sessionId?: string;
    userId: string;
    modelText: string;
    executedAction: any;
  }): AdminAiSession | null {
    this.purgeExpiredAdminAiSessions();
    if (!params.sessionId) return null;
    const list = this.data.adminAiSessions || [];
    const idx = list.findIndex(s => s.id === params.sessionId && s.userId === params.userId);
    if (idx === -1) return null;

    const retentionMs = 3 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresAt = new Date(now + retentionMs).toISOString();

    const msg: AdminAiMessage = {
      id: `aimsg_c_${now}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'model',
      text: params.modelText,
      executedActions: params.executedAction ? [params.executedAction] : undefined,
      timestamp: nowIso
    };

    const existing = list[idx];
    const updated: AdminAiSession = {
      ...existing,
      messages: [...(existing.messages || []), msg].slice(-120),
      updatedAt: nowIso,
      expiresAt
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('adminAiSessions', updated.id, updated).catch(() => {});
    return updated;
  }

  public deleteAdminAiSession(id: string, userId: string): boolean {
    this.purgeExpiredAdminAiSessions();
    const list = this.data.adminAiSessions || [];
    const exists = list.some(s => s.id === id && s.userId === userId);
    if (!exists) return false;
    this.data.adminAiSessions = list.filter(s => !(s.id === id && s.userId === userId));
    this.save();
    mongoDelete('adminAiSessions', id).catch(() => {});
    return true;
  }

  public clearAdminAiSessions(userId: string): number {
    this.purgeExpiredAdminAiSessions();
    const list = this.data.adminAiSessions || [];
    const toDelete = list.filter(s => s.userId === userId);
    if (toDelete.length === 0) return 0;
    this.data.adminAiSessions = list.filter(s => s.userId !== userId);
    this.save();
    for (const s of toDelete) {
      mongoDelete('adminAiSessions', s.id).catch(() => {});
    }
    return toDelete.length;
  }

  // ----------------------------------------------------
  // WEB PUSH VAPID KEYS & SUBSCRIPTIONS
  // ----------------------------------------------------

  public getOrCreateVapidKeys(): { publicKey: string; privateKey: string } {
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv };
    }
    if (
      this.data.vapidKeys &&
      typeof this.data.vapidKeys.publicKey === 'string' &&
      typeof this.data.vapidKeys.privateKey === 'string' &&
      this.data.vapidKeys.publicKey.length > 20 &&
      this.data.vapidKeys.privateKey.length > 20
    ) {
      return this.data.vapidKeys;
    }
    const generated = webpush.generateVAPIDKeys();
    this.data.vapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey
    };
    this.save();
    mongoUpsert('settings', 'vapid_keys', this.data.vapidKeys).catch(() => {});
    return this.data.vapidKeys;
  }

  public upsertPushSubscription(input: {
    userId: string;
    userName: string;
    userRole: string;
    endpoint: string;
    keys: { p256dh: string; auth: string };
    notifyMode?: 'all' | 'mentions' | 'muted';
    notifyApplications?: boolean;
    userAgent?: string;
  }): AdminPushSubscription {
    if (!Array.isArray(this.data.pushSubscriptions)) {
      this.data.pushSubscriptions = [];
    }
    const now = new Date().toISOString();
    const cleanEndpoint = String(input.endpoint || '').trim();
    const idx = this.data.pushSubscriptions.findIndex(s => s.endpoint === cleanEndpoint);

    if (idx !== -1) {
      const existing = this.data.pushSubscriptions[idx];
      const updated: AdminPushSubscription = {
        ...existing,
        userId: input.userId,
        userName: input.userName,
        userRole: input.userRole,
        keys: input.keys,
        notifyMode: input.notifyMode || existing.notifyMode || 'all',
        notifyApplications:
          input.notifyApplications !== undefined
            ? input.notifyApplications
            : existing.notifyApplications !== undefined
            ? existing.notifyApplications
            : true,
        userAgent: input.userAgent || existing.userAgent,
        updatedAt: now
      };
      this.data.pushSubscriptions[idx] = updated;
      this.save();
      mongoUpsert('pushSubscriptions', updated.id, updated).catch(() => {});
      return updated;
    }

    const created: AdminPushSubscription = {
      id: `push_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userId: input.userId,
      userName: input.userName,
      userRole: input.userRole,
      endpoint: cleanEndpoint,
      keys: input.keys,
      notifyMode: input.notifyMode || 'all',
      notifyApplications: input.notifyApplications !== undefined ? input.notifyApplications : true,
      userAgent: input.userAgent,
      createdAt: now,
      updatedAt: now
    };
    this.data.pushSubscriptions.push(created);
    if (this.data.pushSubscriptions.length > 500) {
      const dropped = this.data.pushSubscriptions.shift();
      if (dropped) mongoDelete('pushSubscriptions', dropped.id).catch(() => {});
    }
    this.save();
    mongoUpsert('pushSubscriptions', created.id, created).catch(() => {});
    return created;
  }

  public updatePushPreferencesForUser(
    userId: string,
    patch: { notifyMode?: 'all' | 'mentions' | 'muted'; notifyApplications?: boolean }
  ): number {
    if (!Array.isArray(this.data.pushSubscriptions)) return 0;
    let count = 0;
    const now = new Date().toISOString();
    this.data.pushSubscriptions = this.data.pushSubscriptions.map(sub => {
      if (sub.userId !== userId) return sub;
      count += 1;
      const updated: AdminPushSubscription = {
        ...sub,
        notifyMode: patch.notifyMode !== undefined ? patch.notifyMode : sub.notifyMode,
        notifyApplications:
          patch.notifyApplications !== undefined ? patch.notifyApplications : sub.notifyApplications,
        updatedAt: now
      };
      mongoUpsert('pushSubscriptions', updated.id, updated).catch(() => {});
      return updated;
    });
    if (count > 0) this.save();
    return count;
  }

  public removePushSubscriptionByEndpoint(endpoint: string): boolean {
    if (!Array.isArray(this.data.pushSubscriptions)) return false;
    const target = this.data.pushSubscriptions.find(s => s.endpoint === endpoint);
    if (!target) return false;
    this.data.pushSubscriptions = this.data.pushSubscriptions.filter(s => s.endpoint !== endpoint);
    this.save();
    mongoDelete('pushSubscriptions', target.id).catch(() => {});
    return true;
  }

  public getPushSubscriptionsForUser(userId: string): AdminPushSubscription[] {
    return (this.data.pushSubscriptions || []).filter(s => s.userId === userId);
  }

  public getPushSubscriptionsForUsers(userIds?: string[]): AdminPushSubscription[] {
    const list = this.data.pushSubscriptions || [];
    if (!userIds) return list;
    const set = new Set(userIds);
    return list.filter(s => set.has(s.userId));
  }

  public getPushSubscriptionsForRoles(roles: string[], excludeUserId?: string): AdminPushSubscription[] {
    const normRoles = new Set(roles.map(r => String(r).toUpperCase().replace(/[\s-]+/g, '_')));
    const activeUsers = new Map(this.data.users.map(u => [u.id, u]));
    return (this.data.pushSubscriptions || []).filter(sub => {
      if (excludeUserId && sub.userId === excludeUserId) return false;
      const user = activeUsers.get(sub.userId);
      if (!user) return false;
      const roleNorm = String(user.role || sub.userRole || '').toUpperCase().replace(/[\s-]+/g, '_');
      if (roleNorm === 'SUPER_ADMIN' || roleNorm === 'SUPERADMIN') return true;
      return normRoles.has(roleNorm);
    });
  }

  // --- Designation & Leadership Applications ---
  public getPublicDesignations(): DesignationConfig[] {
    this.ensureMeetingArrays();
    return (this.data.designationsConfig || [])
      .filter(d => d.isActive && !d.isRestricted && !isRestrictedDesignationTitle(d.title))
      .sort((a, b) => a.displayOrder - b.displayOrder || a.title.localeCompare(b.title));
  }

  public getAllDesignationsConfig(): DesignationConfig[] {
    this.ensureMeetingArrays();
    return [...(this.data.designationsConfig || [])].sort(
      (a, b) => Number(a.isRestricted) - Number(b.isRestricted) || a.displayOrder - b.displayOrder || a.title.localeCompare(b.title)
    );
  }

  public createDesignationConfig(input: {
    title: string;
    track: DesignationTrack;
    description?: string;
    isActive?: boolean;
  }): { item?: DesignationConfig; error?: string; statusCode?: number } {
    this.ensureMeetingArrays();
    const cleanTitle = input.title.trim();
    if (isRestrictedDesignationTitle(cleanTitle)) {
      return {
        error: `"${cleanTitle}" is permanently excluded from public applications and cannot be added.`,
        statusCode: 403
      };
    }
    const norm = normalizeDesignationTitle(cleanTitle);
    const exists = (this.data.designationsConfig || []).some(d => normalizeDesignationTitle(d.title) === norm);
    if (exists) {
      return { error: `A designation named "${cleanTitle}" already exists.`, statusCode: 409 };
    }
    const now = new Date().toISOString();
    const maxOrder = (this.data.designationsConfig || [])
      .filter(d => !d.isRestricted && d.track === input.track)
      .reduce((max, d) => Math.max(max, d.displayOrder), input.track === 'city' ? 0 : 10);
    const item: DesignationConfig = {
      id: `des_${crypto.randomBytes(6).toString('hex')}`,
      title: cleanTitle,
      track: input.track,
      description: (input.description || '').trim(),
      isActive: input.isActive !== false,
      isRestricted: false,
      displayOrder: maxOrder + 1,
      createdAt: now,
      updatedAt: now
    };
    this.data.designationsConfig!.push(item);
    this.save();
    mongoUpsert('designationsConfig', item.id, item).catch(() => {});
    return { item };
  }

  public updateDesignationConfig(
    id: string,
    updates: { title?: string; track?: DesignationTrack; description?: string; isActive?: boolean }
  ): { item?: DesignationConfig; error?: string; statusCode?: number } {
    this.ensureMeetingArrays();
    const list = this.data.designationsConfig || [];
    const idx = list.findIndex(d => d.id === id);
    if (idx === -1) return { error: 'Designation not found.', statusCode: 404 };
    const existing = list[idx];
    if (existing.isRestricted || isRestrictedDesignationTitle(existing.title)) {
      return {
        error: `"${existing.title}" is hard-locked as a restricted governance role and cannot be enabled or modified.`,
        statusCode: 403
      };
    }
    let nextTitle = existing.title;
    if (typeof updates.title === 'string') {
      const cleanTitle = updates.title.trim();
      if (isRestrictedDesignationTitle(cleanTitle)) {
        return {
          error: `Cannot rename role to restricted title "${cleanTitle}".`,
          statusCode: 403
        };
      }
      const norm = normalizeDesignationTitle(cleanTitle);
      const conflict = list.some(d => d.id !== id && normalizeDesignationTitle(d.title) === norm);
      if (conflict) {
        return { error: `Another designation named "${cleanTitle}" already exists.`, statusCode: 409 };
      }
      nextTitle = cleanTitle;
    }
    const updated: DesignationConfig = {
      ...existing,
      title: nextTitle,
      track: updates.track || existing.track,
      description: updates.description !== undefined ? updates.description.trim() : existing.description,
      isActive: updates.isActive !== undefined ? Boolean(updates.isActive) : existing.isActive,
      isRestricted: false,
      updatedAt: new Date().toISOString()
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('designationsConfig', updated.id, updated).catch(() => {});
    return { item: updated };
  }

  public deleteDesignationConfig(id: string): { ok: boolean; error?: string; statusCode?: number; removed?: DesignationConfig } {
    this.ensureMeetingArrays();
    const list = this.data.designationsConfig || [];
    const target = list.find(d => d.id === id);
    if (!target) return { ok: false, error: 'Designation not found.', statusCode: 404 };
    if (target.isRestricted || isRestrictedDesignationTitle(target.title)) {
      return { ok: false, error: 'Restricted governance role locks cannot be removed.', statusCode: 403 };
    }
    this.data.designationsConfig = list.filter(d => d.id !== id);
    this.save();
    mongoDelete('designationsConfig', id).catch(() => {});
    return { ok: true, removed: target };
  }

  private generateUniqueDesignationRefCode(): string {
    const year = new Date().getFullYear();
    const existing = new Set((this.data.designationApplications || []).map(a => a.referenceCode.toUpperCase()));
    for (let i = 0; i < 40; i++) {
      const code = `NGX-${year}-${crypto.randomInt(1000, 9999)}`;
      if (!existing.has(code)) return code;
    }
    return `NGX-${year}-${Date.now().toString().slice(-5)}`;
  }

  public findDuplicateDesignationApplication(
    email: string,
    phone: string,
    designation: string
  ): { application: DesignationApplication; matchedBy: 'email' | 'phone' | 'both' } | null {
    this.ensureMeetingArrays();
    const cleanEmail = email.trim().toLowerCase();
    const rawDigits = phone.replace(/\D/g, '');
    const cleanPhoneDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : '';
    const normRole = normalizeDesignationTitle(designation);

    let matchedApp: DesignationApplication | null = null;
    let matchedEmail = false;
    let matchedPhone = false;

    for (const a of this.data.designationApplications || []) {
      if (a.status === 'rejected') continue;
      if (normalizeDesignationTitle(a.designation) !== normRole) continue;
      const emailMatch = Boolean(cleanEmail && a.email.trim().toLowerCase() === cleanEmail);
      const aDigits = a.phone.replace(/\D/g, '');
      const aNormPhone = aDigits.length >= 10 ? aDigits.slice(-10) : '';
      const phoneMatch = Boolean(cleanPhoneDigits && aNormPhone && aNormPhone === cleanPhoneDigits);
      if (emailMatch || phoneMatch) {
        if (!matchedApp) matchedApp = a;
        if (emailMatch) matchedEmail = true;
        if (phoneMatch) matchedPhone = true;
      }
    }

    if (!matchedApp) return null;
    const matchedBy: 'email' | 'phone' | 'both' =
      matchedEmail && matchedPhone ? 'both' : matchedEmail ? 'email' : 'phone';
    return { application: matchedApp, matchedBy };
  }

  public createDesignationApplication(input: {
    fullName: string;
    phone: string;
    email: string;
    city: string;
    socialProfile?: string;
    track: DesignationTrack;
    designation: string;
    yearsExperience?: number | null;
    experienceDetails: string;
    reasons: string;
    proposedChanges: string;
    teamLeadershipPlan: string;
    additionalDetails?: string;
    consentAccepted: boolean;
  }): DesignationApplication {
    this.ensureMeetingArrays();
    if (isRestrictedDesignationTitle(input.designation)) {
      throw new Error(`Designation "${input.designation}" is excluded from public applications.`);
    }
    const now = new Date().toISOString();
    const appItem: DesignationApplication = {
      id: `dapp_${crypto.randomBytes(8).toString('hex')}`,
      referenceCode: this.generateUniqueDesignationRefCode(),
      fullName: input.fullName.trim(),
      phone: input.phone.trim(),
      email: input.email.trim().toLowerCase(),
      city: input.city.trim(),
      socialProfile: input.socialProfile ? input.socialProfile.trim() : '',
      track: input.track,
      designation: input.designation.trim(),
      yearsExperience: input.yearsExperience ?? null,
      experienceDetails: input.experienceDetails.trim(),
      reasons: input.reasons.trim(),
      proposedChanges: input.proposedChanges.trim(),
      teamLeadershipPlan: input.teamLeadershipPlan.trim(),
      additionalDetails: input.additionalDetails ? input.additionalDetails.trim() : '',
      consentAccepted: true,
      status: 'pending',
      score: null,
      adminNotes: '',
      createdAt: now,
      updatedAt: now
    };
    this.data.designationApplications!.unshift(appItem);
    this.save();
    mongoUpsert('designationApplications', appItem.id, appItem).catch(() => {});
    return appItem;
  }

  public getDesignationApplicationById(id: string): DesignationApplication | null {
    this.ensureMeetingArrays();
    return (this.data.designationApplications || []).find(a => a.id === id) || null;
  }

  public getDesignationApplicationByRefCode(refCode: string): DesignationApplication | null {
    this.ensureMeetingArrays();
    const clean = String(refCode || '').trim().toUpperCase();
    if (!clean) return null;
    return (this.data.designationApplications || []).find(a => a.referenceCode.toUpperCase() === clean) || null;
  }

  public getDesignationApplications(filters: {
    search?: string;
    track?: string;
    designation?: string;
    city?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  } = {}): {
    items: DesignationApplication[];
    allFiltered: DesignationApplication[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    stats: DesignationApplicationsStats;
    filterOptions: { designations: string[]; cities: string[] };
  } {
    this.ensureMeetingArrays();
    const all = this.data.designationApplications || [];

    // Global KPI stats across all designation applications
    const cityCounts = new Map<string, number>();
    const designationSet = new Set<string>();
    let pending = 0;
    let under_review = 0;
    let shortlisted = 0;
    let approved = 0;
    let rejected = 0;
    let cityTrack = 0;
    let coreTrack = 0;

    for (const a of all) {
      if (a.status === 'pending') pending++;
      else if (a.status === 'under_review') under_review++;
      else if (a.status === 'shortlisted') shortlisted++;
      else if (a.status === 'approved') approved++;
      else if (a.status === 'rejected') rejected++;

      if (a.track === 'city') cityTrack++;
      else coreTrack++;

      if (a.city) cityCounts.set(a.city, (cityCounts.get(a.city) || 0) + 1);
      if (a.designation) designationSet.add(a.designation);
    }

    const topCities = Array.from(cityCounts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
      .slice(0, 6);

    const search = (filters.search || '').trim().toLowerCase();
    const track = (filters.track || '').trim().toLowerCase();
    const designation = (filters.designation || '').trim().toLowerCase();
    const city = (filters.city || '').trim().toLowerCase();
    const status = (filters.status || '').trim().toLowerCase();
    const dateFromMs = filters.dateFrom ? Date.parse(`${filters.dateFrom}T00:00:00.000Z`) : NaN;
    const dateToMs = filters.dateTo ? Date.parse(`${filters.dateTo}T23:59:59.999Z`) : NaN;

    const allFiltered = all.filter(a => {
      if (track && track !== 'all' && a.track !== track) return false;
      if (designation && designation !== 'all' && a.designation.toLowerCase() !== designation) return false;
      if (city && city !== 'all' && a.city.toLowerCase() !== city) return false;
      if (status && status !== 'all' && a.status !== status) return false;
      if (!Number.isNaN(dateFromMs) || !Number.isNaN(dateToMs)) {
        const createdMs = Date.parse(a.createdAt);
        if (!Number.isNaN(dateFromMs) && createdMs < dateFromMs) return false;
        if (!Number.isNaN(dateToMs) && createdMs > dateToMs) return false;
      }
      if (search) {
        const haystack = [
          a.referenceCode,
          a.fullName,
          a.phone,
          a.email,
          a.city,
          a.designation
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const limit = Math.min(Math.max(Number(filters.limit) || 20, 1), 200);
    const total = allFiltered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(Math.max(Number(filters.page) || 1, 1), totalPages);
    const start = (page - 1) * limit;
    const items = allFiltered.slice(start, start + limit);

    return {
      items,
      allFiltered,
      total,
      page,
      limit,
      totalPages,
      stats: {
        total: all.length,
        pending,
        under_review,
        shortlisted,
        approved,
        rejected,
        cityTrack,
        coreTrack,
        topCities
      },
      filterOptions: {
        designations: Array.from(designationSet).sort((a, b) => a.localeCompare(b)),
        cities: Array.from(cityCounts.keys()).sort((a, b) => a.localeCompare(b))
      }
    };
  }

  public updateDesignationApplication(
    id: string,
    updates: { status?: DesignationApplicationStatus; adminNotes?: string; score?: number | null },
    reviewerName: string
  ): DesignationApplication | null {
    this.ensureMeetingArrays();
    const list = this.data.designationApplications || [];
    const idx = list.findIndex(a => a.id === id);
    if (idx === -1) return null;
    const existing = list[idx];
    const now = new Date().toISOString();
    const updated: DesignationApplication = {
      ...existing,
      status: updates.status || existing.status,
      adminNotes: updates.adminNotes !== undefined ? updates.adminNotes.trim() : existing.adminNotes,
      score: updates.score !== undefined ? updates.score : existing.score,
      reviewedBy: reviewerName || existing.reviewedBy,
      reviewedAt: now,
      updatedAt: now
    };
    list[idx] = updated;
    this.save();
    mongoUpsert('designationApplications', updated.id, updated).catch(() => {});
    return updated;
  }

  public deleteDesignationApplication(id: string): DesignationApplication | null {
    this.ensureMeetingArrays();
    const list = this.data.designationApplications || [];
    const target = list.find(a => a.id === id);
    if (!target) return null;
    this.data.designationApplications = list.filter(a => a.id !== id);
    this.save();
    mongoDelete('designationApplications', id).catch(() => {});
    return target;
  }
}

export const db = new Database();


