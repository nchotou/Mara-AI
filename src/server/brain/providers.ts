import { DEFAULT_LOCAL_BASE_URL, parseSwitch } from '../config.ts';
import type { ChatBrainMode, ReasoningEffort, ReasoningSetting } from '../config.ts';

/**
 * Where each chat brain is reached and with what. ChatGPT has a public API of
 * its own; Cursor and Antigravity do not, so Tandem reaches them through an
 * OmniRoute gateway, which speaks the same OpenAI-style protocol.
 */

export const OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const OMNIROUTE_BASE_URL = 'http://localhost:20128/v1';

/** Used when TANDEM_MODEL is not set. Gateway ids are "<provider>/<model>". */
export const DEFAULT_CHAT_MODELS = {
  openai: 'gpt-6.2-sol',
  chatgptViaOmniRoute: 'cx/gpt-6.1-sol-low',
  cursor: 'cu/auto',
  antigravity: 'antigravity/gemini-3.8-flash-low',
  omniroute: 'auto',
} as const;

/** A model that is already on disk, so a local brain works without any setting. */
export const DEFAULT_LOCAL_MODEL = 'qwen3.5:4b';

/** Low effort keeps time-to-first-word short; replies are a few sentences. */
const OPENAI_REASONING_EFFORT: ReasoningEffort = 'low';
const API_VERSION_PATH = '/v1';
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ChatSettings {
  /** Null means the route's own default. */
  model: string | null;
  /** Null means the route's own default: on for OpenAI itself, off elsewhere. */
  vision: boolean | null;
  reasoningEffort: ReasoningSetting | null;
}

export interface ChatEndpoint {
  provider: ChatBrainMode;
  /** Who the caller is told is answering. */
  label: string;
  /**
   * Where a turn's words go, phrased to finish "is sent to …". Any visitor can
   * read it, so it never names the host: that is in the startup log.
   */
  destination: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Whether camera frames are passed on. */
  sees: boolean;
  reasoningEffort: ReasoningEffort | null;
  /** Room for a reply plus whatever reasoning the model does first. */
  maxCompletionTokens: number;
  /** What to check when this route stops working. */
  setupHint: string;
}

interface GatewayRoute {
  label: string;
  defaultModel: string;
  /** Put in front of a model name that names no gateway provider. */
  prefix: string | null;
}

const GATEWAY_ROUTES: Readonly<Record<Exclude<ChatBrainMode, 'local'>, GatewayRoute>> = {
  chatgpt: { label: 'ChatGPT via OmniRoute', defaultModel: DEFAULT_CHAT_MODELS.chatgptViaOmniRoute, prefix: 'cx' },
  cursor: { label: 'Cursor via OmniRoute', defaultModel: DEFAULT_CHAT_MODELS.cursor, prefix: 'cu' },
  antigravity: { label: 'Antigravity via OmniRoute', defaultModel: DEFAULT_CHAT_MODELS.antigravity, prefix: 'antigravity' },
  omniroute: { label: 'OmniRoute', defaultModel: DEFAULT_CHAT_MODELS.omniroute, prefix: null },
};

/** Room for a spoken reply plus whatever reasoning the model does first. */
export const MAX_COMPLETION_TOKENS = 4000;
/** A local runtime bills nothing per token, and a thinking model spends most of its budget before it speaks. */
const LOCAL_MAX_COMPLETION_TOKENS = 16_000;
const OPERATORS_CHOICE = 'chosen by whoever runs this Tandem server';
/** A local runtime takes no key; the SDK still wants a non-empty string. */
const LOCAL_PLACEHOLDER_KEY = 'local-runtime';
const GATEWAY_HINT = 'Check that OmniRoute is running and that OMNIROUTE_API_KEY and TANDEM_MODEL are right. Restart Tandem after changing a setting.';
const OPENAI_HINT = 'Check OPENAI_API_KEY and TANDEM_MODEL, then restart the server.';

