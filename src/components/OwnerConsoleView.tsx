import React, { useEffect, useState } from 'react';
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
import { Check, Eye, Save, Shield, X } from 'lucide-react';
import { DEFAULT_PRICING_PLANS, PLAN_LABELS } from '../constants/catalog';
import { useAuthWorkspace } from '../context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { PlanTier, PricingPlan, UpgradeOrder, UserAccount } from '../types';

function getPeriodStartForPlan(plan: PlanTier): string {
  const iso = new Date().toISOString();
  return plan === 'pro' || plan === 'studio' ? `${iso.slice(0, 7)}-01` : iso.slice(0, 10);
}

export function OwnerConsoleView() {
  const {
    isActualOwner,
    previewAsMember,
    setPreviewAsMember,
    plans,
    refreshPlans,
  } = useAuthWorkspace();

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [orders, setOrders] = useState<UpgradeOrder[]>([]);
  const [editablePlans, setEditablePlans] = useState<PricingPlan[]>(plans);
  const [loading, setLoading] = useState(true);
  const [savingPlans, setSavingPlans] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setEditablePlans(plans.length > 0 ? plans : DEFAULT_PRICING_PLANS);
  }, [plans]);

  const loadAdminData = async () => {
    if (!isActualOwner) return;
    setLoading(true);
    try {
      const [usersSnap, ordersSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'upgradeOrders'), orderBy('createdAt', 'desc'), limit(50))),
      ]);
      setUsers(usersSnap.docs.map((d) => d.data() as UserAccount));
      setOrders(ordersSnap.docs.map((d) => d.data() as UpgradeOrder));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users|upgradeOrders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActualOwner]);

  if (!isActualOwner) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16 text-center">
        <Shield className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
        <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
          Owner Access Required
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          This console is restricted exclusively to the platform owner account.
        </p>
      </div>
    );
  }

  const handleUpdateUserPlan = async (targetUser: UserAccount, nextPlan: PlanTier) => {
    const nextLimit =
      nextPlan === 'owner_unlimited'
        ? 999999
        : nextPlan === 'studio'
        ? 600
        : nextPlan === 'pro'
        ? 150
        : 5;
    const nextResetDate = getPeriodStartForPlan(nextPlan);
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        plan: nextPlan,
        dailyLimit: nextLimit,
        runsUsedToday: 0,
        lastResetDate: nextResetDate,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === targetUser.uid
            ? {
                ...u,
                plan: nextPlan,
                dailyLimit: nextLimit,
                runsUsedToday: 0,
                lastResetDate: nextResetDate,
              }
            : u
        )
      );
      setStatusMessage(
        `Updated ${targetUser.email} to ${PLAN_LABELS[nextPlan] || nextPlan}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
    }
  };

  const handleResolveOrder = async (order: UpgradeOrder, decision: 'approved' | 'declined') => {
    try {
      await updateDoc(doc(db, 'upgradeOrders', order.id), {
        status: decision,
        updatedAt: serverTimestamp(),
      });

      if (decision === 'approved') {
        const nextLimit = order.requestedPlan === 'studio' ? 600 : 150;
        const nextResetDate = getPeriodStartForPlan(order.requestedPlan);
        await updateDoc(doc(db, 'users', order.userId), {
          plan: order.requestedPlan,
          dailyLimit: nextLimit,
          runsUsedToday: 0,
          lastResetDate: nextResetDate,
          updatedAt: serverTimestamp(),
        });
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === order.userId
              ? {
                  ...u,
                  plan: order.requestedPlan,
                  dailyLimit: nextLimit,
                  runsUsedToday: 0,
                  lastResetDate: nextResetDate,
                }
              : u
          )
        );
      }

      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: decision } : o))
      );
      setStatusMessage(`Order ${order.id} marked ${decision}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `upgradeOrders/${order.id}`);
    }
  };

  const handleSavePlans = async () => {
    setSavingPlans(true);
    try {
      for (const plan of editablePlans) {
        await setDoc(doc(db, 'plans', plan.id), {
          id: plan.id,
          name: plan.name.slice(0, 64),
          tagline: plan.tagline.slice(0, 160),
          monthlyPriceUsd: Number(plan.monthlyPriceUsd) || 0,
          annualPriceUsd: Number(plan.annualPriceUsd) || 0,
          dailyRunLimit: Math.max(1, Math.round(Number(plan.dailyRunLimit) || 5)),
          arenaEnabled: Boolean(plan.arenaEnabled),
          webGroundingEnabled: Boolean(plan.webGroundingEnabled),
          ttsEnabled: Boolean(plan.ttsEnabled),
          allAppsEnabled: Boolean(plan.allAppsEnabled),
          updatedAt: serverTimestamp(),
        });
      }
      await refreshPlans();
      setStatusMessage('Published updated pricing tiers to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'plans');
    } finally {
      setSavingPlans(false);
    }
  };

  const paidUsersCount = users.filter(
    (u) => u.plan === 'pro' || u.plan === 'studio'
  ).length;
  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Owner Console
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-0.5">
            Manage subscriber tiers, approve paid upgrades, and test the customer paywall view.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPreviewAsMember(!previewAsMember)}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
            previewAsMember
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
          }`}
        >
          <Eye className="w-4 h-4" />
          <span>
            {previewAsMember ? 'Exit Free-User Preview' : 'Preview Free-User Paywall'}
          </span>
        </button>
      </div>

      {statusMessage && (
        <div className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3 text-xs text-zinc-800 dark:text-zinc-200 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Your Access Tier', value: 'Free Unlimited' },
          { label: 'Registered Accounts', value: String(users.length) },
          { label: 'Active Paid Subscribers', value: String(paidUsersCount) },
          { label: 'Pending Upgrade Orders', value: String(pendingOrdersCount) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4"
          >
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{kpi.label}</div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Upgrade Orders Queue */}
      <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
        <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mb-4">
          Paid Upgrade Orders
        </h2>
        {loading ? (
          <div className="h-20 bg-zinc-100 dark:bg-zinc-900 rounded-lg animate-pulse" />
        ) : orders.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            No upgrade orders submitted yet. When standard users request Plus or Pro access, their orders appear here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <th className="py-2 pr-4 font-medium">User</th>
                  <th className="py-2 pr-4 font-medium">Requested Plan</th>
                  <th className="py-2 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pl-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100">
                        {ord.userName}
                      </div>
                      <div className="text-zinc-500">{ord.userEmail}</div>
                    </td>
                    <td className="py-3 pr-4 capitalize">
                      {PLAN_LABELS[ord.requestedPlan] || ord.requestedPlan} · {ord.billingCycle}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums font-medium">
                      ₹{ord.amountUsd.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 pr-4 capitalize font-medium">{ord.status}</td>
                    <td className="py-3 pl-4 text-right">
                      {ord.status === 'pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleResolveOrder(ord, 'approved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResolveOrder(ord, 'declined')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                          >
                            <X className="w-3 h-3" />
                            <span>Decline</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-zinc-400">Resolved</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User Directory */}
      <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
        <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mb-4">
          User Accounts & Entitlements
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <th className="py-2 pr-4 font-medium">Account</th>
                <th className="py-2 pr-4 font-medium">Role</th>
                <th className="py-2 pr-4 font-medium text-right">Credits Used</th>
                <th className="py-2 pl-4 font-medium text-right">Plan Tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      {u.displayName}
                    </div>
                    <div className="text-zinc-500">{u.email}</div>
                  </td>
                  <td className="py-3 pr-4 capitalize">{u.role}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {u.runsUsedToday} / {u.dailyLimit >= 999999 ? '∞' : u.dailyLimit}
                  </td>
                  <td className="py-3 pl-4 text-right">
                    <select
                      value={u.plan}
                      disabled={u.role === 'owner'}
                      onChange={(e) => void handleUpdateUserPlan(u, e.target.value as PlanTier)}
                      className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium disabled:opacity-60"
                    >
                      <option value="free">Starter (5 credits/day)</option>
                      <option value="pro">Plus (150 credits/month)</option>
                      <option value="studio">Pro (600 credits/month)</option>
                      {u.role === 'owner' && (
                        <option value="owner_unlimited">Owner Unlimited</option>
                      )}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pricing Tier Configuration */}
      <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Public Pricing Catalog
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Adjust monthly/annual pricing (₹) and credit allowances for public tiers.
            </p>
          </div>
          <button
            type="button"
            disabled={savingPlans}
            onClick={() => void handleSavePlans()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingPlans ? 'Publishing...' : 'Publish Pricing'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {editablePlans.map((plan, idx) => (
            <div
              key={plan.id}
              className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3"
            >
              <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">
                {plan.name}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-zinc-500 block">Monthly (₹)</span>
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    value={plan.monthlyPriceUsd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setEditablePlans((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, monthlyPriceUsd: val } : p))
                      );
                    }}
                    className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500 block">
                    {plan.id === 'free' ? 'Daily Credits' : 'Monthly Credits'}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={plan.dailyRunLimit}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setEditablePlans((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, dailyRunLimit: val } : p))
                      );
                    }}
                    className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 tabular-nums"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
