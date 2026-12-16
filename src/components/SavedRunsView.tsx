import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Copy, Search, Star, Trash2 } from 'lucide-react';
import { AI_APPS, AI_ENGINES } from '../constants/catalog';
import { useAuthWorkspace } from '../context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { AppToolId, ToolRun } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

export function SavedRunsView({ onOpenApps }: { onOpenApps: () => void }) {
  const { firebaseUser, toolRuns, loadingData, signIn } = useAuthWorkspace();
  const [searchTerm, setSearchTerm] = useState('');
  const [appFilter, setAppFilter] = useState<AppToolId | 'all'>('all');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredRuns = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return toolRuns.filter((run) => {
      if (appFilter !== 'all' && run.appId !== appFilter) return false;
      if (!q) return true;
      return (
        run.title.toLowerCase().includes(q) ||
        run.promptSummary.toLowerCase().includes(q) ||
        run.output.toLowerCase().includes(q)
      );
    });
  }, [toolRuns, appFilter, searchTerm]);

  const activeRun: ToolRun | null = useMemo(() => {
    if (filteredRuns.length === 0) return null;
    return filteredRuns.find((r) => r.id === selectedRunId) || filteredRuns[0];
  }, [filteredRuns, selectedRunId]);

  const toggleStar = async (run: ToolRun) => {
    try {
      await updateDoc(doc(db, 'toolRuns', run.id), {
        starred: !run.starred,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `toolRuns/${run.id}`);
    }
  };

  const handleDelete = async (runId: string) => {
    try {
      await deleteDoc(doc(db, 'toolRuns', runId));
      if (selectedRunId === runId) setSelectedRunId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `toolRuns/${runId}`);
    }
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100 mb-2">
          Saved App Library
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-6">
          Sign in with Google to save, search, and revisit your generated code, research briefs, and structured exports.
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Saved Library
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-0.5">
            Persistent outputs saved across your AI App runs.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter saved runs..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Interactive App Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
        <button
          type="button"
          onClick={() => setAppFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            appFilter === 'all'
              ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          All Apps
        </button>
        {AI_APPS.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setAppFilter(a.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              appFilter === a.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            {a.name}
          </button>
        ))}
      </div>

      {loadingData ? (
        <div className="space-y-3">
          <div className="h-12 bg-zinc-100 dark:bg-zinc-900 rounded-lg animate-pulse" />
          <div className="h-12 bg-zinc-100 dark:bg-zinc-900 rounded-lg animate-pulse" />
        </div>
      ) : filteredRuns.length === 0 ? (
        <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-12 text-center">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 mb-1.5">
            No saved outputs yet
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto mb-5">
            Run any tool in the AI App Suite and click Save Run to store code blueprints, briefs, and structured exports here.
          </p>
          <button
            type="button"
            onClick={onOpenApps}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Explore AI Apps
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 divide-y divide-zinc-100 dark:divide-zinc-900 overflow-hidden">
            {filteredRuns.map((run) => {
              const selected = activeRun?.id === run.id;
              return (
                <div
                  key={run.id}
                  onClick={() => setSelectedRunId(run.id)}
                  className={`p-4 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-zinc-50 dark:bg-zinc-900'
                      : 'hover:bg-zinc-50/60 dark:hover:bg-zinc-900/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                        {AI_APPS.find((a) => a.id === run.appId)?.name}
                        <span aria-hidden="true"> · </span>
                        {AI_ENGINES.find((e) => e.id === run.engine)?.shortName}
                      </div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {run.title}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-1">
                        {run.promptSummary}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleStar(run);
                      }}
                      className="p-1 text-zinc-400 hover:text-amber-500 shrink-0"
                      aria-label="Toggle favorite"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          run.starred ? 'fill-amber-500 text-amber-500' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {activeRun && (
            <div className="lg:col-span-7 bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">
                    {activeRun.title}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                    {activeRun.promptSummary}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeRun.output).catch(() => {});
                      setCopiedId(activeRun.id);
                      setTimeout(() => setCopiedId(null), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    {copiedId === activeRun.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === activeRun.id ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(activeRun.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
              <div className="max-h-[560px] overflow-y-auto">
                <MarkdownRenderer content={activeRun.output} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
