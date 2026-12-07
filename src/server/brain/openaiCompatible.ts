import OpenAI from 'openai';
import { describeError } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { buildChatMessages, REFUSAL_LINE } from './prompt.ts';
import { OPENAI_BASE_URL } from './providers.ts';
import type { ChatEndpoint } from './providers.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { Brain, BrainTurn } from './types.ts';

/**
 * A brain behind any service that speaks OpenAI's chat-completions protocol:
 * OpenAI itself, or an OmniRoute gateway in front of ChatGPT, Cursor,
 * Antigravity and others.
 */

/** Room for a spoken reply plus whatever reasoning the model does first. */
const MAX_COMPLETION_TOKENS = 4000;
/** A live call should hear about a stuck request, not wait out the SDK's ten minutes. */
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_RETRIES = 1;
const OUT_OF_CREDIT = 'insufficient_quota';
const REDACTED = '[key]';
/** A token a service echoed back from the request's own Authorization header. */
const BEARER_TOKEN = /\bBearer\s+[^\s"',;]+/gi;

export interface ChatBrainOptions {
  endpoint: ChatEndpoint;
  logger: Logger;
  /** Injected so tests never build a real API client. */
  createClient?: (endpoint: ChatEndpoint) => OpenAI;
}

/** Builds the SDK client for an endpoint, taking nothing from the environment that the endpoint did not ask for. */
export function createChatClient(endpoint: ChatEndpoint): OpenAI {
  const isOpenAi = endpoint.baseUrl === OPENAI_BASE_URL;
  return new OpenAI({
    apiKey: endpoint.apiKey,
    baseURL: endpoint.baseUrl,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    // The SDK would turn on request logging if OPENAI_LOG said so, and a
    // request holds the conversation and any camera frame.
    logLevel: 'warn',
    adminAPIKey: null,
    webhookSecret: null,
    // The SDK would otherwise read an OpenAI organisation and project from the
    // environment and send them along, which only OpenAI itself should see.
    ...(isOpenAi ? {} : { organization: null, project: null }),
  });
}

/**
 * Turns whatever went wrong into an error whose wording is Tandem's own. The
 * message can reach the settings page and the log, so it never repeats what
 * the service said, which may include the key it was sent.
 */
function translateError(error: unknown, { label, model }: ChatEndpoint): Error {
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return new BrainUnavailableError(`${label} rejected the configured key.`);
  }
  if (error instanceof OpenAI.NotFoundError) {
    return new BrainUnavailableError(`${label} answered "not found" for the model "${model}". Check TANDEM_MODEL and the service address.`);
  }
  if (error instanceof OpenAI.RateLimitError) {
    return error.code === OUT_OF_CREDIT
      ? new BrainUnavailableError(`The account behind ${label} is out of credit.`)
      : new BrainBusyError(`${label} is rate limiting this account.`);
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return new BrainBusyError(`${label} could not be reached.`);
  }
  if (error instanceof OpenAI.APIError && typeof error.status === 'number') {
    if (error.status >= 500) return new BrainBusyError(`${label} returned ${error.status}.`);
    // Usually a setting the model does not take, such as a reasoning effort or an image.
    return new BrainUnavailableError(
      `${label} did not accept the request (${error.status}). Check TANDEM_MODEL, and try TANDEM_REASONING_EFFORT=off or TANDEM_VISION=off.`,
    );
  }
  return new Error(`${label} failed in a way Tandem did not expect.`);
}

type ChatRequest = OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming;

export function createChatBrain({ endpoint, logger, createClient = createChatClient }: ChatBrainOptions): Brain {
  const { provider, label, model, sees, destination, reasoningEffort } = endpoint;
  /** What the service said, for the log, with the key taken out in case it was echoed back. */
  const describe = (error: unknown): string =>
    describeError(error).replaceAll(endpoint.apiKey, REDACTED).replace(BEARER_TOKEN, `Bearer ${REDACTED}`);

  let client: OpenAI | undefined;
  const getClient = (): OpenAI => {
    try {
      client ??= createClient(endpoint);
      return client;
    } catch (error) {
      logger.warn(`Could not set up the ${label} client`, { error: describe(error) });
      throw new BrainUnavailableError(`${label} could not be set up.`);
    }
  };

  const requestFor = (turn: BrainTurn): ChatRequest => ({
    model,
    // A frame is dropped here, not just in the browser, for a brain that is not set up to see.
    messages: buildChatMessages(turn.persona, turn.history, turn.userText, sees ? turn.frame : undefined, turn.contextPrompt),
    stream: true,
    max_completion_tokens: MAX_COMPLETION_TOKENS,
    ...(reasoningEffort === null ? {} : { reasoning_effort: reasoningEffort }),
  });

  return {
    status: () => ({ provider, label, model, sees, destination, note: `Replies come from ${model} (${label}).` }),

    async *reply(turn: BrainTurn) {
      // Outside the try: a client that cannot be built has already been logged and reported in safe words.
      const chatClient = getClient();
      let spoke = false;
      let declined = false;
      let finishReason: string | null = null;
      try {
        const stream = await chatClient.chat.completions.create(requestFor(turn), { signal: turn.signal });
        for await (const chunk of stream) {
          // A gateway may send chunks with no choice, or a choice with no delta.
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          const text = choice.delta?.content;
          if (text) {
            spoke = true;
            yield text;
          }
          if (choice.delta?.refusal || choice.finish_reason === 'content_filter') declined = true;
          finishReason = choice.finish_reason ?? finishReason;
        }
      } catch (error) {
        if (turn.signal.aborted) return;
        // The service's own wording stays here, in the log; what is thrown is safe to show.
        logger.warn(`${label} request failed`, { error: describe(error) });
        throw translateError(error, endpoint);
      }

      if (declined) {
        logger.warn(`${label} declined a turn`, { finishReason });
        if (!spoke) yield REFUSAL_LINE;
      } else if (!spoke) {
        logger.warn(`${label} ended a reply without a word`, { finishReason });
      } else if (finishReason === 'length') {
        logger.warn(`${label} cut a reply off at the length limit`, { finishReason });
      }
    },
  };
}
