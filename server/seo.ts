import type { Request } from 'express';
import { db } from './db.ts';
import {
  buildAutoImageAlt,
  buildAutoImageCaption,
  buildImageObjectSchema,
  resolvePublicImageUrl
} from '../src/lib/imageSeo.ts';
import { stripRichTextToPlain } from '../src/lib/richText.ts';

export const CORE_NEXGEN_KEYWORDS = [
  'NexGen',
  'NexGen Council',
  'NexGen Women Empowerment',
  'NexGen Youth Leadership',
  'NexGen Women Empowerment & Youth Leadership Council',
  'NexGen Pakistan',
  'NexGen Sialkot',
  'NexGen Leadership Council',
  'women empowerment organization',
  'youth leadership council',
  '30-Day Leadership Series',
  'female leadership mentorship',
  'youth civic engagement Pakistan',
  'volunteer opportunities Pakistan',
  'nexgencouncil.bond'
];

export interface NoscriptImageEntry {
  url: string;
  alt: string;
  title?: string;
}

export interface RouteMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'website' | 'article';
  ogImage?: string;
  ogImageAlt?: string;
  keywords?: string[];
  noindex?: boolean;
  robotsContent?: string;
  publishedTime?: string;
  modifiedTime?: string;
  author?: string;
  jsonLd?: Record<string, any>[];
  noscriptImages?: NoscriptImageEntry[];
}

function safeDecodeSlug(raw: string): string {
  const trimmed = (raw || '').trim();
  try {
    return decodeURIComponent(trimmed).trim();
  } catch {
    return trimmed;
  }
}

export function getSiteBaseUrl(req?: Request): string {
  // 1. Prioritize custom domain host header so live traffic on nexgencouncil.bond always resolves cleanly
  if (req) {
    const rawHost = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
    const hostWithoutPort = rawHost.split(':')[0].toLowerCase();
    if (hostWithoutPort === 'nexgencouncil.bond' || hostWithoutPort === 'www.nexgencouncil.bond') {
      return 'https://nexgencouncil.bond';
    }
  }

  // 2. Environment variable SITE_URL, APP_URL, or VITE_SITE_URL
  const envUrl = process.env.SITE_URL || process.env.APP_URL || process.env.VITE_SITE_URL;
  if (envUrl && envUrl.trim()) {
    const normalizedEnv = envUrl.trim().replace(/\/+$/, '');
    if (normalizedEnv.includes('www.nexgencouncil.bond') || normalizedEnv.includes('nexgencouncil.bond')) {
      return 'https://nexgencouncil.bond';
    }
    return normalizedEnv;
  }

  // 3. Request host headers (handles proxy forwarding)
  if (req) {
    const proto = ((req.headers['x-forwarded-proto'] as string) || (req.secure ? 'https' : 'http')).split(',')[0].trim();
    const rawHost = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
    if (rawHost && !rawHost.includes('localhost') && !rawHost.includes('127.0.0.1')) {
      return `${proto}://${rawHost}`.replace(/\/+$/, '');
    }
  }

  // 4. Cloud Run / Production fallback
  return 'https://nexgencouncil.bond';
}

