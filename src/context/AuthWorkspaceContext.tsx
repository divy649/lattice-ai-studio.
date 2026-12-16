import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  OWNER_EMAIL,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from '../lib/firebase';
import { DEFAULT_PRICING_PLANS } from '../constants/catalog';
import type { Conversation, PricingPlan, ToolRun, UpgradeOrder, UserAccount } from '../types';

function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getMonthStartUtcDate(): string {
  return `${new Date().toISOString().slice(0, 7)}-01`;
}

function getPeriodStartForPlan(plan: UserAccount['plan']): string {
  return plan === 'pro' || plan === 'studio' ? getMonthStartUtcDate() : getTodayUtcDate();
}

interface FeatureCheckResult {
  allowed: boolean;
  reason?: string;
}

interface AuthWorkspaceContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  account: UserAccount | null;
  isActualOwner: boolean;
  previewAsMember: boolean;
  setPreviewAsMember: (val: boolean) => void;
  effectivePlan: UserAccount['plan'];
  effectiveDailyLimit: number;
  effectiveRunsUsedToday: number;
  plans: PricingPlan[];
  conversations: Conversation[];
  toolRuns: ToolRun[];
  myOrders: UpgradeOrder[];
  loadingData: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string>;
  checkAccess: (
    feature: 'basic' | 'arena' | 'web' | 'tts' | 'all-apps' | 'deep',
    creditCost?: number
  ) => FeatureCheckResult;
  consumeRun: () => Promise<void>;
  refreshPlans: () => Promise<void>;
  openUpgradeModal: (reason?: string) => void;
  upgradeModalOpen: boolean;
  upgradeModalReason: string;
  closeUpgradeModal: () => void;
}

const AuthWorkspaceContext = createContext<AuthWorkspaceContextValue | null>(null);

