export type EngineId = 'gemini' | 'chatgpt' | 'claude' | 'consensus';

export type ReasoningDepth = 'fast' | 'balanced' | 'deep';

export type PlanTier = 'free' | 'pro' | 'studio' | 'owner_unlimited';

export type AppToolId =
  | 'code-architect'
  | 'deep-researcher'
  | 'vision-analyst'
  | 'editorial-studio'
  | 'data-structurer'
  | 'prompt-optimizer';

export type WorkspaceSection =
  | 'chat'
  | 'arena'
  | 'apps'
  | 'saved'
  | 'pricing'
  | 'owner';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: 'owner' | 'member';
  plan: PlanTier;
  dailyLimit: number;
  runsUsedToday: number;
  lastResetDate: string;
  preferredEngine: EngineId;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  mode: 'chat' | 'arena';
  engine: EngineId;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  engine: EngineId | 'user';
  content: string;
  hasAttachment: boolean;
  sourcesCount: number;
  sources?: GroundingSource[];
  createdAt?: unknown;
}

export interface ToolRun {
  id: string;
  userId: string;
  appId: AppToolId;
  engine: EngineId;
  title: string;
  promptSummary: string;
  output: string;
  starred: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UpgradeOrder {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  requestedPlan: 'pro' | 'studio';
  billingCycle: 'monthly' | 'annual';
  amountUsd: number;
  status: 'pending' | 'approved' | 'declined';
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PricingPlan {
  id: string;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  dailyRunLimit: number;
  arenaEnabled: boolean;
  webGroundingEnabled: boolean;
  ttsEnabled: boolean;
  allAppsEnabled: boolean;
  updatedAt?: unknown;
}

export interface FileAttachment {
  name: string;
  mimeType: string;
  base64Data: string;
  previewUrl?: string;
}
