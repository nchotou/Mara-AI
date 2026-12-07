export type BrainMode = 'auto' | 'claude' | 'scripted';

export interface ServerConfig {
  port: number;
  /** Interface to listen on; loopback unless told otherwise. */
  host: string;
  production: boolean;
  dbPath: string;
  brainMode: BrainMode;
  model: string;
  sessionMinutes: number;
  /** Ceiling on replies per hour across every caller, so a flood cannot run up a model bill. */
  turnsPerHour: number;
}

export const DEFAULT_MODEL = 'claude-opus-5-5';
const DEFAULT_PORT = 5180;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_SESSION_MINUTES = 10;
const MAX_SESSION_MINUTES = 120;
const DEFAULT_TURNS_PER_HOUR = 600;
const MAX_TURNS_PER_HOUR = 100_000;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

function parseBrainMode(raw: string | undefined): BrainMode {
  const value = (raw ?? 'auto').trim().toLowerCase();
  if (value === 'auto' || value === 'claude' || value === 'scripted') return value;
  throw new Error(`TANDEM_BRAIN must be auto, claude, or scripted; got "${raw}".`);
}

/** Reads and validates settings once at startup so a bad value fails fast. */
export function loadConfig(env: NodeJS.ProcessEnv, argv: readonly string[] = []): ServerConfig {
  const production = argv.includes('--production') || env.NODE_ENV === 'production';
  return {
    port: parseIntInRange(env.PORT, DEFAULT_PORT, 1, 65535, 'PORT'),
    host: parseHost(env.TANDEM_HOST, production),
    production,
    dbPath: env.TANDEM_DB?.trim() || 'data/tandem.db',
    brainMode: parseBrainMode(env.TANDEM_BRAIN),
    model: env.TANDEM_MODEL?.trim() || DEFAULT_MODEL,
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