export function AuthWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [previewAsMember, setPreviewAsMember] = useState(false);
  const [plans, setPlans] = useState<PricingPlan[]>(DEFAULT_PRICING_PLANS);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [toolRuns, setToolRuns] = useState<ToolRun[]>([]);
  const [myOrders, setMyOrders] = useState<UpgradeOrder[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeModalReason, setUpgradeModalReason] = useState('');

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const refreshPlans = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'plans'), limit(10)));
      if (!snap.empty) {
        const fetched = snap.docs.map((d) => d.data() as PricingPlan);
        const hasLegacyUsdCatalog = fetched.some(
          (p) =>
            p.name === 'Starter Trial' ||
            p.name === 'Pro Workspace' ||
            p.name === 'Studio Unlimited'
        );
        if (hasLegacyUsdCatalog) {
          setPlans(DEFAULT_PRICING_PLANS);
          return;
        }
        const order = ['free', 'pro', 'studio'];
        fetched.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        setPlans(fetched);
      }
    } catch {
      // Keep default pricing catalog if collection is empty or offline
    }
  }, []);

  useEffect(() => {
    void refreshPlans();
  }, [refreshPlans]);

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAccount(null);
        setConversations([]);
        setToolRuns([]);
        setMyOrders([]);
        setPreviewAsMember(false);
        setAuthReady(true);
        return;
      }

      setLoadingData(true);
      try {
        const userRef = doc(db, 'users', user.uid);
        let snap;
        try {
          snap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }

        const isOwner =
          user.emailVerified &&
          (user.email || '').toLowerCase() === OWNER_EMAIL.toLowerCase();
        const today = getTodayUtcDate();

        if (!snap.exists()) {
          const newAccount: UserAccount = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || 'Workspace Member',
            photoURL: user.photoURL || '',
            role: isOwner ? 'owner' : 'member',
            plan: isOwner ? 'owner_unlimited' : 'free',
            dailyLimit: isOwner ? 999999 : 5,
            runsUsedToday: 0,
            lastResetDate: today,
            preferredEngine: 'gemini',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(userRef, newAccount);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
          }
          setAccount({ ...newAccount, createdAt: new Date(), updatedAt: new Date() });
        } else {
          const data = snap.data() as UserAccount;
          setAccount(data);
        }
      } finally {
        setLoadingData(false);
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  // Real-time listeners gated on authReady & authenticated uid
  const uid = firebaseUser?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setAccount(snap.data() as UserAccount);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }
    );

    const convQuery = query(
      collection(db, 'conversations'),
      where('userId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );
    const unsubConvs = onSnapshot(
      convQuery,
      (snap) => {
        setConversations(snap.docs.map((d) => d.data() as Conversation));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'conversations');
      }
    );

    const runsQuery = query(
      collection(db, 'toolRuns'),
      where('userId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
    const unsubRuns = onSnapshot(
      runsQuery,
      (snap) => {
        setToolRuns(snap.docs.map((d) => d.data() as ToolRun));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'toolRuns');
      }
    );

    const ordersQuery = query(
      collection(db, 'upgradeOrders'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(10)
    );
    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        setMyOrders(snap.docs.map((d) => d.data() as UpgradeOrder));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'upgradeOrders');
      }
    );

    return () => {
      unsubUser();
      unsubConvs();
      unsubRuns();
      unsubOrders();
    };
  }, [authReady, uid]);

  const isActualOwner = useMemo(() => {
    return Boolean(
      firebaseUser?.emailVerified &&
        firebaseUser.email?.toLowerCase() === OWNER_EMAIL.toLowerCase() &&
        account?.role === 'owner'
    );
  }, [firebaseUser, account]);

  const effectivePlan: UserAccount['plan'] = useMemo(() => {
    if (isActualOwner && !previewAsMember) return 'owner_unlimited';
    if (isActualOwner && previewAsMember) return 'free';
    return account?.plan || 'free';
  }, [isActualOwner, previewAsMember, account]);

  const activePlanConfig = useMemo(() => {
    return plans.find((p) => p.id === effectivePlan) || plans[0];
  }, [plans, effectivePlan]);

  const effectiveDailyLimit = useMemo(() => {
    if (effectivePlan === 'owner_unlimited') return 999999;
    return account?.dailyLimit ?? activePlanConfig?.dailyRunLimit ?? 5;
  }, [effectivePlan, account, activePlanConfig]);

  const effectiveRunsUsedToday = useMemo(() => {
    if (!account) return 0;
    return account.lastResetDate === getPeriodStartForPlan(effectivePlan)
      ? account.runsUsedToday
      : 0;
  }, [account, effectivePlan]);

  const checkAccess = useCallback(
    (
      feature: 'basic' | 'arena' | 'web' | 'tts' | 'all-apps' | 'deep',
      creditCost = 1
    ): FeatureCheckResult => {
      if (!firebaseUser) {
        return { allowed: false, reason: 'Sign in with Google to run AI models and save your workspace.' };
      }
      if (effectivePlan === 'owner_unlimited') {
        return { allowed: true };
      }
      if (effectivePlan === 'free') {
        if (feature === 'arena') {
          return {
            allowed: false,
            reason: 'Side-by-side Multi-Mode Arena & Consensus Mode are included in Plus and Pro plans.',
          };
        }
        if (feature === 'web') {
          return {
            allowed: false,
            reason: 'Live Google Search grounding is included in Plus and Pro plans.',
          };
        }
        if (feature === 'tts') {
          return {
            allowed: false,
            reason: 'Studio Voice Narration (TTS) is included in Plus and Pro plans.',
          };
        }
        if (feature === 'all-apps') {
          return {
            allowed: false,
            reason: 'This specialized AI App is unlocked on Plus and Pro plans.',
          };
        }
        if (feature === 'deep') {
          return {
            allowed: false,
            reason: 'Deep XHigh reasoning depth is unlocked on Plus and Pro plans.',
          };
        }
      }
      const remainingCredits = Math.max(0, effectiveDailyLimit - effectiveRunsUsedToday);
      if (remainingCredits < creditCost) {
        const periodLabel = effectivePlan === 'free' ? 'today' : 'this month';
        return {
          allowed: false,
          reason: `Insufficient credits (${remainingCredits} remaining ${periodLabel}, ${creditCost} required). Upgrade or wait for your next reset.`,
        };
      }
      return { allowed: true };
    },
    [firebaseUser, effectivePlan, effectiveRunsUsedToday, effectiveDailyLimit]
  );

  const consumeRun = useCallback(async () => {
    // Run counts are now validated and incremented server-side.
  }, []);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    await signOutUser();
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Please sign in first.');
    return auth.currentUser.getIdToken();
  }, []);

  const openUpgradeModal = useCallback((reason = '') => {
    setUpgradeModalReason(reason);
    setUpgradeModalOpen(true);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setUpgradeModalOpen(false);
    setUpgradeModalReason('');
  }, []);

  const value: AuthWorkspaceContextValue = {
    authReady,
    firebaseUser,
    account,
    isActualOwner,
    previewAsMember,
    setPreviewAsMember,
    effectivePlan,
    effectiveDailyLimit,
    effectiveRunsUsedToday,
    plans,
    conversations,
    toolRuns,
    myOrders,
    loadingData,
    signIn,
    signOut,
    getIdToken,
    checkAccess,
    consumeRun,
    refreshPlans,
    openUpgradeModal,
    upgradeModalOpen,
    upgradeModalReason,
    closeUpgradeModal,
  };

  return <AuthWorkspaceContext.Provider value={value}>{children}</AuthWorkspaceContext.Provider>;
}

export function useAuthWorkspace() {
  const ctx = useContext(AuthWorkspaceContext);
  if (!ctx) throw new Error('useAuthWorkspace must be used within AuthWorkspaceProvider');
  return ctx;
}
