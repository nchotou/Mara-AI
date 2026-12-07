import { z } from 'zod';
import { LIMITS } from '../shared/types.ts';

/** Heard text is cut from a stored reply, so it can never be longer than one. */
const HEARD_TEXT_MAX = 20_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const createConversationSchema = z.strictObject({
  personaId: z.string().trim().min(1).max(64),
});

const autonomyTierSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const avatarModeSchema = z.enum(['svg', 'stylized_3d', 'photorealistic_twin']);

export const agentLookSchema = z.strictObject({
  skin: z.string().regex(HEX_COLOR),
  skinShade: z.string().regex(HEX_COLOR),
  hair: z.string().regex(HEX_COLOR),
  hairStyle: z.enum(['bob', 'crop']),
  top: z.string().regex(HEX_COLOR),
  accent: z.string().regex(HEX_COLOR),
  backdrop: z.tuple([z.string().regex(HEX_COLOR), z.string().regex(HEX_COLOR)]),
});

export const agentVoiceSchema = z.strictObject({
  preferred: z.array(z.string().trim().min(1).max(60)).min(1).max(12),
  pitch: z.number().min(0.5).max(1.8),
  rate: z.number().min(0.6).max(1.6),
});

export const createAgentSchema = z.strictObject({
  name: z.string().trim().min(1).max(LIMITS.agentNameMax),
  role: z.string().trim().min(1).max(LIMITS.agentRoleMax),
  tagline: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(400),
  greeting: z.string().trim().min(1).max(400),
  manner: z.string().trim().min(1).max(1000),
  avatarMode: avatarModeSchema.optional(),
  avatarPhotoUrl: z.string().trim().max(400_000).nullable().optional(),
  maxAutonomyTier: autonomyTierSchema.optional(),
  look: agentLookSchema,
  voice: agentVoiceSchema,
});

export const updateAgentSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(LIMITS.agentNameMax).optional(),
    role: z.string().trim().min(1).max(LIMITS.agentRoleMax).optional(),
    tagline: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(400).optional(),
    greeting: z.string().trim().min(1).max(400).optional(),
    manner: z.string().trim().min(1).max(1000).optional(),
    avatarMode: avatarModeSchema.optional(),
    avatarPhotoUrl: z.string().trim().max(400_000).nullable().optional(),
    maxAutonomyTier: autonomyTierSchema.optional(),
    look: agentLookSchema.optional(),
    voice: agentVoiceSchema.optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });

export const createMemorySchema = z.strictObject({
  agentId: z.string().trim().min(1).max(64).nullable().optional(),
  kind: z.enum(['fact', 'preference', 'goal', 'context']).optional(),
  content: z.string().trim().min(1).max(LIMITS.memoryContentMax),
  importance: z.number().int().min(1).max(5).optional(),
  sourceConversationId: z.string().trim().min(1).max(64).nullable().optional(),
});

export const updateMemorySchema = z
  .strictObject({
    agentId: z.string().trim().min(1).max(64).nullable().optional(),
    kind: z.enum(['fact', 'preference', 'goal', 'context']).optional(),
    content: z.string().trim().min(1).max(LIMITS.memoryContentMax).optional(),
    importance: z.number().int().min(1).max(5).optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });

export const createSkillSchema = z.strictObject({
  agentId: z.string().trim().min(1).max(64).nullable().optional(),
  name: z.string().trim().min(1).max(80),
  triggerPhrase: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(LIMITS.skillInstructionsMax),
  requiredTier: autonomyTierSchema.optional(),
  enabled: z.boolean().optional(),
});

export const updateSkillSchema = z
  .strictObject({
    agentId: z.string().trim().min(1).max(64).nullable().optional(),
    name: z.string().trim().min(1).max(80).optional(),
    triggerPhrase: z.string().trim().min(1).max(120).optional(),
    instructions: z.string().trim().min(1).max(LIMITS.skillInstructionsMax).optional(),
    requiredTier: autonomyTierSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });

export const updateConversationSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(LIMITS.titleMax).optional(),
    shared: z.boolean().optional(),
  })
  .refine((patch) => patch.title !== undefined || patch.shared !== undefined, {
    message: 'Nothing to change.',
  });

const interruptedSchema = z.strictObject({ heardText: z.string().max(HEARD_TEXT_MAX) });

export const turnSchema = z.strictObject({
  text: z.string().trim().min(1).max(LIMITS.turnTextMax),
  frame: z
    .strictObject({
      mediaType: z.literal('image/jpeg'),
      data: z.string().min(1).max(LIMITS.frameDataMax).regex(BASE64_PATTERN),
    })
    .optional(),
  interrupted: interruptedSchema.optional(),
});

