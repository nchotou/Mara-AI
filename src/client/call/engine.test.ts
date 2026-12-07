import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MOUTH_SHAPES } from '../../shared/visemes.ts';
import { ApiError } from '../lib/api.ts';
import { ECHO_TAIL_MS, END_CONFIRM_MS, END_OF_TURN_MS, SILENCE_NOTICE_MS } from './engine.ts';
import { EXTENSION_MS, remainingMs } from './state.ts';
import { conversationWith, createRig, MARA, message } from './testkit.ts';
import type { Rig } from './testkit.ts';
import { BUSY_RETRIES, BUSY_RETRY_MS } from './turnRunner.ts';

const GREETING_SENTENCES = ["Hey, I'm Mara.", 'Good to see you.', "What's on your mind today?"];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

/** A rig that has spoken its greeting and is listening. */
function listeningRig(options: Parameters<typeof createRig>[0] = {}): Rig {
  const rig = createRig(options);
  rig.engine.start();
  rig.playAll();
  vi.advanceTimersByTime(ECHO_TAIL_MS + 1);
  return rig;
}

async function say(rig: Rig, text: string): Promise<void> {
  rig.hear(text);
  await vi.advanceTimersByTimeAsync(END_OF_TURN_MS);
}

/** Says something and has the server answer with `reply`, left queued for speaking. */
async function exchange(rig: Rig, text: string, reply: string): Promise<void> {
  await say(rig, text);
  const turn = rig.turns.at(-1);
  turn?.emit({ type: 'user', message: message('user', text, `u-${rig.turns.length}`) });
  turn?.emit({ type: 'delta', text: reply });
  turn?.emit({ type: 'done', message: message('assistant', reply, `a-${rig.turns.length}`) });
  turn?.finish();
  await vi.advanceTimersByTimeAsync(0);
}

describe('starting a call', () => {
  test('speaks the greeting one sentence at a time, then listens', () => {
    const rig = createRig();

    rig.engine.start();
    const queued = [...rig.queue];
    const first = rig.begin();
    const whileSpeaking = { phase: rig.phase(), caption: rig.engine.getState().caption };
    rig.finish();
    rig.playAll();

    expect(queued).toEqual(GREETING_SENTENCES);
    expect(first).toBe(GREETING_SENTENCES[0]);
    expect(whileSpeaking).toEqual({ phase: 'speaking', caption: GREETING_SENTENCES[0] });
    expect(rig.phase()).toBe('listening');
    expect(rig.recognizer.running).toBe(true);
  });

  test('does not greet again when rejoining a call already under way', () => {
    const conversation = conversationWith([message('assistant', MARA.greeting, 'g'), message('user', 'Hi', 'u'), message('assistant', 'Hello again.', 'a')]);
    const rig = createRig({ conversation });

    rig.engine.start();

    expect(rig.queue).toEqual([]);
    expect(rig.phase()).toBe('listening');
    expect(rig.texts()).toEqual([MARA.greeting, 'Hi', 'Hello again.']);
  });

  test('leaves the microphone off when the call starts muted, and reports missing voice input', () => {
    const rig = createRig({ micMuted: true, supported: false });

    rig.engine.start();
    rig.engine.start();

    expect(rig.recognizer.running).toBe(false);
    expect(rig.engine.getState().voiceInput).toBe('unsupported');
  });

  test('ignores typed text until the call has started', () => {
    const rig = createRig();

    rig.engine.sendText('hello?');

    expect(rig.turns).toHaveLength(0);
  });
});

