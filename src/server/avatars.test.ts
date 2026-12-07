import { describe, expect, test } from 'vitest';
import { builtInAgents } from '../shared/personas.ts';
import type { AgentProfile, AvatarAsset, AvatarSidecarStatus } from '../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf } from './testkit.ts';

const SAMPLE_PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
const PALETTE = builtInAgents()[0]!.look;

describe('avatars API', () => {
  test('reports browser_local avatar engine when no GPU sidecar is configured', async () => {
    const harness = createHarness();

    const status = dataOf(await call<AvatarSidecarStatus>(harness.app, 'GET', '/api/avatars/status', { as: ALICE }));
    expect(status.connected).toBe(false);
    expect(status.engine).toBe('browser_local');
    expect(status.capabilities).toContain('arkit_18ch_probabilistic');
  });

  test('requires explicit consentAttested: true and valid portrait data URLs', async () => {
    const harness = createHarness();

    const noConsent = await call(harness.app, 'POST', '/api/avatars', {
      as: ALICE,
      body: {
        name: 'Unconsented',
        mode: 'photorealistic_twin',
        photos: [SAMPLE_PHOTO],
        palette: PALETTE,
        consentAttested: false,
      },
    });
    expect(noConsent.status).toBe(400);
    expect(errorOf(noConsent)).toBe('invalid_request');

    const badPhoto = await call(harness.app, 'POST', '/api/avatars', {
      as: ALICE,
      body: {
        name: 'Bad Photo',
        mode: 'stylized_3d',
        photos: ['https://example.com/not-a-data-url.jpg'],
        palette: PALETTE,
        consentAttested: true,
      },
    });
    expect(badPhoto.status).toBe(400);
    expect(errorOf(badPhoto)).toBe('invalid_request');
  });

  test('creates photo avatars, attaches to a custom agent, isolates by owner, and deletes', async () => {
    const harness = createHarness();
    const agent = dataOf(
      await call<AgentProfile>(harness.app, 'POST', '/api/agents', {
        as: ALICE,
        body: {
          name: 'Twin Agent',
          role: 'Digital Twin',
          tagline: 'My clone',
          description: 'Photo twin agent',
          greeting: 'Hi there!',
          manner: 'Warm and natural.',
          look: PALETTE,
          voice: builtInAgents()[0]!.voice,
        },
      }),
    );

    const avatar = dataOf(
      await call<AvatarAsset>(harness.app, 'POST', '/api/avatars', {
        as: ALICE,
        body: {
          agentId: agent.id,
          name: 'Alice Twin',
          mode: 'photorealistic_twin',
          photos: [SAMPLE_PHOTO, SAMPLE_PHOTO],
          palette: PALETTE,
          consentAttested: true,
        },
      }),
    );

    expect(avatar.mode).toBe('photorealistic_twin');
    expect(avatar.photoCount).toBe(2);
    expect(avatar.primaryPhotoDataUrl).toBe(SAMPLE_PHOTO);

    const updatedAgent = dataOf(await call<AgentProfile>(harness.app, 'GET', `/api/agents/${agent.id}`, { as: ALICE }));
    expect(updatedAgent.avatarMode).toBe('photorealistic_twin');
    expect(updatedAgent.avatarPhotoUrl).toBe(SAMPLE_PHOTO);

    const bobList = dataOf(await call<AvatarAsset[]>(harness.app, 'GET', '/api/avatars', { as: BOB }));
    expect(bobList).toEqual([]);

    const bobDelete = await call(harness.app, 'DELETE', `/api/avatars/${avatar.id}`, { as: BOB });
    expect(bobDelete.status).toBe(403);
    expect(errorOf(bobDelete)).toBe('not_shared');

    const aliceDelete = dataOf(await call<{ id: string }>(harness.app, 'DELETE', `/api/avatars/${avatar.id}`, { as: ALICE }));
    expect(aliceDelete.id).toBe(avatar.id);
  });
});
