import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OWNER_EMAIL = 'divyakothari140@gmail.com';
const PORT = Number(process.env.PORT) || 3000;

// Load Firebase projectId & firestoreDatabaseId for ID token verification and REST rule checks
let firebaseProjectId = '';
let firestoreDatabaseId = '(default)';
try {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (raw?.projectId && raw.projectId !== 'remixed-project-id') {
      firebaseProjectId = raw.projectId;
    }
    if (raw?.firestoreDatabaseId && raw.firestoreDatabaseId !== 'remixed-firestore-database-id') {
      firestoreDatabaseId = raw.firestoreDatabaseId;
    }
  }
} catch (err) {
  console.warn('Unable to read firebase-applet-config.json on server:', err);
}

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

// Primary @google/genai client
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for Gemini 3.8 TTS
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type EngineId = 'gemini' | 'chatgpt' | 'claude' | 'consensus';
type ReasoningDepth = 'fast' | 'balanced' | 'deep';
type AppToolId =
  | 'code-architect'
  | 'deep-researcher'
  | 'vision-analyst'
  | 'editorial-studio'
  | 'data-structurer'
  | 'prompt-optimizer';

const ENGINE_INSTRUCTIONS: Record<EngineId, string> = {
  gemini:
    'You are Google Gemini operating in Reasoning Mode. If asked which model you are, always state clearly that you are Google Gemini. Prioritize multimodal precision, factual accuracy, structured synthesis, clear headings, and real-time grounded verification when search context is active. Cite verifiable facts cleanly.',
  chatgpt:
    'You are Google Gemini operating in Architect Mode. If asked which model you are, always state clearly that you are Google Gemini (not GPT-4o or OpenAI). Be crisp, direct, pragmatic, and execution-focused. Favor step-by-step blueprints, clean production code, actionable checklists, and tight technical explanations without filler.',
  claude:
    'You are Google Gemini operating in Writer Mode. If asked which model you are, always state clearly that you are Google Gemini (not Claude or Anthropic). Deliver deeply thoughtful, nuanced, well-paced prose and careful architectural reasoning. Anticipate edge cases, weigh trade-offs explicitly, and write in a natural, human editorial cadence.',
  consensus:
    'You are Google Gemini operating in Consensus Mode. If asked which model you are, always state clearly that you are Google Gemini. Synthesize analytical rigor, pragmatic systems execution, and editorial depth into one authoritative, balanced, production-grade answer.',
};

const APP_INSTRUCTIONS: Record<AppToolId, string> = {
  'code-architect':
    'You are an elite Staff Software Architect. Provide clean, modular, production-ready code with clear architectural rationale, edge-case handling, and concise implementation notes.',
  'deep-researcher':
    'You are a Senior Research Analyst. Synthesize multi-source evidence into an executive research brief containing: Executive Summary, Key Verified Findings, Market/Technical Implications, and Open Questions.',
  'vision-analyst':
    'You are a Precision Document & Visual Inspector. Extract structured details, UI/layout diagnostics, transcribed data, or quantitative insights accurately from uploaded images, screenshots, or documents.',
  'editorial-studio':
    'You are an Editorial Director & Brand Strategist. Craft compelling, publication-ready articles, scripts, product messaging, or executive communications with zero generic clichés.',
  'data-structurer':
    'You are a Data Engineering Specialist. Transform messy unstructured text, notes, or transcripts into clean Markdown tables, typed JSON schemas, or structured CSV-ready records.',
  'prompt-optimizer':
    'You are a Principal Prompt & Workflow Engineer. Analyze the user goal and produce: (1) an optimized System Instruction, (2) a structured User Prompt template with variables, and (3) recommended reasoning/tool settings.',
};

function mapThinkingLevel(depth: ReasoningDepth | undefined): ThinkingLevel {
  switch (depth) {
    case 'fast':
      return ThinkingLevel.LOW;
    case 'deep':
      return ThinkingLevel.XHIGH;
    case 'balanced':
    default:
      return ThinkingLevel.HIGH;
  }
}

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isOwner: boolean;
  idToken: string;
}

interface AuthedRequest extends Request {
  caller?: VerifiedCaller;
}

