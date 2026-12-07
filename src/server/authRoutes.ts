import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AuthSessionOverview } from '../shared/types.ts';
import type { AuthRepo } from './auth/authRepo.ts';
import { permissionsForRole } from './auth/rbac.ts';
import { fail, ok, readJson } from './http.ts';
import type { AppEnv } from './http.ts';
import { isUuid, OWNER_COOKIE } from './owner.ts';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

const registerSchema = z.strictObject({
  email: z.string().trim().email().max(120),
  displayName: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(128),
});

const loginSchema = z.strictObject({
  email: z.string().trim().email().max(120),
  password: z.string().min(1).max(128),
});

const workspaceRoleSchema = z.enum(['owner', 'admin', 'operator', 'viewer']);

const inviteMemberSchema = z.strictObject({
  email: z.string().trim().email().max(120),
  role: workspaceRoleSchema,
});

const updateMemberRoleSchema = z.strictObject({
  role: workspaceRoleSchema,
});

export function authRoutes(auth: AuthRepo): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get('/me', (c) => {
    const ownerId = c.get('ownerId');
    const account = auth.getAccountByOwner(ownerId);
    const role = account?.role ?? 'owner';
    const payload: AuthSessionOverview = {
      account,
      members: auth.listMembers(ownerId),
      permissions: permissionsForRole(role),
    };
    return ok(c, payload);
  });

  app.post('/register', async (c) => {
    const parsed = registerSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const result = auth.register(c.get('ownerId'), parsed.data);
    if (!result.ok) return fail(c, 409, 'conflict');
    return ok(c, result.account, 201);
  });

  app.post('/login', async (c) => {
    const parsed = loginSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const matched = auth.authenticate(parsed.data.email, parsed.data.password);
    if (!matched) return fail(c, 401, 'unauthorized');
    const overHttps = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    setCookie(c, OWNER_COOKIE, matched.ownerId, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: overHttps,
      path: '/',
      maxAge: ONE_YEAR_SECONDS,
    });
    return ok(c, matched.account);
  });

  app.get('/members', (c) => ok(c, auth.listMembers(c.get('ownerId'))));

  app.post('/members', async (c) => {
    const parsed = inviteMemberSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const result = auth.inviteMember(c.get('ownerId'), parsed.data);
    if (!result.ok) return fail(c, 409, 'conflict');
    return ok(c, result.member, 201);
  });

  app.patch('/members/:id', async (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    const parsed = updateMemberRoleSchema.safeParse(await readJson(c));
    if (!parsed.success) return fail(c, 400, 'invalid_request');
    const updated = auth.updateMemberRole(c.get('ownerId'), id, parsed.data.role);
    if (!updated) return fail(c, 403, 'not_shared');
    return ok(c, updated);
  });

  app.delete('/members/:id', (c) => {
    const id = c.req.param('id');
    if (!isUuid(id)) return fail(c, 403, 'not_shared');
    if (!auth.removeMember(c.get('ownerId'), id)) return fail(c, 403, 'not_shared');
    return ok(c, { id });
  });

  return app;
}
