import { describe, expect, test } from 'vitest';
import { BRAIN_MODES, loadConfig } from './config.ts';
import { createLogger, describeError, silentLogger } from './logger.ts';
import { createRateLimiter } from './rateLimit.ts';

describe('loadConfig', () => {
  test('falls back to defaults when nothing is set', () => {
    const config = loadConfig({});

    expect(config).toEqual({
      port: 5180,
      host: '127.0.0.1',
      production: false,
      dbPath: 'data/tandem.db',
      brainMode: 'auto',
      model: null,
      vision: null,
      reasoningEffort: null,
      localBaseUrl: 'http://127.0.0.1:11434/v1',
      sessionMinutes: 10,
      turnsPerHour: 600,
    });
  });

  test('reads every override', () => {
    const config = loadConfig(
      {
        PORT: '8080',
        TANDEM_HOST: '0.0.0.0',
        TANDEM_DB: ' /tmp/x.db ',
        TANDEM_BRAIN: 'Scripted',
        TANDEM_MODEL: ' claude-haiku-5-5 ',
        TANDEM_VISION: 'Off',
        TANDEM_REASONING_EFFORT: 'High',
        TANDEM_SESSION_MINUTES: '25',
        TANDEM_TURNS_PER_HOUR: '90',
      },
      ['--production'],
    );

    expect(config).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      dbPath: '/tmp/x.db',
      brainMode: 'scripted',
      model: 'claude-haiku-5-5',
      vision: false,
      reasoningEffort: 'high',
      sessionMinutes: 25,
      turnsPerHour: 90,
    });
  });

  test.each(['0.0.0.0', '192.168.1.20', '::', 'tandem.example'])(
    'refuses to serve the development build on %s, which other machines can reach',
    (host) => {
      expect(() => loadConfig({ TANDEM_HOST: host })).toThrow(/TANDEM_HOST.*npm start/);
    },
  );

  test.each(['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '[::1]'])('serves the development build on loopback (%s)', (host) => {
    expect(loadConfig({ TANDEM_HOST: host }).host).toBe(host);
  });

  test.each(BRAIN_MODES)('accepts the brain "%s", in any letter case', (mode) => {
    expect(loadConfig({ TANDEM_BRAIN: ` ${mode.toUpperCase()} ` }).brainMode).toBe(mode);
  });

  test('offers ChatGPT, Cursor, Antigravity, OmniRoute and a local model beside Claude and the demo', () => {
    expect([...BRAIN_MODES]).toEqual(['auto', 'claude', 'chatgpt', 'cursor', 'antigravity', 'omniroute', 'local', 'scripted']);
  });

  test.each([
    ['on', true],
    ['TRUE', true],
    ['1', true],
    ['off', false],
    ['false', false],
    ['0', false],
    ['  ', null],
  ])('reads TANDEM_VISION=%s as %s', (raw, vision) => {
    expect(loadConfig({ TANDEM_VISION: raw }).vision).toBe(vision);
  });

  test('reads a reasoning effort, including switching it off', () => {
    expect(loadConfig({ TANDEM_REASONING_EFFORT: 'none' }).reasoningEffort).toBe('none');
    expect(loadConfig({ TANDEM_REASONING_EFFORT: 'OFF' }).reasoningEffort).toBe('off');
    expect(loadConfig({ TANDEM_REASONING_EFFORT: '' }).reasoningEffort).toBeNull();
  });

  test('treats the --production flag and NODE_ENV as production', () => {
    expect(loadConfig({}, ['--production']).production).toBe(true);
    expect(loadConfig({ NODE_ENV: 'production' }).production).toBe(true);
  });

  test.each([
    [{ PORT: '0' }, /PORT must be a whole number/],
    [{ PORT: 'abc' }, /PORT must be a whole number/],
    [{ TANDEM_SESSION_MINUTES: '500' }, /TANDEM_SESSION_MINUTES/],
    [{ TANDEM_TURNS_PER_HOUR: '0' }, /TANDEM_TURNS_PER_HOUR/],
    [{ TANDEM_BRAIN: 'gpt' }, /TANDEM_BRAIN must be auto, claude, chatgpt, cursor, antigravity, omniroute, local, or scripted/],
    [{ TANDEM_VISION: 'maybe' }, /TANDEM_VISION must be on or off/],
    [{ TANDEM_REASONING_EFFORT: 'extreme' }, /TANDEM_REASONING_EFFORT must be none, minimal, low, medium, high, xhigh, max, or off/],
  ])('rejects %o with a message that names the setting', (env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });
});

describe('logger', () => {
  test('writes one JSON line per entry with its level and fields', () => {
    const lines: string[] = [];
    const logger = createLogger((line) => lines.push(line));

    logger.info('started', { port: 1 });
    logger.warn('careful');
    logger.error('broke', { error: 'x' });

    const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines.every((line) => line.endsWith('\n'))).toBe(true);
    expect(entries.map((entry) => [entry.level, entry.message])).toEqual([
      ['info', 'started'],
      ['warn', 'careful'],
      ['error', 'broke'],
    ]);
    expect(entries[0]).toMatchObject({ port: 1 });
    expect(typeof entries[0]?.time).toBe('string');
  });

  test('describes errors, strings, and anything else', () => {
    expect(describeError(new TypeError('bad input'))).toBe('TypeError: bad input');
    expect(describeError('plain')).toBe('plain');
    expect(describeError({ odd: true })).toBe('Unknown error');
  });

  test('the silent logger accepts entries without writing', () => {
    expect(() => {
      silentLogger.info('a');
      silentLogger.warn('b');
      silentLogger.error('c');
    }).not.toThrow();
  });
});

describe('rate limiter', () => {
  test('allows up to the limit, then says how long to wait', () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1_000, now: () => time });

    const first = limiter.take('a');
    const second = limiter.take('a');
    time = 400;
    const third = limiter.take('a');

    expect([first.allowed, second.allowed, third.allowed]).toEqual([true, true, false]);
    expect(third.retryAfterMs).toBe(600);
  });

  test('starts a fresh window once the old one has passed', () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, now: () => time });
    limiter.take('a');

    time = 1_000;

    expect(limiter.take('a')).toEqual({ allowed: true, retryAfterMs: 0 });
  });

  test('counts each key separately', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, now: () => 0 });
    limiter.take('a');

    expect(limiter.take('b').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
  });

  test('keeps working after it prunes a large table of stale keys', () => {
    let time = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, now: () => time });
    for (let index = 0; index < 5_002; index += 1) limiter.take(`key-${index}`);

    time = 2_000;
    const fresh = limiter.take('key-1');
    const again = limiter.take('key-1');

    expect(fresh.allowed).toBe(true);
    expect(again.allowed).toBe(false);
  });

  test('uses the real clock by default', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
  });
});
