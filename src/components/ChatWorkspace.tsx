import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowUp,
  Check,
  Copy,
  Globe,
  ImagePlus,
  Lock,
  Paperclip,
  Volume2,
  X,
} from 'lucide-react';
import { AI_ENGINES, DEPTH_OPTIONS } from '../constants/catalog';
import { useAuthWorkspace } from '../context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ChatMessage,
  EngineId,
  FileAttachment,
  GroundingSource,
  ReasoningDepth,
} from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ArenaSnapshot {
  prompt: string;
  gemini: string;
  chatgpt: string;
  claude: string;
  consensus: string;
  sources: GroundingSource[];
}

function makeId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ChatWorkspace({
  mode,
  activeConversationId,
  onSelectConversation,
  onNavigatePricing,
}: {
  mode: 'chat' | 'arena';
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onNavigatePricing: () => void;
}) {
  const {
    firebaseUser,
    signIn,
    getIdToken,
    checkAccess,
    consumeRun,
    openUpgradeModal,
    conversations,
  } = useAuthWorkspace();

  const [engine, setEngine] = useState<EngineId>('gemini');
  const [depth, setDepth] = useState<ReasoningDepth>('balanced');
  const [webGrounding, setWebGrounding] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [attachment, setAttachment] = useState<FileAttachment | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [arenaResult, setArenaResult] = useState<ArenaSnapshot | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [heroImgError, setHeroImgError] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  // Load messages when activeConversationId changes
  useEffect(() => {
    if (!firebaseUser || !activeConversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    setErrorMsg(null);
    const msgCol = `conversations/${activeConversationId}/messages`;
    getDocs(query(collection(db, msgCol), orderBy('createdAt', 'asc'), limit(100)))
      .then((snap) => {
        if (!cancelled) {
          setMessages(snap.docs.map((d) => d.data() as ChatMessage));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.LIST, msgCol);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, activeConversationId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, arenaResult, running]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Attachment must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64Data = dataUrl.split(',')[1] || '';
      setAttachment({
        name: file.name,
        mimeType: file.type || 'image/png',
        base64Data,
        previewUrl: file.type.startsWith('image/') ? dataUrl : undefined,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleSpeak = async (id: string, text: string) => {
    const access = checkAccess('tts', 2);
    if (!access.allowed) {
      openUpgradeModal(access.reason);
      return;
    }
    if (speakingId === id && audioRef.current) {
      audioRef.current.pause();
      setSpeakingId(null);
      return;
    }
    try {
      setSpeakingId(id);
      const token = await getIdToken();
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text, voiceName: 'Kore' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice narration failed.');
      const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to play voice narration.');
    }
  };

  const handleSelectEngine = (id: EngineId) => {
    const eng = AI_ENGINES.find((e) => e.id === id);
    if (eng?.proOnly) {
      const gate = checkAccess('arena');
      if (!gate.allowed && firebaseUser) {
        openUpgradeModal(gate.reason);
        return;
      }
    }
    setEngine(id);
  };

  const handleSelectDepth = (d: ReasoningDepth) => {
    if (d === 'deep') {
      const gate = checkAccess('deep');
      if (!gate.allowed && firebaseUser) {
        openUpgradeModal(gate.reason);
        return;
      }
    }
    setDepth(d);
  };

  const handleToggleWeb = () => {
    if (!webGrounding) {
      const gate = checkAccess('web');
      if (!gate.allowed && firebaseUser) {
        openUpgradeModal(gate.reason);
        return;
      }
    }
    setWebGrounding((prev) => !prev);
  };

  const handleSubmit = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text || running) return;
    setErrorMsg(null);

    if (!firebaseUser) {
      try {
        await signIn();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Sign-in cancelled.');
      }
      return;
    }

    const creditCost =
      mode === 'arena'
        ? 4
        : depth === 'deep' || engine === 'consensus'
        ? 3
        : webGrounding
        ? 2
        : 1;
    const baseGate = checkAccess(
      mode === 'arena'
        ? 'arena'
        : depth === 'deep'
        ? 'deep'
        : webGrounding
        ? 'web'
        : 'basic',
      creditCost
    );
    if (!baseGate.allowed) {
      openUpgradeModal(baseGate.reason);
      return;
    }

    if (engine === 'consensus') {
      const consensusGate = checkAccess('arena', creditCost);
      if (!consensusGate.allowed) {
        openUpgradeModal(consensusGate.reason);
        return;
      }
    }

    setRunning(true);
    const currentAttachment = attachment;
    setPrompt('');
    setAttachment(null);

    try {
      const token = await getIdToken();

      if (mode === 'arena') {
        const res = await fetch('/api/ai/arena', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            prompt: text,
            depth,
            webGrounding,
            includeConsensus: true,
            attachment: currentAttachment
              ? {
                  mimeType: currentAttachment.mimeType,
                  base64Data: currentAttachment.base64Data,
                }
              : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Arena generation failed.');

        setArenaResult({
          prompt: text,
          gemini: data.results.gemini,
          chatgpt: data.results.chatgpt,
          claude: data.results.claude,
          consensus: data.results.consensus,
          sources: data.sources || [],
        });

        await consumeRun();
      } else {
        // Ensure conversation exists in Firestore
        let convId = activeConversationId;
        if (!convId) {
          convId = makeId('conv');
          const convDoc = {
            id: convId,
            userId: firebaseUser.uid,
            title: text.slice(0, 140),
            mode: 'chat',
            engine,
            messageCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(doc(db, 'conversations', convId), convDoc);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}`);
          }
          onSelectConversation(convId);
        }

        const userMsgId = makeId('msg');
        const userMessageLocal: ChatMessage = {
          id: userMsgId,
          conversationId: convId,
          userId: firebaseUser.uid,
          role: 'user',
          engine: 'user',
          content: text.slice(0, 40000),
          hasAttachment: Boolean(currentAttachment),
          sourcesCount: 0,
        };
        setMessages((prev) => [...prev, userMessageLocal]);

        try {
          await setDoc(doc(db, `conversations/${convId}/messages`, userMsgId), {
            ...userMessageLocal,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.CREATE,
            `conversations/${convId}/messages/${userMsgId}`
          );
        }

        const historyPayload = messages.slice(-10).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            prompt: text,
            history: historyPayload,
            engine,
            depth,
            webGrounding,
            attachment: currentAttachment
              ? {
                  mimeType: currentAttachment.mimeType,
                  base64Data: currentAttachment.base64Data,
                }
              : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'AI generation failed.');

        const assistantMsgId = makeId('msg');
        const sources: GroundingSource[] = data.sources || [];
        const safeContent = String(data.content || 'No response returned.').slice(0, 40000);

        const assistantMessageLocal: ChatMessage = {
          id: assistantMsgId,
          conversationId: convId,
          userId: firebaseUser.uid,
          role: 'assistant',
          engine,
          content: safeContent,
          hasAttachment: false,
          sourcesCount: sources.length,
          sources,
        };
        setMessages((prev) => [...prev, assistantMessageLocal]);

        try {
          await setDoc(doc(db, `conversations/${convId}/messages`, assistantMsgId), {
            id: assistantMessageLocal.id,
            conversationId: assistantMessageLocal.conversationId,
            userId: assistantMessageLocal.userId,
            role: assistantMessageLocal.role,
            engine: assistantMessageLocal.engine,
            content: assistantMessageLocal.content,
            hasAttachment: false,
            sourcesCount: Math.min(sources.length, 20),
            createdAt: serverTimestamp(),
          });

          await updateDoc(doc(db, 'conversations', convId), {
            engine,
            messageCount: messages.length + 2,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
        }

        await consumeRun();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setRunning(false);
    }
  };

  const starterPrompts =
    mode === 'arena'
      ? [
          'Compare PostgreSQL vs DynamoDB for a real-time multi-tenant SaaS analytics engine.',
          'Write a high-conviction executive summary on enterprise AI agent reliability.',
          'Design an edge-cached API gateway architecture handling 50k RPS.',
        ]
      : [
          'Architect a full-stack TypeScript SaaS billing & entitlement system.',
          'Summarize key breakthroughs in multimodal reasoning and search grounding.',
          'Draft a crisp technical RFC for migrating a monolith to modular services.',
        ];

  return (
    <div className="flex flex-col h-full max-w-6xl mx-auto w-full px-4 sm:px-6 pt-4 pb-6">
      {/* Workspace Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        {mode === 'chat' ? (
          <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
            {AI_ENGINES.map((item) => {
              const locked = item.proOnly && !checkAccess('arena').allowed && Boolean(firebaseUser);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectEngine(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    engine === item.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span>
                    {item.name}
                    {item.id === 'consensus' ? ' · 3 cr' : ''}
                  </span>
                  {locked && <Lock className="w-3 h-3 text-zinc-400" />}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-sm text-zinc-700 dark:text-zinc-300 font-medium">
            Multi-Mode Arena — Gemini Reasoning · Architect Mode · Writer Mode · Consensus Mode
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800">
            {DEPTH_OPTIONS.map((opt) => {
              const locked = opt.proOnly && !checkAccess('deep').allowed && Boolean(firebaseUser);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectDepth(opt.id)}
                  title={opt.hint}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    depth === opt.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span>
                    {opt.label}
                    {opt.id === 'deep' ? ' · 3 cr' : ''}
                  </span>
                  {locked && <Lock className="w-3 h-3 text-zinc-400" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleToggleWeb}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              webGrounding
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Search · 2 cr</span>
            {!checkAccess('web').allowed && Boolean(firebaseUser) && !webGrounding && (
              <Lock className="w-3 h-3 opacity-70" />
            )}
          </button>
        </div>
      </div>

      {/* Main Scroll Viewport */}
      <div className="flex-1 overflow-y-auto py-6 space-y-6">
        {mode === 'chat' && loadingMessages ? (
          <div className="space-y-4 py-8">
            <div className="h-16 bg-zinc-100 dark:bg-zinc-900 rounded-lg animate-pulse" />
            <div className="h-32 bg-zinc-100 dark:bg-zinc-900 rounded-lg animate-pulse" />
          </div>
        ) : mode === 'chat' && messages.length === 0 ? (
          <WelcomePanel
            mode="chat"
            heroImgError={heroImgError}
            onHeroImgError={() => setHeroImgError(true)}
            starterPrompts={starterPrompts}
            onPickPrompt={(p) => handleSubmit(p)}
            isSignedIn={Boolean(firebaseUser)}
            onSignIn={signIn}
            onNavigatePricing={onNavigatePricing}
          />
        ) : mode === 'arena' && !arenaResult && !running ? (
          <WelcomePanel
            mode="arena"
            heroImgError={heroImgError}
            onHeroImgError={() => setHeroImgError(true)}
            starterPrompts={starterPrompts}
            onPickPrompt={(p) => handleSubmit(p)}
            isSignedIn={Boolean(firebaseUser)}
            onSignIn={signIn}
            onNavigatePricing={onNavigatePricing}
          />
        ) : null}

        {/* Single-Engine Conversation Messages */}
        {mode === 'chat' &&
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl border p-5 ${
                msg.role === 'user'
                  ? 'bg-zinc-100/70 dark:bg-zinc-900/70 border-zinc-200 dark:border-zinc-800 ml-auto max-w-3xl'
                  : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800'
              }`}
            >
              <div className="flex items-center justify-between gap-4 mb-3">
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {msg.role === 'user'
                      ? firebaseUser?.displayName || 'You'
                      : AI_ENGINES.find((e) => e.id === msg.engine)?.name || 'Assistant'}
                  </span>
                  {msg.role === 'assistant' && msg.sourcesCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{msg.sourcesCount} sources</span>
                    </>
                  )}
                  {msg.hasAttachment && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Attachment included</span>
                    </>
                  )}
                </div>

                {msg.role === 'assistant' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSpeak(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{speakingId === msg.id ? 'Stop' : 'Listen · 2 cr'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>

              {msg.role === 'user' ? (
                <p className="text-sm text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed">
                  {msg.content}
                </p>
              ) : (
                <>
                  <MarkdownRenderer content={msg.content} />
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                        Verified Web Sources
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                        {msg.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-600 dark:text-blue-400 hover:underline truncate max-w-xs"
                          >
                            {src.title}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ))}

        {/* Side-by-Side Arena Comparison */}
        {mode === 'arena' && arenaResult && (
          <div className="space-y-6">
            <div className="bg-zinc-100/70 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Arena Prompt</div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {arenaResult.prompt}
              </p>
            </div>

            {arenaResult.consensus && (
              <div className="bg-white dark:bg-zinc-950 border border-blue-600/30 dark:border-blue-500/30 rounded-xl p-5">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      Consensus Mode
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>Synthesized Best Answer</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('consensus', arenaResult.consensus)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-md"
                  >
                    {copiedId === 'consensus' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === 'consensus' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <MarkdownRenderer content={arenaResult.consensus} />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {(
                [
                  { id: 'gemini', title: 'Gemini Reasoning', body: arenaResult.gemini },
                  { id: 'chatgpt', title: 'Architect Mode', body: arenaResult.chatgpt },
                  { id: 'claude', title: 'Writer Mode', body: arenaResult.claude },
                ] as const
              ).map((col) => (
                <div
                  key={col.id}
                  className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col"
                >
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-zinc-200 dark:border-zinc-800">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {col.title}
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleCopy(col.id, col.body)}
                      className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                    >
                      {copiedId === col.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="flex-1 overflow-x-auto">
                    <MarkdownRenderer content={col.body} />
                  </div>
                </div>
              ))}
            </div>

            {arenaResult.sources.length > 0 && (
              <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                  Grounded Sources
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {arenaResult.sources.map((s) => (
                    <a
                      key={s.uri}
                      href={s.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {s.title}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {running && (
          <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-3">
              {mode === 'arena'
                ? 'Running Gemini Reasoning, Architect Mode, Writer Mode, and synthesizing Consensus...'
                : `Generating response with ${AI_ENGINES.find((e) => e.id === engine)?.name}...`}
            </div>
            <div className="space-y-2.5">
              <div className="h-3.5 bg-zinc-100 dark:bg-zinc-900 rounded w-3/4 animate-pulse" />
              <div className="h-3.5 bg-zinc-100 dark:bg-zinc-900 rounded w-5/6 animate-pulse" />
              <div className="h-3.5 bg-zinc-100 dark:bg-zinc-900 rounded w-2/3 animate-pulse" />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
        {attachment && (
          <div className="mb-2.5 flex items-center justify-between gap-3 px-3 py-2 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              {attachment.previewUrl ? (
                <img
                  src={attachment.previewUrl}
                  alt={attachment.name}
                  className="w-8 h-8 rounded object-cover shrink-0"
                />
              ) : (
                <Paperclip className="w-4 h-4 text-zinc-500 shrink-0" />
              )}
              <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                {attachment.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttachment(null)}
              className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              aria-label="Remove attachment"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 focus-within:border-blue-600 dark:focus-within:border-blue-500 rounded-xl p-3 transition-colors">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            rows={2}
            placeholder={
              mode === 'arena'
                ? 'Ask once to compare Reasoning, Architect, Writer, and Consensus modes side by side...'
                : `Message ${AI_ENGINES.find((e) => e.id === engine)?.name}... (Shift+Enter for new line)`
            }
            className="w-full resize-none bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-3 pt-2 mt-1 border-t border-zinc-100 dark:border-zinc-900">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.txt,.md,.csv,.json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Attach File</span>
              </button>
              <span className="hidden sm:inline text-xs text-zinc-400">
                {activeConv ? activeConv.title : 'New session'}
              </span>
            </div>

            <button
              type="button"
              disabled={running || (!prompt.trim() && Boolean(firebaseUser))}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <span>{!firebaseUser ? 'Sign in to Run' : running ? 'Running...' : 'Run Prompt'}</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WelcomePanel({
  mode,
  heroImgError,
  onHeroImgError,
  starterPrompts,
  onPickPrompt,
  isSignedIn,
  onSignIn,
  onNavigatePricing,
}: {
  mode: 'chat' | 'arena';
  heroImgError: boolean;
  onHeroImgError: () => void;
  starterPrompts: string[];
  onPickPrompt: (p: string) => void;
  isSignedIn: boolean;
  onSignIn: () => Promise<void>;
  onNavigatePricing: () => void;
}) {
  return (
    <div className="space-y-8 py-2">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
              Unified AI Workspace · Powered by Google Gemini · Reasoning · Architect · Writer · Consensus
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 mb-3"
              style={{ textWrap: 'balance' }}
            >
              {mode === 'arena'
                ? 'Compare every reasoning mode side by side in one run.'
                : 'Every flagship AI mode and specialized app in one studio.'}
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
              {mode === 'arena'
                ? 'Submit a single prompt to execute Gemini Reasoning, Architect Mode, and Writer Mode simultaneously, then synthesize the strongest consensus answer.'
                : 'Powered by Google Gemini — switch seamlessly between Reasoning, Architect, Writer, and Consensus modes with live web search, file inspection, and studio voice narration.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 mt-6">
            {!isSignedIn && (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Continue with Google
              </button>
            )}
            <button
              type="button"
              onClick={onNavigatePricing}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0"
            >
              View Plans & Access
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 min-h-[220px]">
          {!heroImgError ? (
            <img
              src={
                mode === 'arena'
                  ? '/src/assets/images/prism_synthesis_art_1797327787281.jpg'
                  : '/src/assets/images/hero_lattice_studio_1797327786956.jpg'
              }
              alt="Optical studio prism representing unified multi-engine AI reasoning"
              referrerPolicy="no-referrer"
              onError={onHeroImgError}
              className="w-full h-full object-cover lg:h-full"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8 bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-900 dark:to-zinc-800">
              <span className="text-sm font-medium text-zinc-500">Lattice Optical Studio</span>
            </div>
          )}
        </div>
      </div>

      <div>
        <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-3">
          Starter Prompts
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {starterPrompts.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => onPickPrompt(item)}
              className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed"
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
