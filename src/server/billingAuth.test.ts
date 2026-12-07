import { describe, expect, test } from 'vitest';
import type {
  AccountProfile,
  AuthSessionOverview,
  BillingOverview,
  ConversationDetail,
  ServerStatus,
  SystemHealthReport,
  WorkspaceMember,
} from '../shared/types.ts';
import { hasPermission } from './auth/rbac.ts';
import { computeStripeSignature } from './billing/stripeWebhook.ts';
import { OWNER_COOKIE } from './owner.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, send } from './testkit.ts';

describe('commercial auth, RBAC, usage metering, Stripe webhooks & system health', () => {
  test('enforces RBAC permission boundaries by workspace role', () => {
    expect(hasPermission('viewer', 'view')).toBe(true);
    expect(hasPermission('viewer', 'run_tools')).toBe(false);
    expect(hasPermission('viewer', 'approve_tier3')).toBe(false);
    expect(hasPermission('operator', 'run_tools')).toBe(true);
    expect(hasPermission('operator', 'approve_tier3')).toBe(false);
    expect(hasPermission('admin', 'approve_tier3')).toBe(true);
    expect(hasPermission('admin', 'manage_billing')).toBe(false);
    expect(hasPermission('owner', 'manage_billing')).toBe(true);
  });

  test('registers local account, rejects bad password, sets owner cookie on login, and isolates members', async () => {
    const harness = createHarness();

    const account = dataOf(
      await call<AccountProfile>(harness.app, 'POST', '/api/auth/register', {
        as: ALICE,
        body: { email: 'Founder@Nuance.ai', displayName: 'Alice Founder', password: 'correct-horse-battery' },
      }),
    );
    expect(account.email).toBe('founder@nuance.ai');
    expect(account.role).toBe('owner');

    const dup = await call(harness.app, 'POST', '/api/auth/register', {
      as: BOB,
      body: { email: 'founder@nuance.ai', displayName: 'Fake', password: 'correct-horse-battery' },
    });
    expect(dup.status).toBe(409);
    expect(errorOf(dup)).toBe('conflict');

    const badLogin = await call(harness.app, 'POST', '/api/auth/login', {
      body: { email: 'founder@nuance.ai', password: 'wrong-password' },
    });
    expect(badLogin.status).toBe(401);
    expect(errorOf(badLogin)).toBe('unauthorized');

    const goodLogin = await call<AccountProfile>(harness.app, 'POST', '/api/auth/login', {
      body: { email: 'founder@nuance.ai', password: 'correct-horse-battery' },
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.response.headers.get('set-cookie')).toContain(`${OWNER_COOKIE}=${ALICE}`);

    const member = dataOf(
      await call<WorkspaceMember>(harness.app, 'POST', '/api/auth/members', {
        as: ALICE,
        body: { email: 'ops@nuance.ai', role: 'operator' },
      }),
    );
    const updated = dataOf(
      await call<WorkspaceMember>(harness.app, 'PATCH', `/api/auth/members/${member.id}`, {
        as: ALICE,
        body: { role: 'admin' },
      }),
    );
    expect(updated.role).toBe('admin');

    // BOB cannot modify ALICE's member.
    const bobDenied = await call(harness.app, 'DELETE', `/api/auth/members/${member.id}`, { as: BOB });
    expect(bobDenied.status).toBe(403);
    expect(errorOf(bobDenied)).toBe('not_shared');

    const me = dataOf(await call<AuthSessionOverview>(harness.app, 'GET', '/api/auth/me', { as: ALICE }));
    expect(me.account?.email).toBe('founder@nuance.ai');
    expect(me.members).toHaveLength(1);
    expect(me.permissions).toContain('manage_billing');
  });

  test('meters LLM turns and enforces monthly plan quota with 429 quota_exceeded', async () => {
    const harness = createHarness();
    harness.billing.setPlan(ALICE, 'free_local', { customTurnQuota: 1 });

    const convo = dataOf(
      await call<ConversationDetail>(harness.app, 'POST', '/api/conversations', {
        as: ALICE,
        body: { personaId: 'mara' },
      }),
    );

    const firstTurn = await send(harness.app, 'POST', `/api/conversations/${convo.id}/turns`, {
      as: ALICE,
      body: { text: 'Hello Mara, check usage metering.' },
    });
    expect(firstTurn.status).toBe(200);
    await firstTurn.text();

    const overview = dataOf(await call<BillingOverview>(harness.app, 'GET', '/api/billing', { as: ALICE }));
    expect(overview.usage.totals.llm_turns).toBe(1);

    const blockedTurn = await call(harness.app, 'POST', `/api/conversations/${convo.id}/turns`, {
      as: ALICE,
      body: { text: 'Second turn exceeding quota.' },
    });
    expect(blockedTurn.status).toBe(429);
    expect(errorOf(blockedTurn)).toBe('quota_exceeded');

    await call(harness.app, 'POST', '/api/billing/checkout', {
      as: ALICE,
      body: { planTier: 'pro' },
    });

    const thirdTurn = await send(harness.app, 'POST', `/api/conversations/${convo.id}/turns`, {
      as: ALICE,
      body: { text: 'Upgraded plan lets this through.' },
    });
    expect(thirdTurn.status).toBe(200);
    await thirdTurn.text();
  });

  test('verifies Stripe webhook HMAC-SHA256 signature and deduplicates replayed events idempotently', async () => {
    const webhookSecret = 'whsec_test_tandem_secret';
    const harness = createHarness({ stripeWebhookSecret: webhookSecret });

    const payload = JSON.stringify({
      id: 'evt_tandem_upgrade_001',
      type: 'checkout.session.completed',
      data: {
        object: {
          customer: 'cus_12345',
          subscription: 'sub_67890',
          metadata: {
            ownerId: ALICE,
            planTier: 'business',
          },
        },
      },
    });

    const bad = await call(harness.app, 'POST', '/api/billing/webhook/stripe', {
      rawBody: payload,
      headers: { 'stripe-signature': 't=12345,v1=deadbeef' },
    });
    expect(bad.status).toBe(403);
    expect(errorOf(bad)).toBe('not_shared');

    const nowSec = Math.floor(Date.now() / 1000);
    const sig = computeStripeSignature(payload, webhookSecret, nowSec);

    const first = dataOf(
      await call<{ received: boolean; duplicate: boolean }>(harness.app, 'POST', '/api/billing/webhook/stripe', {
        rawBody: payload,
        headers: { 'stripe-signature': sig },
      }),
    );
    expect(first).toEqual({ received: true, duplicate: false });

    const aliceBilling = dataOf(await call<BillingOverview>(harness.app, 'GET', '/api/billing', { as: ALICE }));
    expect(aliceBilling.subscription.planTier).toBe('business');
    expect(aliceBilling.subscription.stripeCustomerId).toBe('cus_12345');

    const replay = dataOf(
      await call<{ received: boolean; duplicate: boolean }>(harness.app, 'POST', '/api/billing/webhook/stripe', {
        rawBody: payload,
        headers: { 'stripe-signature': sig },
      }),
    );
    expect(replay).toEqual({ received: true, duplicate: true });
  });

  test('reports system health on /api/billing/health while preserving /api/status contract', async () => {
    const harness = createHarness();

    const status = dataOf(await call<ServerStatus>(harness.app, 'GET', '/api/status'));
    expect(Object.keys(status).sort()).toEqual(['brain', 'sessionMinutes']);

    const health = dataOf(await call<SystemHealthReport>(harness.app, 'GET', '/api/billing/health', { as: ALICE }));
    expect(health.dbOk).toBe(true);
    expect(health.auditChain?.valid).toBe(true);
    expect(health.subscription.planTier).toBe('free_local');
  });
});