describe('a spoken turn', () => {
  test('waits for the caller to finish, then sends what they said', async () => {
    const rig = listeningRig();

    rig.interim('I got');
    const interim = rig.engine.getState().interim;
    rig.hear('I got the job');
    const beforePause = rig.turns.length;
    await vi.advanceTimersByTimeAsync(END_OF_TURN_MS);

    expect(interim).toBe('I got');
    expect(beforePause).toBe(0);
    expect(rig.turns).toHaveLength(1);
    expect(rig.turns[0]?.body).toEqual({ text: 'I got the job' });
    expect(rig.phase()).toBe('thinking');
    expect(rig.engine.getState().transcript.at(-1)).toMatchObject({ role: 'user', text: 'I got the job', pending: true });
  });

  test('joins phrases separated by a short pause into one turn', async () => {
    const rig = listeningRig();

    rig.hear('so the thing is');
    await vi.advanceTimersByTimeAsync(END_OF_TURN_MS - 100);
    rig.interim('I am');
    rig.hear('I am moving');
    await vi.advanceTimersByTimeAsync(END_OF_TURN_MS);

    expect(rig.turns.map((turn) => turn.body.text)).toEqual(['so the thing is I am moving']);
  });

  test('speaks each sentence of the reply as soon as it is complete', async () => {
    const rig = listeningRig();
    await say(rig, 'I got the job');
    const turn = rig.turns[0];

    turn?.emit({ type: 'user', message: message('user', 'I got the job', 'u1') });
    turn?.emit({ type: 'delta', text: 'That is ' });
    turn?.emit({ type: 'delta', text: 'great. Tell' });
    const afterFirstSentence = [...rig.queue];
    turn?.emit({ type: 'delta', text: ' me more' });
    turn?.emit({ type: 'done', message: message('assistant', 'That is great. Tell me more', 'a1') });
    turn?.finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(afterFirstSentence).toEqual(['That is great.']);
    expect(rig.queue).toEqual(['That is great.', 'Tell me more']);
    expect(rig.engine.getState().transcript.slice(-2)).toEqual([
      { id: 'u1', stableKey: 'local-1', role: 'user', text: 'I got the job', interrupted: false, pending: false },
      { id: 'a1', stableKey: 'reply-to-local-1', role: 'assistant', text: 'That is great. Tell me more', interrupted: false, pending: false },
    ]);
  });

  test('keeps one key for each line from its first word to its stored form', async () => {
    const rig = listeningRig();
    const keys = (): string[] => rig.engine.getState().transcript.slice(1).map((entry) => entry.stableKey);

    await say(rig, 'I got the job');
    const turn = rig.turns[0];
    turn?.emit({ type: 'delta', text: 'That is ' });
    const whileArriving = keys();
    turn?.emit({ type: 'user', message: message('user', 'I got the job', 'u1') });
    turn?.emit({ type: 'done', message: message('assistant', 'That is great.', 'a1') });

    expect(whileArriving).toEqual(['local-1', 'reply-to-local-1']);
    expect(keys()).toEqual(whileArriving);
  });

  test('returns to listening only once the whole reply has been spoken', async () => {
    const rig = listeningRig();
    await exchange(rig, 'I got the job', 'That is great. Tell me more.');

    rig.begin();
    rig.finish();
    const midway = rig.phase();
    rig.playAll();

    expect(midway).toBe('speaking');
    expect(rig.phase()).toBe('listening');
  });

  test('keeps the speaking state while more of the reply is still on its way', async () => {
    const rig = listeningRig();
    await say(rig, 'Go on');
    rig.turns[0]?.emit({ type: 'delta', text: 'One. Two' });

    rig.playAll();

    expect(rig.phase()).toBe('speaking');
  });

  test('sends a camera frame only while the camera is on', async () => {
    const frame = { mediaType: 'image/jpeg' as const, data: 'QUJD' };
    const rig = listeningRig({ frame });

    await exchange(rig, 'first one', 'Okay.');
    rig.playAll();
    rig.engine.setCameraOn(true);
    await say(rig, 'second one');

    expect(rig.turns[0]?.body.frame).toBeUndefined();
    expect(rig.turns[1]?.body.frame).toEqual(frame);
  });

  test('sends typed text straight away', () => {
    const rig = listeningRig();

    rig.engine.sendText('  typed instead  ');
    rig.engine.sendText('   ');

    expect(rig.turns.map((turn) => turn.body.text)).toEqual(['typed instead']);
  });

  test('typed text replaces spoken words still waiting out the end-of-turn pause', async () => {
    const rig = listeningRig();

    rig.hear('hello');
    rig.engine.sendText('typed instead');
    await vi.advanceTimersByTimeAsync(END_OF_TURN_MS * 2);

    expect(rig.turns.map((turn) => turn.body.text)).toEqual(['typed instead']);
    expect(rig.engine.getState().interim).toBe('');
  });

  test('notes whether the browser is really speaking each sentence aloud', () => {
    const rig = createRig();
    rig.engine.start();

    rig.begin(false);
    const silent = rig.engine.getState().voiceAudible;
    rig.finish();
    rig.begin();

    expect(silent).toBe(false);
    expect(rig.engine.getState().voiceAudible).toBe(true);
  });
});

