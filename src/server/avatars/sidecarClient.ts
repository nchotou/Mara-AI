import type { AvatarSidecarStatus } from '../../shared/types.ts';

const DEFAULT_LOCAL_CAPABILITIES = [
  'svg',
  'stylized_3d_canvas',
  'photorealistic_portrait_canvas',
  'arkit_18ch_probabilistic',
];

export interface AvatarSidecarClient {
  status(): Promise<AvatarSidecarStatus>;
}

export function createAvatarSidecarClient(
  endpoint: string | null | undefined = null,
  fetchImpl: typeof fetch = fetch,
): AvatarSidecarClient {
  const normalized = endpoint?.trim().replace(/\/+$/, '') || null;

  return {
    async status() {
      if (!normalized) {
        return {
          connected: false,
          endpoint: null,
          engine: 'browser_local',
          capabilities: DEFAULT_LOCAL_CAPABILITIES,
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      try {
        const res = await fetchImpl(`${normalized}/health`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as { capabilities?: string[] };
        return {
          connected: true,
          endpoint: normalized,
          engine: 'gpu_sidecar',
          capabilities: Array.isArray(payload.capabilities) ? payload.capabilities : DEFAULT_LOCAL_CAPABILITIES,
        };
      } catch {
        return {
          connected: false,
          endpoint: normalized,
          engine: 'browser_local',
          capabilities: DEFAULT_LOCAL_CAPABILITIES,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
