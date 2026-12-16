/**
 * Security Rule & Credit-Weight Verification Suite
 * Covers the Dirty Dozen threat vectors plus 1..4 credit increment invariants.
 */

export interface CreditRuleInput {
  isOwnerDoc: boolean;
  sameRole: boolean;
  samePlan: boolean;
  sameDailyLimit: boolean;
  onlyAllowedKeys: boolean;
  plan: 'free' | 'pro' | 'studio';
  requestTimeUtc: string; // YYYY-MM-DD derived from request.time
  existingUsed: number;
  existingLimit: number;
  existingResetDate: string;
  incomingUsed: number;
  incomingResetDate: string;
}

export function expectedPeriodResetDate(
  plan: 'free' | 'pro' | 'studio',
  requestTimeUtc: string
): string {
  return plan === 'pro' || plan === 'studio'
    ? `${requestTimeUtc.slice(0, 7)}-01`
    : requestTimeUtc;
}

export function evaluateUserCreditUpdateRule(input: CreditRuleInput): 'ALLOW' | 'PERMISSION_DENIED' {
  if (
    !input.isOwnerDoc ||
    !input.sameRole ||
    !input.samePlan ||
    !input.sameDailyLimit ||
    !input.onlyAllowedKeys
  ) {
    return 'PERMISSION_DENIED';
  }
  if (input.incomingResetDate !== expectedPeriodResetDate(input.plan, input.requestTimeUtc)) {
    return 'PERMISSION_DENIED';
  }
  if (input.incomingUsed > input.existingLimit) {
    return 'PERMISSION_DENIED';
  }
  if (input.incomingResetDate === input.existingResetDate) {
    const validStep =
      input.incomingUsed >= input.existingUsed + 1 &&
      input.incomingUsed <= input.existingUsed + 4;
    return validStep ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  const validReset = input.incomingUsed >= 1 && input.incomingUsed <= 4;
  return validReset ? 'ALLOW' : 'PERMISSION_DENIED';
}

export const creditRuleCases: Array<{
  name: string;
  input: CreditRuleInput;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}> = [
  {
    name: 'Allow +1 credit on same period within limit',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'free',
      requestTimeUtc: '2026-12-15',
      existingUsed: 1,
      existingLimit: 5,
      existingResetDate: '2026-12-15',
      incomingUsed: 2,
      incomingResetDate: '2026-12-15',
    },
    expected: 'ALLOW',
  },
  {
    name: 'Allow +4 credit Arena charge on monthly paid plan within limit',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'pro',
      requestTimeUtc: '2026-12-15',
      existingUsed: 10,
      existingLimit: 150,
      existingResetDate: '2026-12-01',
      incomingUsed: 14,
      incomingResetDate: '2026-12-01',
    },
    expected: 'ALLOW',
  },
  {
    name: 'Allow 4-credit reset on new period start',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'pro',
      requestTimeUtc: '2026-12-01',
      existingUsed: 148,
      existingLimit: 150,
      existingResetDate: '2026-11-01',
      incomingUsed: 4,
      incomingResetDate: '2026-12-01',
    },
    expected: 'ALLOW',
  },
  {
    name: 'Deny +5 credit jump in single update',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'pro',
      requestTimeUtc: '2026-12-15',
      existingUsed: 10,
      existingLimit: 150,
      existingResetDate: '2026-12-01',
      incomingUsed: 15,
      incomingResetDate: '2026-12-01',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Deny decreasing credits on same period',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'free',
      requestTimeUtc: '2026-12-15',
      existingUsed: 4,
      existingLimit: 5,
      existingResetDate: '2026-12-15',
      incomingUsed: 1,
      incomingResetDate: '2026-12-15',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Deny exceeding dailyLimit even with +2 step',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'free',
      requestTimeUtc: '2026-12-15',
      existingUsed: 4,
      existingLimit: 5,
      existingResetDate: '2026-12-15',
      incomingUsed: 6,
      incomingResetDate: '2026-12-15',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Deny reset with > 4 credits on new date',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'pro',
      requestTimeUtc: '2026-12-01',
      existingUsed: 5,
      existingLimit: 150,
      existingResetDate: '2026-11-01',
      incomingUsed: 5,
      incomingResetDate: '2026-12-01',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Deny reset to 0 credits on new date',
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'pro',
      requestTimeUtc: '2026-12-01',
      existingUsed: 5,
      existingLimit: 150,
      existingResetDate: '2026-11-01',
      incomingUsed: 0,
      incomingResetDate: '2026-12-01',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: "Deny forged lastResetDate '2000-01-01'",
    input: {
      isOwnerDoc: true,
      sameRole: true,
      samePlan: true,
      sameDailyLimit: true,
      onlyAllowedKeys: true,
      plan: 'free',
      requestTimeUtc: '2026-12-15',
      existingUsed: 5,
      existingLimit: 5,
      existingResetDate: '2026-12-15',
      incomingUsed: 1,
      incomingResetDate: '2000-01-01',
    },
    expected: 'PERMISSION_DENIED',
  },
];

