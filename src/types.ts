export type Role =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'VOLUNTEER_MANAGER'
  | 'CONTENT_MANAGER'
  | 'COMMUNICATIONS_OFFICER'
  | 'EVENT_COORDINATOR'
  | 'MEETING_HOST'
  | 'VIEWER'
  | 'Super Admin'
  | 'Volunteer Manager'
  | 'Editor';

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role;
  avatar?: string;
  twoFactorEnabled?: boolean;
  twoFactorBackupCodesRemaining?: number;
  createdAt: string;
}

export type AdminUser = User;

export type ApplicationStatus = 'Pending' | 'Under Review' | 'Approved' | 'Rejected';

export interface VolunteerApplication {
  id: string;
  referenceCode: string;
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth?: string;
  gender?: string;
  city: string;
  address?: string;
  
  educationLevel?: string;
  profession?: string;
  skills: string[];
  previousVolunteerExperience?: string;
  
  whyJoin: string;
  interestAreas: string[];
  availableDays: string[];
  availableHours?: string;
  preferredRole?: string;
  previousOrganization?: string;
  
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  additionalMessage?: string;
  avatar?: string;
  idCardIssued?: boolean;
  idCardIssuedAt?: string;
  idCardPhotoUrl?: string;
  idCardPhotoLocked?: boolean;
  agreedToTerms: boolean;
  confirmedAccurate: boolean;
  
  status: ApplicationStatus;
  internalNotes?: string;
  reviewNotes?: string;
  reviewerName?: string;
  reviewedAt?: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Volunteer {
  id: string;
  applicationId?: string;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  referenceCode?: string;
  skills: string[];
  assignedRole: string;
  assignedProgram?: string;
  hoursLogged?: number;
  hoursContributed?: number;
  joinedDate: string;
  status: 'Active' | 'On Leave' | 'Alumni';
  emergencyContact?: string;
  avatar?: string;
  idCardIssued?: boolean;
  idCardIssuedAt?: string;
  idCardPhotoUrl?: string;
  idCardPhotoLocked?: boolean;
  membershipTier?: 'Executive Member' | 'Distinguished Fellow' | 'Active Volunteer Scholar' | 'Senior Coordinator';
}

export type MembershipTierCategory =
  | 'General Member'
  | 'Youth Leadership Fellow'
  | 'Chapter Ambassador'
  | 'Executive Member'
  | 'Institutional Partner';

export interface MembershipApplication {
  id: string;
  referenceCode: string;
  fullName: string;
  email: string;
  phone: string;
  cnicOrId?: string;
  dateOfBirth?: string;
  gender?: string;
  country?: string;
  city: string;
  address?: string;
  linkedinUrl?: string;

  // Academic, Professional & Leadership Profile
  educationLevel?: string;
  institutionOrOrg: string;
  profession: string;
  experienceLevel?: string;
  competencies: string[];
  leadershipTrackRecord?: string;

  // Membership Tier, Vision & Council Engagement
  membershipTier: MembershipTierCategory | string;
  preferredCommittee: string;
  whyJoin: string;
  contributionPlan: string;
  soughtBenefits: string[];
  engagementMode: string;
  monthlyCommitment?: string;
  referralSource?: string;
  referredBy?: string;

  // Reference, Safety & Agreements
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  additionalMessage?: string;
  avatar?: string;
  idCardIssued?: boolean;
  idCardIssuedAt?: string;
  idCardPhotoUrl?: string;
  idCardPhotoLocked?: boolean;
  agreedToTerms: boolean;
  confirmedAccurate: boolean;

  // Fee Payment & Invoice Verification
  paymentId?: string;
  paymentInvoiceNumber?: string;
  paymentReceiptNumber?: string;
  paymentAmountPkr?: number;
  paymentChannel?: string;
  paymentTransactionId?: string;
  paymentProofUrl?: string;
  paymentStatus?: PaymentStatus;
  paymentVerificationMethod?: string;
  paymentVerifiedAt?: string;

