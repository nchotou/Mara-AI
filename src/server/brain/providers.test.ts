import { describe, expect, test } from 'vitest';
import { DEFAULT_CHAT_MODELS, OMNIROUTE_BASE_URL, OPENAI_BASE_URL, resolveChatEndpoint, sendsKeyUnencrypted } from './providers.ts';
import type { ChatSettings } from './providers.ts';

const DEFAULTS: ChatSettings = { model: null, vision: null, reasoningEffort: null };
const OPENAI = { OPENAI_API_KEY: 'sk-openai-test' };
const GATEWAY = { OMNIROUTE_API_KEY: 'or-test-key' };

describe('ChatGPT', () => {
  test('talks to OpenAI directly when an OpenAI key is set', () => {
    const endpoint = resolveChatEndpoint('chatgpt', DEFAULTS, OPENAI);

    expect(endpoint).toMatchObject({
      provider: 'chatgpt',
      label: 'ChatGPT',
      destination: 'OpenAI’s API',
      baseUrl: OPENAI_BASE_URL,
      apiKey: 'sk-openai-test',
      model: DEFAULT_CHAT_MODELS.openai,
      sees: true,
      reasoningEffort: 'low',
    });
    expect(endpoint.setupHint).toContain('OPENAI_API_KEY');
  });

  test('uses the chosen model as it is written', () => {
    const endpoint = resolveChatEndpoint('chatgpt', { ...DEFAULTS, model: 'gpt-6-luna' }, OPENAI);

    expect(endpoint.model).toBe('gpt-6-luna');
  });

  test('prefers the OpenAI key when a gateway key is set as well', () => {
    const endpoint = resolveChatEndpoint('chatgpt', DEFAULTS, { ...OPENAI, ...GATEWAY });

    expect(endpoint.baseUrl).toBe(OPENAI_BASE_URL);
    expect(endpoint.apiKey).toBe('sk-openai-test');
  });

  test('names another OpenAI-compatible service honestly and sends it no reasoning setting it may not know', () => {
    const endpoint = resolveChatEndpoint('chatgpt', DEFAULTS, { ...OPENAI, OPENAI_BASE_URL: 'https://llm.example.com/v1/' });

    expect(endpoint.baseUrl).toBe('https://llm.example.com/v1');
    expect(endpoint.label).toBe('OpenAI-compatible service');
    expect(endpoint.destination).toBe('an OpenAI-compatible service chosen by whoever runs this Tandem server');
    expect(endpoint.reasoningEffort).toBeNull();
    expect(endpoint.sees).toBe(false);
  });

  test('goes through OmniRoute to a ChatGPT subscription when only a gateway key is set', () => {
    const endpoint = resolveChatEndpoint('chatgpt', DEFAULTS, GATEWAY);

    expect(endpoint).toMatchObject({
      provider: 'chatgpt',
      label: 'ChatGPT via OmniRoute',
      baseUrl: OMNIROUTE_BASE_URL,
      apiKey: 'or-test-key',
      model: DEFAULT_CHAT_MODELS.chatgptViaOmniRoute,
      sees: false,
      reasoningEffort: null,
    });
    expect(endpoint.destination).toContain('an OmniRoute gateway');
    expect(endpoint.destination).not.toContain('localhost');
  });

  test('adds the gateway’s ChatGPT prefix to a bare model name on that route', () => {
    const endpoint = resolveChatEndpoint('chatgpt', { ...DEFAULTS, model: 'gpt-6-sol' }, GATEWAY);

    expect(endpoint.model).toBe('cx/gpt-6-sol');
  });

  test('refuses to start without either key, and says which to set', () => {
    expect(() => resolveChatEndpoint('chatgpt', DEFAULTS, {})).toThrow(/TANDEM_BRAIN=chatgpt.*OPENAI_API_KEY.*OMNIROUTE_API_KEY/s);
  });

  test('treats a blank key as no key', () => {
    expect(() => resolveChatEndpoint('chatgpt', DEFAULTS, { OPENAI_API_KEY: '   ' })).toThrow(/OPENAI_API_KEY/);
  });
});

