import { describe, expect, test } from 'vitest';
import { getPersona } from '../../shared/personas.ts';
import { silentLogger } from '../logger.ts';
import type { Logger } from '../logger.ts';
import { CLAUDE_SETUP_HINT, createBrain, hasClaudeCredentials, withFallback } from './index.ts';
import type { ClaudeChoice } from './index.ts';
import { buildChatMessages, buildMessages, buildSystemPrompt, INTERRUPTED_MARK, JOIN_NOTE, supportsServerFallback } from './prompt.ts';
import type { ChatEndpoint } from './providers.ts';
import { createScriptedBrain, DEMO_NOTE, mirrorPhrase, scriptedReply } from './scripted.ts';
import { BrainBusyError, BrainUnavailableError } from './types.ts';
import type { Brain, BrainTurn, HistoryTurn } from './types.ts';

const mara = getPersona('mara');
const idris = getPersona('idris');
const greeting: HistoryTurn = { role: 'assistant', text: mara.greeting, interrupted: false };

function turnFor(userText: string, history: readonly HistoryTurn[] = [greeting], signal: AbortSignal = new AbortController().signal): BrainTurn {
  return { persona: mara, history, userText, signal };
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const delta of stream) text += delta;
  return text;
}

function brainThat(run: (turn: BrainTurn) => AsyncIterable<string>, model: string = 'primary'): Brain {
  return {
    status: () => ({ provider: 'claude', label: 'Claude', model, sees: true, destination: 'Anthropic’s API', note: 'primary' }),
    reply: run,
  };
}

describe('system prompt', () => {
  test('names the persona, states its manner, and is identical on every call', () => {
    const prompt = buildSystemPrompt(idris);

    expect(prompt).toContain('You are Idris');
    expect(prompt).toContain(idris.manner);
    expect(buildSystemPrompt(idris)).toBe(prompt);
  });

  test('differs between personas', () => {
    expect(buildSystemPrompt(mara)).not.toBe(buildSystemPrompt(idris));
  });
});

describe('buildMessages', () => {
  test('opens with a caller turn when the stored history starts with the greeting', () => {
    const messages = buildMessages([greeting], 'Hi');

    expect(messages).toEqual([
      { role: 'user', content: JOIN_NOTE },
      { role: 'assistant', content: mara.greeting },
      { role: 'user', content: 'Hi' },
    ]);
  });

  test('adds no join note when the history already starts with the caller', () => {
    const messages = buildMessages([{ role: 'user', text: 'Hello', interrupted: false }], 'Still there?');

    expect(messages.map((message) => message.role)).toEqual(['user', 'user']);
  });

  test('marks a reply the caller cut short and skips empty turns', () => {
    const history: HistoryTurn[] = [
      { role: 'user', text: 'Tell me a story', interrupted: false },
      { role: 'assistant', text: 'Once upon a time', interrupted: true },
      { role: 'assistant', text: '   ', interrupted: false },
    ];

    const messages = buildMessages(history, 'Shorter please');

    expect(messages).toEqual([
      { role: 'user', content: 'Tell me a story' },
      { role: 'assistant', content: `Once upon a time${INTERRUPTED_MARK}` },
      { role: 'user', content: 'Shorter please' },
    ]);
  });

  test('puts the camera frame before the words of the latest turn only', () => {
    const messages = buildMessages([greeting], 'What am I holding?', { mediaType: 'image/jpeg', data: 'QUJD' });

    expect(messages.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
        { type: 'text', text: 'What am I holding?' },
      ],
    });
    expect(typeof messages[1]?.content).toBe('string');
  });

  test('lays the same turns out for an OpenAI-style chat service, system prompt first', () => {
    const history: HistoryTurn[] = [greeting, { role: 'user', text: 'Hi', interrupted: false }, { role: 'assistant', text: 'So I', interrupted: true }];

    const messages = buildChatMessages(mara, history, 'Wait');

    expect(messages).toEqual([
      { role: 'system', content: buildSystemPrompt(mara) },
      { role: 'user', content: JOIN_NOTE },
      { role: 'assistant', content: mara.greeting },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: `So I${INTERRUPTED_MARK}` },
      { role: 'user', content: 'Wait' },
    ]);
  });

  test('attaches the camera frame to the latest chat turn as a data address', () => {
    const messages = buildChatMessages(mara, [greeting], 'What am I holding?', { mediaType: 'image/jpeg', data: 'QUJD' });

    expect(messages.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'What am I holding?' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
      ],
    });
  });

  test('knows which models can use a server-side fallback', () => {
    expect(supportsServerFallback('claude-opus-5-5')).toBe(true);
    expect(supportsServerFallback('claude-haiku-5-5')).toBe(false);
  });
});

