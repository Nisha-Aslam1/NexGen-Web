import type { CertificateTemplateTheme, EventCertificateCategory } from '../types.ts';

export interface CertificateThemeSpec {
  id: CertificateTemplateTheme;
  name: string;
  tagline: string;
  bestFor: string;
  paper: string;
  isDark: boolean;
  primary: string;
  secondary: string;
  accent: string;
  accentSoft: string;
  bodyText: string;
  mutedText: string;
  rule: string;
  swatchGradient: string;
}

export const CERTIFICATE_THEMES: CertificateThemeSpec[] = [
  {
    id: 'royal-ivory',
    name: 'Royal Ivory & Gold',
    tagline: 'Warm parchment, deep navy crest & triple gold border',
    bestFor: 'Appreciation, Merit & Official Awards',
    paper: '#FBF9F5',
    isDark: false,
    primary: '#162A4D',
    secondary: '#1E3A8A',
    accent: '#B88A28',
    accentSoft: '#D4AF37',
    bodyText: '#1C1917',
    mutedText: '#64748B',
    rule: '#D9CFB8',
    swatchGradient: 'linear-gradient(135deg, #FBF9F5 0%, #EFE6D2 45%, #162A4D 100%)'
  },
  {
    id: 'obsidian-gold',
    name: 'Midnight Gala Gold',
    tagline: 'Deep obsidian night canvas with champagne foil frame',
    bestFor: 'Annual Gala, Honors & Excellence Awards',
    paper: '#0D1526',
    isDark: true,
    primary: '#F8F4EA',
    secondary: '#E2C675',
    accent: '#D4AF37',
    accentSoft: '#F3DC8A',
    bodyText: '#E2E8F0',
    mutedText: '#94A3B8',
    rule: '#334155',
    swatchGradient: 'linear-gradient(135deg, #0D1526 0%, #1B2A4A 60%, #D4AF37 100%)'
  },
  {
    id: 'emerald-heritage',
    name: 'Emerald Heritage',
    tagline: 'Crisp cotton paper framed in forest emerald & brass',
    bestFor: 'Volunteer Service, Civic Impact & Leadership',
    paper: '#F9FCF9',
    isDark: false,
    primary: '#0F3D2E',
    secondary: '#166534',
    accent: '#B4882E',
    accentSoft: '#D4A843',
    bodyText: '#1F2937',
    mutedText: '#5B6B65',
    rule: '#C9DDD4',
    swatchGradient: 'linear-gradient(135deg, #F9FCF9 0%, #D8EDE3 45%, #0F3D2E 100%)'
  },
  {
    id: 'crimson-honor',
    name: 'Crimson Chancellor',
    tagline: 'Classic alabaster certificate with burgundy & antique gold',
    bestFor: 'Guest Speakers, Honorary & Academic Distinction',
    paper: '#FDFBFA',
    isDark: false,
    primary: '#581C24',
    secondary: '#7F1D1D',
    accent: '#A97B2E',
    accentSoft: '#CFA049',
    bodyText: '#262121',
    mutedText: '#6E5F5F',
    rule: '#E4D4CE',
    swatchGradient: 'linear-gradient(135deg, #FDFBFA 0%, #F1DFDC 45%, #581C24 100%)'
  },
  {
    id: 'modern-editorial',
    name: 'Modern Editorial',
    tagline: 'Architectural slate frame with minimalist gold bar',
    bestFor: 'Fellowships, Program Completion & Corporate Partners',
    paper: '#FFFFFF',
    isDark: false,
    primary: '#0F172A',
    secondary: '#334155',
    accent: '#B45309',
    accentSoft: '#D97706',
    bodyText: '#1E293B',
    mutedText: '#64748B',
    rule: '#CBD5E1',
    swatchGradient: 'linear-gradient(135deg, #FFFFFF 0%, #E2E8F0 65%, #0F172A 100%)'
  }
];

export const getCertificateThemeSpec = (theme?: CertificateTemplateTheme): CertificateThemeSpec => {
  return CERTIFICATE_THEMES.find(t => t.id === theme) || CERTIFICATE_THEMES[0];
};

export const CERTIFICATE_CATEGORIES: EventCertificateCategory[] = [
  'Appreciation',
  'Volunteer Service',
  'Excellence',
  'Leadership',
  'Achievement',
  'Recognition',
  'Completion',
  'Speaker',
  'Organizer',
  'Honorary',
  'Membership',
  'Participation'
];

export type CertificateTemplateGroup =
  | 'All'
  | 'Appreciation'
  | 'Volunteers'
  | 'Leadership'
  | 'Events'
  | 'Training'
  | 'Partnerships';