describe('telling the caller apart from the persona’s own voice', () => {
  test('ignores the microphone picking up the reply being spoken', () => {
    const rig = createRig();
    rig.engine.start();
    rig.begin();
    rig.finish();
    rig.begin();

    rig.interim('good to see you');
    rig.hear('good to see you');

    expect(rig.counts.cancels).toBe(0);
    expect(rig.phase()).toBe('speaking');
    expect(rig.engine.getState().interim).toBe('');
  });

  test('ignores the tail of the reply heard just after it ends, but not later', async () => {
    const rig = createRig();
    rig.engine.start();
    rig.playAll();

    rig.hear("what's on your mind today");
    await vi.advanceTimersByTimeAsync(ECHO_TAIL_MS + END_OF_TURN_MS);
    const duringTail = rig.turns.length;
    await say(rig, "what's on your mind today");

    expect(duringTail).toBe(0);
    expect(rig.turns).toHaveLength(1);
  });

  test('does not treat a single stray word as an interruption', () => {
    const rig = createRig();
    rig.engine.start();
    rig.begin();

    rig.interim('uh');

    expect(rig.counts.cancels).toBe(0);
  });
});

describe('cutting in', () => {
  test('stops the reply at once and reports how much of it was heard', async () => {
    const rig = listeningRig();
    await exchange(rig, 'tell me a story', 'Once there was a fox. It lived by a river. The end.');
    rig.begin();
    rig.finish();
    rig.begin();

    rig.interim('wait, skip to the end');
    const afterCut = { phase: rig.phase(), last: rig.engine.getState().transcript.at(-1), cancels: rig.counts.cancels };
    await say(rig, 'wait, skip to the end');

    expect(afterCut.cancels).toBe(1);
    expect(afterCut.phase).toBe('listening');
    expect(afterCut.last).toMatchObject({ role: 'assistant', text: 'Once there was a fox. It', interrupted: true });
    expect(rig.turns[1]?.body).toEqual({ text: 'wait, skip to the end', interrupted: { heardText: 'Once there was a fox. It' } });
  });

  test('follows the voice’s own progress reports when measuring what was heard', async () => {
    const rig = listeningRig();
    await exchange(rig, 'go', 'It lived by a wide river.');
    rig.begin();

    rig.boundary('It lived by a '.length);
    rig.engine.interrupt();

    expect(rig.engine.getState().transcript.at(-1)).toMatchObject({ text: 'It lived by a wide', interrupted: true });
  });

  test('abandons a reply that is still being written and drops what was never spoken', async () => {
    const rig = listeningRig();
    await say(rig, 'what do you think');
    rig.turns[0]?.emit({ type: 'user', message: message('user', 'what do you think', 'u1') });
    rig.turns[0]?.emit({ type: 'delta', text: 'Well, I' });

    rig.interim('actually never mind that');
    rig.turns[0]?.emit({ type: 'delta', text: ' think this is ignored.' });
    await say(rig, 'actually never mind that');

    expect(rig.turns[0]?.signal?.aborted).toBe(true);
    expect(rig.texts()).toEqual([MARA.greeting, 'what do you think', 'actually never mind that']);
    expect(rig.turns[1]?.body.interrupted).toEqual({ heardText: '' });
    expect(rig.queue).toEqual([]);
  });

  test('lets the caller cut in on the greeting with typed text', () => {
    const rig = createRig();
    rig.engine.start();
    rig.begin();
    rig.finish();
    rig.begin();
    rig.finish();
    rig.begin();
    vi.advanceTimersByTime(60_000);

    rig.engine.sendText('hang on');

    expect(rig.turns[0]?.body.interrupted).toEqual({ heardText: MARA.greeting });
    expect(rig.engine.getState().transcript[0]).toMatchObject({ text: MARA.greeting, interrupted: false });
  });

  test('can be limited to the interrupt button', async () => {
    const rig = listeningRig({ voiceInterrupt: false });
    await exchange(rig, 'tell me a story', 'Once there was a fox. The end.');
    rig.begin();

    rig.interim('wait, skip to the end');
    const afterSpeech = rig.counts.cancels;
    rig.engine.interrupt();
    rig.engine.interrupt();

    expect(afterSpeech).toBe(0);
    expect(rig.counts.cancels).toBe(1);
    expect(rig.phase()).toBe('listening');
  });

  test('retries while the server is still storing the reply that was cut off', async () => {
    const rig = listeningRig({ rejections: [new ApiError('busy', 409), new ApiError('busy', 409)] });

    await say(rig, 'are you there');
    const beforeRetry = rig.turns.length;
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS * 2);

    expect(beforeRetry).toBe(0);
    expect(rig.turns).toHaveLength(1);
    expect(rig.engine.getState().error).toBeNull();
  });

  test('repeats the report of what was heard when the turn carrying it fails', async () => {
    const rig = listeningRig();
    await exchange(rig, 'tell me a story', 'Once there was a fox. It lived by a river. The end.');
    rig.begin();
    rig.finish();
    rig.begin();
    rig.interim('wait, skip to the end');
    await say(rig, 'wait, skip to the end');
    rig.turns[1]?.fail(new ApiError('network', 0));
    await vi.advanceTimersByTimeAsync(0);

    await say(rig, 'are you there');

    expect(rig.turns[2]?.body).toEqual({ text: 'are you there', interrupted: { heardText: 'Once there was a fox. It' } });
  });

  test('keeps that report when the caller cuts in again before the server has the turn', async () => {
    const rig = listeningRig();
    await exchange(rig, 'tell me a story', 'Once there was a fox. It lived by a river. The end.');
    rig.begin();
    rig.finish();
    rig.begin();
    rig.interim('wait, skip to the end');
    await say(rig, 'wait, skip to the end');

    rig.engine.sendText('never mind');

    expect(rig.turns[2]?.body).toEqual({ text: 'never mind', interrupted: { heardText: 'Once there was a fox. It' } });
  });

  test('stops repeating the report once the server has taken the turn', async () => {
    const rig = listeningRig();
    await exchange(rig, 'tell me a story', 'Once there was a fox. It lived by a river. The end.');
    rig.begin();
    rig.finish();
    rig.begin();
    rig.interim('wait, skip to the end');
    await say(rig, 'wait, skip to the end');
    rig.turns[1]?.emit({ type: 'user', message: message('user', 'wait, skip to the end', 'u2') });
    rig.turns[1]?.emit({ type: 'error', error: 'reply_failed' });
    rig.turns[1]?.finish();
    await vi.advanceTimersByTimeAsync(0);

    await say(rig, 'are you there');

    expect(rig.turns[2]?.body).toEqual({ text: 'are you there' });
  });

  test('gives up retrying eventually', async () => {
    const rejections = Array.from({ length: BUSY_RETRIES + 1 }, () => new ApiError('busy', 409));
    const rig = listeningRig({ rejections });

    await say(rig, 'are you there');
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS * (BUSY_RETRIES + 1));

    expect(rig.engine.getState().error).toBe('busy');
    expect(rig.phase()).toBe('listening');
  });
});

