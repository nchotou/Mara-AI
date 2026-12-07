import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CLAUDE_MODEL } from '../config.ts';
import type { BrainMode } from '../config.ts';
import { describeError } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { resolveChatEndpoint, sendsKeyUnencrypted } from './providers.ts';
import type { ChatEndpoint, ChatSettings } from './providers.ts';
import { createScriptedBrain } from './scripted.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { Brain } from './types.ts';

export const CLAUDE_SETUP_HINT = 'Run "ant auth login" or set ANTHROPIC_API_KEY, then restart the server.';

/** Whether the Anthropic SDK is likely to find credentials on this machine. */
export function hasClaudeCredentials(env: NodeJS.ProcessEnv, pathExists: (path: string) => boolean = existsSync): boolean {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) return true;
  const profileDirs = [join(homedir(), '.config', 'anthropic'), ...(env.APPDATA ? [join(env.APPDATA, 'anthropic')] : [])];
  return profileDirs.some(pathExists);
}

const SEE_THE_LOG = 'The server log says why.';

export interface FallbackOptions {
  logger: Logger;
  /**
   * Whether the status may say why the primary is not answering. Any visitor
   * can read the status, so this is off wherever strangers can reach the server.
   */
  revealProblems: boolean;
}

/**
 * Uses `primary` until it proves unusable (bad or missing credentials), then
 * `fallback` from that turn on. Any other failure is the caller's to hear
 * about: it is rethrown, never papered over with a reply from the fallback,
 * which would be stored as if the persona had said it.
 */
export function withFallback(primary: Brain, fallback: Brain, { logger, revealProblems }: FallbackOptions): Brain {
  let unavailableReason: string | null = null;

  return {
    status() {
      if (unavailableReason === null) return primary.status();
      const note = revealProblems
        ? `${unavailableReason} Using the demo brain. ${CLAUDE_SETUP_HINT}`
        : `Using the demo brain: the configured one is not answering. ${SEE_THE_LOG}`;
      return { ...fallback.status(), note };
    },

    async *reply(turn) {
      if (unavailableReason !== null) {
        yield* fallback.reply(turn);
        return;
      }
      let spoke = false;
      try {
        for await (const delta of primary.reply(turn)) {
          spoke = true;
          yield delta;
        }
        return;
      } catch (error) {
        if (turn.signal.aborted) return;
        if (!(error instanceof BrainUnavailableError)) throw error;
        logger.error('Primary brain is unavailable', { error: describeError(error), spoke });
        unavailableReason = error.message;
        // A reply already under way cannot be restarted in another voice.
        if (spoke) throw error;
      }
      yield* fallback.reply(turn);
    },
  };
}

export interface NoFallbackOptions {
  /** What to check when the brain stops working. */
  setupHint: string;
  /** See `FallbackOptions.revealProblems`. */
  revealProblems: boolean;
}

interface Problem {
  reason: string;
  /** True when it will not clear without a change of settings. */
  lasting: boolean;
}

function problemNote(problem: Problem, { setupHint, revealProblems }: NoFallbackOptions): string {
  if (!revealProblems) return `${problem.lasting ? 'Replies are failing.' : 'The last reply failed.'} ${SEE_THE_LOG}`;
  return problem.lasting
    ? `${problem.reason} Replies will fail until this is fixed. ${setupHint}`
    : `${problem.reason} The last reply failed for that reason; it may pass on its own.`;
}

/**
 * `primary` with no stand-in: a turn it cannot answer fails. The status says
 * so, and why where that may be shown, until a reply gets through again.
 */
export function withoutFallback(primary: Brain, options: NoFallbackOptions): Brain {
  let problem: Problem | null = null;

  return {
    status() {
      if (problem === null) return primary.status();
      return { ...primary.status(), note: problemNote(problem, options) };
    },

    async *reply(turn) {
      let spoke = false;
      try {
        for await (const delta of primary.reply(turn)) {
          spoke = true;
          yield delta;
        }
      } catch (error) {
        if (error instanceof BrainUnavailableError) problem = { reason: error.message, lasting: true };
        else if (error instanceof BrainBusyError) problem = { reason: error.message, lasting: false };
        throw error;
      }
      // A caller who hung up, or a reply with nothing in it, proves nothing about the fix.
      if (spoke) problem = null;
    },
  };
}

/** What the Claude brain is built with. */
export interface ClaudeChoice {
  model: string;
  /** Whether camera frames are passed on. */
  sees: boolean;
}

export interface BrainFactoryOptions {
  mode: BrainMode;
  settings: ChatSettings;
  env: NodeJS.ProcessEnv;
  logger: Logger;
  /** See `FallbackOptions.revealProblems`. */
  revealProblems: boolean;
  /** Injected so tests never construct a real API client. */
  createClaude: (choice: ClaudeChoice) => Brain;
  createChat: (endpoint: ChatEndpoint) => Brain;
  pathExists?: (path: string) => boolean;
}

/**
 * Builds the brain the settings ask for. Throws when a chat brain was asked
 * for by name and the key it needs is missing, so the server does not start
 * half set up.
 */
export function createBrain(options: BrainFactoryOptions): Brain {
  const { mode, settings, env, logger, revealProblems, createClaude, createChat, pathExists } = options;
  if (mode === 'scripted') return createScriptedBrain();
  if (mode === 'auto' || mode === 'claude') {
    const choice: ClaudeChoice = { model: settings.model ?? DEFAULT_CLAUDE_MODEL, sees: settings.vision ?? true };
    // Asking for a brain by name means wanting to know when it is not answering.
    if (mode === 'claude') return withoutFallback(createClaude(choice), { setupHint: CLAUDE_SETUP_HINT, revealProblems });
    if (!hasClaudeCredentials(env, pathExists)) {
      return createScriptedBrain({ note: `Demo brain: no Claude credentials found. ${CLAUDE_SETUP_HINT}` });
    }
    return withFallback(createClaude(choice), createScriptedBrain(), { logger, revealProblems });
  }

  const endpoint = resolveChatEndpoint(mode, settings, env);
  // The address is the operator's business, so it is recorded here and kept out of what callers are shown.
  logger.info('Chat brain route', { brain: endpoint.label, address: endpoint.baseUrl, model: endpoint.model });
  if (sendsKeyUnencrypted(endpoint)) {
    logger.warn('The key and every conversation for this brain cross the network over plain http, as TANDEM_ALLOW_PLAIN_HTTP allows.', {
      brain: endpoint.label,
      address: endpoint.baseUrl,
    });
  }
  return withoutFallback(createChat(endpoint), { setupHint: endpoint.setupHint, revealProblems });
}
