import OpenAI from 'openai';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getPersona } from '../../shared/personas.ts';
import type { CameraFrame } from '../../shared/types.ts';
import { silentLogger } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { createChatBrain, createChatClient } from './openaiCompatible.ts';
import { REFUSAL_LINE } from './prompt.ts';
import type { ChatEndpoint } from './providers.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { BrainTurn } from './types.ts';

interface FakeReply {
  texts?: readonly string[];
  finishReason?: string;
  /** A refusal message in place of content, as newer models send it. */
  refusal?: string;
  /** Thrown once every text has been yielded. */
  failWith?: unknown;
  /** Thrown instead of returning a stream at all. */
  refuseWith?: unknown;
}

interface SentRequest {
  params: Record<string, unknown>;
  options: { signal?: AbortSignal };
}

const chunk = (delta: Record<string, unknown>, finishReason: string | null = null): unknown => ({ choices: [{ index: 0, delta, finish_reason: finishReason }] });

/** Stands in for the SDK client: one scripted stream per call, with every request recorded. */
function fakeClient(reply: FakeReply, sent: SentRequest[] = []): OpenAI {
  const create = async (params: Record<string, unknown>, options: { signal?: AbortSignal }): Promise<unknown> => {
    sent.push({ params, options });
    if (reply.refuseWith !== undefined) throw reply.refuseWith;
    return {
      async *[Symbol.asyncIterator]() {
        yield chunk({ role: 'assistant', content: '' });
        for (const text of reply.texts ?? []) yield chunk({ content: text });
        if (reply.refusal !== undefined) yield chunk({ refusal: reply.refusal });
        if (reply.failWith !== undefined) throw reply.failWith;
        yield chunk({}, reply.finishReason ?? 'stop');
        // The usage chunk some services send last has no choices at all.
        yield { choices: [] };
      },
    };
  };
  return { chat: { completions: { create } } } as unknown as OpenAI;
}

const ENDPOINT: ChatEndpoint = {
  provider: 'chatgpt',
  label: 'ChatGPT',
  destination: 'OpenAI’s API',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'sk-openai-test',
  model: 'gpt-6.2-sol',
  sees: true,
  reasoningEffort: 'low',
  maxCompletionTokens: 4000,
  setupHint: 'Check OPENAI_API_KEY and TANDEM_MODEL, then restart the server.',
};

const FRAME: CameraFrame = { mediaType: 'image/jpeg', data: 'QUJD' };

function turnFor(overrides: Partial<BrainTurn> = {}): BrainTurn {
  return { persona: getPersona('mara'), history: [], userText: 'Hello there', signal: new AbortController().signal, ...overrides };
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const delta of stream) text += delta;
  return text;
}

function brainWith(reply: FakeReply, endpoint: ChatEndpoint = ENDPOINT, sent: SentRequest[] = [], logger: Logger = silentLogger) {
  return createChatBrain({ endpoint, logger, createClient: () => fakeClient(reply, sent) });
}

const headers = (): Headers => new Headers();