function readSecret(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** True for plain http to another machine, where the key and the conversation could be read in transit. */
function crossesNetworkUnencrypted(url: URL): boolean {
  return url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
}

/**
 * Validates an address from the environment and returns it in the form the SDK
 * takes. The errors never repeat the value, which could hold a password
 * someone pasted into the address.
 */
function parseBaseUrl(
  name: 'OPENAI_BASE_URL' | 'OMNIROUTE_BASE_URL' | 'TANDEM_LOCAL_BASE_URL',
  fallback: string,
  env: NodeJS.ProcessEnv,
): string {
  const value = env[name]?.trim() || fallback;
  const invalid = new Error(`${name} must be an http or https address with no user name, password, or query, such as ${fallback}.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  const isWeb = url.protocol === 'http:' || url.protocol === 'https:';
  if (!isWeb || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') throw invalid;
  const allowPlainHttp = parseSwitch(env.TANDEM_ALLOW_PLAIN_HTTP, 'TANDEM_ALLOW_PLAIN_HTTP') ?? false;
  if (crossesNetworkUnencrypted(url) && !allowPlainHttp) {
    throw new Error(
      `${name} would send the key and every conversation over plain http to another machine. ` +
        'Use an https address, or set TANDEM_ALLOW_PLAIN_HTTP=on if you trust that network.',
    );
  }
  const path = url.pathname.replace(/\/+$/, '') || API_VERSION_PATH;
  return `${url.origin}${path}`;
}

function resolveEffort(setting: ReasoningSetting | null, fallback: ReasoningEffort | null): ReasoningEffort | null {
  if (setting === null) return fallback;
  return setting === 'off' ? null : setting;
}

function gatewayModel(route: GatewayRoute, chosen: string | null): string {
  if (chosen === null) return route.defaultModel;
  if (route.prefix === null || chosen.includes('/')) return chosen;
  return `${route.prefix}/${chosen}`;
}

function openAiEndpoint(apiKey: string, settings: ChatSettings, env: NodeJS.ProcessEnv): ChatEndpoint {
  const baseUrl = parseBaseUrl('OPENAI_BASE_URL', OPENAI_BASE_URL, env);
  const isOpenAi = baseUrl === OPENAI_BASE_URL;
  return {
    provider: 'chatgpt',
    label: isOpenAi ? 'ChatGPT' : 'OpenAI-compatible service',
    destination: isOpenAi ? 'OpenAI’s API' : `an OpenAI-compatible service ${OPERATORS_CHOICE}`,
    baseUrl,
    apiKey,
    model: settings.model ?? DEFAULT_CHAT_MODELS.openai,
    // Another service may not take images or know the reasoning setting, so neither is assumed.
    sees: settings.vision ?? isOpenAi,
    reasoningEffort: resolveEffort(settings.reasoningEffort, isOpenAi ? OPENAI_REASONING_EFFORT : null),
    maxCompletionTokens: MAX_COMPLETION_TOKENS,
    setupHint: OPENAI_HINT,
  };
}

function gatewayEndpoint(
  mode: Exclude<ChatBrainMode, 'local'>,
  apiKey: string,
  settings: ChatSettings,
  env: NodeJS.ProcessEnv,
): ChatEndpoint {
  const baseUrl = parseBaseUrl('OMNIROUTE_BASE_URL', OMNIROUTE_BASE_URL, env);
  const route = GATEWAY_ROUTES[mode];
  return {
    provider: mode,
    label: route.label,
    destination: `an OmniRoute gateway ${OPERATORS_CHOICE}, which passes it on to the model provider it routes to`,
    baseUrl,
    apiKey,
    model: gatewayModel(route, settings.model),
    // Which model ends up answering is the gateway's choice, so frames stay home unless asked for.
    sees: settings.vision ?? false,
    reasoningEffort: resolveEffort(settings.reasoningEffort, null),
    maxCompletionTokens: MAX_COMPLETION_TOKENS,
    setupHint: GATEWAY_HINT,
  };
}

/**
 * A model already installed on this machine. It needs no key: the runtime is
 * reached over loopback, so the words never leave the computer.
 */
function localEndpoint(settings: ChatSettings, env: NodeJS.ProcessEnv): ChatEndpoint {
  const baseUrl = parseBaseUrl('TANDEM_LOCAL_BASE_URL', DEFAULT_LOCAL_BASE_URL, env);
  const model = settings.model ?? DEFAULT_LOCAL_MODEL;
  return {
    provider: 'local',
    label: 'Local model',
    destination: 'a model running on this computer',
    baseUrl,
    // Ollama and the other local runtimes ignore the header, but the SDK insists on one.
    apiKey: LOCAL_PLACEHOLDER_KEY,
    model,
    // A local runtime may hold a vision model, but which one is loaded is not knowable here.
    sees: settings.vision ?? false,
    // A thinking model spends its whole budget before it speaks, so a local reply starts with reasoning off.
    reasoningEffort: resolveEffort(settings.reasoningEffort, 'none'),
    maxCompletionTokens: LOCAL_MAX_COMPLETION_TOKENS,
    setupHint: `Start the local runtime (Ollama serves ${DEFAULT_LOCAL_BASE_URL}) and check TANDEM_MODEL names a model it has.`,
  };
}

function missingKey(mode: ChatBrainMode): Error {
  if (mode === 'chatgpt') {
    return new Error(
      'TANDEM_BRAIN=chatgpt needs a key. Put OPENAI_API_KEY (an OpenAI API key) in .env, ' +
        'or OMNIROUTE_API_KEY to reach a ChatGPT subscription through an OmniRoute gateway.',
    );
  }
  const through = mode === 'omniroute' ? 'talks to' : 'is reached through';
  return new Error(`TANDEM_BRAIN=${mode} ${through} an OmniRoute gateway, which needs OMNIROUTE_API_KEY in .env (OmniRoute dashboard, Endpoints).`);
}

/**
 * Works out where a chat brain's requests go. Throws when the key it needs is
 * missing or an address is unusable or unsafe, so a bad setup stops the
 * server at startup instead of failing the first call.
 */
export function resolveChatEndpoint(mode: ChatBrainMode, settings: ChatSettings, env: NodeJS.ProcessEnv): ChatEndpoint {
  const chosen: ChatSettings = { ...settings, model: settings.model?.trim() || null };
  if (mode === 'local') return localEndpoint(chosen, env);
  const openAiKey = mode === 'chatgpt' ? readSecret(env.OPENAI_API_KEY) : null;
  if (openAiKey !== null) return openAiEndpoint(openAiKey, chosen, env);
  const gatewayKey = readSecret(env.OMNIROUTE_API_KEY);
  if (gatewayKey === null) throw missingKey(mode);
  return gatewayEndpoint(mode, gatewayKey, chosen, env);
}

/** True when the key crosses a network in the clear, which only happens once the operator has allowed it. */
export function sendsKeyUnencrypted(endpoint: ChatEndpoint): boolean {
  return crossesNetworkUnencrypted(new URL(endpoint.baseUrl));
}
