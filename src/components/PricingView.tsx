import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, ShieldCheck, X } from 'lucide-react';
import { PLAN_LABELS } from '../constants/catalog';
import { useAuthWorkspace } from '../context/AuthWorkspaceContext';
import { db, handleFirestoreError, OperationType, OWNER_EMAIL } from '../lib/firebase';
import type { PricingPlan } from '../types';

export function PricingView() {
  const {
    firebaseUser,
    isActualOwner,
    effectivePlan,
    plans,
    myOrders,
    signIn,
  } = useAuthWorkspace();

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [checkoutPlan, setCheckoutPlan] = useState<PricingPlan | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !checkoutPlan) return;
    if (checkoutPlan.id !== 'pro' && checkoutPlan.id !== 'studio') return;

    setSubmitting(true);
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const amount =
      billingCycle === 'annual' ? checkoutPlan.annualPriceUsd : checkoutPlan.monthlyPriceUsd;

    try {
      await setDoc(doc(db, 'upgradeOrders', orderId), {
        id: orderId,
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        userName: firebaseUser.displayName || 'Workspace User',
        requestedPlan: checkoutPlan.id,
        billingCycle,
        amountUsd: amount,
        status: 'pending',
        note: note.trim().slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCheckoutPlan(null);
      setNote('');
      setOrderNotice(
        `Upgrade request for ${checkoutPlan.name} (₹${amount.toLocaleString('en-IN')}) submitted. No payment has been taken — once confirmed by the Owner, your account unlocks automatically.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `upgradeOrders/${orderId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Plans & Platform Access
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1.5 max-w-2xl">
            Every workspace account starts with a limited daily trial. Paid tiers unlock Multi-Mode Arena, Consensus Mode, Live Web Search, Studio Voice, and all 6 AI Apps.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              billingCycle === 'monthly'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              billingCycle === 'annual'
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            Annual (Save 20%)
          </button>
        </div>
      </div>

      {isActualOwner && (
        <div className="bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200 dark:border-blue-900/60 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Owner Full Free Access Active
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                Verified owner account ({OWNER_EMAIL}) has permanent unlimited access across all AI engines, Arena comparisons, and apps at zero cost.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
            Unlimited Runs · All Features Unlocked
          </span>
        </div>
      )}

      {orderNotice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl p-4 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{orderNotice}</span>
          <button
            type="button"
            onClick={() => setOrderNotice(null)}
            className="font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tier Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plans.map((plan) => {
          const price =
            billingCycle === 'annual'
              ? Math.round(plan.annualPriceUsd / 12)
              : plan.monthlyPriceUsd;
          const isCurrent = effectivePlan === plan.id;
          const isPopular = plan.id === 'pro';

          return (
            <div
              key={plan.id}
              className={`bg-white dark:bg-zinc-950 rounded-xl p-6 flex flex-col justify-between border ${
                isPopular
                  ? 'border-blue-600 dark:border-blue-500'
                  : 'border-zinc-200 dark:border-zinc-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                    {plan.name}
                  </h2>
                  {isPopular && (
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      Recommended
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-5">
                  {plan.tagline}
                </p>

                <div className="pb-5 mb-5 border-b border-zinc-100 dark:border-zinc-900">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      ₹{price.toLocaleString('en-IN')}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      / month{' '}
                      {billingCycle === 'annual' && plan.annualPriceUsd > 0
                        ? `(billed ₹${plan.annualPriceUsd.toLocaleString('en-IN')}/yr)`
                        : ''}
                    </span>
                  </div>
                </div>

                <ul className="space-y-3 text-xs text-zinc-700 dark:text-zinc-300">
                  <li className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="tabular-nums">
                      {plan.dailyRunLimit.toLocaleString()}{' '}
                      {plan.id === 'free' ? 'credits per day' : 'credits per month'}
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check
                      className={`w-4 h-4 shrink-0 ${
                        plan.arenaEnabled ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-300 dark:text-zinc-700'
                      }`}
                    />
                    <span className={plan.arenaEnabled ? '' : 'text-zinc-400 line-through'}>
                      Multi-Mode Arena & Consensus Mode
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check
                      className={`w-4 h-4 shrink-0 ${
                        plan.webGroundingEnabled ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-300 dark:text-zinc-700'
                      }`}
                    />
                    <span className={plan.webGroundingEnabled ? '' : 'text-zinc-400 line-through'}>
                      Live Google Search Grounding & URL Reader
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check
                      className={`w-4 h-4 shrink-0 ${
                        plan.ttsEnabled ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-300 dark:text-zinc-700'
                      }`}
                    />
                    <span className={plan.ttsEnabled ? '' : 'text-zinc-400 line-through'}>
                      Studio Voice Narration (TTS)
                    </span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <Check
                      className={`w-4 h-4 shrink-0 ${
                        plan.allAppsEnabled ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-300 dark:text-zinc-700'
                      }`}
                    />
                    <span className={plan.allAppsEnabled ? '' : 'text-zinc-400 line-through'}>
                      All 6 Specialized AI Apps Unlocked
                    </span>
                  </li>
                </ul>
              </div>

              <div className="pt-6 mt-6">
                {!firebaseUser ? (
                  <button
                    type="button"
                    onClick={() => void signIn()}
                    className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90"
                  >
                    Sign in to Select Plan
                  </button>
                ) : isCurrent ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 cursor-default"
                  >
                    Current Plan
                  </button>
                ) : plan.id === 'free' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-400 cursor-default"
                  >
                    Included on Sign-Up
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCheckoutPlan(plan)}
                    className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors ${
                      isPopular
                        ? 'bg-blue-600 text-white hover:bg-blue-700'
                        : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90'
                    }`}
                  >
                    Upgrade to {plan.name}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* User's Order History */}
      {firebaseUser && myOrders.length > 0 && (
        <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-4">
            Your Plan Upgrade Orders
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <th className="py-2 pr-4 font-medium">Order ID</th>
                  <th className="py-2 pr-4 font-medium">Plan</th>
                  <th className="py-2 pr-4 font-medium">Billing</th>
                  <th className="py-2 pr-4 font-medium text-right">Amount</th>
                  <th className="py-2 pl-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {myOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-2.5 pr-4 font-mono text-zinc-600 dark:text-zinc-400">
                      {ord.id}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-zinc-900 dark:text-zinc-100">
                      {PLAN_LABELS[ord.requestedPlan] || ord.requestedPlan}
                    </td>
                    <td className="py-2.5 pr-4 capitalize text-zinc-600 dark:text-zinc-400">
                      {ord.billingCycle}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums font-medium">
                      ₹{ord.amountUsd.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pl-4 text-right font-medium capitalize">
                      <span
                        className={
                          ord.status === 'approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : ord.status === 'declined'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {ord.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      {checkoutPlan && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Activate {checkoutPlan.name}
              </h3>
              <button
                type="button"
                onClick={() => setCheckoutPlan(null)}
                className="p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-500">Account</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {firebaseUser?.email}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Billing Cadence</span>
                <span className="font-medium capitalize">{billingCycle}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-zinc-200 dark:border-zinc-800">
                <span className="text-zinc-500">Plan Price</span>
                <span className="font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                  ₹
                  {(billingCycle === 'annual'
                    ? checkoutPlan.annualPriceUsd
                    : checkoutPlan.monthlyPriceUsd
                  ).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg px-3 py-2">
              No payment has been taken. Submitting sends an upgrade request to the Owner for activation.
            </p>

            <form onSubmit={(e) => void handleSubmitOrder(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Payment / Reference Note (optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Company name, invoice ref, or activation note"
                  maxLength={280}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCheckoutPlan(null)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit Upgrade Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
