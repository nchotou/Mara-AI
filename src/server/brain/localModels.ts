import type { LocalModelInfo, LocalModelsReport } from '../../shared/types.ts';

/**
 * Finds the language models already installed on this machine. Ollama keeps its
 * own catalogue at /api/tags; LM Studio, llama.cpp, vLLM and LocalAI answer
 * OpenAI's /v1/models. Nothing here throws: an unreachable runtime is a report,
 * not a failure, because the console has to keep working without one.
 */

/** A probe must not hold up the settings page. */
const PROBE_TIMEOUT_MS = 1500;
const GIB = 1024 ** 3;

export interface ProbeOptions {
  /** The OpenAI-style address, such as http://127.0.0.1:11434/v1. */
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

interface OllamaTag {
  name?: unknown;
  model?: unknown;
  size?: unknown;
  details?: { parameter_size?: unknown; family?: unknown };
}

interface OpenAiModel {
  id?: unknown;
  owned_by?: unknown;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function asBytes(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function formatSize(bytes: number | null): string | null {
  if (bytes === null) return null;
  const gib = bytes / GIB;
  return gib >= 1 ? `${gib.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`;
}

function labelFor(id: string, parameterSize: string | null, sizeBytes: number | null): string {
  const size = formatSize(sizeBytes);
  const parts = [parameterSize, size].filter((part): part is string => part !== null);
  return parts.length === 0 ? id : `${id} · ${parts.join(' · ')}`;
}

/** Ollama's own catalogue, which carries the parameter count and the on-disk size. */
export function parseOllamaTags(payload: unknown): LocalModelInfo[] {
  const models = (payload as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) return [];
  const seen = new Set<string>();
  const found: LocalModelInfo[] = [];
  for (const entry of models as OllamaTag[]) {
    const id = asString(entry?.name) ?? asString(entry?.model);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    const parameterSize = asString(entry?.details?.parameter_size);
    const sizeBytes = asBytes(entry?.size);
    found.push({ id, label: labelFor(id, parameterSize, sizeBytes), parameterSize, sizeBytes });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** An OpenAI-style model list, which usually carries nothing but the id. */
export function parseOpenAiModels(payload: unknown): LocalModelInfo[] {
  const data = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const found: LocalModelInfo[] = [];
  for (const entry of data as OpenAiModel[]) {
    const id = asString(entry?.id);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    found.push({ id, label: id, parameterSize: null, sizeBytes: null });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** The origin behind an OpenAI-style address, so Ollama's own API can be reached. */
function originOf(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return null;
  }
}

async function getJson(url: string, fetchImpl: typeof fetch): Promise<unknown | null> {
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

const NO_RUNTIME =
  'Nothing answered at this address. Start Ollama (or LM Studio, llama.cpp, vLLM, LocalAI) and try again, ' +
  'or point TANDEM_LOCAL_BASE_URL at the port it listens on.';

/**
 * Probes the configured address for installed models. Ollama is asked first
 * because its catalogue is richer; an OpenAI-style list is the fallback, which
 * is what every other local runtime serves.
 */
export async function probeLocalModels({ baseUrl, fetchImpl = fetch }: ProbeOptions): Promise<LocalModelsReport> {
  const origin = originOf(baseUrl);
  if (origin === null) {
    return { reachable: false, kind: 'none', endpoint: baseUrl, models: [], note: 'TANDEM_LOCAL_BASE_URL is not a usable address.' };
  }

  const tags = await getJson(`${origin}/api/tags`, fetchImpl);
  if (tags !== null) {
    const models = parseOllamaTags(tags);
    return {
      reachable: true,
      kind: 'ollama',
      endpoint: baseUrl,
      models,
      note:
        models.length === 0
          ? 'Ollama is running but has no models yet. Pull one with "ollama pull qwen3.5:4b".'
          : `Ollama is running with ${models.length} model${models.length === 1 ? '' : 's'} installed.`,
    };
  }

  const listed = await getJson(`${baseUrl.replace(/\/+$/, '')}/models`, fetchImpl);
  if (listed !== null) {
    const models = parseOpenAiModels(listed);
    return {
      reachable: true,
      kind: 'openai_compatible',
      endpoint: baseUrl,
      models,
      note:
        models.length === 0
          ? 'A local server answered but listed no models. Load one in it, then try again.'
          : `A local OpenAI-compatible server is running with ${models.length} model${models.length === 1 ? '' : 's'} loaded.`,
    };
  }

  return { reachable: false, kind: 'none', endpoint: baseUrl, models: [], note: NO_RUNTIME };
}
