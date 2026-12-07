import { describe, expect, test } from 'vitest';
import { encodeSseData } from '../../shared/sse.ts';
import type { TurnEvent } from '../../shared/types.ts';
import { ApiError, createApi } from './api.ts';
import type { FetchLike } from './api.ts';
import { errorCopy, formatDuration, formatWhen, pluralize } from './format.ts';
import { DEFAULT_PREFS, loadPrefs, savePrefs } from './prefs.ts';
import type { PrefsStorage } from './prefs.ts';
import { paths, shareUrl } from './routes.ts';

interface Recorded {
  url: string;
  init: RequestInit | undefined;
}

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function recordingFetch(respond: (url: string) => Response | Promise<Response>): { fetch: FetchLike; calls: Recorded[] } {
  const calls: Recorded[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return respond(url);
    },
  };
}

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof ApiError ? `${error.code}:${error.status}` : 'other';
  }
}

describe('api client', () => {
  test('unwraps a successful envelope and sends the cookie with every request', async () => {
    const { fetch, calls } = recordingFetch(() => jsonResponse({ success: true, data: [{ id: 'c1' }] }));

    const listed = await createApi(fetch).listConversations();

    expect(listed).toEqual([{ id: 'c1' }]);
    expect(calls[0]).toMatchObject({ url: '/api/conversations', init: { method: 'GET', credentials: 'same-origin' } });
  });

  test('sends JSON bodies with the right method and path', async () => {
    const { fetch, calls } = recordingFetch(() => jsonResponse({ success: true, data: { id: 'a b' } }));
    const api = createApi(fetch);

    await api.createConversation('idris');
    await api.updateConversation('a b', { shared: true });
    await api.endConversation('a b');
    await api.deleteConversation('a b');
    await api.getConversation('a b');
    await api.status();
    await api.listAgents();
    await api.listMemories({ agentId: 'mara', query: 'goal' });
    await api.listSkills('mara');

    expect(calls.map((call) => `${call.init?.method} ${call.url}`)).toEqual([
      'POST /api/conversations',
      'PATCH /api/conversations/a%20b',
      'POST /api/conversations/a%20b/end',
      'DELETE /api/conversations/a%20b',
      'GET /api/conversations/a%20b',
      'GET /api/status',
      'GET /api/agents',
      'GET /api/memories?agentId=mara&q=goal',
      'GET /api/skills?agentId=mara',
    ]);
    expect(calls[0]?.init?.body).toBe('{"personaId":"idris"}');
    expect(calls[1]?.init?.headers).toEqual({ 'content-type': 'application/json' });
  });

  test('says how much of the last reply was heard when ending mid-reply', async () => {
    const { fetch, calls } = recordingFetch(() => jsonResponse({ success: true, data: { id: 'c1' } }));
    const api = createApi(fetch);

    await api.endConversation('c1');
    await api.endConversation('c1', { heardText: 'Once there' });

    expect(calls[0]?.init?.body).toBeUndefined();
    expect(calls[1]?.init?.body).toBe('{"interrupted":{"heardText":"Once there"}}');
  });

  test('measures the round trip of a ping', async () => {
    const clock = [100, 142.4];
    const { fetch } = recordingFetch(() => jsonResponse({ success: true, data: { pong: true } }));

    const latency = await createApi(fetch, () => clock.shift() ?? 0).ping();

    expect(latency).toBe(42);
  });

  test('turns an error envelope into an ApiError with its code and status', async () => {
    const { fetch } = recordingFetch(() => jsonResponse({ success: false, error: 'not_shared' }, 403));

    expect(await codeOf(createApi(fetch).getConversation('x'))).toBe('not_shared:403');
  });

  test('uses a generic code when an error response is not our envelope', async () => {
    const { fetch } = recordingFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));

    expect(await codeOf(createApi(fetch).status())).toBe('server_error:502');
  });

  test('rejects a 200 response that carries a failure envelope', async () => {
    const { fetch } = recordingFetch(() => jsonResponse({ success: false, error: 'server_error' }));

    expect(await codeOf(createApi(fetch).status())).toBe('server_error:200');
  });

  test('reports a failed fetch as a network error and an abort as aborted', async () => {
    const offline = createApi(async () => {
      throw new TypeError('Failed to fetch');
    });
    const aborted = createApi(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });

    expect(await codeOf(offline.status())).toBe('network:0');
    expect(await codeOf(aborted.status())).toBe('aborted:0');
  });
});

