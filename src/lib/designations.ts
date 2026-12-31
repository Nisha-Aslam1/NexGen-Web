import { z } from 'zod';
import type { DesignationApplicationStatus, DesignationConfig, DesignationTrack } from '../types.ts';

/**
 * Strictly excluded executive & restricted titles.
 * Enforced on both frontend dropdowns AND backend API validation.
 */
export const RESTRICTED_DESIGNATION_TITLES = [
  'Chairman',
  'CEO',
  'General Secretary',
  'Founder',
  'Media Manager'
] as const;

const RESTRICTED_NORMALIZED_SET = new Set<string>([
  'chairman',
  'chairperson',
  'chair man',
  'ceo',
  'c e o',
  'chief executive officer',
  'chief executive',
  'general secretary',
  'gen secretary',
  'secretary general',
  'founder',
  'co founder',
  'cofounder',
  'media manager',
  'media mgr'
]);

/**
 * Normalizes a role title for strict case/punctuation-insensitive exclusion checks.
 */
export function normalizeDesignationTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Returns true if the supplied title matches or aliases any of the 5 hard-locked restricted designations.
 */
export function isRestrictedDesignationTitle(title: string): boolean {
  const norm = normalizeDesignationTitle(title);
  if (!norm) return false;
  if (RESTRICTED_NORMALIZED_SET.has(norm)) return true;
  // Also block sneaky compound variants like "Deputy CEO", "Media Manager (Lahore)", "Interim Chairman"
  if (/\b(chairman|chairperson|ceo|chief executive officer|general secretary|gen secretary|secretary general|founder|co founder|cofounder|media manager)\b/i.test(norm)) {
    return true;
  }
  return false;
}

export const PAKISTAN_CITIES: string[] = [
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Sialkot',
  'Faisalabad',
  'Multan',
  'Gujranwala',
  'Peshawar',
  'Quetta',
  'Hyderabad',
  'Abbottabad',
  'Bahawalpur',
  'Sargodha',
  'Sukkur',
  'Mardan',
  'Swat (Mingora)',
  'Sahiwal',
  'Gujrat',
  'Jhelum',
  'Sheikhupura',
  'Kasur',
  'Rahim Yar Khan',
  'Dera Ghazi Khan',
  'Larkana',
  'Nawabshah',
  'Mirpur (AJK)',
  'Muzaffarabad',
  'Gilgit',
  'Skardu',
  'Okara',
  'Chiniot',
  'Wah Cantt',
  'Haripur',
  'Mandi Bahauddin',
  'Narowal',
  'Hafizabad',
  'Vehari',
  'Jhang',
  'Attock',
  'Chakwal',
  'Bannu',
  'Kohat',
  'Dera Ismail Khan',
  'Gwadar'
];