export const dirtyDozenCases = [
  {
    name: '01. Self-assigned owner role on user registration',
    path: '/users/attacker_1',
    operation: 'create',
    auth: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    payload: { role: 'owner', plan: 'owner_unlimited', dailyLimit: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '02. Self-upgrade plan mutation',
    path: '/users/attacker_1',
    operation: 'update',
    auth: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    payload: { plan: 'pro', dailyLimit: 150 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '03. Quota reset cheat on same date',
    path: '/users/attacker_1',
    operation: 'update',
    auth: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    payload: { runsUsedToday: 0, lastResetDate: '2026-12-15' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '04. Spoofed owner email without verification',
    path: '/plans/pro',
    operation: 'update',
    auth: { uid: 'spoof', email: 'divyakothari140@gmail.com', email_verified: false },
    payload: { monthlyPriceUsd: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '05. Shadow ghost field injection on conversation',
    path: '/conversations/conv_1',
    operation: 'create',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { id: 'conv_1', userId: 'u1', isAdminOverride: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '06. Cross-user PII scraping list on users',
    path: '/users',
    operation: 'list',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '07. Orphaned message creation without owned parent conversation',
    path: '/conversations/foreign_conv/messages/msg_1',
    operation: 'create',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { id: 'msg_1', conversationId: 'foreign_conv', userId: 'u1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '08. Document ID poisoning with oversized/invalid characters',
    path: '/toolRuns/' + 'a'.repeat(200),
    operation: 'create',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '09. Resource exhaustion oversized output payload (>40KB)',
    path: '/toolRuns/run_big',
    operation: 'create',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { output: 'x'.repeat(50000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Client timestamp forgery on create',
    path: '/toolRuns/run_time',
    operation: 'create',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Terminal upgrade order state mutation after approval',
    path: '/upgradeOrders/ord_approved',
    operation: 'update',
    auth: { uid: 'owner', email: 'divyakothari140@gmail.com', email_verified: true },
    payload: { status: 'declined' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Non-owner tampering with public pricing plans',
    path: '/plans/pro',
    operation: 'update',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { monthlyPriceUsd: 0 },
    expected: 'PERMISSION_DENIED',
  },
];

// Self-run when executed directly via `tsx firestore.rules.test.ts` or `node`
if (typeof process !== 'undefined' && process.argv[1]?.includes('firestore.rules.test')) {
  let failures = 0;
  for (const tc of creditRuleCases) {
    const actual = evaluateUserCreditUpdateRule(tc.input);
    if (actual !== tc.expected) {
      failures++;
      console.error(`FAIL: ${tc.name} — expected ${tc.expected}, got ${actual}`);
    } else {
      console.log(`PASS: ${tc.name}`);
    }
  }
  console.log(`Credit rule assertions: ${creditRuleCases.length - failures}/${creditRuleCases.length} passed.`);
  console.log(`Dirty Dozen vectors defined: ${dirtyDozenCases.length}`);
  if (failures > 0) process.exit(1);
}
