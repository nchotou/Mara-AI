import Anthropic from '@anthropic-ai/sdk';
import { describeError } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { buildMessages, buildSystemPrompt, REFUSAL_LINE, supportsServerFallback } from './prompt.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { Brain, BrainTurn } from './types.ts';

/** Room for a spoken reply plus the model's brief thinking. */
const MAX_TOKENS = 4000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** These messages can reach the settings page, so they never repeat what the SDK said. */
export const NO_CREDENTIALS = 'No Claude credentials were found.';

export interface ClaudeBrainOptions {
  model: string;
  /** Whether camera frames are passed on. On unless switched off. */
  sees?: boolean;
  logger: Logger;
  /** Injected so tests never build a real API client. */
  createClient?: () => Anthropic;
}

/** Maps SDK errors onto the two cases the caller handles differently. */
function translateError(error: unknown): unknown {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    (error instanceof Error && error.name === 'WorkloadIdentityError')
  ) {
    return new BrainUnavailableError('Claude rejected or expired the configured credentials.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new BrainBusyError('Claude is rate limiting this account.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new BrainBusyError('Claude could not be reached.');
  }
  if (error instanceof Anthropic.APIError && typeof error.status === 'number' && error.status >= 500) {
    return new BrainBusyError(`Claude returned ${error.status}.`);
  }
  return error;
}

export function createClaudeBrain({ model, sees = true, logger, createClient = () => new Anthropic() }: ClaudeBrainOptions): Brain {
  // The SDK resolves credentials itself: ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN,
  // or an `ant auth login` profile.
  let client: Anthropic | undefined;
  const getClient = (): Anthropic => {
    try {
      client ??= createClient();
      return client;
    } catch (error) {
      logger.warn('Could not set up the Claude client', { error: describeError(error) });
      throw new BrainUnavailableError(NO_CREDENTIALS);
    }
  };
  const useFallback = supportsServerFallback(model);

  return {
    status: () => ({ provider: 'claude', label: 'Claude', model, sees, destination: 'Anthropic’s API', note: `Replies come from ${model}.` }),

    async *reply(turn: BrainTurn) {
      let spoke = false;
      try {
        const stream = getClient().beta.messages.stream(
          {
            model,
            max_tokens: MAX_TOKENS,
            // Low effort keeps time-to-first-word short; replies are a few sentences.
            output_config: { effort: 'low' },
            cache_control: { type: 'ephemeral' },
            system: buildSystemPrompt(turn.persona, turn.contextPrompt),
            messages: buildMessages(turn.history, turn.userText, sees ? turn.frame : undefined),
            // If a safety classifier declines, the API retries on a fallback model in the same call.
            ...(useFallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
          },
          { signal: turn.signal },
        );

        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            spoke = true;
            yield event.delta.text;
          }
        }

        const final = await stream.finalMessage();
        if (final.stop_reason === 'refusal') {
          logger.warn('Claude declined a turn', { category: final.stop_details?.category ?? null });
          if (!spoke) yield REFUSAL_LINE;
        }
      } catch (error) {
        if (turn.signal.aborted) return;
        const translated = translateError(error);
        // The translated error carries wording safe to show; the SDK's own stays in the log.
        if (translated !== error) logger.warn('Claude request failed', { error: describeError(error) });
        throw translated;
      }
    },
  };
}
