import type { AppToolId, EngineId, PricingPlan, ReasoningDepth } from '../types';

export interface EngineDefinition {
  id: EngineId;
  name: string;
  shortName: string;
  specialty: string;
  description: string;
  proOnly: boolean;
}

export const AI_ENGINES: EngineDefinition[] = [
  {
    id: 'gemini',
    name: 'Gemini Reasoning',
    shortName: 'Gemini',
    specialty: 'Multimodal & Live Search',
    description: 'High-precision multimodal reasoning with live Google Search grounding and URL reading.',
    proOnly: false,
  },
  {
    id: 'chatgpt',
    name: 'Architect Mode',
    shortName: 'Architect',
    specialty: 'Code & Systems Execution',
    description: 'Direct, pragmatic engineering blueprints, production code, and structured frameworks.',
    proOnly: false,
  },
  {
    id: 'claude',
    name: 'Writer Mode',
    shortName: 'Writer',
    specialty: 'Long-Form & Nuance',
    description: 'Editorial clarity, nuanced trade-off analysis, and thoughtful long-form synthesis.',
    proOnly: false,
  },
  {
    id: 'consensus',
    name: 'Consensus Mode',
    shortName: 'Consensus',
    specialty: 'Multi-Mode Synthesis',
    description: 'Cross-verifies accuracy, structure, and nuance into a single definitive response.',
    proOnly: true,
  },
];

export const DEPTH_OPTIONS: Array<{ id: ReasoningDepth; label: string; hint: string; proOnly: boolean }> = [
  { id: 'fast', label: 'Fast', hint: 'Low latency', proOnly: false },
  { id: 'balanced', label: 'Balanced', hint: 'Standard reasoning', proOnly: false },
  { id: 'deep', label: 'Deep XHigh', hint: 'Maximum depth', proOnly: true },
];

export interface AppToolDefinition {
  id: AppToolId;
  name: string;
  category: string;
  tagline: string;
  description: string;
  proOnly: boolean;
  defaultEngine: EngineId;
  supportsUrls?: boolean;
  supportsAttachment?: boolean;
  requiresWebSearch?: boolean;
  optionsLabel: string;
  options: string[];
  samplePrompt: string;
}

export const AI_APPS: AppToolDefinition[] = [
  {
    id: 'code-architect',
    name: 'Code & System Architect',
    category: 'Engineering',
    tagline: 'Generate, refactor, and audit full-stack architectures',
    description: 'Design APIs, TypeScript modules, database schemas, and debugging plans with concrete code output.',
    proOnly: false,
    defaultEngine: 'chatgpt',
    optionsLabel: 'Focus',
    options: ['Full-Stack TypeScript', 'Backend API & SQL', 'Code Review & Security', 'Performance Refactor'],
    samplePrompt: 'Design a rate-limited webhook ingestion queue in Node.js + TypeScript with idempotency keys and retry backoff.',
  },
  {
    id: 'deep-researcher',
    name: 'Deep Web Researcher',
    category: 'Intelligence',
    tagline: 'Live search-grounded executive briefs with citations',
    description: 'Queries live web sources and attached URLs to produce verified market, technical, or policy briefs.',
    proOnly: true,
    defaultEngine: 'gemini',
    supportsUrls: true,
    requiresWebSearch: true,
    optionsLabel: 'Brief Format',
    options: ['Executive Brief', 'Competitive Matrix', 'Technical Literature Scan', 'Fact-Check Audit'],
    samplePrompt: 'Compare the latest browser WebGPU adoption and inference benchmarks across desktop and mobile in 2026.',
  },
  {
    id: 'vision-analyst',
    name: 'Document & Vision Analyst',
    category: 'Multimodal',
    tagline: 'Inspect screenshots, diagrams, receipts, and specs',
    description: 'Upload images, UI screenshots, charts, or technical diagrams for structured extraction and critique.',
    proOnly: false,
    defaultEngine: 'gemini',
    supportsAttachment: true,
    optionsLabel: 'Inspection Mode',
    options: ['Extract Structured Data', 'UI / UX Critique', 'Diagram to Architecture', 'OCR & Translation'],
    samplePrompt: 'Analyze the attached image or pasted specification and extract every actionable requirement into a structured checklist.',
  },
  {
    id: 'editorial-studio',
    name: 'Editorial & Content Studio',
    category: 'Writing',
    tagline: 'Publication-ready essays, memos, and audio scripts',
    description: 'Craft crisp long-form articles, investor memos, product launch copy, and listen back with studio voice narration.',
    proOnly: false,
    defaultEngine: 'claude',
    optionsLabel: 'Editorial Voice',
    options: ['Founder Memo', 'Technical Essay', 'Product Launch Copy', 'Podcast Script'],
    samplePrompt: 'Write a crisp, high-conviction founder memo introducing a unified AI workspace for engineering and product teams.',
  },
  {
    id: 'data-structurer',
    name: 'Data & JSON Structurer',
    category: 'Automation',
    tagline: 'Convert messy notes and transcripts into clean schemas',
    description: 'Transform raw meeting transcripts, logs, or scraped text into normalized Markdown tables, CSV, or typed JSON.',
    proOnly: true,
    defaultEngine: 'chatgpt',
    supportsUrls: true,
    optionsLabel: 'Output Target',
    options: ['Strict JSON + TypeScript Interface', 'Normalized Markdown Table', 'CSV Export Ready', 'Action Items & Owners'],
    samplePrompt: 'Convert these raw customer call notes into a structured JSON array with customer, pain_point, severity, and requested_feature.',
  },
  {
    id: 'prompt-optimizer',
    name: 'Prompt & Workflow Optimizer',
    category: 'Meta-AI',
    tagline: 'Engineer precision system prompts for any AI model',
    description: 'Turn rough instructions into deterministic system prompts, few-shot templates, and evaluation rubrics.',
    proOnly: true,
    defaultEngine: 'consensus',
    optionsLabel: 'Target Style',
    options: ['Reasoning Grounded Agent', 'Architect Tool Caller', 'Writer Long-Context Analyst', 'Multi-Step Pipeline'],
    samplePrompt: 'Create a production system prompt and evaluation rubric for a legal contract risk-triage assistant.',
  },
];

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'free',
    name: 'Starter',
    tagline: 'Basic chat and starter apps',
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    dailyRunLimit: 5,
    arenaEnabled: false,
    webGroundingEnabled: false,
    ttsEnabled: false,
    allAppsEnabled: false,
  },
  {
    id: 'pro',
    name: 'Plus',
    tagline: 'Every mode, live web search, voice, and all 6 AI apps',
    monthlyPriceUsd: 299,
    annualPriceUsd: 2870,
    dailyRunLimit: 150,
    arenaEnabled: true,
    webGroundingEnabled: true,
    ttsEnabled: true,
    allAppsEnabled: true,
  },
  {
    id: 'studio',
    name: 'Pro',
    tagline: 'High-volume monthly credits for power builders',
    monthlyPriceUsd: 799,
    annualPriceUsd: 7670,
    dailyRunLimit: 600,
    arenaEnabled: true,
    webGroundingEnabled: true,
    ttsEnabled: true,
    allAppsEnabled: true,
  },
];

export const PLAN_LABELS: Record<string, string> = {
  free: 'Starter',
  pro: 'Plus',
  studio: 'Pro',
  owner_unlimited: 'Owner · Full Free Access',
};
