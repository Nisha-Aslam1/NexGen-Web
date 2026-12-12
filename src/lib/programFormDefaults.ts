import type { Program, EventRegistrationFormConfig } from '../types.ts';

export const DEFAULT_PROGRAM_REGISTRATION_FORM: EventRegistrationFormConfig = {
  enabled: true,
  formTitle: 'Cohort Enrollment & Application',
  formSubtitle:
    'Complete the details below to apply for this program cohort. Your application pass ID will be issued immediately.',
  submitButtonLabel: 'Submit Program Application',
  confirmationMessage:
    '<p>Congratulations! Your application for <strong>{{programTitle}}</strong> has been received.</p><p>Your Enrollment Pass ID is <strong>{{id}}</strong>. Please keep it saved for cohort updates and onboarding.</p>',
  requireTermsAgreement: true,
  termsText:
    'I confirm the accuracy of these details and commit to active participation throughout the cohort schedule.',
  fields: [
    {
      id: 'pfld_full_name',
      label: 'Full Name',
      type: 'text',
      required: true,
      placeholder: 'Enter your full name',
      width: 'half',
      systemKey: 'fullName'
    },
    {
      id: 'pfld_email',
      label: 'Email Address',
      type: 'email',
      required: true,
      placeholder: 'you@example.com',
      width: 'half',
      systemKey: 'email'
    },
    {
      id: 'pfld_phone',
      label: 'WhatsApp / Mobile Number',
      type: 'phone',
      required: true,
      placeholder: '03XX-XXXXXXX',
      width: 'half',
      systemKey: 'phone'
    },
    {
      id: 'pfld_city',
      label: 'City / Region',
      type: 'text',
      required: true,
      placeholder: 'e.g. Lahore, Islamabad, Karachi',
      width: 'half',
      systemKey: 'city'
    },
    {
      id: 'pfld_org',
      label: 'University / Organization / Profession',
      type: 'text',
      required: false,
      placeholder: 'Current institution or workplace',
      width: 'full',
      systemKey: 'organization'
    },
    {
      id: 'pfld_motivation',
      label: 'Why do you want to join this program?',
      type: 'textarea',
      required: true,
      placeholder: 'Briefly share your goals and how this cohort will support your growth...',
      width: 'full'
    }
  ]
};

export interface ProgramFormPreset {
  id: string;
  name: string;
  description: string;
  config: EventRegistrationFormConfig;
}

