import { describe, expect, test } from 'vitest';
import type { BrainStatus } from '../../shared/types.ts';
import { BRAIN_OPTIONS, brainChipText, cameraHint, isLiveBrain, privacyNotes } from './brain.ts';

const claude: BrainStatus = {
  provider: 'claude',
  label: 'Claude',
  model: 'claude-opus-5-5',
  sees: true,
  destination: 'Anthropic’s API',
  note: 'Replies come from claude-opus-5-5.',
};
const demo: BrainStatus = { provider: 'scripted', label: 'Demo', model: null, sees: false, destination: null, note: 'Demo brain.' };
const cursor: BrainStatus = {
  provider: 'cursor',
  label: 'Cursor via OmniRoute',
  model: 'cu/auto',
  sees: false,
  destination: 'an OmniRoute gateway chosen by whoever runs this Tandem server, which passes it on to the model provider it routes to',
  note: 'Replies come from cu/auto (Cursor via OmniRoute).',
};

describe('the brain chip', () => {
  test('names the service and the model for any connected brain', () => {
    expect(brainChipText(claude)).toBe('Claude · claude-opus-5-5');
    expect(brainChipText(cursor)).toBe('Cursor via OmniRoute · cu/auto');
    expect(brainChipText({ ...cursor, model: null })).toBe('Cursor via OmniRoute · model');
  });

  test('says demo mode for the scripted brain', () => {
    expect(brainChipText(demo)).toBe('Demo mode · scripted replies');
  });

  test('counts every brain but the scripted one as live', () => {
    expect([claude, cursor, demo].map(isLiveBrain)).toEqual([true, true, false]);
  });
});

describe('the camera hint', () => {
  test('promises nothing before the brain is known', () => {
    expect(cameraHint('Mara', null)).toContain('depends on which brain is answering');
  });

  test('says frames are sent to a brain that can see', () => {
    expect(cameraHint('Mara', claude)).toBe('Sends Mara a still frame with each thing you say. Frames are not saved.');
  });

  test('says no frames are sent to a connected brain that cannot see, and names it', () => {
    const hint = cameraHint('Mara', cursor);

    expect(hint).toContain('Cursor via OmniRoute');
    expect(hint).toContain('no frames are sent');
  });

  test('explains that the demo brain cannot see', () => {
    expect(cameraHint('Mara', demo)).toContain('the demo brain cannot see');
  });
});

describe('the privacy notes', () => {
  test('name where words and frames go for a brain that can see', () => {
    const [frames, words] = privacyNotes(claude);

    expect(frames).toContain('sent only while the camera is on');
    expect(words).toBe('To produce the reply, what you say (and any camera frame) is sent to Anthropic’s API.');
  });

  test('say frames stay put, and name the gateway, for a brain that cannot see', () => {
    const [frames, words] = privacyNotes(cursor);

    expect(frames).toContain('not sent anywhere');
    expect(words).toContain('is sent to an OmniRoute gateway chosen by whoever runs this Tandem server');
    expect(words).not.toContain('camera frame');
  });

  test('say nothing leaves the server in demo mode', () => {
    const [frames, words] = privacyNotes(demo);

    expect(frames).toContain('not sent anywhere');
    expect(words).toContain('goes no further than this Tandem server');
  });

  test('stay general until the server has said which brain is answering', () => {
    const notes = privacyNotes(null);

    expect(notes).toHaveLength(2);
    expect(notes.join(' ')).toContain('the service named under “Who is answering”');
  });
});

describe('the list of brains that can be connected', () => {
  test('covers Claude, ChatGPT, Cursor, Antigravity, OmniRoute and a local model, each with its setting', () => {
    expect(BRAIN_OPTIONS.map((option) => option.mode)).toEqual(['claude', 'chatgpt', 'cursor', 'antigravity', 'omniroute', 'local']);
    expect(BRAIN_OPTIONS.every((option) => option.name !== '' && option.needs !== '')).toBe(true);
  });

  test('says that Cursor and Antigravity are reached through OmniRoute', () => {
    const viaGateway = BRAIN_OPTIONS.filter((option) => option.mode === 'cursor' || option.mode === 'antigravity');

    expect(viaGateway.every((option) => option.needs.includes('OMNIROUTE_API_KEY') && option.needs.includes('OmniRoute'))).toBe(true);
  });
});
