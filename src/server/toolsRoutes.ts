import { Hono } from 'hono';
import type { AgentRepo } from './agentsRepo.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid } from './owner.ts';
import { approveExecutionSchema, executeToolSchema, killSwitchSchema, toolStatusQuerySchema } from './schemas.ts';
import { ToolRequestError } from './tools/executor.ts';
import type { ToolSystem } from './tools/executor.ts';

export function toolRoutes(tools: ToolSystem, agents?: AgentRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/', (c) =>
    ok(c, {
      tools: tools.registry.list(),
      killSwitch: tools.killSwitch.status(c.get('ownerId')),
    }),
  );

  app.get('/executions', (c) => {
    const rawStatus = c.req.query('status');
    const parsedStatus = rawStatus ? toolStatusQuerySchema.safeParse(rawStatus) : null;
    if (parsedStatus && !parsedStatus.success) return fail(c, 400, 'invalid_request');
    return ok(c, tools.auditLog.listByOwner(c.get('ownerId'), parsedStatus?.data));
  });

  app.get('/audit/verify', (c) => ok(c, tools.auditLog.verifyChain(c.get('ownerId'))));

  app.post('/execute', async (c) => {
    const parsed = executeToolSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    const agentId = parsed.data.agentId ?? 'mara';
    const agent = agents?.findForOwner(ownerId, agentId);
    const agentMaxTier = agent?.maxAutonomyTier ?? 1;

    try {
      const record = await tools.executor.requestExecution({
        ownerId,
        agentId,
        agentMaxTier,
        conversationId: parsed.data.conversationId ?? null,
        channel: parsed.data.channel ?? 'web',
        toolName: parsed.data.toolName,
        rawArgs: parsed.data.args ?? {},
      });
      return ok(c, record, record.status === 'pending_approval' ? 202 : 200);
    } catch (error) {
      if (error instanceof ToolRequestError) return fail(c, error.status as 400 | 403 | 409 | 429, error.code);
      throw error;
    }
  });

  app.post('/executions/:id/approve', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const body = (await readJson(c)) ?? {};
    const parsed = approveExecutionSchema.safeParse(body);
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    try {
      const record = await tools.executor.approveExecution(c.get('ownerId'), id, parsed.data.confirmCode);
      return ok(c, record);
    } catch (error) {
      if (error instanceof ToolRequestError) return fail(c, error.status as 400 | 403 | 409 | 429, error.code);
      throw error;
    }
  });

  app.post('/executions/:id/deny', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    try {
      const record = tools.executor.denyExecution(c.get('ownerId'), id);
      return ok(c, record);
    } catch (error) {
      if (error instanceof ToolRequestError) return fail(c, error.status as 400 | 403 | 409 | 429, error.code);
      throw error;
    }
  });

  app.post('/kill-switch', async (c) => {
    const parsed = killSwitchSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const ownerId = c.get('ownerId');
    const status = parsed.data.active
      ? tools.killSwitch.trigger(ownerId, parsed.data.reason ?? 'manual')
      : tools.killSwitch.reset(ownerId);
    return ok(c, status);
  });

  return app;
}