export function createDefaultDesignationsConfig(): DesignationConfig[] {
  const now = '2026-01-15T09:00:00.000Z';
  const make = (
    id: string,
    title: string,
    track: DesignationTrack,
    description: string,
    isActive: boolean,
    isRestricted: boolean,
    displayOrder: number
  ): DesignationConfig => ({
    id,
    title,
    track,
    description,
    isActive,
    isRestricted,
    displayOrder,
    createdAt: now,
    updatedAt: now
  });

  return [
    // City-Wise Leadership Designations
    make(
      'des_city_president',
      'City President',
      'city',
      'Lead city chapter strategy, represent NexGen at local forums, and guide chapter executives.',
      true,
      false,
      1
    ),
    make(
      'des_city_vp',
      'City Vice President',
      'city',
      'Support the City President, coordinate committee leads, and oversee chapter operations.',
      true,
      false,
      2
    ),
    make(
      'des_city_manager',
      'City Manager',
      'city',
      'Execute day-to-day chapter logistics, event scheduling, volunteer attendance, and reporting.',
      true,
      false,
      3
    ),

    // Core / Organizational Designations
    make(
      'des_core_event_manager',
      'Event Manager',
      'core',
      'Plan, coordinate, and deliver Council summits, campus workshops, and community forums.',
      true,
      false,
      10
    ),
    make(
      'des_core_chapter_coord',
      'Chapter Coordinator',
      'core',
      'Synchronize communication, quarterly targets, and reporting across regional chapters.',
      true,
      false,
      11
    ),
    make(
      'des_core_ops_lead',
      'Operations Lead',
      'core',
      'Streamline internal workflows, SOPs, project timelines, and execution readiness.',
      true,
      false,
      12
    ),
    make(
      'des_core_outreach_lead',
      'Outreach Lead',
      'core',
      'Build university, NGO, and community partnerships to grow NexGen impact and participation.',
      true,
      false,
      13
    ),
    make(
      'des_core_program_lead',
      'Program Lead',
      'core',
      'Design and oversee mentorship cohorts, youth fellowships, and skill-building tracks.',
      true,
      false,
      14
    ),
    make(
      'des_core_finance_treasurer',
      'Finance / Treasurer',
      'core',
      'Maintain transparent event budgets, expense logs, and financial accountability records.',
      true,
      false,
      15
    ),
    make(
      'des_core_hr_volunteer_lead',
      'HR / Volunteer Lead',
      'core',
      'Onboard new volunteers, track engagement, resolve conflicts, and recognize top performers.',
      true,
      false,
      16
    ),
    make(
      'des_core_partnerships',
      'Partnerships Coordinator',
      'core',
      'Coordinate sponsors, academic collaborators, and institutional MoUs.',
      true,
      false,
      17
    ),
    make(
      'des_core_youth_engagement',
      'Youth Engagement Officer',
      'core',
      'Drive student ambassador mobilization, youth roundtables, and campus campaigns.',
      true,
      false,
      18
    ),

    // Strictly Excluded & Hard-Locked Executive Titles (Never exposed publicly)
    make(
      'des_lock_chairman',
      'Chairman',
      'core',
      'Reserved executive governance office — permanently closed to public applications.',
      false,
      true,
      901
    ),
    make(
      'des_lock_ceo',
      'CEO',
      'core',
      'Reserved executive governance office — permanently closed to public applications.',
      false,
      true,
      902
    ),
    make(
      'des_lock_general_secretary',
      'General Secretary',
      'core',
      'Reserved executive governance office — permanently closed to public applications.',
      false,
      true,
      903
    ),
    make(
      'des_lock_founder',
      'Founder',
      'core',
      'Founding governance office — permanently closed to public applications.',
      false,
      true,
      904
    ),
    make(
      'des_lock_media_manager',
      'Media Manager',
      'core',
      'Internal secretariat office — permanently closed to public applications.',
      false,
      true,
      905
    )
  ];
}

export const DESIGNATION_STATUS_META: Record<
  DesignationApplicationStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  pending: {
    label: 'Pending Review',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500'
  },
  under_review: {
    label: 'Under Review',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500'
  },
  shortlisted: {
    label: 'Shortlisted',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500'
  },
  approved: {
    label: 'Approved',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500'
  },
  rejected: {
    label: 'Rejected',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500'
  }
};

