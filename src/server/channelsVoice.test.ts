import { describe, expect, test } from 'vitest';
import type {
  ChannelBinding,
  ChannelInboundResult,
  CreatedChannelBinding,
  VoiceEngineStatus,
  VoiceProfile,
} from '../shared/types.ts';
import { ALICE, BOB, call, createHarness, dataOf, errorOf, fakeBrain, send } from './testkit.ts';

describe('voice profiles and engine status API', () => {
  test('reports browser fallback status when no voice sidecars are running', async () => {
    const harness = createHarness();

    const status = dataOf(await call<VoiceEngineStatus>(harness.app, 'GET', '/api/voice/status', { as: ALICE }));
    expect(status.activeEngine).toBe('browser');
    expect(status.voiceboxConnected).toBe(false);
    expect(status.personaplexConnected).toBe(false);
  });

  test('requires cloningConsent when reference audio is provided and isolates profiles by owner', async () => {
    const harness = createHarness();

    const unconsented = await call(harness.app, 'POST', '/api/voice/profiles', {
      as: ALICE,
      body: {
        name: 'Cloned Voice',
        provider: 'voicebox_sidecar',
        voiceName: 'alice-clone',
        referenceAudioDataUrl: 'data:audio/wav;base64,UklGRg==',
        cloningConsent: false,
      },
    });
    expect(unconsented.status).toBe(400);
    expect(errorOf(unconsented)).toBe('invalid_request');

    const created = dataOf(
      await call<VoiceProfile>(harness.app, 'POST', '/api/voice/profiles', {
        as: ALICE,
        body: {
          name: 'CRO Specialist Voice',
          provider: 'browser',
          voiceName: 'Aria',
          domainVocabulary: ['ICH-GCP', 'eCRF', 'HIPAA'],
        },
      }),
    );
    expect(created.domainVocabulary).toEqual(['ICH-GCP', 'eCRF', 'HIPAA']);

    const bobDelete = await call(harness.app, 'DELETE', `/api/voice/profiles/${created.id}`, { as: BOB });
    expect(bobDelete.status).toBe(403);
    expect(errorOf(bobDelete)).toBe('not_shared');
  });
});

describe('omnichannel messaging and calling gateway', () => {
  test('creates channels, hides secrets from listings, and authenticates webhooks', async () => {
    const harness = createHarness({
      brain: fakeBrain([
        'Checked that page for you. ',
        '[[TOOL:browser_read_page|{"url":"https://example.com"}]] ',
        '[[TOOL:browser_submit_action|{"url":"https://example.com","actionLabel":"Send WhatsApp Update","payloadSummary":"Confirm meeting"}]]',
      ]),
    });

    const created = dataOf(
      await call<CreatedChannelBinding>(harness.app, 'POST', '/api/channels', {
        as: ALICE,
        body: {
          platform: 'whatsapp',
          label: 'Alice WhatsApp',
          externalHandle: '+15550102020',
          agentId: 'mara',
          allowRemoteTools: true,
        },
      }),
    );
    expect(created.webhookSecret.length).toBeGreaterThan(20);

    const list = dataOf(await call<ChannelBinding[]>(harness.app, 'GET', '/api/channels', { as: ALICE }));
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('webhookSecret');
    expect(list[0]).not.toHaveProperty('secretHash');

    const badSecret = await call(harness.app, 'POST', `/api/channels/webhook/${created.id}`, {
      headers: { 'x-tandem-webhook-secret': 'wrong-secret' },
      body: { text: 'Hello' },
    });
    expect(badSecret.status).toBe(403);
    expect(errorOf(badSecret)).toBe('not_shared');

    const inbound = dataOf(
      await call<ChannelInboundResult>(harness.app, 'POST', `/api/channels/webhook/${created.id}`, {
        headers: { 'x-tandem-webhook-secret': created.webhookSecret },
        body: { text: 'Check example.com and message them', senderHandle: '+15550109999', mode: 'message' },
      }),
    );
    expect(inbound.killSwitchTriggered).toBe(false);
    expect(inbound.toolEvents).toHaveLength(2);
    expect(inbound.toolEvents[0]?.status).toBe('completed');
    expect(inbound.toolEvents[1]?.status).toBe('pending_approval');
    expect(inbound.toolEvents[1]?.requiresOutOfBandConfirm).toBe(true);
  });

  test('remote /stop command over webhook triggers kill switch immediately without invoking brain', async () => {
    const harness = createHarness();
    const created = dataOf(
      await call<CreatedChannelBinding>(harness.app, 'POST', '/api/channels', {
        as: ALICE,
        body: {
          platform: 'telegram',
          label: 'Ops Telegram',
          externalHandle: '@ops_bot',
          agentId: 'mara',
        },
      }),
    );

    const stopResult = dataOf(
      await call<ChannelInboundResult>(harness.app, 'POST', `/api/channels/webhook/${created.id}`, {
        headers: { 'x-tandem-webhook-secret': created.webhookSecret },
        body: { text: '/stop', mode: 'message' },
      }),
    );
    expect(stopResult.killSwitchTriggered).toBe(true);
    expect(stopResult.replyText).toContain('Emergency stop activated');
    expect(harness.brain.turns).toHaveLength(0);
    expect(harness.tools.killSwitch.isActive(ALICE)).toBe(true);
  });

  test('disabling remote tools keeps channel chat-only and Twilio voice webhook returns XML TwiML', async () => {
    const harness = createHarness({
      brain: fakeBrain(['Hello from voice call! [[TOOL:workspace_list_files|{}]]']),
    });
    const created = dataOf(
      await call<CreatedChannelBinding>(harness.app, 'POST', '/api/channels', {
        as: ALICE,
        body: {
          platform: 'phone_sip',
          label: 'Direct Phone Line',
          externalHandle: '+15550147788',
          agentId: 'mara',
          allowRemoteTools: false,
        },
      }),
    );

    const twimlRes = await send(harness.app, 'POST', `/api/channels/webhook/${created.id}/twilio-voice`, {
      headers: { 'x-tandem-webhook-secret': created.webhookSecret },
      body: { SpeechResult: 'Check my files & say hi <test>' },
    });
    expect(twimlRes.status).toBe(200);
    expect(twimlRes.headers.get('content-type')).toContain('application/xml');
    const xml = await twimlRes.text();
    expect(xml).toContain('<Response><Say>');
    expect(xml).toContain('Hello from voice call!');
    expect(xml).toContain('<Gather input="speech"');

    // allowRemoteTools: false means no tool execution was logged.
    expect(harness.tools.auditLog.listByOwner(ALICE)).toHaveLength(0);
  });
});
