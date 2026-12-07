import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { fail } from './http.ts';
import type { AppEnv } from './http.ts';

export const OWNER_COOKIE = 'tandem_owner';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isUuid(value: string | undefined): value is string {
  return value !== undefined && UUID_PATTERN.test(value);
}

/**
 * There are no accounts. Each browser gets a random id in an httpOnly cookie,
 * and that id owns the conversations it starts.
 */
export function ownerSession(newId: () => string = randomUUID): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const existing = getCookie(c, OWNER_COOKIE);
    if (isUuid(existing)) {
      c.set('ownerId', existing);
      return next();
    }
    const ownerId = newId();
    const overHttps = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    setCookie(c, OWNER_COOKIE, ownerId, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: overHttps,
      path: '/',
      maxAge: ONE_YEAR_SECONDS,
    });
    c.set('ownerId', ownerId);
    return next();
  };
}

export interface OriginFacts {
  origin: string | undefined;
  fetchSite: string | undefined;
  /** Host the request was addressed to, including any port. */
  host: string;
}

/**
 * True when a browser request came from this app's own pages. Requests with
 * neither header come from non-browser clients, which cannot carry a victim's
 * cookie, so they pass.
 */
export function isSameOrigin({ origin, fetchSite, host }: OriginFacts): boolean {
  if (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Rejects state-changing requests that another site caused the browser to send. */
export function sameOriginOnly(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    const facts: OriginFacts = {
      origin: c.req.header('origin'),
      fetchSite: c.req.header('sec-fetch-site'),
      host: new URL(c.req.url).host,
    };
    if (!isSameOrigin(facts)) return fail(c, 403, 'bad_origin');
    return next();
  };
}
