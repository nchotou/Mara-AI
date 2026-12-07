import { describe, expect, test } from 'vitest';
import { getPersona } from '../../shared/personas.ts';
import { silentLogger } from '../logger.ts';
import { createBrain, hasClaudeCredentials, SETUP_HINT, withFallback } from './index.ts';
import { buildMessages, buildSystemPrompt, INTERRUPTED_MARK, JOIN_NOTE, supportsServerFallback } from './prompt.ts';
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
  return { status: () => ({ provider: 'claude', model, note: 'primary' }), reply: run };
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
    expect(brain.status()).toMatchObject({ provider: 'scripted', model: null });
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
      return path.includes('Roaming');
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
    const brain = withFallback(primary, fallback, silentLogger);

    expect(await collect(brain.reply(turnFor('hi')))).toBe('From Claude');
    expect(brain.status().provider).toBe('claude');
  });

  test('switches to the fallback for good when credentials are rejected', async () => {
    let calls = 0;
    const primary = brainThat(async function* () {
      calls += 1;
      throw new BrainUnavailableError('Claude rejected the configured credentials.');
    });
    const brain = withFallback(primary, fallback, silentLogger);

    const first = await collect(brain.reply(turnFor('who are you')));
    const second = await collect(brain.reply(turnFor('who are you')));

    expect(first).toContain('Mara');
    expect(second).toBe(first);
    expect(calls).toBe(1);
    expect(brain.status()).toMatchObject({ provider: 'scripted' });
    expect(brain.status().note).toContain('Claude rejected the configured credentials.');
    expect(brain.status().note).toContain(SETUP_HINT);
  });

  test('fails a busy turn instead of answering it from the demo brain, then carries on', async () => {
    let calls = 0;
    const primary = brainThat(async function* () {
      calls += 1;
      if (calls === 1) throw new BrainBusyError('Claude is rate limiting this account.');
      yield 'Back';
    });
    const brain = withFallback(primary, fallback, silentLogger);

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
    const brain = withFallback(primary, fallback, silentLogger);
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
    const brain = withFallback(primary, fallback, silentLogger);

    await expect(collect(brain.reply(turnFor('hi')))).rejects.toBeInstanceOf(BrainUnavailableError);
    expect(brain.status().provider).toBe('scripted');
  });

  test('stays quiet when the failure was the caller hanging up', async () => {
    const controller = new AbortController();
    const primary = brainThat(async function* () {
      controller.abort();
      throw new Error('aborted');
    });
    const brain = withFallback(primary, fallback, silentLogger);

    expect(await collect(brain.reply(turnFor('hi', [greeting], controller.signal)))).toBe('');
    expect(brain.status().provider).toBe('claude');
  });
});

describe('createBrain', () => {
  const claude = brainThat(async function* () {
    yield 'claude';
  });
  const base = { model: 'claude-opus-5-5', logger: silentLogger, pathExists: () => false };

  test('uses the scripted brain when asked to', () => {
    const brain = createBrain({ ...base, mode: 'scripted', env: { ANTHROPIC_API_KEY: 'k' }, createClaude: () => claude });

    expect(brain.status().provider).toBe('scripted');
  });

  test('uses the scripted brain and says how to connect Claude when no credentials exist', () => {
    const brain = createBrain({ ...base, mode: 'auto', env: {}, createClaude: () => claude });

    expect(brain.status()).toMatchObject({ provider: 'scripted' });
    expect(brain.status().note).toContain(SETUP_HINT);
  });

  test('uses Claude with the configured model when credentials exist', async () => {
    const models: string[] = [];
    const brain = createBrain({
      ...base,
      mode: 'auto',
      env: { ANTHROPIC_API_KEY: 'k' },
      createClaude: (model) => {
        models.push(model);
        return claude;
      },
    });

    expect(models).toEqual(['claude-opus-5-5']);
    expect(await collect(brain.reply(turnFor('hi')))).toBe('claude');
  });

  test('tries Claude without checking for credentials when forced', () => {
    const brain = createBrain({ ...base, mode: 'claude', env: {}, createClaude: () => claude });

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
    expect(failing.note).toContain(SETUP_HINT);
    expect(reply).toBe('claude');
    expect(brain.status().note).toBe('primary');
  });
});
