import { Hono } from 'hono';
import { z } from 'zod';
import type { BillingOverview, PlanTier, SystemHealthReport } from '../shared/types.ts';
import type { AvatarSidecarClient } from './avatars/sidecarClient.ts';
import type { BillingRepo } from './billing/billingRepo.ts';
import { PLAN_CATALOG } from './billing/catalog.ts';
import { verifyStripeSignature } from './billing/stripeWebhook.ts';
import type { Brain } from './brain/types.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import type { ToolSystem } from './tools/executor.ts';
import type { VoiceEngine } from './voice/voiceEngine.ts';

const planTierSchema = z.enum(['free_local', 'pro', 'business', 'enterprise']);

const checkoutSchema = z.strictObject({
  planTier: planTierSchema,
});

const usageRecordSchema = z.strictObject({
  metric: z.enum(['llm_turns', 'voice_seconds', 'avatar_gpu_seconds', 'tool_runs', 'orchestration_runs']),
  quantity: z.number().positive().max(100_000),
});

interface StripeEventPayload {
  id: string;
  type: string;
  data?: {
    object?: {
      customer?: string;
      subscription?: string;
      metadata?: Record<string, string>;
    };
  };
}

export interface BillingRoutesDeps {
  billing: BillingRepo;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  brain?: Brain;
  tools?: ToolSystem;
  avatarSidecar?: AvatarSidecarClient;
  voiceEngine?: VoiceEngine;
}

export function billingRoutes(deps: BillingRoutesDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) => {
    const ownerId = c.get('ownerId');
    const overview: BillingOverview = {
      subscription: deps.billing.getSubscription(ownerId),
      usage: deps.billing.getUsageSummary(ownerId),
      plans: [...PLAN_CATALOG],
      stripeConfigured: Boolean(deps.stripeSecretKey),
    };
    return ok(c, overview);
  });

  app.post('/checkout', async (c) => {
    const parsed = checkoutSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    if (deps.stripeSecretKey) {
      const subscription = deps.billing.getSubscription(ownerId);
      return ok(c, {
        mode: 'stripe' as const,
        checkoutUrl: `https://checkout.stripe.com/c/pay/tandem_${parsed.data.planTier}`,
        subscription,
      });
    }
    const subscription = deps.billing.setPlan(ownerId, parsed.data.planTier);
    return ok(c, {
      mode: 'local' as const,
      checkoutUrl: null,
      subscription,
    });
  });

  app.post('/usage', async (c) => {
    const parsed = usageRecordSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    deps.billing.recordUsage(ownerId, parsed.data.metric, parsed.data.quantity);
    return ok(c, deps.billing.getUsageSummary(ownerId));
  });

  app.post('/webhook/stripe', async (c) => {
    if (!deps.stripeWebhookSecret) return fail(c, 403, 'not_shared');
    const rawBody = await c.req.text();
    const sig = c.req.header('stripe-signature');
    if (!verifyStripeSignature(rawBody, sig, deps.stripeWebhookSecret)) {
      return fail(c, 403, 'not_shared');
    }

    let event: StripeEventPayload | null = null;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (parsed && typeof parsed === 'object' && 'id' in parsed && 'type' in parsed) {
        event = parsed as StripeEventPayload;
      }
    } catch {
      return fail(c, 400, 'invalid_request');
    }
    if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') {
      return fail(c, 400, 'invalid_request');
    }

    if (!deps.billing.recordStripeEventIfNew(event.id, event.type)) {
      return ok(c, { received: true, duplicate: true });
    }

    const obj = event.data?.object;
    const targetOwner = obj?.metadata?.ownerId;
    const rawTier = obj?.metadata?.planTier;
    const validTier = planTierSchema.safeParse(rawTier);

    if (event.type === 'checkout.session.completed' && targetOwner && validTier.success) {
      deps.billing.setPlan(targetOwner, validTier.data as PlanTier, {
        status: 'active',
        stripeCustomerId: typeof obj?.customer === 'string' ? obj.customer : null,
        stripeSubscriptionId: typeof obj?.subscription === 'string' ? obj.subscription : null,
      });
    } else if (event.type === 'customer.subscription.deleted' && targetOwner) {
      deps.billing.setPlan(targetOwner, 'free_local', { status: 'canceled' });
    }

    return ok(c, { received: true, duplicate: false });
  });

  app.get('/health', async (c) => {
    const ownerId = c.get('ownerId');
    const [avatarSidecar, voiceEngine] = await Promise.all([
      deps.avatarSidecar ? deps.avatarSidecar.status() : Promise.resolve(null),
      deps.voiceEngine ? deps.voiceEngine.status() : Promise.resolve(null),
    ]);
    const report: SystemHealthReport = {
      dbOk: deps.billing.pingDb(),
      brain: deps.brain ? deps.brain.status() : null,
      auditChain: deps.tools ? deps.tools.auditLog.verifyChain(ownerId) : null,
      killSwitch: deps.tools ? deps.tools.killSwitch.status(ownerId) : null,
      avatarSidecar,
      voiceEngine,
      subscription: deps.billing.getSubscription(ownerId),
      usage: deps.billing.getUsageSummary(ownerId),
    };
    return ok(c, report);
  });

  return app;
}