describe('scripted replies', () => {
  test('says plainly that it is an AI when asked', () => {
    expect(scriptedReply(turnFor('wait, are you a real person?'))).toContain('an AI persona, not a person');
  });

  test('explains demo mode once, on the caller’s first turn', () => {
    const first = scriptedReply(turnFor('hello'));
    const later = scriptedReply(turnFor('hello', [greeting, { role: 'user', text: 'hi', interrupted: false }]));

    expect(first.startsWith(DEMO_NOTE)).toBe(true);
    expect(later).not.toContain(DEMO_NOTE);
  });

  test('responds to a feeling with a question about it', () => {
    expect(scriptedReply(turnFor('I am so stressed about work this week'))).toContain('heaviest part');
  });

  test('admits it cannot answer factual questions', () => {
    expect(scriptedReply(turnFor('What is the capital of Peru?'))).toContain('cannot answer that properly in demo mode');
  });

  test('asks for more after a very short turn', () => {
    expect(scriptedReply(turnFor('maybe later'))).toContain('Go on, I am listening.');
  });

  test('reflects a longer statement back in the second person', () => {
    const reply = scriptedReply({ persona: idris, userText: 'I think my job is changing, and fast.', history: [greeting] });

    expect(reply).toContain('you think your job is changing');
  });

  test('mirrors pronouns and keeps the phrase short', () => {
    expect(mirrorPhrase("I'm sure my sister told me")).toBe('you are sure your sister told you');
    expect(mirrorPhrase('Mostly I worry about it')).toBe('mostly you worry about it');
    expect(mirrorPhrase('one two three four five six seven eight nine ten eleven twelve thirteen').split(' ')).toHaveLength(12);
  });

  test('leaves words alone that happen to name something built into every object', () => {
    expect(mirrorPhrase('I wrote a constructor today, toString too')).toBe('you wrote a constructor today toString too');
  });

  test('capitalises the reflected phrase only where it starts a sentence', () => {
    // Arrange
    const said = (text: string): HistoryTurn => ({ role: 'user', text, interrupted: false });
    const userText = 'Mostly I worry about rambling on forever';

    // Act
    const midSentence = scriptedReply(turnFor(userText, [greeting, said('one')]));
    const sentenceStart = scriptedReply(turnFor(userText, [greeting, said('one'), said('two')]));

    // Assert
    expect(midSentence).toContain('Huh, mostly you worry about rambling on forever.');
    expect(sentenceStart).toContain('I like that. Mostly you worry about rambling on forever.');
  });

  test('streams the scripted reply word by word', async () => {
    const brain = createScriptedBrain({ wordDelayMs: 0 });
    const turn = turnFor('I think my job is changing quite fast');

    const spoken = await collect(brain.reply(turn));

    expect(spoken).toBe(scriptedReply(turn));
    expect(brain.status()).toMatchObject({ provider: 'scripted', label: 'Demo', model: null, sees: false, destination: null });
  });

  test('pauses between words and stops as soon as the call is aborted', async () => {
    const controller = new AbortController();
    const pauses: number[] = [];
    const brain = createScriptedBrain({
      wordDelayMs: 7,
      note: 'custom note',
      sleep: async (ms) => {
        pauses.push(ms);
        controller.abort();
      },
    });

    const spoken = await collect(brain.reply(turnFor('hello', [greeting], controller.signal)));

    expect(spoken).toBe('Heads');
    expect(pauses).toEqual([7]);
    expect(brain.status().note).toBe('custom note');
  });

  test('uses a real timer when no sleep is supplied', async () => {
    const brain = createScriptedBrain({ wordDelayMs: 1 });

    const spoken = await collect(brain.reply(turnFor('who are you')));

    expect(spoken).toContain('Mara');
  });
});

describe('credential detection', () => {
  const noFiles = (): boolean => false;

  test('finds a key or token in the environment', () => {
    expect(hasClaudeCredentials({ ANTHROPIC_API_KEY: 'k' }, noFiles)).toBe(true);
    expect(hasClaudeCredentials({ ANTHROPIC_AUTH_TOKEN: 't' }, noFiles)).toBe(true);
  });

  test('finds a signed-in profile folder', () => {
    const seen: string[] = [];
    const found = hasClaudeCredentials({ APPDATA: 'C:\\Roaming' }, (path) => {
      seen.push(path);
      return path.includes('C:\\Roaming\\anthropic');
    });

    expect(found).toBe(true);
    expect(seen).toHaveLength(2);
  });

  test('reports nothing when there is no key and no profile', () => {
    expect(hasClaudeCredentials({}, noFiles)).toBe(false);
  });
});

