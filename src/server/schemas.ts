import { z } from 'zod';
import { LIMITS } from '../shared/types.ts';

/** Heard text is cut from a stored reply, so it can never be longer than one. */
const HEARD_TEXT_MAX = 20_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export const createConversationSchema = z.strictObject({
  personaId: z.enum(['mara', 'idris']),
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

export type CreateConversationBody = z.infer<typeof createConversationSchema>;
export type UpdateConversationBody = z.infer<typeof updateConversationSchema>;
export type TurnBody = z.infer<typeof turnSchema>;
