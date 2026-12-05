import crypto from 'crypto';
import { FunctionDeclaration, Type, Content } from '@google/genai';
import { db } from './db.ts';
import { getGeminiClient, SUPPORT_AI_MODEL } from './supportAi.ts';

type AdminAiAction = { type: string; args: Record<string, any> };
type AdminIdentity = { userId: string; name: string; role: string };

const pendingActions = new Map<string, { userId: string; action: AdminAiAction; expiresAt: number }>();
const ACTION_TTL_MS = 5 * 60 * 1000;

const declarations: FunctionDeclaration[] = [
  {
    name: 'create_event',
    description: 'Prepare a new event for admin review. Set publish=true only when the admin explicitly asks to publish it; otherwise create a draft.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING }, category: { type: Type.STRING }, date: { type: Type.STRING },
        time: { type: Type.STRING }, location: { type: Type.STRING }, description: { type: Type.STRING },
        imageUrl: { type: Type.STRING }, isVirtual: { type: Type.BOOLEAN }, capacity: { type: Type.NUMBER },
        publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'date', 'time', 'location', 'description']
    }
  },
  {
    name: 'create_news',
    description: 'Prepare a news article for admin review. Set publish=true only when the admin explicitly asks to publish it; otherwise create a draft.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING }, category: { type: Type.STRING }, summary: { type: Type.STRING },
        content: { type: Type.STRING }, author: { type: Type.STRING }, imageUrl: { type: Type.STRING },
        publishedAt: { type: Type.STRING }, publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'summary', 'content']
    }
  },
  {
    name: 'create_program',
    description: 'Prepare a leadership or training program for admin review. Set publish=true only when explicitly requested.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING }, category: { type: Type.STRING }, shortDescription: { type: Type.STRING },
        fullDescription: { type: Type.STRING }, targetAudience: { type: Type.STRING }, startDate: { type: Type.STRING },
        endDate: { type: Type.STRING }, imageUrl: { type: Type.STRING }, publish: { type: Type.BOOLEAN }
      },
      required: ['title', 'category', 'shortDescription', 'fullDescription']
    }
  },
  {
    name: 'create_team_member',
    description: 'Prepare a new team profile for admin review.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING }, position: { type: Type.STRING }, department: { type: Type.STRING },
        bio: { type: Type.STRING }, email: { type: Type.STRING }, imageUrl: { type: Type.STRING }
      },
      required: ['name', 'position', 'department', 'bio']
    }
  },
  {
    name: 'update_settings',
    description: 'Prepare a limited update to tagline, contact email, or announcement banner for admin confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tagline: { type: Type.STRING }, contactEmail: { type: Type.STRING },
        announcementBannerEnabled: { type: Type.BOOLEAN }, announcementBannerText: { type: Type.STRING }
      }
    }
  },
  {
    name: 'query_activity_logs',
    description: 'Read recent activity logs. This tool is read-only.',
    parameters: { type: Type.OBJECT, properties: { limit: { type: Type.NUMBER } } }
  }
];

