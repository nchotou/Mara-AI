import type { VoiceEngineProvider, VoiceEngineStatus } from '../../shared/types.ts';

export interface VoiceEngineOptions {
  voiceboxUrl?: string | null;
  personaplexUrl?: string | null;
  openaiApiKey?: string | null;
  fetchImpl?: typeof fetch;
}

export interface SynthesizeResult {
  mode: 'audio_base64' | 'browser_fallback';
  provider: VoiceEngineProvider;
  mimeType?: string;
  audioBase64?: string;
}

export interface VoiceEngine {
  status(): Promise<VoiceEngineStatus>;
  synthesize(input: { text: string; voiceName?: string; provider?: VoiceEngineProvider }): Promise<SynthesizeResult>;
}

async function probeHealth(url: string | null, fetchImpl: typeof fetch): Promise<boolean> {
  if (!url) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetchImpl(`${url}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createVoiceEngine(options: VoiceEngineOptions = {}): VoiceEngine {
  const voiceboxUrl = options.voiceboxUrl?.trim().replace(/\/+$/, '') || null;
  const personaplexUrl = options.personaplexUrl?.trim().replace(/\/+$/, '') || null;
  const openaiTtsAvailable = Boolean(options.openaiApiKey?.trim());
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async status() {
      const [voiceboxConnected, personaplexConnected] = await Promise.all([
        probeHealth(voiceboxUrl, fetchImpl),
        probeHealth(personaplexUrl, fetchImpl),
      ]);
      const activeEngine: VoiceEngineProvider = personaplexConnected
        ? 'personaplex_sidecar'
        : voiceboxConnected
          ? 'voicebox_sidecar'
          : openaiTtsAvailable
            ? 'openai_tts'
            : 'browser';
      return {
        activeEngine,
        voiceboxConnected,
        personaplexConnected,
        openaiTtsAvailable,
        fullDuplexReady: personaplexConnected,
      };
    },

    async synthesize(input) {
      if (input.provider === 'voicebox_sidecar' && voiceboxUrl) {
        try {
          const res = await fetchImpl(`${voiceboxUrl}/v1/tts`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text: input.text, voice_name: input.voiceName ?? 'default' }),
          });
          if (res.ok) {
            const payload = (await res.json()) as { audio_base64?: string; mime_type?: string };
            if (payload.audio_base64) {
              return {
                mode: 'audio_base64',
                provider: 'voicebox_sidecar',
                mimeType: payload.mime_type ?? 'audio/wav',
                audioBase64: payload.audio_base64,
              };
            }
          }
        } catch {
          // Graceful fallback to browser speech synthesis.
        }
      }
      return { mode: 'browser_fallback', provider: 'browser' };
    },
  };
}