export const PROGRAM_FORM_PRESETS: ProgramFormPreset[] = [
  {
    id: 'leadership_fellowship',
    name: 'Leadership Fellowship Cohort',
    description: 'Standard fellowship intake with education, track preference, and statement of purpose.',
    config: {
      ...DEFAULT_PROGRAM_REGISTRATION_FORM,
      formTitle: 'Leadership Fellowship Application',
      submitButtonLabel: 'Apply for Fellowship',
      fields: [
        ...DEFAULT_PROGRAM_REGISTRATION_FORM.fields,
        {
          id: 'pfld_mode',
          label: 'Preferred Participation Mode',
          type: 'radio',
          required: true,
          options: ['Online Live Cohort', 'Hybrid / Regional Chapter'],
          width: 'full'
        }
      ]
    }
  },
  {
    id: 'tech_ai_cohort',
    name: 'Tech & Emerging AI Track',
    description: 'Captures technical skill level, portfolio/LinkedIn URL, and track selection.',
    config: {
      enabled: true,
      formTitle: 'Tech & AI Fellowship Enrollment',
      formSubtitle: 'Apply for hands-on mentorship and project-based learning.',
      submitButtonLabel: 'Submit Tech Track Application',
      confirmationMessage:
        '<p>Thank you, <strong>{{name}}</strong>! Your application for <strong>{{programTitle}}</strong> is logged under Pass ID <strong>{{id}}</strong>.</p>',
      requireTermsAgreement: true,
      termsText: 'I commit to completing weekly capstone tasks and attending mentorship sessions.',
      fields: [
        {
          id: 'pfld_full_name',
          label: 'Full Name',
          type: 'text',
          required: true,
          placeholder: 'Your full name',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'pfld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'you@example.com',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'pfld_phone',
          label: 'WhatsApp Number',
          type: 'phone',
          required: true,
          placeholder: '03XX-XXXXXXX',
          width: 'half',
          systemKey: 'phone'
        },
        {
          id: 'pfld_city',
          label: 'City',
          type: 'text',
          required: true,
          placeholder: 'Your city',
          width: 'half',
          systemKey: 'city'
        },
        {
          id: 'pfld_skill',
          label: 'Current Technical Level',
          type: 'select',
          required: true,
          options: ['Beginner / Exploring', 'Intermediate Builder', 'Advanced Engineer / Researcher'],
          width: 'half'
        },
        {
          id: 'pfld_portfolio',
          label: 'LinkedIn / GitHub / Portfolio URL',
          type: 'url',
          required: false,
          placeholder: 'https://...',
          width: 'half'
        },
        {
          id: 'pfld_goal',
          label: 'What project or skill do you hope to build?',
          type: 'textarea',
          required: true,
          placeholder: 'Describe your learning objective...',
          width: 'full'
        }
      ]
    }
  },
  {
    id: 'quick_cohort_signup',
    name: 'Quick 4-Field Signup',
    description: 'Fast frictionless cohort enrollment (Name, Email, WhatsApp, City).',
    config: {
      enabled: true,
      formTitle: 'Quick Cohort Registration',
      formSubtitle: 'Reserve your spot in under 30 seconds.',
      submitButtonLabel: 'Reserve Cohort Spot',
      confirmationMessage:
        '<p>Registered! Save your Enrollment ID <strong>{{id}}</strong> for <strong>{{programTitle}}</strong>.</p>',
      requireTermsAgreement: false,
      termsText: '',
      fields: [
        {
          id: 'pfld_full_name',
          label: 'Full Name',
          type: 'text',
          required: true,
          placeholder: 'Your full name',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'pfld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'you@example.com',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'pfld_phone',
          label: 'WhatsApp Number',
          type: 'phone',
          required: true,
          placeholder: '03XX-XXXXXXX',
          width: 'half',
          systemKey: 'phone'
        },
        {
          id: 'pfld_city',
          label: 'City',
          type: 'text',
          required: true,
          placeholder: 'Your city',
          width: 'half',
          systemKey: 'city'
        }
      ]
    }
  }
];

export function cloneProgramFormConfig(
  config: EventRegistrationFormConfig
): EventRegistrationFormConfig {
  return {
    ...config,
    fields: (config.fields || []).map(f => ({
      ...f,
      options: f.options ? [...f.options] : undefined
    }))
  };
}

export function resolveProgramRegistrationForm(
  program?: Partial<Program> | null
): EventRegistrationFormConfig {
  if (
    program?.registrationForm &&
    Array.isArray(program.registrationForm.fields) &&
    program.registrationForm.fields.length > 0
  ) {
    return program.registrationForm;
  }
  return cloneProgramFormConfig(DEFAULT_PROGRAM_REGISTRATION_FORM);
}

export function getProgramApplicationAvailability(
  program?: Partial<Program> | null
): {
  mode: 'open' | 'coming_soon' | 'closed';
  isOpen: boolean;
  isComingSoon: boolean;
  isClosed: boolean;
  buttonLabel: string;
  detailButtonLabel: string;
  note: string;
} {
  const customLabel = (program?.applyButtonText || '').trim();
  const customNote = (program?.applicationStatusNote || '').trim();
  const rawStatus = program?.applicationStatus;

  if (rawStatus === 'coming_soon') {
    return {
      mode: 'coming_soon',
      isOpen: false,
      isComingSoon: true,
      isClosed: false,
      buttonLabel: customLabel || 'Coming Soon',
      detailButtonLabel: customLabel || 'Coming Soon',
      note: customNote || 'Applications for this cohort are opening soon. Check back shortly!'
    };
  }

  if (rawStatus === 'closed' || program?.registrationForm?.enabled === false) {
    return {
      mode: 'closed',
      isOpen: false,
      isComingSoon: false,
      isClosed: true,
      buttonLabel: customLabel || 'Applications Closed',
      detailButtonLabel: customLabel || 'Applications Closed',
      note: customNote || 'Applications for this program cohort are currently closed.'
    };
  }

  return {
    mode: 'open',
    isOpen: true,
    isComingSoon: false,
    isClosed: false,
    buttonLabel: customLabel || 'Enroll / Apply',
    detailButtonLabel: customLabel || 'Apply for this Cohort',
    note: customNote
  };
}