describe('Cursor and Antigravity', () => {
  test('reach Cursor through OmniRoute with its automatic model', () => {
    const endpoint = resolveChatEndpoint('cursor', DEFAULTS, GATEWAY);

    expect(endpoint).toMatchObject({
      provider: 'cursor',
      label: 'Cursor via OmniRoute',
      baseUrl: OMNIROUTE_BASE_URL,
      apiKey: 'or-test-key',
      model: 'cu/auto',
      sees: false,
      reasoningEffort: null,
    });
    expect(endpoint.setupHint).toContain('OmniRoute is running');
  });

  test('reach Antigravity through OmniRoute with a fast model', () => {
    const endpoint = resolveChatEndpoint('antigravity', DEFAULTS, GATEWAY);

    expect(endpoint).toMatchObject({ provider: 'antigravity', label: 'Antigravity via OmniRoute', model: DEFAULT_CHAT_MODELS.antigravity });
    expect(endpoint.model.startsWith('antigravity/')).toBe(true);
  });

  test.each([
    ['cursor', 'composer-2.5', 'cu/composer-2.5'],
    ['cursor', 'cu/composer-2.5', 'cu/composer-2.5'],
    ['antigravity', 'gemini-4-argon-low', 'antigravity/gemini-4-argon-low'],
    ['antigravity', 'antigravity/claude-sonnet-5-5-low', 'antigravity/claude-sonnet-5-5-low'],
  ] as const)('%s: turns the model "%s" into "%s"', (mode, chosen, sent) => {
    expect(resolveChatEndpoint(mode, { ...DEFAULTS, model: chosen }, GATEWAY).model).toBe(sent);
  });

  test.each(['cursor', 'antigravity'] as const)('%s refuses to start without a gateway key, even with an OpenAI key', (mode) => {
    expect(() => resolveChatEndpoint(mode, DEFAULTS, OPENAI)).toThrow(new RegExp(`TANDEM_BRAIN=${mode}.*OMNIROUTE_API_KEY`, 's'));
  });
});

describe('OmniRoute', () => {
  test('lets the gateway pick the model unless one is named', () => {
    expect(resolveChatEndpoint('omniroute', DEFAULTS, GATEWAY)).toMatchObject({ provider: 'omniroute', label: 'OmniRoute', model: 'auto' });
    expect(resolveChatEndpoint('omniroute', { ...DEFAULTS, model: 'cc/claude-opus-5-5' }, GATEWAY).model).toBe('cc/claude-opus-5-5');
    expect(resolveChatEndpoint('omniroute', { ...DEFAULTS, model: 'my-combo' }, GATEWAY).model).toBe('my-combo');
  });

  test.each([
    ['http://127.0.0.1:20128/v1', 'http://127.0.0.1:20128/v1', '127.0.0.1'],
    ['https://gateway.lan:20128/v1/', 'https://gateway.lan:20128/v1', 'gateway.lan'],
    ['https://route.example.com', 'https://route.example.com/v1', 'route.example.com'],
    ['http://localhost:20128/', 'http://localhost:20128/v1', 'localhost'],
  ])('uses the gateway address %s as %s, and keeps the host out of what callers are shown', (given, used, host) => {
    const endpoint = resolveChatEndpoint('omniroute', DEFAULTS, { ...GATEWAY, OMNIROUTE_BASE_URL: given });

    expect(endpoint.baseUrl).toBe(used);
    expect(`${endpoint.label} ${endpoint.destination} ${endpoint.setupHint}`).not.toContain(host);
  });

  test.each(['localhost:20128', 'ftp://localhost/v1', 'not an address', 'http://user:secret@localhost:20128/v1'])(
    'refuses the address "%s" without repeating it',
    (given) => {
      const attempt = (): unknown => resolveChatEndpoint('omniroute', DEFAULTS, { ...GATEWAY, OMNIROUTE_BASE_URL: given });

      expect(attempt).toThrow(/OMNIROUTE_BASE_URL must be an http or https address/);
      expect(attempt).not.toThrow(/secret/);
    },
  );

  test('refuses a bad OpenAI address the same way', () => {
    expect(() => resolveChatEndpoint('chatgpt', DEFAULTS, { ...OPENAI, OPENAI_BASE_URL: 'file:///etc/passwd' })).toThrow(/OPENAI_BASE_URL must be an http or https address/);
  });
});

