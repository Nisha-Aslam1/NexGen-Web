import { db } from './db.ts';
import { syncEntityImageFilename } from './mediaNaming.ts';
import { sanitizeRichHtmlServer, stripRichTextToPlain } from '../src/lib/richText.ts';
import type {
  DraftContentType,
  DraftRecord,
  DraftSummaryStats,
  EventItem,
  FaqItem,
  NewsItem,
  Program,
  TeamMember
} from '../src/types.ts';

export const DRAFT_CONTENT_TYPES: readonly DraftContentType[] = [
  'event',
  'news',
  'program',
  'team',
  'faq'
] as const;

export const DRAFT_TYPE_LABELS: Record<DraftContentType, string> = {
  event: 'Event',
  news: 'News & Announcement',
  program: 'Program',
  team: 'Team Profile',
  faq: 'FAQ Entry'
};

export interface DraftActor {
  userId: string;
  name: string;
  role: string;
}

export function normalizeRoleKey(role?: string): string {
  if (!role) return '';
  const s = role.toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'SUPERADMIN') return 'SUPER_ADMIN';
  if (s === 'EDITOR') return 'CONTENT_MANAGER';
  return s;
}

export function getAllowedDraftTypesForRole(role?: string): DraftContentType[] {
  const norm = normalizeRoleKey(role);
  if (norm === 'SUPER_ADMIN' || norm === 'ADMIN' || norm === 'CONTENT_MANAGER') {
    return ['event', 'news', 'program', 'team', 'faq'];
  }
  if (norm === 'COMMUNICATIONS_OFFICER') {
    return ['news', 'faq'];
  }
  if (norm === 'EVENT_COORDINATOR') {
    return ['event', 'program'];
  }
  return [];
}

export function canRoleManageDraftType(role: string | undefined, type: DraftContentType): boolean {
  return getAllowedDraftTypesForRole(role).includes(type);
}

export function isValidDraftType(raw: unknown): raw is DraftContentType {
  return typeof raw === 'string' && (DRAFT_CONTENT_TYPES as readonly string[]).includes(raw);
}

export function isValidRecordId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 120 && /^[a-zA-Z0-9_-]+$/.test(id.trim());
}

function slugifySafe(value: string, fallback = 'draft-item'): string {
  const cleaned = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || fallback;
}

function sanitizeImageRef(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 800);
  if (!trimmed) return '';
  if (trimmed.startsWith('uploads/')) return `/${trimmed}`;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  throw new Error('Image URL must be an uploaded asset path (/uploads/...) or an http/https URL.');
}

function sanitizeOptionalUrl(raw: unknown, maxLen = 400): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  throw new Error('URL must begin with /, #, http://, or https://.');
}