function slugify(value: string) {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100) || 'nexgen-item';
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
function safeImageUrl(value: unknown) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '/logo.png';
  if (raw.startsWith('/uploads/')) return raw.slice(0, 500);
  if (/^https:\/\//i.test(raw)) return raw.slice(0, 500);
  throw new Error('Image must be an uploaded /uploads/ asset or an HTTPS URL.');
}
function storePendingAction(userId: string, action: AdminAiAction) {
  const now = Date.now();
  for (const [id, item] of pendingActions) if (item.expiresAt <= now) pendingActions.delete(id);
  const id = crypto.randomUUID();
  const expiresAt = now + ACTION_TTL_MS;
  pendingActions.set(id, { userId, action, expiresAt });
  return { id, type: action.type, args: action.args, expiresAt: new Date(expiresAt).toISOString() };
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
  const programs = db.getPrograms(true);
  const events = db.getEvents();
  const team = db.getTeam(true);
  const stats = db.getAnalyticsOrgContext();

  const text = `You are NexGen Council's Admin AI Assistant, used only by authenticated administrators. Reply in the language used by the admin. You can answer technical questions and use the listed tools. IMPORTANT: tools that create or update content only prepare a pending proposal. Never claim an action was completed until the server confirms it after the admin presses Confirm. Never claim unrestricted database access. Never request passwords, API keys, session cookies, or secrets. Never suggest direct database commands. Only query recent activity logs when asked.\nOrganization: ${settings.organizationName || 'NexGen Council'}\nVolunteers: ${stats.totalVolunteers}; published programs: ${programs.length}; events: ${events.length}; active team: ${team.length}.\nACTION EXECUTION RULES: When an authenticated admin explicitly asks you to create an event, news article, program, or team member, or update supported website settings, you MUST use the matching function tool instead of merely suggesting instructions or explaining how to do it. Do not claim that you can perform an action unless you actually issue its function call. If any required information is missing, ask the admin concise follow-up questions first; never invent missing dates, times, locations, names, or facts. Once sufficient details are available, call the matching function with structured arguments. For activity log requests, use query_activity_logs. After a create/update function call, the server will prepare a confirmation proposal; clearly tell the admin to review and confirm it. Never claim the action is completed until the confirmation endpoint reports success. For create_news/create_program/create_event, use publish=true only if the admin explicitly asks to publish; otherwise leave as draft. Keep generated content professional and factual; do not invent names, dates, endorsements, or statistics.`;

  cachedAdminSystemPrompt = { text, expiresAt: Date.now() + 30_000 };
  return text;
}

export async function handleAdminAiChat(params: {
  message: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  imageUrl?: string;
  adminUser: AdminIdentity;
}) {
  const message = (params.message || '').trim().slice(0, 4000);
  if (!message && !params.imageUrl) throw new Error('Message or image attachment is required.');
  const history: Content[] = (params.history || []).slice(-8).map(item => ({
    role: item.role,
    parts: [{ text: String(item.text || '').slice(0, 4000) }]
  }));
  const userParts: any[] = [];
  if (params.imageUrl) userParts.push({ text: `Admin attached this website image asset: ${String(params.imageUrl).slice(0, 500)}` });
  if (message) userParts.push({ text: message });
  history.push({ role: 'user', parts: userParts });

  const ai = getGeminiClient();
  const systemInstruction = buildSystemPrompt();
  const tools = [{ functionDeclarations: declarations }];
  let response = await ai.models.generateContent({
    model: SUPPORT_AI_MODEL,
    contents: history,
    config: { systemInstruction, tools }
  });

  for (let step = 0; step < 2; step += 1) {
    const call = response.functionCalls?.[0];
    if (!call) break;
    const args = (call.args || {}) as Record<string, any>;
    if (call.name === 'query_activity_logs') {
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit) || 15)));
      const logs = db.getActivityLogs(limit).map((log: any) => ({
        timestamp: log.timestamp, userName: log.userName, userRole: log.userRole,
        action: log.action, entityType: log.entityType, details: log.details
      }));
      const modelContent = response.candidates?.[0]?.content;
      const nextContents: any[] = [...history];
      if (modelContent) nextContents.push(modelContent);
      nextContents.push({ role: 'user', parts: [{ functionResponse: {
        id: call.id, name: call.name, response: { success: true, logs }
      } }] });
      response = await ai.models.generateContent({
        model: SUPPORT_AI_MODEL,
        contents: nextContents,
        config: { systemInstruction }
      });
      continue;
    }
    const allowed = new Set(['create_event', 'create_news', 'create_program', 'create_team_member', 'update_settings']);
    if (call.name && allowed.has(call.name)) {
      const pendingAction = storePendingAction(params.adminUser.userId, { type: call.name, args });
      return {
        success: true,
        reply: 'I prepared this action for your review. Nothing has been changed yet. Please review the details below and confirm if they are correct.',
        pendingAction
      };
    }
    break;
  }

  return {
    success: true,
    reply: (response.text || '').trim() || 'I could not prepare a response. Please rephrase your request.',
    pendingAction: null
  };
}

