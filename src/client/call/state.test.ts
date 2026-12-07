import { describe, expect, test } from 'vitest';
import { MOUTH_SHAPES } from '../../shared/visemes.ts';
import { createSpeechTracker } from './speechTracker.ts';
import { callReducer, createCallState, ENDING_SOON_MS, isEndingSoon, isReplying, PENDING_REPLY_ID, remainingMs } from './state.ts';
import type { CallAction, CallState } from './state.ts';
import { message } from './testkit.ts';

const START = 50_000;

function initial(overrides: Partial<Parameters<typeof createCallState>[0]> = {}): CallState {
  return createCallState({
    messages: [message('assistant', 'Hello there.', 'greeting')],
    now: START,
    sessionMs: 600_000,
    micMuted: false,
    cameraOn: false,
    voiceInput: 'ready',
    ...overrides,
  });
}

function run(state: CallState, ...actions: CallAction[]): CallState {
  return actions.reduce(callReducer, state);
}

describe('call state', () => {
  test('starts connecting, with the stored messages as the transcript', () => {
    const state = initial();

    expect(state).toMatchObject({ phase: 'connecting', startedAt: START, endsAt: START + 600_000, error: null });
    expect(state.transcript).toEqual([{ id: 'greeting', stableKey: 'greeting', role: 'assistant', text: 'Hello there.', interrupted: false, pending: false }]);
  });

  test('never changes the state object it was given', () => {
    const before = initial();
    const snapshot = structuredClone(before);

    run(before, { type: 'started' }, { type: 'user_said', localId: 'l1', text: 'Hi' }, { type: 'reply_delta', text: 'Yo' });

    expect(before).toEqual(snapshot);
  });

  test('moves from connecting to listening once, on start', () => {
    const started = run(initial(), { type: 'started' });

    expect(started.phase).toBe('listening');
    expect(callReducer({ ...started, phase: 'speaking' }, { type: 'started' }).phase).toBe('speaking');
  });

  test('a caller turn is added as pending, then confirmed by the server', () => {
    const said = run(initial(), { type: 'started' }, { type: 'heard_interim', text: 'I got' }, { type: 'user_said', localId: 'l1', text: 'I got the job' });
    const saved = callReducer(said, { type: 'user_saved', localId: 'l1', message: message('user', 'I got the job', 'u1') });

    expect(said).toMatchObject({ phase: 'thinking', interim: '' });
    expect(said.transcript.at(-1)).toMatchObject({ id: 'l1', pending: true });
    expect(saved.transcript.at(-1)).toMatchObject({ id: 'u1', pending: false });
  });

  test('a reply grows as it arrives and is replaced by the stored message', () => {
    const growing = run(initial(), { type: 'reply_delta', text: 'Good ' }, { type: 'reply_delta', text: 'news.' });
    const saved = callReducer(growing, { type: 'reply_saved', message: message('assistant', 'Good news.', 'a1') });

    expect(growing.transcript.at(-1)).toEqual({ id: PENDING_REPLY_ID, stableKey: 'reply-to-greeting', role: 'assistant', text: 'Good news.', interrupted: false, pending: true });
    expect(saved.transcript).toHaveLength(2);
    expect(saved.transcript.at(-1)).toMatchObject({ id: 'a1', stableKey: 'reply-to-greeting', pending: false });
  });

  test('a stored reply with nothing pending is simply appended', () => {
    const saved = callReducer(initial(), { type: 'reply_saved', message: message('assistant', 'Hi.', 'a1') });

    expect(saved.transcript.map((entry) => entry.id)).toEqual(['greeting', 'a1']);
  });

  test('speaking shows the current sentence as the caption, and clears it after', () => {
    const speaking = run(initial(), { type: 'started' }, { type: 'speech_started', sentence: 'Hello there.', audible: true });
    const done = callReducer(speaking, { type: 'speech_finished' });

    expect(speaking).toMatchObject({ phase: 'speaking', caption: 'Hello there.' });
    expect(done).toMatchObject({ phase: 'listening', caption: '' });
    expect(isReplying(speaking)).toBe(true);
    expect(isReplying(done)).toBe(false);
  });

  test('a failed turn returns to listening and keeps a half-arrived reply, marked cut off', () => {
    const failed = run(
      initial(),
      { type: 'started' },
      { type: 'user_said', localId: 'l1', text: 'Hi' },
      { type: 'reply_delta', text: 'I was' },
      { type: 'turn_failed', error: 'network' },
    );

    expect(failed).toMatchObject({ phase: 'listening', error: 'network' });
    expect(failed.transcript.slice(-2)).toEqual([
      { id: 'l1', stableKey: 'l1', role: 'user', text: 'Hi', interrupted: false, pending: false },
      { id: `${PENDING_REPLY_ID}-2`, stableKey: 'reply-to-l1', role: 'assistant', text: 'I was', interrupted: true, pending: false },
    ]);
  });

  test('a failure while still speaking does not cut the speech short', () => {
    const state = run(initial(), { type: 'speech_started', sentence: 'One.', audible: true }, { type: 'turn_failed', error: 'reply_failed' });

    expect(state.phase).toBe('speaking');
  });

  test('the next turn clears the last error', () => {
    const state = run(initial(), { type: 'turn_failed', error: 'network' }, { type: 'user_said', localId: 'l2', text: 'Again' });

    expect(state.error).toBeNull();
  });
});

