import type { BrainProvider, BrainStatus } from '../../shared/types.ts';

/** Copy that depends on which brain is answering, kept out of the components so it can be tested. */

export function isLiveBrain(brain: BrainStatus): boolean {
  return brain.provider !== 'scripted';
}

export function brainChipText(brain: BrainStatus): string {
  return isLiveBrain(brain) ? `${brain.label} · ${brain.model ?? 'model'}` : 'Demo mode · scripted replies';
}

/** What the camera switch promises depends on the brain, which may not be known yet. */
export function cameraHint(personaName: string, brain: BrainStatus | null): string {
  if (!brain) return 'You will see yourself. What else happens depends on which brain is answering.';
  if (brain.sees) return `Sends ${personaName} a still frame with each thing you say. Frames are not saved.`;
  if (!isLiveBrain(brain)) return 'You will see yourself, but the demo brain cannot see. Connect a model that can, for sight.';
  return `You will see yourself, but ${brain.label} is not set up to see, so no frames are sent.`;
}

/** Where camera frames and words go, in that order. General until the brain is known. */
export function privacyNotes(brain: BrainStatus | null): readonly [frames: string, words: string] {
  if (!brain) {
    return [
      'Camera frames are sent only while the camera is on and the brain answering can see. They go where your words go and are not stored.',
      'With a model connected, what you say is sent to the service named under “Who is answering” to produce the reply.',
    ];
  }
  const frames = brain.sees
    ? 'Camera frames are sent only while the camera is on. They go where your words go, and Tandem does not store them.'
    : 'Camera frames are not sent anywhere: the brain answering now cannot see.';
  if (brain.destination === null) return [frames, 'The demo brain runs here, so what you say goes no further than this Tandem server.'];
  return [frames, `To produce the reply, what you say${brain.sees ? ' (and any camera frame)' : ''} is sent to ${brain.destination}.`];
}

export interface BrainOption {
  /** The value TANDEM_BRAIN takes. */
  mode: Exclude<BrainProvider, 'scripted'>;
  name: string;
  /** What else the server needs, in a sentence. */
  needs: string;
}

export const BRAIN_OPTIONS: readonly BrainOption[] = [
  { mode: 'claude', name: 'Claude', needs: 'Sign in from a terminal with “ant auth login”, or set ANTHROPIC_API_KEY.' },
  {
    mode: 'chatgpt',
    name: 'ChatGPT',
    needs: 'Set OPENAI_API_KEY to an OpenAI API key. To use a ChatGPT subscription instead, connect it in OmniRoute and set OMNIROUTE_API_KEY.',
  },
  { mode: 'cursor', name: 'Cursor', needs: 'Reached through OmniRoute: connect Cursor there, then set OMNIROUTE_API_KEY.' },
  { mode: 'antigravity', name: 'Antigravity', needs: 'Reached through OmniRoute: connect Antigravity there, then set OMNIROUTE_API_KEY.' },
  { mode: 'omniroute', name: 'OmniRoute', needs: 'Set OMNIROUTE_API_KEY. The gateway picks the model unless TANDEM_MODEL names one.' },
  {
    mode: 'local',
    name: 'Local model',
    needs: 'Start Ollama (or LM Studio, llama.cpp, vLLM, LocalAI) on this computer, then set TANDEM_BRAIN=local and TANDEM_MODEL to one of its models. No key and nothing leaves the machine.',
  },
];
