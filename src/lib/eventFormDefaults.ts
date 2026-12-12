import type { EventItem, EventRegistrationFormConfig } from '../types.ts';

export const DEFAULT_EVENT_REGISTRATION_FORM: EventRegistrationFormConfig = {
  enabled: true,
  formTitle: 'Delegate Event Registration',
  formSubtitle:
    'Complete your details below to reserve your official delegate seat and receive event updates.',
  submitButtonLabel: 'Confirm Delegate Registration',
  confirmationMessage:
    'Your delegate seat has been reserved in our council directory. Present your registration code at the venue or virtual check-in desk.',
  requireTermsAgreement: true,
  termsText:
    'I confirm the accuracy of these details and agree to follow NexGen Council event conduct guidelines.',
  fields: [
    {
      id: 'fld_full_name',
      label: 'Full Name',
      type: 'text',
      required: true,
      placeholder: 'Enter your full name',
      width: 'half',
      systemKey: 'fullName'
    },
    {
      id: 'fld_email',
      label: 'Email Address',
      type: 'email',
      required: true,
      placeholder: 'you@example.com',
      width: 'half',
      systemKey: 'email'
    },
    {
      id: 'fld_phone',
      label: 'WhatsApp / Mobile Number',
      type: 'phone',
      required: true,
      placeholder: '03XX-XXXXXXX',
      width: 'half',
      systemKey: 'phone'
    },
    {
      id: 'fld_city',
      label: 'City / Region',
      type: 'text',
      required: true,
      placeholder: 'e.g. Lahore, Islamabad, Karachi',
      width: 'half',
      systemKey: 'city'
    },
    {
      id: 'fld_org',
      label: 'University / Organization',
      type: 'text',
      required: false,
      placeholder: 'Institution or workplace (optional)',
      width: 'full',
      systemKey: 'organization'
    },
    {
      id: 'fld_attendance',
      label: 'Attendance Preference',
      type: 'radio',
      required: true,
      options: ['In-Person Delegate', 'Online / Live Stream'],
      width: 'full'
    }
  ]
};

export interface EventFormPreset {
  id: string;
  name: string;
  description: string;
  config: EventRegistrationFormConfig;
}

