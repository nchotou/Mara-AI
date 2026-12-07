import { z } from 'zod';
import { DEFAULT_PERSONA_ID } from '../../shared/personas.ts';

const STORAGE_KEY = 'tandem.prefs.v1';

/** Each field falls back on its own, so one bad value never discards the rest. */
const prefsSchema = z.object({
  personaId: z.union([z.enum(['mara', 'idris']), z.string().uuid()]).catch(DEFAULT_PERSONA_ID),
  interfaceMode: z.enum(['video_call', 'ambient_hud', 'command_center', 'guided_wizard']).catch('video_call'),
  captions: z.boolean().catch(true),
  /** Speaking over the persona cuts them off. Works best with headphones. */
  voiceInterrupt: z.boolean().catch(true),
  cameraOn: z.boolean().catch(false),
  micDeviceId: z.string().max(200).nullable().catch(null),
  cameraDeviceId: z.string().max(200).nullable().catch(null),
});

export type Prefs = z.infer<typeof prefsSchema>;

export const DEFAULT_PREFS: Prefs = prefsSchema.parse({});

/** The slice of Storage this module needs, so tests can pass a stand-in. */
export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadPrefs(storage: PrefsStorage): Prefs {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed: unknown = JSON.parse(raw);
    return prefsSchema.parse(typeof parsed === 'object' && parsed !== null ? parsed : {});
  } catch {
    // Storage is blocked or holds something unreadable; defaults are a safe answer.
    return DEFAULT_PREFS;
  }
}

/** Returns false when the browser refused to store the preferences. */
export function savePrefs(storage: PrefsStorage, prefs: Prefs): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}