/** Hanging up may say how much of a reply in progress was heard. */
export const endConversationSchema = z.strictObject({
  interrupted: interruptedSchema.optional(),
});

export const executeToolSchema = z.strictObject({
  toolName: z.string().trim().min(1).max(64),
  args: z.record(z.string(), z.unknown()).optional(),
  agentId: z.string().trim().min(1).max(64).optional(),
  conversationId: z.string().trim().min(1).max(64).nullable().optional(),
  channel: z.string().trim().min(1).max(32).optional(),
});

export const approveExecutionSchema = z.strictObject({
  confirmCode: z.string().trim().max(32).optional(),
});

export const killSwitchSchema = z.strictObject({
  active: z.boolean(),
  reason: z.string().trim().min(1).max(120).optional(),
});

export const toolStatusQuerySchema = z.enum([
  'pending_approval',
  'approved',
  'denied',
  'running',
  'completed',
  'failed',
  'aborted',
]);

const PORTRAIT_DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const createAvatarSchema = z.strictObject({
  agentId: z.string().trim().min(1).max(64).nullable().optional(),
  name: z.string().trim().min(1).max(60),
  mode: avatarModeSchema,
  photos: z.array(z.string().max(160_000).regex(PORTRAIT_DATA_URL)).min(1).max(5),
  palette: agentLookSchema,
  styleSeed: z.number().int().min(1).max(999_999).optional(),
  consentAttested: z.literal(true),
});

const AUDIO_DATA_URL = /^data:audio\/(wav|mp3|mpeg|webm|ogg);base64,[A-Za-z0-9+/=]+$/;

export const createVoiceProfileSchema = z.strictObject({
  agentId: z.string().trim().min(1).max(64).nullable().optional(),
  name: z.string().trim().min(1).max(60),
  provider: z.enum(['browser', 'openai_tts', 'voicebox_sidecar', 'personaplex_sidecar']).optional(),
  voiceName: z.string().trim().min(1).max(80),
  referenceAudioDataUrl: z.string().max(240_000).regex(AUDIO_DATA_URL).nullable().optional(),
  cloningConsent: z.boolean().optional(),
  pitch: z.number().min(0.5).max(1.8).optional(),
  rate: z.number().min(0.6).max(1.6).optional(),
  domainVocabulary: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
});

export const synthesizeVoiceSchema = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  voiceName: z.string().trim().min(1).max(80).optional(),
  provider: z.enum(['browser', 'openai_tts', 'voicebox_sidecar', 'personaplex_sidecar']).optional(),
});

const channelPlatformSchema = z.enum([
  'whatsapp',
  'telegram',
  'slack',
  'discord',
  'sms',
  'email',
  'phone_sip',
  'webrtc_call',
]);

export const createChannelSchema = z.strictObject({
  platform: channelPlatformSchema,
  label: z.string().trim().min(1).max(80),
  externalHandle: z.string().trim().min(1).max(120),
  agentId: z.string().trim().min(1).max(64),
  allowRemoteTools: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const updateChannelSchema = z
  .strictObject({
    label: z.string().trim().min(1).max(80).optional(),
    agentId: z.string().trim().min(1).max(64).optional(),
    allowRemoteTools: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });

export const inboundMessageSchema = z.strictObject({
  text: z.string().trim().min(1).max(LIMITS.turnTextMax),
  senderHandle: z.string().trim().min(1).max(120).optional(),
  mode: z.enum(['message', 'voice_call']).optional(),
});

const verticalPackIdSchema = z.enum(['marketing-video', 'research-analyst', 'trading-ops', 'cro-ops']);

export const packConfigPatchSchema = z
  .strictObject({
    paperOnly: z.boolean().optional(),
    maxPositionUsd: z.number().min(100).max(1_000_000).optional(),
    maxDailyDrawdownPct: z.number().min(0.1).max(50).optional(),
    strictPhiRedaction: z.boolean().optional(),
    requireBrandReview: z.boolean().optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });

export const runMissionSchema = z.strictObject({
  packId: verticalPackIdSchema.nullable().optional(),
  goal: z.string().trim().min(1).max(2000),
  agentIds: z.array(z.string().trim().min(1).max(64)).max(6).optional(),
  tradingOrderCheck: z
    .strictObject({
      orderUsd: z.number().min(0).optional(),
      currentDrawdownPct: z.number().min(0).max(100).optional(),
      liveOrder: z.boolean().optional(),
    })
    .optional(),
});

export const promoteSkillSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  triggerPhrase: z.string().trim().min(1).max(120),
});

export type CreateConversationBody = z.infer<typeof createConversationSchema>;
export type UpdateConversationBody = z.infer<typeof updateConversationSchema>;
export type TurnBody = z.infer<typeof turnSchema>;