export function getRouteMetadata(pathname: string, siteUrl: string): RouteMetadata {
  const settings = db.getSettings();
  const orgName = settings.organizationName || 'NexGen Women Empowerment & Youth Leadership Council';
  const shortBrand = 'NexGen Council';
  const defaultLogo = `${siteUrl}/banner.png`;
  const defaultDescription =
    settings.metaDescription ||
    'NexGen Council (NexGen Women Empowerment & Youth Leadership Council) empowers women and youth leaders through mentorship, fellowships, events, and civic action.';

  const rawCleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  const cleanPath = rawCleanPath.toLowerCase();

  // 1. Organization & Website Base Schemas (Knowledge Graph Optimization for "NexGen" & "NexGen Council")
  const orgSchema = {
    '@context': 'https://schema.org',
    '@type': 'NGO',
    '@id': `${siteUrl}/#organization`,
    name: shortBrand,
    legalName: orgName,
    alternateName: Array.from(
      new Set([
        orgName,
        'NexGen',
        'NexGen Council',
        'NexGen Women Empowerment',
        'NexGen Youth Leadership',
        'NexGen Empowerment Council',
        'NexGen Pakistan'
      ])
    ),
    url: `${siteUrl}/`,
    logo: buildImageObjectSchema({
      url: `${siteUrl}/logo.png`,
      alt: `${orgName} Official Logo`,
      pageUrl: `${siteUrl}/`,
      orgName
    }),
    image: defaultLogo,
    slogan: 'Empowering Women. Inspiring Youth. Transforming Communities.',
    description: defaultDescription,
    keywords: CORE_NEXGEN_KEYWORDS.join(', '),
    knowsAbout: [
      'Women Empowerment',
      'Youth Leadership Development',
      'Female Entrepreneurship',
      'Civic Engagement',
      'Leadership Mentorship',
      'Gender Equality',
      'Grassroots Community Advocacy'
    ],
    areaServed: [
      { '@type': 'Country', name: 'Pakistan' },
      { '@type': 'Place', name: 'Global' }
    ],
    foundingLocation: {
      '@type': 'Place',
      name: 'Sialkot, Punjab, Pakistan'
    },
    telephone: settings.contactPhone || '+1 (800) 482-9380',
    email: settings.contactEmail || 'admin@nexgencouncil.bond',
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'Secretariat & Partnerships',
      email: settings.contactEmail || 'admin@nexgencouncil.bond',
      availableLanguage: ['English', 'Urdu']
    },
    address: {
      '@type': 'PostalAddress',
      streetAddress: settings.officeAddress || 'Executive Secretariat, 100 Leadership Plaza',
      addressLocality: 'Sialkot',
      addressRegion: 'Punjab',
      addressCountry: 'PK'
    },
    sameAs: [
      settings.socialLinks?.linkedin,
      settings.socialLinks?.instagram,
      settings.socialLinks?.facebook,
      settings.socialLinks?.twitter
    ].filter(Boolean)
  };

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: shortBrand,
    alternateName: Array.from(new Set(['NexGen', orgName])),
    url: `${siteUrl}/`,
    description: defaultDescription,
    publisher: {
      '@id': `${siteUrl}/#organization`
    },
    inLanguage: 'en',
    potentialAction: {
      '@type': 'SearchAction',
      target: `${siteUrl}/programs?q={search_term_string}`,
      'query-input': 'required name=search_term_string'
    }
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'What is NexGen Council?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'NexGen Council (NexGen Women Empowerment & Youth Leadership Council) is a civil society leadership organization empowering women and youth through structured mentorship, the 30-Day Leadership Series, civic innovation fellowships, and community outreach.'
        }
      },
      {
        '@type': 'Question',
        name: 'How can I join or volunteer with NexGen Council?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `You can apply online through the official Volunteer Registration portal at ${siteUrl}/volunteer to join leadership cohorts, community drives, and mentorship programs.`
        }
      },
      {
        '@type': 'Question',
        name: 'What programs does NexGen Women Empowerment & Youth Leadership Council offer?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `NexGen Council runs the 30-Day Leadership Development Series, Women in Tech and entrepreneurship workshops, youth civic policy symposiums, and regional community leadership initiatives listed at ${siteUrl}/programs.`
        }
      }
    ]
  };

  // Helper for BreadcrumbList schema
  const createBreadcrumbs = (crumbs: { name: string; url: string }[]) => ({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: c.name,
      item: c.url
    }))
  });

  const dedupeImages = (entries: NoscriptImageEntry[]): NoscriptImageEntry[] => {
    const seen = new Set<string>();
    const out: NoscriptImageEntry[] = [];
    for (const entry of entries) {
      const resolved = resolvePublicImageUrl(entry.url, siteUrl, { allowDataUrl: false });
      if (!resolved || seen.has(resolved)) continue;
      seen.add(resolved);
      out.push({
        url: resolved,
        alt: entry.alt,
        title: entry.title || entry.alt
      });
    }
    return out;
  };

  // Handle Home
  if (cleanPath === '/' || cleanPath === '/home') {
    const homeImages = dedupeImages([
      {
        url: '/banner.png',
        alt: 'NexGen Women Empowerment & Youth Leadership Council Official Hero Banner',
        title: 'NexGen Council Official Banner'
      },
      {
        url: '/logo.png',
        alt: 'NexGen Women Empowerment & Youth Leadership Council Official Crest Logo',
        title: 'NexGen Council Official Logo'
      }
    ]);

    const homePageSchema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${siteUrl}/#webpage`,
      url: `${siteUrl}/`,
      name: 'NexGen Council — Women Empowerment & Youth Leadership',
      description: defaultDescription,
      inLanguage: 'en',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/#organization` },
      primaryImageOfPage: buildImageObjectSchema({
        url: `${siteUrl}/banner.png`,
        alt: 'NexGen Women Empowerment & Youth Leadership Council Official Banner',
        caption: defaultDescription,
        pageUrl: `${siteUrl}/`,
        orgName,
        representativeOfPage: true
      }),
      associatedMedia: homeImages.map((img, idx) =>
        buildImageObjectSchema({
          url: img.url,
          alt: img.alt,
          name: img.title,
          caption: img.alt,
          pageUrl: `${siteUrl}/`,
          orgName,
          representativeOfPage: idx === 0
        })
      )
    };

    return {
      title: 'NexGen Council — Women Empowerment & Youth Leadership',
      description:
        'NexGen Council (NexGen Women Empowerment & Youth Leadership Council) empowers women and youth leaders through mentorship, fellowships, events, and civic action.',
      canonicalUrl: `${siteUrl}/`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'NexGen Women Empowerment & Youth Leadership Council Official Banner',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen official website',
        'women empowerment NGO Pakistan',
        'youth mentorship program'
      ],
      noscriptImages: homeImages,
      jsonLd: [websiteSchema, orgSchema, homePageSchema, faqSchema]
    };
  }

  // Handle About
  if (cleanPath === '/about' || cleanPath === '/about-us') {
    const aboutTitle = `About NexGen Council | Women Empowerment & Youth Leadership`;
    const aboutDesc =
      'Discover NexGen Council—our mission, charter, 30-Day Leadership Series, and governance empowering women and youth civic leaders across Pakistan and beyond.';
    const aboutPageSchema = {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      '@id': `${siteUrl}/about#webpage`,
      url: `${siteUrl}/about`,
      name: aboutTitle,
      description: aboutDesc,
      inLanguage: 'en',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/#organization` },
      mainEntity: { '@id': `${siteUrl}/#organization` }
    };
    const aboutFaqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What is NexGen Council (NexGen Women Empowerment & Youth Leadership Council)?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'NexGen Council is an independent civil society leadership council founded in 2021 to advance women empowerment, youth civic participation, and structured leadership mentorship across Pakistan and international chapters.'
          }
        },
        {
          '@type': 'Question',
          name: 'What is the 30-Day Leadership Series offered by NexGen Council?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'The 30-Day Leadership Development Series is NexGen Council’s flagship intensive fellowship covering public policy, ethical governance, communication strategy, entrepreneurship, and community project execution.'
          }
        },
        {
          '@type': 'Question',
          name: 'How can women and youth volunteer or join NexGen Council programs?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: `Aspiring fellows, volunteers, and community organizers can apply online through the Volunteer Registration portal at ${siteUrl}/volunteer and track their review status at ${siteUrl}/track.`
          }
        },
        {
          '@type': 'Question',
          name: 'How can educational institutions or organizations partner with NexGen Council?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: `Universities, NGOs, and civic partners can connect with the NexGen Council central secretariat via ${siteUrl}/contact for co-hosted symposiums, mentorship cohorts, and youth leadership sponsorships.`
          }
        }
      ]
    };

    return {
      title: aboutTitle,
      description: aboutDesc,
      canonicalUrl: `${siteUrl}/about`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'About NexGen Women Empowerment & Youth Leadership Council',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'about NexGen',
        'about NexGen Council',
        'NexGen mission and vision',
        'NexGen institutional charter',
        'women leadership NGO Pakistan',
        'youth leadership academy Pakistan',
        'Minahil Imran Awan NexGen'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        aboutPageSchema,
        aboutFaqSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'About NexGen Council', url: `${siteUrl}/about` }
        ])
      ]
    };
  }

  // Handle Programs Listing
  if (cleanPath === '/programs') {
    const programsCollectionSchema = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${siteUrl}/programs#webpage`,
      url: `${siteUrl}/programs`,
      name: `Leadership Programs & Cohorts | ${shortBrand}`,
      description:
        'Explore NexGen Council training cohorts, 30-Day Leadership Development Series, Women in Tech fellowships, and grassroots community entrepreneurship programs.'
    };

    return {
      title: `Leadership Programs & Cohorts | ${shortBrand}`,
      description:
        'Explore NexGen Council training cohorts, 30-Day Leadership Development Series, Women in Tech fellowships, and grassroots community entrepreneurship programs.',
      canonicalUrl: `${siteUrl}/programs`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: `Leadership Programs & Cohorts | ${shortBrand}`,
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NexGen programs', '30-Day Leadership Series', 'women in tech fellowship'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        programsCollectionSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Programs & Activities', url: `${siteUrl}/programs` }
        ])
      ]
    };
  }

  // Handle Dynamic Program Detail (/programs/:slug or /programs/:slug/form)
  if (cleanPath.startsWith('/programs/')) {
    let rawProgramSeg = rawCleanPath.slice('/programs/'.length);
    const isDirectProgramForm = /\/(form|register)$/i.test(rawProgramSeg);
    if (isDirectProgramForm) {
      rawProgramSeg = rawProgramSeg.replace(/\/(form|register)$/i, '');
    }
    const slug = safeDecodeSlug(rawProgramSeg);
    const program = db.getProgramBySlug(slug);

    if (program && program.status === 'Published') {
      const progSlug = program.slug || program.id;
      const plainProgShort = stripRichTextToPlain(program.shortDescription);
      const plainProgFull = stripRichTextToPlain(program.fullDescription);
      const rawProgImg = (program.coverImage || '').trim();
      const progImage = rawProgImg
        ? resolvePublicImageUrl(rawProgImg, siteUrl, { allowDataUrl: false }) || ''
        : '';
      const hasProgImage = Boolean(progImage);
      const progAlt = buildAutoImageAlt({
        type: 'program',
        customAlt: program.imageAlt,
        title: program.title,
        category: program.category
      });
      const progCaption = buildAutoImageCaption({
        type: 'program',
        customAlt: program.imageAlt,
        title: program.title,
        category: program.category,
        summary: plainProgShort
      });
      const courseSchema: Record<string, any> = {
        '@context': 'https://schema.org',
        '@type': 'Course',
        name: program.title,
        description: plainProgShort || plainProgFull,
        provider: {
          '@type': 'Organization',
          name: orgName,
          sameAs: siteUrl
        },
        ...(hasProgImage
          ? {
              image: buildImageObjectSchema({
                url: progImage,
                alt: progAlt,
                name: program.title,
                caption: progCaption,
                pageUrl: `${siteUrl}/programs/${progSlug}`,
                orgName,
                representativeOfPage: true
              })
            }
          : {}),
        hasCourseInstance: {
          '@type': 'CourseInstance',
          courseMode: 'Blended',
          startDate: program.startDate,
          endDate: program.endDate
        }
      };

      return {
        title: isDirectProgramForm
          ? `Apply: ${program.title} | ${shortBrand}`
          : `${program.title} | ${shortBrand}`,
        description: plainProgShort || plainProgFull.slice(0, 160),
        canonicalUrl: `${siteUrl}/programs/${progSlug}${isDirectProgramForm ? '/form' : ''}`,
        ogType: 'website',
        ogImage: progImage,
        ogImageAlt: hasProgImage ? progAlt : '',
        keywords: [...CORE_NEXGEN_KEYWORDS, program.title, program.category, 'NexGen leadership cohort'],
        noscriptImages: hasProgImage ? [{ url: progImage, alt: progAlt, title: program.title }] : [],
        jsonLd: [
          orgSchema,
          courseSchema,
          createBreadcrumbs([
            { name: 'Home', url: `${siteUrl}/` },
            { name: 'Programs', url: `${siteUrl}/programs` },
            { name: program.title, url: `${siteUrl}/programs/${progSlug}` }
          ])
        ]
      };
    }
  }

  // Handle Events Listing
  if (cleanPath === '/events' || cleanPath === '/upcoming-events') {
    const eventsCollectionSchema = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${siteUrl}/events#webpage`,
      url: `${siteUrl}/events`,
      name: `Events & Leadership Summits | ${shortBrand}`,
      description:
        'Attend upcoming youth leadership summits, policy symposiums, community outreach workshops, and networking conferences hosted by NexGen Council.'
    };

    return {
      title: `Events & Leadership Summits | ${shortBrand}`,
      description:
        'Attend upcoming youth leadership summits, policy symposiums, community outreach workshops, and networking conferences hosted by NexGen Council.',
      canonicalUrl: `${siteUrl}/events`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'NexGen Council Youth Leadership Summits & Community Events',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NexGen events', 'youth leadership summit', 'women empowerment conference'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        eventsCollectionSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Events & Conferences', url: `${siteUrl}/events` }
        ])
      ]
    };
  }

  // Handle Dynamic Event Detail (/events/:slug or /events/:slug/form)
  if (cleanPath.startsWith('/events/')) {
    let rawEventSeg = rawCleanPath.slice('/events/'.length);
    const isDirectEventForm = /\/(form|register)$/i.test(rawEventSeg);
    if (isDirectEventForm) {
      rawEventSeg = rawEventSeg.replace(/\/(form|register)$/i, '');
    }
    const slug = safeDecodeSlug(rawEventSeg);
    const event = db.getEventBySlug(slug);

    if (event && event.status !== 'Draft') {
      const rawImg = (event.coverImage || event.image || '').trim();
      const eventImage = rawImg
        ? resolvePublicImageUrl(rawImg, siteUrl, { allowDataUrl: false }) || ''
        : '';
      const hasEventImage = Boolean(eventImage);
      const eventAlt = buildAutoImageAlt({
        type: 'event',
        customAlt: event.imageAlt,
        title: event.title,
        category: event.category,
        location: event.location
      });
      const eventSlug = event.slug || event.id;
      const eventUrl = `${siteUrl}/events/${eventSlug}`;
      const eventCap = Number(event.capacity || 0);
      const eventReg = Number(event.registeredCount || 0);
      const eventIsFull = eventCap > 0 && eventReg >= eventCap;
      const offerAvailability =
        event.status === 'Past' || (eventIsFull && !event.waitlistEnabled)
          ? 'https://schema.org/SoldOut'
          : 'https://schema.org/InStock';
      const isIsoDate = /^\d{4}-\d{2}-\d{2}/.test((event.date || '').trim());
      const schemaEventDate = isIsoDate
        ? event.date
        : (event.createdAt || new Date().toISOString()).split('T')[0];
      const offerValidFrom =
        (event.createdAt || (isIsoDate ? event.date : '') || '').split('T')[0] || undefined;

      const plainEventDescription = stripRichTextToPlain(event.description);
      const eventSchema: Record<string, any> = {
        '@context': 'https://schema.org',
        '@type': 'Event',
        name: event.title,
        description: plainEventDescription || `${event.title} organized by ${shortBrand}.`,
        startDate: schemaEventDate,
        endDate: schemaEventDate,
        eventStatus: 'https://schema.org/EventScheduled',
        eventAttendanceMode: event.isVirtual
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
        maximumAttendeeCapacity: eventCap > 0 ? eventCap : undefined,
        location: event.isVirtual
          ? {
              '@type': 'VirtualLocation',
              name: event.location || 'Online',
              url: eventUrl
            }
          : {
              '@type': 'Place',
              name: event.location,
              address: {
                '@type': 'PostalAddress',
                addressLocality: event.location
              }
            },
        ...(hasEventImage
          ? {
              image: [
                buildImageObjectSchema({
                  url: eventImage,
                  alt: eventAlt,
                  name: event.title,
                  caption: eventAlt,
                  pageUrl: eventUrl,
                  orgName,
                  representativeOfPage: true
                })
              ]
            }
          : {}),
        performer: {
          '@type': 'PerformingGroup',
          name: shortBrand
        },
        offers: {
          '@type': 'Offer',
          url: eventUrl,
          price: '0',
          priceCurrency: 'PKR',
          availability: offerAvailability,
          ...(offerValidFrom ? { validFrom: offerValidFrom } : {})
        },
        organizer: {
          '@type': 'NGO',
          name: shortBrand,
          url: siteUrl
        }
      };

      return {
        title: isDirectEventForm
          ? `Register: ${event.title} | ${shortBrand}`
          : `${event.title} | ${shortBrand}`,
        description: (plainEventDescription || `${event.title} organized by ${shortBrand} in ${event.location}.`).slice(0, 160),
        canonicalUrl: `${siteUrl}/events/${eventSlug}${isDirectEventForm ? '/form' : ''}`,
        ogType: 'website',
        ogImage: eventImage,
        ogImageAlt: hasEventImage ? eventAlt : '',
        keywords: [...CORE_NEXGEN_KEYWORDS, event.title, event.category, event.location],
        noscriptImages: hasEventImage ? [{ url: eventImage, alt: eventAlt, title: event.title }] : [],
        jsonLd: [
          orgSchema,
          eventSchema,
          createBreadcrumbs([
            { name: 'Home', url: `${siteUrl}/` },
            { name: 'Events', url: `${siteUrl}/events` },
            { name: event.title, url: `${siteUrl}/events/${eventSlug}` }
          ])
        ]
      };
    }
  }

  // Handle News Listing
  if (cleanPath === '/news' || cleanPath === '/news-and-updates') {
    const newsListingTitle = (settings.newsSeoTitle || '').trim() || `News & Dispatches | ${shortBrand}`;
    const newsListingDesc =
      (settings.newsSeoDescription || '').trim() ||
      'Stay informed with the latest dispatches, policy research, changemaker spotlights, and official announcements from NexGen Council.';
    const customNewsKeywords = Array.isArray(settings.newsSeoKeywords) ? settings.newsSeoKeywords : [];

    const newsCollectionSchema = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${siteUrl}/news#webpage`,
      url: `${siteUrl}/news`,
      name: newsListingTitle,
      description: newsListingDesc
    };

    return {
      title: newsListingTitle,
      description: newsListingDesc,
      canonicalUrl: `${siteUrl}/news`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: newsListingTitle,
      keywords: [
        ...customNewsKeywords,
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen news',
        'NexGen announcements',
        'youth policy updates'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        newsCollectionSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'News & Updates', url: `${siteUrl}/news` }
        ])
      ]
    };
  }

  // Handle Dynamic News Article (/news/:slug)
  if (cleanPath.startsWith('/news/')) {
    const slug = safeDecodeSlug(rawCleanPath.slice('/news/'.length));
    const article = db.getNewsBySlug(slug);

    if (article && article.status === 'Published') {
      const articleSlug = article.slug || article.id;
      const rawCover = (article.coverImage || '').trim();
      const resolvedCover = rawCover
        ? resolvePublicImageUrl(rawCover, siteUrl, { allowDataUrl: false }) || ''
        : '';
      const hasCoverImage = Boolean(resolvedCover);
      const articleImageAlt = hasCoverImage
        ? buildAutoImageAlt({
            type: 'news',
            customAlt: article.imageAlt,
            title: article.title,
            category: article.category
          })
        : '';
      const articleSeoTitle = (article.seoTitle || '').trim() || `${article.title} | ${shortBrand}`;
      const articleSeoDesc = ((article.seoDescription || '').trim() || article.summary || '').slice(0, 160);
      const articleCustomKeywords = Array.isArray(article.seoKeywords) ? article.seoKeywords : [];
      const articleTags = Array.isArray(article.tags) ? article.tags : [];
      const resolvedCanonical = (
        article.canonicalUrl && article.canonicalUrl.trim()
          ? article.canonicalUrl.startsWith('http')
            ? article.canonicalUrl.trim()
            : `${siteUrl}${article.canonicalUrl.startsWith('/') ? '' : '/'}${article.canonicalUrl.trim()}`
          : `${siteUrl}/news/${articleSlug}`
      ).replace(/^https?:\/\/www\.nexgencouncil\.bond/i, 'https://nexgencouncil.bond');

      const mergedArticleKeywords = Array.from(
        new Set([
          ...articleCustomKeywords,
          ...articleTags,
          article.category,
          article.author,
          ...CORE_NEXGEN_KEYWORDS
        ].filter(Boolean))
      );

      const articlePrimaryImageObject = hasCoverImage
        ? {
            '@context': 'https://schema.org',
            ...buildImageObjectSchema({
              url: resolvedCover,
              alt: articleImageAlt,
              name: article.title,
              caption: articleSeoDesc || articleImageAlt,
              pageUrl: resolvedCanonical,
              orgName,
              representativeOfPage: true
            })
          }
        : null;

      const articleSchema: Record<string, any> = {
        '@context': 'https://schema.org',
        '@type': 'NewsArticle',
        headline: article.title,
        description: articleSeoDesc,
        ...(hasCoverImage
          ? {
              image: [
                buildImageObjectSchema({
                  url: resolvedCover,
                  alt: articleImageAlt,
                  name: article.title,
                  caption: articleSeoDesc || articleImageAlt,
                  pageUrl: resolvedCanonical,
                  orgName,
                  representativeOfPage: true
                })
              ]
            }
          : {}),
        datePublished: article.publishedAt,
        dateModified: article.publishedAt,
        articleSection: article.category,
        keywords: mergedArticleKeywords.join(', '),
        mainEntityOfPage: resolvedCanonical,
        author: {
          '@type': 'Person',
          name: article.author || 'Council Editorial Board'
        },
        publisher: {
          '@type': 'Organization',
          name: orgName,
          logo: buildImageObjectSchema({
            url: `${siteUrl}/logo.png`,
            alt: `${orgName} Logo`,
            pageUrl: resolvedCanonical,
            orgName
          })
        }
      };

      return {
        title: articleSeoTitle,
        description: articleSeoDesc,
        canonicalUrl: resolvedCanonical,
        ogType: 'article',
        ogImage: resolvedCover,
        ogImageAlt: articleImageAlt,
        keywords: mergedArticleKeywords,
        publishedTime: article.publishedAt,
        modifiedTime: article.publishedAt,
        author: article.author,
        noscriptImages: hasCoverImage ? [{ url: resolvedCover, alt: articleImageAlt, title: article.title }] : [],
        jsonLd: [
          orgSchema,
          articleSchema,
          ...(articlePrimaryImageObject ? [articlePrimaryImageObject] : []),
          createBreadcrumbs([
            { name: 'Home', url: `${siteUrl}/` },
            { name: 'News', url: `${siteUrl}/news` },
            { name: article.title, url: resolvedCanonical }
          ])
        ]
      };
    }
  }

  // Handle Volunteer
  if (cleanPath === '/volunteer' || cleanPath === '/volunteer-with-us' || cleanPath === '/volunteer-apply') {
    return {
      title: `Volunteer With NexGen | ${shortBrand}`,
      description:
        'Become a volunteer changemaker with NexGen Council. Apply today to lead grassroots educational workshops, mentor youth, and advocate for women empowerment.',
      canonicalUrl: `${siteUrl}/volunteer`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'Volunteer With NexGen Women Empowerment & Youth Leadership Council',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'join NexGen Council', 'NexGen volunteer registration', 'youth volunteer Pakistan'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Volunteer With Us', url: `${siteUrl}/volunteer` }
        ])
      ]
    };
  }

  // Handle Designation & Leadership Application
  if (cleanPath === '/apply' || cleanPath === '/apply-designation' || cleanPath === '/designation-apply') {
    return {
      title: `Apply for Leadership & Designation | ${shortBrand}`,
      description:
        'Apply for City-Wise Leadership (City President, Vice President, City Manager) or Core Organizational Designations at NexGen Women Empowerment & Youth Leadership Council.',
      canonicalUrl: `${siteUrl}/apply`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'Leadership & Designation Application — NexGen Women & Youth Leadership Council',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen designation application',
        'City President NexGen',
        'youth leadership roles Pakistan',
        'NexGen Council apply'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Apply for Designation', url: `${siteUrl}/apply` }
        ])
      ]
    };
  }

  // Handle Membership Application
  if (cleanPath === '/membership' || cleanPath === '/membership-apply' || cleanPath === '/join-membership') {
    if (settings.membershipPortalEnabled === false) {
      return {
        title: `Page Not Found | ${shortBrand}`,
        description: 'This page is currently unavailable.',
        canonicalUrl: `${siteUrl}/404`,
        ogType: 'website',
        ogImage: '',
        noindex: true,
        robotsContent: 'noindex, nofollow, noimageindex',
        noscriptImages: [],
        jsonLd: []
      };
    }
    return {
      title: `Apply for Council Membership | ${shortBrand}`,
      description:
        'Apply for official membership with NexGen Women Empowerment & Youth Leadership Council. Choose your membership tier, committee wing, and leadership track.',
      canonicalUrl: `${siteUrl}/membership`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'Official Membership Application — NexGen Women Empowerment & Youth Leadership Council',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen membership',
        'NexGen Council membership application',
        'youth leadership membership Pakistan',
        'women empowerment council member'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Membership Application', url: `${siteUrl}/membership` }
        ])
      ]
    };
  }

  // Handle Track Application (Utility lookup page — strictly isolated from images & marked noindex, follow, noimageindex)
  if (cleanPath === '/track' || cleanPath === '/track-application') {
    return {
      title: `Track Application Status | ${shortBrand}`,
      description:
        'Check the real-time review status of your NexGen Council volunteer enrollment or fellowship application using your application reference code.',
      canonicalUrl: `${siteUrl}/track`,
      ogType: 'website',
      ogImage: '',
      ogImageAlt: '',
      noindex: true,
      robotsContent: 'noindex, follow, noimageindex',
      keywords: ['NexGen application status', 'track volunteer application'],
      noscriptImages: [],
      jsonLd: []
    };
  }

  // Handle Leadership / Team (canonicalized cleanly to /team)
  if (cleanPath === '/team' || cleanPath === '/leadership') {
    const resolvedTeamUrl = `${siteUrl}/team`;
    const activeTeam = typeof db.getTeam === 'function' ? db.getTeam(true) : [];
    const teamWithPortraits = activeTeam.filter(m =>
      Boolean(resolvePublicImageUrl(m.image, siteUrl, { allowDataUrl: false }))
    );
    const teamImages = dedupeImages(
      teamWithPortraits.map(m => ({
        url: m.image,
        alt: buildAutoImageAlt({
          type: 'team',
          customAlt: m.imageAlt,
          name: m.name,
          role: m.position,
          department: m.department
        }),
        title: `${m.name} — ${m.position}`
      }))
    );

    const leadMember = teamWithPortraits[0];
    const leadPortraitUrl = leadMember
      ? resolvePublicImageUrl(leadMember.image, siteUrl, { allowDataUrl: false }) || ''
      : '';
    const leadPortraitAlt = leadMember
      ? buildAutoImageAlt({
          type: 'team',
          customAlt: leadMember.imageAlt,
          name: leadMember.name,
          role: leadMember.position,
          department: leadMember.department
        })
      : 'NexGen Council Executive Leadership & Board';
    const leadPortraitName = leadMember
      ? `${leadMember.name} — ${leadMember.position}`
      : `Executive Leadership & Board | ${shortBrand}`;
    const leadPortraitCaption = leadMember
      ? buildAutoImageCaption({
          type: 'team',
          customAlt: leadMember.imageAlt,
          name: leadMember.name,
          role: leadMember.position,
          department: leadMember.department,
          caption: leadMember.bio
        })
      : leadPortraitAlt;

    const leadershipPrimaryImageObject = leadPortraitUrl
      ? {
          '@context': 'https://schema.org',
          ...buildImageObjectSchema({
            url: leadPortraitUrl,
            alt: leadPortraitAlt,
            name: leadPortraitName,
            caption: leadPortraitCaption,
            pageUrl: resolvedTeamUrl,
            orgName,
            representativeOfPage: true
          })
        }
      : null;

    const teamPageSchema: Record<string, any> = {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      '@id': `${resolvedTeamUrl}#webpage`,
      url: resolvedTeamUrl,
      name: `Executive Leadership & Board | ${shortBrand}`,
      description:
        'Meet the founder, board of directors, council executives, and program coordinators leading NexGen Women Empowerment & Youth Leadership Council.',
      ...(leadPortraitUrl
        ? {
            primaryImageOfPage: buildImageObjectSchema({
              url: leadPortraitUrl,
              alt: leadPortraitAlt,
              name: leadPortraitName,
              caption: leadPortraitCaption,
              pageUrl: resolvedTeamUrl,
              orgName,
              representativeOfPage: true
            })
          }
        : {}),
      mainEntity: activeTeam.map(m => {
        const portraitUrl = resolvePublicImageUrl(m.image, siteUrl, { allowDataUrl: false });
        const portraitAlt = buildAutoImageAlt({
          type: 'team',
          customAlt: m.imageAlt,
          name: m.name,
          role: m.position,
          department: m.department
        });
        return {
          '@type': 'Person',
          name: m.name,
          jobTitle: m.position,
          description: m.bio,
          worksFor: { '@id': `${siteUrl}/#organization` },
          ...(portraitUrl
            ? {
                image: buildImageObjectSchema({
                  url: portraitUrl,
                  alt: portraitAlt,
                  name: `${m.name} — ${m.position}`,
                  caption: m.bio || portraitAlt,
                  pageUrl: resolvedTeamUrl,
                  orgName
                })
              }
            : {})
        };
      }),
      associatedMedia: teamImages.map((img, idx) =>
        buildImageObjectSchema({
          url: img.url,
          alt: img.alt,
          name: img.title,
          caption: img.alt,
          pageUrl: resolvedTeamUrl,
          orgName,
          representativeOfPage: idx === 0
        })
      )
    };

    return {
      title: `Executive Leadership & Board | ${shortBrand}`,
      description:
        'Meet the founder, board of directors, council executives, and program coordinators leading NexGen Women Empowerment & Youth Leadership Council.',
      canonicalUrl: resolvedTeamUrl,
      ogType: 'website',
      ogImage: teamImages[0]?.url || defaultLogo,
      ogImageAlt: teamImages[0]?.alt || 'NexGen Council Executive Leadership & Board',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NexGen leadership', 'NexGen executive board', 'Minahil Imran Awan'],
      noscriptImages: teamImages,
      jsonLd: [
        orgSchema,
        teamPageSchema,
        ...(leadershipPrimaryImageObject ? [leadershipPrimaryImageObject] : []),
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Leadership & Executive Board', url: resolvedTeamUrl }
        ])
      ]
    };
  }

  // Handle Dynamic Gallery Item (/gallery/:slug)
  if (cleanPath.startsWith('/gallery/')) {
    const slug = safeDecodeSlug(rawCleanPath.slice('/gallery/'.length));
    const galleryItem = typeof db.getGalleryBySlug === 'function' ? db.getGalleryBySlug(slug) : null;

    if (galleryItem) {
      const itemSlug = galleryItem.slug || galleryItem.id;
      const rawImg = (galleryItem.imageUrl || '').trim();
      const resolvedImg = rawImg ? resolvePublicImageUrl(rawImg, siteUrl, { allowDataUrl: false }) || '' : '';
      const hasImg = Boolean(resolvedImg);
      const imgAlt = hasImg
        ? buildAutoImageAlt({
            type: 'gallery',
            customAlt: galleryItem.imageAlt,
            title: galleryItem.title,
            category: galleryItem.category,
            caption: galleryItem.caption
          })
        : '';
      const imgCaption = buildAutoImageCaption({
        type: 'gallery',
        customAlt: galleryItem.imageAlt,
        title: galleryItem.title,
        category: galleryItem.category,
        caption: galleryItem.caption
      });
      const itemTitle = (galleryItem.seoTitle || '').trim() || `${galleryItem.title} | Media Gallery | ${shortBrand}`;
      const itemDesc = (galleryItem.seoDescription || '').trim() || galleryItem.caption || `Photo highlight: ${galleryItem.title} (${galleryItem.category}) organized by ${shortBrand}.`;
      const resolvedCanonical = `${siteUrl}/gallery/${itemSlug}`;

      const imageObject = hasImg
        ? {
            '@context': 'https://schema.org',
            ...buildImageObjectSchema({
              url: resolvedImg,
              alt: imgAlt,
              name: galleryItem.title,
              caption: imgCaption,
              pageUrl: resolvedCanonical,
              orgName,
              representativeOfPage: true
            })
          }
        : null;

      return {
        title: itemTitle,
        description: itemDesc.slice(0, 160),
        canonicalUrl: resolvedCanonical,
        ogType: 'website',
        ogImage: resolvedImg,
        ogImageAlt: imgAlt,
        keywords: [...CORE_NEXGEN_KEYWORDS, galleryItem.title, galleryItem.category, 'NexGen gallery photo'],
        noscriptImages: hasImg ? [{ url: resolvedImg, alt: imgAlt, title: galleryItem.title }] : [],
        jsonLd: [
          orgSchema,
          ...(imageObject ? [imageObject] : []),
          createBreadcrumbs([
            { name: 'Home', url: `${siteUrl}/` },
            { name: 'Media Gallery', url: `${siteUrl}/gallery` },
            { name: galleryItem.title, url: resolvedCanonical }
          ])
        ]
      };
    }
  }

  // Handle Gallery
  if (cleanPath === '/gallery') {
    const galleryItems = typeof db.getGallery === 'function' ? db.getGallery() : [];
    const galleryImages = dedupeImages(
      galleryItems.map(item => ({
        url: item.imageUrl,
        alt: buildAutoImageAlt({
          type: 'gallery',
          customAlt: item.imageAlt,
          title: item.title,
          category: item.category,
          caption: item.caption
        }),
        title: item.title
      }))
    );

    const imageObjects = galleryItems
      .map(item => {
        const imgUrl = resolvePublicImageUrl(item.imageUrl, siteUrl, { allowDataUrl: false });
        if (!imgUrl) return null;
        const alt = buildAutoImageAlt({
          type: 'gallery',
          customAlt: item.imageAlt,
          title: item.title,
          category: item.category,
          caption: item.caption
        });
        const caption = buildAutoImageCaption({
          type: 'gallery',
          customAlt: item.imageAlt,
          title: item.title,
          category: item.category,
          caption: item.caption
        });
        return buildImageObjectSchema({
          url: imgUrl,
          alt,
          name: item.title,
          caption,
          pageUrl: `${siteUrl}/gallery`,
          orgName
        });
      })
      .filter(Boolean);

    const gallerySchema = {
      '@context': 'https://schema.org',
      '@type': 'ImageGallery',
      name: `Photo & Media Gallery | ${shortBrand}`,
      description: 'Official image gallery showcasing NexGen Council youth leadership summits, skill building workshops, and civic outreach initiatives.',
      url: `${siteUrl}/gallery`,
      image: imageObjects.length > 0 ? imageObjects : [`${siteUrl}/banner.png`]
    };

    const firstImage = galleryImages[0]?.url || defaultLogo;
    const firstAlt = galleryImages[0]?.alt || `Field Photos & Media Gallery | ${shortBrand}`;

    return {
      title: `Field Photos & Media Gallery | ${shortBrand}`,
      description:
        'Browse photo highlights and archival visual records from NexGen Council youth summits, community outreach drives, and leadership graduation ceremonies.',
      canonicalUrl: `${siteUrl}/gallery`,
      ogType: 'website',
      ogImage: firstImage,
      ogImageAlt: firstAlt,
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NexGen gallery', 'youth summit photos', 'women empowerment events gallery'],
      noscriptImages: galleryImages,
      jsonLd: [
        orgSchema,
        gallerySchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Media Gallery', url: `${siteUrl}/gallery` }
        ])
      ]
    };
  }

  // Handle Contact
  if (cleanPath === '/contact' || cleanPath === '/contact-us') {
    return {
      title: `Contact NexGen Secretariat | ${shortBrand}`,
      description:
        'Get in touch with the NexGen Council central secretariat for institutional partnerships, sponsorships, event speaking, and community inquiries.',
      canonicalUrl: `${siteUrl}/contact`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'Contact NexGen Women Empowerment & Youth Leadership Council Secretariat',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'contact NexGen Council', 'NexGen secretariat'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Contact Us', url: `${siteUrl}/contact` }
        ])
      ]
    };
  }

  // Handle Donate
  if (cleanPath === '/donate' || cleanPath === '/donation' || cleanPath === '/support-us') {
    const donatePoster = `${siteUrl}/assets/aistudio/2535e6a6-f29c-44fd-8f0c-05946ee38cac_8942ae05.jpg`;
    const donateQr = `${siteUrl}/assets/donation-qr-easypaisa.png`;
    const donateTitle = `Donate to NexGen Council | Support Youth & Communities`;
    const donateDesc =
      'Donate to NexGen Council for education, healthcare & community relief. Contribute easily via QR Till 992191268, Easypaisa, NayaPay, or JazzCash today.';

    const donateActionSchema = {
      '@context': 'https://schema.org',
      '@type': 'DonateAction',
      name: 'Donate to NexGen Council',
      description: donateDesc,
      recipient: {
        '@id': `${siteUrl}/#organization`
      },
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${siteUrl}/donate`,
        actionPlatform: [
          'http://schema.org/DesktopWebPlatform',
          'http://schema.org/MobileWebPlatform'
        ]
      }
    };

    const donatePageSchema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${siteUrl}/donate#webpage`,
      url: `${siteUrl}/donate`,
      name: donateTitle,
      description: donateDesc,
      inLanguage: 'en',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/#organization` },
      primaryImageOfPage: buildImageObjectSchema({
        url: donatePoster,
        alt: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
        caption: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
        width: 1199,
        height: 1312,
        pageUrl: `${siteUrl}/donate`,
        orgName,
        representativeOfPage: true
      }),
      potentialAction: donateActionSchema
    };

    const donateHowToSchema = {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: 'How to Donate to NexGen Council',
      description: 'Donate securely to NexGen Council via NayaPay QR (minahil2610@nayapay), Easypaisa Merchant QR Till 992191268, or mobile transfer.',
      image: donateQr,
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: 'Open Your Payment App',
          text: 'Open NayaPay, Easypaisa, JazzCash, or any Raast-enabled Pakistani banking app on your phone.'
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: 'Scan QR or Transfer Direct',
          text: 'Scan the official NayaPay QR code (minahil2610@nayapay), Easypaisa Merchant QR (Till Number 992191268), or transfer to Easypaisa (Momna Kokab, 03497100560) or NayaPay (Minahil Imran, minahil2610@nayapay).'
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'Confirm Your Contribution',
          text: 'Submit your Transaction ID (TID) and cause choice through the Donor Acknowledgment Desk on the donation page.'
        }
      ]
    };

    const donateImages = dedupeImages([
      {
        url: donatePoster,
        alt: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
        title: 'NexGen Council Official Donation Drive Poster'
      },
      {
        url: donateQr,
        alt: 'Scan to Donate Easypaisa Raast QR Code — NexGen Council Merchant Till 992191268',
        title: 'Easypaisa & Raast QR Merchant Till 992191268'
      },
      {
        url: '/assets/aistudio/WhatsApp_Image_2026-11-25_at_9.04.33_PM_ae4e7388.jpeg',
        alt: 'Official Easypaisa & Raast QR Payment Card — Merchant Till 992191268 for NexGen Council',
        title: 'Easypaisa Merchant Till 992191268 Payment Card'
      }
    ]);

    return {
      title: donateTitle,
      description: donateDesc,
      canonicalUrl: `${siteUrl}/donate`,
      ogType: 'website',
      ogImage: donatePoster,
      ogImageAlt: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'Donate NexGen Council',
        'NexGen Council Donation',
        'NexGen Donation Drive',
        'Charity Pakistan',
        'Donate Education Pakistan',
        'Healthcare Charity Pakistan',
        'Women Empowerment Donation Pakistan',
        'Easypaisa Donation Pakistan',
        'NayaPay JazzCash Donation',
        'Merchant Till 992191268',
        'Raast QR Charity Pakistan',
        'SpreadKindness',
        'TogetherForChange'
      ],
      noscriptImages: donateImages,
      jsonLd: [
        orgSchema,
        donatePageSchema,
        donateHowToSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Donate & Support', url: `${siteUrl}/donate` }
        ])
      ]
    };
  }

  // Handle Site-Wide Standalone FAQ (/faq, /faqs)
  if (cleanPath === '/faq' || cleanPath === '/faqs' || cleanPath === '/help') {
    const siteFaqTitle = 'NexGen Council FAQ | Membership, Programs & Donations';
    const siteFaqDesc =
      'Get official answers on NexGen Council volunteer registration, Member ID cards, 30-Day Leadership Series, events, partnerships & verified donations.';
    const faqWebPageSchema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${siteUrl}/faq#webpage`,
      url: `${siteUrl}/faq`,
      name: siteFaqTitle,
      description: siteFaqDesc,
      inLanguage: 'en',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/#organization` }
    };

    const liveFaqs = db.getFaqs(true);
    const fullFaqSchema = liveFaqs.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: liveFaqs.map(item => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.answer
            }
          }))
        }
      : null;

    return {
      title: siteFaqTitle,
      description: siteFaqDesc,
      canonicalUrl: `${siteUrl}/faq`,
      ogType: 'website',
      ogImage: defaultLogo,
      ogImageAlt: 'NexGen Council Official FAQ — Membership, Programs & Donations',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen Council FAQ',
        'NexGen Women Empowerment FAQ',
        'how to join NexGen Council',
        'NexGen volunteer registration',
        'NexGen Member ID card download',
        'track NexGen application',
        '30-Day Leadership Series FAQ',
        'NexGen Council donation accounts',
        'NexGen Pakistan Sialkot NGO',
        'youth leadership mentorship FAQ'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        faqWebPageSchema,
        ...(fullFaqSchema ? [fullFaqSchema] : []),
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Frequently Asked Questions', url: `${siteUrl}/faq` }
        ])
      ]
    };
  }

  // Handle Terms & Media Licensing Policy
  if (
    cleanPath === '/terms' ||
    cleanPath === '/terms-and-conditions' ||
    cleanPath === '/license' ||
    cleanPath === '/terms-of-service'
  ) {
    const termsTitle = `Terms of Service & Media Licensing Policy | ${orgName}`;
    const termsDesc =
      'Official terms of service, image licensing guidelines, and copyright policy for NexGen Women Empowerment & Youth Leadership Council assets, photos, and publications.';
    const termsUrl = `${siteUrl}/terms`;

    const termsWebPageSchema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${termsUrl}#webpage`,
      url: termsUrl,
      name: termsTitle,
      description: termsDesc,
      inLanguage: 'en',
      isPartOf: { '@id': `${siteUrl}/#website` },
      about: { '@id': `${siteUrl}/#organization` },
      license: `${termsUrl}#media-licensing`
    };

    return {
      title: termsTitle,
      description: termsDesc,
      canonicalUrl: termsUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Terms & Media Licensing Policy',
      keywords: [
        ...CORE_NEXGEN_KEYWORDS,
        'NexGen terms of service',
        'NexGen media license',
        'image copyright policy',
        'editorial usage terms',
        'licensable images metadata'
      ],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        termsWebPageSchema,
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Terms & Media Licensing', url: termsUrl }
        ])
      ]
    };
  }

  // Handle Privacy Policy
  if (cleanPath === '/privacy' || cleanPath === '/privacy-policy' || cleanPath === '/data-protection') {
    const privacyTitle = `Privacy Policy & Data Protection | ${orgName}`;
    const privacyDesc =
      'Official Privacy Policy detailing personal data collection, verification credentials, donor confidentiality, and member privacy protections at NexGen Council.';
    const privacyUrl = `${siteUrl}/privacy`;
    return {
      title: privacyTitle,
      description: privacyDesc,
      canonicalUrl: privacyUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Privacy Policy',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NexGen privacy policy', 'NGO data protection', 'donor privacy'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${privacyUrl}#webpage`,
          url: privacyUrl,
          name: privacyTitle,
          description: privacyDesc,
          inLanguage: 'en',
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#organization` }
        },
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Privacy Policy', url: privacyUrl }
        ])
      ]
    };
  }

  // Handle Safeguarding & Code of Conduct
  if (
    cleanPath === '/safeguarding' ||
    cleanPath === '/safeguarding-policy' ||
    cleanPath === '/code-of-conduct' ||
    cleanPath === '/protection-policy'
  ) {
    const safeTitle = `Safeguarding, Women & Youth Protection Policy | ${orgName}`;
    const safeDesc =
      'Zero-tolerance safeguarding charter, ethical code of conduct, online meeting protection, and confidential reporting pathways at NexGen Council.';
    const safeUrl = `${siteUrl}/safeguarding`;
    return {
      title: safeTitle,
      description: safeDesc,
      canonicalUrl: safeUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Safeguarding Policy',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NGO safeguarding policy', 'youth protection', 'women safety charter'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${safeUrl}#webpage`,
          url: safeUrl,
          name: safeTitle,
          description: safeDesc,
          inLanguage: 'en',
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#organization` }
        },
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Safeguarding Policy', url: safeUrl }
        ])
      ]
    };
  }

  // Handle Donation & Refund Policy
  if (
    cleanPath === '/donation-policy' ||
    cleanPath === '/refund-policy' ||
    cleanPath === '/donations-policy' ||
    cleanPath === '/payment-policy'
  ) {
    const donPolicyTitle = `Donation, Membership Fee & Refund Policy | ${orgName}`;
    const donPolicyDesc =
      'Transparent financial guidelines, verified payment channels, receipt verification, and 7-day refund policy for donations and membership fees at NexGen Council.';
    const donPolicyUrl = `${siteUrl}/donation-policy`;
    return {
      title: donPolicyTitle,
      description: donPolicyDesc,
      canonicalUrl: donPolicyUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Donation and Refund Policy',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'NGO donation policy', 'refund policy', 'verified payment channels'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${donPolicyUrl}#webpage`,
          url: donPolicyUrl,
          name: donPolicyTitle,
          description: donPolicyDesc,
          inLanguage: 'en',
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#organization` }
        },
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Donation & Refund Policy', url: donPolicyUrl }
        ])
      ]
    };
  }

  // Handle Cookie Policy
  if (cleanPath === '/cookies' || cleanPath === '/cookie-policy') {
    const cookieTitle = `Cookie & Browser Storage Policy | ${orgName}`;
    const cookieDesc =
      'Explanation of essential security cookies, local session preferences, and privacy-preserving analytics used on NexGen Council.';
    const cookieUrl = `${siteUrl}/cookies`;
    return {
      title: cookieTitle,
      description: cookieDesc,
      canonicalUrl: cookieUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Cookie Policy',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'cookie policy', 'browser storage'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${cookieUrl}#webpage`,
          url: cookieUrl,
          name: cookieTitle,
          description: cookieDesc,
          inLanguage: 'en',
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#organization` }
        },
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Cookie Policy', url: cookieUrl }
        ])
      ]
    };
  }

  // Handle Verification & Legal Disclaimer
  if (
    cleanPath === '/disclaimer' ||
    cleanPath === '/legal' ||
    cleanPath === '/legal-disclaimer' ||
    cleanPath === '/governance-notice'
  ) {
    const discTitle = `Verification Policy & Legal Disclaimer | ${orgName}`;
    const discDesc =
      'Official credential authenticity standards, non-partisan civil charter notice, and external links disclaimer for NexGen Council.';
    const discUrl = `${siteUrl}/disclaimer`;
    return {
      title: discTitle,
      description: discDesc,
      canonicalUrl: discUrl,
      ogType: 'website',
      ogImage: `${siteUrl}/banner.png`,
      ogImageAlt: 'NexGen Council Legal Disclaimer',
      keywords: [...CORE_NEXGEN_KEYWORDS, 'legal disclaimer', 'certificate verification policy', 'civil charter'],
      noscriptImages: [],
      jsonLd: [
        orgSchema,
        websiteSchema,
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${discUrl}#webpage`,
          url: discUrl,
          name: discTitle,
          description: discDesc,
          inLanguage: 'en',
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#organization` }
        },
        createBreadcrumbs([
          { name: 'Home', url: `${siteUrl}/` },
          { name: 'Verification & Disclaimer', url: discUrl }
        ])
      ]
    };
  }

  // Handle Meeting Room / Conferencing (/meeting/:slug, /room/:code) - STRICTLY PRIVATE / NOINDEX
  if (
    cleanPath.startsWith('/meeting/') ||
    cleanPath === '/meeting' ||
    cleanPath === '/meetings' ||
    cleanPath.startsWith('/room/') ||
    cleanPath === '/room' ||
    cleanPath.startsWith('/meet/') ||
    cleanPath === '/meet'
  ) {
    return {
      title: `Private Video Session | ${orgName}`,
      description: 'Private invite-only video conference session hosted on NexGen Council.',
      canonicalUrl: `${siteUrl}${cleanPath}`,
      ogType: 'website',
      ogImage: '',
      noindex: true,
      robotsContent: 'noindex, nofollow, noimageindex',
      noscriptImages: [],
      jsonLd: []
    };
  }

  // Handle Admin & Protected Routes (NOINDEX)
  if (
    cleanPath === '/admin' ||
    cleanPath.startsWith('/admin/') ||
    cleanPath === '/admin-login' ||
    cleanPath === '/login'
  ) {
    return {
      title: `Council Staff Portal | ${orgName}`,
      description: 'Secured administrative management portal for NexGen Council authorized personnel.',
      canonicalUrl: `${siteUrl}/admin`,
      ogType: 'website',
      ogImage: '',
      noindex: true,
      robotsContent: 'noindex, nofollow, noimageindex',
      noscriptImages: [],
      jsonLd: []
    };
  }

  // Fallback / 404
  return {
    title: `Page Not Found (404) | ${orgName}`,
    description: 'The requested page could not be located on the NexGen Council official portal.',
    canonicalUrl: `${siteUrl}${cleanPath}`,
    ogType: 'website',
    ogImage: '',
    noindex: true,
    robotsContent: 'noindex, nofollow, noimageindex',
    noscriptImages: [],
    jsonLd: []
  };
}