describe('interruptions in the transcript', () => {
  test('cut the reply down to what was heard', () => {
    const state = run(initial(), { type: 'speech_started', sentence: 'Hello there.', audible: true }, { type: 'interrupted', heardText: 'Hello' });

    expect(state).toMatchObject({ phase: 'listening', caption: '' });
    expect(state.transcript).toEqual([{ id: 'greeting', stableKey: 'greeting', role: 'assistant', text: 'Hello', interrupted: true, pending: false }]);
  });

  test('leave a fully heard reply unmarked', () => {
    const state = callReducer(initial(), { type: 'interrupted', heardText: 'Hello  there.' });

    expect(state.transcript[0]).toMatchObject({ text: 'Hello there.', interrupted: false });
  });

  test('drop a reply of which nothing was heard', () => {
    const state = run(initial(), { type: 'user_said', localId: 'l1', text: 'Hi' }, { type: 'reply_delta', text: 'Well' }, { type: 'interrupted', heardText: ' ' });

    expect(state.transcript.map((entry) => entry.id)).toEqual(['greeting', 'l1']);
    expect(state.transcript.at(-1)?.pending).toBe(false);
  });

  test('give a cut-off streaming reply an id the next reply will not reuse', () => {
    const state = run(
      initial(),
      { type: 'reply_delta', text: 'One two three' },
      { type: 'interrupted', heardText: 'One two' },
      { type: 'user_said', localId: 'l1', text: 'Stop' },
      { type: 'reply_delta', text: 'Okay' },
    );

    const ids = state.transcript.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(state.transcript[1]).toMatchObject({ text: 'One two', interrupted: true });
  });

  test('change nothing when the caller spoke last', () => {
    const before = run(initial(), { type: 'user_said', localId: 'l1', text: 'Hi' });
    const after = callReducer(before, { type: 'interrupted', heardText: '' });

    expect(after.transcript.map((entry) => entry.text)).toEqual(['Hello there.', 'Hi']);
  });
});

