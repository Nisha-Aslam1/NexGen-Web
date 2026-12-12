import crypto from 'crypto';
import { Type, GenerateContentResponse } from '@google/genai';
import type { FunctionDeclaration, Content } from '@google/genai';
import { db } from './db.ts';
import { listAdminDrafts, publishAdminDraft } from './drafts.ts';
import { getRealtimeInsights, getMongoStatus } from './mongo.ts';
import type { AnalyticsRange } from './mongo.ts';
import { sendCouncilEmail, parseRecipientList } from './email.ts';
import { getGeminiClient, SUPPORT_AI_MODEL } from './supportAi.ts';
import { sanitizeRichHtmlServer } from '../src/lib/richText.ts';
import type {
  DraftContentType,
  PaymentStatus,
  PaymentSourceType,
  EventRegistrationStatus,
  ProgramRegistrationStatus,
  EventCertificateCategory,
  Role
} from '../src/types.ts';

function isSuperAdminRole(role?: string): boolean {
  return String(role || '').toUpperCase().replace(/[\s-]+/g, '_') === 'SUPER_ADMIN';
}

function assertSuperAdmin(adminUser: AdminIdentity, featureName: string) {
  if (!isSuperAdminRole(adminUser.role)) {
    throw new Error(`Access denied: Only a Super Administrator can access or modify ${featureName}.`);
  }
}

export type AdminAiAction = {
  type: string;
  args: Record<string, any>;
};

export type AdminIdentity = {
  userId: string;
  name: string;
  role: string;
};

export interface PendingAdminAiAction {
  id: string;
  type: string;
  operation: 'create' | 'update' | 'publish' | 'delete';
  module: string;
  targetId?: string;
  targetLabel?: string;
  args: Record<string, any>;
  expiresAt: string;
}

const pendingActions = new Map<
  string,
  {
    userId: string;
    action: AdminAiAction;
    meta: Omit<PendingAdminAiAction, 'id' | 'args' | 'expiresAt'>;
    expiresAt: number;
  }
>();
const ACTION_TTL_MS = 5 * 60 * 1000;
const MODEL_CANDIDATES = [SUPPORT_AI_MODEL, 'gemini-3.1-flash-lite'] as const;
const unavailableModels = new Set<string>();

const declarations: FunctionDeclaration[] = [
  // =========================================================================
  // 1. READ / INSPECTION TOOLS (FULL ADMIN PANEL VISIBILITY)
  // =========================================================================
  {
    name: 'get_admin_dashboard_overview',
    description:
      'Read live Admin Dashboard statistics and counts across all modules: Draft Center, Events, News, Programs, Team, Gallery, FAQs, Volunteer Applications, Volunteers, Membership Applications, Official Members, Inquiries, Donations, Payments, Payment Alerts, ID Cards, Appointment Letters, Registrations, E-Certificates, Support Chats, Email Logs, Short Links, and Meetings.',
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: 'list_admin_records',
    description:
      'Search and list existing records from ANY Admin Panel module so you can inspect IDs, statuses, images, and fields before answering questions or preparing edits. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        module: {
          type: Type.STRING,
          description:
            'Module to query: programs, events, news, team, gallery, faqs, drafts, applications, volunteers, memberships, members, inquiries, donations, payments, payment_alerts, payment_config, id_cards, appointment_letters, eligible_appointees, signatories, event_registrations, program_registrations, event_certificates, support_conversations, email_logs, short_links, meetings, team_chat, users (Super Admin only), or settings.'
        },
        search: { type: Type.STRING, description: 'Optional keyword filter (title, name, email, referenceCode, slug, invoiceNumber).' },
        status: { type: Type.STRING, description: 'Optional status filter (e.g. Draft, Published, Upcoming, Pending, Approved, Verified, Active, Open, Resolved).' },
        limit: { type: Type.NUMBER, description: 'Max records to return (1-60, default 25).' }
      },
      required: ['module']
    }
  },
  {
    name: 'get_admin_record',
    description:
      'Fetch complete current details of a single existing record by module and ID (or slug/referenceCode/invoiceNumber/letterNumber/exact title) before updating or deleting it. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        module: {
          type: Type.STRING,
          description:
            'Module: event, news, program, team, gallery, faq, application, volunteer, membership, member, inquiry, donation, payment, payment_alert, payment_config, id_card, appointment_letter, signatory, event_registration, program_registration, event_certificate, meeting, support_conversation, email_log, short_link, team_chat, user (Super Admin only), or settings.'
        },
        id: { type: Type.STRING, description: 'Record ID, slug, referenceCode, invoiceNumber, letterNumber, certificateCode, short code, roomId, or exact title/name.' }
      },
      required: ['module', 'id']
    }
  },
  {
    name: 'get_analytics_summary',
    description:
      'Read live website visitor analytics, traffic impressions, active visitors, top pages, acquisition channels, device stats, city distribution, and intake conversion metrics. Read-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        range: { type: Type.STRING, description: 'Timeframe: 1h, 24h (default), 7d, 30d, or all.' },
        includeAdmin: { type: Type.BOOLEAN, description: 'Include admin panel visits (default false = public visitors only).' }
      }
    }
  },
  {
    name: 'get_database_overview',
    description:
      'Super Admin only: Read safe database storage statistics, collection record counts, and MongoDB connection health without exposing secrets or URIs. Read-only.',
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: 'query_activity_logs',
    description: 'Read recent admin audit activity logs. This tool is read-only.',
    parameters: { type: Type.OBJECT, properties: { limit: { type: Type.NUMBER } } }
  },

  // =========================================================================
  // 2. EVENTS (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_event',
    description:
      'Prepare a new event for admin confirmation. Set publish=true only when explicitly asked to publish immediately; otherwise save as Draft.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        category: { type: Type.STRING },
        date: { type: Type.STRING, description: 'YYYY-MM-DD format' },
        time: { type: Type.STRING },
        location: { type: Type.STRING },
        description: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        isVirtual: { type: Type.BOOLEAN },
        capacity: { type: Type.NUMBER },
        showCapacity: { type: Type.BOOLEAN },
        waitlistEnabled: { type: Type.BOOLEAN },
        registrationUrl: { type: Type.STRING },
        publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'date', 'time', 'location', 'description']
    }
  },
  {
    name: 'update_event',
    description:
      'Prepare an edit/update to an EXISTING event by ID (or slug/title). Supply only the fields to change; existing unspecified fields remain intact.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Existing event ID (preferred) or exact slug/title.' },
        title: { type: Type.STRING },
        slug: { type: Type.STRING },
        category: { type: Type.STRING },
        date: { type: Type.STRING },
        time: { type: Type.STRING },
        location: { type: Type.STRING },
        description: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        isVirtual: { type: Type.BOOLEAN },
        capacity: { type: Type.NUMBER },
        showCapacity: { type: Type.BOOLEAN },
        waitlistEnabled: { type: Type.BOOLEAN },
        registrationUrl: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Upcoming, Past, or Draft' }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 3. NEWS & ANNOUNCEMENTS (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_news',
    description:
      'Prepare a new news article for admin confirmation. Set publish=true only when explicitly asked to publish immediately; otherwise save as Draft.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        slug: { type: Type.STRING },
        category: { type: Type.STRING },
        summary: { type: Type.STRING },
        content: { type: Type.STRING },
        author: { type: Type.STRING },
        authorRole: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        publishedAt: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        seoTitle: { type: Type.STRING },
        seoDescription: { type: Type.STRING },
        featured: { type: Type.BOOLEAN },
        publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'summary', 'content']
    }
  },
  {
    name: 'update_news',
    description:
      'Prepare an edit/update to an EXISTING news article by ID (or slug/title). Supply only the fields to change.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Existing news ID (preferred) or exact slug/title.' },
        title: { type: Type.STRING },
        slug: { type: Type.STRING },
        category: { type: Type.STRING },
        summary: { type: Type.STRING },
        content: { type: Type.STRING },
        author: { type: Type.STRING },
        authorRole: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        publishedAt: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        seoTitle: { type: Type.STRING },
        seoDescription: { type: Type.STRING },
        featured: { type: Type.BOOLEAN },
        status: { type: Type.STRING, description: 'Published or Draft' }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 4. PROGRAMS (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_program',
    description:
      'Prepare a new program for admin confirmation. Set publish=true only when explicitly asked to publish; otherwise save as Draft.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        slug: { type: Type.STRING },
        category: { type: Type.STRING },
        shortDescription: { type: Type.STRING },
        fullDescription: { type: Type.STRING },
        targetAudience: { type: Type.STRING },
        startDate: { type: Type.STRING },
        endDate: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        curriculumHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
        applicationStatus: { type: Type.STRING, description: 'open, coming_soon, or closed' },
        applyButtonText: { type: Type.STRING },
        applicationStatusNote: { type: Type.STRING },
        capacity: { type: Type.NUMBER },
        showCapacity: { type: Type.BOOLEAN },
        waitlistEnabled: { type: Type.BOOLEAN },
        featured: { type: Type.BOOLEAN },
        publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'shortDescription', 'fullDescription']
    }
  },
  {
    name: 'update_program',
    description:
      'Prepare an edit/update to an EXISTING program by ID (or slug/title). Supply only the fields to change.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Existing program ID (preferred) or exact slug/title.' },
        title: { type: Type.STRING },
        slug: { type: Type.STRING },
        category: { type: Type.STRING },
        shortDescription: { type: Type.STRING },
        fullDescription: { type: Type.STRING },
        targetAudience: { type: Type.STRING },
        startDate: { type: Type.STRING },
        endDate: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        curriculumHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
        applicationStatus: { type: Type.STRING, description: 'open, coming_soon, or closed' },
        applyButtonText: { type: Type.STRING },
        applicationStatusNote: { type: Type.STRING },
        capacity: { type: Type.NUMBER },
        showCapacity: { type: Type.BOOLEAN },
        waitlistEnabled: { type: Type.BOOLEAN },
        featured: { type: Type.BOOLEAN },
        status: { type: Type.STRING, description: 'Published, Draft, or Archived' }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 5. TEAM MEMBERS (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_team_member',
    description:
      'Prepare a new team profile for admin review. Set publish=true only when explicitly asked; otherwise save as inactive draft in Draft Center.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        position: { type: Type.STRING },
        department: { type: Type.STRING },
        bio: { type: Type.STRING },
        email: { type: Type.STRING },
        linkedinUrl: { type: Type.STRING },
        twitterUrl: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER },
        publish: { type: Type.BOOLEAN }
      },
      required: ['name', 'position', 'department', 'bio']
    }
  },
  {
    name: 'update_team_member',
    description: 'Prepare an edit/update to an EXISTING team member profile by ID (or exact name).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Existing team member ID or exact full name.' },
        name: { type: Type.STRING },
        position: { type: Type.STRING },
        department: { type: Type.STRING },
        bio: { type: Type.STRING },
        email: { type: Type.STRING },
        linkedinUrl: { type: Type.STRING },
        twitterUrl: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER },
        active: { type: Type.BOOLEAN }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 6. FAQS (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_faq',
    description:
      'Prepare a new FAQ entry for admin review. Set publish=true only when explicitly asked; otherwise save as hidden draft in Draft Center.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: { type: Type.STRING },
        question: { type: Type.STRING },
        answer: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER },
        publish: { type: Type.BOOLEAN }
      },
      required: ['question', 'answer']
    }
  },
  {
    name: 'update_faq',
    description: 'Prepare an edit/update to an EXISTING FAQ entry by ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        category: { type: Type.STRING },
        question: { type: Type.STRING },
        answer: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER },
        active: { type: Type.BOOLEAN }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 7. GALLERY (CREATE + EDIT)
  // =========================================================================
  {
    name: 'create_gallery_item',
    description: 'Prepare a new Photo Gallery item with an uploaded /uploads/ or HTTPS image URL.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        category: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        caption: { type: Type.STRING },
        date: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER }
      },
      required: ['title', 'category', 'imageUrl']
    }
  },
  {
    name: 'update_gallery_item',
    description: 'Prepare an edit/update to an EXISTING gallery photo entry by ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        title: { type: Type.STRING },
        category: { type: Type.STRING },
        imageUrl: { type: Type.STRING },
        imageAlt: { type: Type.STRING },
        caption: { type: Type.STRING },
        date: { type: Type.STRING },
        displayOrder: { type: Type.NUMBER }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 8. DRAFT CENTER PUBLISH + FULL WEBSITE SETTINGS
  // =========================================================================
  {
    name: 'publish_draft',
    description: 'Publish an existing unpublished item from Draft Center live to the website.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: { type: Type.STRING, description: 'event, news, program, team, or faq' },
        id: { type: Type.STRING }
      },
      required: ['type', 'id']
    }
  },
  {
    name: 'update_settings',
    description:
      'Prepare an update to global Website Settings (organization name, tagline, hero copy, mission/vision/history, announcement banner, contact info, footer, SEO/Google IDs, visibility toggles, impact stats, email identity, social links, WhatsApp group links).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        organizationName: { type: Type.STRING },
        tagline: { type: Type.STRING },
        heroHeading: { type: Type.STRING },
        heroSubheading: { type: Type.STRING },
        heroTitle: { type: Type.STRING },
        heroSubtitle: { type: Type.STRING },
        missionStatement: { type: Type.STRING },
        visionStatement: { type: Type.STRING },
        historyStatement: { type: Type.STRING },
        primaryDomains: { type: Type.STRING },
        contactEmail: { type: Type.STRING },
        contactPhone: { type: Type.STRING },
        officeAddress: { type: Type.STRING },
        directoryHeading: { type: Type.STRING },
        directoryHeadquarters: { type: Type.STRING },
        registrationNumber: { type: Type.STRING },
        footerHeading: { type: Type.STRING },
        footerSubheading: { type: Type.STRING },
        footerDescription: { type: Type.STRING },
        footerOfficeHours: { type: Type.STRING },
        footerCopyrightText: { type: Type.STRING },
        footerBadgeText: { type: Type.STRING },
        announcementBannerEnabled: { type: Type.BOOLEAN },
        announcementBannerText: { type: Type.STRING },
        announcementBannerLinkUrl: { type: Type.STRING },
        announcementBannerLinkText: { type: Type.STRING },
        siteUrl: { type: Type.STRING },
        metaDescription: { type: Type.STRING },
        googleSiteVerification: { type: Type.STRING },
        googleAnalyticsId: { type: Type.STRING },
        newsSeoTitle: { type: Type.STRING },
        newsSeoDescription: { type: Type.STRING },
        emailSenderName: { type: Type.STRING },
        emailSenderEmail: { type: Type.STRING },
        emailReplyTo: { type: Type.STRING },
        emailLogoUrl: { type: Type.STRING },
        socialFacebook: { type: Type.STRING },
        socialInstagram: { type: Type.STRING },
        socialLinkedin: { type: Type.STRING },
        socialTwitter: { type: Type.STRING },
        socialYoutube: { type: Type.STRING },
        volunteersCount: { type: Type.STRING },
        beneficiariesCount: { type: Type.STRING },
        programsCount: { type: Type.STRING },
        communitiesCount: { type: Type.STRING },
        volunteerWhatsappGroupLink: { type: Type.STRING },
        volunteerWhatsappGroupLinkMale: { type: Type.STRING },
        volunteerWhatsappGroupLinkFemale: { type: Type.STRING },
        membershipWhatsappGroupLink: { type: Type.STRING },
        membershipWhatsappGroupLinkMale: { type: Type.STRING },
        membershipWhatsappGroupLinkFemale: { type: Type.STRING },
        showOfficeAddress: { type: Type.BOOLEAN },
        showContactEmail: { type: Type.BOOLEAN },
        showContactPhone: { type: Type.BOOLEAN },
        showOfficeHours: { type: Type.BOOLEAN },
        showRegistrationNumber: { type: Type.BOOLEAN },
        showSocialLinks: { type: Type.BOOLEAN },
        showDirectoryCard: { type: Type.BOOLEAN },
        showDirectoryHeading: { type: Type.BOOLEAN },
        showDirectoryHeadquarters: { type: Type.BOOLEAN },
        showOfficialTitle: { type: Type.BOOLEAN },
        showPrimaryDomains: { type: Type.BOOLEAN }
      }
    }
  },

  // =========================================================================
  // 9. OPERATIONS: APPLICATIONS, VOLUNTEERS, MEMBERSHIPS, MEMBERS, INQUIRIES, DONATIONS, SHORT LINKS
  // =========================================================================
  {
    name: 'update_volunteer_application',
    description:
      'Review or edit an EXISTING volunteer application by ID or Reference Code (e.g., NG-XXXX). Changing status to Approved automatically creates a volunteer record.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Application ID or Reference Code.' },
        status: { type: Type.STRING, description: 'Pending, Under Review, Approved, or Rejected' },
        internalNotes: { type: Type.STRING },
        reviewNotes: { type: Type.STRING },
        preferredRole: { type: Type.STRING },
        city: { type: Type.STRING },
        phone: { type: Type.STRING },
        fullName: { type: Type.STRING }
      },
      required: ['id']
    }
  },
  {
    name: 'update_volunteer',
    description: 'Edit an EXISTING active volunteer profile by ID (or email/name).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        assignedRole: { type: Type.STRING },
        assignedProgram: { type: Type.STRING },
        hoursLogged: { type: Type.NUMBER },
        status: { type: Type.STRING, description: 'Active, On Leave, or Alumni' },
        membershipTier: { type: Type.STRING },
        city: { type: Type.STRING },
        phone: { type: Type.STRING },
        skills: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: ['id']
    }
  },
  {
    name: 'update_membership_application',
    description:
      'Review or edit an EXISTING membership application by ID or Reference Code (NXG-MEM-...). Approving creates an official Council Member record.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Pending, Under Review, Approved, or Rejected' },
        internalNotes: { type: Type.STRING },
        reviewNotes: { type: Type.STRING },
        membershipTier: { type: Type.STRING },
        preferredCommittee: { type: Type.STRING }
      },
      required: ['id']
    }
  },
  {
    name: 'update_member',
    description: 'Edit an EXISTING official Council Member by ID or membershipNumber.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        membershipTier: { type: Type.STRING },
        committee: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Active, On Leave, Alumni, or Suspended' },
        notes: { type: Type.STRING },
        profession: { type: Type.STRING },
        institutionOrOrg: { type: Type.STRING },
        city: { type: Type.STRING }
      },
      required: ['id']
    }
  },
  {
    name: 'update_inquiry',
    description: 'Update an EXISTING contact inquiry/ticket status, priority, assignee, or add an official Secretariat reply.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Contact inquiry ID or ticketNumber.' },
        status: { type: Type.STRING, description: 'Open, In Review, Resolved, Unread, Read, or Replied' },
        priority: { type: Type.STRING, description: 'Normal or Urgent' },
        assignedTo: { type: Type.STRING },
        replyMessage: { type: Type.STRING }
      },
      required: ['id']
    }
  },
  {
    name: 'update_donation',
    description: 'Update an EXISTING donation record status, notes, amount, or transaction ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING, description: 'Donation ID or referenceCode.' },
        status: { type: Type.STRING, description: 'Pending Verification, Verified, Receipt Sent, or Flagged' },
        adminNotes: { type: Type.STRING },
        amountPkr: { type: Type.NUMBER },
        transactionId: { type: Type.STRING }
      },
      required: ['id']
    }
  },
  {
    name: 'create_short_link',
    description: 'Create a tracked short URL for an event, program, meeting, or campaign.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        targetUrl: { type: Type.STRING },
        customCode: { type: Type.STRING },
        category: { type: Type.STRING, description: 'General, Event Form, Program Form, Meeting, Campaign, or Social' },
        status: { type: Type.STRING, description: 'Active or Paused' }
      },
      required: ['targetUrl']
    }
  },
  {
    name: 'update_short_link',
    description: 'Edit an EXISTING shortened URL by ID or short code.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: { type: Type.STRING },
        title: { type: Type.STRING },
        targetUrl: { type: Type.STRING },
        customCode: { type: Type.STRING },
        category: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Active or Paused' }
      },
      required: ['id']
    }
  },

  // =========================================================================
  // 10. PAYMENTS, ID CARDS, APPOINTMENT LETTERS, REGISTRATIONS & CERTIFICATES
  // =========================================================================
  {
    name: 'manage_payment',
    description:
      'Create, verify/approve, reject, update, or delete an existing Payment record, OR update public Payment Gateway / QR settings (non-secret display fields only).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'create, verify, reject, update, delete, or update_config' },
        id: { type: Type.STRING, description: 'Payment ID, invoiceNumber (INV-NG-...), or referenceCode.' },
        sourceType: { type: Type.STRING, description: 'membership, donation, event, or other' },
        payerName: { type: Type.STRING },
        payerEmail: { type: Type.STRING },
        payerPhone: { type: Type.STRING },
        payerCity: { type: Type.STRING },
        purpose: { type: Type.STRING },
        amountPkr: { type: Type.NUMBER },
        channel: { type: Type.STRING },
        transactionId: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Awaiting Payment, Pending Verification, Verified, Rejected' },
        adminNotes: { type: Type.STRING },
        // Payment Gateway Config fields (non-secret)
        configEnabled: { type: Type.BOOLEAN },
        membershipFeePkr: { type: Type.NUMBER },
        accountTitle: { type: Type.STRING },
        iban: { type: Type.STRING },
        easypaisaNumber: { type: Type.STRING },
        nayapayId: { type: Type.STRING },
        nayapayTitle: { type: Type.STRING },
        nayapayIban: { type: Type.STRING },
        nayapayQrPayload: { type: Type.STRING },
        bankName: { type: Type.STRING },
        instructions: { type: Type.STRING }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_id_card',
    description:
      'Issue a new Official ID Card for an approved volunteer/member, unlock/reset photo lock on an existing ID card, or delete an ID card record.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'issue, reset_lock, or delete' },
        id: { type: Type.STRING, description: 'ID card record ID or referenceCode (NG-XXXX / NXG-MEM-...).' },
        refCode: { type: Type.STRING, description: 'Approved holder reference code when issuing.' },
        photoUrl: { type: Type.STRING, description: 'Portrait image URL (/uploads/... or HTTPS) when issuing.' },
        city: { type: Type.STRING },
        phone: { type: Type.STRING },
        format: { type: Type.STRING, description: 'pdf, dual, front, or print' }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_appointment_letter',
    description:
      'Issue a new Official Appointment Letter for an approved volunteer/member, update letter fields, revoke/restore status, or delete a letter.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'issue, update, revoke, restore, or delete' },
        id: { type: Type.STRING, description: 'Letter ID or letterNumber (NXG-APT-...) for update/revoke/restore/delete.' },
        referenceCode: { type: Type.STRING, description: 'Approved applicant referenceCode for issuing.' },
        designation: { type: Type.STRING },
        department: { type: Type.STRING },
        chapter: { type: Type.STRING },
        appointmentType: { type: Type.STRING, description: 'Volunteer, Executive, Coordinator, Ambassador, or Advisor' },
        membershipTier: { type: Type.STRING },
        effectiveDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        expiryDate: { type: Type.STRING },
        tenure: { type: Type.STRING },
        renewalEligibility: { type: Type.STRING },
        reportingAuthority: { type: Type.STRING },
        customNotes: { type: Type.STRING },
        signatoryId: { type: Type.STRING },
        reason: { type: Type.STRING, description: 'Reason when revoking an appointment letter.' }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_signatory',
    description: 'Create or update an authorized Signatory profile used on Appointment Letters.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'create or update' },
        id: { type: Type.STRING },
        name: { type: Type.STRING },
        title: { type: Type.STRING },
        roleType: { type: Type.STRING, description: 'Executive Director, President, Director, or Authorized Signatory' },
        department: { type: Type.STRING },
        active: { type: Type.BOOLEAN },
        isDefault: { type: Type.BOOLEAN },
        allowedRoles: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_registration',
    description: 'Update status/notes or delete an existing Event Registration or Program Registration.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        module: { type: Type.STRING, description: 'event_registration or program_registration' },
        operation: { type: Type.STRING, description: 'update or delete' },
        id: { type: Type.STRING, description: 'Registration ID or registrationCode (NXG-EVT-... / NXG-PRG-...).' },
        status: {
          type: Type.STRING,
          description:
            'Event: Confirmed, Waitlisted, Checked In, or Cancelled. Program: Pending, Accepted, Waitlisted, Rejected, or Cancelled.'
        },
        notes: { type: Type.STRING }
      },
      required: ['module', 'operation', 'id']
    }
  },
  {
    name: 'manage_event_certificate',
    description: 'Issue, update, revoke, restore, or delete an Event E-Certificate.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'issue, update, revoke, restore, or delete' },
        id: { type: Type.STRING, description: 'Certificate ID or certificateCode (NXG-CERT-...) for update/revoke/restore/delete.' },
        eventId: { type: Type.STRING, description: 'Event ID or slug (required for issue).' },
        registrationId: { type: Type.STRING, description: 'Optional delegate event registration ID.' },
        recipientName: { type: Type.STRING },
        recipientEmail: { type: Type.STRING },
        organization: { type: Type.STRING },
        city: { type: Type.STRING },
        certificateType: { type: Type.STRING, description: 'Participation, Appreciation, Achievement, Speaker, Organizer, or Leadership' },
        roleLabel: { type: Type.STRING },
        citationText: { type: Type.STRING },
        signatoryName: { type: Type.STRING },
        signatoryTitle: { type: Type.STRING },
        reason: { type: Type.STRING, description: 'Reason when revoking a certificate.' }
      },
      required: ['operation']
    }
  },

  // =========================================================================
  // 11. VIDEO MEETINGS, LIVE SUPPORT CHATS, TEAM CHAT, EMAILS & GOVERNANCE
  // =========================================================================
  {
    name: 'manage_meeting',
    description: 'Create, update, lock/unlock, end, or delete a NexGen Video Meeting.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'create, update, or delete' },
        id: { type: Type.STRING, description: 'Meeting ID or meetingCode (for update/delete).' },
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        scheduledStart: { type: Type.STRING, description: 'ISO datetime string' },
        scheduledEnd: { type: Type.STRING },
        status: { type: Type.STRING, description: 'Scheduled, Active, Ended, or Cancelled' },
        isLocked: { type: Type.BOOLEAN },
        waitingRoomEnabled: { type: Type.BOOLEAN },
        screenShareEnabled: { type: Type.BOOLEAN },
        startWithAudioMuted: { type: Type.BOOLEAN },
        startWithVideoMuted: { type: Type.BOOLEAN },
        maxParticipants: { type: Type.NUMBER },
        linkWithEvent: { type: Type.BOOLEAN },
        linkedEventId: { type: Type.STRING }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_support_conversation',
    description: 'Reply to a visitor in Live Support Chat, assign a coordinator, resolve/reopen, switch AI/human mode, or delete a conversation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'reply, assign, resolve, reopen, switch_mode, or delete' },
        id: { type: Type.STRING, description: 'Conversation ID or sessionId.' },
        replyText: { type: Type.STRING },
        assignedAgentName: { type: Type.STRING },
        mode: { type: Type.STRING, description: 'ai or human' }
      },
      required: ['operation', 'id']
    }
  },
  {
    name: 'send_admin_email',
    description:
      'Prepare an official Council Secretariat email for admin confirmation before sending via the configured Resend mailer and logging to Email History.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: 'Comma-separated recipient email addresses.' },
        cc: { type: Type.STRING },
        bcc: { type: Type.STRING },
        subject: { type: Type.STRING },
        message: { type: Type.STRING, description: 'Email body text (plain text or formatted paragraphs).' },
        replyTo: { type: Type.STRING }
      },
      required: ['to', 'subject', 'message']
    }
  },
  {
    name: 'manage_team_chat',
    description: 'Post an official message or announcement in an accessible Admin Team Chat room, or create a new room.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'send_message or create_room' },
        roomId: { type: Type.STRING, description: 'Target room ID (e.g. chat_room_general) for send_message.' },
        text: { type: Type.STRING },
        roomName: { type: Type.STRING, description: 'Room name when creating a room.' },
        roomTopic: { type: Type.STRING },
        roomType: { type: Type.STRING, description: 'public or private' }
      },
      required: ['operation']
    }
  },
  {
    name: 'manage_staff_user',
    description:
      'Super Admin only: Update a staff member role, display name, or email, or remove a staff account (blocks self-modification and protecting the last Super Admin). Passwords cannot be edited via AI.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        operation: { type: Type.STRING, description: 'update or delete' },
        id: { type: Type.STRING, description: 'Staff user ID, username, or email.' },
        name: { type: Type.STRING },
        email: { type: Type.STRING },
        role: {
          type: Type.STRING,
          description: 'SUPER_ADMIN, ADMIN, CONTENT_MANAGER, VOLUNTEER_MANAGER, COMMUNICATIONS_OFFICER, EVENT_COORDINATOR, MEETING_HOST, or VIEWER'
        }
      },
      required: ['operation', 'id']
    }
  },

  // =========================================================================
  // 12. SAFE DELETE (WITH MANDATORY ADMIN CONFIRMATION)
  // =========================================================================
  {
    name: 'delete_record',
    description:
      'Prepare deletion of an EXISTING record from ANY deletable module (event, news, program, team, faq, gallery, short_link, inquiry, application, volunteer, membership, member, donation, payment, payment_alert, id_card, appointment_letter, event_registration, program_registration, event_certificate, meeting, support_conversation, email_log). Always inspect first and confirm.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        module: {
          type: Type.STRING,
          description:
            'event, news, program, team, faq, gallery, short_link, inquiry, application, volunteer, membership, member, donation, payment, payment_alert, id_card, appointment_letter, event_registration, program_registration, event_certificate, meeting, support_conversation, or email_log'
        },
        id: { type: Type.STRING }
      },
      required: ['module', 'id']
    }
  }
];

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100) || 'nexgen-item'
  );
}