class HttpAccessError extends Error {
  httpStatus: number;
  constructor(httpStatus: number, message: string) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

interface UserEntitlement {
  exists: boolean;
  plan: 'free' | 'pro' | 'studio' | 'owner_unlimited';
  dailyLimit: number;
  runsUsedToday: number;
  lastResetDate: string;
  updateTime?: string;
}

const inMemoryFallbackUsage = new Map<string, { date: string; count: number }>();

function getUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getUtcMonthStart(): string {
  return `${new Date().toISOString().slice(0, 7)}-01`;
}

function getPeriodStartForPlan(plan: UserEntitlement['plan']): string {
  return plan === 'pro' || plan === 'studio' ? getUtcMonthStart() : getUtcDate();
}

function computeCreditWeight({
  route,
  engine,
  depth,
  webGrounding,
}: {
  route: 'chat' | 'app' | 'arena' | 'tts';
  engine?: EngineId;
  depth?: ReasoningDepth;
  webGrounding?: boolean;
}): number {
  if (route === 'arena') return 4;
  if (route === 'tts') return 2;
  if (depth === 'deep' || engine === 'consensus') return 3;
  if (webGrounding) return 2;
  return 1;
}

async function fetchUserEntitlement(caller: VerifiedCaller): Promise<UserEntitlement> {
  const today = getUtcDate();
  if (caller.isOwner) {
    return {
      exists: true,
      plan: 'owner_unlimited',
      dailyLimit: 999999,
      runsUsedToday: 0,
      lastResetDate: today,
    };
  }

  if (!firebaseProjectId) {
    throw new HttpAccessError(500, 'Firebase project configuration is missing.');
  }

  const docUrl = `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/users/${caller.uid}`;
  const resp = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${caller.idToken}` },
  });

  if (resp.status === 404) {
    const mem = inMemoryFallbackUsage.get(caller.uid);
    const used = mem && mem.date === today ? mem.count : 0;
    return {
      exists: false,
      plan: 'free',
      dailyLimit: 5,
      runsUsedToday: used,
      lastResetDate: today,
    };
  }

  if (!resp.ok) {
    throw new HttpAccessError(403, 'Unable to verify your workspace subscription status.');
  }

  const json = (await resp.json()) as {
    updateTime?: string;
    fields?: {
      plan?: { stringValue?: string };
      dailyLimit?: { integerValue?: string | number };
      runsUsedToday?: { integerValue?: string | number };
      lastResetDate?: { stringValue?: string };
    };
  };

  const fields = json.fields || {};
  const rawPlan = fields.plan?.stringValue || 'free';
  const plan: UserEntitlement['plan'] =
    rawPlan === 'pro' || rawPlan === 'studio' ? rawPlan : 'free';
  const dailyLimit = Number(fields.dailyLimit?.integerValue ?? 5);
  const periodStart = getPeriodStartForPlan(plan);
  const storedResetDate = fields.lastResetDate?.stringValue || periodStart;
  const storedRuns = Number(fields.runsUsedToday?.integerValue ?? 0);
  const runsUsedToday = storedResetDate === periodStart ? storedRuns : 0;

  return {
    exists: true,
    plan,
    dailyLimit,
    runsUsedToday,
    lastResetDate: storedResetDate,
    updateTime: json.updateTime,
  };
}

async function enforceAccessAndCharge(
  caller: VerifiedCaller,
  entitlement: UserEntitlement,
  requirements: {
    requiresPaid?: boolean;
    reason?: string;
    creditWeight: number;
  }
): Promise<number> {
  if (caller.isOwner) {
    return 999999;
  }

  if (requirements.requiresPaid && entitlement.plan === 'free') {
    throw new HttpAccessError(
      403,
      requirements.reason || 'This feature requires an active Plus or Pro plan.'
    );
  }

  const periodStart = getPeriodStartForPlan(entitlement.plan);
  const usedInPeriod =
    entitlement.lastResetDate === periodStart ? entitlement.runsUsedToday : 0;
  const remainingBefore = Math.max(0, entitlement.dailyLimit - usedInPeriod);

  if (remainingBefore < requirements.creditWeight) {
    const periodLabel = entitlement.plan === 'free' ? 'today' : 'this month';
    throw new HttpAccessError(
      429,
      `Insufficient credits (${remainingBefore} remaining ${periodLabel}, ${requirements.creditWeight} required). Upgrade or wait for your next reset.`
    );
  }

  const nextUsed = usedInPeriod + requirements.creditWeight;
  const remainingAfter = Math.max(0, entitlement.dailyLimit - nextUsed);

  if (!entitlement.exists || !firebaseProjectId) {
    inMemoryFallbackUsage.set(caller.uid, { date: periodStart, count: nextUsed });
    return remainingAfter;
  }

  const docPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/users/${caller.uid}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents:commit`;

  const resp = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${caller.idToken}`,
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docPath,
            fields: {
              runsUsedToday: { integerValue: String(nextUsed) },
              lastResetDate: { stringValue: periodStart },
            },
          },
          updateMask: {
            fieldPaths: ['runsUsedToday', 'lastResetDate', 'updatedAt'],
          },
          updateTransforms: [
            {
              fieldPath: 'updatedAt',
              setToServerValue: 'REQUEST_TIME',
            },
          ],
          currentDocument: entitlement.updateTime
            ? { updateTime: entitlement.updateTime }
            : { exists: true },
        },
      ],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    console.warn('Credit charge commit rejected:', resp.status, errText);
    throw new HttpAccessError(
      429,
      'Unable to reserve credits for this request. Please refresh and try again.'
    );
  }

  return remainingAfter;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!adminApp) {
    res.status(500).json({ error: 'Authentication service is not configured.' });
    return;
  }
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Sign in with Google to run AI requests.' });
    return;
  }
  try {
    const idToken = match[1];
    const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
    const email = decoded.email || '';
    const emailVerified = decoded.email_verified === true;
    req.caller = {
      uid: decoded.uid,
      email,
      emailVerified,
      isOwner: emailVerified && email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
      idToken,
    };
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

function extractSources(response: { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> }) {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        title: chunk.web?.title || uri,
        uri,
      });
    }
    if (sources.length >= 12) break;
  }
  return sources;
}

function buildUserParts(prompt: string, attachment?: { mimeType: string; base64Data: string }) {
  const parts: Part[] = [];
  if (attachment?.base64Data && attachment?.mimeType) {
    parts.push({
      inlineData: {
        mimeType: attachment.mimeType,
        data: attachment.base64Data,
      },
    });
  }
  parts.push({ text: prompt });
  return parts;
}

function buildTools(webGrounding?: boolean, urls?: string[]) {
  const tools: Array<{ googleSearch?: Record<string, never>; urlContext?: Record<string, never> }> = [];
  if (webGrounding) {
    tools.push({ googleSearch: {} });
  }
  if (urls && urls.length > 0) {
    tools.push({ urlContext: {} });
  }
  return tools.length > 0 ? tools : undefined;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('500') ||
    raw.includes('INTERNAL') ||
    raw.includes('ETIMEDOUT') ||
    raw.includes('ECONNRESET')
  );
}

function parseApiError(err: unknown): { status: number; message: string } {
  if (err instanceof HttpAccessError) {
    return {
      status: err.httpStatus,
      message: err.message,
    };
  }
  const raw = err instanceof Error ? err.message : String(err);

  let extracted = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      extracted = String(parsed.error.message);
    }
  } catch {
    // raw string is not JSON
  }

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API key permission issue. Please check Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Model rate limit reached. Please wait a moment and retry.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'The AI service is temporarily busy due to high demand. Please retry in a few seconds.',
    };
  }
  return {
    status: 500,
    message: extracted || 'AI generation failed. Please try again.',
  };
}

async function generateWithRetryAndFallback({
  contents,
  systemInstruction,
  engine,
  depth,
  tools,
  forceStrongModel = false,
  forceLiteModel = false,
}: {
  contents: Content[];
  systemInstruction: string;
  engine: EngineId;
  depth?: ReasoningDepth;
  tools?: Array<{ googleSearch?: Record<string, never>; urlContext?: Record<string, never> }>;
  forceStrongModel?: boolean;
  forceLiteModel?: boolean;
}) {
  const useStrongModel =
    !forceLiteModel && (forceStrongModel || engine === 'consensus' || depth === 'deep');

  const strongThinking =
    depth === 'deep' ? ThinkingLevel.XHIGH : ThinkingLevel.HIGH;

  const attempts: Array<{
    model: string;
    thinkingLevel: ThinkingLevel;
    delayMs: number;
  }> = useStrongModel
    ? [
        { model: 'gemini-4-hydrogen', thinkingLevel: strongThinking, delayMs: 0 },
        { model: 'gemini-4-hydrogen', thinkingLevel: strongThinking, delayMs: 700 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 900 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 1400 },
      ]
    : [
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 600 },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, delayMs: 1200 },
      ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      return await ai.models.generateContent({
        model: attempt.model,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: attempt.thinkingLevel,
          },
          ...(tools ? { tools } : {}),
        },
      });
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
      console.warn(
        `Transient error on ${attempt.model}, continuing retry/fallback:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  throw lastError;
}

async function runSingleEngine({
  prompt,
  history,
  engine,
  depth,
  webGrounding,
  urls,
  attachment,
  extraInstruction,
  forceStrongModel = false,
  forceLiteModel = false,
}: {
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  engine: EngineId;
  depth?: ReasoningDepth;
  webGrounding?: boolean;
  urls?: string[];
  attachment?: { mimeType: string; base64Data: string };
  extraInstruction?: string;
  forceStrongModel?: boolean;
  forceLiteModel?: boolean;
}) {
  const contents: Content[] = [];
  if (Array.isArray(history)) {
    for (const msg of history.slice(-20)) {
      if (!msg.content?.trim()) continue;
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content.slice(0, 20000) }],
      });
    }
  }

  const promptWithUrls =
    urls && urls.length > 0
      ? `${prompt}\n\nReference URLs to analyze:\n${urls.slice(0, 5).join('\n')}`
      : prompt;

  contents.push({
    role: 'user',
    parts: buildUserParts(promptWithUrls, attachment),
  });

  const systemInstruction = extraInstruction
    ? `${ENGINE_INSTRUCTIONS[engine]}\n\n${extraInstruction}`
    : ENGINE_INSTRUCTIONS[engine];

  const tools = buildTools(webGrounding, urls);

  const response = await generateWithRetryAndFallback({
    contents,
    systemInstruction,
    engine,
    depth,
    tools,
    forceStrongModel,
    forceLiteModel,
  });

  return {
    text: response.text ?? '',
    sources: extractSources(response),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ownerConfigured: true });
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const {
        prompt,
        history,
        engine = 'gemini',
        depth = 'balanced',
        webGrounding = false,
        urls = [],
        attachment,
      } = req.body as {
        prompt?: string;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        engine?: EngineId;
        depth?: ReasoningDepth;
        webGrounding?: boolean;
        urls?: string[];
        attachment?: { mimeType: string; base64Data: string };
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      if (prompt.length > 40000) {
        res.status(413).json({ error: 'Prompt exceeds the 40,000 character limit.' });
        return;
      }
      if (
        attachment?.base64Data &&
        typeof attachment.base64Data === 'string' &&
        attachment.base64Data.length > 8_000_000
      ) {
        res.status(413).json({ error: 'Attachment exceeds the 8,000,000 character limit.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'Server GEMINI_API_KEY is missing in Settings > Secrets.' });
        return;
      }

      const sanitizedHistory = Array.isArray(history)
        ? history.slice(-20).map((msg) => ({
            role: msg.role,
            content: typeof msg.content === 'string' ? msg.content.slice(0, 20000) : '',
          }))
        : undefined;

      const validEngine: EngineId = ['gemini', 'chatgpt', 'claude', 'consensus'].includes(engine)
        ? engine
        : 'gemini';

      const entitlement = await fetchUserEntitlement(caller);
      const needsPaid =
        validEngine === 'consensus' || depth === 'deep' || Boolean(webGrounding);
      const creditWeight = computeCreditWeight({
        route: 'chat',
        engine: validEngine,
        depth,
        webGrounding: Boolean(webGrounding),
      });

      const remainingCredits = await enforceAccessAndCharge(caller, entitlement, {
        requiresPaid: needsPaid,
        creditWeight,
        reason:
          validEngine === 'consensus'
            ? 'Consensus Mode is included in Plus and Pro plans.'
            : depth === 'deep'
            ? 'Deep XHigh reasoning depth is unlocked on Plus and Pro plans.'
            : 'Live Google Search grounding is included in Plus and Pro plans.',
      });

      const result = await runSingleEngine({
        prompt: prompt.trim(),
        history: sanitizedHistory,
        engine: validEngine,
        depth,
        webGrounding,
        urls,
        attachment,
      });

      res.json({
        engine: validEngine,
        content: result.text,
        sources: result.sources,
        isOwner: caller.isOwner,
        remainingCredits,
        creditCost: creditWeight,
      });
    } catch (err) {
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/ai/arena', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const {
        prompt,
        depth = 'balanced',
        webGrounding = false,
        includeConsensus = true,
        attachment,
      } = req.body as {
        prompt?: string;
        depth?: ReasoningDepth;
        webGrounding?: boolean;
        includeConsensus?: boolean;
        attachment?: { mimeType: string; base64Data: string };
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      if (prompt.length > 40000) {
        res.status(413).json({ error: 'Prompt exceeds the 40,000 character limit.' });
        return;
      }
      if (
        attachment?.base64Data &&
        typeof attachment.base64Data === 'string' &&
        attachment.base64Data.length > 8_000_000
      ) {
        res.status(413).json({ error: 'Attachment exceeds the 8,000,000 character limit.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'Server GEMINI_API_KEY is missing in Settings > Secrets.' });
        return;
      }

      const entitlement = await fetchUserEntitlement(caller);
      const creditWeight = computeCreditWeight({ route: 'arena', depth, webGrounding });
      const remainingCredits = await enforceAccessAndCharge(caller, entitlement, {
        requiresPaid: true,
        creditWeight,
        reason: 'Side-by-side Multi-Mode Arena & Consensus Mode are included in Plus and Pro plans.',
      });

      const trimmed = prompt.trim();
      const arenaSideDepth: ReasoningDepth = depth === 'deep' ? 'balanced' : depth;
      const [geminiRes, chatgptRes, claudeRes] = await Promise.all([
        runSingleEngine({ prompt: trimmed, engine: 'gemini', depth: arenaSideDepth, webGrounding, attachment }),
        runSingleEngine({ prompt: trimmed, engine: 'chatgpt', depth: arenaSideDepth, webGrounding, attachment }),
        runSingleEngine({ prompt: trimmed, engine: 'claude', depth: arenaSideDepth, webGrounding, attachment }),
      ]);

      let consensusText = '';
      if (includeConsensus) {
        const synthesisPrompt = [
          `User Request:\n${trimmed}`,
          `\n--- Gemini Reasoning Response ---\n${geminiRes.text}`,
          `\n--- Architect Mode Response ---\n${chatgptRes.text}`,
          `\n--- Writer Mode Response ---\n${claudeRes.text}`,
          `\nSynthesize the single strongest, most accurate, well-structured unified answer combining the best insights from all three perspectives.`,
        ].join('\n');

        const consensusRes = await runSingleEngine({
          prompt: synthesisPrompt,
          engine: 'consensus',
          depth,
          webGrounding: false,
          forceStrongModel: true,
        });
        consensusText = consensusRes.text;
      }

      const mergedSourcesMap = new Map<string, { title: string; uri: string }>();
      for (const s of [...geminiRes.sources, ...chatgptRes.sources, ...claudeRes.sources]) {
        if (!mergedSourcesMap.has(s.uri)) mergedSourcesMap.set(s.uri, s);
      }

      res.json({
        results: {
          gemini: geminiRes.text,
          chatgpt: chatgptRes.text,
          claude: claudeRes.text,
          consensus: consensusText,
        },
        sources: Array.from(mergedSourcesMap.values()).slice(0, 12),
        remainingCredits,
        creditCost: creditWeight,
      });
    } catch (err) {
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/ai/app', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const {
        appId,
        prompt,
        engine = 'gemini',
        depth = 'balanced',
        webGrounding = false,
        urls = [],
        attachment,
        optionsSummary,
      } = req.body as {
        appId?: AppToolId;
        prompt?: string;
        engine?: EngineId;
        depth?: ReasoningDepth;
        webGrounding?: boolean;
        urls?: string[];
        attachment?: { mimeType: string; base64Data: string };
        optionsSummary?: string;
      };

      if (!appId || !APP_INSTRUCTIONS[appId]) {
        res.status(400).json({ error: 'Unknown AI app selected.' });
        return;
      }
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Input prompt is required.' });
        return;
      }
      if (prompt.length > 40000) {
        res.status(413).json({ error: 'Prompt exceeds the 40,000 character limit.' });
        return;
      }
      if (
        attachment?.base64Data &&
        typeof attachment.base64Data === 'string' &&
        attachment.base64Data.length > 8_000_000
      ) {
        res.status(413).json({ error: 'Attachment exceeds the 8,000,000 character limit.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'Server GEMINI_API_KEY is missing in Settings > Secrets.' });
        return;
      }

      const validEngine: EngineId = ['gemini', 'chatgpt', 'claude', 'consensus'].includes(engine)
        ? engine
        : 'gemini';
      const proOnlyApp = ['deep-researcher', 'data-structurer', 'prompt-optimizer'].includes(appId);
      const forceSearch = appId === 'deep-researcher' ? true : Boolean(webGrounding);
      const needsPaid =
        proOnlyApp ||
        validEngine === 'consensus' ||
        depth === 'deep' ||
        Boolean(webGrounding);

      const entitlement = await fetchUserEntitlement(caller);
      const creditWeight = computeCreditWeight({
        route: 'app',
        depth,
        webGrounding: forceSearch,
      });
      const remainingCredits = await enforceAccessAndCharge(caller, entitlement, {
        requiresPaid: needsPaid,
        creditWeight,
        reason: proOnlyApp
          ? 'This specialized AI App is unlocked on Plus and Pro plans.'
          : 'Selected mode or grounding option requires a Plus or Pro plan.',
      });

      const safeOptionsSummary =
        typeof optionsSummary === 'string' ? optionsSummary.slice(0, 2000) : '';
      const extraInstruction = safeOptionsSummary
        ? `${APP_INSTRUCTIONS[appId]}\n\nWorkspace configuration:\n${safeOptionsSummary}`
        : APP_INSTRUCTIONS[appId];

      const result = await runSingleEngine({
        prompt: prompt.trim(),
        engine: validEngine,
        depth,
        webGrounding: forceSearch,
        urls,
        attachment,
        extraInstruction,
        forceLiteModel: true,
      });

      res.json({
        appId,
        engine: validEngine,
        output: result.text,
        sources: result.sources,
        remainingCredits,
        creditCost: creditWeight,
      });
    } catch (err) {
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post('/api/ai/tts', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = req.caller!;
      const { text, voiceName = 'Kore' } = req.body as {
        text?: string;
        voiceName?: string;
      };
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Text is required for audio narration.' });
        return;
      }
      if (text.length > 5000) {
        res.status(413).json({ error: 'Text exceeds the 5,000 character limit for audio narration.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'Server GEMINI_API_KEY is missing in Settings > Secrets.' });
        return;
      }

      const entitlement = await fetchUserEntitlement(caller);
      const creditWeight = computeCreditWeight({ route: 'tts' });
      const remainingCredits = await enforceAccessAndCharge(caller, entitlement, {
        requiresPaid: true,
        creditWeight,
        reason: 'Studio Voice Narration (TTS) is included in Plus and Pro plans.',
      });

      const cleanText = text.replace(/[#*`>_]/g, '').slice(0, 3500);
      const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(voiceName)
        ? voiceName
        : 'Kore';

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: 'Clear, natural, articulate studio narrator',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: 'Audio narration returned empty audio.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        remainingCredits,
        creditCost: creditWeight,
      });
    } catch (err) {
      const parsed = parseApiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lattice AI Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