describe('turn stream', () => {
  const events: TurnEvent[] = [
    { type: 'delta', text: 'Hel' },
    { type: 'delta', text: 'lo.\nNew line' },
    { type: 'error', error: 'reply_failed' },
  ];

  test('delivers events in order even when they arrive split across chunks', async () => {
    const wire = events.map((event) => encodeSseData(JSON.stringify(event))).join('');
    const { fetch, calls } = recordingFetch(() => streamResponse([wire.slice(0, 15), wire.slice(15, 40), wire.slice(40)]));
    const received: TurnEvent[] = [];

    await createApi(fetch).streamTurn('c1', { text: 'Hi' }, { onEvent: (event) => received.push(event) });

    expect(received).toEqual(events);
    expect(calls[0]).toMatchObject({ url: '/api/conversations/c1/turns', init: { method: 'POST', body: '{"text":"Hi"}' } });
  });

  test('delivers a final event that is not followed by a blank line, and skips junk', async () => {
    const wire = ['data: not json\n\n', 'data: {"type":"mystery"}\n\n', 'data: 42\n\n', 'data: {"type":"delta","text":"ok"}'];
    const { fetch } = recordingFetch(() => streamResponse(wire));
    const received: TurnEvent[] = [];

    await createApi(fetch).streamTurn('c1', { text: 'Hi' }, { onEvent: (event) => received.push(event) });

    expect(received).toEqual([{ type: 'delta', text: 'ok' }]);
  });

  test('lets an error thrown while handling an event through as it is, not as a network failure', async () => {
    const { fetch } = recordingFetch(() => streamResponse(['data: {"type":"delta","text":"ok"}\n\n']));
    const bug = new Error('a fault in the page');

    const outcome = createApi(fetch).streamTurn('c1', { text: 'Hi' }, {
      onEvent: () => {
        throw bug;
      },
    });

    await expect(outcome).rejects.toBe(bug);
  });

  test('explains the hourly reply limit in its own words', () => {
    expect(errorCopy('over_budget')).toContain('this hour');
    expect(errorCopy('constructor')).toBe(errorCopy('no_such_code'));
  });

  test('fails with the server’s code when the turn is refused', async () => {
    const { fetch } = recordingFetch(() => jsonResponse({ success: false, error: 'busy' }, 409));

    expect(await codeOf(createApi(fetch).streamTurn('c1', { text: 'Hi' }, { onEvent: () => {} }))).toBe('busy:409');
  });

  test('fails as a network error when the response has no body or breaks midway', async () => {
    const empty = recordingFetch(() => new Response(null, { status: 200 }));
    const broken = recordingFetch(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              controller.error(new Error('connection reset'));
            },
          }),
        ),
    );

    expect(await codeOf(createApi(empty.fetch).streamTurn('c1', { text: 'Hi' }, { onEvent: () => {} }))).toBe('network:200');
    expect(await codeOf(createApi(broken.fetch).streamTurn('c1', { text: 'Hi' }, { onEvent: () => {} }))).toBe('network:0');
  });

  test('reports a stream that broke because the caller aborted it as aborted', async () => {
    const controller = new AbortController();
    const { fetch } = recordingFetch(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(stream) {
              controller.abort();
              stream.error(new Error('cancelled'));
            },
          }),
        ),
    );

    const outcome = await codeOf(createApi(fetch).streamTurn('c1', { text: 'Hi' }, { signal: controller.signal, onEvent: () => {} }));

    expect(outcome).toBe('aborted:0');
  });
});