describe('sight and reasoning settings', () => {
  test('keeps camera frames away from a gateway unless sight is switched on', () => {
    expect(resolveChatEndpoint('omniroute', DEFAULTS, GATEWAY).sees).toBe(false);
    expect(resolveChatEndpoint('omniroute', { ...DEFAULTS, vision: true }, GATEWAY).sees).toBe(true);
  });

  test('lets sight be switched off for ChatGPT', () => {
    expect(resolveChatEndpoint('chatgpt', { ...DEFAULTS, vision: false }, OPENAI).sees).toBe(false);
  });

  test('trims spaces around a key and a model name', () => {
    const endpoint = resolveChatEndpoint('omniroute', { ...DEFAULTS, model: 'my-combo' }, { OMNIROUTE_API_KEY: '  or-test-key \n' });

    expect(endpoint.apiKey).toBe('or-test-key');
    expect(endpoint.model).toBe('my-combo');
  });

  test('uses a chosen reasoning effort on any route, and none when switched off', () => {
    expect(resolveChatEndpoint('chatgpt', { ...DEFAULTS, reasoningEffort: 'none' }, OPENAI).reasoningEffort).toBe('none');
    expect(resolveChatEndpoint('chatgpt', { ...DEFAULTS, reasoningEffort: 'off' }, OPENAI).reasoningEffort).toBeNull();
    expect(resolveChatEndpoint('cursor', { ...DEFAULTS, reasoningEffort: 'medium' }, GATEWAY).reasoningEffort).toBe('medium');
  });
});

describe('a key that would travel unencrypted', () => {
  const ALLOWED = { ...GATEWAY, TANDEM_ALLOW_PLAIN_HTTP: 'on' };

  test.each([
    ['OMNIROUTE_BASE_URL', 'omniroute', { ...GATEWAY, OMNIROUTE_BASE_URL: 'http://gateway.lan:20128/v1' }],
    ['OMNIROUTE_BASE_URL', 'cursor', { ...GATEWAY, OMNIROUTE_BASE_URL: 'http://192.168.1.20:20128/v1' }],
    ['OPENAI_BASE_URL', 'chatgpt', { ...OPENAI, OPENAI_BASE_URL: 'http://llm.example.com/v1' }],
  ] as const)('refuses a plain http %s on another machine unless that is switched on', (name, mode, env) => {
    const attempt = (): unknown => resolveChatEndpoint(mode, DEFAULTS, env);

    expect(attempt).toThrow(new RegExp(`${name}.*plain http.*https.*TANDEM_ALLOW_PLAIN_HTTP=on`, 's'));
    expect(attempt).not.toThrow(/gateway\.lan|192\.168|llm\.example/);
  });

  test.each(['http://localhost:20128/v1', 'http://127.0.0.1:20128/v1', 'http://[::1]:20128/v1', 'https://route.example.com/v1'])(
    'accepts %s without being asked, since the key is not exposed there',
    (address) => {
      const endpoint = resolveChatEndpoint('omniroute', DEFAULTS, { ...GATEWAY, OMNIROUTE_BASE_URL: address });

      expect(sendsKeyUnencrypted(endpoint)).toBe(false);
    },
  );

  test('goes ahead over plain http when the operator has switched it on, and can still tell', () => {
    const endpoint = resolveChatEndpoint('omniroute', DEFAULTS, { ...ALLOWED, OMNIROUTE_BASE_URL: 'http://gateway.lan:20128/v1/' });

    expect(endpoint.baseUrl).toBe('http://gateway.lan:20128/v1');
    expect(sendsKeyUnencrypted(endpoint)).toBe(true);
  });

  test('rejects a switch value it cannot read', () => {
    expect(() => resolveChatEndpoint('omniroute', DEFAULTS, { ...GATEWAY, TANDEM_ALLOW_PLAIN_HTTP: 'maybe' })).toThrow(/TANDEM_ALLOW_PLAIN_HTTP must be on or off/);
  });
});
