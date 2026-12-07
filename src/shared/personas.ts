import type { PersonaId } from './types.ts';

export interface PersonaLook {
  skin: string;
  skinShade: string;
  hair: string;
  hairStyle: 'bob' | 'crop';
  top: string;
  accent: string;
  backdrop: [string, string];
}

export interface PersonaVoice {
  /** Substrings matched against installed voice names, best first. */
  preferred: string[];
  pitch: number;
  rate: number;
}

export interface Persona {
  id: PersonaId;
  name: string;
  tagline: string;
  description: string;
  greeting: string;
  /** How this persona talks; folded into the system prompt. */
  manner: string;
  look: PersonaLook;
  voice: PersonaVoice;
}

export const PERSONAS: readonly Persona[] = [
  {
    id: 'mara',
    name: 'Mara',
    tagline: 'Quick, warm, and curious',
    description: 'Good for thinking out loud, trading stories, and practising a conversation before you have it for real.',
    greeting: "Hey, I'm Mara. Good to see you. What's on your mind today?",
    manner:
      'Warm, quick-witted, and openly curious. You tease gently, laugh easily, and follow tangents when they are interesting. You notice small details in what people say and ask about them.',
    look: {
      skin: '#e7b79a',
      skinShade: '#cf9578',
      hair: '#3a2420',
      hairStyle: 'bob',
      top: '#b9482f',
      accent: '#ff9b7a',
      backdrop: ['#3b2a2a', '#17120f'],
    },
    voice: { preferred: ['Aria', 'Jenny', 'Sonia', 'Zira', 'Samantha', 'Female'], pitch: 1.05, rate: 1.03 },
  },
  {
    id: 'idris',
    name: 'Idris',
    tagline: 'Calm, steady, and precise',
    description: 'Good for untangling a decision, rehearsing a hard talk, or slowing down long enough to hear yourself.',
    greeting: "Hello, I'm Idris. Take a breath, there's no rush. Where would you like to start?",
    manner:
      'Calm, grounded, and precise. You leave room for silence, reflect back what you heard in plain words, and ask one careful question at a time. You are kind without being soft on the truth.',
    look: {
      skin: '#a8754f',
      skinShade: '#86573a',
      hair: '#16130f',
      hairStyle: 'crop',
      top: '#1f5c58',
      accent: '#6fd3c1',
      backdrop: ['#1d3331', '#0e1413'],
    },
    voice: { preferred: ['Guy', 'Ryan', 'Davis', 'David', 'Mark', 'Daniel', 'Male'], pitch: 0.92, rate: 0.97 },
  },
];

export const DEFAULT_PERSONA_ID: PersonaId = 'mara';

export function isPersonaId(value: unknown): value is PersonaId {
  return PERSONAS.some((persona) => persona.id === value);
}

export function getPersona(id: PersonaId): Persona {
  const persona = PERSONAS.find((candidate) => candidate.id === id);
  if (!persona) throw new Error(`Unknown persona: ${id}`);
  return persona;
}
