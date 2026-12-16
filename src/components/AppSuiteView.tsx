import React, { useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  BookmarkCheck,
  Check,
  Copy,
  ImagePlus,
  Lock,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import { AI_APPS, AI_ENGINES, type AppToolDefinition } from '../constants/catalog';
import { useAuthWorkspace } from '../context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { EngineId, FileAttachment, GroundingSource } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

export function AppSuiteView() {
  const {
    firebaseUser,
    signIn,
    getIdToken,
    checkAccess,
    consumeRun,
    openUpgradeModal,
  } = useAuthWorkspace();

  const [selectedApp, setSelectedApp] = useState<AppToolDefinition | null>(null);
  const [engine, setEngine] = useState<EngineId>('gemini');
  const [selectedOption, setSelectedOption] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [attachment, setAttachment] = useState<FileAttachment | null>(null);
  const [output, setOutput] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [running, setRunning] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const openApp = (app: AppToolDefinition) => {
    if (app.proOnly && firebaseUser && !checkAccess('all-apps').allowed) {
      openUpgradeModal(`${app.name} is unlocked on Plus and Pro plans.`);
      return;
    }
    setSelectedApp(app);
    setEngine(app.defaultEngine);
    setSelectedOption(app.options[0]);
    setPrompt(app.samplePrompt);
    setUrlInput('');
    setAttachment(null);
    setOutput('');
    setSources([]);
    setSavedBanner(false);
    setErrorMsg(null);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleRun = async () => {
    if (!selectedApp || running) return;
    if (!prompt.trim()) {
      setErrorMsg('Enter an input prompt before running.');
      return;
    }
    setErrorMsg(null);

    if (!firebaseUser) {
      await signIn();
      return;
    }

    const appCreditCost = selectedApp.requiresWebSearch ? 2 : 1;
    const gate = checkAccess(selectedApp.proOnly ? 'all-apps' : 'basic', appCreditCost);
    if (!gate.allowed) {
      openUpgradeModal(gate.reason);
      return;
    }

    if (engine === 'consensus' && !checkAccess('arena', appCreditCost).allowed) {
      openUpgradeModal('Consensus Mode requires Plus or Pro.');
      return;
    }

    setRunning(true);
    setSavedBanner(false);
    try {
      const token = await getIdToken();
      const parsedUrls = urlInput
        .split(/[\n,\s]+/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u));

      const res = await fetch('/api/ai/app', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          appId: selectedApp.id,
          prompt: prompt.trim(),
          engine,
          depth: 'balanced',
          webGrounding: Boolean(selectedApp.requiresWebSearch),
          urls: parsedUrls,
          optionsSummary: `${selectedApp.optionsLabel}: ${selectedOption}`,
          attachment: attachment
            ? { mimeType: attachment.mimeType, base64Data: attachment.base64Data }
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'App execution failed.');

      const resultText = String(data.output || '');
      setOutput(resultText);
      setSources(data.sources || []);
      await consumeRun();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to execute AI app.');
    } finally {
      setRunning(false);
    }
  };

  const handleSaveRun = async () => {
    if (!selectedApp || !output || !firebaseUser) return;
    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const safeTitle = `${selectedApp.name} — ${selectedOption}`.slice(0, 160);
    const payload = {
      id: runId,
      userId: firebaseUser.uid,
      appId: selectedApp.id,
      engine,
      title: safeTitle,
      promptSummary: prompt.trim().slice(0, 1000),
      output: output.slice(0, 40000),
      starred: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'toolRuns', runId), payload);
      setSavedBanner(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `toolRuns/${runId}`);
    }
  };

  const handleSpeak = async () => {
    if (!output) return;
    const gate = checkAccess('tts', 2);
    if (!gate.allowed) {
      openUpgradeModal(gate.reason);
      return;
    }
    if (speaking && audioRef.current) {
      audioRef.current.pause();
      setSpeaking(false);
      return;
    }
    try {
      setSpeaking(true);
      const token = await getIdToken();
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: output, voiceName: 'Kore' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice narration failed.');
      const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      await audio.play();
    } catch (err) {
      setSpeaking(false);
      setErrorMsg(err instanceof Error ? err.message : 'Voice playback failed.');
    }
  };

  if (!selectedApp) {
    return (
      <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              AI App Suite
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Purpose-built applications powered by Google Gemini across Reasoning, Architect, Writer, and Consensus modes.
            </p>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {AI_APPS.length} specialized apps available
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {AI_APPS.map((app) => {
            const locked = app.proOnly && Boolean(firebaseUser) && !checkAccess('all-apps').allowed;
            return (
              <div
                key={app.id}
                className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col justify-between hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-2">
                    <span>
                      {app.category}
                      <span aria-hidden="true"> · </span>
                      {app.proOnly ? 'Plus & Owner' : 'Included in Starter'}
                    </span>
                    {locked && <Lock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                  </div>
                  <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
                    {app.name}
                  </h2>
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    {app.tagline}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {app.description}
                  </p>
                </div>

                <div className="pt-5 mt-5 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between gap-3">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Default: {AI_ENGINES.find((e) => e.id === app.defaultEngine)?.shortName}
                  </span>
                  <button
                    type="button"
                    onClick={() => openApp(app)}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                  >
                    {locked ? 'Unlock App' : 'Open App'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSelectedApp(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Apps</span>
          </button>
          <div>
            <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              {selectedApp.name}
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{selectedApp.tagline}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800">
          {AI_ENGINES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setEngine(item.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                engine === item.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {item.shortName}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Input Configuration */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
              {selectedApp.optionsLabel}
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {selectedApp.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSelectedOption(opt)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors truncate ${
                    selectedOption === opt
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
              Task Input
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={7}
              placeholder="Describe what you want this app to produce..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 p-3 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          {selectedApp.supportsUrls && (
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Reference URLs (optional)
              </label>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/spec https://..."
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {selectedApp.supportsAttachment && (
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*,.pdf,.txt,.md,.csv"
                onChange={handleFile}
                className="hidden"
              />
              {attachment ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs">
                  <span className="truncate font-medium">{attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:border-blue-500 transition-colors"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>Attach Screenshot, Diagram, or Document</span>
                </button>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg p-3">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={running}
            onClick={() => void handleRun()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{!firebaseUser ? 'Sign in to Run App' : running ? 'Running App...' : `Run ${selectedApp.name}`}</span>
          </button>
        </div>

        {/* Right Output Canvas */}
        <div className="lg:col-span-7 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 min-h-[420px] flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Output · {AI_ENGINES.find((e) => e.id === engine)?.name}
            </div>
            {output && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSpeak()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{speaking ? 'Stop' : 'Listen · 2 cr'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(output).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveRun()}
                  disabled={savedBanner}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-60"
                >
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>{savedBanner ? 'Saved to Library' : 'Save Run'}</span>
                </button>
              </div>
            )}
          </div>

          {running ? (
            <div className="space-y-3 py-4">
              <div className="h-4 bg-zinc-100 dark:bg-zinc-900 rounded w-2/3 animate-pulse" />
              <div className="h-4 bg-zinc-100 dark:bg-zinc-900 rounded w-5/6 animate-pulse" />
              <div className="h-4 bg-zinc-100 dark:bg-zinc-900 rounded w-3/4 animate-pulse" />
              <div className="h-24 bg-zinc-100 dark:bg-zinc-900 rounded w-full animate-pulse mt-4" />
            </div>
          ) : output ? (
            <div className="flex-1 overflow-y-auto">
              <MarkdownRenderer content={output} />
              {sources.length > 0 && (
                <div className="mt-5 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                    Sources Cited
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {sources.map((s) => (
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
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Ready to execute {selectedApp.name}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
                Configure your focus mode and prompt on the left, then run to generate and save structured output.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
