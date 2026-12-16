# Security Specification & Threat Model

## 1. Data Invariants
1. **Owner Privilege Exclusivity**: Only an authenticated user with verified email `divyakothari140@gmail.com` (`request.auth.token.email_verified == true`) may hold `role == "owner"` or `plan == "owner_unlimited"`, manage `/plans/{planId}`, read other users' `/users/{userId}` profiles, or approve/decline `/upgradeOrders/{orderId}`.
2. **Self-Registration Integrity**: Standard users creating `/users/{userId}` must match `userId == request.auth.uid`, set `role == "member"`, `plan == "free"`, `dailyLimit == 5`, `runsUsedToday == 0`, and supply `request.time` timestamps.
3. **Quota Tamper Resistance**: Standard users can only increment `runsUsedToday` by `+1` while `runsUsedToday < dailyLimit` on the same UTC date, or reset to `1` on a new `lastResetDate`. They can never alter `role`, `plan`, or `dailyLimit`.
4. **Master Gate Isolation**: Messages under `/conversations/{conversationId}/messages/{messageId}` require parent `/conversations/{conversationId}` existence and ownership (`userId == request.auth.uid`).
5. **Terminal State Lock**: Once an `/upgradeOrders/{orderId}` transitions from `pending` to `approved` or `declined`, no further updates are permitted.
6. **PII Isolation**: `/users/{userId}` and `/upgradeOrders/{orderId}` contain email addresses and are strictly unreadable to non-owners via `get` or `list`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Owner Role on Signup**: Creating `/users/attackerUid` with `role: "owner"`, `plan: "owner_unlimited"`. -> `PERMISSION_DENIED`
2. **Self-Upgrade Plan Mutation**: Updating `/users/attackerUid` to `plan: "pro"`, `dailyLimit: 999999`. -> `PERMISSION_DENIED`
3. **Quota Reset / Decrement Cheat**: Updating `/users/attackerUid` on same `lastResetDate` with `runsUsedToday: 0` or `runsUsedToday: 10` when `dailyLimit` is 5. -> `PERMISSION_DENIED`
4. **Spoofed Owner Email (Unverified)**: Request with `token.email == "divyakothari140@gmail.com"` and `token.email_verified == false`. -> `PERMISSION_DENIED`
5. **Shadow Ghost Field Injection**: Creating `/conversations/c1` with extra `isPromoted: true` field not in `hasOnly(...)`. -> `PERMISSION_DENIED`
6. **Cross-User PII Scraping (`list`)**: Non-owner calling `list` on `/users` or `/upgradeOrders` without owner equality. -> `PERMISSION_DENIED`
7. **Orphaned Message Write**: Creating `/conversations/nonexistent/messages/m1` where parent conversation does not exist or belongs to another user. -> `PERMISSION_DENIED`
8. **ID Poisoning Attack**: Writing document with 200-char or slash/special-char document ID (`../admin`). -> `PERMISSION_DENIED`
9. **Resource Exhaustion (1MB String)**: Creating `/toolRuns/r1` with `title` > 160 chars or `output` > 40,000 chars. -> `PERMISSION_DENIED`
10. **Client Timestamp Forgery**: Creating `/toolRuns/r1` with backdated `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`
11. **Terminal Order Mutation**: Attempting to update an `/upgradeOrders/o1` whose `status` is already `"approved"`. -> `PERMISSION_DENIED`
12. **Unauthorized Pricing Tamper**: Non-owner attempting to write `/plans/pro` with `monthlyPriceUsd: 0`. -> `PERMISSION_DENIED`