export function generateSitemapXml(siteUrl: string): string {
  const currentDate = new Date().toISOString().split('T')[0];
  const galleryItems = typeof db.getGallery === 'function' ? db.getGallery() : [];
  const teamMembers = typeof db.getTeam === 'function' ? db.getTeam(true) : [];
  const publishedPrograms = typeof db.getPrograms === 'function' ? db.getPrograms(true) : [];
  const visibleEvents = (typeof db.getEvents === 'function' ? db.getEvents() : []).filter(e => e.status !== 'Draft');
  const publishedNews = typeof db.getNews === 'function' ? db.getNews(true) : [];

  type SitemapImage = { url: string; title?: string; caption?: string };

  // Helper for image sitemap node (strictly excludes invalid/data URIs and deduplicates cleanly)
  const makeImageNodes = (images?: SitemapImage[]): string => {
    if (!images || images.length === 0) return '';
    const seen = new Set<string>();
    const chunks: string[] = [];

    for (const img of images) {
      const fullUrl = resolvePublicImageUrl(img.url, siteUrl, { allowDataUrl: false });
      if (!fullUrl || seen.has(fullUrl)) continue;
      seen.add(fullUrl);
      let node = `\n    <image:image>\n      <image:loc>${escapeXml(fullUrl)}</image:loc>`;
      if (img.title) node += `\n      <image:title>${escapeXml(img.title)}</image:title>`;
      if (img.caption) node += `\n      <image:caption>${escapeXml(img.caption)}</image:caption>`;
      node += `\n      <image:license>${escapeXml(siteUrl)}/terms#media-licensing</image:license>`;
      node += `\n    </image:image>`;
      chunks.push(node);
    }

    return chunks.join('');
  };

  // Static public routes with priorities and comprehensive images for Google Image Search
  const staticRoutes: Array<{
    url: string;
    priority: string;
    changefreq: string;
    lastmod: string;
    images?: SitemapImage[];
  }> = [
    {
      url: `${siteUrl}/`,
      priority: '1.0',
      changefreq: 'daily',
      lastmod: currentDate,
      images: [
        {
          url: '/logo.png',
          title: 'NexGen Council Official Logo',
          caption: 'Official crest and insignia of NexGen Women Empowerment & Youth Leadership Council'
        },
        {
          url: '/banner.png',
          title: 'NexGen Women Empowerment & Youth Leadership Banner',
          caption: 'Empowering Women. Inspiring Youth. Transforming Communities.'
        }
      ]
    },
    {
      url: `${siteUrl}/about`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/programs`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/events`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/news`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/volunteer`,
      priority: '0.9',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/apply`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    ...(typeof db.getSettings === 'function' && db.getSettings()?.membershipPortalEnabled === false
      ? []
      : [
          {
            url: `${siteUrl}/membership`,
            priority: '0.9',
            changefreq: 'monthly',
            lastmod: currentDate
          }
        ]),
    {
      url: `${siteUrl}/team`,
      priority: '0.8',
      changefreq: 'monthly',
      lastmod: currentDate,
      images: teamMembers
        .filter(m => Boolean(resolvePublicImageUrl(m.image, siteUrl, { allowDataUrl: false })))
        .map(m => ({
          url: m.image,
          title: buildAutoImageAlt({ type: 'team', customAlt: m.imageAlt, name: m.name, role: m.position, department: m.department }),
          caption: buildAutoImageCaption({ type: 'team', customAlt: m.imageAlt, name: m.name, role: m.position, department: m.department, caption: m.bio })
        }))
    },
    {
      url: `${siteUrl}/contact`,
      priority: '0.8',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/donate`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate,
      images: [
        {
          url: '/assets/aistudio/2535e6a6-f29c-44fd-8f0c-05946ee38cac_8942ae05.jpg',
          title: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
          caption: 'Official NexGen Council donation appeal across Education, Healthcare, Community Support, and Women & Youth Empowerment'
        },
        {
          url: '/assets/donation-qr-easypaisa.png',
          title: 'Scan to Donate Easypaisa Raast QR Code — NexGen Council Merchant Till 992191268',
          caption: 'Official Easypaisa Digital Bank & Raast Merchant QR code for NexGen Council donations'
        },
        {
          url: '/assets/aistudio/WhatsApp_Image_2026-11-25_at_9.04.33_PM_ae4e7388.jpeg',
          title: 'Official Easypaisa & Raast QR Payment Card — Merchant Till 992191268',
          caption: 'Official Easypaisa & Raast merchant payment card for verified NexGen Council contributions'
        }
      ]
    },
    {
      url: `${siteUrl}/faq`,
      priority: '0.9',
      changefreq: 'weekly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/terms`,
      priority: '0.8',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/privacy`,
      priority: '0.7',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/safeguarding`,
      priority: '0.7',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/donation-policy`,
      priority: '0.7',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/cookies`,
      priority: '0.6',
      changefreq: 'monthly',
      lastmod: currentDate
    },
    {
      url: `${siteUrl}/disclaimer`,
      priority: '0.7',
      changefreq: 'monthly',
      lastmod: currentDate
    }
  ];

  const formatSitemapDate = (raw?: string): string => {
    const clean = (raw || '').trim();
    const match = clean.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    if (clean) {
      const parsed = new Date(clean);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString().split('T')[0];
      }
    }
    return currentDate;
  };

  // Dynamic Programs
  const dynamicPrograms = publishedPrograms.map(p => ({
    url: `${siteUrl}/programs/${encodeURIComponent(p.slug || p.id)}`,
    priority: '0.8',
    changefreq: 'weekly',
    lastmod: formatSitemapDate(p.createdAt),
    images: p.coverImage
      ? [
          {
            url: p.coverImage,
            title: buildAutoImageAlt({ type: 'program', customAlt: p.imageAlt, title: p.title, category: p.category }),
            caption: buildAutoImageCaption({ type: 'program', customAlt: p.imageAlt, title: p.title, category: p.category, summary: stripRichTextToPlain(p.shortDescription) })
          }
        ]
      : []
  }));

  // Dynamic Events
  const dynamicEvents = visibleEvents.map(e => {
    const rawImg = (e.coverImage || e.image || '').trim();
    return {
      url: `${siteUrl}/events/${encodeURIComponent(e.slug || e.id)}`,
      priority: '0.8',
      changefreq: 'weekly',
      lastmod: formatSitemapDate(e.createdAt || e.date),
      images: rawImg
        ? [
            {
              url: rawImg,
              title: buildAutoImageAlt({ type: 'event', customAlt: e.imageAlt, title: e.title, category: e.category, location: e.location }),
              caption: buildAutoImageCaption({ type: 'event', customAlt: e.imageAlt, title: e.title, category: e.category, location: e.location, summary: stripRichTextToPlain(e.description) })
            }
          ]
        : []
    };
  });

  // Dynamic News
  const dynamicNews = publishedNews.map(n => ({
    url: `${siteUrl}/news/${encodeURIComponent(n.slug || n.id)}`,
    priority: '0.8',
    changefreq: 'monthly',
    lastmod: formatSitemapDate(n.publishedAt),
    images: (n.coverImage || '').trim()
      ? [
          {
            url: n.coverImage || '',
            title: buildAutoImageAlt({ type: 'news', customAlt: n.imageAlt, title: n.title, category: n.category }),
            caption: buildAutoImageCaption({ type: 'news', customAlt: n.imageAlt, title: n.title, category: n.category, summary: n.summary })
          }
        ]
      : []
  }));

  // Dynamic Gallery
  const dynamicGallery = galleryItems.map(g => ({
    url: `${siteUrl}/gallery/${encodeURIComponent(g.slug || g.id)}`,
    priority: '0.8',
    changefreq: 'monthly',
    lastmod: formatSitemapDate(g.date),
    images: (g.imageUrl || '').trim()
      ? [
          {
            url: g.imageUrl,
            title: g.title,
            caption: g.caption || g.title
          }
        ]
      : []
  }));

  const allUrls = [...staticRoutes, ...dynamicPrograms, ...dynamicEvents, ...dynamicNews, ...dynamicGallery];

  const xmlEntries = allUrls
    .map(item => {
      const imgXml = makeImageNodes(item.images);
      return `  <url>
    <loc>${escapeXml(item.url)}</loc>
    <lastmod>${item.lastmod}</lastmod>
    <changefreq>${item.changefreq}</changefreq>
    <priority>${item.priority}</priority>${imgXml}
  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9
        http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd
        http://www.google.com/schemas/sitemap-image/1.1
        http://www.google.com/schemas/sitemap-image/1.1/sitemap-image.xsd">
${xmlEntries}
</urlset>`;
}

export function generateImageSitemapXml(siteUrl: string): string {
  const galleryItems = typeof db.getGallery === 'function' ? db.getGallery() : [];
  const teamMembers = typeof db.getTeam === 'function' ? db.getTeam(true) : [];
  const publishedPrograms = typeof db.getPrograms === 'function' ? db.getPrograms(true) : [];
  const visibleEvents = (typeof db.getEvents === 'function' ? db.getEvents() : []).filter(e => e.status !== 'Draft');
  const publishedNews = typeof db.getNews === 'function' ? db.getNews(true) : [];

  type SitemapImage = { url: string; title?: string; caption?: string };

  const makeImageNodes = (images?: SitemapImage[]): string => {
    if (!images || images.length === 0) return '';
    const seen = new Set<string>();
    const chunks: string[] = [];

    for (const img of images) {
      const fullUrl = resolvePublicImageUrl(img.url, siteUrl, { allowDataUrl: false });
      if (!fullUrl || seen.has(fullUrl)) continue;
      seen.add(fullUrl);
      let node = `\n    <image:image>\n      <image:loc>${escapeXml(fullUrl)}</image:loc>`;
      if (img.title) node += `\n      <image:title>${escapeXml(img.title)}</image:title>`;
      if (img.caption) node += `\n      <image:caption>${escapeXml(img.caption)}</image:caption>`;
      node += `\n      <image:license>${escapeXml(siteUrl)}/terms#media-licensing</image:license>`;
      node += `\n    </image:image>`;
      chunks.push(node);
    }

    return chunks.join('');
  };

  const entries: Array<{ url: string; images: SitemapImage[] }> = [
    {
      url: `${siteUrl}/`,
      images: [
        {
          url: '/logo.png',
          title: 'NexGen Council Official Logo',
          caption: 'Official crest and insignia of NexGen Women Empowerment & Youth Leadership Council'
        },
        {
          url: '/banner.png',
          title: 'NexGen Women Empowerment & Youth Leadership Banner',
          caption: 'Empowering Women. Inspiring Youth. Transforming Communities.'
        }
      ]
    },
    {
      url: `${siteUrl}/team`,
      images: teamMembers
        .filter(m => Boolean(resolvePublicImageUrl(m.image, siteUrl, { allowDataUrl: false })))
        .map(m => ({
          url: m.image,
          title: buildAutoImageAlt({ type: 'team', customAlt: m.imageAlt, name: m.name, role: m.position, department: m.department }),
          caption: buildAutoImageCaption({ type: 'team', customAlt: m.imageAlt, name: m.name, role: m.position, department: m.department, caption: m.bio })
        }))
    },
    ...galleryItems
      .filter(g => Boolean((g.imageUrl || '').trim()))
      .map(g => ({
        url: `${siteUrl}/gallery/${encodeURIComponent(g.slug || g.id)}`,
        images: [
          {
            url: g.imageUrl,
            title: g.title,
            caption: g.caption || g.title
          }
        ]
      })),
    {
      url: `${siteUrl}/donate`,
      images: [
        {
          url: '/assets/aistudio/2535e6a6-f29c-44fd-8f0c-05946ee38cac_8942ae05.jpg',
          title: 'NexGen Council Official Donation Drive — Your Donation Can Change Lives',
          caption: 'Official NexGen Council donation appeal across Education, Healthcare, Community Support, and Women & Youth Empowerment'
        },
        {
          url: '/assets/donation-qr-easypaisa.png',
          title: 'Scan to Donate Easypaisa Raast QR Code — NexGen Council Merchant Till 992191268',
          caption: 'Official Easypaisa Digital Bank & Raast Merchant QR code for NexGen Council donations'
        },
        {
          url: '/assets/aistudio/WhatsApp_Image_2026-11-25_at_9.04.33_PM_ae4e7388.jpeg',
          title: 'Official Easypaisa & Raast QR Payment Card — Merchant Till 992191268',
          caption: 'Official Easypaisa & Raast merchant payment card for verified NexGen Council contributions'
        }
      ]
    },
    ...publishedNews
      .filter(n => Boolean((n.coverImage || '').trim()))
      .map(n => ({
        url: `${siteUrl}/news/${encodeURIComponent(n.slug || n.id)}`,
        images: [
          {
            url: n.coverImage || '',
            title: buildAutoImageAlt({ type: 'news', customAlt: n.imageAlt, title: n.title, category: n.category }),
            caption: buildAutoImageCaption({ type: 'news', customAlt: n.imageAlt, title: n.title, category: n.category, summary: n.summary })
          }
        ]
      })),
    ...visibleEvents
      .filter(e => Boolean((e.coverImage || e.image || '').trim()))
      .map(e => ({
        url: `${siteUrl}/events/${encodeURIComponent(e.slug || e.id)}`,
        images: [
          {
            url: e.coverImage || e.image || '',
            title: buildAutoImageAlt({ type: 'event', customAlt: e.imageAlt, title: e.title, category: e.category, location: e.location }),
            caption: buildAutoImageCaption({ type: 'event', customAlt: e.imageAlt, title: e.title, category: e.category, location: e.location, summary: stripRichTextToPlain(e.description) })
          }
        ]
      })),
    ...publishedPrograms
      .filter(p => Boolean((p.coverImage || '').trim()))
      .map(p => ({
        url: `${siteUrl}/programs/${encodeURIComponent(p.slug || p.id)}`,
        images: [
          {
            url: p.coverImage,
            title: buildAutoImageAlt({ type: 'program', customAlt: p.imageAlt, title: p.title, category: p.category }),
            caption: buildAutoImageCaption({ type: 'program', customAlt: p.imageAlt, title: p.title, category: p.category, summary: stripRichTextToPlain(p.shortDescription) })
          }
        ]
      }))
  ];

  const xmlEntries = entries
    .map(entry => {
      const imgXml = makeImageNodes(entry.images);
      if (!imgXml) return '';
      return `  <url>\n    <loc>${escapeXml(entry.url)}</loc>${imgXml}\n  </url>`;
    })
    .filter(Boolean)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9
        http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd
        http://www.google.com/schemas/sitemap-image/1.1
        http://www.google.com/schemas/sitemap-image/1.1/sitemap-image.xsd">
${xmlEntries}
</urlset>`;
}

export function generateRobotsTxt(siteUrl: string): string {
  return `# Robots.txt for NexGen Council Official Website
# Optimized for Google, Google Image Search, Bing, and major search engine crawlers

User-agent: Googlebot-Image
Allow: /
Allow: /uploads/
Allow: /assets/
Allow: /*.jpg
Allow: /*.jpeg
Allow: /*.png
Allow: /*.webp
Allow: /*.svg
Allow: /*.gif
Disallow: /admin
Disallow: /admin/*
Disallow: /meeting
Disallow: /meeting/*
Disallow: /room
Disallow: /room/*
Disallow: /meet
Disallow: /meet/*
Disallow: /api/
Disallow: /data/

User-agent: *
Allow: /
Allow: /about
Allow: /programs
Allow: /programs/*
Allow: /events
Allow: /events/*
Allow: /news
Allow: /news/*
Allow: /volunteer
Allow: /membership
Allow: /gallery
Allow: /team
Allow: /contact
Allow: /donate
Allow: /faq
Allow: /terms
Allow: /privacy
Allow: /safeguarding
Allow: /donation-policy
Allow: /cookies
Allow: /disclaimer
Allow: /assets/
Allow: /uploads/
Allow: /*.jpg
Allow: /*.jpeg
Allow: /*.png
Allow: /*.webp
Allow: /*.svg
Allow: /*.gif

Allow: /api/settings
Allow: /api/programs
Allow: /api/programs/*
Allow: /api/events
Allow: /api/news
Allow: /api/team
Allow: /api/gallery
Allow: /api/faqs
Allow: /api/payments/public-config

# Disallow administrative portals, private meeting rooms, and protected API surfaces
Disallow: /admin
Disallow: /admin/*
Disallow: /admin-login
Disallow: /login
Disallow: /meeting
Disallow: /meeting/*
Disallow: /meetings
Disallow: /room
Disallow: /room/*
Disallow: /meet
Disallow: /meet/*
Disallow: /api/
Disallow: /data/

# Primary XML Sitemaps with Google Image Search Markup
Sitemap: ${siteUrl}/sitemap.xml
Sitemap: ${siteUrl}/image-sitemap.xml
`;
}

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, c => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function injectSeoIntoHtml(
  html: string,
  meta: RouteMetadata,
  siteUrl: string,
  googleVerification?: string,
  gaTrackingId?: string,
  _userAgent?: string
): string {
  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeCanonical = escapeHtml(meta.canonicalUrl);
  const hasOgImage = Boolean((meta.ogImage || '').trim()) && !meta.noindex;
  const safeOgImage = hasOgImage ? escapeHtml((meta.ogImage || '').trim()) : '';
  const safeOgImageAlt = hasOgImage ? escapeHtml((meta.ogImageAlt || '').trim() || meta.title) : '';
  const mergedKeywords = Array.from(
    new Set([...(meta.keywords || []), ...CORE_NEXGEN_KEYWORDS].map(k => k.trim()).filter(Boolean))
  );
  const safeKeywords = escapeHtml(mergedKeywords.join(', '));
  const resolvedRobots = (meta.robotsContent || '').trim()
    ? meta.robotsContent!.trim()
    : meta.noindex
      ? 'noindex, nofollow'
      : 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';

  // 1. Replace Title (handles single or multi-line title tags)
  let result = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);

  // 2. Build Injected Tags
  const tags: string[] = [
    `<meta name="theme-color" content="#1e1b4b" />`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta name="keywords" content="${safeKeywords}" />`,
    `<link rel="canonical" href="${safeCanonical}" />`,
    `<link rel="alternate" hreflang="en" href="${safeCanonical}" />`,
    `<link rel="alternate" hreflang="x-default" href="${safeCanonical}" />`,
    `<meta name="robots" content="${escapeHtml(resolvedRobots)}" />`,
    `<meta name="application-name" content="NexGen Council" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:site_name" content="NexGen Council" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:url" content="${safeCanonical}" />`,
    `<meta property="og:type" content="${meta.ogType}" />`,
    `<meta name="twitter:card" content="${hasOgImage ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`
  ];

  const isHomepage = meta.canonicalUrl === `${siteUrl}/`;
  const isSharedFallback =
    safeOgImage === `${siteUrl}/banner.png` || safeOgImage === `${siteUrl}/logo.png`;

  if (hasOgImage && safeOgImage) {
    if (isHomepage || !isSharedFallback) {
      tags.push(
        `<link rel="image_src" href="${safeOgImage}" />`,
        `<meta name="image" content="${safeOgImage}" />`,
        `<meta itemprop="image" content="${safeOgImage}" />`,
        `<meta name="thumbnail" content="${safeOgImage}" />`
      );
    }
    tags.push(
      `<meta property="og:image" content="${safeOgImage}" />`,
      `<meta property="og:image:secure_url" content="${safeOgImage}" />`,
      `<meta property="og:image:alt" content="${safeOgImageAlt}" />`,
      `<meta name="twitter:image" content="${safeOgImage}" />`,
      `<meta name="twitter:image:alt" content="${safeOgImageAlt}" />`
    );
  }

  if (meta.publishedTime) {
    tags.push(`<meta property="article:published_time" content="${escapeHtml(meta.publishedTime)}" />`);
  }
  if (meta.modifiedTime) {
    tags.push(`<meta property="article:modified_time" content="${escapeHtml(meta.modifiedTime)}" />`);
  }
  if (meta.author) {
    tags.push(`<meta name="author" content="${escapeHtml(meta.author)}" />`);
  }

  // Google Search Console Verification tag
  if (googleVerification && googleVerification.trim()) {
    tags.push(`<meta name="google-site-verification" content="${escapeHtml(googleVerification.trim())}" />`);
  }

  // Structured Data (JSON-LD) marked with data-ssr-jsonld="true" so client hydration replaces cleanly without duplicates
  if (meta.jsonLd && meta.jsonLd.length > 0) {
    meta.jsonLd.forEach(schema => {
      const safeJson = JSON.stringify(schema, null, 2)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
      tags.push(`<script type="application/ld+json" data-ssr-jsonld="true">\n${safeJson}\n</script>`);
    });
  }

  // Google Analytics (GA4) script if configured
  if (gaTrackingId && gaTrackingId.trim()) {
    const cleanId = escapeHtml(gaTrackingId.trim());
    tags.push(`
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${cleanId}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${cleanId}', { send_page_view: true });
</script>`);
  }

  const injectedTagsString = tags.join('\n    ');

  // Strip pre-existing static meta/link/json-ld tags to prevent duplicates or stale image associations
  result = result.replace(/<meta\b[^>]*name=["']?application-name["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?apple-mobile-web-app-title["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?theme-color["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?description["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?keywords["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?robots["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?image["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?thumbnail["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*itemprop=["']?image["']?[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*property=["']?og:[^>]*>/gi, '');
  result = result.replace(/<meta\b[^>]*name=["']?twitter:[^>]*>/gi, '');
  result = result.replace(/<link\b[^>]*rel=["']?canonical["']?[^>]*>/gi, '');
  result = result.replace(/<link\b[^>]*rel=["']?alternate["']?[^>]*hreflang=[^>]*>/gi, '');
  result = result.replace(/<link\b[^>]*rel=["']?manifest["']?[^>]*>/gi, '');
  result = result.replace(/<link\b[^>]*rel=["']?image_src["']?[^>]*>/gi, '');
  result = result.replace(/<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>[\s\S]*?<\/script>/gi, '');
  if (googleVerification && googleVerification.trim()) {
    result = result.replace(/<meta\b[^>]*name=["']?google-site-verification["']?[^>]*>/gi, '');
  }
  if (meta.author) {
    result = result.replace(/<meta\b[^>]*name=["']?author["']?[^>]*>/gi, '');
  }

  // Insert before </head>
  result = result.replace('</head>', `    ${injectedTagsString}\n  </head>`);

  // Embed sanitized public catalog bootstrap for instant client hydration & Googlebot WRS rendering (never on noindex utility routes)
  if (!meta.noindex) {
    try {
      const rawSettings = typeof db.getSettings === 'function' ? db.getSettings() : null;
      const safeSettings = rawSettings
        ? {
            ...rawSettings,
            volunteerWhatsappGroupLink: undefined,
            volunteerWhatsappGroupLinkMale: undefined,
            volunteerWhatsappGroupLinkFemale: undefined,
            membershipWhatsappGroupLink: undefined,
            membershipWhatsappGroupLinkMale: undefined,
            membershipWhatsappGroupLinkFemale: undefined,
            googleSiteVerification: undefined,
            googleAnalyticsId: undefined
          }
        : null;
      const bootstrapPayload = {
        settings: safeSettings,
        programs: typeof db.getPrograms === 'function' ? db.getPrograms(true) : [],
        events: (typeof db.getEvents === 'function' ? db.getEvents() : []).filter(e => e.status !== 'Draft'),
        news: typeof db.getNews === 'function' ? db.getNews(true) : [],
        team: typeof db.getTeam === 'function' ? db.getTeam(true) : [],
        gallery: typeof db.getGallery === 'function' ? db.getGallery() : [],
        faqs: typeof db.getFaqs === 'function' ? db.getFaqs(true) : []
      };
      const serialized = JSON.stringify(bootstrapPayload)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
      result = result.replace(
        '</head>',
        `    <script>window.__NEXGEN_PUBLIC_BOOTSTRAP__=${serialized};</script>\n  </head>`
      );
    } catch {
      // Fallback safely to client fetch if serialization fails
    }
  }

  // Always leave <div id="root"></div> clean for browser hydration and Lighthouse audits.
  // Provide semantic noscript fallback + image figures for Googlebot-Image & non-JS crawlers.
  if (result.includes('<div id="root"></div>')) {
    const cleanBase = escapeHtml(siteUrl.replace(/\/+$/, ''));
    const noscriptImageHtml = (meta.noscriptImages || [])
      .map(img => {
        const safeSrc = escapeHtml(img.url);
        const safeImgAlt = escapeHtml(img.alt);
        const safeImgTitle = escapeHtml(img.title || img.alt);
        return `<figure><img src="${safeSrc}" alt="${safeImgAlt}" title="${safeImgTitle}" loading="lazy" /><figcaption>${safeImgAlt}</figcaption></figure>`;
      })
      .join('');

    const noscriptMembershipLink =
      typeof db.getSettings === 'function' && db.getSettings()?.membershipPortalEnabled === false
        ? ''
        : ` <a href="${cleanBase}/membership">Membership</a> |`;
    const noscriptSemantic = !meta.noindex
      ? `\n    <noscript><main style="font-family:system-ui,sans-serif;max-width:960px;margin:0 auto;padding:24px;"><h1>${safeTitle}</h1><p>${safeDesc}</p><nav aria-label="NexGen Council Navigation"><a href="${cleanBase}/">Home</a> | <a href="${cleanBase}/about">About NexGen</a> | <a href="${cleanBase}/programs">Leadership Programs</a> | <a href="${cleanBase}/events">Events</a> | <a href="${cleanBase}/news">News</a> | <a href="${cleanBase}/team">Executive Leadership</a> | <a href="${cleanBase}/gallery">Gallery</a> | <a href="${cleanBase}/donate">Donate</a> | <a href="${cleanBase}/faq">FAQ</a> | <a href="${cleanBase}/volunteer">Volunteer</a> |${noscriptMembershipLink} <a href="${cleanBase}/contact">Contact</a></nav>${noscriptImageHtml ? `<section aria-label="Page Images">${noscriptImageHtml}</section>` : ''}</main></noscript>`
      : '';

    if (noscriptSemantic) {
      result = result.replace('<div id="root"></div>', `<div id="root"></div>${noscriptSemantic}`);
    }
  }

  return result;
}
