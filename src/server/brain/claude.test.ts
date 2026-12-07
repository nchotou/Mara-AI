import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import { getPersona } from '../../shared/personas.ts';
import { silentLogger } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { createClaudeBrain, NO_CREDENTIALS } from './claude.ts';
import { REFUSAL_LINE } from './prompt.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { BrainTurn } from './types.ts';

interface FakeReply {
  texts?: readonly string[];
  stopReason?: string;
  /** Thrown once every text has been yielded. */
  failWith?: unknown;
}

interface SentRequest {
  params: Record<string, unknown>;
  options: { signal?: AbortSignal };
}

const textDelta = (text: string): unknown => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });

/** Stands in for the SDK client: one scripted stream per call, with every request recorded. */
function fakeClient(reply: FakeReply, sent: SentRequest[] = []): Anthropic {
  const stream = (params: Record<string, unknown>, options: { signal?: AbortSignal }): unknown => {
    sent.push({ params, options });
    return {
      async *[Symbol.asyncIterator]() {
        yield { type: 'message_start' };
        yield { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } };
        for (const text of reply.texts ?? []) yield textDelta(text);
        if (reply.failWith !== undefined) throw reply.failWith;
      },
      finalMessage: async () => ({ stop_reason: reply.stopReason ?? 'end_turn', stop_details: null }),
    };
  };
  return { beta: { messages: { stream } } } as unknown as Anthropic;
}

function turnFor(signal: AbortSignal = new AbortController().signal): BrainTurn {
  return { persona: getPersona('mara'), history: [], userText: 'Hello there', signal };
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const delta of stream) text += delta;
  return text;
}

function brainWith(reply: FakeReply, model: string = 'claude-opus-5-5', sent: SentRequest[] = []) {
  return createClaudeBrain({ model, logger: silentLogger, createClient: () => fakeClient(reply, sent) });
}

const apiError = (status: number): Headers => new Headers({ 'x-status': String(status) });

