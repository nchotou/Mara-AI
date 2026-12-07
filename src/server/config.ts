/** `auto` is Claude when its credentials exist, and the scripted demo otherwise. */
export const BRAIN_MODES = ['auto', 'claude', 'chatgpt', 'cursor', 'antigravity', 'omniroute', 'local', 'scripted'] as const;
export type BrainMode = (typeof BRAIN_MODES)[number];
/** The brains reached over an OpenAI-style chat API. */
export type ChatBrainMode = Exclude<BrainMode, 'auto' | 'claude' | 'scripted'>;

export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
/** `off` sends no reasoning setting at all, for services that do not know it. */
export type ReasoningSetting = ReasoningEffort | 'off';

export interface ServerConfig {
  port: number;
  /** Interface to listen on; loopback unless told otherwise. */
  host: string;
  production: boolean;
  dbPath: string;
  brainMode: BrainMode;
  /** Null leaves the choice to the brain's own default. */
  model: string | null;
  /** Whether camera frames go to the model. Null leaves it to the brain's own default. */
  vision: boolean | null;
  /** For the OpenAI-style brains. Null leaves it to the brain's own default. */
  reasoningEffort: ReasoningSetting | null;
  /** Where a local runtime listens. Ollama's OpenAI-compatible endpoint unless told otherwise. */
  localBaseUrl: string;
  sessionMinutes: number;
  /** Ceiling on replies per hour across every caller, so a flood cannot run up a model bill. */
  turnsPerHour: number;
}

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';
/** Ollama serves an OpenAI-compatible API under /v1 on this port. */
export const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1';
const DEFAULT_PORT = 5180;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_SESSION_MINUTES = 10;
const MAX_SESSION_MINUTES = 120;
const DEFAULT_TURNS_PER_HOUR = 600;
const MAX_TURNS_PER_HOUR = 100_000;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const SWITCH_ON: ReadonlySet<string> = new Set(['on', 'true', '1', 'yes']);
const SWITCH_OFF: ReadonlySet<string> = new Set(['off', 'false', '0', 'no']);
const REASONING_SETTINGS: readonly ReasoningSetting[] = [...REASONING_EFFORTS, 'off'];

/**
 * The development server hands out source files and anything else under the
 * project folder, so it only ever listens where this machine alone can reach it.
 */
function parseHost(raw: string | undefined, production: boolean): string {
  const host = raw?.trim() || DEFAULT_HOST;
  if (production || LOOPBACK_HOSTS.has(host.toLowerCase())) return host;
  throw new Error(
    `TANDEM_HOST "${host}" is reachable from other machines, which the development server does not allow. ` +
      'Run "npm run build" and "npm start" to serve Tandem on a network.',
  );
}

function parseIntInRange(raw: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}; got "${raw}".`);
  }
  return value;
}

/** "a, b, or c", for naming the accepted values in an error. */
function listChoices(choices: readonly string[]): string {
  return `${choices.slice(0, -1).join(', ')}, or ${choices.at(-1)}`;
}

function parseChoice<T extends string>(raw: string | undefined, choices: readonly T[], name: string): T | null {
  const value = raw?.trim().toLowerCase() ?? '';
  if (value === '') return null;
  const match = choices.find((choice) => choice === value);
  if (match === undefined) throw new Error(`${name} must be ${listChoices(choices)}; got "${raw}".`);
  return match;
}

/** Reads an on/off setting; null when it is not set. */
export function parseSwitch(raw: string | undefined, name: string): boolean | null {
  const value = raw?.trim().toLowerCase() ?? '';
  if (value === '') return null;
  if (SWITCH_ON.has(value)) return true;
  if (SWITCH_OFF.has(value)) return false;
  throw new Error(`${name} must be on or off; got "${raw}".`);
}

/** Reads and validates settings once at startup so a bad value fails fast. */
export function loadConfig(env: NodeJS.ProcessEnv, argv: readonly string[] = []): ServerConfig {
  const production = argv.includes('--production') || env.NODE_ENV === 'production';
  return {
    port: parseIntInRange(env.PORT, DEFAULT_PORT, 1, 65535, 'PORT'),
    host: parseHost(env.TANDEM_HOST, production),
    production,
    dbPath: env.TANDEM_DB?.trim() || 'data/tandem.db',
    brainMode: parseChoice(env.TANDEM_BRAIN, BRAIN_MODES, 'TANDEM_BRAIN') ?? 'auto',
    model: env.TANDEM_MODEL?.trim() || null,
    vision: parseSwitch(env.TANDEM_VISION, 'TANDEM_VISION'),
    reasoningEffort: parseChoice(env.TANDEM_REASONING_EFFORT, REASONING_SETTINGS, 'TANDEM_REASONING_EFFORT'),
    localBaseUrl: env.TANDEM_LOCAL_BASE_URL?.trim() || DEFAULT_LOCAL_BASE_URL,
    sessionMinutes: parseIntInRange(
      env.TANDEM_SESSION_MINUTES,
      DEFAULT_SESSION_MINUTES,
      1,
      MAX_SESSION_MINUTES,
      'TANDEM_SESSION_MINUTES',
    ),
    turnsPerHour: parseIntInRange(env.TANDEM_TURNS_PER_HOUR, DEFAULT_TURNS_PER_HOUR, 1, MAX_TURNS_PER_HOUR, 'TANDEM_TURNS_PER_HOUR'),
  };
}