describe('settings, time, and ending', () => {
  test('muting clears what was half heard', () => {
    const state = run(initial(), { type: 'heard_interim', text: 'I was say' }, { type: 'mic_muted', muted: true });
    const unmuted = callReducer(state, { type: 'mic_muted', muted: false });

    expect(state).toMatchObject({ micMuted: true, interim: '' });
    expect(unmuted.micMuted).toBe(false);
  });

  test('tracks the camera, voice input, hearing, and connection', () => {
    const state = run(
      initial(),
      { type: 'camera_set', on: true },
      { type: 'voice_input', status: 'blocked' },
      { type: 'hearing', status: 'silent' },
      { type: 'online', online: false },
    );

    expect(state).toMatchObject({ cameraOn: true, voiceInput: 'blocked', hearing: 'silent', online: false });
  });

  test('returns the same object when a status did not change', () => {
    const state = initial();

    expect(callReducer(state, { type: 'hearing', status: 'ok' })).toBe(state);
    expect(callReducer(state, { type: 'online', online: true })).toBe(state);
  });

  test('counts down and warns in the last minute', () => {
    const early = callReducer(initial(), { type: 'tick', now: START + 1_000 });
    const late = callReducer(early, { type: 'tick', now: START + 600_000 - ENDING_SOON_MS });

    expect(remainingMs(early)).toBe(599_000);
    expect(isEndingSoon(early)).toBe(false);
    expect(isEndingSoon(late)).toBe(true);
  });

  test('extending adds time from the later of now and the old end', () => {
    const extended = callReducer(initial(), { type: 'extended', ms: 5_000 });
    const overdue = run(initial({ sessionMs: 1_000 }), { type: 'tick', now: START + 9_000 }, { type: 'extended', ms: 5_000 });

    expect(extended.endsAt).toBe(START + 605_000);
    expect(remainingMs(overdue)).toBe(5_000);
  });

  test('once ended, nothing changes the call', () => {
    const ended = run(initial(), { type: 'speech_started', sentence: 'Hi.', audible: true }, { type: 'ended', reason: 'hangup', now: START + 5 });
    const after = run(ended, { type: 'reply_delta', text: 'late' }, { type: 'mic_muted', muted: true }, { type: 'tick', now: START + 99 });

    expect(ended).toMatchObject({ phase: 'ended', endReason: 'hangup', caption: '' });
    expect(after).toBe(ended);
    expect(isEndingSoon(ended)).toBe(false);
  });
});

describe('speech tracker', () => {
  test('reports nothing heard and a resting mouth before speech starts', () => {
    const tracker = createSpeechTracker(1);

    expect(tracker.heardText(0)).toBe('');
    expect(tracker.recentText()).toBe('');
    expect(tracker.mouthAt(0)).toEqual(MOUTH_SHAPES.rest);
  });

  test('counts finished sentences in full and the current one up to the present word', () => {
    const tracker = createSpeechTracker(1);
    tracker.begin();
    tracker.sentenceStarted('First one.', 0);
    tracker.sentenceEnded();
    tracker.sentenceStarted('Second sentence here.', 1_000);

    expect(tracker.heardText(1_000)).toBe('First one. Second');
    expect(tracker.heardText(60_000)).toBe('First one. Second sentence here.');
  });

  test('re-times the sentence when the voice reports its position', () => {
    const tracker = createSpeechTracker(1);
    tracker.sentenceStarted('Second sentence here.', 0);

    tracker.boundary('Second sentence '.length, 10);

    expect(tracker.heardText(10)).toBe('Second sentence here.');
  });

  test('forgets the previous reply on begin but remembers recent sentences for echo checks', () => {
    const tracker = createSpeechTracker(1);
    for (const sentence of ['One.', 'Two.', 'Three.', 'Four.']) {
      tracker.sentenceStarted(sentence, 0);
      tracker.sentenceEnded();
    }

    tracker.begin();

    expect(tracker.heardText(0)).toBe('');
    expect(tracker.recentText()).toBe('Two. Three. Four.');
  });

  test('ignores progress reports and endings when nothing is being spoken', () => {
    const tracker = createSpeechTracker(1);
    tracker.sentenceStarted('Hello.', 0);
    tracker.stop();

    tracker.boundary(3, 5);
    tracker.sentenceEnded();

    expect(tracker.heardText(100)).toBe('');
  });
});
