import type { Hono } from 'hono';
import { parseSse } from '../shared/sse.ts';
import type { ApiResponse, TurnEvent } from '../shared/types.ts';
import { createApp } from './app.ts';
import type { Brain, BrainTurn } from './brain/types.ts';
import { IN_MEMORY, openDatabase } from './db.ts';
import type { AppDeps } from './deps.ts';
import type { AppEnv } from './http.ts';
import { silentLogger } from './logger.ts';
import { OWNER_COOKIE } from './owner.ts';
import { createConversationRepo } from './repo.ts';
import type { ConversationRepo } from './repo.ts';

/** Helpers shared by the server tests. */

export const ALICE = '11111111-1111-4111-8111-111111111111';
export const BOB = '22222222-2222-4222-8222-222222222222';
export const BASE_URL = 'http://tandem.test';

export type ReplyScript = (turn: BrainTurn) => AsyncIterable<string>;

export interface FakeBrain extends Brain {
  /** Every turn the brain was asked to answer, in order. */
  turns: BrainTurn[];
}

export function fakeBrain(script: ReplyScript | readonly string[] = ['Sure', ' thing.']): FakeBrain {
  const turns: BrainTurn[] = [];
  const run: ReplyScript =
    typeof script === 'function'
      ? script
      : async function* words() {
          yield* script;
        };
  return {
    turns,
    status: () => ({ provider: 'scripted', model: null, note: 'fake' }),
    reply(turn) {
      turns.push(turn);
      return run(turn);
    },
  };
}

export interface Harness {
  app: Hono<AppEnv>;
  repo: ConversationRepo;
  brain: FakeBrain;
}

export function createHarness(overrides: Partial<AppDeps> & { brain?: FakeBrain } = {}): Harness {
  const repo = overrides.repo ?? createConversationRepo(openDatabase(IN_MEMORY));
  const brain = overrides.brain ?? fakeBrain();
  const app = createApp({ logger: silentLogger, sessionMinutes: 10, ...overrides, repo, brain });
  return { app, repo, brain };
}

export interface CallOptions {
  as?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  /** Socket address the request appears to come from. */
  address?: string;
}

export interface CallResult<T> {
  status: number;
  response: Response;
  body: ApiResponse<T>;
}

function buildRequest(method: string, path: string, options: CallOptions): Request {
  const payload = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  return new Request(`${BASE_URL}${path}`, {
    method,
    body: payload,
    headers: {
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
      ...(options.as ? { cookie: `${OWNER_COOKIE}=${options.as}` } : {}),
      ...options.headers,
    },
  });
}

export async function send(app: Hono<AppEnv>, method: string, path: string, options: CallOptions = {}): Promise<Response> {
  const bindings = options.address ? { incoming: { socket: { remoteAddress: options.address } } } : {};
  return app.request(buildRequest(method, path, options), undefined, bindings as AppEnv['Bindings']);
}

export async function call<T>(app: Hono<AppEnv>, method: string, path: string, options: CallOptions = {}): Promise<CallResult<T>> {
  const response = await send(app, method, path, options);
  const body = (await response.json()) as ApiResponse<T>;
  return { status: response.status, response, body };
}

/** Unwraps a successful envelope, failing the test with the error code otherwise. */
export function dataOf<T>(result: CallResult<T>): T {
  if (!result.body.success) throw new Error(`Expected success, got ${result.status} ${result.body.error}`);
  return result.body.data;
}

export function errorOf<T>(result: CallResult<T>): string {
  if (result.body.success) throw new Error(`Expected an error, got ${result.status}`);
  return result.body.error;
}

export async function readEvents(response: Response): Promise<TurnEvent[]> {
  const { payloads } = parseSse(await response.text());
  return payloads.map((payload) => JSON.parse(payload) as TurnEvent);
}

export interface Gate {
  wait: Promise<void>;
  open(): void;
}

export function createGate(): Gate {
  let open: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open: () => open() };
}

export async function waitFor(condition: () => boolean, timeoutMs: number = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Condition was not met in time.');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