describe('when a turn fails', () => {
  test('reports the server’s error code and listens again', async () => {
    const rig = listeningRig();
    await say(rig, 'hello');

    rig.turns[0]?.emit({ type: 'error', error: 'reply_failed' });
    rig.turns[0]?.finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(rig.engine.getState().error).toBe('reply_failed');
    expect(rig.phase()).toBe('listening');
    expect(rig.engine.getState().transcript.at(-1)).toMatchObject({ role: 'user', pending: false });
  });

  test('treats a stream that closes without an ending as a lost connection', async () => {
    const rig = listeningRig();
    await say(rig, 'hello');
    rig.turns[0]?.emit({ type: 'delta', text: 'I was about to' });

    rig.turns[0]?.finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(rig.engine.getState().error).toBe('network');
    expect(rig.engine.getState().transcript.at(-1)).toMatchObject({ text: 'I was about to', interrupted: true, pending: false });
  });

  test.each([
    [new ApiError('rate_limited', 429), 'rate_limited'],
    [new ApiError('network', 0), 'network'],
    [new Error('a bug in this page'), 'client_error'],
  ])('maps a rejected request to an error code', async (failure, code) => {
    const rig = listeningRig();
    await say(rig, 'hello');

    rig.turns[0]?.fail(failure);
    await vi.advanceTimersByTimeAsync(0);

    expect(rig.engine.getState().error).toBe(code);
  });

  test('clears the error when the caller tries again', async () => {
    const rig = listeningRig();
    await say(rig, 'hello');
    rig.turns[0]?.fail(new Error('boom'));
    await vi.advanceTimersByTimeAsync(0);

    await say(rig, 'hello again');

    expect(rig.engine.getState().error).toBeNull();
  });
});