describe('the Claude brain', () => {
  test('passes on the words of the reply and nothing else in the stream', async () => {
    const brain = brainWith({ texts: ['Good ', 'to see you.'] });

    expect(await collect(brain.reply(turnFor()))).toBe('Good to see you.');
    expect(brain.status()).toEqual({
      provider: 'claude',
      label: 'Claude',
      model: 'claude-opus-5-5',
      sees: true,
      destination: 'Anthropic’s API',
      note: 'Replies come from claude-opus-5-5.',
    });
  });

  test('passes the camera frame on, unless sight is switched off', async () => {
    const frame = { mediaType: 'image/jpeg' as const, data: 'QUJD' };
    const seen: SentRequest[] = [];
    const unseen: SentRequest[] = [];
    const sighted = createClaudeBrain({ model: 'claude-opus-5-5', logger: silentLogger, createClient: () => fakeClient({ texts: ['Hi'] }, seen) });
    const blind = createClaudeBrain({ model: 'claude-opus-5-5', sees: false, logger: silentLogger, createClient: () => fakeClient({ texts: ['Hi'] }, unseen) });

    await collect(sighted.reply({ ...turnFor(), frame }));
    await collect(blind.reply({ ...turnFor(), frame }));

    expect(JSON.stringify(seen[0]?.params.messages)).toContain('QUJD');
    expect(JSON.stringify(unseen[0]?.params.messages)).not.toContain('QUJD');
    expect(blind.status().sees).toBe(false);
  });

  test('asks the configured model for a quick reply, with a fallback model behind it', async () => {
    const sent: SentRequest[] = [];
    const controller = new AbortController();

    await collect(brainWith({ texts: ['Hi'] }, 'claude-opus-5-5', sent).reply(turnFor(controller.signal)));

    expect(sent).toHaveLength(1);
    expect(sent[0]?.params).toMatchObject({
      model: 'claude-opus-5-5',
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    expect(String(sent[0]?.params.system)).toContain('You are Mara');
    expect(sent[0]?.options.signal).toBe(controller.signal);
  });

  test('leaves the fallback out for a model that does not offer one', async () => {
    const sent: SentRequest[] = [];

    await collect(brainWith({ texts: ['Hi'] }, 'claude-haiku-5-5', sent).reply(turnFor()));

    expect(sent[0]?.params).not.toHaveProperty('betas');
    expect(sent[0]?.params).not.toHaveProperty('fallbacks');
  });

  test('says a holding line when Claude declines before saying anything', async () => {
    const brain = brainWith({ stopReason: 'refusal' });

    expect(await collect(brain.reply(turnFor()))).toBe(REFUSAL_LINE);
  });

  test('adds nothing when Claude declines after it has started talking', async () => {
    const brain = brainWith({ texts: ['Well, '], stopReason: 'refusal' });

    expect(await collect(brain.reply(turnFor()))).toBe('Well, ');
  });

  test.each([
    ['rejected credentials', new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key sk-secret', apiError(401)), BrainUnavailableError],
    ['a forbidden key', new Anthropic.PermissionDeniedError(403, undefined, 'forbidden', apiError(403)), BrainUnavailableError],
    ['a rate limit', new Anthropic.RateLimitError(429, undefined, 'slow down', apiError(429)), BrainBusyError],
    ['an unreachable API', new Anthropic.APIConnectionError({ message: 'ECONNRESET' }), BrainBusyError],
    ['a server error', new Anthropic.InternalServerError(529, undefined, 'overloaded', apiError(529)), BrainBusyError],
  ])('reports %s as a problem the caller can be told about, without the SDK’s wording', async (_name, sdkError, expected) => {
    const brain = brainWith({ failWith: sdkError });

    const failure = await collect(brain.reply(turnFor())).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(expected);
    expect((failure as Error).message).not.toMatch(/sk-secret|ECONNRESET|overloaded|forbidden|slow down/);
  });

  test('lets an error it does not recognise through unchanged', async () => {
    const odd = new Anthropic.BadRequestError(400, undefined, 'bad request', apiError(400));
    const brain = brainWith({ texts: ['Half'], failWith: odd });

    await expect(collect(brain.reply(turnFor()))).rejects.toBe(odd);
  });

  test('stays quiet when the stream fails because the caller hung up', async () => {
    const controller = new AbortController();
    controller.abort();
    const brain = brainWith({ texts: ['Half'], failWith: new Error('aborted') });

    expect(await collect(brain.reply(turnFor(controller.signal)))).toBe('Half');
  });

  test('reports missing credentials in its own words and keeps the SDK’s detail in the log', async () => {
    const warnings: Array<Record<string, unknown> | undefined> = [];
    const logger: Logger = { ...silentLogger, warn: (_message, fields) => void warnings.push(fields) };
    const brain = createClaudeBrain({
      model: 'claude-opus-5-5',
      logger,
      createClient: () => {
        throw new Error('Could not resolve authentication method from C:\\Users\\someone\\.config');
      },
    });

    const failure = await collect(brain.reply(turnFor())).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(BrainUnavailableError);
    expect((failure as Error).message).toBe(NO_CREDENTIALS);
    expect(String(warnings[0]?.error)).toContain('Could not resolve authentication method');
  });

  test('builds its client once and reuses it', async () => {
    let built = 0;
    const brain = createClaudeBrain({
      model: 'claude-opus-5-5',
      logger: silentLogger,
      createClient: () => {
        built += 1;
        return fakeClient({ texts: ['Hi'] });
      },
    });

    await collect(brain.reply(turnFor()));
    await collect(brain.reply(turnFor()));

    expect(built).toBe(1);
  });

  test('translates expired WorkloadIdentityError credentials into BrainUnavailableError for auto-fallback', async () => {
    const expired = new Error('Access token has expired and no refresh is available');
    expired.name = 'WorkloadIdentityError';
    const brain = brainWith({ failWith: expired });

    const failure = await collect(brain.reply(turnFor())).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BrainUnavailableError);
  });
});