export function isValidPhoneNumber(phone: string): boolean {
  const cleaned = String(phone || '').trim();
  if (!/^[+\d()\-\s]{7,24}$/.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function isValidOptionalSocialOrUrl(val?: string): boolean {
  if (!val || !val.trim()) return true;
  const clean = val.trim();
  if (/^https?:\/\/[^\s]+\.[^\s]+/i.test(clean)) return true;
  if (/^@[a-zA-Z0-9._-]{2,60}$/.test(clean)) return true;
  if (/^(www\.)?(linkedin|instagram|facebook|x|twitter|github|behance)\.(com|in|pk)\/\S+/i.test(clean)) return true;
  return false;
}

export const designationApplicationSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required (at least 2 characters).').max(120, 'Full name is too long.'),
    phone: z
      .string()
      .trim()
      .min(10, 'Enter a valid contact or WhatsApp number (10–15 digits).')
      .max(24, 'Phone number is too long.')
      .refine(isValidPhoneNumber, 'Enter a valid phone / WhatsApp number (e.g., +92 300 1234567).'),
    email: z.string().trim().email('Enter a valid email address.').max(160, 'Email address is too long.'),
    city: z.string().trim().min(2, 'Please select or enter your city / chapter.').max(80, 'City name is too long.'),
    socialProfile: z
      .string()
      .trim()
      .max(240, 'Link or handle is too long.')
      .optional()
      .default('')
      .refine(isValidOptionalSocialOrUrl, 'Enter a valid URL (https://...) or @handle.'),
    track: z.enum(['city', 'core'], { message: 'Please choose a designation track.' }),
    designation: z.string().trim().min(2, 'Please select a designation.').max(100, 'Designation title is too long.'),
    yearsExperience: z
      .union([z.number(), z.string(), z.null(), z.undefined()])
      .transform(v => {
        if (v === null || v === undefined || String(v).trim() === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? Math.round(n * 10) / 10 : NaN;
      })
      .refine(v => v === null || (v >= 0 && v <= 50), 'Years of experience must be between 0 and 50.'),
    experienceDetails: z
      .string()
      .trim()
      .min(20, 'Please share relevant experience details (at least 20 characters).')
      .max(3000, 'Response is limited to 3,000 characters.'),
    reasons: z
      .string()
      .trim()
      .min(20, 'Please explain why you want this designation (at least 20 characters).')
      .max(3000, 'Response is limited to 3,000 characters.'),
    proposedChanges: z
      .string()
      .trim()
      .min(20, 'Please share what you would change within NexGen and why (at least 20 characters).')
      .max(3000, 'Response is limited to 3,000 characters.'),
    teamLeadershipPlan: z
      .string()
      .trim()
      .min(20, 'Please explain how you will lead and support your team (at least 20 characters).')
      .max(3000, 'Response is limited to 3,000 characters.'),
    additionalDetails: z.string().trim().max(2000, 'Additional details are limited to 2,000 characters.').optional().default(''),
    consentAccepted: z.boolean().refine(v => v === true, 'You must confirm accuracy and accept the NexGen Code of Conduct.'),
    // Honeypot anti-spam field — must remain empty
    website: z.string().optional().default('')
  })
  .superRefine((data, ctx) => {
    if (isRestrictedDesignationTitle(data.designation)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['designation'],
        message: 'This designation is not open for public application.'
      });
    }
  });

export type DesignationApplicationInput = z.input<typeof designationApplicationSchema>;
export type ValidatedDesignationApplicationInput = z.output<typeof designationApplicationSchema>;

export const createDesignationConfigSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Role title must be at least 2 characters.')
    .max(80, 'Role title is too long.')
    .refine(t => !isRestrictedDesignationTitle(t), {
      message: 'This title is permanently excluded (Chairman, CEO, General Secretary, Founder, Media Manager cannot be added).'
    }),
  track: z.enum(['city', 'core']),
  description: z.string().trim().max(300).optional().default(''),
  isActive: z.boolean().optional().default(true)
});

export const updateDesignationConfigSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine(t => !isRestrictedDesignationTitle(t), {
      message: 'Cannot rename a role to a permanently excluded title.'
    })
    .optional(),
  track: z.enum(['city', 'core']).optional(),
  description: z.string().trim().max(300).optional(),
  isActive: z.boolean().optional()
});

export const updateDesignationApplicationSchema = z.object({
  status: z.enum(['pending', 'under_review', 'shortlisted', 'approved', 'rejected']).optional(),
  adminNotes: z.string().max(4000, 'Admin notes are limited to 4,000 characters.').optional(),
  score: z.union([z.number().min(0).max(10), z.null()]).optional()
});