function requiredText(args: Record<string, any>, key: string, max: number) {
  const value = typeof args[key] === 'string' ? args[key].trim() : '';
  if (!value) throw new Error(`${key} is required.`);
  if (value.length > max) throw new Error(`${key} exceeds the ${max} character limit.`);
  return value;
}

function optionalText(args: Record<string, any>, key: string, max: number, fallback = '') {
  const value = typeof args[key] === 'string' ? args[key].trim() : '';
  if (value.length > max) throw new Error(`${key} exceeds the ${max} character limit.`);
  return value || fallback;
}

function safeImageUrl(value: unknown, fallback = '/logo.png') {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return fallback;
  if (raw.startsWith('uploads/')) return `/${raw}`.slice(0, 500);
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw.slice(0, 500);
  if (/^https?:\/\//i.test(raw)) return raw.slice(0, 500);
  throw new Error('Image must be a local /uploads/ path or an HTTP/HTTPS URL.');
}

function safeOptionalUrl(value: unknown, maxLen = 400): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (raw.startsWith('#') || (raw.startsWith('/') && !raw.startsWith('//'))) return raw.slice(0, maxLen);
  if (/^https?:\/\//i.test(raw)) return raw.slice(0, maxLen);
  throw new Error('URL must begin with /, #, http://, or https://.');
}

function normalizeStringArray(raw: unknown, maxItems = 20, maxItemLen = 120): string[] {
  if (Array.isArray(raw)) {
    return raw.map(v => String(v || '').trim().slice(0, maxItemLen)).filter(Boolean).slice(0, maxItems);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n|,/)
      .map(v => v.trim().slice(0, maxItemLen))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return [];
}

function findEvent(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getEvents('All');
  return (
    list.find(e => e.id === clean) ||
    list.find(e => (e.slug || '').toLowerCase() === lower) ||
    list.find(e => e.title.toLowerCase() === lower) ||
    null
  );
}

function findNews(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getNews(false);
  return (
    list.find(n => n.id === clean) ||
    list.find(n => (n.slug || '').toLowerCase() === lower) ||
    list.find(n => n.title.toLowerCase() === lower) ||
    null
  );
}

function findProgram(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getPrograms(false);
  return (
    list.find(p => p.id === clean) ||
    list.find(p => (p.slug || '').toLowerCase() === lower) ||
    list.find(p => p.title.toLowerCase() === lower) ||
    null
  );
}

function findTeamMember(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getTeam(false);
  return (
    list.find(t => t.id === clean) ||
    list.find(t => t.name.toLowerCase() === lower) ||
    null
  );
}

function findFaq(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getFaqs(false);
  return (
    list.find(f => f.id === clean) ||
    list.find(f => f.question.toLowerCase() === lower) ||
    null
  );
}

function findGallery(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getGallery();
  return (
    list.find(g => g.id === clean) ||
    list.find(g => g.title.toLowerCase() === lower) ||
    null
  );
}

function findVolunteer(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const list = db.getVolunteers();
  return (
    list.find(v => v.id === clean) ||
    list.find(v => v.email.toLowerCase() === lower) ||
    list.find(v => v.fullName.toLowerCase() === lower) ||
    null
  );
}

function findMember(identifier: string) {
  const clean = (identifier || '').trim();
  const upper = clean.toUpperCase();
  const lower = clean.toLowerCase();
  const list = db.getMembers();
  return (
    list.find(m => m.id === clean) ||
    list.find(m => m.membershipNumber.toUpperCase() === upper) ||
    list.find(m => (m.referenceCode || '').toUpperCase() === upper) ||
    list.find(m => m.email.toLowerCase() === lower) ||
    null
  );
}

function findInquiry(identifier: string) {
  const clean = (identifier || '').trim().replace(/^#/, '');
  const upper = clean.toUpperCase();
  const list = db.getContacts();
  return (
    list.find(c => c.id === clean) ||
    list.find(c => (c.ticketNumber || '').toUpperCase() === upper) ||
    null
  );
}

function findDonation(identifier: string) {
  const clean = (identifier || '').trim();
  const upper = clean.toUpperCase();
  const list = db.getDonations();
  return (
    list.find(d => d.id === clean) ||
    list.find(d => d.referenceCode.toUpperCase() === upper) ||
    null
  );
}

function findShortLink(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getShortLinkById(clean) || db.getShortLinkByCode(clean);
}

function findPayment(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getPaymentById(clean) || db.getPaymentByInvoiceOrRef(clean);
}

function findPaymentAlert(identifier: string) {
  const clean = (identifier || '').trim().toLowerCase();
  return (
    db.getPaymentAlerts().find(
      a =>
        a.id.toLowerCase() === clean ||
        (a.parsedTid && a.parsedTid.toLowerCase() === clean) ||
        a.messageId.toLowerCase() === clean
    ) || null
  );
}

function findIdCard(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getIdCardRecordById(clean) || db.getIdCardRecordByCode(clean);
}

function findAppointmentLetter(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getAppointmentLetterById(clean) || db.getAppointmentLetterByRefCode(clean);
}

function findSignatory(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const all = db.getSignatories({ activeOnly: false });
  return all.find(s => s.id === clean) || all.find(s => s.name.toLowerCase() === lower) || null;
}

function findEventRegistration(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getEventRegistrationById(clean) || db.getEventRegistrationByCode(clean);
}

function findProgramRegistration(identifier: string) {
  const clean = (identifier || '').trim();
  const upper = clean.toUpperCase();
  const list = db.getProgramRegistrations();
  return (
    list.find(r => r.id === clean) ||
    list.find(r => (r.registrationCode || '').toUpperCase() === upper) ||
    null
  );
}

function findEventCertificate(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getEventCertificateById(clean) || db.getEventCertificateByCode(clean);
}

function findMeeting(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getMeetingById(clean) || db.getMeetingByCode(clean);
}

function sanitizeMeetingForAi(meeting: any) {
  if (!meeting) return null;
  const { passwordHash: _ph, ...safe } = meeting;
  return safe;
}

function findSupportConversation(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getSupportConversationById(clean) || db.getSupportConversationBySession(clean);
}

function findEmailLog(identifier: string) {
  const clean = (identifier || '').trim();
  return db.getEmailLogs(500).find(l => l.id === clean) || null;
}

function findStaffUser(identifier: string) {
  const clean = (identifier || '').trim();
  const lower = clean.toLowerCase();
  const users = db.getUsers();
  return (
    users.find(u => u.id === clean) ||
    users.find(u => u.username.toLowerCase() === lower) ||
    users.find(u => u.email.toLowerCase() === lower) ||
    users.find(u => u.name.toLowerCase() === lower) ||
    null
  );
}

export async function executeReadTool(name: string, args: Record<string, any>, adminUser: AdminIdentity) {
  if (name === 'query_activity_logs') {
    const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit) || 15)));
    const logs = db.getActivityLogs(limit).map((log: any) => ({
      timestamp: log.timestamp,
      userName: log.userName,
      userRole: log.userRole,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      details: log.details
    }));
    return { success: true, logs };
  }

  if (name === 'get_analytics_summary') {
    const rawRange = String(args.range || '24h').toLowerCase() as AnalyticsRange;
    const range: AnalyticsRange = ['1h', '24h', '7d', '30d', 'all'].includes(rawRange) ? rawRange : '24h';
    const includeAdmin = Boolean(args.includeAdmin);
    const orgContext = db.getAnalyticsOrgContext();
    const insights = await getRealtimeInsights(orgContext.totalApplications, orgContext.totalVolunteers, {
      range,
      includeAdmin,
      orgContext
    });
    return {
      success: true,
      range,
      includeAdmin,
      analytics: {
        activeVisitors: insights.activeVisitors,
        activePublicVisitors: insights.activePublicVisitors,
        rangePageViews: insights.rangePageViews,
        totalPageViews: insights.totalPageViews,
        conversionRate: insights.conversionRate,
        engagement: insights.engagement,
        topPages: (insights.topPages || []).slice(0, 12),
        acquisition: insights.acquisition,
        deviceBreakdown: insights.deviceBreakdown,
        orgContext
      }
    };
  }

  if (name === 'get_database_overview') {
    assertSuperAdmin(adminUser, 'Database Studio overview');
    const disk = db.getDatabaseDiskStats();
    const collections = db.getDatabaseExplorerOverview();
    const mongoRaw = await getMongoStatus().catch(() => null);
    return {
      success: true,
      storage: disk,
      collections,
      mongo: mongoRaw
        ? {
            connected: Boolean(mongoRaw.connected),
            pingMs: mongoRaw.pingMs,
            collectionCount: Array.isArray(mongoRaw.collectionsList) ? mongoRaw.collectionsList.length : 0
          }
        : { connected: false }
    };
  }

  if (name === 'get_admin_dashboard_overview') {
    const stats = db.getDashboardStats();
    const drafts = listAdminDrafts(adminUser.role, { limit: 1 });
    const supportConvs = db.getSupportConversations();
    const openSupport = supportConvs.filter(c => c.status !== 'resolved').length;
    const unreadSupport = supportConvs.reduce((acc, c) => acc + (c.unreadByAgent || 0), 0);
    return {
      success: true,
      overview: {
        totalPrograms: stats.totalPrograms,
        totalEvents: stats.totalEvents,
        totalNewsPosts: stats.totalNewsPosts,
        totalVolunteers: stats.totalVolunteers,
        volunteerApplications: {
          total: stats.totalApplications,
          pending: stats.pendingApplications,
          approved: stats.approvedApplications,
          rejected: stats.rejectedApplications,
          today: stats.newApplicationsToday
        },
        membershipApplications: {
          total: stats.totalMembershipApplications,
          pending: stats.pendingMembershipApplications,
          approved: stats.approvedMembershipApplications
        },
        officialMembers: {
          total: stats.totalMembers,
          active: stats.activeMembers
        },
        inquiries: {
          total: stats.totalInquiries,
          unreadOrOpen: stats.unreadInquiries
        },
        donations: {
          total: stats.totalDonations,
          pending: stats.pendingDonations,
          verifiedPkr: stats.totalVerifiedDonationsAmount
        },
        payments: {
          total: stats.totalPayments,
          pending: stats.pendingPayments,
          verifiedPkr: stats.totalVerifiedPaymentsAmount,
          paymentAlertsCount: stats.totalPaymentAlerts || db.getPaymentAlerts().length
        },
        credentials: {
          idCardsIssued: db.getIdCardRecords().length,
          appointmentLettersCount: db.getAppointmentLetters().length,
          signatoriesCount: db.getSignatories({ activeOnly: false }).length,
          eventRegistrationsCount: db.getEventRegistrations().length,
          programRegistrationsCount: db.getProgramRegistrations().length,
          eventCertificatesCount: db.getEventCertificates().length
        },
        supportAndComms: {
          liveSupportConversations: supportConvs.length,
          openSupportChats: openSupport,
          unreadSupportMessages: unreadSupport,
          emailLogsCount: db.getEmailLogs(500).length
        },
        draftCenter: drafts.stats,
        teamCount: db.getTeam(false).length,
        galleryCount: db.getGallery().length,
        faqCount: db.getFaqs(false).length,
        shortLinksCount: db.getShortLinks().length,
        meetingsCount: db.getMeetings().length,
        ...(isSuperAdminRole(adminUser.role) ? { staffUsersCount: db.getUsers().length } : {})
      }
    };
  }

  if (name === 'list_admin_records') {
    const mod = String(args.module || '').toLowerCase().trim();
    const search = String(args.search || '').toLowerCase().trim();
    const statusFilter = String(args.status || '').toLowerCase().trim();
    const limit = Math.max(1, Math.min(60, Math.floor(Number(args.limit) || 25)));
    const matchesSearch = (...fields: Array<string | undefined>) =>
      !search || fields.some(f => String(f || '').toLowerCase().includes(search));

    switch (mod) {
      case 'events': {
        const rows = db
          .getEvents('All')
          .filter(e => (!statusFilter || e.status.toLowerCase() === statusFilter) && matchesSearch(e.id, e.title, e.slug, e.category, e.location))
          .slice(0, limit)
          .map(e => ({
            id: e.id, title: e.title, slug: e.slug, category: e.category, status: e.status,
            date: e.date, time: e.time, location: e.location, isVirtual: Boolean(e.isVirtual),
            capacity: e.capacity, registeredCount: e.registeredCount, imageUrl: e.coverImage || e.image
          }));
        return { success: true, module: 'events', count: rows.length, items: rows };
      }
      case 'news': {
        const rows = db
          .getNews(false)
          .filter(n => (!statusFilter || n.status.toLowerCase() === statusFilter) && matchesSearch(n.id, n.title, n.slug, n.category, n.author))
          .slice(0, limit)
          .map(n => ({
            id: n.id, title: n.title, slug: n.slug, category: n.category, status: n.status,
            author: n.author, publishedAt: n.publishedAt, featured: n.featured, imageUrl: n.coverImage
          }));
        return { success: true, module: 'news', count: rows.length, items: rows };
      }
      case 'programs': {
        const rows = db
          .getPrograms(false)
          .filter(p => (!statusFilter || p.status.toLowerCase() === statusFilter) && matchesSearch(p.id, p.title, p.slug, p.category, p.targetAudience))
          .slice(0, limit)
          .map(p => ({
            id: p.id, title: p.title, slug: p.slug, category: p.category, status: p.status,
            applicationStatus: p.applicationStatus, startDate: p.startDate, endDate: p.endDate,
            featured: p.featured, imageUrl: p.coverImage
          }));
        return { success: true, module: 'programs', count: rows.length, items: rows };
      }
      case 'team': {
        const rows = db
          .getTeam(false)
          .filter(t => {
            if (statusFilter === 'active' || statusFilter === 'published') return t.active;
            if (statusFilter === 'inactive' || statusFilter === 'draft') return !t.active;
            return true;
          })
          .filter(t => matchesSearch(t.id, t.name, t.position, t.department, t.email))
          .slice(0, limit)
          .map(t => ({
            id: t.id, name: t.name, position: t.position, department: t.department,
            active: t.active, displayOrder: t.displayOrder, email: t.email, imageUrl: t.image
          }));
        return { success: true, module: 'team', count: rows.length, items: rows };
      }
      case 'faqs': {
        const rows = db
          .getFaqs(false)
          .filter(f => {
            if (statusFilter === 'active' || statusFilter === 'published') return f.active;
            if (statusFilter === 'hidden' || statusFilter === 'draft') return !f.active;
            return true;
          })
          .filter(f => matchesSearch(f.id, f.category, f.question, f.answer))
          .slice(0, limit)
          .map(f => ({
            id: f.id, category: f.category, question: f.question, active: f.active, displayOrder: f.displayOrder
          }));
        return { success: true, module: 'faqs', count: rows.length, items: rows };
      }
      case 'gallery': {
        const rows = db
          .getGallery()
          .filter(g => matchesSearch(g.id, g.title, g.category, g.caption))
          .slice(0, limit);
        return { success: true, module: 'gallery', count: rows.length, items: rows };
      }
      case 'drafts': {
        const res = listAdminDrafts(adminUser.role, { search: search || undefined, limit });
        return {
          success: true,
          module: 'drafts',
          stats: res.stats,
          items: res.items.map(d => ({
            id: d.id, type: d.type, typeLabel: d.typeLabel, title: d.title,
            category: d.category, statusLabel: d.statusLabel, updatedAt: d.updatedAt
          }))
        };
      }
      case 'applications': {
        const res = db.getApplications({ search: search || undefined, status: statusFilter || undefined, perPage: limit });
        return {
          success: true,
          module: 'applications',
          total: res.total,
          items: res.data.map(a => ({
            id: a.id, referenceCode: a.referenceCode, fullName: a.fullName, email: a.email,
            phone: a.phone, city: a.city, preferredRole: a.preferredRole, status: a.status, createdAt: a.createdAt
          }))
        };
      }
      case 'volunteers': {
        const rows = db
          .getVolunteers(search || undefined)
          .filter(v => !statusFilter || v.status.toLowerCase() === statusFilter)
          .slice(0, limit);
        return { success: true, module: 'volunteers', count: rows.length, items: rows };
      }
      case 'memberships': {
        const res = db.getMembershipApplications({ search: search || undefined, perPage: limit });
        const filtered = statusFilter ? res.data.filter(m => m.status.toLowerCase() === statusFilter) : res.data;
        return {
          success: true,
          module: 'memberships',
          total: res.total,
          items: filtered.map(m => ({
            id: m.id, referenceCode: m.referenceCode, fullName: m.fullName, email: m.email,
            city: m.city, membershipTier: m.membershipTier, preferredCommittee: m.preferredCommittee,
            status: m.status, paymentStatus: m.paymentStatus, createdAt: m.createdAt
          }))
        };
      }
      case 'members': {
        const rows = db
          .getMembers(search || undefined)
          .filter(m => !statusFilter || m.status.toLowerCase() === statusFilter)
          .slice(0, limit);
        return { success: true, module: 'members', count: rows.length, items: rows };
      }
      case 'inquiries': {
        const rows = db
          .getContacts()
          .filter(c => (!statusFilter || String(c.ticketStatus || c.status).toLowerCase() === statusFilter) && matchesSearch(c.id, c.ticketNumber, c.name, c.email, c.subject))
          .slice(0, limit)
          .map(c => ({
            id: c.id, ticketNumber: c.ticketNumber, name: c.name, email: c.email,
            subject: c.subject, status: c.status, ticketStatus: c.ticketStatus,
            priority: c.priority, assignedTo: c.assignedTo, createdAt: c.createdAt
          }));
        return { success: true, module: 'inquiries', count: rows.length, items: rows };
      }
      case 'donations': {
        const rows = db
          .getDonations()
          .filter(d => (!statusFilter || d.status.toLowerCase() === statusFilter) && matchesSearch(d.id, d.referenceCode, d.donorName, d.donorEmail, d.causeTitle))
          .slice(0, limit);
        return { success: true, module: 'donations', count: rows.length, items: rows };
      }
      case 'payments': {
        const rows = db
          .getPayments()
          .filter(p => (!statusFilter || p.status.toLowerCase() === statusFilter) && matchesSearch(p.id, p.invoiceNumber, p.receiptNumber, p.referenceCode, p.payerName, p.payerEmail, p.transactionId))
          .slice(0, limit);
        return { success: true, module: 'payments', count: rows.length, items: rows };
      }
      case 'payment_alerts': {
        const rows = db
          .getPaymentAlerts()
          .filter(a => (!statusFilter || a.matchedStatus.toLowerCase() === statusFilter) && matchesSearch(a.id, a.sender, a.subject, a.parsedTid, a.parsedSenderAccount))
          .slice(0, limit)
          .map(a => ({
            id: a.id, provider: a.provider, sender: a.sender, subject: a.subject,
            parsedAmountPkr: a.parsedAmountPkr, parsedTid: a.parsedTid,
            matchedStatus: a.matchedStatus, matchedPaymentId: a.matchedPaymentId,
            receivedAt: a.receivedAt, bodySnippet: a.bodySnippet.slice(0, 300)
          }));
        return { success: true, module: 'payment_alerts', count: rows.length, items: rows };
      }
      case 'payment_config': {
        return { success: true, module: 'payment_config', config: db.getPublicPaymentConfig() };
      }
      case 'id_cards': {
        const rows = db
          .getIdCardRecords(search || undefined)
          .filter(r => {
            if (statusFilter === 'locked') return r.locked;
            if (statusFilter === 'unlocked') return !r.locked;
            return true;
          })
          .slice(0, limit);
        return { success: true, module: 'id_cards', count: rows.length, items: rows };
      }
      case 'appointment_letters': {
        const rows = db
          .getAppointmentLetters({ search: search || undefined, status: statusFilter || undefined })
          .slice(0, limit)
          .map(l => ({
            id: l.id, letterNumber: l.letterNumber, referenceCode: l.referenceCode,
            appointeeName: l.appointeeName, appointeeEmail: l.appointeeEmail,
            designation: l.designation, department: l.department, chapter: l.chapter,
            appointmentType: l.appointmentType, effectiveDate: l.effectiveDate,
            effectiveStatus: l.effectiveStatus, signatoryName: l.signatoryName,
            issuedAt: l.issuedAt, emailNotificationCount: l.emailNotificationCount
          }));
        return { success: true, module: 'appointment_letters', count: rows.length, items: rows };
      }
      case 'eligible_appointees': {
        const rows = db
          .getEligibleApprovedApplications()
          .filter(e => matchesSearch(e.applicationId, e.referenceCode, e.fullName, e.email, e.city, e.preferredRole))
          .slice(0, limit);
        return { success: true, module: 'eligible_appointees', count: rows.length, items: rows };
      }
      case 'signatories': {
        const rows = db
          .getSignatories({ activeOnly: false })
          .filter(s => matchesSearch(s.id, s.name, s.title, s.department, s.roleType))
          .slice(0, limit)
          .map(s => ({
            id: s.id, name: s.name, title: s.title, roleType: s.roleType,
            department: s.department, active: s.active, isDefault: s.isDefault,
            allowedRoles: s.allowedRoles, hasSignatureImage: s.hasSignatureImage, hasStampImage: s.hasStampImage
          }));
        return { success: true, module: 'signatories', count: rows.length, items: rows };
      }
      case 'event_registrations': {
        const rows = db
          .getEventRegistrations()
          .filter(r => (!statusFilter || r.status.toLowerCase() === statusFilter) && matchesSearch(r.id, r.registrationCode, r.fullName, r.email, r.eventTitle, r.city))
          .slice(0, limit);
        return { success: true, module: 'event_registrations', count: rows.length, items: rows };
      }
      case 'program_registrations': {
        const rows = db
          .getProgramRegistrations()
          .filter(r => (!statusFilter || r.status.toLowerCase() === statusFilter) && matchesSearch(r.id, r.registrationCode, r.fullName, r.email, r.programTitle, r.city))
          .slice(0, limit);
        return { success: true, module: 'program_registrations', count: rows.length, items: rows };
      }
      case 'event_certificates': {
        const rows = db
          .getEventCertificates({ status: statusFilter || undefined, search: search || undefined })
          .slice(0, limit)
          .map(c => ({
            id: c.id, certificateCode: c.certificateCode, eventId: c.eventId, eventTitle: c.eventTitle,
            recipientName: c.recipientName, recipientEmail: c.recipientEmail,
            certificateType: c.certificateType, roleLabel: c.roleLabel, status: c.status,
            issuedAt: c.issuedAt, downloadCount: c.downloadCount
          }));
        return { success: true, module: 'event_certificates', count: rows.length, items: rows };
      }
      case 'support_conversations': {
        const rows = db
          .getSupportConversations(search || undefined)
          .filter(c => !statusFilter || String(c.status || '').toLowerCase() === statusFilter)
          .slice(0, limit)
          .map(c => ({
            id: c.id, sessionId: c.sessionId, visitorName: c.visitorName, visitorEmail: c.visitorEmail,
            mode: c.mode || 'ai', status: c.status || 'open',
            assignedAgentName: c.assignedAgentName, unreadByAgent: c.unreadByAgent || 0,
            messageCount: (c.messages || []).length, updatedAt: c.updatedAt,
            lastMessage: c.messages && c.messages.length > 0 ? c.messages[c.messages.length - 1].text.slice(0, 140) : ''
          }));
        return { success: true, module: 'support_conversations', count: rows.length, items: rows };
      }
      case 'email_logs': {
        const rows = db
          .getEmailLogs(200)
          .filter(e => (!statusFilter || e.status.toLowerCase() === statusFilter) && matchesSearch(e.id, e.subject, ...(e.to || []), e.sentByName))
          .slice(0, limit)
          .map(e => ({
            id: e.id, fromName: e.fromName, fromEmail: e.fromEmail, to: e.to, cc: e.cc,
            subject: e.subject, status: e.status, error: e.error, sentByName: e.sentByName, sentAt: e.sentAt
          }));
        return { success: true, module: 'email_logs', count: rows.length, items: rows };
      }
      case 'short_links': {
        const rows = db
          .getShortLinks()
          .filter(l => (!statusFilter || l.status.toLowerCase() === statusFilter) && matchesSearch(l.id, l.code, l.title, l.targetUrl, l.category))
          .slice(0, limit);
        return { success: true, module: 'short_links', count: rows.length, items: rows };
      }
      case 'meetings': {
        const rows = db
          .getMeetings(statusFilter || undefined, search || undefined)
          .slice(0, limit)
          .map(m => ({
            id: m.id, meetingCode: m.meetingCode, title: m.title, status: m.status,
            hostName: m.hostName, scheduledStart: m.scheduledStart,
            hasPassword: Boolean(m.hasPassword), isLocked: Boolean(m.isLocked),
            waitingRoomEnabled: Boolean(m.waitingRoomEnabled),
            activeParticipantCount: m.activeParticipantCount
          }));
        return { success: true, module: 'meetings', count: rows.length, items: rows };
      }
      case 'team_chat': {
        const rooms = db.getAdminChatRoomsForUser(adminUser.userId)
          .filter(r => matchesSearch(r.id, r.name, r.topic, r.type))
          .slice(0, limit)
          .map(r => ({
            id: r.id, type: r.type, name: r.name, topic: r.topic,
            unreadCount: r.unreadCount, lastMessageAt: r.lastMessageAt, lastMessagePreview: r.lastMessagePreview
          }));
        return { success: true, module: 'team_chat', count: rooms.length, items: rooms };
      }
      case 'users': {
        assertSuperAdmin(adminUser, 'staff Access Control accounts');
        const rows = db
          .getUsers()
          .filter(u => (!statusFilter || String(u.role).toLowerCase() === statusFilter) && matchesSearch(u.id, u.username, u.name, u.email, u.role))
          .slice(0, limit);
        return { success: true, module: 'users', count: rows.length, items: rows };
      }
      case 'settings': {
        const s = db.getSettings();
        return { success: true, module: 'settings', settings: s };
      }
      default:
        return { success: false, error: `Unsupported module "${mod}".` };
    }
  }

  if (name === 'get_admin_record') {
    const mod = String(args.module || '').toLowerCase().trim();
    const id = String(args.id || '').trim();
    if (!mod || !id) return { success: false, error: 'module and id are required.' };

    switch (mod) {
      case 'event':
      case 'events': {
        const record = findEvent(id);
        return record ? { success: true, record } : { success: false, error: 'Event not found.' };
      }
      case 'news': {
        const record = findNews(id);
        return record ? { success: true, record } : { success: false, error: 'News article not found.' };
      }
      case 'program':
      case 'programs': {
        const record = findProgram(id);
        return record ? { success: true, record } : { success: false, error: 'Program not found.' };
      }
      case 'team': {
        const record = findTeamMember(id);
        return record ? { success: true, record } : { success: false, error: 'Team member not found.' };
      }
      case 'faq':
      case 'faqs': {
        const record = findFaq(id);
        return record ? { success: true, record } : { success: false, error: 'FAQ not found.' };
      }
      case 'gallery': {
        const record = findGallery(id);
        return record ? { success: true, record } : { success: false, error: 'Gallery item not found.' };
      }
      case 'application':
      case 'applications': {
        const record = db.getApplicationById(id);
        return record ? { success: true, record } : { success: false, error: 'Volunteer application not found.' };
      }
      case 'volunteer':
      case 'volunteers': {
        const record = findVolunteer(id);
        return record ? { success: true, record } : { success: false, error: 'Volunteer not found.' };
      }
      case 'membership':
      case 'memberships': {
        const record = db.getMembershipApplicationById(id);
        return record ? { success: true, record } : { success: false, error: 'Membership application not found.' };
      }
      case 'member':
      case 'members': {
        const record = findMember(id);
        return record ? { success: true, record } : { success: false, error: 'Official member not found.' };
      }
      case 'inquiry':
      case 'inquiries': {
        const record = findInquiry(id);
        return record ? { success: true, record } : { success: false, error: 'Inquiry not found.' };
      }
      case 'donation':
      case 'donations': {
        const record = findDonation(id);
        return record ? { success: true, record } : { success: false, error: 'Donation not found.' };
      }
      case 'payment':
      case 'payments': {
        const record = findPayment(id);
        return record ? { success: true, record } : { success: false, error: 'Payment record not found.' };
      }
      case 'payment_alert':
      case 'payment_alerts': {
        const record = findPaymentAlert(id);
        return record ? { success: true, record } : { success: false, error: 'Payment alert not found.' };
      }
      case 'payment_config': {
        return { success: true, record: db.getPublicPaymentConfig() };
      }
      case 'id_card':
      case 'id_cards': {
        const record = findIdCard(id);
        return record ? { success: true, record } : { success: false, error: 'ID card record not found.' };
      }
      case 'appointment_letter':
      case 'appointment_letters': {
        const record = findAppointmentLetter(id);
        if (!record) return { success: false, error: 'Appointment letter not found.' };
        const { verificationToken: _vt, ...safeLetter } = record;
        return { success: true, record: safeLetter };
      }
      case 'signatory':
      case 'signatories': {
        const record = findSignatory(id);
        return record ? { success: true, record } : { success: false, error: 'Signatory not found.' };
      }
      case 'event_registration':
      case 'event_registrations': {
        const record = findEventRegistration(id);
        return record ? { success: true, record } : { success: false, error: 'Event registration not found.' };
      }
      case 'program_registration':
      case 'program_registrations': {
        const record = findProgramRegistration(id);
        return record ? { success: true, record } : { success: false, error: 'Program registration not found.' };
      }
      case 'event_certificate':
      case 'event_certificates': {
        const record = findEventCertificate(id);
        if (!record) return { success: false, error: 'Event certificate not found.' };
        const { verificationToken: _vt, ...safeCert } = record;
        return { success: true, record: safeCert };
      }
      case 'meeting':
      case 'meetings': {
        const record = findMeeting(id);
        if (!record) return { success: false, error: 'Meeting not found.' };
        const participants = db.getMeetingParticipants(record.id).slice(0, 40);
        const recentMessages = db.getMeetingMessages(record.id).slice(-25);
        return {
          success: true,
          record: {
            ...sanitizeMeetingForAi(record),
            participants,
            recentMessages
          }
        };
      }
      case 'support_conversation':
      case 'support_conversations': {
        const record = findSupportConversation(id);
        return record ? { success: true, record } : { success: false, error: 'Support conversation not found.' };
      }
      case 'email_log':
      case 'email_logs': {
        const record = findEmailLog(id);
        return record ? { success: true, record } : { success: false, error: 'Email log not found.' };
      }
      case 'short_link':
      case 'short_links': {
        const record = findShortLink(id);
        return record ? { success: true, record } : { success: false, error: 'Short link not found.' };
      }
      case 'team_chat': {
        const messagesRes = db.getAdminChatMessages(id, adminUser.userId, { limit: 40 });
        return { success: true, record: { roomId: id, ...messagesRes } };
      }
      case 'user':
      case 'users': {
        assertSuperAdmin(adminUser, 'staff Access Control account details');
        const record = findStaffUser(id);
        return record ? { success: true, record } : { success: false, error: 'Staff user not found.' };
      }
      case 'settings': {
        return { success: true, record: db.getSettings() };
      }
      default:
        return { success: false, error: `Unsupported module "${mod}".` };
    }
  }

  return { success: false, error: 'Unknown read tool.' };
}

