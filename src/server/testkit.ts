import type { Hono } from 'hono';
import { parseSse } from '../shared/sse.ts';
import type { ApiResponse, TurnEvent } from '../shared/types.ts';
import { createAgentRepo } from './agentsRepo.ts';
import type { AgentRepo } from './agentsRepo.ts';
import { createApp } from './app.ts';
import { createAuthRepo } from './auth/authRepo.ts';
import type { AuthRepo } from './auth/authRepo.ts';
import { createAvatarSidecarClient } from './avatars/sidecarClient.ts';
import type { AvatarSidecarClient } from './avatars/sidecarClient.ts';
import { createAvatarRepo } from './avatarsRepo.ts';
import type { AvatarRepo } from './avatarsRepo.ts';
import { createBillingRepo } from './billing/billingRepo.ts';
import type { BillingRepo } from './billing/billingRepo.ts';
import type { Brain, BrainTurn } from './brain/types.ts';
import { createChannelGateway } from './channels/channelGateway.ts';
import type { ChannelGateway } from './channels/channelGateway.ts';
import { createChannelRepo } from './channels/channelsRepo.ts';
import type { ChannelRepo } from './channels/channelsRepo.ts';
import { IN_MEMORY, openDatabase } from './db.ts';
import type { AppDeps } from './deps.ts';
import type { AppEnv } from './http.ts';
import { silentLogger } from './logger.ts';
import { createMemoryRepo } from './memoryRepo.ts';
import type { MemoryRepo } from './memoryRepo.ts';
import { createOrchestrator } from './orchestrator/orchestrator.ts';
import type { Orchestrator } from './orchestrator/orchestrator.ts';
import { OWNER_COOKIE } from './owner.ts';
import { createPacksRepo } from './packs/packsRepo.ts';
import type { PacksRepo } from './packs/packsRepo.ts';
import { createConversationRepo } from './repo.ts';
import type { ConversationRepo } from './repo.ts';
import { createSkillRepo } from './skillsRepo.ts';
import type { SkillRepo } from './skillsRepo.ts';
import { createToolSystem } from './tools/executor.ts';
import type { ToolSystem } from './tools/executor.ts';
import { createVoiceEngine } from './voice/voiceEngine.ts';
import type { VoiceEngine } from './voice/voiceEngine.ts';
import { createVoiceRepo } from './voice/voiceRepo.ts';
import { createTradingRepo } from './trading/tradingRepo.ts';
import type { TradingRepo } from './trading/tradingRepo.ts';
import type { VoiceRepo } from './voice/voiceRepo.ts';
import { createBrowserWorker } from './workers/browserWorker.ts';
import { createOsBridge } from './workers/osBridge.ts';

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
    status: () => ({ provider: 'scripted', label: 'Demo', model: null, sees: false, destination: null, note: 'fake' }),
    reply(turn) {
      turns.push(turn);
      return run(turn);
    },
  };
}

export interface Harness {
  app: Hono<AppEnv>;
  repo: ConversationRepo;
  agents: AgentRepo;
  memories: MemoryRepo;
  skills: SkillRepo;
  tools: ToolSystem;
  avatars: AvatarRepo;
  avatarSidecar: AvatarSidecarClient;
  voiceProfiles: VoiceRepo;
  voiceEngine: VoiceEngine;
  trading: TradingRepo;
  channels: ChannelRepo;
  channelGateway: ChannelGateway;
  packs: PacksRepo;
  orchestrator: Orchestrator;
  auth: AuthRepo;
  billing: BillingRepo;
  brain: FakeBrain;
}

export function createHarness(overrides: Partial<AppDeps> & { brain?: FakeBrain } = {}): Harness {
  const db = openDatabase(IN_MEMORY);
  const repo = overrides.repo ?? createConversationRepo(db);
  const agents = overrides.agents ?? createAgentRepo(db);
  const memories = overrides.memories ?? createMemoryRepo(db);
  const skills = overrides.skills ?? createSkillRepo(db);
  const avatars = overrides.avatars ?? createAvatarRepo(db);
  const avatarSidecar = overrides.avatarSidecar ?? createAvatarSidecarClient(null);
  const voiceProfiles = overrides.voiceProfiles ?? createVoiceRepo(db);
  const trading = overrides.trading ?? createTradingRepo(db);
  const voiceEngine = overrides.voiceEngine ?? createVoiceEngine({});
  const channels = overrides.channels ?? createChannelRepo(db);
  const packs = overrides.packs ?? createPacksRepo(db);
  const auth = overrides.auth ?? createAuthRepo(db);
  const billing = overrides.billing ?? createBillingRepo(db);
  const tools =
    overrides.tools ??
    createToolSystem({
      db,
      memories,
      billing,
      browser: createBrowserWorker({
        fetchImpl: async () => new Response('<html><title>Mock Page</title><body>Mock body content</body></html>', { status: 200 }),
        openUrlImpl: async () => {},
      }),
      osBridge: createOsBridge({
        launchAppImpl: async () => {},
      }),
    });
  const brain = overrides.brain ?? fakeBrain();
  const channelGateway =
    overrides.channelGateway ?? createChannelGateway({ repo, agents, memories, skills, tools, channels, brain, logger: silentLogger });
  const orchestrator =
    overrides.orchestrator ?? createOrchestrator({ packs, agents, skills, tools, billing, brain, logger: silentLogger });
  const app = createApp({
    logger: silentLogger,
    sessionMinutes: 10,
    ...overrides,
    repo,
    agents,
    memories,
    skills,
    tools,
    avatars,
    avatarSidecar,
    voiceProfiles,
    voiceEngine,
    trading,
    channels,
    channelGateway,
    packs,
    orchestrator,
    auth,
    billing,
    brain,
  });
  return {
    app,
    repo,
    agents,
    memories,
    skills,
    tools,
    avatars,
    avatarSidecar,
    voiceProfiles,
    voiceEngine,
    trading,
    channels,
    channelGateway,
    packs,
    orchestrator,
    auth,
    billing,
    brain,
  };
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
