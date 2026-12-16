import React, { useEffect, useState } from 'react';
import { deleteDoc, doc } from 'firebase/firestore';
import {
  Bookmark,
  Columns3,
  CreditCard,
  Grid2x2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { AppSuiteView } from './components/AppSuiteView';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OwnerConsoleView } from './components/OwnerConsoleView';
import { PricingView } from './components/PricingView';
import { SavedRunsView } from './components/SavedRunsView';
import { PLAN_LABELS } from './constants/catalog';
import { AuthWorkspaceProvider, useAuthWorkspace } from './context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import type { WorkspaceSection } from './types';

function WorkspaceShell() {
  const {
    authReady,
    firebaseUser,
    isActualOwner,
    previewAsMember,
    setPreviewAsMember,
    effectivePlan,
    effectiveDailyLimit,
    effectiveRunsUsedToday,
    conversations,
    signIn,
    signOut,
    upgradeModalOpen,
    upgradeModalReason,
    closeUpgradeModal,
  } = useAuthWorkspace();

  const [section, setSection] = useState<WorkspaceSection>('chat');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dark, setDark] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('lattice_theme') === 'dark';
    }
    return false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      localStorage.setItem('lattice_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('lattice_theme', 'light');
    }
  }, [dark]);

  const handleNewChat = () => {
    setActiveConversationId(null);
    setSection('chat');
    setSidebarOpen(false);
  };

  const handleDeleteConversation = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteDoc(doc(db, 'conversations', convId));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `conversations/${convId}`);
    }
  };

  const navItems: Array<{
    id: WorkspaceSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    ownerOnly?: boolean;
  }> = [
    { id: 'chat', label: 'AI Chat', icon: MessageSquare },
    { id: 'arena', label: 'Multi-Mode Arena', icon: Columns3 },
    { id: 'apps', label: 'AI App Suite', icon: Grid2x2 },
    { id: 'saved', label: 'Saved Library', icon: Bookmark },
    { id: 'pricing', label: 'Plans & Billing', icon: CreditCard },
    { id: 'owner', label: 'Owner Console', icon: ShieldCheck, ownerOnly: true },
  ];

  const sectionTitle =
    navItems.find((n) => n.id === section)?.label || 'AI Chat';

  return (
    <div className="min-h-screen h-screen flex overflow-hidden bg-[#FAFAFA] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (260px) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[264px] shrink-0 bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 flex flex-col transition-transform duration-150 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={handleNewChat}
            className="text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100 font-display whitespace-nowrap"
          >
            Lattice Studio
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-zinc-500"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Workspace Session</span>
          </button>
        </div>

        <nav className="px-3 space-y-0.5">
          {navItems
            .filter((item) => !item.ownerOnly || isActualOwner)
            .map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-semibold'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1 text-left">{item.label}</span>
                  {item.id === 'arena' && (
                    <span className="text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                      4 cr
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        {/* Recent Conversations */}
        <div className="flex-1 overflow-y-auto px-3 pt-5 pb-3">
          <div className="px-2 text-xs font-medium text-zinc-400 dark:text-zinc-500 mb-2">
            Recent Threads
          </div>
          {!firebaseUser ? (
            <p className="px-2 text-xs text-zinc-400">
              Sign in to sync thread history across devices.
            </p>
          ) : conversations.length === 0 ? (
            <p className="px-2 text-xs text-zinc-400">No saved threads yet.</p>
          ) : (
            <div className="space-y-0.5">
              {conversations.map((conv) => (
                <div
                  key={conv.id}
                  onClick={() => {
                    setActiveConversationId(conv.id);
                    setSection('chat');
                    setSidebarOpen(false);
                  }}
                  className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                    activeConversationId === conv.id && section === 'chat'
                      ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-medium'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  <span className="truncate">{conv.title}</span>
                  <button
                    type="button"
                    onClick={(e) => void handleDeleteConversation(conv.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-0.5 text-zinc-400 hover:text-red-500 shrink-0"
                    aria-label="Delete thread"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Account & Entitlement Footer */}
        <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
          {firebaseUser ? (
            <>
              <div className="px-2">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {firebaseUser.displayName || firebaseUser.email}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  {PLAN_LABELS[effectivePlan] || effectivePlan}
                  {effectivePlan !== 'owner_unlimited' && (
                    <span>
                      {' '}
                      · {effectiveRunsUsedToday}/{effectiveDailyLimit} credits{' '}
                      {effectivePlan === 'free' ? 'today' : 'this month'}
                    </span>
                  )}
                </div>
              </div>
              {isActualOwner && previewAsMember && (
                <button
                  type="button"
                  onClick={() => setPreviewAsMember(false)}
                  className="w-full py-1.5 px-2.5 text-xs font-medium rounded-lg bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-center"
                >
                  Exit Member Preview
                </button>
              )}
              <div className="flex items-center gap-2">
                {effectivePlan === 'free' && (
                  <button
                    type="button"
                    onClick={() => setSection('pricing')}
                    className="flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                  >
                    Upgrade
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              disabled={!authReady}
              onClick={() => void signIn()}
              className="w-full py-2 px-3 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-Zone / Workspace Contract) */}
        <header className="h-14 px-4 sm:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Workspace / {sectionTitle}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
              aria-label="Toggle color theme"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setSection(isActualOwner ? 'owner' : 'pricing')}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 whitespace-nowrap shrink-0"
              >
                {isActualOwner && !previewAsMember
                  ? 'Owner Unlimited'
                  : effectivePlan === 'free'
                  ? 'Upgrade Plan'
                  : PLAN_LABELS[effectivePlan]}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signIn()}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        {/* Active Viewport */}
        <main className="flex-1 overflow-y-auto">
          {section === 'chat' && (
            <ChatWorkspace
              mode="chat"
              activeConversationId={activeConversationId}
              onSelectConversation={setActiveConversationId}
              onNavigatePricing={() => setSection('pricing')}
            />
          )}
          {section === 'arena' && (
            <ChatWorkspace
              mode="arena"
              activeConversationId={null}
              onSelectConversation={() => {}}
              onNavigatePricing={() => setSection('pricing')}
            />
          )}
          {section === 'apps' && <AppSuiteView />}
          {section === 'saved' && (
            <SavedRunsView onOpenApps={() => setSection('apps')} />
          )}
          {section === 'pricing' && <PricingView />}
          {section === 'owner' && <OwnerConsoleView />}
        </main>
      </div>

      {/* Paywall Upgrade Prompt Modal */}
      {upgradeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Upgrade Required
              </h2>
              <button
                type="button"
                onClick={closeUpgradeModal}
                className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {upgradeModalReason ||
                'Unlock Multi-Mode Arena, Consensus Mode, Live Web Grounding, Studio Voice, and all 6 AI Apps with a paid workspace plan.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeUpgradeModal}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  closeUpgradeModal();
                  setSection('pricing');
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                View Paid Plans
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthWorkspaceProvider>
        <WorkspaceShell />
      </AuthWorkspaceProvider>
    </ErrorBoundary>
  );
}