function describePendingAction(
  type: string,
  args: Record<string, any>
): {
  operation: 'create' | 'update' | 'publish' | 'delete';
  module: string;
  targetId?: string;
  targetLabel?: string;
  normalizedArgs?: Record<string, any>;
} {
  switch (type) {
    case 'create_event':
      return { operation: 'create', module: 'Event', targetLabel: String(args.title || 'New Event') };
    case 'update_event': {
      const target = findEvent(String(args.id || ''));
      if (!target) throw new Error(`Event "${args.id}" was not found. Use list_admin_records first to get a valid event ID.`);
      return {
        operation: 'update',
        module: 'Event',
        targetId: target.id,
        targetLabel: target.title,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_news':
      return { operation: 'create', module: 'News & Announcement', targetLabel: String(args.title || 'New Article') };
    case 'update_news': {
      const target = findNews(String(args.id || ''));
      if (!target) throw new Error(`News article "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'News & Announcement',
        targetId: target.id,
        targetLabel: target.title,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_program':
      return { operation: 'create', module: 'Program', targetLabel: String(args.title || 'New Program') };
    case 'update_program': {
      const target = findProgram(String(args.id || ''));
      if (!target) throw new Error(`Program "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Program',
        targetId: target.id,
        targetLabel: target.title,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_team_member':
      return { operation: 'create', module: 'Team Member', targetLabel: String(args.name || 'New Team Member') };
    case 'update_team_member': {
      const target = findTeamMember(String(args.id || ''));
      if (!target) throw new Error(`Team member "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Team Member',
        targetId: target.id,
        targetLabel: target.name,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_faq':
      return { operation: 'create', module: 'FAQ', targetLabel: String(args.question || 'New FAQ') };
    case 'update_faq': {
      const target = findFaq(String(args.id || ''));
      if (!target) throw new Error(`FAQ "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'FAQ',
        targetId: target.id,
        targetLabel: target.question,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_gallery_item':
      return { operation: 'create', module: 'Photo Gallery', targetLabel: String(args.title || 'New Photo') };
    case 'update_gallery_item': {
      const target = findGallery(String(args.id || ''));
      if (!target) throw new Error(`Gallery item "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Photo Gallery',
        targetId: target.id,
        targetLabel: target.title,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'publish_draft':
      return {
        operation: 'publish',
        module: `Draft (${args.type})`,
        targetId: String(args.id || ''),
        targetLabel: `${args.type}:${args.id}`
      };
    case 'update_settings':
      return { operation: 'update', module: 'Website Settings', targetId: 'global_settings', targetLabel: 'Global Website Settings' };
    case 'update_volunteer_application': {
      const target = db.getApplicationById(String(args.id || ''));
      if (!target) throw new Error(`Volunteer application "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Volunteer Application',
        targetId: target.id,
        targetLabel: `${target.fullName} (${target.referenceCode})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'update_volunteer': {
      const target = findVolunteer(String(args.id || ''));
      if (!target) throw new Error(`Volunteer "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Volunteer',
        targetId: target.id,
        targetLabel: target.fullName,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'update_membership_application': {
      const target = db.getMembershipApplicationById(String(args.id || ''));
      if (!target) throw new Error(`Membership application "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Membership Application',
        targetId: target.id,
        targetLabel: `${target.fullName} (${target.referenceCode})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'update_member': {
      const target = findMember(String(args.id || ''));
      if (!target) throw new Error(`Official member "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Council Member',
        targetId: target.id,
        targetLabel: `${target.fullName} (${target.membershipNumber})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'update_inquiry': {
      const target = findInquiry(String(args.id || ''));
      if (!target) throw new Error(`Inquiry "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Inquiry / Ticket',
        targetId: target.id,
        targetLabel: `${target.ticketNumber || target.id}: ${target.subject}`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'update_donation': {
      const target = findDonation(String(args.id || ''));
      if (!target) throw new Error(`Donation "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Donation',
        targetId: target.id,
        targetLabel: `${target.donorName} (${target.referenceCode})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'create_short_link':
      return { operation: 'create', module: 'Short Link', targetLabel: String(args.title || args.targetUrl || 'New Link') };
    case 'update_short_link': {
      const target = findShortLink(String(args.id || ''));
      if (!target) throw new Error(`Short link "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Short Link',
        targetId: target.id,
        targetLabel: `${target.title} (/${target.code})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_payment': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create') {
        return { operation: 'create', module: 'Payment Record', targetLabel: String(args.payerName || 'New Payment') };
      }
      if (op === 'update_config') {
        return { operation: 'update', module: 'Payment Gateway Config', targetId: 'payment_config', targetLabel: 'Payment & QR Gateway Settings' };
      }
      const target = findPayment(String(args.id || ''));
      if (!target) throw new Error(`Payment "${args.id}" was not found. Use list_admin_records("payments") first.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Payment Record',
        targetId: target.id,
        targetLabel: `${target.invoiceNumber} — ${target.payerName} (PKR ${target.amountPkr})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_id_card': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        const ref = String(args.refCode || args.id || '').trim();
        if (!ref) throw new Error('refCode is required to issue an ID card.');
        return { operation: 'create', module: 'Official ID Card', targetLabel: `Issue ID Card (${ref})`, normalizedArgs: { ...args, refCode: ref } };
      }
      const target = findIdCard(String(args.id || args.refCode || ''));
      if (!target) throw new Error(`ID Card "${args.id || args.refCode}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Official ID Card',
        targetId: target.id,
        targetLabel: `${target.fullName} (${target.referenceCode})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_appointment_letter': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        const ref = String(args.referenceCode || args.id || '').trim();
        if (!ref) throw new Error('referenceCode is required to issue an appointment letter.');
        return { operation: 'create', module: 'Appointment Letter', targetLabel: `${args.designation || 'Appointment'} (${ref})`, normalizedArgs: { ...args, referenceCode: ref } };
      }
      const target = findAppointmentLetter(String(args.id || args.referenceCode || ''));
      if (!target) throw new Error(`Appointment letter "${args.id}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Appointment Letter',
        targetId: target.id,
        targetLabel: `${target.letterNumber} — ${target.appointeeName}`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_signatory': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create') {
        return { operation: 'create', module: 'Authorized Signatory', targetLabel: String(args.name || 'New Signatory') };
      }
      const target = findSignatory(String(args.id || args.name || ''));
      if (!target) throw new Error(`Signatory "${args.id}" was not found.`);
      return {
        operation: 'update',
        module: 'Authorized Signatory',
        targetId: target.id,
        targetLabel: `${target.name} (${target.title})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_registration': {
      const mod = String(args.module || '').toLowerCase().trim();
      const op = String(args.operation || 'update').toLowerCase().trim();
      const target =
        mod === 'program_registration'
          ? findProgramRegistration(String(args.id || ''))
          : findEventRegistration(String(args.id || ''));
      if (!target) throw new Error(`Registration "${args.id}" in ${mod} was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: mod === 'program_registration' ? 'Program Registration' : 'Event Registration',
        targetId: target.id,
        targetLabel: `${target.registrationCode} — ${target.fullName}`,
        normalizedArgs: { ...args, module: mod, id: target.id }
      };
    }
    case 'manage_event_certificate': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        return { operation: 'create', module: 'Event E-Certificate', targetLabel: String(args.recipientName || 'Delegate E-Certificate') };
      }
      const target = findEventCertificate(String(args.id || ''));
      if (!target) throw new Error(`Event E-Certificate "${args.id}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Event E-Certificate',
        targetId: target.id,
        targetLabel: `${target.certificateCode} — ${target.recipientName}`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_meeting': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create') {
        return { operation: 'create', module: 'Video Meeting', targetLabel: String(args.title || 'New Meeting') };
      }
      const target = findMeeting(String(args.id || ''));
      if (!target) throw new Error(`Meeting "${args.id}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Video Meeting',
        targetId: target.id,
        targetLabel: `${target.title} (${target.meetingCode})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'manage_support_conversation': {
      const op = String(args.operation || '').toLowerCase().trim();
      const target = findSupportConversation(String(args.id || ''));
      if (!target) throw new Error(`Support conversation "${args.id}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Live Support Chat',
        targetId: target.id,
        targetLabel: `${target.visitorName || target.sessionId}`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'send_admin_email': {
      const { valid, invalid } = parseRecipientList(args.to);
      if (invalid.length > 0) throw new Error(`Invalid email address(es): ${invalid.join(', ')}`);
      if (valid.length === 0) throw new Error('At least one valid recipient email address is required.');
      return {
        operation: 'create',
        module: 'Send Official Email',
        targetId: valid.join(', '),
        targetLabel: `${String(args.subject || 'Email')} → ${valid.join(', ')}`
      };
    }
    case 'manage_team_chat': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create_room') {
        return { operation: 'create', module: 'Admin Team Chat Room', targetLabel: String(args.roomName || 'New Room') };
      }
      const roomId = String(args.roomId || 'chat_room_general').trim();
      return {
        operation: 'create',
        module: 'Admin Team Chat Message',
        targetId: roomId,
        targetLabel: `Message to room ${roomId}`,
        normalizedArgs: { ...args, roomId }
      };
    }
    case 'manage_staff_user': {
      const op = String(args.operation || '').toLowerCase().trim();
      const target = findStaffUser(String(args.id || ''));
      if (!target) throw new Error(`Staff user "${args.id}" was not found.`);
      return {
        operation: op === 'delete' ? 'delete' : 'update',
        module: 'Staff Access Control',
        targetId: target.id,
        targetLabel: `${target.name} (${target.role})`,
        normalizedArgs: { ...args, id: target.id }
      };
    }
    case 'delete_record': {
      const mod = String(args.module || '').toLowerCase().trim();
      const id = String(args.id || '').trim();
      let target: any = null;
      if (mod === 'event') target = findEvent(id);
      else if (mod === 'news') target = findNews(id);
      else if (mod === 'program') target = findProgram(id);
      else if (mod === 'team') target = findTeamMember(id);
      else if (mod === 'faq') target = findFaq(id);
      else if (mod === 'gallery') target = findGallery(id);
      else if (mod === 'short_link') target = findShortLink(id);
      else if (mod === 'inquiry') target = findInquiry(id);
      else if (mod === 'application') target = db.getApplicationById(id);
      else if (mod === 'volunteer') target = findVolunteer(id);
      else if (mod === 'membership') target = db.getMembershipApplicationById(id);
      else if (mod === 'member') target = findMember(id);
      else if (mod === 'donation') target = findDonation(id);
      else if (mod === 'payment') target = findPayment(id);
      else if (mod === 'payment_alert') target = findPaymentAlert(id);
      else if (mod === 'id_card') target = findIdCard(id);
      else if (mod === 'appointment_letter') target = findAppointmentLetter(id);
      else if (mod === 'event_registration') target = findEventRegistration(id);
      else if (mod === 'program_registration') target = findProgramRegistration(id);
      else if (mod === 'event_certificate') target = findEventCertificate(id);
      else if (mod === 'meeting') target = findMeeting(id);
      else if (mod === 'support_conversation') target = findSupportConversation(id);
      else if (mod === 'email_log') target = findEmailLog(id);
      if (!target) throw new Error(`Record "${id}" in module "${mod}" was not found.`);
      const label =
        target.title ||
        target.fullName ||
        target.appointeeName ||
        target.recipientName ||
        target.donorName ||
        target.payerName ||
        target.visitorName ||
        target.name ||
        target.question ||
        target.subject ||
        target.letterNumber ||
        target.invoiceNumber ||
        target.certificateCode ||
        target.id;
      return {
        operation: 'delete',
        module: mod,
        targetId: target.id,
        targetLabel: String(label),
        normalizedArgs: { module: mod, id: target.id }
      };
    }
    default:
      return { operation: 'update', module: 'Admin Panel' };
  }
}

export function storePendingAction(adminUser: AdminIdentity, action: AdminAiAction): PendingAdminAiAction {
  if (action.type === 'manage_staff_user') {
    assertSuperAdmin(adminUser, 'Staff Access Control accounts');
  }
  const now = Date.now();
  for (const [id, item] of pendingActions) {
    if (item.expiresAt <= now) pendingActions.delete(id);
  }
  const meta = describePendingAction(action.type, action.args);
  const storedArgs = meta.normalizedArgs || action.args;
  const id = crypto.randomUUID();
  const expiresAt = now + ACTION_TTL_MS;
  pendingActions.set(id, {
    userId: adminUser.userId,
    action: { type: action.type, args: storedArgs },
    meta: {
      type: action.type,
      operation: meta.operation,
      module: meta.module,
      targetId: meta.targetId,
      targetLabel: meta.targetLabel
    },
    expiresAt
  });
  return {
    id,
    type: action.type,
    operation: meta.operation,
    module: meta.module,
    targetId: meta.targetId,
    targetLabel: meta.targetLabel,
    args: storedArgs,
    expiresAt: new Date(expiresAt).toISOString()
  };
}

export function consumePendingAdminAiAction(userId: string, confirmationId: string): AdminAiAction {
  const item = pendingActions.get(confirmationId);
  if (!item || item.userId !== userId || item.expiresAt <= Date.now()) {
    pendingActions.delete(confirmationId);
    throw new Error('This confirmation has expired or does not belong to your admin session. Please ask the AI again.');
  }
  pendingActions.delete(confirmationId);
  return item.action;
}

let cachedAdminSystemPrompt: { text: string; expiresAt: number } | null = null;

function buildSystemPrompt() {
  if (cachedAdminSystemPrompt && cachedAdminSystemPrompt.expiresAt > Date.now()) {
    return cachedAdminSystemPrompt.text;
  }

  const settings = db.getSettings();
  const stats = db.getDashboardStats();

  const text = `You are NexGen Council's Full-Access Admin AI Assistant, used exclusively by authenticated administrators. Reply in the exact language used by the admin (English, Roman Urdu, or Urdu).

ORGANIZATION: ${settings.organizationName || 'NexGen Women Empowerment & Youth Leadership Council'}
LIVE STATS: ${stats.totalVolunteers} volunteers, ${stats.pendingApplications} pending volunteer apps, ${stats.pendingMembershipApplications || 0} pending membership apps, ${stats.totalPrograms} programs, ${stats.totalEvents} events, ${stats.totalNewsPosts} news posts, ${stats.totalDrafts || 0} drafts in Draft Center, ${stats.unreadInquiries} open/unread inquiries, ${stats.pendingPayments || 0} pending payments.

YOUR FULL ADMIN PANEL CAPABILITIES:
1. READ & INSPECT EVERYTHING:
   - \`get_admin_dashboard_overview\`: Live counts across every module (CMS, Draft Center, Volunteer/Membership apps, Payments, ID Cards, Letters, Registrations, Certificates, Live Support, Emails, Short Links, Meetings).
   - \`list_admin_records\` & \`get_admin_record\`: Inspect and search EVERY module: \`events\`, \`news\`, \`programs\`, \`team\`, \`gallery\`, \`faqs\`, \`drafts\`, \`applications\`, \`volunteers\`, \`memberships\`, \`members\`, \`inquiries\`, \`donations\`, \`payments\`, \`payment_alerts\`, \`payment_config\`, \`id_cards\`, \`appointment_letters\`, \`eligible_appointees\`, \`signatories\`, \`event_registrations\`, \`program_registrations\`, \`event_certificates\`, \`support_conversations\`, \`email_logs\`, \`short_links\`, \`meetings\`, \`team_chat\`, \`settings\`, and (for Super Admin) \`users\`.
   - \`get_analytics_summary\` (visitor traffic, top pages, conversion rate), \`get_database_overview\` (Super Admin database stats), and \`query_activity_logs\` (audit trail).
2. CREATE & MANAGE ALL CONTENT & OPERATIONS:
   - CMS & Drafts: \`create_event\`, \`update_event\`, \`create_news\`, \`update_news\`, \`create_program\`, \`update_program\`, \`create_team_member\`, \`update_team_member\`, \`create_faq\`, \`update_faq\`, \`create_gallery_item\`, \`update_gallery_item\`, \`publish_draft\`, \`update_settings\`.
   - People & Inquiries & Links: \`update_volunteer_application\`, \`update_volunteer\`, \`update_membership_application\`, \`update_member\`, \`update_inquiry\`, \`update_donation\`, \`create_short_link\`, \`update_short_link\`.
   - Payments & Credentials: \`manage_payment\`, \`manage_id_card\`, \`manage_appointment_letter\`, \`manage_signatory\`, \`manage_registration\`, \`manage_event_certificate\`.
   - Comms & Governance: \`manage_meeting\`, \`manage_support_conversation\`, \`send_admin_email\`, \`manage_team_chat\`, \`manage_staff_user\` (Super Admin only), and \`delete_record\` (all deletable modules).

CRITICAL EXECUTION RULES:
- **ALWAYS LOOK UP EXISTING RECORDS BEFORE EDITING OR DELETING**: When the admin asks to inspect, edit, verify, approve, issue a letter/ID card/certificate for, reply to, or delete an existing item, FIRST call \`list_admin_records\` / \`get_admin_record\` to obtain the exact \`id\` and live data! Never guess an ID or fabricate fields.
- **CONFIRMATION SAFETY**: All mutating tool calls create a Pending Action review card for admin confirmation. Never claim a change has already been saved until the confirmation step completes.
- **DRAFTS BY DEFAULT FOR NEW CONTENT**: On \`create_event\`, \`create_news\`, \`create_program\`, \`create_team_member\`, \`create_faq\`, set \`publish=true\` ONLY if explicitly requested; otherwise keep as Draft for Draft Center (/admin/drafts).
- **IMAGES**: When an image is attached/uploaded in chat, use its exact \`/uploads/...\` URL in \`imageUrl\` / \`photoUrl\`.
- **SECURITY**: Never request, invent, or expose passwords, hashes, 2FA secrets, backup codes, API keys, session tokens, or payment webhook secrets. Respect role restrictions cleanly.`;

  cachedAdminSystemPrompt = { text, expiresAt: Date.now() + 20_000 };
  return text;
}

async function generateWithRetry(
  contents: Content[],
  systemInstruction: string,
  includeTools = true
): Promise<GenerateContentResponse> {
  const ai = getGeminiClient();
  const tools = includeTools ? [{ functionDeclarations: declarations }] : undefined;
  const candidates = MODEL_CANDIDATES.filter(m => !unavailableModels.has(m));
  const ordered = candidates.length > 0 ? candidates : [...MODEL_CANDIDATES];
  let lastErr: any;

  for (const modelName of ordered) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await ai.models.generateContent({
          model: modelName,
          contents,
          config: tools ? { systemInstruction, tools } : { systemInstruction }
        });
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || '').toLowerCase();
        const status = err?.status || err?.code;
        if (status === 404 || msg.includes('not_found') || msg.includes('not found')) {
          unavailableModels.add(modelName);
          break;
        }
        const transient = status === 429 || status === 503 || status === 500 || msg.includes('timeout');
        if (!transient || attempt === 2) throw err;
        await new Promise(r => setTimeout(r, attempt * 600));
      }
    }
  }
  throw lastErr;
}

const READ_TOOLS = new Set([
  'get_admin_dashboard_overview',
  'list_admin_records',
  'get_admin_record',
  'get_analytics_summary',
  'get_database_overview',
  'query_activity_logs'
]);

const MUTATING_TOOLS = new Set([
  'create_event',
  'update_event',
  'create_news',
  'update_news',
  'create_program',
  'update_program',
  'create_team_member',
  'update_team_member',
  'create_faq',
  'update_faq',
  'create_gallery_item',
  'update_gallery_item',
  'publish_draft',
  'update_settings',
  'update_volunteer_application',
  'update_volunteer',
  'update_membership_application',
  'update_member',
  'update_inquiry',
  'update_donation',
  'create_short_link',
  'update_short_link',
  'manage_payment',
  'manage_id_card',
  'manage_appointment_letter',
  'manage_signatory',
  'manage_registration',
  'manage_event_certificate',
  'manage_meeting',
  'manage_support_conversation',
  'send_admin_email',
  'manage_team_chat',
  'manage_staff_user',
  'delete_record'
]);

export async function handleAdminAiChat(params: {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string; imageUrl?: string }>;
  imageUrl?: string;
  adminUser: AdminIdentity;
}) {
  const message = (params.message || '').trim().slice(0, 4000);
  if (!message && !params.imageUrl) throw new Error('Message or image attachment is required.');

  const workingContents: Content[] = (params.history || []).slice(-14).map(item => {
    const parts: any[] = [];
    if (item.imageUrl) {
      parts.push({ text: `[Admin previously attached image: ${String(item.imageUrl).slice(0, 500)}]` });
    }
    if (item.text) {
      parts.push({ text: String(item.text).slice(0, 4000) });
    }
    if (parts.length === 0) parts.push({ text: '' });
    return {
      role: item.role,
      parts
    };
  });

  const userParts: any[] = [];
  if (params.imageUrl) {
    userParts.push({ text: `Admin attached this website image asset: ${String(params.imageUrl).slice(0, 500)}` });
  }
  if (message) {
    userParts.push({ text: message });
  }
  workingContents.push({ role: 'user', parts: userParts });

  const systemInstruction = buildSystemPrompt();
  let response = await generateWithRetry(workingContents, systemInstruction, true);

  for (let step = 0; step < 5; step += 1) {
    const fnCalls = response.functionCalls;
    const modelContent = response.candidates?.[0]?.content;
    if (!fnCalls || fnCalls.length === 0 || !modelContent) break;

    const mutatingCall = fnCalls.find(c => c.name && MUTATING_TOOLS.has(c.name));
    if (mutatingCall && mutatingCall.name) {
      const args = (mutatingCall.args || {}) as Record<string, any>;
      try {
        const pendingAction = storePendingAction(params.adminUser, {
          type: mutatingCall.name,
          args
        });
        const actionDesc =
          pendingAction.operation === 'delete'
            ? `delete **${pendingAction.targetLabel || pendingAction.targetId}** (${pendingAction.module})`
            : pendingAction.operation === 'update'
            ? `update **${pendingAction.targetLabel || pendingAction.targetId}** (${pendingAction.module})`
            : pendingAction.operation === 'publish'
            ? `publish **${pendingAction.targetLabel || pendingAction.targetId}** from Draft Center`
            : `create **${pendingAction.targetLabel || pendingAction.module}**`;
        return {
          success: true,
          reply: `I prepared a proposal to ${actionDesc}. Nothing has been changed yet — please review the details below and click **Confirm and apply** if everything looks right.`,
          pendingAction
        };
      } catch (err: any) {
        // Feed validation/lookup error back to Gemini so it can self-correct via list_admin_records!
        workingContents.push(modelContent);
        workingContents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: mutatingCall.id,
                name: mutatingCall.name,
                response: { success: false, error: err?.message || 'Target record not found or invalid parameters.' }
              }
            }
          ]
        });
        response = await generateWithRetry(workingContents, systemInstruction, true);
        continue;
      }
    }

    const readCalls = fnCalls.filter(c => c.name && READ_TOOLS.has(c.name));
    if (readCalls.length === 0) break;

    workingContents.push(modelContent);
    const responseParts = await Promise.all(
      readCalls.map(async call => {
        try {
          const toolResult = await executeReadTool(
            call.name!,
            (call.args || {}) as Record<string, any>,
            params.adminUser
          );
          return {
            functionResponse: {
              id: call.id,
              name: call.name!,
              response: toolResult
            }
          };
        } catch (err: any) {
          return {
            functionResponse: {
              id: call.id,
              name: call.name!,
              response: { success: false, error: err?.message || 'Failed to read module.' }
            }
          };
        }
      })
    );

    workingContents.push({ role: 'user', parts: responseParts });
    response = await generateWithRetry(workingContents, systemInstruction, step < 4);
  }

  return {
    success: true,
    reply: (response.text || '').trim() || 'I could not prepare a response. Please rephrase your request.',
    pendingAction: null
  };
}

