import { parseSse } from '../../shared/sse.ts';
import type {
  ApiResponse,
  Conversation,
  ConversationDetail,
  InterruptedTurn,
  PersonaId,
  ServerStatus,
  TurnEvent,
  TurnRequest,
} from '../../shared/types.ts';

/** A failed request. `code` is the server's error code, or `network` / `aborted`. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ConversationChange {
  title?: string;
  shared?: boolean;
}

export interface TurnStreamOptions {
  signal?: AbortSignal;
  onEvent: (event: TurnEvent) => void;
}

export interface Api {
  status(): Promise<ServerStatus>;
  /** Round-trip time to the server in milliseconds. */
  ping(): Promise<number>;
  listConversations(): Promise<Conversation[]>;
  createConversation(personaId: PersonaId): Promise<ConversationDetail>;
  getConversation(id: string): Promise<ConversationDetail>;
  updateConversation(id: string, change: ConversationChange): Promise<ConversationDetail>;
  deleteConversation(id: string): Promise<void>;
  /** `interrupted` says how much of a reply in progress was heard, so the transcript can be trimmed to it. */
  endConversation(id: string, interrupted?: InterruptedTurn): Promise<ConversationDetail>;
  /** Resolves once the reply stream has closed; events arrive through `onEvent`. */
  streamTurn(id: string, body: TurnRequest, options: TurnStreamOptions): Promise<void>;
}

const TURN_EVENT_TYPES: ReadonlySet<string> = new Set(['user', 'delta', 'done', 'error']);

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function toTurnEvent(payload: string): TurnEvent | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const type = (parsed as { type?: unknown }).type;
    return typeof type === 'string' && TURN_EVENT_TYPES.has(type) ? (parsed as TurnEvent) : null;
  } catch {
    return null;
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as ApiResponse<unknown>;
    if (body && body.success === false && typeof body.error === 'string') return new ApiError(body.error, response.status);
  } catch {
    // Not our envelope (a proxy error page, say); fall through to the generic code.
  }
  return new ApiError('server_error', response.status);
}

/** `signal` tells a deliberate abort apart from a connection that dropped. */
async function readTurnEvents(response: Response, onEvent: (event: TurnEvent) => void, signal?: AbortSignal): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError('network', response.status);
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    // Only the read is guarded: an error thrown by `onEvent` is the caller's own and passes through.
    const { done, value } = await reader.read().catch((error: unknown) => {
      throw new ApiError(isAbort(error) || signal?.aborted ? 'aborted' : 'network', 0);
    });
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const { payloads, rest } = parseSse(done ? `${buffer}\n\n` : buffer);
    buffer = rest;
    for (const payload of payloads) {
      const event = toTurnEvent(payload);
      if (event) onEvent(event);
    }
    if (done) return;
  }
}

export function createApi(fetchImpl: FetchLike = (input, init) => fetch(input, init), now: () => number = () => performance.now()): Api {
  const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
    try {
      const response = await fetchImpl(`/api${path}`, { credentials: 'same-origin', ...init });
      if (!response.ok) throw await errorFrom(response);
      return response;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(isAbort(error) ? 'aborted' : 'network', 0);
    }
  };

  const json = async <T>(path: string, method: string = 'GET', body?: unknown): Promise<T> => {
    const init: RequestInit =
      body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const response = await send(path, init);
    const envelope = (await response.json()) as ApiResponse<T>;
    if (!envelope.success) throw new ApiError(envelope.error, response.status);
    return envelope.data;
  };

  return {
    status: () => json<ServerStatus>('/status'),
    async ping() {
      const startedAt = now();
      await json<{ pong: boolean }>('/ping');
      return Math.round(now() - startedAt);
    },
    listConversations: () => json<Conversation[]>('/conversations'),
    createConversation: (personaId) => json<ConversationDetail>('/conversations', 'POST', { personaId }),
    getConversation: (id) => json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`),
    updateConversation: (id, change) => json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`, 'PATCH', change),
    async deleteConversation(id) {
      await json<{ id: string }>(`/conversations/${encodeURIComponent(id)}`, 'DELETE');
    },
    endConversation: (id, interrupted) =>
      json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}/end`, 'POST', interrupted ? { interrupted } : undefined),
    async streamTurn(id, body, { signal, onEvent }) {
      const response = await send(`/conversations/${encodeURIComponent(id)}/turns`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      await readTurnEvents(response, onEvent, signal);
    },
  };
}