export const EVENT_FORM_PRESETS: EventFormPreset[] = [
  {
    id: 'summit_delegate',
    name: 'Summit / Conference Delegate',
    description: 'Full delegate intake with track selection, institution, WhatsApp, and diet/accessibility notes.',
    config: {
      enabled: true,
      formTitle: 'Official Summit Delegate Registration',
      formSubtitle:
        'Register as an official summit delegate. Your unique pass code will be issued immediately upon submission.',
      submitButtonLabel: 'Complete Delegate Registration',
      confirmationMessage:
        'Thank you for registering! Save your Delegate Pass Code below for summit check-in and e-certificate issuance.',
      requireTermsAgreement: true,
      termsText:
        'I commit to punctual attendance and uphold the NexGen Council Code of Conduct throughout the summit.',
      fields: [
        {
          id: 'fld_full_name',
          label: 'Delegate Full Name',
          type: 'text',
          required: true,
          placeholder: 'As it should appear on your badge & certificate',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'fld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'delegate@example.com',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'fld_phone',
          label: 'WhatsApp Number',
          type: 'phone',
          required: true,
          placeholder: '03XX-XXXXXXX',
          helpText: 'Used for venue directions & schedule alerts.',
          width: 'half',
          systemKey: 'phone'
        },
        {
          id: 'fld_city',
          label: 'City / District',
          type: 'text',
          required: true,
          placeholder: 'e.g. Islamabad',
          width: 'half',
          systemKey: 'city'
        },
        {
          id: 'fld_org',
          label: 'Institution / Organization / Designation',
          type: 'text',
          required: true,
          placeholder: 'University, NGO, or Company name',
          width: 'full',
          systemKey: 'organization'
        },
        {
          id: 'fld_track',
          label: 'Preferred Session Track',
          type: 'select',
          required: true,
          options: [
            'Women Leadership & Governance',
            'Youth Entrepreneurship & Tech',
            'Civic Policy & Advocacy',
            'Community Health & Education'
          ],
          width: 'half'
        },
        {
          id: 'fld_attendance',
          label: 'Participation Mode',
          type: 'radio',
          required: true,
          options: ['In-Person Seat', 'Virtual Livestream Pass'],
          width: 'half'
        },
        {
          id: 'fld_motivation',
          label: 'Key Question or Topic You Want Addressed',
          type: 'textarea',
          required: false,
          placeholder: 'Share any questions for panelists or accessibility notes...',
          width: 'full'
        }
      ]
    }
  },
  {
    id: 'interactive_workshop',
    name: 'Interactive Training Workshop',
    description: 'Captures current skill level, learning goals, and laptop/toolkit readiness for hands-on sessions.',
    config: {
      enabled: true,
      formTitle: 'Workshop Seat Registration',
      formSubtitle:
        'Limited hands-on seats available. Tell us your background so facilitators can tailor exercises.',
      submitButtonLabel: 'Reserve Workshop Seat',
      confirmationMessage:
        'Your workshop seat is confirmed! Pre-session materials and check-in instructions will be shared before kickoff.',
      requireTermsAgreement: true,
      termsText:
        'I understand this is a participatory session and will complete pre-workshop instructions if assigned.',
      fields: [
        {
          id: 'fld_full_name',
          label: 'Participant Full Name',
          type: 'text',
          required: true,
          placeholder: 'Your full name',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'fld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'you@example.com',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'fld_phone',
          label: 'WhatsApp Contact',
          type: 'phone',
          required: true,
          placeholder: '03XX-XXXXXXX',
          width: 'half',
          systemKey: 'phone'
        },
        {
          id: 'fld_level',
          label: 'Current Experience Level',
          type: 'select',
          required: true,
          options: ['Beginner / First-Time Learner', 'Intermediate', 'Advanced / Practitioner'],
          width: 'half'
        },
        {
          id: 'fld_org',
          label: 'Department / University / Team',
          type: 'text',
          required: false,
          placeholder: 'Optional affiliation',
          width: 'full',
          systemKey: 'organization'
        },
        {
          id: 'fld_topics',
          label: 'Focus Areas of Interest',
          type: 'multi_checkbox',
          required: false,
          options: ['Resume & Career Readiness', 'Public Speaking', 'Project Management', 'Digital Literacy'],
          width: 'full'
        },
        {
          id: 'fld_expectations',
          label: 'What do you hope to learn from this workshop?',
          type: 'textarea',
          required: true,
          placeholder: 'Briefly state your learning goal...',
          width: 'full'
        }
      ]
    }
  },
  {
    id: 'campus_meetup',
    name: 'Campus & Youth Meetup',
    description: 'Tailored for student chapters with campus, semester/year, and volunteer interest.',
    config: {
      enabled: true,
      formTitle: 'Youth Chapter Meetup Registration',
      formSubtitle: 'Join fellow student changemakers for networking, mentorship, and campus chapter planning.',
      submitButtonLabel: 'Confirm My Spot',
      confirmationMessage: 'Awesome — your meetup spot is locked in! Keep your pass code handy at the door.',
      requireTermsAgreement: false,
      fields: [
        {
          id: 'fld_full_name',
          label: 'Full Name',
          type: 'text',
          required: true,
          placeholder: 'Your full name',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'fld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'student@university.edu.pk',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'fld_phone',
          label: 'WhatsApp Number',
          type: 'phone',
          required: true,
          placeholder: '03XX-XXXXXXX',
          width: 'half',
          systemKey: 'phone'
        },
        {
          id: 'fld_city',
          label: 'City',
          type: 'text',
          required: true,
          placeholder: 'Your city',
          width: 'half',
          systemKey: 'city'
        },
        {
          id: 'fld_org',
          label: 'University / College Name',
          type: 'text',
          required: true,
          placeholder: 'e.g. NUST, LUMS, Punjab University',
          width: 'full',
          systemKey: 'organization'
        },
        {
          id: 'fld_chapter_interest',
          label: 'Would you like to join a Campus Ambassador Team?',
          type: 'radio',
          required: true,
          options: ['Yes, count me in!', 'Maybe — tell me more at the event', 'Just attending this meetup'],
          width: 'full'
        }
      ]
    }
  },
  {
    id: 'quick_rsvp',
    name: 'Quick Minimal RSVP',
    description: 'Fast 3-field registration for webinars, townhalls, or open community briefings.',
    config: {
      enabled: true,
      formTitle: 'Quick RSVP',
      formSubtitle: 'Reserve your seat in under 30 seconds.',
      submitButtonLabel: 'Reserve Seat Now',
      confirmationMessage: 'You are registered! We look forward to welcoming you to the session.',
      requireTermsAgreement: false,
      fields: [
        {
          id: 'fld_full_name',
          label: 'Full Name',
          type: 'text',
          required: true,
          placeholder: 'Your full name',
          width: 'half',
          systemKey: 'fullName'
        },
        {
          id: 'fld_email',
          label: 'Email Address',
          type: 'email',
          required: true,
          placeholder: 'you@example.com',
          width: 'half',
          systemKey: 'email'
        },
        {
          id: 'fld_phone',
          label: 'WhatsApp / Phone (Optional)',
          type: 'phone',
          required: false,
          placeholder: '03XX-XXXXXXX',
          width: 'full',
          systemKey: 'phone'
        }
      ]
    }
  }
];

export function cloneFormConfig(config: EventRegistrationFormConfig): EventRegistrationFormConfig {
  return {
    ...config,
    fields: (config.fields || []).map(f => ({
      ...f,
      options: f.options ? [...f.options] : undefined
    }))
  };
}

export function resolveEventRegistrationForm(event?: Partial<EventItem> | null): EventRegistrationFormConfig {
  if (
    event?.registrationForm &&
    Array.isArray(event.registrationForm.fields) &&
    event.registrationForm.fields.length > 0
  ) {
    return event.registrationForm;
  }
  return cloneFormConfig(DEFAULT_EVENT_REGISTRATION_FORM);
}