export async function executeAdminAiAction(
  action: AdminAiAction,
  admin: AdminIdentity,
  ipAddress = 'unknown'
) {
  const args = action?.args && typeof action.args === 'object' ? action.args : {};
  let result: any;
  let actionName = '';
  let entityType = '';
  let contentType: string | undefined;
  let isDraft = false;
  let operation: 'create' | 'update' | 'publish' | 'delete' = 'create';

  switch (action?.type) {
    // --- EVENTS ---
    case 'create_event': {
      const title = requiredText(args, 'title', 160);
      const date = requiredText(args, 'date', 40);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Event date must use YYYY-MM-DD format.');
      const imgUrl = safeImageUrl(args.imageUrl);
      const status = args.publish === true ? 'Upcoming' : 'Draft';
      isDraft = status === 'Draft';
      contentType = 'event';
      operation = 'create';
      result = db.createEvent({
        title,
        category: requiredText(args, 'category', 80),
        date,
        time: requiredText(args, 'time', 80),
        location: requiredText(args, 'location', 200),
        description: sanitizeRichHtmlServer(requiredText(args, 'description', 15000)),
        image: imgUrl,
        coverImage: imgUrl,
        imageAlt: optionalText(args, 'imageAlt', 220) || undefined,
        isVirtual: Boolean(args.isVirtual),
        capacity: Math.max(0, Math.min(100000, Math.floor(Number(args.capacity) || 0))),
        showCapacity: args.showCapacity !== undefined ? Boolean(args.showCapacity) : true,
        waitlistEnabled: Boolean(args.waitlistEnabled),
        registrationUrl: args.registrationUrl !== undefined ? safeOptionalUrl(args.registrationUrl, 400) : undefined,
        status,
        createdBy: admin.userId,
        createdByName: admin.name,
        updatedByName: admin.name
      } as any);
      actionName = isDraft ? 'ADMIN_CREATED_DRAFT' : 'ADMIN_AI_CREATED_EVENT';
      entityType = isDraft ? 'Event' : 'EventItem';
      break;
    }
    case 'update_event': {
      const existing = findEvent(String(args.id || ''));
      if (!existing) throw new Error('Event not found.');
      const patch: Record<string, any> = { updatedByName: admin.name };
      if (args.title !== undefined) patch.title = requiredText(args, 'title', 160);
      if (args.slug !== undefined) patch.slug = slugify(String(args.slug));
      if (args.category !== undefined) patch.category = requiredText(args, 'category', 80);
      if (args.date !== undefined) patch.date = requiredText(args, 'date', 40);
      if (args.time !== undefined) patch.time = requiredText(args, 'time', 80);
      if (args.location !== undefined) patch.location = requiredText(args, 'location', 200);
      if (args.description !== undefined) {
        patch.description = sanitizeRichHtmlServer(requiredText(args, 'description', 15000));
      }
      if (args.imageUrl !== undefined) {
        const imgUrl = safeImageUrl(args.imageUrl);
        patch.image = imgUrl;
        patch.coverImage = imgUrl;
      }
      if (args.imageAlt !== undefined) patch.imageAlt = optionalText(args, 'imageAlt', 220) || undefined;
      if (args.isVirtual !== undefined) patch.isVirtual = Boolean(args.isVirtual);
      if (args.capacity !== undefined) {
        patch.capacity = Math.max(0, Math.min(100000, Math.floor(Number(args.capacity) || 0)));
      }
      if (args.showCapacity !== undefined) patch.showCapacity = Boolean(args.showCapacity);
      if (args.waitlistEnabled !== undefined) patch.waitlistEnabled = Boolean(args.waitlistEnabled);
      if (args.registrationUrl !== undefined) patch.registrationUrl = safeOptionalUrl(args.registrationUrl, 400);
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Upcoming', 'Past', 'Draft'].includes(s)) {
          throw new Error('Event status must be Upcoming, Past, or Draft.');
        }
        patch.status = s;
      }
      result = db.updateEvent(existing.id, patch);
      contentType = 'event';
      operation = 'update';
      isDraft = result?.status === 'Draft';
      actionName = isDraft ? 'ADMIN_UPDATED_DRAFT' : 'ADMIN_AI_UPDATED_EVENT';
      entityType = 'EventItem';
      break;
    }

    // --- NEWS ---
    case 'create_news': {
      const title = requiredText(args, 'title', 160);
      const status = args.publish === true ? 'Published' : 'Draft';
      isDraft = status === 'Draft';
      contentType = 'news';
      operation = 'create';
      result = db.createNews({
        title,
        slug: args.slug ? slugify(String(args.slug)) : slugify(title),
        category: requiredText(args, 'category', 80),
        author: optionalText(args, 'author', 120, admin.name),
        authorRole: optionalText(args, 'authorRole', 120) || undefined,
        coverImage: safeImageUrl(args.imageUrl),
        imageAlt: optionalText(args, 'imageAlt', 220) || undefined,
        summary: sanitizeRichHtmlServer(requiredText(args, 'summary', 1500)),
        content: sanitizeRichHtmlServer(requiredText(args, 'content', 30000)),
        publishedAt: optionalText(args, 'publishedAt', 20, new Date().toISOString().slice(0, 10)),
        tags: args.tags !== undefined ? normalizeStringArray(args.tags, 15, 60) : undefined,
        seoTitle: optionalText(args, 'seoTitle', 160) || undefined,
        seoDescription: optionalText(args, 'seoDescription', 320) || undefined,
        status,
        featured: Boolean(args.featured),
        createdBy: admin.userId,
        createdByName: admin.name,
        updatedByName: admin.name
      } as any);
      actionName = isDraft ? 'ADMIN_CREATED_DRAFT' : 'ADMIN_AI_CREATED_NEWS';
      entityType = isDraft ? 'News & Announcement' : 'NewsItem';
      break;
    }
    case 'update_news': {
      const existing = findNews(String(args.id || ''));
      if (!existing) throw new Error('News article not found.');
      const patch: Record<string, any> = { updatedByName: admin.name };
      if (args.title !== undefined) patch.title = requiredText(args, 'title', 160);
      if (args.slug !== undefined) patch.slug = slugify(String(args.slug));
      if (args.category !== undefined) patch.category = requiredText(args, 'category', 80);
      if (args.author !== undefined) patch.author = requiredText(args, 'author', 120);
      if (args.authorRole !== undefined) patch.authorRole = optionalText(args, 'authorRole', 120);
      if (args.imageUrl !== undefined) patch.coverImage = safeImageUrl(args.imageUrl);
      if (args.imageAlt !== undefined) patch.imageAlt = optionalText(args, 'imageAlt', 220) || undefined;
      if (args.summary !== undefined) patch.summary = sanitizeRichHtmlServer(requiredText(args, 'summary', 1500));
      if (args.content !== undefined) patch.content = sanitizeRichHtmlServer(requiredText(args, 'content', 30000));
      if (args.publishedAt !== undefined) patch.publishedAt = optionalText(args, 'publishedAt', 20);
      if (args.tags !== undefined) patch.tags = normalizeStringArray(args.tags, 15, 60);
      if (args.seoTitle !== undefined) patch.seoTitle = optionalText(args, 'seoTitle', 160);
      if (args.seoDescription !== undefined) patch.seoDescription = optionalText(args, 'seoDescription', 320);
      if (args.featured !== undefined) patch.featured = Boolean(args.featured);
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Published', 'Draft'].includes(s)) throw new Error('News status must be Published or Draft.');
        patch.status = s;
      }
      result = db.updateNews(existing.id, patch);
      contentType = 'news';
      operation = 'update';
      isDraft = result?.status === 'Draft';
      actionName = isDraft ? 'ADMIN_UPDATED_DRAFT' : 'ADMIN_AI_UPDATED_NEWS';
      entityType = 'NewsItem';
      break;
    }

    // --- PROGRAMS ---
    case 'create_program': {
      const title = requiredText(args, 'title', 160);
      const status = args.publish === true ? 'Published' : 'Draft';
      isDraft = status === 'Draft';
      contentType = 'program';
      operation = 'create';
      result = db.createProgram({
        title,
        slug: args.slug ? slugify(String(args.slug)) : slugify(title),
        category: requiredText(args, 'category', 80),
        shortDescription: requiredText(args, 'shortDescription', 800),
        fullDescription: sanitizeRichHtmlServer(requiredText(args, 'fullDescription', 20000)),
        targetAudience: optionalText(args, 'targetAudience', 300, 'Women and youth leaders'),
        startDate: optionalText(args, 'startDate', 60),
        endDate: optionalText(args, 'endDate', 60),
        coverImage: safeImageUrl(args.imageUrl),
        imageAlt: optionalText(args, 'imageAlt', 220) || undefined,
        curriculumHighlights:
          args.curriculumHighlights !== undefined
            ? normalizeStringArray(args.curriculumHighlights, 20, 180)
            : undefined,
        applicationStatus:
          args.applicationStatus === 'coming_soon' || args.applicationStatus === 'closed'
            ? args.applicationStatus
            : 'open',
        applyButtonText: optionalText(args, 'applyButtonText', 60) || undefined,
        applicationStatusNote: optionalText(args, 'applicationStatusNote', 240) || undefined,
        capacity: args.capacity !== undefined ? Math.max(0, Math.floor(Number(args.capacity) || 0)) : undefined,
        showCapacity: args.showCapacity !== undefined ? Boolean(args.showCapacity) : true,
        waitlistEnabled: Boolean(args.waitlistEnabled),
        status,
        featured: Boolean(args.featured),
        createdBy: admin.userId,
        createdByName: admin.name,
        updatedByName: admin.name
      } as any);
      actionName = isDraft ? 'ADMIN_CREATED_DRAFT' : 'ADMIN_AI_CREATED_PROGRAM';
      entityType = 'Program';
      break;
    }
    case 'update_program': {
      const existing = findProgram(String(args.id || ''));
      if (!existing) throw new Error('Program not found.');
      const patch: Record<string, any> = { updatedByName: admin.name };
      if (args.title !== undefined) patch.title = requiredText(args, 'title', 160);
      if (args.slug !== undefined) patch.slug = slugify(String(args.slug));
      if (args.category !== undefined) patch.category = requiredText(args, 'category', 80);
      if (args.shortDescription !== undefined) patch.shortDescription = requiredText(args, 'shortDescription', 800);
      if (args.fullDescription !== undefined) {
        patch.fullDescription = sanitizeRichHtmlServer(requiredText(args, 'fullDescription', 20000));
      }
      if (args.targetAudience !== undefined) patch.targetAudience = optionalText(args, 'targetAudience', 300);
      if (args.startDate !== undefined) patch.startDate = optionalText(args, 'startDate', 60);
      if (args.endDate !== undefined) patch.endDate = optionalText(args, 'endDate', 60);
      if (args.imageUrl !== undefined) patch.coverImage = safeImageUrl(args.imageUrl);
      if (args.imageAlt !== undefined) patch.imageAlt = optionalText(args, 'imageAlt', 220) || undefined;
      if (args.curriculumHighlights !== undefined) {
        patch.curriculumHighlights = normalizeStringArray(args.curriculumHighlights, 20, 180);
      }
      if (args.applicationStatus !== undefined) {
        const appStatus = String(args.applicationStatus).trim();
        if (!['open', 'coming_soon', 'closed'].includes(appStatus)) {
          throw new Error('applicationStatus must be open, coming_soon, or closed.');
        }
        patch.applicationStatus = appStatus;
      }
      if (args.applyButtonText !== undefined) patch.applyButtonText = optionalText(args, 'applyButtonText', 60);
      if (args.applicationStatusNote !== undefined) patch.applicationStatusNote = optionalText(args, 'applicationStatusNote', 240);
      if (args.capacity !== undefined) patch.capacity = Math.max(0, Math.floor(Number(args.capacity) || 0));
      if (args.showCapacity !== undefined) patch.showCapacity = Boolean(args.showCapacity);
      if (args.waitlistEnabled !== undefined) patch.waitlistEnabled = Boolean(args.waitlistEnabled);
      if (args.featured !== undefined) patch.featured = Boolean(args.featured);
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Published', 'Draft', 'Archived'].includes(s)) {
          throw new Error('Program status must be Published, Draft, or Archived.');
        }
        patch.status = s;
      }
      result = db.updateProgram(existing.id, patch);
      contentType = 'program';
      operation = 'update';
      isDraft = result?.status === 'Draft' || result?.status === 'Archived';
      actionName = result?.status === 'Draft' ? 'ADMIN_UPDATED_DRAFT' : 'ADMIN_AI_UPDATED_PROGRAM';
      entityType = 'Program';
      break;
    }

    // --- TEAM ---
    case 'create_team_member': {
      const name = requiredText(args, 'name', 120);
      const active = args.publish === true;
      isDraft = !active;
      contentType = 'team';
      operation = 'create';
      result = db.createTeamMember({
        name,
        position: requiredText(args, 'position', 120),
        department: requiredText(args, 'department', 120),
        bio: requiredText(args, 'bio', 4000),
        image: safeImageUrl(args.imageUrl),
        imageAlt: optionalText(args, 'imageAlt', 220) || undefined,
        email: optionalText(args, 'email', 160),
        linkedinUrl: args.linkedinUrl !== undefined ? safeOptionalUrl(args.linkedinUrl, 300) : '',
        twitterUrl: args.twitterUrl !== undefined ? safeOptionalUrl(args.twitterUrl, 300) : '',
        displayOrder:
          args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))
            ? Math.max(1, Math.floor(Number(args.displayOrder)))
            : 99,
        active,
        createdBy: admin.userId,
        createdByName: admin.name,
        updatedByName: admin.name
      } as any);
      actionName = isDraft ? 'ADMIN_CREATED_DRAFT' : 'ADMIN_AI_CREATED_TEAM_MEMBER';
      entityType = isDraft ? 'Team Profile' : 'TeamMember';
      break;
    }
    case 'update_team_member': {
      const existing = findTeamMember(String(args.id || ''));
      if (!existing) throw new Error('Team member not found.');
      const patch: Record<string, any> = { updatedByName: admin.name };
      if (args.name !== undefined) patch.name = requiredText(args, 'name', 120);
      if (args.position !== undefined) patch.position = requiredText(args, 'position', 120);
      if (args.department !== undefined) patch.department = requiredText(args, 'department', 120);
      if (args.bio !== undefined) patch.bio = requiredText(args, 'bio', 4000);
      if (args.email !== undefined) patch.email = optionalText(args, 'email', 160);
      if (args.linkedinUrl !== undefined) patch.linkedinUrl = safeOptionalUrl(args.linkedinUrl, 300);
      if (args.twitterUrl !== undefined) patch.twitterUrl = safeOptionalUrl(args.twitterUrl, 300);
      if (args.imageUrl !== undefined) patch.image = safeImageUrl(args.imageUrl);
      if (args.imageAlt !== undefined) patch.imageAlt = optionalText(args, 'imageAlt', 220) || undefined;
      if (args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))) {
        patch.displayOrder = Math.max(1, Math.floor(Number(args.displayOrder)));
      }
      if (args.active !== undefined) patch.active = Boolean(args.active);
      result = db.updateTeamMember(existing.id, patch);
      contentType = 'team';
      operation = 'update';
      isDraft = result?.active === false;
      actionName = isDraft ? 'ADMIN_UPDATED_DRAFT' : 'ADMIN_AI_UPDATED_TEAM_MEMBER';
      entityType = 'TeamMember';
      break;
    }

    // --- FAQS ---
    case 'create_faq': {
      const question = requiredText(args, 'question', 400);
      const answer = requiredText(args, 'answer', 4000);
      const category = optionalText(args, 'category', 80, 'About NexGen Council');
      const active = args.publish === true;
      isDraft = !active;
      contentType = 'faq';
      operation = 'create';
      result = db.createFaq({
        category,
        question,
        answer,
        displayOrder:
          args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))
            ? Math.max(1, Math.floor(Number(args.displayOrder)))
            : 0,
        active,
        createdBy: admin.userId,
        createdByName: admin.name,
        updatedByName: admin.name
      });
      actionName = isDraft ? 'ADMIN_CREATED_DRAFT' : 'ADMIN_AI_CREATED_FAQ';
      entityType = isDraft ? 'FAQ Entry' : 'FAQ';
      break;
    }
    case 'update_faq': {
      const existing = findFaq(String(args.id || ''));
      if (!existing) throw new Error('FAQ entry not found.');
      const patch: Record<string, any> = { updatedByName: admin.name };
      if (args.category !== undefined) patch.category = requiredText(args, 'category', 80);
      if (args.question !== undefined) patch.question = requiredText(args, 'question', 400);
      if (args.answer !== undefined) patch.answer = requiredText(args, 'answer', 4000);
      if (args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))) {
        patch.displayOrder = Math.max(1, Math.floor(Number(args.displayOrder)));
      }
      if (args.active !== undefined) patch.active = Boolean(args.active);
      result = db.updateFaq(existing.id, patch);
      contentType = 'faq';
      operation = 'update';
      isDraft = result?.active === false;
      actionName = isDraft ? 'ADMIN_UPDATED_DRAFT' : 'ADMIN_AI_UPDATED_FAQ';
      entityType = 'FAQ';
      break;
    }

    // --- GALLERY ---
    case 'create_gallery_item': {
      operation = 'create';
      contentType = 'gallery';
      result = db.createGalleryItem({
        title: requiredText(args, 'title', 160),
        category: requiredText(args, 'category', 80),
        imageUrl: safeImageUrl(args.imageUrl),
        imageAlt: optionalText(args, 'imageAlt', 220) || undefined,
        caption: optionalText(args, 'caption', 400) || undefined,
        date: optionalText(args, 'date', 20, new Date().toISOString().slice(0, 10)),
        displayOrder:
          args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))
            ? Math.max(1, Math.floor(Number(args.displayOrder)))
            : 99
      });
      actionName = 'ADMIN_AI_CREATED_GALLERY_ITEM';
      entityType = 'GalleryItem';
      break;
    }
    case 'update_gallery_item': {
      const existing = findGallery(String(args.id || ''));
      if (!existing) throw new Error('Gallery item not found.');
      const patch: Record<string, any> = {};
      if (args.title !== undefined) patch.title = requiredText(args, 'title', 160);
      if (args.category !== undefined) patch.category = requiredText(args, 'category', 80);
      if (args.imageUrl !== undefined) patch.imageUrl = safeImageUrl(args.imageUrl);
      if (args.imageAlt !== undefined) patch.imageAlt = optionalText(args, 'imageAlt', 220);
      if (args.caption !== undefined) patch.caption = optionalText(args, 'caption', 400);
      if (args.date !== undefined) patch.date = optionalText(args, 'date', 20);
      if (args.displayOrder !== undefined && Number.isFinite(Number(args.displayOrder))) {
        patch.displayOrder = Math.max(1, Math.floor(Number(args.displayOrder)));
      }
      result = db.updateGalleryItem(existing.id, patch);
      contentType = 'gallery';
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_GALLERY_ITEM';
      entityType = 'GalleryItem';
      break;
    }

    // --- DRAFT CENTER PUBLISH ---
    case 'publish_draft': {
      const draftType = String(args.type || '').trim() as DraftContentType;
      const draftId = String(args.id || '').trim();
      const pubRes = await publishAdminDraft(admin, draftType, draftId, ipAddress);
      return {
        type: 'ADMIN_PUBLISHED_DRAFT',
        id: pubRes.id,
        title: pubRes.title,
        status: 'Published',
        isDraft: false,
        contentType: draftType,
        operation: 'publish'
      };
    }

    // --- FULL WEBSITE SETTINGS ---
    case 'update_settings': {
      const current = db.getSettings();
      const updates: Record<string, any> = {};
      const textFields: Array<[string, number]> = [
        ['organizationName', 160],
        ['tagline', 240],
        ['heroHeading', 240],
        ['heroSubheading', 600],
        ['heroTitle', 240],
        ['heroSubtitle', 600],
        ['missionStatement', 2000],
        ['visionStatement', 2000],
        ['historyStatement', 4000],
        ['primaryDomains', 300],
        ['contactPhone', 80],
        ['officeAddress', 300],
        ['directoryHeading', 180],
        ['directoryHeadquarters', 220],
        ['registrationNumber', 160],
        ['footerHeading', 200],
        ['footerSubheading', 400],
        ['footerDescription', 600],
        ['footerOfficeHours', 160],
        ['footerCopyrightText', 220],
        ['footerBadgeText', 120],
        ['metaDescription', 320],
        ['googleSiteVerification', 160],
        ['googleAnalyticsId', 80],
        ['newsSeoTitle', 160],
        ['newsSeoDescription', 320],
        ['emailSenderName', 140],
        ['volunteerWhatsappGroupLink', 400],
        ['volunteerWhatsappGroupLinkMale', 400],
        ['volunteerWhatsappGroupLinkFemale', 400],
        ['membershipWhatsappGroupLink', 400],
        ['membershipWhatsappGroupLinkMale', 400],
        ['membershipWhatsappGroupLinkFemale', 400]
      ];
      for (const [key, maxLen] of textFields) {
        if (args[key] !== undefined) {
          updates[key] = optionalText(args, key, maxLen);
        }
      }
      const booleanFields = [
        'showOfficeAddress',
        'showContactEmail',
        'showContactPhone',
        'showOfficeHours',
        'showRegistrationNumber',
        'showSocialLinks',
        'showDirectoryCard',
        'showDirectoryHeading',
        'showDirectoryHeadquarters',
        'showOfficialTitle',
        'showPrimaryDomains'
      ];
      for (const bKey of booleanFields) {
        if (args[bKey] !== undefined) {
          updates[bKey] = Boolean(args[bKey]);
        }
      }
      if (args.siteUrl !== undefined) {
        updates.siteUrl = safeOptionalUrl(args.siteUrl, 300);
      }
      if (args.contactEmail !== undefined) {
        const email = requiredText(args, 'contactEmail', 160);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid contactEmail.');
        updates.contactEmail = email;
      }
      if (args.emailSenderEmail !== undefined) {
        const email = requiredText(args, 'emailSenderEmail', 160);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid emailSenderEmail.');
        updates.emailSenderEmail = email;
      }
      if (args.emailReplyTo !== undefined) {
        const email = requiredText(args, 'emailReplyTo', 160);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid emailReplyTo.');
        updates.emailReplyTo = email;
      }
      if (args.emailLogoUrl !== undefined) {
        updates.emailLogoUrl = safeImageUrl(args.emailLogoUrl);
      }
      if (
        args.announcementBannerEnabled !== undefined ||
        args.announcementBannerText !== undefined ||
        args.announcementBannerLinkUrl !== undefined ||
        args.announcementBannerLinkText !== undefined
      ) {
        updates.announcementBanner = {
          enabled:
            args.announcementBannerEnabled !== undefined
              ? Boolean(args.announcementBannerEnabled)
              : Boolean(current.announcementBanner?.enabled),
          text:
            args.announcementBannerText !== undefined
              ? optionalText(args, 'announcementBannerText', 500)
              : current.announcementBanner?.text || '',
          linkUrl:
            args.announcementBannerLinkUrl !== undefined
              ? safeOptionalUrl(args.announcementBannerLinkUrl, 300)
              : current.announcementBanner?.linkUrl || '',
          linkText:
            args.announcementBannerLinkText !== undefined
              ? optionalText(args, 'announcementBannerLinkText', 80)
              : current.announcementBanner?.linkText || ''
        };
      }
      if (
        args.socialFacebook !== undefined ||
        args.socialInstagram !== undefined ||
        args.socialLinkedin !== undefined ||
        args.socialTwitter !== undefined ||
        args.socialYoutube !== undefined
      ) {
        updates.socialLinks = {
          ...(current.socialLinks || {}),
          ...(args.socialFacebook !== undefined ? { facebook: safeOptionalUrl(args.socialFacebook, 300) } : {}),
          ...(args.socialInstagram !== undefined ? { instagram: safeOptionalUrl(args.socialInstagram, 300) } : {}),
          ...(args.socialLinkedin !== undefined ? { linkedin: safeOptionalUrl(args.socialLinkedin, 300) } : {}),
          ...(args.socialTwitter !== undefined ? { twitter: safeOptionalUrl(args.socialTwitter, 300) } : {}),
          ...(args.socialYoutube !== undefined ? { youtube: safeOptionalUrl(args.socialYoutube, 300) } : {})
        };
      }
      if (
        args.volunteersCount !== undefined ||
        args.beneficiariesCount !== undefined ||
        args.programsCount !== undefined ||
        args.communitiesCount !== undefined
      ) {
        updates.stats = {
          ...(current.stats || {}),
          ...(args.volunteersCount !== undefined ? { volunteersCount: optionalText(args, 'volunteersCount', 40) } : {}),
          ...(args.beneficiariesCount !== undefined ? { beneficiariesCount: optionalText(args, 'beneficiariesCount', 40) } : {}),
          ...(args.programsCount !== undefined ? { programsCount: optionalText(args, 'programsCount', 40) } : {}),
          ...(args.communitiesCount !== undefined ? { communitiesCount: optionalText(args, 'communitiesCount', 40) } : {})
        };
      }
      if (!Object.keys(updates).length) throw new Error('No supported settings were supplied.');
      result = db.updateSettings(updates);
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_SETTINGS';
      entityType = 'WebsiteSettings';
      break;
    }

    // --- VOLUNTEER APPLICATIONS & VOLUNTEERS ---
    case 'update_volunteer_application': {
      const existing = db.getApplicationById(String(args.id || ''));
      if (!existing) throw new Error('Volunteer application not found.');
      const fieldUpdates: Record<string, any> = {};
      if (args.preferredRole !== undefined) fieldUpdates.preferredRole = optionalText(args, 'preferredRole', 120);
      if (args.city !== undefined) fieldUpdates.city = optionalText(args, 'city', 80);
      if (args.phone !== undefined) fieldUpdates.phone = optionalText(args, 'phone', 40);
      if (args.fullName !== undefined) fieldUpdates.fullName = requiredText(args, 'fullName', 120);
      if (args.reviewNotes !== undefined) fieldUpdates.reviewNotes = optionalText(args, 'reviewNotes', 2000);
      if (args.internalNotes !== undefined && args.status === undefined) {
        fieldUpdates.internalNotes = optionalText(args, 'internalNotes', 2000);
      }
      if (Object.keys(fieldUpdates).length > 0) {
        result = db.updateApplication(existing.id, fieldUpdates);
      }
      if (args.status !== undefined) {
        const s = String(args.status).trim() as any;
        if (!['Pending', 'Under Review', 'Approved', 'Rejected'].includes(s)) {
          throw new Error('Application status must be Pending, Under Review, Approved, or Rejected.');
        }
        result = db.updateApplicationStatus(
          existing.id,
          s,
          args.internalNotes !== undefined ? optionalText(args, 'internalNotes', 2000) : existing.internalNotes,
          { id: admin.userId, name: admin.name }
        );
      }
      result = result || existing;
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_APPLICATION';
      entityType = 'VolunteerApplication';
      break;
    }
    case 'update_volunteer': {
      const existing = findVolunteer(String(args.id || ''));
      if (!existing) throw new Error('Volunteer not found.');
      const patch: Record<string, any> = {};
      if (args.assignedRole !== undefined) patch.assignedRole = requiredText(args, 'assignedRole', 120);
      if (args.assignedProgram !== undefined) patch.assignedProgram = optionalText(args, 'assignedProgram', 160);
      if (args.hoursLogged !== undefined && Number.isFinite(Number(args.hoursLogged))) {
        patch.hoursLogged = Math.max(0, Math.floor(Number(args.hoursLogged)));
      }
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Active', 'On Leave', 'Alumni'].includes(s)) throw new Error('Status must be Active, On Leave, or Alumni.');
        patch.status = s;
      }
      if (args.membershipTier !== undefined) patch.membershipTier = optionalText(args, 'membershipTier', 80);
      if (args.city !== undefined) patch.city = optionalText(args, 'city', 80);
      if (args.phone !== undefined) patch.phone = optionalText(args, 'phone', 40);
      if (args.skills !== undefined) patch.skills = normalizeStringArray(args.skills, 20, 60);
      result = db.updateVolunteer(existing.id, patch);
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_VOLUNTEER';
      entityType = 'Volunteer';
      break;
    }

    // --- MEMBERSHIPS & OFFICIAL MEMBERS ---
    case 'update_membership_application': {
      const existing = db.getMembershipApplicationById(String(args.id || ''));
      if (!existing) throw new Error('Membership application not found.');
      const fieldUpdates: Record<string, any> = {};
      if (args.membershipTier !== undefined) fieldUpdates.membershipTier = optionalText(args, 'membershipTier', 80);
      if (args.preferredCommittee !== undefined) fieldUpdates.preferredCommittee = optionalText(args, 'preferredCommittee', 120);
      if (args.reviewNotes !== undefined) fieldUpdates.reviewNotes = optionalText(args, 'reviewNotes', 2000);
      if (Object.keys(fieldUpdates).length > 0) {
        result = db.updateMembershipApplication(existing.id, fieldUpdates);
      }
      if (args.status !== undefined) {
        const s = String(args.status).trim() as any;
        if (!['Pending', 'Under Review', 'Approved', 'Rejected'].includes(s)) {
          throw new Error('Membership status must be Pending, Under Review, Approved, or Rejected.');
        }
        result = db.updateMembershipApplicationStatus(
          existing.id,
          s,
          args.internalNotes !== undefined ? optionalText(args, 'internalNotes', 2000) : existing.internalNotes,
          { id: admin.userId, name: admin.name }
        );
      }
      result = result || existing;
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_MEMBERSHIP_APP';
      entityType = 'MembershipApplication';
      break;
    }
    case 'update_member': {
      const existing = findMember(String(args.id || ''));
      if (!existing) throw new Error('Official member not found.');
      const patch: Record<string, any> = {};
      if (args.membershipTier !== undefined) patch.membershipTier = optionalText(args, 'membershipTier', 80);
      if (args.committee !== undefined) patch.committee = optionalText(args, 'committee', 120);
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Active', 'On Leave', 'Alumni', 'Suspended'].includes(s)) {
          throw new Error('Member status must be Active, On Leave, Alumni, or Suspended.');
        }
        patch.status = s;
      }
      if (args.notes !== undefined) patch.notes = optionalText(args, 'notes', 2000);
      if (args.profession !== undefined) patch.profession = optionalText(args, 'profession', 120);
      if (args.institutionOrOrg !== undefined) patch.institutionOrOrg = optionalText(args, 'institutionOrOrg', 160);
      if (args.city !== undefined) patch.city = optionalText(args, 'city', 80);
      result = db.updateMember(existing.id, patch);
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_MEMBER';
      entityType = 'CouncilMember';
      break;
    }

    // --- INQUIRIES & DONATIONS & SHORT LINKS ---
    case 'update_inquiry': {
      const existing = findInquiry(String(args.id || ''));
      if (!existing) throw new Error('Inquiry not found.');
      if (args.replyMessage !== undefined && String(args.replyMessage).trim()) {
        const replyRes = db.addTicketReply(
          existing.id,
          { senderRole: 'admin', senderName: admin.name, message: optionalText(args, 'replyMessage', 4000) },
          args.status === 'Resolved' || args.status === 'In Review' || args.status === 'Open' ? args.status : undefined
        );
        result = replyRes?.ticket || existing;
      } else if (args.status !== undefined) {
        result = db.updateContactStatus(existing.id, String(args.status).trim() as any) || existing;
      }
      if (args.priority === 'Normal' || args.priority === 'Urgent' || args.assignedTo !== undefined) {
        const latest = findInquiry(existing.id) || result || existing;
        result = db.updateCollectionRecord('contacts', existing.id, {
          ...latest,
          ...(args.priority === 'Normal' || args.priority === 'Urgent' ? { priority: args.priority } : {}),
          ...(args.assignedTo !== undefined ? { assignedTo: optionalText(args, 'assignedTo', 120) } : {}),
          updatedAt: new Date().toISOString()
        });
      }
      result = result || existing;
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_INQUIRY';
      entityType = 'ContactMessage';
      break;
    }
    case 'update_donation': {
      const existing = findDonation(String(args.id || ''));
      if (!existing) throw new Error('Donation record not found.');
      const patch: Record<string, any> = { verifiedBy: admin.name };
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Pending Verification', 'Verified', 'Receipt Sent', 'Flagged'].includes(s)) {
          throw new Error('Invalid donation status.');
        }
        patch.status = s;
      }
      if (args.adminNotes !== undefined) patch.adminNotes = optionalText(args, 'adminNotes', 1000);
      if (args.amountPkr !== undefined && Number(args.amountPkr) > 0) patch.amountPkr = Number(args.amountPkr);
      if (args.transactionId !== undefined) patch.transactionId = optionalText(args, 'transactionId', 120);
      result = db.updateDonation(existing.id, patch);
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_DONATION';
      entityType = 'DonationRecord';
      break;
    }
    case 'create_short_link': {
      const targetUrl = safeOptionalUrl(args.targetUrl, 800);
      if (!targetUrl) throw new Error('targetUrl is required.');
      const created = db.createShortLink({
        title: optionalText(args, 'title', 140),
        targetUrl,
        customCode: optionalText(args, 'customCode', 60) || undefined,
        category: (optionalText(args, 'category', 40, 'General') as any) || 'General',
        status: args.status === 'Paused' ? 'Paused' : 'Active',
        createdBy: admin.userId,
        createdByName: admin.name
      });
      if (!created.ok || !created.link) throw new Error(created.error || 'Could not create short link.');
      result = created.link;
      operation = 'create';
      actionName = 'ADMIN_AI_CREATED_SHORT_LINK';
      entityType = 'ShortLink';
      break;
    }
    case 'update_short_link': {
      const existing = findShortLink(String(args.id || ''));
      if (!existing) throw new Error('Short link not found.');
      const updated = db.updateShortLink(existing.id, {
        ...(args.title !== undefined ? { title: optionalText(args, 'title', 140) } : {}),
        ...(args.targetUrl !== undefined ? { targetUrl: safeOptionalUrl(args.targetUrl, 800) } : {}),
        ...(args.customCode !== undefined ? { customCode: optionalText(args, 'customCode', 60) } : {}),
        ...(args.category !== undefined ? { category: optionalText(args, 'category', 40) as any } : {}),
        ...(args.status === 'Active' || args.status === 'Paused' ? { status: args.status } : {})
      });
      if (!updated.ok || !updated.link) throw new Error(updated.error || 'Could not update short link.');
      result = updated.link;
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_SHORT_LINK';
      entityType = 'ShortLink';
      break;
    }

    // --- PAYMENTS & GATEWAY CONFIG ---
    case 'manage_payment': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'update_config') {
        const cfgPatch: Record<string, any> = {};
        if (args.configEnabled !== undefined) cfgPatch.enabled = Boolean(args.configEnabled);
        if (args.membershipFeePkr !== undefined && Number(args.membershipFeePkr) >= 1) {
          cfgPatch.membershipFeePkr = Math.round(Number(args.membershipFeePkr));
        }
        if (args.accountTitle !== undefined) cfgPatch.accountTitle = optionalText(args, 'accountTitle', 140);
        if (args.iban !== undefined) cfgPatch.iban = optionalText(args, 'iban', 80);
        if (args.easypaisaNumber !== undefined) cfgPatch.easypaisaNumber = optionalText(args, 'easypaisaNumber', 60);
        if (args.nayapayId !== undefined) cfgPatch.nayapayId = optionalText(args, 'nayapayId', 80);
        if (args.nayapayTitle !== undefined) cfgPatch.nayapayTitle = optionalText(args, 'nayapayTitle', 80);
        if (args.nayapayIban !== undefined) cfgPatch.nayapayIban = optionalText(args, 'nayapayIban', 34).toUpperCase();
        if (args.nayapayQrPayload !== undefined) cfgPatch.nayapayQrPayload = optionalText(args, 'nayapayQrPayload', 600);
        if (args.bankName !== undefined) cfgPatch.bankName = optionalText(args, 'bankName', 120);
        if (args.instructions !== undefined) cfgPatch.instructions = optionalText(args, 'instructions', 2000);
        if (!Object.keys(cfgPatch).length) throw new Error('No payment configuration fields supplied.');
        db.updatePaymentConfig(cfgPatch, false);
        result = { id: 'payment_config', title: 'Payment Gateway Config', ...db.getPublicPaymentConfig() };
        operation = 'update';
        actionName = 'ADMIN_AI_UPDATED_PAYMENT_CONFIG';
        entityType = 'PaymentGatewayConfig';
        break;
      }
      if (op === 'create') {
        const payerEmail = requiredText(args, 'payerEmail', 160).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail)) throw new Error('Valid payerEmail is required.');
        const src = String(args.sourceType || 'membership').trim() as PaymentSourceType;
        const allowedSources: PaymentSourceType[] = [
          'Membership Fee',
          'Donation',
          'Event',
          'Manual Record',
          'membership',
          'donation'
        ];
        result = db.createPayment({
          sourceType: allowedSources.includes(src) ? src : 'Manual Record',
          payerName: requiredText(args, 'payerName', 120),
          payerEmail,
          payerPhone: optionalText(args, 'payerPhone', 40) || undefined,
          payerCity: optionalText(args, 'payerCity', 80) || undefined,
          purpose: optionalText(args, 'purpose', 240, 'Council Secretariat Payment'),
          amountPkr: Math.max(1, Math.round(Number(args.amountPkr) || 1)),
          channel: optionalText(args, 'channel', 80, 'Manual Entry'),
          transactionId: optionalText(args, 'transactionId', 120) || undefined,
          status:
            args.status === 'Verified' || args.status === 'Rejected' || args.status === 'Awaiting Payment'
              ? args.status
              : 'Pending Verification',
          verifiedBy: admin.name,
          adminNotes: optionalText(args, 'adminNotes', 1000) || undefined
        });
        operation = 'create';
        actionName = 'ADMIN_AI_CREATED_PAYMENT';
        entityType = 'PaymentRecord';
        break;
      }
      const existing = findPayment(String(args.id || ''));
      if (!existing) throw new Error('Payment record not found.');
      if (op === 'delete') {
        db.deletePayment(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_PAYMENT';
        entityType = 'PaymentRecord';
        break;
      }
      if (op === 'verify' || op === 'reject') {
        result = db.approveOrRejectPayment(
          existing.id,
          op === 'verify' ? 'Verified' : 'Rejected',
          admin.name,
          args.adminNotes !== undefined ? optionalText(args, 'adminNotes', 1000) : existing.adminNotes
        );
      } else {
        const patch: Record<string, any> = {};
        if (args.payerName !== undefined) patch.payerName = requiredText(args, 'payerName', 120);
        if (args.payerEmail !== undefined) patch.payerEmail = requiredText(args, 'payerEmail', 160).toLowerCase();
        if (args.amountPkr !== undefined && Number(args.amountPkr) > 0) patch.amountPkr = Math.round(Number(args.amountPkr));
        if (args.channel !== undefined) patch.channel = optionalText(args, 'channel', 80);
        if (args.transactionId !== undefined) patch.transactionId = optionalText(args, 'transactionId', 120);
        if (args.adminNotes !== undefined) patch.adminNotes = optionalText(args, 'adminNotes', 1000);
        if (args.status !== undefined) {
          const st = String(args.status).trim() as PaymentStatus;
          if (!['Awaiting Payment', 'Pending Verification', 'Verified', 'Rejected'].includes(st)) {
            throw new Error('Invalid payment status.');
          }
          if (st === 'Verified' || st === 'Rejected') {
            result = db.approveOrRejectPayment(existing.id, st, admin.name, patch.adminNotes);
          } else {
            patch.status = st;
          }
        }
        if (!result) result = db.updatePayment(existing.id, patch) || existing;
      }
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_PAYMENT';
      entityType = 'PaymentRecord';
      break;
    }

    // --- ID CARDS ---
    case 'manage_id_card': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        const refCode = requiredText(args, 'refCode', 80);
        const photoUrl = safeImageUrl(args.photoUrl, '/logo.png');
        const fmt = args.format === 'dual' || args.format === 'front' || args.format === 'print' ? args.format : 'pdf';
        const issued = db.issueMemberIdCard({
          refCode,
          photoUrl,
          city: optionalText(args, 'city', 80) || undefined,
          phone: optionalText(args, 'phone', 40) || undefined,
          format: fmt
        });
        if (!issued.ok || !issued.record) {
          throw new Error(
            issued.reason === 'not_found'
              ? 'Applicant/member reference code not found.'
              : issued.reason === 'not_approved'
              ? 'ID cards can only be issued for Approved applicants.'
              : 'An official ID card is already locked for this member. Use reset_lock first if re-issue is needed.'
          );
        }
        result = issued.record;
        operation = 'create';
        actionName = 'ADMIN_AI_ISSUED_ID_CARD';
        entityType = 'IdCardRecord';
        break;
      }
      const existing = findIdCard(String(args.id || args.refCode || ''));
      if (!existing) throw new Error('ID Card record not found.');
      if (op === 'delete') {
        db.deleteIdCardRecord(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_ID_CARD';
        entityType = 'IdCardRecord';
        break;
      }
      if (op === 'reset_lock') {
        result = db.resetIdCardLock(existing.id, admin.name);
        operation = 'update';
        actionName = 'ADMIN_AI_UNLOCKED_ID_CARD';
        entityType = 'IdCardRecord';
        break;
      }
      throw new Error('Unsupported manage_id_card operation.');
    }

    // --- APPOINTMENT LETTERS & SIGNATORIES ---
    case 'manage_appointment_letter': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        const refCode = requiredText(args, 'referenceCode', 80);
        const aptTypeRaw = String(args.appointmentType || 'Volunteer').trim();
        const aptType = (['Volunteer', 'Executive', 'Coordinator', 'Ambassador', 'Advisor'].includes(aptTypeRaw)
          ? aptTypeRaw
          : 'Volunteer') as any;
        const created = db.createAppointmentLetter({
          referenceCode: refCode,
          designation: requiredText(args, 'designation', 100),
          department: optionalText(args, 'department', 120, 'General Operations'),
          chapter: optionalText(args, 'chapter', 100, 'National Chapter'),
          appointmentType: aptType,
          membershipTier: optionalText(args, 'membershipTier', 80, 'Active Volunteer Scholar'),
          effectiveDate: optionalText(args, 'effectiveDate', 20, new Date().toISOString().split('T')[0]),
          expiryDate: optionalText(args, 'expiryDate', 20) || undefined,
          tenure: optionalText(args, 'tenure', 80, '12 Months (Renewable)'),
          renewalEligibility: optionalText(args, 'renewalEligibility', 200, 'Eligible upon satisfactory performance review'),
          reportingAuthority: optionalText(args, 'reportingAuthority', 160, 'Director of Operations & Council Secretariat'),
          customNotes: optionalText(args, 'customNotes', 1000) || undefined,
          signatoryId: optionalText(args, 'signatoryId', 80) || undefined,
          issuer: { userId: admin.userId, name: admin.name, role: admin.role }
        });
        if (!created.ok) {
          throw new Error('error' in created ? created.error : 'Could not issue appointment letter.');
        }
        result = created.letter;
        operation = 'create';
        actionName = 'ADMIN_AI_ISSUED_APPOINTMENT_LETTER';
        entityType = 'AppointmentLetter';
        break;
      }
      const existing = findAppointmentLetter(String(args.id || args.referenceCode || ''));
      if (!existing) throw new Error('Appointment letter not found.');
      if (op === 'delete') {
        db.deleteAppointmentLetter(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_APPOINTMENT_LETTER';
        entityType = 'AppointmentLetter';
        break;
      }
      if (op === 'revoke' || op === 'restore') {
        result = db.updateAppointmentLetterStatus(
          existing.id,
          op === 'revoke' ? 'Revoked' : 'Active',
          { userId: admin.userId, name: admin.name },
          op === 'revoke' ? optionalText(args, 'reason', 400, 'Revoked via Admin AI.') : undefined
        );
        operation = 'update';
        actionName = op === 'revoke' ? 'ADMIN_AI_REVOKED_APPOINTMENT_LETTER' : 'ADMIN_AI_RESTORED_APPOINTMENT_LETTER';
        entityType = 'AppointmentLetter';
        break;
      }
      const patch: Record<string, any> = {};
      if (args.designation !== undefined) patch.designation = requiredText(args, 'designation', 100);
      if (args.department !== undefined) patch.department = requiredText(args, 'department', 120);
      if (args.chapter !== undefined) patch.chapter = requiredText(args, 'chapter', 100);
      if (args.appointmentType !== undefined) patch.appointmentType = args.appointmentType;
      if (args.membershipTier !== undefined) patch.membershipTier = optionalText(args, 'membershipTier', 80);
      if (args.effectiveDate !== undefined) patch.effectiveDate = optionalText(args, 'effectiveDate', 20);
      if (args.expiryDate !== undefined) patch.expiryDate = optionalText(args, 'expiryDate', 20);
      if (args.tenure !== undefined) patch.tenure = optionalText(args, 'tenure', 80);
      if (args.renewalEligibility !== undefined) patch.renewalEligibility = optionalText(args, 'renewalEligibility', 200);
      if (args.reportingAuthority !== undefined) patch.reportingAuthority = optionalText(args, 'reportingAuthority', 160);
      if (args.customNotes !== undefined) patch.customNotes = optionalText(args, 'customNotes', 1000);
      if (args.signatoryId !== undefined) patch.signatoryId = optionalText(args, 'signatoryId', 80);
      const upd = db.updateAppointmentLetter(existing.id, patch, admin.role);
      if (!upd.ok) {
        throw new Error('error' in upd ? upd.error : 'Could not update appointment letter.');
      }
      result = upd.letter;
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_APPOINTMENT_LETTER';
      entityType = 'AppointmentLetter';
      break;
    }

    case 'manage_signatory': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create') {
        result = db.createSignatory(
          {
            name: requiredText(args, 'name', 120),
            title: requiredText(args, 'title', 180),
            roleType: args.roleType as any,
            department: optionalText(args, 'department', 120, 'Council Secretariat'),
            active: args.active !== false,
            isDefault: Boolean(args.isDefault),
            allowedRoles: args.allowedRoles !== undefined ? (normalizeStringArray(args.allowedRoles, 10, 40) as any) : undefined
          },
          admin.name
        );
        operation = 'create';
        actionName = 'ADMIN_AI_CREATED_SIGNATORY';
        entityType = 'SignatoryProfile';
        break;
      }
      const existing = findSignatory(String(args.id || args.name || ''));
      if (!existing) throw new Error('Signatory profile not found.');
      result = db.updateSignatory(
        existing.id,
        {
          ...(args.name !== undefined ? { name: requiredText(args, 'name', 120) } : {}),
          ...(args.title !== undefined ? { title: requiredText(args, 'title', 180) } : {}),
          ...(args.roleType !== undefined ? { roleType: args.roleType as any } : {}),
          ...(args.department !== undefined ? { department: optionalText(args, 'department', 120) } : {}),
          ...(args.active !== undefined ? { active: Boolean(args.active) } : {}),
          ...(args.isDefault !== undefined ? { isDefault: Boolean(args.isDefault) } : {}),
          ...(args.allowedRoles !== undefined ? { allowedRoles: normalizeStringArray(args.allowedRoles, 10, 40) as any } : {})
        },
        admin.name
      );
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_SIGNATORY';
      entityType = 'SignatoryProfile';
      break;
    }

    // --- EVENT & PROGRAM REGISTRATIONS ---
    case 'manage_registration': {
      const mod = String(args.module || '').toLowerCase().trim();
      const op = String(args.operation || 'update').toLowerCase().trim();
      if (mod === 'program_registration') {
        const existing = findProgramRegistration(String(args.id || ''));
        if (!existing) throw new Error('Program registration not found.');
        if (op === 'delete') {
          db.deleteProgramRegistration(existing.id);
          result = existing;
          operation = 'delete';
          actionName = 'ADMIN_AI_DELETED_PROGRAM_REG';
          entityType = 'ProgramRegistration';
          break;
        }
        const st = args.status !== undefined ? String(args.status).trim() as ProgramRegistrationStatus : undefined;
        if (st && !['Pending', 'Accepted', 'Waitlisted', 'Rejected', 'Cancelled'].includes(st)) {
          throw new Error('Program registration status must be Pending, Accepted, Waitlisted, Rejected, or Cancelled.');
        }
        result = db.updateProgramRegistration(existing.id, {
          status: st,
          notes: args.notes !== undefined ? optionalText(args, 'notes', 1000) : undefined
        });
        operation = 'update';
        actionName = 'ADMIN_AI_UPDATED_PROGRAM_REG';
        entityType = 'ProgramRegistration';
        break;
      }
      const existing = findEventRegistration(String(args.id || ''));
      if (!existing) throw new Error('Event registration not found.');
      if (op === 'delete') {
        db.deleteEventRegistration(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_EVENT_REG';
        entityType = 'EventRegistration';
        break;
      }
      const st = args.status !== undefined ? String(args.status).trim() as EventRegistrationStatus : undefined;
      if (st && !['Confirmed', 'Waitlisted', 'Checked In', 'Cancelled'].includes(st)) {
        throw new Error('Event registration status must be Confirmed, Waitlisted, Checked In, or Cancelled.');
      }
      result = db.updateEventRegistration(existing.id, {
        status: st,
        notes: args.notes !== undefined ? optionalText(args, 'notes', 1000) : undefined
      });
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_EVENT_REG';
      entityType = 'EventRegistration';
      break;
    }

    // --- EVENT E-CERTIFICATES ---
    case 'manage_event_certificate': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'issue') {
        const certType = String(args.certificateType || 'Participation').trim() as EventCertificateCategory;
        const issued = db.issueEventCertificate({
          eventId: requiredText(args, 'eventId', 120),
          registrationId: optionalText(args, 'registrationId', 120) || undefined,
          recipientName: optionalText(args, 'recipientName', 120) || undefined,
          recipientEmail: optionalText(args, 'recipientEmail', 160) || undefined,
          organization: optionalText(args, 'organization', 160) || undefined,
          city: optionalText(args, 'city', 80) || undefined,
          certificateType: certType,
          roleLabel: optionalText(args, 'roleLabel', 100) || undefined,
          citationText: optionalText(args, 'citationText', 1200) || undefined,
          signatoryName: optionalText(args, 'signatoryName', 120) || undefined,
          signatoryTitle: optionalText(args, 'signatoryTitle', 180) || undefined,
          issuedBy: admin.userId,
          issuedByName: admin.name
        });
        if (!issued.ok || !issued.certificate) throw new Error(issued.error || 'Could not issue e-certificate.');
        result = issued.certificate;
        operation = 'create';
        actionName = 'ADMIN_AI_ISSUED_EVENT_CERTIFICATE';
        entityType = 'EventCertificate';
        break;
      }
      const existing = findEventCertificate(String(args.id || ''));
      if (!existing) throw new Error('Event E-Certificate not found.');
      if (op === 'delete') {
        db.deleteEventCertificate(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_EVENT_CERTIFICATE';
        entityType = 'EventCertificate';
        break;
      }
      if (op === 'revoke' || op === 'restore') {
        result = db.updateEventCertificateStatus(
          existing.id,
          op === 'revoke' ? 'Revoked' : 'Active',
          { userId: admin.userId, name: admin.name },
          op === 'revoke' ? optionalText(args, 'reason', 400, 'Revoked via Admin AI.') : undefined
        );
        operation = 'update';
        actionName = op === 'revoke' ? 'ADMIN_AI_REVOKED_EVENT_CERTIFICATE' : 'ADMIN_AI_RESTORED_EVENT_CERTIFICATE';
        entityType = 'EventCertificate';
        break;
      }
      result = db.updateEventCertificate(existing.id, {
        ...(args.recipientName !== undefined ? { recipientName: requiredText(args, 'recipientName', 120) } : {}),
        ...(args.recipientEmail !== undefined ? { recipientEmail: optionalText(args, 'recipientEmail', 160) } : {}),
        ...(args.organization !== undefined ? { organization: optionalText(args, 'organization', 160) } : {}),
        ...(args.city !== undefined ? { city: optionalText(args, 'city', 80) } : {}),
        ...(args.certificateType !== undefined ? { certificateType: args.certificateType as EventCertificateCategory } : {}),
        ...(args.roleLabel !== undefined ? { roleLabel: optionalText(args, 'roleLabel', 100) } : {}),
        ...(args.citationText !== undefined ? { citationText: optionalText(args, 'citationText', 1200) } : {}),
        ...(args.signatoryName !== undefined ? { signatoryName: optionalText(args, 'signatoryName', 120) } : {}),
        ...(args.signatoryTitle !== undefined ? { signatoryTitle: optionalText(args, 'signatoryTitle', 180) } : {})
      });
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_EVENT_CERTIFICATE';
      entityType = 'EventCertificate';
      break;
    }

    // --- VIDEO MEETINGS ---
    case 'manage_meeting': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create') {
        const created = db.createMeeting({
          title: requiredText(args, 'title', 160),
          description: optionalText(args, 'description', 1500),
          hostId: admin.userId,
          hostName: admin.name,
          scheduledStart: optionalText(args, 'scheduledStart', 60) || undefined,
          scheduledEnd: optionalText(args, 'scheduledEnd', 60) || undefined,
          waitingRoomEnabled: args.waitingRoomEnabled !== undefined ? Boolean(args.waitingRoomEnabled) : false,
          screenShareEnabled: args.screenShareEnabled !== undefined ? Boolean(args.screenShareEnabled) : true,
          startWithAudioMuted: Boolean(args.startWithAudioMuted),
          startWithVideoMuted: Boolean(args.startWithVideoMuted),
          maxParticipants: args.maxParticipants !== undefined ? Number(args.maxParticipants) : 50,
          status:
            args.status === 'Active' || args.status === 'Ended' || args.status === 'Cancelled'
              ? args.status
              : 'Scheduled',
          linkWithEvent: Boolean(args.linkWithEvent),
          linkedEventId: optionalText(args, 'linkedEventId', 120) || undefined
        });
        result = sanitizeMeetingForAi(created);
        operation = 'create';
        actionName = 'ADMIN_AI_CREATED_MEETING';
        entityType = 'Meeting';
        break;
      }
      const existing = findMeeting(String(args.id || ''));
      if (!existing) throw new Error('Meeting not found.');
      if (op === 'delete') {
        db.deleteMeeting(existing.id);
        result = sanitizeMeetingForAi(existing);
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_MEETING';
        entityType = 'Meeting';
        break;
      }
      const patch: Record<string, any> = {};
      if (args.title !== undefined) patch.title = requiredText(args, 'title', 160);
      if (args.description !== undefined) patch.description = optionalText(args, 'description', 1500);
      if (args.scheduledStart !== undefined) patch.scheduledStart = optionalText(args, 'scheduledStart', 60);
      if (args.scheduledEnd !== undefined) patch.scheduledEnd = optionalText(args, 'scheduledEnd', 60);
      if (args.isLocked !== undefined) patch.isLocked = Boolean(args.isLocked);
      if (args.waitingRoomEnabled !== undefined) patch.waitingRoomEnabled = Boolean(args.waitingRoomEnabled);
      if (args.screenShareEnabled !== undefined) patch.screenShareEnabled = Boolean(args.screenShareEnabled);
      if (args.startWithAudioMuted !== undefined) patch.startWithAudioMuted = Boolean(args.startWithAudioMuted);
      if (args.startWithVideoMuted !== undefined) patch.startWithVideoMuted = Boolean(args.startWithVideoMuted);
      if (args.maxParticipants !== undefined) patch.maxParticipants = Number(args.maxParticipants);
      if (args.status !== undefined) {
        const s = String(args.status).trim();
        if (!['Scheduled', 'Active', 'Ended', 'Cancelled'].includes(s)) {
          throw new Error('Meeting status must be Scheduled, Active, Ended, or Cancelled.');
        }
        patch.status = s;
      }
      result = sanitizeMeetingForAi(db.updateMeeting(existing.id, patch));
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_MEETING';
      entityType = 'Meeting';
      break;
    }

    // --- LIVE SUPPORT CHAT CONVERSATIONS ---
    case 'manage_support_conversation': {
      const op = String(args.operation || '').toLowerCase().trim();
      const existing = findSupportConversation(String(args.id || ''));
      if (!existing) throw new Error('Support conversation not found.');
      if (op === 'delete') {
        db.deleteSupportConversation(existing.id);
        result = existing;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_SUPPORT_CHAT';
        entityType = 'SupportConversation';
        break;
      }
      if (op === 'reply') {
        const replyText = requiredText(args, 'replyText', 4000);
        const replied = db.addAgentLiveReply({
          conversationId: existing.id,
          text: replyText,
          agentName: admin.name
        });
        result = replied?.conversation || existing;
      } else if (op === 'assign') {
        result = db.assignSupportConversation(existing.id, optionalText(args, 'assignedAgentName', 120, admin.name)) || existing;
      } else if (op === 'resolve' || op === 'reopen') {
        result = db.updateSupportConversationStatus(existing.id, op === 'resolve' ? 'resolved' : 'open') || existing;
      } else if (op === 'switch_mode') {
        const mode = args.mode === 'human' ? 'human' : 'ai';
        result = db.switchSupportConversationMode(existing.sessionId, mode) || existing;
      } else {
        throw new Error('Unsupported manage_support_conversation operation.');
      }
      operation = 'update';
      actionName = 'ADMIN_AI_UPDATED_SUPPORT_CHAT';
      entityType = 'SupportConversation';
      break;
    }

    // --- SEND OFFICIAL COUNCIL EMAIL ---
    case 'send_admin_email': {
      const { valid: toList, invalid: invalidTo } = parseRecipientList(args.to);
      const { valid: ccList, invalid: invalidCc } = parseRecipientList(args.cc);
      const { valid: bccList, invalid: invalidBcc } = parseRecipientList(args.bcc);
      if (invalidTo.length > 0 || invalidCc.length > 0 || invalidBcc.length > 0) {
        throw new Error('One or more recipient email addresses are invalid.');
      }
      const total = toList.length + ccList.length + bccList.length;
      if (total === 0) throw new Error('At least one recipient email address is required.');
      if (total > 20) throw new Error('Admin AI email dispatches are limited to 20 recipients per send; use Send Email tab for bulk blasts.');

      const subject = requiredText(args, 'subject', 240);
      const messageText = requiredText(args, 'message', 15000);
      const cfg = db.getEmailSenderConfig();
      const siteSettings = db.getSettings();

      const emailRes = await sendCouncilEmail({
        to: toList,
        cc: ccList,
        bcc: bccList,
        subject,
        message: messageText,
        replyTo: optionalText(args, 'replyTo', 160) || cfg.replyTo || undefined,
        fromName: cfg.senderName,
        fromEmail: cfg.senderEmail,
        logoUrl: cfg.logoUrl || undefined,
        siteUrl: siteSettings.siteUrl || 'https://nexgencouncil.bond'
      });

      if (!emailRes.success) {
        if (emailRes.attemptedDispatch && emailRes.resolvedMeta) {
          db.addEmailLog({
            fromName: emailRes.resolvedMeta.fromName,
            fromEmail: emailRes.resolvedMeta.fromEmail,
            to: emailRes.resolvedMeta.recipients,
            cc: emailRes.resolvedMeta.cc.length > 0 ? emailRes.resolvedMeta.cc : undefined,
            bcc: emailRes.resolvedMeta.bcc.length > 0 ? emailRes.resolvedMeta.bcc : undefined,
            replyTo: emailRes.resolvedMeta.replyTo,
            subject: emailRes.resolvedMeta.subject,
            message: emailRes.resolvedMeta.message,
            html: emailRes.resolvedMeta.html,
            logoUrl: emailRes.resolvedMeta.logoUrl,
            status: 'Failed',
            error: emailRes.error || 'Failed to send email.',
            sentByUserId: admin.userId,
            sentByName: admin.name
          });
        }
        throw new Error(emailRes.error || 'Failed to send official email.');
      }

      const logRecord = emailRes.resolvedMeta
        ? db.addEmailLog({
            fromName: emailRes.resolvedMeta.fromName,
            fromEmail: emailRes.resolvedMeta.fromEmail,
            to: emailRes.resolvedMeta.recipients,
            cc: emailRes.resolvedMeta.cc.length > 0 ? emailRes.resolvedMeta.cc : undefined,
            bcc: emailRes.resolvedMeta.bcc.length > 0 ? emailRes.resolvedMeta.bcc : undefined,
            replyTo: emailRes.resolvedMeta.replyTo,
            subject: emailRes.resolvedMeta.subject,
            message: emailRes.resolvedMeta.message,
            html: emailRes.resolvedMeta.html,
            logoUrl: emailRes.resolvedMeta.logoUrl,
            status: 'Sent',
            resendId: emailRes.data?.id,
            sentByUserId: admin.userId,
            sentByName: admin.name
          })
        : null;

      result = { id: logRecord?.id || emailRes.data?.id || `eml_${Date.now()}`, title: subject, status: 'Sent' };
      operation = 'create';
      actionName = 'ADMIN_AI_SENT_EMAIL';
      entityType = 'EmailLog';
      break;
    }

    // --- ADMIN TEAM CHAT ---
    case 'manage_team_chat': {
      const op = String(args.operation || '').toLowerCase().trim();
      if (op === 'create_room') {
        const created = db.createAdminChatRoom({
          type: args.roomType === 'private' ? 'private' : 'public',
          name: requiredText(args, 'roomName', 60),
          topic: optionalText(args, 'roomTopic', 180),
          createdBy: admin.userId,
          createdByName: admin.name
        });
        result = { id: created.room.id, title: created.room.name, status: 'Active' };
        operation = 'create';
        actionName = 'ADMIN_AI_CREATED_TEAM_CHAT_ROOM';
        entityType = 'AdminChatRoom';
        break;
      }
      const roomId = optionalText(args, 'roomId', 80, 'chat_room_general');
      const sent = db.addAdminChatMessage(
        roomId,
        { userId: admin.userId, name: admin.name, role: admin.role },
        { text: requiredText(args, 'text', 4000) }
      );
      result = { id: sent.message.id, title: `Message in ${sent.room.name}`, status: 'Sent' };
      operation = 'create';
      actionName = 'ADMIN_AI_SENT_TEAM_CHAT_MESSAGE';
      entityType = 'AdminChatMessage';
      break;
    }

    // --- STAFF ACCESS CONTROL (STRICTLY SUPER ADMIN) ---
    case 'manage_staff_user': {
      assertSuperAdmin(admin, 'Staff Access Control accounts');
      const op = String(args.operation || '').toLowerCase().trim();
      const target = findStaffUser(String(args.id || ''));
      if (!target) throw new Error('Staff user not found.');
      if (op === 'delete') {
        if (target.id === admin.userId) {
          throw new Error('You cannot delete your own active Super Admin account.');
        }
        db.deleteUser(target.id);
        result = target;
        operation = 'delete';
        actionName = 'ADMIN_AI_DELETED_STAFF_USER';
        entityType = 'User';
        break;
      }
      if (op === 'update') {
        const validRoles: Role[] = [
          'SUPER_ADMIN',
          'ADMIN',
          'CONTENT_MANAGER',
          'VOLUNTEER_MANAGER',
          'COMMUNICATIONS_OFFICER',
          'EVENT_COORDINATOR',
          'MEETING_HOST',
          'VIEWER'
        ];
        const nextRole = args.role !== undefined ? (String(args.role).trim().toUpperCase() as Role) : undefined;
        if (nextRole && !validRoles.includes(nextRole)) {
          throw new Error('Invalid staff role specified.');
        }
        if (target.id === admin.userId && nextRole && nextRole !== target.role) {
          throw new Error('You cannot change your own Super Admin role via AI.');
        }
        result = db.updateUser(target.id, {
          ...(args.name !== undefined ? { name: requiredText(args, 'name', 120) } : {}),
          ...(args.email !== undefined ? { email: requiredText(args, 'email', 160) } : {}),
          ...(nextRole ? { role: nextRole } : {})
        });
        operation = 'update';
        actionName = 'ADMIN_AI_UPDATED_STAFF_USER';
        entityType = 'User';
        break;
      }
      throw new Error('Unsupported manage_staff_user operation.');
    }

    // --- DELETE ---
    case 'delete_record': {
      const mod = String(args.module || '').toLowerCase().trim();
      const id = String(args.id || '').trim();
      let existing: any = null;
      if (mod === 'event') {
        existing = findEvent(id);
        if (!existing) throw new Error('Event not found.');
        db.deleteEvent(existing.id);
      } else if (mod === 'news') {
        existing = findNews(id);
        if (!existing) throw new Error('News article not found.');
        db.deleteNews(existing.id);
      } else if (mod === 'program') {
        existing = findProgram(id);
        if (!existing) throw new Error('Program not found.');
        db.deleteProgram(existing.id);
      } else if (mod === 'team') {
        existing = findTeamMember(id);
        if (!existing) throw new Error('Team member not found.');
        db.deleteTeamMember(existing.id);
      } else if (mod === 'faq') {
        existing = findFaq(id);
        if (!existing) throw new Error('FAQ entry not found.');
        db.deleteFaq(existing.id);
      } else if (mod === 'gallery') {
        existing = findGallery(id);
        if (!existing) throw new Error('Gallery item not found.');
        db.deleteGalleryItem(existing.id);
      } else if (mod === 'short_link') {
        existing = findShortLink(id);
        if (!existing) throw new Error('Short link not found.');
        db.deleteShortLink(existing.id);
      } else if (mod === 'inquiry') {
        existing = findInquiry(id);
        if (!existing) throw new Error('Inquiry not found.');
        db.deleteContact(existing.id);
      } else if (mod === 'application') {
        existing = db.getApplicationById(id);
        if (!existing) throw new Error('Volunteer application not found.');
        db.deleteApplication(existing.id);
      } else if (mod === 'volunteer') {
        existing = findVolunteer(id);
        if (!existing) throw new Error('Volunteer not found.');
        db.deleteVolunteer(existing.id);
      } else if (mod === 'membership') {
        existing = db.getMembershipApplicationById(id);
        if (!existing) throw new Error('Membership application not found.');
        db.deleteMembershipApplication(existing.id);
      } else if (mod === 'member') {
        existing = findMember(id);
        if (!existing) throw new Error('Council member not found.');
        db.deleteMember(existing.id);
      } else if (mod === 'donation') {
        existing = findDonation(id);
        if (!existing) throw new Error('Donation not found.');
        db.deleteDonation(existing.id);
      } else if (mod === 'payment') {
        existing = findPayment(id);
        if (!existing) throw new Error('Payment not found.');
        db.deletePayment(existing.id);
      } else if (mod === 'payment_alert') {
        existing = findPaymentAlert(id);
        if (!existing) throw new Error('Payment alert not found.');
        db.deletePaymentAlert(existing.id);
      } else if (mod === 'id_card') {
        existing = findIdCard(id);
        if (!existing) throw new Error('ID card record not found.');
        db.deleteIdCardRecord(existing.id);
      } else if (mod === 'appointment_letter') {
        existing = findAppointmentLetter(id);
        if (!existing) throw new Error('Appointment letter not found.');
        db.deleteAppointmentLetter(existing.id);
      } else if (mod === 'event_registration') {
        existing = findEventRegistration(id);
        if (!existing) throw new Error('Event registration not found.');
        db.deleteEventRegistration(existing.id);
      } else if (mod === 'program_registration') {
        existing = findProgramRegistration(id);
        if (!existing) throw new Error('Program registration not found.');
        db.deleteProgramRegistration(existing.id);
      } else if (mod === 'event_certificate') {
        existing = findEventCertificate(id);
        if (!existing) throw new Error('Event certificate not found.');
        db.deleteEventCertificate(existing.id);
      } else if (mod === 'meeting') {
        existing = findMeeting(id);
        if (!existing) throw new Error('Meeting not found.');
        db.deleteMeeting(existing.id);
      } else if (mod === 'support_conversation') {
        existing = findSupportConversation(id);
        if (!existing) throw new Error('Support conversation not found.');
        db.deleteSupportConversation(existing.id);
      } else if (mod === 'email_log') {
        existing = findEmailLog(id);
        if (!existing) throw new Error('Email log not found.');
        db.deleteEmailLog(existing.id);
      } else {
        throw new Error(`Deletion is not supported for module "${mod}".`);
      }
      result = existing;
      operation = 'delete';
      actionName = 'ADMIN_AI_DELETED_RECORD';
      entityType = mod;
      break;
    }

    default:
      throw new Error('This Admin AI action is not permitted.');
  }

  const entityId = result?.id || 'global_settings';
  const label =
    result?.title ||
    result?.fullName ||
    result?.appointeeName ||
    result?.recipientName ||
    result?.name ||
    result?.question ||
    result?.donorName ||
    result?.payerName ||
    result?.visitorName ||
    result?.subject ||
    'Website settings';
  db.logActivity({
    userId: admin.userId,
    userName: admin.name,
    userRole: admin.role,
    action: actionName,
    entityType,
    entityId,
    details: isDraft
      ? `Admin AI ${operation}d draft (${entityType}) for ${admin.name}: "${label}"`
      : `Admin AI ${operation}d ${entityType} (${admin.name}): "${label}"`,
    ipAddress
  });

  return {
    type: actionName,
    operation,
    id: entityId,
    title: label,
    status:
      operation === 'delete'
        ? 'Deleted'
        : result?.status ?? (result?.active === false ? 'Draft' : result?.active === true ? 'Published' : undefined),
    isDraft,
    contentType
  };
}