export function executeAdminAiAction(action: AdminAiAction, admin: AdminIdentity, ipAddress = 'unknown') {
  const args = action?.args && typeof action.args === 'object' ? action.args : {};
  let result: any;
  let actionName = '';
  let entityType = '';

  switch (action?.type) {
    case 'create_event': {
      const title = requiredText(args, 'title', 160);
      const date = requiredText(args, 'date', 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Event date must use YYYY-MM-DD format.');
      result = db.createEvent({
        title, category: requiredText(args, 'category', 80), date,
        time: requiredText(args, 'time', 80), location: requiredText(args, 'location', 200),
        description: requiredText(args, 'description', 10000), image: safeImageUrl(args.imageUrl),
        isVirtual: Boolean(args.isVirtual), capacity: Math.max(0, Math.min(100000, Math.floor(Number(args.capacity) || 0))),
        status: args.publish === true ? 'Upcoming' : 'Draft'
      } as any);
      actionName = 'ADMIN_AI_CREATED_EVENT'; entityType = 'EventItem';
      break;
    }
    case 'create_news': {
      const title = requiredText(args, 'title', 160);
      result = db.createNews({
        title, slug: slugify(title), category: requiredText(args, 'category', 80),
        author: optionalText(args, 'author', 120, admin.name),
        coverImage: safeImageUrl(args.imageUrl), summary: requiredText(args, 'summary', 1200),
        content: requiredText(args, 'content', 20000),
        publishedAt: optionalText(args, 'publishedAt', 10, new Date().toISOString().slice(0, 10)),
        status: args.publish === true ? 'Published' : 'Draft', featured: false
      } as any);
      actionName = 'ADMIN_AI_CREATED_NEWS'; entityType = 'NewsItem';
      break;
    }
    case 'create_program': {
      const title = requiredText(args, 'title', 160);
      result = db.createProgram({
        title, slug: slugify(title), category: requiredText(args, 'category', 80),
        shortDescription: requiredText(args, 'shortDescription', 600),
        fullDescription: requiredText(args, 'fullDescription', 12000),
        targetAudience: optionalText(args, 'targetAudience', 300, 'Women and youth leaders'),
        startDate: optionalText(args, 'startDate', 10), endDate: optionalText(args, 'endDate', 10),
        coverImage: safeImageUrl(args.imageUrl), status: args.publish === true ? 'Published' : 'Draft', featured: false
      } as any);
      actionName = 'ADMIN_AI_CREATED_PROGRAM'; entityType = 'Program';
      break;
    }
    case 'create_team_member': {
      const name = requiredText(args, 'name', 120);
      result = db.createTeamMember({
        name, position: requiredText(args, 'position', 120), department: requiredText(args, 'department', 120),
        bio: requiredText(args, 'bio', 4000), image: safeImageUrl(args.imageUrl),
        email: optionalText(args, 'email', 160), displayOrder: 99, active: true
      } as any);
      actionName = 'ADMIN_AI_CREATED_TEAM_MEMBER'; entityType = 'TeamMember';
      break;
    }
    case 'update_settings': {
      const updates: Record<string, any> = {};
      if (args.tagline !== undefined) updates.tagline = requiredText(args, 'tagline', 240);
      if (args.contactEmail !== undefined) {
        const email = requiredText(args, 'contactEmail', 160);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please provide a valid contact email address.');
        updates.contactEmail = email;
      }
      if (args.announcementBannerEnabled !== undefined || args.announcementBannerText !== undefined) {
        const current = db.getSettings();
        updates.announcementBanner = {
          enabled: args.announcementBannerEnabled !== undefined ? Boolean(args.announcementBannerEnabled) : Boolean(current.announcementBanner?.enabled),
          text: args.announcementBannerText !== undefined ? String(args.announcementBannerText).trim().slice(0, 500) : (current.announcementBanner?.text || '')
        };
      }
      if (!Object.keys(updates).length) throw new Error('No supported settings were supplied.');
      result = db.updateSettings(updates);
      actionName = 'ADMIN_AI_UPDATED_SETTINGS'; entityType = 'WebsiteSettings';
      break;
    }
    default:
      throw new Error('This Admin AI action is not permitted.');
  }

  const entityId = result?.id || 'global_settings';
  const label = result?.title || result?.name || 'Website settings';
  db.logActivity({
    userId: admin.userId, userName: admin.name, userRole: admin.role,
    action: actionName, entityType, entityId,
    details: `Admin AI action confirmed by ${admin.name}: ${label}`,
    ipAddress
  });
  return { type: actionName, id: entityId, title: label, status: result?.status };
}