describe('microphone and hearing', () => {
  test('stops listening while muted and resumes after', () => {
    const rig = listeningRig();

    rig.engine.setMicMuted(true);
    const whileMuted = rig.recognizer.running;
    rig.hear('can you hear me');
    rig.engine.setMicMuted(true);
    rig.engine.setMicMuted(false);

    expect(whileMuted).toBe(false);
    expect(rig.engine.getState().interim).toBe('');
    expect(rig.recognizer.running).toBe(true);
  });

  test('says it cannot hear the caller after a long silence, until they speak', () => {
    const rig = listeningRig();

    vi.advanceTimersByTime(SILENCE_NOTICE_MS + 1_000);
    const afterSilence = rig.engine.getState().hearing;
    rig.interim('hello hello');

    expect(afterSilence).toBe('silent');
    expect(rig.engine.getState().hearing).toBe('ok');
  });

  test('does not complain about silence while muted', () => {
    const rig = listeningRig();
    rig.engine.setMicMuted(true);

    vi.advanceTimersByTime(SILENCE_NOTICE_MS * 2);

    expect(rig.engine.getState().hearing).toBe('ok');
  });

  test('records why voice input stopped working, and whether the browser is online', () => {
    const rig = listeningRig();

    rig.problem('blocked');
    rig.engine.setOnline(false);

    expect(rig.engine.getState()).toMatchObject({ voiceInput: 'blocked', online: false });
  });
});