describe('withFallback', () => {
  const fallback = createScriptedBrain({ wordDelayMs: 0 });

  test('passes the primary reply through untouched', async () => {
    const primary = brainThat(async function* () {
      yield 'From ';
      yield 'Claude';
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });

    expect(await collect(brain.reply(turnFor('hi')))).toBe('From Claude');
    expect(brain.status().provider).toBe('claude');
  });

  test('switches to the fallback for good when credentials are rejected', async () => {
    let calls = 0;
    const primary = brainThat(async function* () {
      calls += 1;
      throw new BrainUnavailableError('Claude rejected the configured credentials.');
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });

    const first = await collect(brain.reply(turnFor('who are you')));
    const second = await collect(brain.reply(turnFor('who are you')));

    expect(first).toContain('Mara');
    expect(second).toBe(first);
    expect(calls).toBe(1);
    expect(brain.status()).toMatchObject({ provider: 'scripted' });
    expect(brain.status().note).toContain('Claude rejected the configured credentials.');
    expect(brain.status().note).toContain(CLAUDE_SETUP_HINT);
  });

  test('fails a busy turn instead of answering it from the demo brain, then carries on', async () => {
    let calls = 0;
    const primary = brainThat(async function* () {
      calls += 1;
      if (calls === 1) throw new BrainBusyError('Claude is rate limiting this account.');
      yield 'Back';
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });

    await expect(collect(brain.reply(turnFor('who are you')))).rejects.toBeInstanceOf(BrainBusyError);
    const second = await collect(brain.reply(turnFor('who are you')));

    expect(second).toBe('Back');
    expect(brain.status().provider).toBe('claude');
  });

  test('reports a reply that failed partway through, after passing on the part that arrived', async () => {
    const primary = brainThat(async function* () {
      yield 'Half a';
      throw new Error('socket closed');
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });
    const heard: string[] = [];

    const failure = (async () => {
      for await (const delta of brain.reply(turnFor('hi'))) heard.push(delta);
    })();

    await expect(failure).rejects.toThrow('socket closed');
    expect(heard).toEqual(['Half a']);
  });

  test('does not restart in the demo brain when credentials fail partway through a reply', async () => {
    const primary = brainThat(async function* () {
      yield 'Half a';
      throw new BrainUnavailableError('Claude rejected the configured credentials.');
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainUnavailableError);
    expect(brain.status().provider).toBe('scripted');
  });

  test('keeps the reason to the server log when told not to reveal problems', async () => {
    const errors: string[] = [];
    const logger: Logger = { ...silentLogger, error: (message, fields) => void errors.push(`${message} ${JSON.stringify(fields ?? {})}`) };
    const primary = brainThat(async function* () {
      throw new BrainUnavailableError('Claude rejected the configured credentials.');
    });
    const brain = withFallback(primary, fallback, { logger, revealProblems: false });

    await collect(brain.reply(turnFor('who are you')));

    expect(brain.status().note).toBe('Using the demo brain: the configured one is not answering. The server log says why.');
    expect(errors.join(' ')).toContain('Claude rejected the configured credentials.');
  });

  test('stays quiet when the failure was the caller hanging up', async () => {
    const controller = new AbortController();
    const primary = brainThat(async function* () {
      controller.abort();
      throw new Error('aborted');
    });
    const brain = withFallback(primary, fallback, { logger: silentLogger, revealProblems: true });

    expect(await collect(brain.reply(turnFor('hi', [greeting], controller.signal)))).toBe('');
    expect(brain.status().provider).toBe('claude');
  });
});

describe('createBrain', () => {
  const claude = brainThat(async function* () {
    yield 'claude';
  });
  const chat = (endpoint: ChatEndpoint): Brain => ({
    status: () => ({
      provider: endpoint.provider,
      label: endpoint.label,
      model: endpoint.model,
      sees: endpoint.sees,
      destination: endpoint.destination,
      note: 'chat',
    }),
    async *reply() {
      yield 'chat';
    },
  });
  const unexpected = (): Brain => {
    throw new Error('This brain should not have been built.');
  };
  const settings = { model: null, vision: null, reasoningEffort: null };
  const base = { settings, logger: silentLogger, revealProblems: true, pathExists: () => false, createClaude: () => claude, createChat: unexpected };

  test('uses the scripted brain when asked to', () => {
    const brain = createBrain({ ...base, mode: 'scripted', env: { ANTHROPIC_API_KEY: 'k' }, createClaude: unexpected });

    expect(brain.status().provider).toBe('scripted');
  });

  test('uses the scripted brain and says how to connect Claude when no credentials exist', () => {
    const brain = createBrain({ ...base, mode: 'auto', env: {} });

    expect(brain.status()).toMatchObject({ provider: 'scripted' });
    expect(brain.status().note).toContain(CLAUDE_SETUP_HINT);
  });

  test('stays on Claude or the demo when left on automatic, whatever other keys are around', () => {
    const brain = createBrain({ ...base, mode: 'auto', env: { OPENAI_API_KEY: 'sk-openai-test', OMNIROUTE_API_KEY: 'or-test-key' } });

    expect(brain.status().provider).toBe('scripted');
  });

  test('uses Claude with its default model and sight when credentials exist', async () => {
    const choices: ClaudeChoice[] = [];
    const brain = createBrain({
      ...base,
      mode: 'auto',
      env: { ANTHROPIC_API_KEY: 'k' },
      createClaude: (choice) => {
        choices.push(choice);
        return claude;
      },
    });

    expect(choices).toEqual([{ model: 'claude-opus-5-5', sees: true }]);
    expect(await collect(brain.reply(turnFor('hi')))).toBe('claude');
  });

  test('gives Claude the chosen model and keeps frames from it when sight is switched off', () => {
    const choices: ClaudeChoice[] = [];
    createBrain({
      ...base,
      mode: 'claude',
      settings: { ...settings, model: 'claude-haiku-5-5', vision: false },
      env: {},
      createClaude: (choice) => {
        choices.push(choice);
        return claude;
      },
    });

    expect(choices).toEqual([{ model: 'claude-haiku-5-5', sees: false }]);
  });

  test('tries Claude without checking for credentials when forced', () => {
    const brain = createBrain({ ...base, mode: 'claude', env: {} });

    expect(brain.status().provider).toBe('claude');
  });

  test('never answers from the demo brain when Claude is forced, and says why replies are failing', async () => {
    let working = false;
    const flaky = brainThat(async function* () {
      if (!working) throw new BrainUnavailableError('No Claude credentials were found.');
      yield 'claude';
    });
    const brain = createBrain({ ...base, mode: 'claude', env: {}, createClaude: () => flaky });

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainUnavailableError);
    const failing = brain.status();
    working = true;
    const reply = await collect(brain.reply(turnFor('hi')));

    expect(failing).toMatchObject({ provider: 'claude' });
    expect(failing.note).toContain('No Claude credentials were found.');
    expect(failing.note).toContain(CLAUDE_SETUP_HINT);
    expect(reply).toBe('claude');
    expect(brain.status().note).toBe('primary');
  });

  test('keeps saying why replies fail after a turn that produced no words', async () => {
    let attempts = 0;
    const flaky = brainThat(async function* () {
      attempts += 1;
      if (attempts === 1) throw new BrainUnavailableError('No Claude credentials were found.');
      // A caller who hangs up, or a reply with nothing in it, proves nothing about the fix.
    });
    const brain = createBrain({ ...base, mode: 'claude', env: {}, createClaude: () => flaky });

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainUnavailableError);
    const silent = await collect(brain.reply(turnFor('hi')));

    expect(silent).toBe('');
    expect(brain.status().note).toContain('No Claude credentials were found.');
  });

  test('says on the settings page when the last reply failed for a passing reason, until one succeeds', async () => {
    let attempts = 0;
    const flaky = brainThat(async function* () {
      attempts += 1;
      if (attempts === 1) throw new BrainBusyError('Claude could not be reached.');
      yield 'claude';
    });
    const brain = createBrain({ ...base, mode: 'claude', env: {}, createClaude: () => flaky });

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainBusyError);
    const failing = brain.status().note;
    await collect(brain.reply(turnFor('hi')));

    expect(failing).toBe('Claude could not be reached. The last reply failed for that reason; it may pass on its own.');
    expect(brain.status().note).toBe('primary');
  });

  test.each([
    [new BrainUnavailableError('Claude rejected the configured credentials.'), 'Replies are failing. The server log says why.'],
    [new BrainBusyError('Claude is rate limiting this account.'), 'The last reply failed. The server log says why.'],
  ])('tells visitors only that replies are failing when told not to reveal problems', async (problem, note) => {
    const failing = brainThat(async function* () {
      throw problem;
    });
    const brain = createBrain({ ...base, revealProblems: false, mode: 'claude', env: {}, createClaude: () => failing });

    await collect(brain.reply(turnFor('hi'))).catch(() => undefined);

    expect(brain.status().note).toBe(note);
  });

  test.each([
    ['chatgpt', { OPENAI_API_KEY: 'sk-openai-test' }, 'ChatGPT'],
    ['chatgpt', { OMNIROUTE_API_KEY: 'or-test-key' }, 'ChatGPT via OmniRoute'],
    ['cursor', { OMNIROUTE_API_KEY: 'or-test-key' }, 'Cursor via OmniRoute'],
    ['antigravity', { OMNIROUTE_API_KEY: 'or-test-key' }, 'Antigravity via OmniRoute'],
    ['omniroute', { OMNIROUTE_API_KEY: 'or-test-key' }, 'OmniRoute'],
  ] as const)('connects %s with %o as "%s", without touching Claude', async (mode, env, label) => {
    const endpoints: ChatEndpoint[] = [];
    const brain = createBrain({
      ...base,
      mode,
      env,
      createClaude: unexpected,
      createChat: (endpoint) => {
        endpoints.push(endpoint);
        return chat(endpoint);
      },
    });

    expect(endpoints).toHaveLength(1);
    expect(brain.status()).toMatchObject({ provider: mode, label });
    expect(await collect(brain.reply(turnFor('hi')))).toBe('chat');
  });

  test('passes the chosen model and settings to the chat route', () => {
    const endpoints: ChatEndpoint[] = [];
    createBrain({
      ...base,
      mode: 'cursor',
      settings: { model: 'composer-2.5', vision: true, reasoningEffort: 'medium' },
      env: { OMNIROUTE_API_KEY: 'or-test-key' },
      createChat: (endpoint) => {
        endpoints.push(endpoint);
        return chat(endpoint);
      },
    });

    expect(endpoints[0]).toMatchObject({ model: 'cu/composer-2.5', sees: true, reasoningEffort: 'medium' });
  });

  test('records at startup which route a chat brain takes, for the operator, without the key', () => {
    const lines: string[] = [];
    const logger: Logger = { ...silentLogger, info: (message, fields) => void lines.push(`${message} ${JSON.stringify(fields ?? {})}`) };

    createBrain({ ...base, logger, mode: 'chatgpt', env: { OMNIROUTE_API_KEY: 'or-test-key' }, createChat: chat });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('ChatGPT via OmniRoute');
    expect(lines[0]).toContain('http://localhost:20128/v1');
    expect(lines[0]).toContain('cx/gpt-6.1-sol-low');
    expect(lines[0]).not.toContain('or-test-key');
  });

  test.each(['chatgpt', 'cursor', 'antigravity', 'omniroute'] as const)('refuses to start %s without its key, naming the setting', (mode) => {
    expect(() => createBrain({ ...base, mode, env: {} })).toThrow(new RegExp(`TANDEM_BRAIN=${mode}.*_API_KEY`, 's'));
  });

  test('never answers from the demo brain when a chat route fails, and gives that route’s own advice', async () => {
    const failing: Brain = {
      ...chat({ provider: 'cursor', label: 'Cursor via OmniRoute', model: 'cu/auto', sees: false, destination: 'd' } as ChatEndpoint),
      async *reply() {
        throw new BrainUnavailableError('Cursor via OmniRoute rejected the configured key.');
      },
    };
    const brain = createBrain({ ...base, mode: 'cursor', env: { OMNIROUTE_API_KEY: 'or-test-key' }, createChat: () => failing });

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainUnavailableError);

    expect(brain.status()).toMatchObject({ provider: 'cursor' });
    expect(brain.status().note).toContain('Cursor via OmniRoute rejected the configured key.');
    expect(brain.status().note).toContain('OMNIROUTE_API_KEY');
    expect(brain.status().note).not.toContain('ant auth login');
  });

  test('warns once at startup when the key would cross a network unencrypted, and never logs the key', () => {
    const warnings: string[] = [];
    const logger: Logger = { ...silentLogger, warn: (message, fields) => void warnings.push(`${message} ${JSON.stringify(fields ?? {})}`) };
    const env = { OMNIROUTE_API_KEY: 'or-test-key', TANDEM_ALLOW_PLAIN_HTTP: 'on' };

    createBrain({ ...base, logger, mode: 'omniroute', env, createChat: chat });
    createBrain({ ...base, logger, mode: 'omniroute', env: { ...env, OMNIROUTE_BASE_URL: 'http://gateway.lan:20128/v1' }, createChat: chat });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('gateway.lan:20128');
    expect(warnings[0]).not.toContain('or-test-key');
  });
});