export const CERTIFICATE_TEMPLATE_GROUPS: CertificateTemplateGroup[] = [
  'All',
  'Appreciation',
  'Volunteers',
  'Leadership',
  'Events',
  'Training',
  'Partnerships'
];

export function getCertificateSubtitleForCategory(cat: EventCertificateCategory): string {
  switch (cat) {
    case 'Achievement':
      return 'OF MERIT & ACHIEVEMENT';
    case 'Appreciation':
      return 'OF APPRECIATION';
    case 'Leadership':
      return 'OF LEADERSHIP & CIVIC IMPACT';
    case 'Speaker':
      return 'OF DISTINGUISHED SPEAKING';
    case 'Organizer':
      return 'OF ORGANIZATIONAL EXCELLENCE';
    case 'Volunteer Service':
      return 'OF EXEMPLARY VOLUNTEER SERVICE';
    case 'Recognition':
      return 'OF SPECIAL RECOGNITION';
    case 'Excellence':
      return 'OF EXCELLENCE & DEDICATION';
    case 'Completion':
      return 'OF PROGRAM COMPLETION';
    case 'Honorary':
      return 'OF HONORARY COMMENDATION';
    case 'Membership':
      return 'OF OFFICIAL MEMBERSHIP';
    case 'Participation':
    default:
      return 'OF PARTICIPATION';
  }
}

export interface CertificatePresetTemplate {
  id: string;
  label: string;
  group: Exclude<CertificateTemplateGroup, 'All'>;
  shortDesc: string;
  certificateType: EventCertificateCategory;
  recommendedTheme: CertificateTemplateTheme;
  recommendedSignatures: 1 | 2;
  customTitle: string;
  customSubtitle: string;
  customKicker: string;
  defaultRole: string;
  defaultOccasion: string;
  defaultAwardLabel: string;
  defaultRibbonText?: string;
  defaultFootnote?: string;
  citationTemplate: string;
}