  // Admin Review Lifecycle
  status: ApplicationStatus;
  internalNotes?: string;
  reviewNotes?: string;
  reviewerName?: string;
  reviewedAt?: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CouncilMember {
  id: string;
  applicationId?: string;
  membershipNumber: string;
  referenceCode?: string;
  fullName: string;
  email: string;
  phone: string;
  country?: string;
  city: string;
  institutionOrOrg?: string;
  profession?: string;
  membershipTier: MembershipTierCategory | string;
  committee: string;
  competencies: string[];
  engagementMode?: string;
  joinedDate: string;
  renewalDate?: string;
  status: 'Active' | 'On Leave' | 'Alumni' | 'Suspended';
  notes?: string;
  avatar?: string;
  idCardIssued?: boolean;
  idCardIssuedAt?: string;
  idCardPhotoUrl?: string;
  idCardPhotoLocked?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface IdCardRecord {
  id: string;
  referenceCode: string;
  applicationId?: string;
  volunteerId?: string;
  fullName: string;
  email?: string;
  phone: string;
  city: string;
  assignedRole: string;
  assignedProgram?: string;
  membershipTier?: string;
  photoUrl: string;
  photoLocked?: boolean;
  issuedAt: string;
  issuedFormat?: 'pdf' | 'dual' | 'front' | 'print';
  downloadCount: number;
  locked: boolean;
  resetByAdminAt?: string;
  resetByAdminName?: string;
  updatedAt?: string;
}

export type ProgramApplicationStatus = 'open' | 'coming_soon' | 'closed';

export interface Program {
  id: string;
  title: string;
  slug: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  coverImage: string;
  imageAlt?: string;
  startDate?: string;
  endDate?: string;
  featured: boolean;
  status: 'Published' | 'Draft' | 'Archived';
  applicationStatus?: ProgramApplicationStatus;
  applyButtonText?: string;
  applicationStatusNote?: string;
  targetAudience?: string;
  curriculumHighlights?: string[];
  capacity?: number;
  registeredCount?: number;
  showCapacity?: boolean;
  waitlistEnabled?: boolean;
  registrationForm?: EventRegistrationFormConfig;
  createdBy?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export type EventFormFieldType =
  | 'text'
  | 'email'
  | 'phone'
  | 'number'
  | 'textarea'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'multi_checkbox'
  | 'date'
  | 'url';

export interface EventFormField {
  id: string;
  label: string;
  type: EventFormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  width?: 'full' | 'half';
  systemKey?: 'fullName' | 'email' | 'phone' | 'organization' | 'city';
}

export interface EventRegistrationFormConfig {
  enabled: boolean;
  formTitle?: string;
  formSubtitle?: string;
  submitButtonLabel?: string;
  confirmationMessage?: string;
  requireTermsAgreement?: boolean;
  termsText?: string;
  fields: EventFormField[];
  updatedAt?: string;
}

export type EventRegistrationStatus = 'Confirmed' | 'Waitlisted' | 'Checked In' | 'Cancelled';

export type ProgramRegistrationStatus = 'Pending' | 'Accepted' | 'Waitlisted' | 'Cancelled';

export interface ProgramRegistration {
  id: string;
  registrationCode: string;
  programId: string;
  programTitle: string;
  programStartDate?: string;
  fullName: string;
  email: string;
  phone?: string;
  organization?: string;
  city?: string;
  answers: Record<string, string | string[] | boolean>;
  fieldLabels: Record<string, string>;
  status: ProgramRegistrationStatus;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type ShortLinkCategory =
  | 'General'
  | 'Event Form'
  | 'Program Form'
  | 'Meeting'
  | 'Campaign'
  | 'Social';

export interface ShortLinkClickEvent {
  id: string;
  clickedAt: string;
  device: 'Desktop' | 'Mobile' | 'Tablet' | 'Bot';
  browser: string;
  os: string;
  referer: string;
  visitorHash: string;
}

export interface ShortLink {
  id: string;
  code: string;
  title: string;
  targetUrl: string;
  category: ShortLinkCategory;
  linkedEntityType?: 'event' | 'program' | 'meeting' | 'other';
  linkedEntityId?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  status: 'Active' | 'Paused';
  expiresAt?: string;
  totalClicks: number;
  uniqueVisitors: number;
  lastClickedAt?: string;
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
  recentClicks?: ShortLinkClickEvent[];
}

export interface EventRegistration {
  id: string;
  registrationCode: string;
  eventId: string;
  eventTitle: string;
  eventDate?: string;
  eventLocation?: string;
  fullName: string;
  email: string;
  phone?: string;
  organization?: string;
  city?: string;
  answers: Record<string, string | string[] | boolean>;
  fieldLabels: Record<string, string>;
  status: EventRegistrationStatus;
  checkedInAt?: string;
  notes?: string;
  certificateId?: string;
  certificateCode?: string;
  certificateStatus?: EventCertificateStatus;
  certificateIssuedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export type EventCertificateCategory =
  | 'Participation'
  | 'Achievement'
  | 'Appreciation'
  | 'Leadership'
  | 'Speaker'
  | 'Organizer'
  | 'Volunteer Service'
  | 'Recognition'
  | 'Excellence'
  | 'Completion'
  | 'Honorary'
  | 'Membership';

export type CertificateTemplateTheme =
  | 'royal-ivory'
  | 'obsidian-gold'
  | 'emerald-heritage'
  | 'crimson-honor'
  | 'modern-editorial';

export type EventCertificateStatus = 'Active' | 'Revoked';

export interface EventCertificate {
  id: string;
  certificateCode: string;
  verificationToken: string;
  eventId: string;
  eventTitle: string;
  eventCategory?: string;
  eventDate: string;
  eventLocation: string;
  registrationId?: string;
  registrationCode?: string;
  recipientTitle?: string;
  recipientName: string;
  recipientEmail?: string;
  organization?: string;
  city?: string;
  certificateType: EventCertificateCategory;
  roleLabel: string;
  citationText?: string;
  isStandalone?: boolean;
  templateTheme?: CertificateTemplateTheme;
  customTitle?: string;
  customSubtitle?: string;
  customKicker?: string;
  customRibbonText?: string;
  customFootnote?: string;
  awardLabel?: string;
  organizationHeader?: string;
  organizationSubheader?: string;
  issueDate?: string;
  includeGoldSeal?: boolean;
  includeQrVerification?: boolean;
  signatureCount?: 1 | 2;
  signatoryId?: string;
  signatoryName: string;
  signatoryTitle: string;
  signatorySignatureUrl?: string;
  coSignatoryId?: string;
  coSignatoryName?: string;
  coSignatoryTitle?: string;
  coSignatorySignatureUrl?: string;
  issuedBy?: string;
  issuedByName?: string;
  issuedAt: string;
  status: EventCertificateStatus;
  revokedAt?: string;
  revokedBy?: string;
  revokedByName?: string;
  revokedReason?: string;
  downloadCount: number;
  emailNotificationCount?: number;
  lastEmailSentAt?: string;
  lastEmailRecipient?: string;
  updatedAt: string;
}

export interface PublicEventCertificateVerification {
  found: boolean;
  effectiveStatus: 'ACTIVE' | 'REVOKED' | 'NOT FOUND';
  organizationName: string;
  documentType: string;
  certificate?: EventCertificate;
}

export type DonationStatus = 'Pending Verification' | 'Verified' | 'Receipt Sent' | 'Flagged';

export type PaymentStatus = 'Unpaid' | 'Awaiting Payment' | 'Pending Verification' | 'Verified' | 'Rejected';
export type PaymentSourceType = 'Membership Fee' | 'Donation' | 'Event' | 'Manual Record' | 'membership' | 'donation';
export type PaymentVerificationMethod = 'Email Auto-Match' | 'Manual Admin Approval' | 'Pending' | 'Auto Email Webhook' | 'Manual Admin';

export interface PaymentAlertRecord {
  id: string;
  messageId?: string;
  sender?: string;
  subject?: string;
  receivedAt: string;
  emailDate?: string;
  rawText?: string;
  bodySnippet?: string;
  provider: 'Easypaisa' | 'JazzCash' | 'Raast' | 'Bank' | 'Other';
  parsedAmountPkr?: number;
  parsedTid?: string;
  parsedTidNormalized?: string;
  parsedSenderAccount?: string;
  matchStatus?: 'Unmatched' | 'Matched' | 'Duplicate Ignored';
  matchedStatus?: 'Unmatched' | 'Matched' | 'Duplicate Ignored';
  matchedPaymentId?: string;
  matchedInvoiceNumber?: string;
  matchedBy?: 'Auto Email Webhook' | 'Auto on TID Submit' | 'Manual Admin Match';
  createdAt?: string;
}

export interface PaymentRecord {
  id: string;
  invoiceNumber: string;
  receiptNumber?: string;
  sourceType: PaymentSourceType;
  entityId?: string;
  referenceCode?: string;
  referenceId?: string;
  payerName: string;
  payerEmail: string;
  payerPhone?: string;
  payerCity?: string;
  description?: string;
  purpose?: string;
  amountPkr: number;
  channel: string;
  transactionId?: string;
  transactionIdNormalized?: string;
  proofImageUrl?: string;
  payerNote?: string;
  status: PaymentStatus;
  verificationMethod?: PaymentVerificationMethod;
  matchedAlertId?: string;
  matchedEmailSubject?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  adminNotes?: string;
  receiptSentAt?: string;
  receiptEmailSentAt?: string;
  receiptCount?: number;
  receiptEmailCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentGatewayConfig {
  membershipFeePkr: number;
  membershipFeeEnabled?: boolean;
  merchantTillNumber: string;
  merchantAccountTitle: string;
  merchantCardImageUrl?: string;
  easypaisaNumber: string;
  easypaisaTitle?: string;
  nayapayId: string;
  nayapayTitle: string;
  nayapayIban?: string;
  nayapayQrPayload?: string;
  instructionsText?: string;
  qrImageUrl?: string;
  autoVerifyEnabled: boolean;
  allowPendingSubmission?: boolean;
  webhookSecret?: string;
  lastWebhookAt?: string;
  lastWebhookPingAt?: string;
  lastWebhookSubject?: string;
  webhookAlertCount?: number;
  updatedAt?: string;
}

export interface AdminPaymentApplicationSummary {
  id: string;
  referenceCode: string;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  membershipTier: string;
  preferredCommittee: string;
  status: string;
  paymentId?: string;
  paymentInvoiceNumber?: string;
  paymentReceiptNumber?: string;
  paymentAmountPkr?: number;
  paymentChannel?: string;
  paymentTransactionId?: string;
  paymentProofUrl?: string;
  paymentStatus?: string;
  createdAt: string;
}

export interface DonationRecord {
  id: string;
  referenceCode: string;
  donorName: string;
  donorEmail: string;
  donorPhone?: string;
  causeId: string;
  causeTitle: string;
  amountPkr: number;
  paymentMethod: string;
  transactionId?: string;
  donorNote?: string;
  status: DonationStatus;
  adminNotes?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  receiptSentAt?: string;
  receiptCount?: number;
  source: 'Donate Page' | 'Admin Manual' | 'Legacy Sync';
  legacyContactId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EventItem {
  id: string;
  title: string;
  slug?: string;
  category: string;
  description: string;
  image: string;
  coverImage?: string;
  imageAlt?: string;
  date: string;
  time: string;
  location: string;
  isVirtual?: boolean;
  registrationUrl?: string;
  status: 'Upcoming' | 'Past' | 'Draft';
  capacity?: number;
  registeredCount?: number;
  showCapacity?: boolean;
  waitlistEnabled?: boolean;
  autoIssueCertificate?: boolean;
  certificateDefaultType?: EventCertificateCategory;
  certificateDefaultRole?: string;
  certificateGuestSpeakerName?: string;
  certificateGuestSpeakerTitle?: string;
  certificateGuestSpeakerSignatureUrl?: string;
  registrationForm?: EventRegistrationFormConfig;
  createdBy?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NewsItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  author: string;
  authorRole?: string;
  coverImage?: string;
  imageAlt?: string;
  summary: string;
  content: string;
  publishedAt: string;
  status: 'Published' | 'Draft';
  featured: boolean;
  tags?: string[];
  readTimeMinutes?: number;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string[];
  canonicalUrl?: string;
  createdBy?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  position: string;
  department: string;
  bio: string;
  image: string;
  imageAlt?: string;
  displayOrder: number;
  active: boolean;
  linkedinUrl?: string;
  twitterUrl?: string;
  email?: string;
  createdBy?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  slug?: string;
  category: string;
  imageUrl: string;
  date: string;
  displayOrder: number;
  caption?: string;
  imageAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
}

export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  displayOrder: number;
  active: boolean;
  createdBy?: string;
  createdByName?: string;
  updatedByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type TicketStatus = 'Open' | 'In Review' | 'Resolved';

export interface SupportTicketReply {
  id: string;
  senderRole: 'visitor' | 'admin';
  senderName: string;
  message: string;
  createdAt: string;
}

export interface ContactMessage {
  id: string;
  ticketNumber?: string;
  name: string;
  email: string;
  phone?: string;
  whatsapp?: string;
  source?: 'Support Widget' | 'Contact Page';
  aiConversationId?: string;
  subject: string;
  message: string;
  status: 'Unread' | 'Read' | 'Replied' | 'Open' | 'In Review' | 'Resolved';
  ticketStatus?: TicketStatus;
  priority?: 'Normal' | 'Urgent';
  assignedTo?: string;
  replies?: SupportTicketReply[];
  createdAt: string;
  updatedAt?: string;
  resolvedAt?: string;
}

export interface SupportChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'agent';
  text: string;
  timestamp: string;
  senderName?: string;
  escalatedTicketId?: string;
  isRead?: boolean;
  readAt?: string;
}

export interface SupportConversation {
  id: string;
  sessionId: string;
  visitorName?: string;
  visitorEmail?: string;
  visitorWhatsapp?: string;
  mode?: 'ai' | 'human';
  status?: 'open' | 'resolved';
  humanRequestedAt?: string;
  assignedAgentName?: string;
  unreadByAgent?: number;
  escalatedToHuman?: boolean;
  linkedContactId?: string;
  messages: SupportChatMessage[];
  satisfactionRating?: number;
  satisfactionFeedback?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface WebsiteSettings {
  organizationName: string;
  tagline: string;
  heroHeading: string;
  heroSubheading: string;
  heroTitle?: string;
  heroSubtitle?: string;
  missionStatement: string;
  visionStatement: string;
  coreValues: { title: string; description: string }[];
  historyStatement: string;
  stats: {
    volunteersCount?: string;
    beneficiariesCount?: string;
    programsCount?: string;
    communitiesCount?: string;
    volunteersTrained?: number;
    communitiesReached?: number;
    programsActive?: number;
    partnerInstitutions?: number;
  };
  contactEmail: string;
  contactPhone: string;
  officeAddress: string;
  socialLinks: {
    facebook?: string;
    instagram?: string;
    linkedin?: string;
    twitter?: string;
    youtube?: string;
  };
  announcementBanner?: {
    enabled: boolean;
    text: string;
    linkUrl?: string;
    linkText?: string;
  };
  announcementBannerEnabled?: boolean;
  announcementBannerText?: string;
  // Footer Customizations
  footerHeading?: string;
  footerSubheading?: string;
  footerVolunteerButtonText?: string;
  footerContactButtonText?: string;
  footerSubTitle?: string;
  footerDescription?: string;
  footerOfficeHours?: string;
  registrationNumber?: string;
  footerCopyrightText?: string;
  footerBadgeText?: string;
  // Contact & Legal Visibility On/Off Toggles
  showOfficeAddress?: boolean;
  showContactEmail?: boolean;
  showContactPhone?: boolean;
  showOfficeHours?: boolean;
  showRegistrationNumber?: boolean;
  showSocialLinks?: boolean;
  socialLinksVisibility?: {
    facebook?: boolean;
    instagram?: boolean;
    linkedin?: boolean;
    twitter?: boolean;
    youtube?: boolean;
  };
  // SEO & Verification
  siteUrl?: string;
  metaDescription?: string;
  googleSiteVerification?: string;
  googleAnalyticsId?: string;
  newsSeoTitle?: string;
  newsSeoDescription?: string;
  newsSeoKeywords?: string[];
  // About Page: Institutional Record & Directory
  directoryHeading?: string;
  primaryDomains?: string;
  directoryHeadquarters?: string;
  showDirectoryCard?: boolean;
  showDirectoryHeading?: boolean;
  showDirectoryHeadquarters?: boolean;
  showOfficialTitle?: boolean;
  showPrimaryDomains?: boolean;
  // Email Sender Identity
  emailSenderName?: string;
  emailSenderEmail?: string;
  emailReplyTo?: string;
  emailLogoUrl?: string;
  // Volunteer Onboarding
  volunteerWhatsappGroupLink?: string;
  volunteerWhatsappGroupLinkMale?: string;
  volunteerWhatsappGroupLinkFemale?: string;
  // Membership Onboarding
  membershipPortalEnabled?: boolean;
  membershipWhatsappGroupLink?: string;
  membershipWhatsappGroupLinkMale?: string;
  membershipWhatsappGroupLinkFemale?: string;
}

export interface EmailImage {
  id: string;
  url: string;
  alt?: string;
  caption?: string;
  placement?: 'top' | 'bottom';
}

export interface EmailButton {
  id: string;
  label: string;
  url: string;
  style?: 'amber' | 'primary' | 'outline';
  align?: 'left' | 'center' | 'right';
  placement?: 'top' | 'inline' | 'bottom';
}

export interface EmailLog {
  id: string;
  resendId?: string;
  fromName: string;
  fromEmail: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  message: string;
  html?: string;
  logoUrl?: string;
  images?: EmailImage[];
  buttons?: EmailButton[];
  status: 'Sent' | 'Failed';
  error?: string;
  sentByUserId?: string;
  sentByName?: string;
  sentAt: string;
}

export type SiteSettings = WebsiteSettings;

export interface ActivityLog {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  details: string;
  timestamp: string;
  ipAddress?: string;
}

export interface DashboardStats {
  totalVolunteers: number;
  totalApplications: number;
  pendingApplications: number;
  approvedApplications: number;
  rejectedApplications: number;
  newApplicationsToday: number;
  totalMembershipApplications?: number;
  pendingMembershipApplications?: number;
  approvedMembershipApplications?: number;
  totalMembers?: number;
  activeMembers?: number;
  totalPrograms: number;
  totalEvents: number;
  totalNewsPosts: number;
  totalInquiries: number;
  unreadInquiries: number;
  totalDonations?: number;
  pendingDonations?: number;
  totalVerifiedDonationsAmount?: number;
  totalPayments?: number;
  pendingPayments?: number;
  totalVerifiedPaymentsAmount?: number;
  totalPaymentAlerts?: number;
  totalEventRegistrations?: number;
  totalDrafts?: number;
  recentActivity: ActivityLog[];
  monthlyApplications: { month: string; count: number }[];
  interestDistribution: { name: string; count: number }[];
}

// ----------------------------------------------------
// SELF-HOSTED JITSI VIDEO MEETINGS DATA MODELS
// ----------------------------------------------------

export type MeetingStatus = 'Scheduled' | 'Active' | 'Ended' | 'Cancelled';
export type ParticipantRole = 'host' | 'co-host' | 'participant';
export type AdmissionStatus = 'waiting' | 'admitted' | 'rejected';
export type ConnectionStatus = 'connected' | 'disconnected' | 'waiting';

export interface Meeting {
  id: string;
  meetingCode: string;
  roomName: string;
  title: string;
  description?: string;
  hostId: string;
  hostName: string;
  scheduledStart?: string;
  scheduledEnd?: string;
  actualStart?: string;
  actualEnd?: string;
  status: MeetingStatus;
  passwordHash?: string;
  hasPassword?: boolean;
  waitingRoomEnabled: boolean;
  screenShareEnabled: boolean;
  startWithAudioMuted?: boolean;
  startWithVideoMuted?: boolean;
  maxParticipants: number;
  isLocked: boolean;
  activeParticipantCount?: number;
  totalParticipantCount?: number;
  linkWithEvent?: boolean;
  linkedEventId?: string;
  linkedEventTitle?: string;
  requireEventRegistration?: boolean;
  minAttendanceMinutes?: number;
  autoIssueCertificateOnAttendance?: boolean;
  guestInviteKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingParticipant {
  id: string;
  meetingId: string;
  userId?: string;
  displayName: string;
  email?: string;
  role: ParticipantRole;
  joinedAt?: string;
  leftAt?: string;
  admissionStatus: AdmissionStatus;
  connectionStatus: ConnectionStatus;
  identity?: string;
  eventRegistrationId?: string;
  eventRegistrationCode?: string;
  accumulatedSeconds?: number;
  attendanceQualified?: boolean;
  attendanceQualifiedAt?: string;
  certificateId?: string;
  certificateCode?: string;
}

export interface MeetingMessage {
  id: string;
  meetingId: string;
  senderId: string;
  senderName: string;
  message: string;
  createdAt: string;
}

export interface MeetingAttendance {
  id: string;
  meetingId: string;
  participantId: string;
  displayName: string;
  role: ParticipantRole;
  joinedAt: string;
  leftAt?: string;
  durationSeconds?: number;
}

export interface MeetingCapture {
  id: string;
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
  createdAt: string;
  expiresAt: string;
}

export type AppointmentType =
  | 'Volunteer'
  | 'Leadership'
  | 'Ambassador'
  | 'Coordinator'
  | 'Management'
  | 'Executive';

export type AppointmentLetterStatus = 'Active' | 'Revoked';
export type EffectiveAppointmentStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'NOT FOUND';

export interface SignatoryProfile {
  id: string;
  name: string;
  title: string;
  roleType: 'Executive Director' | 'President' | 'Director' | 'Authorized Signatory';
  department?: string;
  signatureAssetFilename?: string;
  stampAssetFilename?: string;
  hasSignatureImage?: boolean;
  hasStampImage?: boolean;
  active: boolean;
  isDefault: boolean;
  allowedRoles: string[];
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AppointmentLetter {
  id: string;
  applicationId?: string;
  volunteerId?: string;
  referenceCode: string;
  letterNumber: string;
  verificationToken: string;
  appointeeName: string;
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
  signatoryName: string;
  signatoryTitle: string;
  signatoryRoleType?: string;
  issuedBy: string;
  issuedByName: string;
  issuedByRole: string;
  issuedAt: string;
  updatedAt: string;
  downloadCount: number;
  status: AppointmentLetterStatus;
  effectiveStatus?: EffectiveAppointmentStatus;
  revokedBy?: string;
  revokedByName?: string;
  revokedAt?: string;
  revocationReason?: string;
  lastEmailSentAt?: string;
  emailNotificationCount?: number;
}

export interface PublicAppointmentVerification {
  found: boolean;
  effectiveStatus: EffectiveAppointmentStatus;
  organizationName: string;
  documentType: string;
  letterId?: string;
  letterNumber?: string;
  referenceCode?: string;
  appointeeName?: string;
  designation?: string;
  department?: string;
  chapter?: string;
  appointmentType?: AppointmentType;
  membershipTier?: string;
  issueDate?: string;
  effectiveDate?: string;
  expiryDate?: string;
  tenure?: string;
  issuingAuthority?: string;
  issuingAuthorityTitle?: string;
  revokedAt?: string;
  revocationReason?: string;
  verificationToken?: string;
}

export type RecommendationLetterStatus = 'Active' | 'Revoked';
export type EffectiveRecommendationStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'NOT FOUND';
export type RecommendationLetterCategory =
  | 'Recommendation Letter'
  | 'Designation Letter'
  | 'Experience & Service Letter'
  | 'Appreciation & Commendation'
  | 'Employment & Character Reference'
  | 'Visa & Delegation Support';

export interface RecommendationLetter {
  id: string;
  letterNumber: string;
  verificationToken: string;
  referenceCode?: string;
  letterCategory?: RecommendationLetterCategory | string;
  documentTitle?: string;
  tableHeading?: string;
  purposeLabel?: string;
  recipientTitle?: string;
  recipientName: string;
  recipientEmail?: string;
  recipientPhone?: string;
  location: string;
  nationality: string;
  organizationRole: string;
  programOrPurpose: string;
  scholarshipDetail: string;
  addressee: string;
  subjectLine: string;
  salutation: string;
  bodyParagraphs: string[];
  organizationName: string;
  organizationSubtitle?: string;
  organizationAddress: string;
  organizationEmail: string;
  organizationPhone: string;
  organizationWebsite?: string;
  registrationNumber?: string;
  issueDate: string;
  validUntil?: string;
  signatoryId?: string;
  signatoryName: string;
  signatoryTitle: string;
  signatoryRoleType?: string;
  includeOfficialSeal: boolean;
  includeQrVerification: boolean;
  issuedBy: string;
  issuedByName: string;
  issuedByRole: string;
  issuedAt: string;
  updatedAt: string;
  downloadCount: number;
  status: RecommendationLetterStatus;
  effectiveStatus?: EffectiveRecommendationStatus;
  revokedBy?: string;
  revokedByName?: string;
  revokedAt?: string;
  revocationReason?: string;
  lastEmailSentAt?: string;
  lastEmailRecipient?: string;
  emailNotificationCount?: number;
}

export interface PublicRecommendationVerification {
  found: boolean;
  effectiveStatus: EffectiveRecommendationStatus;
  organizationName: string;
  documentType: string;
  letterCategory?: string;
  documentTitle?: string;
  letterId?: string;
  letterNumber?: string;
  referenceCode?: string;
  recipientName?: string;
  organizationRole?: string;
  programOrPurpose?: string;
  scholarshipDetail?: string;
  location?: string;
  nationality?: string;
  issueDate?: string;
  validUntil?: string;
  issuingAuthority?: string;
  issuingAuthorityTitle?: string;
  revokedAt?: string;
  revocationReason?: string;
  verificationToken?: string;
}

export type AdminChatRoomType = 'public' | 'private' | 'dm';

export interface AdminChatAttachment {
  id: string;
  filename: string;
  originalName: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  isImage: boolean;
}

export interface AdminChatRoom {
  id: string;
  type: AdminChatRoomType;
  name: string;
  topic?: string;
  createdBy: string;
  createdByName: string;
  memberIds: string[];
  dmPairKey?: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  lastMessageSenderName?: string;
  unreadCount?: number;
}

export interface AdminChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  senderAvatar?: string;
  text: string;
  replyToId?: string;
  replyToSenderName?: string;
  replyToSnippet?: string;
  mentions: string[];
  attachments: AdminChatAttachment[];
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
  seenBy?: { userId: string; name: string; readAt: string }[];
  reactions?: Record<string, string[]>;
  pinnedAt?: string;
  pinnedById?: string;
  pinnedByName?: string;
}

export interface AdminChatReadState {
  id: string;
  userId: string;
  roomId: string;
  lastReadAt: string;
  updatedAt: string;
}

export interface AdminChatStaffMember {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role | string;
  avatar?: string;
  online?: boolean;
}

// ----------------------------------------------------
// DRAFT MANAGEMENT CENTER DATA MODELS
// ----------------------------------------------------

export type DraftContentType = 'event' | 'news' | 'program' | 'team' | 'faq';

export interface DraftSummaryStats {
  totalDrafts: number;
  draftEvents: number;
  draftNews: number;
  draftPrograms: number;
  otherDrafts: number;
  draftTeam: number;
  draftFaqs: number;
  archivedPrograms: number;
  recentlyUpdated: number;
  createdToday: number;
}

export interface DraftRecord<T = any> {
  id: string;
  type: DraftContentType;
  typeLabel: string;
  title: string;
  category: string;
  slug?: string;
  statusLabel: 'Draft' | 'Archived' | 'Inactive' | 'Hidden';
  isArchived?: boolean;
  summary: string;
  imageUrl?: string;
  authorOrCreator: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
  record: T;
}

// ----------------------------------------------------
// ADMIN AI ASSISTANT 3-DAY CHAT HISTORY DATA MODELS
// ----------------------------------------------------

export interface AdminAiMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  imageUrl?: string;
  executedActions?: any[];
  pendingActionType?: string;
  timestamp: string;
}

export interface AdminAiSession {
  id: string;
  userId: string;
  userName: string;
  title: string;
  messages: AdminAiMessage[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

// ----------------------------------------------------
// BACKGROUND WEB PUSH & REAL-TIME ADMIN ALERTS
// ----------------------------------------------------

export interface AdminPushSubscription {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  notifyMode?: 'all' | 'mentions' | 'muted';
  notifyApplications?: boolean;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAlertNotification {
  id: string;
  kind: 'volunteer' | 'membership' | 'program' | 'team-chat' | 'designation';
  title: string;
  body: string;
  adminTab: string;
  roomId?: string;
  referenceCode?: string;
  createdAt: string;
  read?: boolean;
}

// ----------------------------------------------------
// DESIGNATION & LEADERSHIP APPLICATION SYSTEM
// ----------------------------------------------------

export type DesignationTrack = 'city' | 'core';

export type DesignationApplicationStatus =
  | 'pending'
  | 'under_review'
  | 'shortlisted'
  | 'approved'
  | 'rejected';

export interface DesignationConfig {
  id: string;
  title: string;
  track: DesignationTrack;
  description?: string;
  isActive: boolean;
  isRestricted: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DesignationApplication {
  id: string;
  referenceCode: string;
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
  status: DesignationApplicationStatus;
  score?: number | null;
  adminNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DesignationApplicationsStats {
  total: number;
  pending: number;
  under_review: number;
  shortlisted: number;
  approved: number;
  rejected: number;
  cityTrack: number;
  coreTrack: number;
  topCities: { city: string; count: number }[];
}