describe('ending a call', () => {
  test('ends by itself when the session runs out', async () => {
    const rig = listeningRig({ sessionMinutes: 1 });

    await vi.advanceTimersByTimeAsync(61_000);

    expect(rig.engine.getState()).toMatchObject({ phase: 'ended', endReason: 'timeout' });
    expect(rig.counts.ends).toBe(1);
    expect(rig.recognizer.running).toBe(false);
  });

  test('"keep going" adds time', async () => {
    const rig = listeningRig({ sessionMinutes: 1 });
    const before = remainingMs(rig.engine.getState());

    rig.engine.extend();
    await vi.advanceTimersByTimeAsync(61_000);

    expect(remainingMs(rig.engine.getState())).toBeGreaterThan(before);
    expect(rig.phase()).not.toBe('ended');
    expect(rig.engine.getState().endsAt - rig.engine.getState().startedAt).toBe(60_000 + EXTENSION_MS);
  });

  test('hanging up stops speech, the stream, and the microphone, once', async () => {
    const rig = listeningRig();
    await say(rig, 'hello');
    const listener = vi.fn();
    rig.engine.subscribe(listener);

    const confirmed = await rig.engine.end();
    const again = await rig.engine.end();
    rig.engine.sendText('still there?');

    expect([confirmed, again]).toEqual([true, true]);
    expect(rig.counts.ends).toBe(1);
    expect(rig.turns[0]?.signal?.aborted).toBe(true);
    expect(rig.engine.getState()).toMatchObject({ phase: 'ended', endReason: 'hangup' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(rig.turns).toHaveLength(1);
  });

  test('tells the server how much of the reply was heard when hanging up mid-sentence', async () => {
    const rig = listeningRig();
    await exchange(rig, 'tell me a story', 'Once there was a fox. It lived by a river.');
    rig.begin();
    rig.finish();
    rig.begin();

    await rig.engine.end();

    expect(rig.endCalls).toEqual([{ heardText: 'Once there was a fox. It' }]);
  });

  test('passes on a cut-off the server has not been told about yet', async () => {
    const rig = listeningRig();
    await exchange(rig, 'go', 'It lived by a wide river.');
    rig.begin();
    rig.boundary('It lived by a '.length);
    rig.engine.interrupt();

    await rig.engine.end();

    expect(rig.endCalls).toEqual([{ heardText: 'It lived by a wide' }]);
  });

  test('reports nothing extra when hanging up after the reply was heard in full', async () => {
    const rig = listeningRig();
    await exchange(rig, 'go', 'It lived by a wide river.');
    rig.playAll();

    await rig.engine.end();

    expect(rig.endCalls).toEqual([undefined]);
  });

  test('reports no cut-off for a turn the server never acknowledged', async () => {
    const rig = listeningRig();
    await exchange(rig, 'go', 'It lived by a wide river.');
    rig.playAll();
    vi.advanceTimersByTime(ECHO_TAIL_MS + 1);
    await say(rig, 'first thought');

    rig.engine.sendText('second thought');
    await vi.advanceTimersByTimeAsync(0);
    await rig.engine.end();

    expect(rig.turns.at(-1)?.body).toEqual({ text: 'second thought' });
    expect(rig.endCalls).toEqual([undefined]);
  });

  test('passes on a cut-off whose turn the server never acknowledged', async () => {
    const rig = listeningRig();
    await exchange(rig, 'go', 'It lived by a wide river.');
    rig.begin();
    rig.boundary('It lived by a '.length);
    rig.engine.interrupt();
    await say(rig, 'hold on');

    await rig.engine.end();

    expect(rig.turns[1]?.body.interrupted).toEqual({ heardText: 'It lived by a wide' });
    expect(rig.endCalls).toEqual([{ heardText: 'It lived by a wide' }]);
  });

  test('gives every hang-up the same answer while the first is still being confirmed', async () => {
    let release: () => void = () => {};
    const endWaitsFor = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rig = listeningRig({ endFails: true, endWaitsFor });

    const first = rig.engine.end();
    const second = rig.engine.end();
    release();

    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(rig.counts.ends).toBe(1);
  });

  test('lets the page ask how an end by timeout went', async () => {
    const rig = listeningRig({ sessionMinutes: 1, endFails: true });

    await vi.advanceTimersByTimeAsync(61_000);

    expect(await rig.engine.end()).toBe(false);
    expect(rig.counts.ends).toBe(1);
  });

  test('stops waiting for the server to confirm the end after a while', async () => {
    const rig = listeningRig({ endWaitsFor: new Promise<void>(() => {}) });

    const ending = rig.engine.end();
    await vi.advanceTimersByTimeAsync(END_CONFIRM_MS);

    expect(await ending).toBe(false);
    expect(rig.phase()).toBe('ended');
  });

  test('reports when the server could not be told the call ended', async () => {
    const rig = listeningRig({ endFails: true });

    expect(await rig.engine.end()).toBe(false);
    expect(rig.phase()).toBe('ended');
  });

  test('leaving the page stops everything without ending the conversation', async () => {
    const rig = listeningRig();
    await say(rig, 'hello');
    const listener = vi.fn();
    const unsubscribe = rig.engine.subscribe(listener);

    rig.engine.dispose();
    rig.engine.dispose();
    rig.turns[0]?.emit({ type: 'delta', text: 'Late words.' });
    rig.engine.sendText('anyone?');
    unsubscribe();

    expect(rig.counts.ends).toBe(0);
    expect(rig.turns[0]?.signal?.aborted).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(rig.queue).toEqual([]);
    expect(await rig.engine.end()).toBe(true);
  });
});

describe('the mouth', () => {
  test('rests when silent and moves while a sentence is spoken', () => {
    const rig = createRig();
    rig.engine.start();
    const before = rig.engine.mouth();

    rig.begin();
    const shapes = Array.from({ length: 20 }, () => {
      vi.advanceTimersByTime(40);
      return rig.engine.mouth();
    });
    rig.engine.interrupt();

    expect(before).toEqual(MOUTH_SHAPES.rest);
    expect(shapes.some((shape) => shape.open > MOUTH_SHAPES.rest.open)).toBe(true);
    expect(rig.engine.mouth()).toEqual(MOUTH_SHAPES.rest);
  });
});
