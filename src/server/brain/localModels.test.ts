import { describe, expect, test } from 'vitest';
import { parseOllamaTags, parseOpenAiModels, probeLocalModels } from './localModels.ts';
import { resolveChatEndpoint } from './providers.ts';
import { loadConfig } from '../config.ts';

const OLLAMA_TAGS = {
  models: [
    { name: 'qwen3.5:4b', size: 2_600_000_000, details: { parameter_size: '4.0B', family: 'qwen3' } },
    { name: 'llama3.2:latest', size: 2_000_000_000, details: { parameter_size: '3.2B' } },
    { name: 'qwen3.5:4b', size: 2_600_000_000, details: { parameter_size: '4.0B' } },
  ],
};

const OPENAI_MODELS = { object: 'list', data: [{ id: 'local-model-a' }, { id: 'local-model-b' }, { id: 'local-model-a' }] };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('local model discovery', () => {
  test('reads Ollama tags with parameter size and on-disk size, dropping duplicates', () => {
    const models = parseOllamaTags(OLLAMA_TAGS);
    expect(models.map((model) => model.id)).toEqual(['llama3.2:latest', 'qwen3.5:4b']);
    expect(models[1]).toMatchObject({ parameterSize: '4.0B', sizeBytes: 2_600_000_000 });
    expect(models[1]!.label).toContain('4.0B');
    expect(models[1]!.label).toContain('GB');
  });

  test('reads an OpenAI-style model list and ignores malformed entries', () => {
    const models = parseOpenAiModels({ data: [...OPENAI_MODELS.data, { id: '' }, { nope: 1 }, null] });
    expect(models.map((model) => model.id)).toEqual(['local-model-a', 'local-model-b']);
  });

  test('reports Ollama when its own API answers', async () => {
    const seen: string[] = [];
    const report = await probeLocalModels({
      baseUrl: 'http://127.0.0.1:11434/v1',
      fetchImpl: (async (input: string | URL | Request) => {
        seen.push(String(input));
        return jsonResponse(OLLAMA_TAGS);
      }) as typeof fetch,
    });
    expect(report).toMatchObject({ reachable: true, kind: 'ollama', endpoint: 'http://127.0.0.1:11434/v1' });
    expect(report.models).toHaveLength(2);
    expect(seen[0]).toBe('http://127.0.0.1:11434/api/tags');
  });

  test('falls back to the OpenAI-style list when Ollama is not there', async () => {
    const report = await probeLocalModels({
      baseUrl: 'http://127.0.0.1:1234/v1',
      fetchImpl: (async (input: string | URL | Request) => {
        const url = String(input);
        return url.endsWith('/api/tags') ? jsonResponse({}, 404) : jsonResponse(OPENAI_MODELS);
      }) as typeof fetch,
    });
    expect(report).toMatchObject({ reachable: true, kind: 'openai_compatible' });
    expect(report.models.map((model) => model.id)).toEqual(['local-model-a', 'local-model-b']);
  });

  test('reports nothing running instead of throwing', async () => {
    const report = await probeLocalModels({
      baseUrl: 'http://127.0.0.1:11434/v1',
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED');
      }) as typeof fetch,
    });
    expect(report).toMatchObject({ reachable: false, kind: 'none', models: [] });
    expect(report.note).toContain('Nothing answered');
  });
});

describe('local brain endpoint', () => {
  test('needs no key and points at the configured address', () => {
    const endpoint = resolveChatEndpoint('local', { model: 'qwen3.5:4b', vision: null, reasoningEffort: null }, {});
    expect(endpoint).toMatchObject({
      provider: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3.5:4b',
      sees: false,
      destination: 'a model running on this computer',
    });
    expect(endpoint.apiKey).not.toBe('');
  });

  test('honours TANDEM_LOCAL_BASE_URL and TANDEM_MODEL', () => {
    const env = { TANDEM_BRAIN: 'local', TANDEM_MODEL: 'gemma4:12b', TANDEM_LOCAL_BASE_URL: 'http://127.0.0.1:1234/v1' };
    const config = loadConfig(env);
    expect(config.brainMode).toBe('local');
    expect(config.localBaseUrl).toBe('http://127.0.0.1:1234/v1');
    const endpoint = resolveChatEndpoint('local', { model: config.model, vision: null, reasoningEffort: null }, env);
    expect(endpoint.baseUrl).toBe('http://127.0.0.1:1234/v1');
    expect(endpoint.model).toBe('gemma4:12b');
  });

  test('defaults to Ollama when nothing is configured', () => {
    expect(loadConfig({}).localBaseUrl).toBe('http://127.0.0.1:11434/v1');
  });
});
