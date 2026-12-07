import type { IncomingMessage } from 'node:http';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiResponse } from '../shared/types.ts';

export interface AppEnv {
  /** Set by the Node adapter; absent when the app is called directly in tests. */
  Bindings: { incoming?: IncomingMessage };
  Variables: { ownerId: string };
}

export type AppContext = Context<AppEnv>;

/** Machine-readable error codes; the browser maps them to copy. */
export type ApiErrorCode =
  | 'invalid_request'
  | 'not_shared'
  | 'rate_limited'
  | 'over_budget'
  | 'ended'
  | 'busy'
  | 'full'
  | 'bad_origin'
  | 'too_large'
  | 'not_found'
  | 'server_error'
  | 'kill_switch_active'
  | 'confirmation_required'
  | 'conflict'
  | 'unauthorized'
  | 'forbidden'
  | 'quota_exceeded';

export function ok<T>(c: AppContext, data: T, status: ContentfulStatusCode = 200): Response {
  const body: ApiResponse<T> = { success: true, data };
  return c.json(body, status);
}

export function fail(c: AppContext, status: ContentfulStatusCode, error: ApiErrorCode): Response {
  const body: ApiResponse<never> = { success: false, error };
  return c.json(body, status);
}

/** Parses a JSON body, or returns undefined when it is missing or malformed. */
export async function readJson(c: AppContext): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/** The socket address, which a caller cannot change the way they can a cookie. */
export function clientAddress(c: AppContext): string {
  return c.env?.incoming?.socket?.remoteAddress ?? 'local';
}