describe('a brain behind an OpenAI-style chat service', () => {
  test('passes on the words of the reply and nothing else in the stream', async () => {
    const brain = brainWith({ texts: ['Good ', 'to see you.'] });

    expect(await collect(brain.reply(turnFor()))).toBe('Good to see you.');
  });

  test('describes itself for the settings page', () => {
    const brain = brainWith({});

    expect(brain.status()).toEqual({
      provider: 'chatgpt',
      label: 'ChatGPT',
      model: 'gpt-6.2-sol',
      sees: true,
      destination: 'OpenAI’s API',
      note: 'Replies come from gpt-6.2-sol (ChatGPT).',
    });
  });

  test('asks the configured model for a streamed, capped, low-effort reply in the persona’s voice', async () => {
    const sent: SentRequest[] = [];
    const controller = new AbortController();
    const history = [
      { role: 'assistant' as const, text: 'Hey, I’m Mara.', interrupted: false },
      { role: 'user' as const, text: 'Hi Mara', interrupted: false },
      { role: 'assistant' as const, text: 'So what I was going to', interrupted: true },
    ];

    await collect(brainWith({ texts: ['Hi'] }, ENDPOINT, sent).reply(turnFor({ history, userText: 'Wait', signal: controller.signal })));

    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toMatchObject({ model: 'gpt-6.2-sol', stream: true, max_completion_tokens: 4000, reasoning_effort: 'low' });
    expect(sent[0]?.params).not.toHaveProperty('temperature');
    const messages = sent[0]?.params.messages as Array<{ role: string; content: unknown }>;
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(String(messages[0]?.content)).toContain('You are Mara');
    expect(messages[4]?.content).toBe('So what I was going to —');
    expect(messages[5]?.content).toBe('Wait');
    expect(sent[0]?.options.signal).toBe(controller.signal);
  });

  test('sends no reasoning setting when none is configured', async () => {
    const sent: SentRequest[] = [];

    await collect(brainWith({ texts: ['Hi'] }, { ...ENDPOINT, reasoningEffort: null }, sent).reply(turnFor()));

    expect(sent[0]?.params).not.toHaveProperty('reasoning_effort');
  });

  test('attaches the camera frame to the latest turn for a brain that can see', async () => {
    const sent: SentRequest[] = [];

    await collect(brainWith({ texts: ['Hi'] }, ENDPOINT, sent).reply(turnFor({ frame: FRAME })));

    const messages = sent[0]?.params.messages as Array<{ role: string; content: unknown }>;
    expect(messages.at(-1)?.content).toEqual([
      { type: 'text', text: 'Hello there' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
    ]);
  });

  test('never forwards a camera frame to a brain that is not set up to see', async () => {
    const sent: SentRequest[] = [];

    await collect(brainWith({ texts: ['Hi'] }, { ...ENDPOINT, sees: false }, sent).reply(turnFor({ frame: FRAME })));

    expect(JSON.stringify(sent[0]?.params)).not.toContain('QUJD');
    expect((sent[0]?.params.messages as Array<{ content: unknown }>).at(-1)?.content).toBe('Hello there');
  });

  test.each([
    ['a content filter', { finishReason: 'content_filter' }],
    ['a refusal message', { refusal: 'I can’t help with that.' }],
  ])('says a holding line when the service declines through %s before saying anything', async (_name, reply) => {
    expect(await collect(brainWith(reply).reply(turnFor()))).toBe(REFUSAL_LINE);
  });

  test('adds nothing when the service stops a reply that had already started', async () => {
    expect(await collect(brainWith({ texts: ['Well, '], finishReason: 'content_filter' }).reply(turnFor()))).toBe('Well, ');
  });

  test.each([
    ['a rejected key', new OpenAI.AuthenticationError(401, undefined, 'Incorrect API key provided: sk-secret', headers()), BrainUnavailableError, /ChatGPT rejected the configured key/],
    ['a forbidden key', new OpenAI.PermissionDeniedError(403, undefined, 'forbidden', headers()), BrainUnavailableError, /ChatGPT rejected the configured key/],
    ['an unknown model', new OpenAI.NotFoundError(404, undefined, 'The model does not exist', headers()), BrainUnavailableError, /"gpt-6\.2-sol".*TANDEM_MODEL/],
    ['an empty account', new OpenAI.RateLimitError(429, { code: 'insufficient_quota' }, 'You exceeded your current quota', headers()), BrainUnavailableError, /out of credit/],
    ['a rate limit', new OpenAI.RateLimitError(429, undefined, 'slow down', headers()), BrainBusyError, /rate limiting/],
    ['an unreachable service', new OpenAI.APIConnectionError({ message: 'ECONNREFUSED 127.0.0.1:20128' }), BrainBusyError, /could not be reached/],
    ['a server error', new OpenAI.InternalServerError(503, undefined, 'upstream exploded', headers()), BrainBusyError, /returned 503/],
    [
      'a setting the model does not take',
      new OpenAI.BadRequestError(400, undefined, 'Unsupported parameter: reasoning_effort', headers()),
      BrainUnavailableError,
      /did not accept the request \(400\).*TANDEM_MODEL.*TANDEM_REASONING_EFFORT=off/,
    ],
    [
      'a request it cannot process',
      new OpenAI.UnprocessableEntityError(422, undefined, 'Unsupported image', headers()),
      BrainUnavailableError,
      /did not accept the request \(422\).*TANDEM_VISION=off/,
    ],
  ])('reports %s in its own words, without the service’s', async (_name, sdkError, expected, wording) => {
    const failure = await collect(brainWith({ refuseWith: sdkError }).reply(turnFor())).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(expected);
    expect((failure as Error).message).toMatch(wording);
    expect((failure as Error).message).not.toMatch(/sk-secret|sk-openai-test|ECONNREFUSED|exploded|forbidden|slow down|does not exist|exceeded|Unsupported/);
  });

  test('keeps the service’s own wording in the log, where the key is never written', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };
    const sdkError = new OpenAI.InternalServerError(503, undefined, 'upstream exploded for key sk-openai-test', headers());

    await collect(brainWith({ refuseWith: sdkError }, ENDPOINT, [], logger).reply(turnFor())).catch(() => undefined);

    expect(String(warnings[0]?.error)).toContain('upstream exploded');
    expect(JSON.stringify(warnings)).not.toContain('sk-openai-test');
  });

  test('passes on the words that arrived before a failure, then reports the failure', async () => {
    const brain = brainWith({ texts: ['Half'], failWith: new OpenAI.RateLimitError(429, undefined, 'slow down', headers()) });
    const heard: string[] = [];

    const failure = await (async () => {
      for await (const delta of brain.reply(turnFor())) heard.push(delta);
    })().catch((error: unknown) => error);

    expect(heard).toEqual(['Half']);
    expect(failure).toBeInstanceOf(BrainBusyError);
  });

  test('never lets an error it does not recognise out with its own wording, which might hold the key', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };
    const odd = new TypeError('Bad chunk after Authorization: Bearer sk-openai-test');

    const failure = await collect(brainWith({ refuseWith: odd }, ENDPOINT, [], logger).reply(turnFor())).catch((error: unknown) => error);

    expect(failure).not.toBe(odd);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('ChatGPT failed in a way Tandem did not expect.');
    expect((failure as Error).cause).toBeUndefined();
    expect(String(warnings[0]?.error)).toContain('Bad chunk after Authorization');
    expect(JSON.stringify(warnings)).not.toContain('sk-openai-test');
  });

  test('takes any bearer token out of what it logs, not only its own key', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };
    const echo = new OpenAI.BadRequestError(400, undefined, 'headers were: authorization: Bearer some-other-token-123', headers());

    await collect(brainWith({ refuseWith: echo }, ENDPOINT, [], logger).reply(turnFor())).catch(() => undefined);

    expect(String(warnings[0]?.error)).toContain('headers were');
    expect(JSON.stringify(warnings)).not.toContain('some-other-token-123');
  });

  test('notes in the log when a reply is cut off at the length limit', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };

    const spoken = await collect(brainWith({ texts: ['So anyway'], finishReason: 'length' }, ENDPOINT, [], logger).reply(turnFor()));

    expect(spoken).toBe('So anyway');
    expect(warnings).toEqual([{ finishReason: 'length' }]);
  });

  test('stays quiet when the stream fails because the caller hung up', async () => {
    const controller = new AbortController();
    controller.abort();
    const brain = brainWith({ texts: ['Half'], failWith: new OpenAI.APIUserAbortError() });

    expect(await collect(brain.reply(turnFor({ signal: controller.signal })))).toBe('Half');
  });

  test('reports a client that cannot be set up in its own words and keeps the detail in the log', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };
    const brain = createChatBrain({
      endpoint: ENDPOINT,
      logger,
      createClient: () => {
        throw new Error('Missing credentials in C:\\Users\\someone');
      },
    });

    const failure = await collect(brain.reply(turnFor())).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(BrainUnavailableError);
    expect((failure as Error).message).toBe('ChatGPT could not be set up.');
    expect((failure as Error).message).not.toContain('someone');
    expect(String(warnings[0]?.error)).toContain('Missing credentials');
  });

  test('builds its client once, from the endpoint, and reuses it', async () => {
    const built: ChatEndpoint[] = [];
    const brain = createChatBrain({
      endpoint: ENDPOINT,
      logger: silentLogger,
      createClient: (endpoint) => {
        built.push(endpoint);
        return fakeClient({ texts: ['Hi'] });
      },
    });

    await collect(brain.reply(turnFor()));
    await collect(brain.reply(turnFor()));

    expect(built).toEqual([ENDPOINT]);
  });

  test('notes in the log when a reply ends without a word, and says nothing itself', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };

    const spoken = await collect(brainWith({ finishReason: 'length' }, ENDPOINT, [], logger).reply(turnFor()));

    expect(spoken).toBe('');
    expect(warnings[0]).toMatchObject({ finishReason: 'length' });
  });

  test('names the gateway and the route in its problems when it sits behind OmniRoute', async () => {
    const cursor: ChatEndpoint = { ...ENDPOINT, provider: 'cursor', label: 'Cursor via OmniRoute', model: 'cu/auto', sees: false, reasoningEffort: null };
    const unreachable = new OpenAI.APIConnectionError({ message: 'ECONNREFUSED' });

    const failure = await collect(brainWith({ refuseWith: unreachable }, cursor).reply(turnFor())).catch((error: unknown) => error);

    expect((failure as Error).message).toBe('Cursor via OmniRoute could not be reached.');
  });
});

describe('the client a chat brain builds for itself', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('uses the endpoint’s key and address, and gives up on a stuck request within a minute', () => {
    const client = createChatClient(ENDPOINT);

    expect(client.apiKey).toBe('sk-openai-test');
    expect(client.baseURL).toBe('https://api.openai.com/v1');
    expect(client.timeout).toBe(60_000);
    expect(client.maxRetries).toBe(1);
  });

  test('never turns on the SDK’s own request logging, whatever the environment asks for', () => {
    vi.stubEnv('OPENAI_LOG', 'debug');

    expect(createChatClient(ENDPOINT).logLevel).toBe('warn');
  });

  test('lets OpenAI itself see an organisation and project from the environment, and nobody else', () => {
    vi.stubEnv('OPENAI_ORG_ID', 'org-from-env');
    vi.stubEnv('OPENAI_PROJECT_ID', 'proj-from-env');

    const direct = createChatClient(ENDPOINT);
    const gateway = createChatClient({ ...ENDPOINT, provider: 'cursor', baseUrl: 'http://localhost:20128/v1' });

    expect([direct.organization, direct.project]).toEqual(['org-from-env', 'proj-from-env']);
    expect([gateway.organization, gateway.project]).toEqual([null, null]);
  });
});
