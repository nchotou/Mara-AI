import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { BrainMode } from '../config.ts';
import { describeError } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { createScriptedBrain } from './scripted.ts';
import { BrainUnavailableError } from './types.ts';
import type { Brain } from './types.ts';

export const SETUP_HINT = 'Run "ant auth login" or set ANTHROPIC_API_KEY, then restart the server.';

/** Whether the Anthropic SDK is likely to find credentials on this machine. */
export function hasClaudeCredentials(env: NodeJS.ProcessEnv, pathExists: (path: string) => boolean = existsSync): boolean {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) return true;
  const profileDirs = [join(homedir(), '.config', 'anthropic'), ...(env.APPDATA ? [join(env.APPDATA, 'anthropic')] : [])];
  return profileDirs.some(pathExists);
}

/**
 * Uses `primary` until it proves unusable (bad or missing credentials), then
 * `fallback` from that turn on. Any other failure is the caller's to hear
 * about: it is rethrown, never papered over with a reply from the fallback,
 * which would be stored as if the persona had said it.
 */
export function withFallback(primary: Brain, fallback: Brain, logger: Logger): Brain {
  let unavailableReason: string | null = null;

  return {
    status() {
      if (unavailableReason === null) return primary.status();
      return { ...fallback.status(), note: `${unavailableReason} Using the demo brain. ${SETUP_HINT}` };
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

/**
 * `primary` with no stand-in: a turn it cannot answer fails. The status says
 * why for as long as the provider stays unusable.
 */
export function withoutFallback(primary: Brain): Brain {
  let unavailableReason: string | null = null;

  return {
    status() {
      if (unavailableReason === null) return primary.status();
      return { ...primary.status(), note: `${unavailableReason} Replies will fail until this is fixed. ${SETUP_HINT}` };
    },

    async *reply(turn) {
      try {
        yield* primary.reply(turn);
        unavailableReason = null;
      } catch (error) {
        if (error instanceof BrainUnavailableError) unavailableReason = error.message;
        throw error;
      }
    },
  };
}

export interface BrainFactoryOptions {
  mode: BrainMode;
  model: string;
  env: NodeJS.ProcessEnv;
  logger: Logger;
  /** Injected so tests never construct a real API client. */
  createClaude: (model: string) => Brain;
  pathExists?: (path: string) => boolean;
}

export function createBrain({ mode, model, env, logger, createClaude, pathExists }: BrainFactoryOptions): Brain {
  if (mode === 'scripted') return createScriptedBrain();
  // Asking for Claude outright means wanting to know when it is not answering.
  if (mode === 'claude') return withoutFallback(createClaude(model));
  if (!hasClaudeCredentials(env, pathExists)) {
    return createScriptedBrain({ note: `Demo brain: no Claude credentials found. ${SETUP_HINT}` });
  }
  return withFallback(createClaude(model), createScriptedBrain(), logger);
}