export const CERTIFICATE_PRESET_TEMPLATES: CertificatePresetTemplate[] = [
  {
    id: 'member-appreciation',
    label: 'Member Appreciation',
    group: 'Appreciation',
    shortDesc: 'Thank dedicated council members for their support and impact.',
    certificateType: 'Appreciation',
    recommendedTheme: 'royal-ivory',
    recommendedSignatures: 1,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF APPRECIATION',
    customKicker: 'THIS CERTIFICATE IS GRATEFULLY PRESENTED TO',
    defaultRole: 'Valued Council Member',
    defaultOccasion: 'Annual Community Impact & Empowerment Drive',
    defaultAwardLabel: 'Dedicated Member Appreciation',
    citationTemplate:
      'In sincere appreciation of your unwavering dedication, active contribution, and meaningful service as {ROLE} in advancing the mission of NexGen Women Empowerment & Youth Leadership Council through {OCCASION}. Your commitment inspires positive social change across our communities.'
  },
  {
    id: 'volunteer-excellence',
    label: 'Volunteer of the Month',
    group: 'Volunteers',
    shortDesc: 'Celebrate top volunteers for outstanding fieldwork & hours.',
    certificateType: 'Volunteer Service',
    recommendedTheme: 'emerald-heritage',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF EXEMPLARY VOLUNTEER SERVICE',
    customKicker: 'PROUDLY AWARDED IN RECOGNITION OF SERVICE TO',
    defaultRole: 'Active Volunteer',
    defaultOccasion: 'Community Outreach & Youth Empowerment Programs',
    defaultAwardLabel: 'Volunteer of the Month',
    citationTemplate:
      'Awarded in grateful recognition of selfless volunteerism, reliability, and compassionate community service rendered as {ROLE} under {OCCASION}. Your generosity of time and spirit exemplifies the highest standards of civic leadership.'
  },
  {
    id: 'volunteer-hours-log',
    label: 'Community Service Hours',
    group: 'Volunteers',
    shortDesc: 'Verify completed volunteer hours for university or CV portfolios.',
    certificateType: 'Volunteer Service',
    recommendedTheme: 'modern-editorial',
    recommendedSignatures: 1,
    customTitle: 'SERVICE RECORD',
    customSubtitle: 'CERTIFICATE OF VOLUNTEER HOURS',
    customKicker: 'THIS OFFICIALLY VERIFIES THE DEDICATED SERVICE OF',
    defaultRole: 'Community Volunteer',
    defaultOccasion: 'Verified Youth Outreach & Social Impact Fieldwork',
    defaultAwardLabel: '40+ Verified Service Hours',
    defaultRibbonText: '40+ VERIFIED HOURS   |   CIVIC SERVICE   |   OFFICIAL RECORD',
    defaultFootnote: 'Issued for academic, scholarship & professional portfolio verification.',
    citationTemplate:
      'This certifies that the above-named individual has satisfactorily completed dedicated community service hours as {ROLE} supporting {OCCASION}, demonstrating punctuality, empathy, teamwork, and measurable grassroots impact.'
  },
  {
    id: 'leadership-award',
    label: 'Leadership Excellence',
    group: 'Leadership',
    shortDesc: 'Honor chapter leads, managers & rising youth leaders.',
    certificateType: 'Leadership',
    recommendedTheme: 'obsidian-gold',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF LEADERSHIP & CIVIC IMPACT',
    customKicker: 'CONFERRED WITH HIGHEST DISTINCTION UPON',
    defaultRole: 'Chapter Lead',
    defaultOccasion: 'Youth Leadership & Women Empowerment Initiative',
    defaultAwardLabel: 'Outstanding Leadership Award',
    citationTemplate:
      'For demonstrating visionary leadership, integrity, and exceptional initiative while serving as {ROLE} during {OCCASION}. Your ability to mobilize youth and empower communities has left a lasting institutional legacy.'
  },
  {
    id: 'star-performer',
    label: 'Best Team Member',
    group: 'Appreciation',
    shortDesc: 'Highlight consistent hard work, positivity & team spirit.',
    certificateType: 'Excellence',
    recommendedTheme: 'obsidian-gold',
    recommendedSignatures: 2,
    customTitle: 'STAR AWARD',
    customSubtitle: 'OF EXCELLENCE & TEAMWORK',
    customKicker: 'PRESENTED WITH PRIDE & GRATITUDE TO',
    defaultRole: 'Core Team Member',
    defaultOccasion: 'Quarterly Council Performance Review',
    defaultAwardLabel: 'Star Team Member of the Quarter',
    citationTemplate:
      'In heartfelt recognition of your extraordinary teamwork, positive attitude, and reliable execution as {ROLE} during {OCCASION}. Your energy elevates everyone around you and drives our shared mission forward.'
  },
  {
    id: 'merit-achievement',
    label: 'Merit & Achievement',
    group: 'Leadership',
    shortDesc: 'Reward exceptional milestones, projects or competition wins.',
    certificateType: 'Achievement',
    recommendedTheme: 'royal-ivory',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF MERIT & ACHIEVEMENT',
    customKicker: 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO',
    defaultRole: 'Distinguished Fellow',
    defaultOccasion: 'National Youth Excellence Program',
    defaultAwardLabel: 'First Class Distinction',
    citationTemplate:
      'Presented in recognition of remarkable achievement, perseverance, and outstanding performance demonstrated as {ROLE} in {OCCASION}. We commend your pursuit of excellence and dedication to meaningful impact.'
  },
  {
    id: 'special-recognition',
    label: 'Special Recognition',
    group: 'Appreciation',
    shortDesc: 'Acknowledge supporters, champions & extraordinary efforts.',
    certificateType: 'Recognition',
    recommendedTheme: 'modern-editorial',
    recommendedSignatures: 1,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF SPECIAL RECOGNITION',
    customKicker: 'ISSUED WITH GRATITUDE & RESPECT TO',
    defaultRole: 'Honored Contributor',
    defaultOccasion: 'Strategic Community Collaboration',
    defaultAwardLabel: 'Special Recognition Honor',
    citationTemplate:
      'In special recognition of your exemplary contributions, thoughtful collaboration, and sustained support as {ROLE} for {OCCASION}. NexGen Council deeply values your partnership in building stronger, inclusive communities.'
  },
  {
    id: 'social-impact-champion',
    label: 'Social Impact Champion',
    group: 'Volunteers',
    shortDesc: 'Award changemakers advancing women empowerment & equity.',
    certificateType: 'Recognition',
    recommendedTheme: 'emerald-heritage',
    recommendedSignatures: 2,
    customTitle: 'HONOR SCROLL',
    customSubtitle: 'SOCIAL IMPACT CHAMPION AWARD',
    customKicker: 'PROUDLY CONFERRED IN APPRECIATION UPON',
    defaultRole: 'Social Impact Ambassador',
    defaultOccasion: 'Women Empowerment & Community Development Drive',
    defaultAwardLabel: 'Champion of Change',
    citationTemplate:
      'For courageous advocacy, inclusive community engagement, and transformative grassroots action as {ROLE} in {OCCASION}. Your dedication strengthens opportunity, dignity, and hope for youth across Pakistan.'
  },
  {
    id: 'distinguished-speaker',
    label: 'Distinguished Speaker',
    group: 'Events',
    shortDesc: 'Recognize keynote speakers, panelists & guest trainers.',
    certificateType: 'Speaker',
    recommendedTheme: 'crimson-honor',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF DISTINGUISHED SPEAKING',
    customKicker: 'PRESENTED WITH APPRECIATION TO',
    defaultRole: 'Keynote Speaker',
    defaultOccasion: 'Leadership Summit & Empowerment Forum',
    defaultAwardLabel: 'Guest Speaker Honor',
    citationTemplate:
      'In grateful acknowledgment of your insightful keynote address, expertise, and inspiring engagement as {ROLE} during {OCCASION}. Your words empowered emerging women and youth leaders to lead with purpose.'
  },
  {
    id: 'event-organizer',
    label: 'Event Organizer',
    group: 'Events',
    shortDesc: 'Appreciate host committee members & event coordinators.',
    certificateType: 'Organizer',
    recommendedTheme: 'royal-ivory',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF ORGANIZATIONAL EXCELLENCE',
    customKicker: 'PROUDLY AWARDED TO',
    defaultRole: 'Lead Organizer',
    defaultOccasion: 'Regional Youth Conference & Dialogue',
    defaultAwardLabel: 'Organizing Committee Honor',
    citationTemplate:
      'In recognition of exceptional coordination, tireless teamwork, and operational excellence demonstrated as {ROLE} in organizing {OCCASION}. Your dedication ensured a memorable and impactful experience for all participants.'
  },
  {
    id: 'participation-classic',
    label: 'Active Participation',
    group: 'Events',
    shortDesc: 'Standard credential for attendees, delegates & participants.',
    certificateType: 'Participation',
    recommendedTheme: 'royal-ivory',
    recommendedSignatures: 1,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF PARTICIPATION',
    customKicker: 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO',
    defaultRole: 'Official Delegate',
    defaultOccasion: 'Youth Leadership Seminar & Dialogue',
    defaultAwardLabel: 'Verified Delegate',
    citationTemplate:
      'In recognition of enthusiastic participation, constructive dialogue, and active engagement as {ROLE} during {OCCASION}. We applaud your commitment to learning, collaboration, and community development.'
  },
  {
    id: 'program-completion',
    label: 'Program Completion',
    group: 'Training',
    shortDesc: 'Certify fellows, trainees & cohort graduates.',
    certificateType: 'Completion',
    recommendedTheme: 'modern-editorial',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF PROGRAM COMPLETION',
    customKicker: 'THIS IS TO OFFICIALLY CERTIFY THAT',
    defaultRole: 'Program Graduate',
    defaultOccasion: 'Youth Capacity Building & Leadership Fellowship',
    defaultAwardLabel: 'Successfully Completed',
    citationTemplate:
      'Has successfully completed all curriculum modules, practical assignments, and leadership evaluations as {ROLE} in {OCCASION}, demonstrating commendable growth, professionalism, and readiness to serve.'
  },
  {
    id: 'workshop-graduation',
    label: 'Workshop & Training',
    group: 'Training',
    shortDesc: 'Verify hands-on skills workshops, bootcamps & trainings.',
    certificateType: 'Completion',
    recommendedTheme: 'emerald-heritage',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF TRAINING & SKILL COMPLETION',
    customKicker: 'THIS CERTIFIES WITH DISTINCTION THAT',
    defaultRole: 'Training Participant',
    defaultOccasion: 'Capacity Building & Digital Leadership Workshop',
    defaultAwardLabel: 'Certified Trainee',
    citationTemplate:
      'Successfully attended and completed all interactive sessions, hands-on exercises, and assessments as {ROLE} during {OCCASION}, acquiring practical leadership and community development skills.'
  },
  {
    id: 'official-membership',
    label: 'Official Membership',
    group: 'Leadership',
    shortDesc: 'Welcome inducted members with a formal membership scroll.',
    certificateType: 'Membership',
    recommendedTheme: 'emerald-heritage',
    recommendedSignatures: 1,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF OFFICIAL MEMBERSHIP',
    customKicker: 'THIS CERTIFIES THAT',
    defaultRole: 'Official Council Member',
    defaultOccasion: 'NexGen Council Annual Membership Registry',
    defaultAwardLabel: 'Active Member in Good Standing',
    citationTemplate:
      'Is formally recognized and inducted as an official member in good standing with the designation of {ROLE} under {OCCASION}, entitled to participate in council initiatives, advocacy forums, and leadership programs.'
  },
  {
    id: 'mentorship-appreciation',
    label: 'Mentorship & Guidance',
    group: 'Partnerships',
    shortDesc: 'Honor senior mentors, advisors & faculty supporters.',
    certificateType: 'Appreciation',
    recommendedTheme: 'crimson-honor',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF MENTORSHIP & GRATITUDE',
    customKicker: 'PRESENTED WITH SINCERE RESPECT TO',
    defaultRole: 'Honorary Mentor & Advisor',
    defaultOccasion: 'Youth Leadership Mentorship Track',
    defaultAwardLabel: 'Distinguished Mentor Award',
    citationTemplate:
      'In deep gratitude for your wise counsel, patient mentorship, and generous investment in nurturing the next generation of leaders as {ROLE} supporting {OCCASION}. Your guidance continues to shape lasting impact.'
  },
  {
    id: 'institutional-partner',
    label: 'Institutional Partner',
    group: 'Partnerships',
    shortDesc: 'Recognize partner organizations, schools & sponsors.',
    certificateType: 'Recognition',
    recommendedTheme: 'modern-editorial',
    recommendedSignatures: 2,
    customTitle: 'APPRECIATION',
    customSubtitle: 'OFFICIAL PARTNERSHIP RECOGNITION',
    customKicker: 'AWARDED IN APPRECIATION OF COLLABORATION TO',
    defaultRole: 'Strategic Partner',
    defaultOccasion: 'Joint Community Empowerment & Outreach Initiative',
    defaultAwardLabel: 'Official Partner Organization',
    citationTemplate:
      'In formal appreciation of valued institutional partnership, generous support, and collaborative leadership as {ROLE} in advancing {OCCASION}. Together, we expand opportunity and empower youth across communities.'
  },
  {
    id: 'honorary-commendation',
    label: 'Honorary Commendation',
    group: 'Partnerships',
    shortDesc: 'Distinguished award for patrons, mentors & dignitaries.',
    certificateType: 'Honorary',
    recommendedTheme: 'crimson-honor',
    recommendedSignatures: 2,
    customTitle: 'HONORARY AWARD',
    customSubtitle: 'OF EXCELLENCE & COMMENDATION',
    customKicker: 'BESTOWED BY THE COUNCIL SECRETARIAT UPON',
    defaultRole: 'Honorary Patron',
    defaultOccasion: 'Distinguished Advocacy & Public Service',
    defaultAwardLabel: 'Honorary Citation',
    citationTemplate:
      'In highest tribute to your distinguished leadership, mentorship, and steadfast championship of women empowerment and youth progress as {ROLE} through {OCCASION}. This honorary citation records the enduring gratitude of the Council.'
  },
  {
    id: 'dedication-excellence',
    label: 'Annual Excellence Award',
    group: 'Appreciation',
    shortDesc: 'Celebrate consistent hard work & annual performance.',
    certificateType: 'Excellence',
    recommendedTheme: 'obsidian-gold',
    recommendedSignatures: 2,
    customTitle: 'CERTIFICATE',
    customSubtitle: 'OF EXCELLENCE & DEDICATION',
    customKicker: 'AWARDED WITH PRIDE AND HONOR TO',
    defaultRole: 'Team Coordinator',
    defaultOccasion: 'Annual Performance & Service Review',
    defaultAwardLabel: 'Annual Excellence Honoree',
    citationTemplate:
      'In recognition of consistently exceeding expectations with professionalism, teamwork, and extraordinary dedication while serving as {ROLE} in {OCCASION}. Your contributions have significantly strengthened our collective impact.'
  }
];

export const CERTIFICATE_CITATION_SNIPPETS: { label: string; text: string }[] = [
  {
    label: 'Warm Thank You',
    text: 'Thank you sincerely for your heartfelt dedication, positive energy, and meaningful contribution to our mission. Your efforts truly made a difference.'
  },
  {
    label: 'Leadership Praise',
    text: 'In recognition of outstanding initiative, calm leadership under pressure, and inspiring teamwork that guided our entire team toward remarkable success.'
  },
  {
    label: 'Volunteer Hours',
    text: 'Awarded in recognition of completing dedicated community service hours with reliability, compassion, and commitment to empowering women and youth.'
  },
  {
    label: 'Event Contribution',
    text: 'In grateful acknowledgment of your active role and generous support in making our event an inspiring and memorable experience for every participant.'
  }
];