describe('formatting', () => {
  test.each([
    [0, '0:00'],
    [5_900, '0:05'],
    [65_000, '1:05'],
    [3_723_000, '1:02:03'],
    [-50, '0:00'],
  ])('formats %d ms as %s', (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });

  test('describes a time relative to today', () => {
    const now = new Date(2026, 11, 6, 15, 0).getTime();

    expect(formatWhen(new Date(2026, 11, 6, 9, 5).getTime(), now, 'en-US')).toMatch(/^Today, 9:05\sAM$/);
    expect(formatWhen(new Date(2026, 11, 5, 23, 30).getTime(), now, 'en-US')).toMatch(/^Yesterday, 11:30\sPM$/);
    expect(formatWhen(new Date(2026, 10, 3, 9, 5).getTime(), now, 'en-US')).toMatch(/^Nov 3, 9:05\sAM$/);
    expect(formatWhen(new Date(2025, 10, 3, 9, 5).getTime(), now, 'en-US')).toMatch(/^Nov 3, 2025, 9:05\sAM$/);
  });

  test('pluralizes counts', () => {
    expect(pluralize(1, 'message')).toBe('1 message');
    expect(pluralize(3, 'message')).toBe('3 messages');
    expect(pluralize(2, 'reply', 'replies')).toBe('2 replies');
  });

  test('gives every error code plain-language copy', () => {
    expect(errorCopy('network')).toContain('connection');
    expect(errorCopy('not_shared')).toBe('This conversation is private.');
    expect(errorCopy('something_new')).toBe(errorCopy(null));
  });
});

describe('preferences', () => {
  function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
    const data = { ...initial };
    return { data, getItem: (key) => data[key] ?? null, setItem: (key, value) => void (data[key] = value) };
  }

  test('uses defaults when nothing has been saved', () => {
    expect(loadPrefs(memoryStorage())).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ personaId: 'mara', interfaceMode: 'video_call', captions: true, voiceInterrupt: true, cameraOn: false });
  });

  test('round-trips saved preferences including custom UUID persona and interfaceMode', () => {
    const storage = memoryStorage();
    const customId = '11111111-1111-4111-8111-111111111111';
    const prefs = { ...DEFAULT_PREFS, personaId: customId, interfaceMode: 'command_center' as const, captions: false, micDeviceId: 'mic-1' };

    const saved = savePrefs(storage, prefs);

    expect(saved).toBe(true);
    expect(loadPrefs(storage)).toEqual(prefs);
  });

  test('keeps valid fields and resets invalid ones', () => {
    const storage = memoryStorage({ 'tandem.prefs.v1': JSON.stringify({ personaId: 'hal', captions: false, cameraOn: 'yes' }) });

    expect(loadPrefs(storage)).toEqual({ ...DEFAULT_PREFS, captions: false });
  });

  test.each(['not json', '"a string"', 'null'])('falls back to defaults for the stored value %s', (raw) => {
    expect(loadPrefs(memoryStorage({ 'tandem.prefs.v1': raw }))).toEqual(DEFAULT_PREFS);
  });

  test('survives storage that throws', () => {
    const blocked: PrefsStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };

    expect(loadPrefs(blocked)).toEqual(DEFAULT_PREFS);
    expect(savePrefs(blocked, DEFAULT_PREFS)).toBe(false);
  });
});

describe('routes', () => {
  test('builds encoded paths and share links', () => {
    expect(paths.conversation('a/b')).toBe('/conversations/a%2Fb');
    expect(paths.live('id')).toBe('/conversations/id/live');
    expect(paths.unshared()).toBe('/unshared');
    expect(paths.unshared('id 1')).toBe('/unshared?c=id%201');
    expect(shareUrl('https://tandem.test', 'id')).toBe('https://tandem.test/conversations/id');
  });
});