function pickKeys(src: unknown, keys: readonly string[]): Record<string, any> {
  const out: Record<string, any> = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  const obj = src as Record<string, any>;
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

function toIsoOrFallback(candidate?: string, fallback?: string): string {
  if (candidate && !Number.isNaN(new Date(candidate).getTime())) {
    return new Date(candidate).toISOString();
  }
  if (fallback && !Number.isNaN(new Date(fallback).getTime())) {
    return new Date(fallback).toISOString();
  }
  return new Date(0).toISOString();
}

function mapEventToDraftRecord(evt: EventItem): DraftRecord<EventItem> {
  const createdAt = toIsoOrFallback(evt.createdAt);
  const updatedAt = toIsoOrFallback(evt.updatedAt, evt.createdAt);
  const plainDesc = stripRichTextToPlain(evt.description || '');
  return {
    id: evt.id,
    type: 'event',
    typeLabel: DRAFT_TYPE_LABELS.event,
    title: evt.title,
    category: evt.category || 'General',
    slug: evt.slug,
    statusLabel: 'Draft',
    isArchived: false,
    summary: plainDesc.slice(0, 200) || `${evt.date || 'TBD'} · ${evt.location || 'TBD'}`,
    imageUrl: (evt.coverImage || evt.image || '').trim() || undefined,
    authorOrCreator: evt.createdByName || 'Council Admin',
    updatedByName: evt.updatedByName,
    createdAt,
    updatedAt,
    record: evt
  };
}

function mapNewsToDraftRecord(item: NewsItem): DraftRecord<NewsItem> {
  const createdAt = toIsoOrFallback(item.createdAt, item.publishedAt);
  const updatedAt = toIsoOrFallback(item.updatedAt, item.createdAt || item.publishedAt);
  const plainSummary = stripRichTextToPlain(item.summary || item.content || '');
  return {
    id: item.id,
    type: 'news',
    typeLabel: DRAFT_TYPE_LABELS.news,
    title: item.title,
    category: item.category || 'Announcement',
    slug: item.slug,
    statusLabel: 'Draft',
    isArchived: false,
    summary: plainSummary.slice(0, 200),
    imageUrl: (item.coverImage || '').trim() || undefined,
    authorOrCreator: item.createdByName || item.author || 'Editorial Board',
    updatedByName: item.updatedByName,
    createdAt,
    updatedAt,
    record: item
  };
}

function mapProgramToDraftRecord(prg: Program): DraftRecord<Program> {
  const createdAt = toIsoOrFallback(prg.createdAt);
  const updatedAt = toIsoOrFallback(prg.updatedAt, prg.createdAt);
  const plainSummary = stripRichTextToPlain(prg.shortDescription || prg.fullDescription || '');
  const isArchived = prg.status === 'Archived';
  return {
    id: prg.id,
    type: 'program',
    typeLabel: DRAFT_TYPE_LABELS.program,
    title: prg.title,
    category: prg.category || 'Leadership',
    slug: prg.slug,
    statusLabel: isArchived ? 'Archived' : 'Draft',
    isArchived,
    summary: plainSummary.slice(0, 200),
    imageUrl: (prg.coverImage || '').trim() || undefined,
    authorOrCreator: prg.createdByName || 'Council Admin',
    updatedByName: prg.updatedByName,
    createdAt,
    updatedAt,
    record: prg
  };
}

function mapTeamToDraftRecord(member: TeamMember): DraftRecord<TeamMember> {
  const createdAt = toIsoOrFallback(member.createdAt);
  const updatedAt = toIsoOrFallback(member.updatedAt, member.createdAt);
  return {
    id: member.id,
    type: 'team',
    typeLabel: DRAFT_TYPE_LABELS.team,
    title: member.name,
    category: member.department || 'Leadership',
    statusLabel: 'Inactive',
    isArchived: false,
    summary: `${member.position}${member.bio ? ` — ${member.bio.slice(0, 140)}` : ''}`,
    imageUrl: (member.image || '').trim() || undefined,
    authorOrCreator: member.createdByName || 'Council Admin',
    updatedByName: member.updatedByName,
    createdAt,
    updatedAt,
    record: member
  };
}

function mapFaqToDraftRecord(faq: FaqItem): DraftRecord<FaqItem> {
  const createdAt = toIsoOrFallback(faq.createdAt);
  const updatedAt = toIsoOrFallback(faq.updatedAt, faq.createdAt);
  return {
    id: faq.id,
    type: 'faq',
    typeLabel: DRAFT_TYPE_LABELS.faq,
    title: faq.question,
    category: faq.category || 'About NexGen Council',
    statusLabel: 'Hidden',
    isArchived: false,
    summary: faq.answer.slice(0, 200),
    authorOrCreator: faq.createdByName || 'Council Admin',
    updatedByName: faq.updatedByName,
    createdAt,
    updatedAt,
    record: faq
  };
}

function collectAllUnpublishedRecords(allowedTypes: DraftContentType[]): {
  drafts: DraftRecord[];
  archived: DraftRecord[];
} {
  const allowed = new Set(allowedTypes);
  const drafts: DraftRecord[] = [];
  const archived: DraftRecord[] = [];

  if (allowed.has('event')) {
    for (const evt of db.getEvents('All')) {
      if (evt.status === 'Draft') {
        drafts.push(mapEventToDraftRecord(evt));
      }
    }
  }

  if (allowed.has('news')) {
    for (const article of db.getNews(false)) {
      if (article.status === 'Draft') {
        drafts.push(mapNewsToDraftRecord(article));
      }
    }
  }

  if (allowed.has('program')) {
    for (const prg of db.getPrograms(false)) {
      if (prg.status === 'Draft') {
        drafts.push(mapProgramToDraftRecord(prg));
      } else if (prg.status === 'Archived') {
        archived.push(mapProgramToDraftRecord(prg));
      }
    }
  }

  if (allowed.has('team')) {
    for (const member of db.getTeam(false)) {
      if (member.active === false) {
        drafts.push(mapTeamToDraftRecord(member));
      }
    }
  }

  if (allowed.has('faq')) {
    for (const faq of db.getFaqs(false)) {
      if (faq.active === false) {
        drafts.push(mapFaqToDraftRecord(faq));
      }
    }
  }

  return { drafts, archived };
}

export interface DraftListQuery {
  tab?: string;
  type?: string;
  category?: string;
  search?: string;
  dateFilter?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

export function listAdminDrafts(role: string | undefined, query: DraftListQuery = {}) {
  const allowedTypes = getAllowedDraftTypesForRole(role);
  const { drafts, archived } = collectAllUnpublishedRecords(allowedTypes);

  const nowMs = Date.now();
  const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;
  const todayIsoDate = new Date(nowMs).toISOString().slice(0, 10);

  const stats: DraftSummaryStats = {
    totalDrafts: drafts.length,
    draftEvents: drafts.filter(d => d.type === 'event').length,
    draftNews: drafts.filter(d => d.type === 'news').length,
    draftPrograms: drafts.filter(d => d.type === 'program').length,
    otherDrafts: drafts.filter(d => d.type === 'team' || d.type === 'faq').length,
    draftTeam: drafts.filter(d => d.type === 'team').length,
    draftFaqs: drafts.filter(d => d.type === 'faq').length,
    archivedPrograms: archived.length,
    recentlyUpdated: drafts.filter(d => {
      const ts = new Date(d.updatedAt).getTime();
      return Number.isFinite(ts) && ts >= sevenDaysAgoMs;
    }).length,
    createdToday: drafts.filter(d => d.createdAt.slice(0, 10) === todayIsoDate).length
  };

  const tab = (query.tab || query.type || 'all').toLowerCase().trim();
  let pool: DraftRecord[] = tab === 'archived' ? [...archived] : [...drafts];

  if (tab === 'event' || tab === 'events') {
    pool = pool.filter(d => d.type === 'event');
  } else if (tab === 'news') {
    pool = pool.filter(d => d.type === 'news');
  } else if (tab === 'program' || tab === 'programs') {
    pool = pool.filter(d => d.type === 'program');
  } else if (tab === 'team') {
    pool = pool.filter(d => d.type === 'team');
  } else if (tab === 'faq' || tab === 'faqs') {
    pool = pool.filter(d => d.type === 'faq');
  } else if (tab === 'other') {
    pool = pool.filter(d => d.type === 'team' || d.type === 'faq');
  } else if (tab === 'recently_updated') {
    pool = pool.filter(d => {
      const ts = new Date(d.updatedAt).getTime();
      return Number.isFinite(ts) && ts >= sevenDaysAgoMs;
    });
  }

  const categories = Array.from(
    new Set(
      (tab === 'archived' ? archived : drafts)
        .map(d => d.category)
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const categoryFilter = (query.category || 'All').trim();
  if (categoryFilter && categoryFilter.toLowerCase() !== 'all') {
    const catLower = categoryFilter.toLowerCase();
    pool = pool.filter(d => d.category.toLowerCase() === catLower);
  }

  const dateFilter = (query.dateFilter || 'all').toLowerCase().trim();
  if (dateFilter === 'today') {
    pool = pool.filter(d => d.createdAt.slice(0, 10) === todayIsoDate);
  } else if (dateFilter === 'last_7_days') {
    pool = pool.filter(d => new Date(d.createdAt).getTime() >= sevenDaysAgoMs);
  } else if (dateFilter === 'last_30_days') {
    const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
    pool = pool.filter(d => new Date(d.createdAt).getTime() >= thirtyDaysAgoMs);
  }

  const search = (query.search || '').trim().toLowerCase();
  if (search) {
    pool = pool.filter(d =>
      d.title.toLowerCase().includes(search) ||
      d.category.toLowerCase().includes(search) ||
      d.summary.toLowerCase().includes(search) ||
      d.authorOrCreator.toLowerCase().includes(search) ||
      d.typeLabel.toLowerCase().includes(search) ||
      (d.slug || '').toLowerCase().includes(search)
    );
  }

  const sort = (query.sort || (tab === 'recently_updated' ? 'recently_updated' : 'recently_updated')).toLowerCase();
  pool.sort((a, b) => {
    if (sort === 'newest') {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sort === 'oldest') {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    if (sort === 'title_asc') {
      return a.title.localeCompare(b.title);
    }
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  const limit = Math.max(1, Math.min(100, Math.floor(Number(query.limit) || 20)));
  const total = pool.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(query.page) || 1)));
  const start = (page - 1) * limit;
  const items = pool.slice(start, start + limit);

  return {
    stats,
    categories,
    items,
    total,
    page,
    limit,
    totalPages,
    allowedTypes
  };
}

export function getAdminDraftById(
  role: string | undefined,
  type: DraftContentType,
  id: string
): DraftRecord | null {
  if (!canRoleManageDraftType(role, type)) {
    throw Object.assign(new Error('You do not have permission to access this content type.'), { statusCode: 403 });
  }
  const cleanId = id.trim();
  switch (type) {
    case 'event': {
      const evt = db.getEvents('All').find(e => e.id === cleanId);
      if (!evt || evt.status !== 'Draft') return null;
      return mapEventToDraftRecord(evt);
    }
    case 'news': {
      const item = db.getNews(false).find(n => n.id === cleanId);
      if (!item || item.status !== 'Draft') return null;
      return mapNewsToDraftRecord(item);
    }
    case 'program': {
      const prg = db.getPrograms(false).find(p => p.id === cleanId);
      if (!prg || (prg.status !== 'Draft' && prg.status !== 'Archived')) return null;
      return mapProgramToDraftRecord(prg);
    }
    case 'team': {
      const member = db.getTeam(false).find(t => t.id === cleanId);
      if (!member || member.active !== false) return null;
      return mapTeamToDraftRecord(member);
    }
    case 'faq': {
      const faq = db.getFaqs(false).find(f => f.id === cleanId);
      if (!faq || faq.active !== false) return null;
      return mapFaqToDraftRecord(faq);
    }
    default:
      return null;
  }
}

export async function updateAdminDraft(
  actor: DraftActor,
  type: DraftContentType,
  id: string,
  rawBody: unknown,
  ipAddress = 'unknown'
): Promise<DraftRecord> {
  const existing = getAdminDraftById(actor.role, type, id);
  if (!existing) {
    throw Object.assign(new Error('Draft item not found.'), { statusCode: 404 });
  }

  let updatedRecord: any = null;

  switch (type) {
    case 'event': {
      const patch = pickKeys(rawBody, [
        'title', 'slug', 'category', 'description', 'image', 'coverImage', 'imageAlt',
        'date', 'time', 'location', 'isVirtual', 'registrationUrl', 'capacity',
        'registeredCount', 'showCapacity', 'waitlistEnabled', 'autoIssueCertificate',
        'certificateDefaultType', 'certificateDefaultRole', 'registrationForm'
      ]);
      if (patch.title !== undefined) {
        const cleanTitle = String(patch.title).trim().slice(0, 180);
        if (cleanTitle.length < 2) throw Object.assign(new Error('Event title is required.'), { statusCode: 400 });
        patch.title = cleanTitle;
      }
      if (patch.slug !== undefined) {
        patch.slug = slugifySafe(String(patch.slug), slugifySafe(patch.title || existing.title));
      }
      if (patch.category !== undefined) {
        patch.category = String(patch.category).trim().slice(0, 80) || 'General';
      }
      if (patch.date !== undefined) {
        const cleanDate = String(patch.date).trim().slice(0, 80);
        if (!cleanDate) throw Object.assign(new Error('Event date is required.'), { statusCode: 400 });
        patch.date = cleanDate;
      }
      if (patch.time !== undefined) {
        patch.time = String(patch.time).trim().slice(0, 80) || '10:00 AM';
      }
      if (patch.location !== undefined) {
        const cleanLoc = String(patch.location).trim().slice(0, 200);
        if (!cleanLoc) throw Object.assign(new Error('Event location is required.'), { statusCode: 400 });
        patch.location = cleanLoc;
      }
      if (patch.description !== undefined) {
        patch.description = sanitizeRichHtmlServer(String(patch.description)).slice(0, 20000);
      }
      if (patch.coverImage !== undefined || patch.image !== undefined) {
        const rawImg = patch.coverImage !== undefined ? patch.coverImage : patch.image;
        const cleanImg = sanitizeImageRef(rawImg) || '';
        patch.coverImage = cleanImg;
        patch.image = cleanImg;
      }
      if (patch.imageAlt !== undefined) {
        patch.imageAlt = String(patch.imageAlt).trim().slice(0, 220) || undefined;
      }
      if (patch.registrationUrl !== undefined) {
        patch.registrationUrl = sanitizeOptionalUrl(patch.registrationUrl, 400);
      }
      patch.status = 'Draft';
      patch.updatedByName = actor.name;

      const updated = db.updateEvent(existing.id, patch);
      if (!updated) throw Object.assign(new Error('Draft event not found.'), { statusCode: 404 });
      const { record } = await syncEntityImageFilename('event', updated.id);
      updatedRecord = record || updated;
      break;
    }

    case 'news': {
      const patch = pickKeys(rawBody, [
        'title', 'slug', 'category', 'author', 'authorRole', 'coverImage', 'image',
        'imageAlt', 'summary', 'content', 'publishedAt', 'featured', 'tags',
        'readTimeMinutes', 'seoTitle', 'seoDescription', 'seoKeywords', 'canonicalUrl'
      ]);
      if (patch.title !== undefined) {
        const cleanTitle = String(patch.title).trim().slice(0, 180);
        if (cleanTitle.length < 2) throw Object.assign(new Error('Article title is required.'), { statusCode: 400 });
        patch.title = cleanTitle;
      }
      if (patch.slug !== undefined) {
        patch.slug = slugifySafe(String(patch.slug), slugifySafe(patch.title || existing.title));
      }
      if (patch.category !== undefined) {
        patch.category = String(patch.category).trim().slice(0, 80) || 'Announcement';
      }
      if (patch.author !== undefined) {
        patch.author = String(patch.author).trim().slice(0, 120) || actor.name;
      }
      if (patch.authorRole !== undefined) {
        patch.authorRole = String(patch.authorRole).trim().slice(0, 120);
      }
      if (patch.coverImage !== undefined || patch.image !== undefined) {
        const rawImg = patch.coverImage !== undefined ? patch.coverImage : patch.image;
        patch.coverImage = sanitizeImageRef(rawImg) || '';
        delete patch.image;
      }
      if (patch.imageAlt !== undefined) {
        patch.imageAlt = String(patch.imageAlt).trim().slice(0, 220) || undefined;
      }
      if (patch.summary !== undefined) {
        patch.summary = sanitizeRichHtmlServer(String(patch.summary)).slice(0, 1500);
      }
      if (patch.content !== undefined) {
        patch.content = sanitizeRichHtmlServer(String(patch.content)).slice(0, 40000);
      }
      if (patch.publishedAt !== undefined) {
        patch.publishedAt = String(patch.publishedAt).trim().slice(0, 40);
      }
      if (patch.seoTitle !== undefined) {
        patch.seoTitle = String(patch.seoTitle).trim().slice(0, 160);
      }
      if (patch.seoDescription !== undefined) {
        patch.seoDescription = String(patch.seoDescription).trim().slice(0, 320);
      }
      if (patch.canonicalUrl !== undefined) {
        patch.canonicalUrl = sanitizeOptionalUrl(patch.canonicalUrl, 400);
      }
      patch.status = 'Draft';
      patch.updatedByName = actor.name;

      const updated = db.updateNews(existing.id, patch);
      if (!updated) throw Object.assign(new Error('Draft article not found.'), { statusCode: 404 });
      const { record } = await syncEntityImageFilename('news', updated.id);
      updatedRecord = record || updated;
      break;
    }

    case 'program': {
      const patch = pickKeys(rawBody, [
        'title', 'slug', 'category', 'shortDescription', 'fullDescription',
        'coverImage', 'imageAlt', 'startDate', 'endDate', 'featured',
        'applicationStatus', 'applyButtonText', 'applicationStatusNote',
        'targetAudience', 'curriculumHighlights', 'registrationForm',
        'capacity', 'registeredCount', 'showCapacity', 'waitlistEnabled', 'status'
      ]);
      if (patch.title !== undefined) {
        const cleanTitle = String(patch.title).trim().slice(0, 180);
        if (cleanTitle.length < 2) throw Object.assign(new Error('Program title is required.'), { statusCode: 400 });
        patch.title = cleanTitle;
      }
      if (patch.slug !== undefined) {
        patch.slug = slugifySafe(String(patch.slug), slugifySafe(patch.title || existing.title));
      }
      if (patch.category !== undefined) {
        patch.category = String(patch.category).trim().slice(0, 80) || 'Leadership';
      }
      if (patch.shortDescription !== undefined) {
        const cleanShort = String(patch.shortDescription).trim().slice(0, 800);
        if (!cleanShort) throw Object.assign(new Error('Short description is required.'), { statusCode: 400 });
        patch.shortDescription = cleanShort;
      }
      if (patch.fullDescription !== undefined) {
        patch.fullDescription = sanitizeRichHtmlServer(String(patch.fullDescription)).slice(0, 30000);
      }
      if (patch.coverImage !== undefined) {
        patch.coverImage = sanitizeImageRef(patch.coverImage) || '';
      }
      if (patch.imageAlt !== undefined) {
        patch.imageAlt = String(patch.imageAlt).trim().slice(0, 220) || undefined;
      }
      if (patch.startDate !== undefined) patch.startDate = String(patch.startDate).trim().slice(0, 80);
      if (patch.endDate !== undefined) patch.endDate = String(patch.endDate).trim().slice(0, 80);
      if (patch.targetAudience !== undefined) {
        patch.targetAudience = String(patch.targetAudience).trim().slice(0, 400);
      }
      if (patch.curriculumHighlights !== undefined) {
        patch.curriculumHighlights = Array.isArray(patch.curriculumHighlights)
          ? patch.curriculumHighlights.map((s: unknown) => String(s || '').trim().slice(0, 180)).filter(Boolean).slice(0, 20)
          : String(patch.curriculumHighlights)
              .split(/\r?\n|,/)
              .map(s => s.trim().slice(0, 180))
              .filter(Boolean)
              .slice(0, 20);
      }
      // Keep unpublished inside Draft Center (only allow Draft or Archived here; publishing requires /publish)
      patch.status = patch.status === 'Archived' ? 'Archived' : 'Draft';
      patch.updatedByName = actor.name;

      const updated = db.updateProgram(existing.id, patch);
      if (!updated) throw Object.assign(new Error('Draft program not found.'), { statusCode: 404 });
      const { record } = await syncEntityImageFilename('program', updated.id);
      updatedRecord = record || updated;
      break;
    }

    case 'team': {
      const patch = pickKeys(rawBody, [
        'name', 'position', 'department', 'bio', 'email', 'linkedinUrl',
        'twitterUrl', 'image', 'imageAlt', 'displayOrder'
      ]);
      if (patch.name !== undefined) {
        const cleanName = String(patch.name).trim().slice(0, 120);
        if (cleanName.length < 2) throw Object.assign(new Error('Member name is required.'), { statusCode: 400 });
        patch.name = cleanName;
      }
      if (patch.position !== undefined) {
        const cleanPos = String(patch.position).trim().slice(0, 120);
        if (!cleanPos) throw Object.assign(new Error('Position title is required.'), { statusCode: 400 });
        patch.position = cleanPos;
      }
      if (patch.department !== undefined) {
        patch.department = String(patch.department).trim().slice(0, 100) || 'Executive Board';
      }
      if (patch.bio !== undefined) {
        patch.bio = String(patch.bio).trim().slice(0, 4000);
      }
      if (patch.email !== undefined) {
        patch.email = String(patch.email).trim().slice(0, 160);
      }
      if (patch.linkedinUrl !== undefined) {
        patch.linkedinUrl = sanitizeOptionalUrl(patch.linkedinUrl, 300);
      }
      if (patch.twitterUrl !== undefined) {
        patch.twitterUrl = sanitizeOptionalUrl(patch.twitterUrl, 300);
      }
      if (patch.image !== undefined) {
        patch.image = sanitizeImageRef(patch.image) || '';
      }
      if (patch.imageAlt !== undefined) {
        patch.imageAlt = String(patch.imageAlt).trim().slice(0, 220) || undefined;
      }
      patch.active = false;
      patch.updatedByName = actor.name;

      const updated = db.updateTeamMember(existing.id, patch);
      if (!updated) throw Object.assign(new Error('Draft team profile not found.'), { statusCode: 404 });
      const { record } = await syncEntityImageFilename('team', updated.id);
      updatedRecord = record || updated;
      break;
    }

    case 'faq': {
      const patch = pickKeys(rawBody, ['category', 'question', 'answer', 'displayOrder']);
      if (patch.question !== undefined) {
        const q = String(patch.question).trim().slice(0, 400);
        if (q.length < 3) throw Object.assign(new Error('FAQ question must be at least 3 characters.'), { statusCode: 400 });
        patch.question = q;
      }
      if (patch.answer !== undefined) {
        const a = String(patch.answer).trim().slice(0, 4000);
        if (a.length < 5) throw Object.assign(new Error('FAQ answer must be at least 5 characters.'), { statusCode: 400 });
        patch.answer = a;
      }
      if (patch.category !== undefined) {
        patch.category = String(patch.category).trim().slice(0, 80) || 'About NexGen Council';
      }
      if (patch.displayOrder !== undefined && Number.isFinite(Number(patch.displayOrder))) {
        patch.displayOrder = Math.max(1, Math.floor(Number(patch.displayOrder)));
      }
      patch.active = false;
      patch.updatedByName = actor.name;

      const updated = db.updateFaq(existing.id, patch);
      if (!updated) throw Object.assign(new Error('Draft FAQ not found.'), { statusCode: 404 });
      updatedRecord = updated;
      break;
    }
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'ADMIN_UPDATED_DRAFT',
    entityType: existing.typeLabel,
    entityId: existing.id,
    details: `Updated ${existing.typeLabel.toLowerCase()} draft: "${updatedRecord?.title || updatedRecord?.name || updatedRecord?.question || existing.title}"`,
    ipAddress
  });

  const refreshed = getAdminDraftById(actor.role, type, existing.id);
  if (!refreshed) {
    throw Object.assign(new Error('Could not reload updated draft.'), { statusCode: 500 });
  }
  return refreshed;
}

export async function publishAdminDraft(
  actor: DraftActor,
  type: DraftContentType,
  id: string,
  ipAddress = 'unknown'
) {
  const existing = getAdminDraftById(actor.role, type, id);
  if (!existing) {
    throw Object.assign(new Error('Draft item not found.'), { statusCode: 404 });
  }

  let published: any = null;

  switch (type) {
    case 'event': {
      const evt = existing.record as EventItem;
      if (!evt.title?.trim() || !evt.date?.trim() || !evt.location?.trim()) {
        throw Object.assign(
          new Error('Event requires title, date, and location before publishing.'),
          { statusCode: 400 }
        );
      }
      const updated = db.updateEvent(evt.id, { status: 'Upcoming', updatedByName: actor.name });
      const { record } = await syncEntityImageFilename('event', evt.id);
      published = record || updated;
      break;
    }
    case 'news': {
      const item = existing.record as NewsItem;
      if (!item.title?.trim() || (!item.summary?.trim() && !item.content?.trim())) {
        throw Object.assign(
          new Error('News article requires headline and summary or body content before publishing.'),
          { statusCode: 400 }
        );
      }
      const updated = db.updateNews(item.id, {
        status: 'Published',
        publishedAt: item.publishedAt || new Date().toISOString().slice(0, 10),
        updatedByName: actor.name
      });
      const { record } = await syncEntityImageFilename('news', item.id);
      published = record || updated;
      break;
    }
    case 'program': {
      const prg = existing.record as Program;
      if (!prg.title?.trim() || !prg.shortDescription?.trim()) {
        throw Object.assign(
          new Error('Program requires title and short description before publishing.'),
          { statusCode: 400 }
        );
      }
      const updated = db.updateProgram(prg.id, { status: 'Published', updatedByName: actor.name });
      const { record } = await syncEntityImageFilename('program', prg.id);
      published = record || updated;
      break;
    }
    case 'team': {
      const member = existing.record as TeamMember;
      if (!member.name?.trim() || !member.position?.trim()) {
        throw Object.assign(
          new Error('Team profile requires name and position before publishing.'),
          { statusCode: 400 }
        );
      }
      const updated = db.updateTeamMember(member.id, { active: true, updatedByName: actor.name });
      const { record } = await syncEntityImageFilename('team', member.id);
      published = record || updated;
      break;
    }
    case 'faq': {
      const faq = existing.record as FaqItem;
      if (!faq.question?.trim() || !faq.answer?.trim()) {
        throw Object.assign(
          new Error('FAQ entry requires question and answer before publishing.'),
          { statusCode: 400 }
        );
      }
      published = db.updateFaq(faq.id, { active: true, updatedByName: actor.name });
      break;
    }
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'ADMIN_PUBLISHED_DRAFT',
    entityType: existing.typeLabel,
    entityId: existing.id,
    details: `Published ${existing.typeLabel.toLowerCase()} from Draft Center: "${existing.title}"`,
    ipAddress
  });

  return {
    id: existing.id,
    type,
    title: existing.title,
    published
  };
}

export async function duplicateAdminDraft(
  actor: DraftActor,
  type: DraftContentType,
  id: string,
  ipAddress = 'unknown'
): Promise<DraftRecord> {
  const existing = getAdminDraftById(actor.role, type, id);
  if (!existing) {
    throw Object.assign(new Error('Draft item not found.'), { statusCode: 404 });
  }

  const suffix = Math.random().toString(36).slice(2, 6);
  let created: any = null;

  switch (type) {
    case 'event': {
      const src = existing.record as EventItem;
      const copyTitle = `${src.title} (Copy)`.slice(0, 180);
      created = db.createEvent({
        ...src,
        title: copyTitle,
        slug: `${slugifySafe(src.slug || src.title, 'event')}-copy-${suffix}`,
        status: 'Draft',
        registeredCount: 0,
        createdBy: actor.userId,
        createdByName: actor.name,
        updatedByName: actor.name
      });
      break;
    }
    case 'news': {
      const src = existing.record as NewsItem;
      const copyTitle = `${src.title} (Copy)`.slice(0, 180);
      created = db.createNews({
        ...src,
        title: copyTitle,
        slug: `${slugifySafe(src.slug || src.title, 'news')}-copy-${suffix}`,
        status: 'Draft',
        featured: false,
        createdBy: actor.userId,
        createdByName: actor.name,
        updatedByName: actor.name
      });
      break;
    }
    case 'program': {
      const src = existing.record as Program;
      const copyTitle = `${src.title} (Copy)`.slice(0, 180);
      created = db.createProgram({
        ...src,
        title: copyTitle,
        slug: `${slugifySafe(src.slug || src.title, 'program')}-copy-${suffix}`,
        status: 'Draft',
        featured: false,
        registeredCount: 0,
        createdBy: actor.userId,
        createdByName: actor.name,
        updatedByName: actor.name
      });
      break;
    }
    case 'team': {
      const src = existing.record as TeamMember;
      created = db.createTeamMember({
        ...src,
        name: `${src.name} (Copy)`.slice(0, 120),
        active: false,
        createdBy: actor.userId,
        createdByName: actor.name,
        updatedByName: actor.name
      });
      break;
    }
    case 'faq': {
      const src = existing.record as FaqItem;
      created = db.createFaq({
        category: src.category,
        question: `${src.question} (Copy)`.slice(0, 400),
        answer: src.answer,
        displayOrder: src.displayOrder + 1,
        active: false,
        createdBy: actor.userId,
        createdByName: actor.name,
        updatedByName: actor.name
      });
      break;
    }
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'ADMIN_CREATED_DRAFT',
    entityType: existing.typeLabel,
    entityId: created.id,
    details: `Duplicated ${existing.typeLabel.toLowerCase()} draft as "${created.title || created.name || created.question}"`,
    ipAddress
  });

  const wrapped = getAdminDraftById(actor.role, type, created.id);
  if (!wrapped) {
    throw Object.assign(new Error('Failed to load duplicated draft.'), { statusCode: 500 });
  }
  return wrapped;
}

export function deleteAdminDraft(
  actor: DraftActor,
  type: DraftContentType,
  id: string,
  ipAddress = 'unknown'
) {
  const existing = getAdminDraftById(actor.role, type, id);
  if (!existing) {
    throw Object.assign(new Error('Draft item not found.'), { statusCode: 404 });
  }

  switch (type) {
    case 'event':
      db.deleteEvent(existing.id);
      break;
    case 'news':
      db.deleteNews(existing.id);
      break;
    case 'program':
      db.deleteProgram(existing.id);
      break;
    case 'team':
      db.deleteTeamMember(existing.id);
      break;
    case 'faq':
      db.deleteFaq(existing.id);
      break;
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'ADMIN_DELETED_DRAFT',
    entityType: existing.typeLabel,
    entityId: existing.id,
    details: `Deleted ${existing.typeLabel.toLowerCase()} draft: "${existing.title}"`,
    ipAddress
  });

  return { ok: true, id: existing.id, type, title: existing.title };
}
