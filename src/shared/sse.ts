/** Minimal server-sent-events framing for the turn stream. */

export interface SseParseResult {
  /** The `data` payload of each complete event, in order. */
  payloads: string[];
  /** Bytes of an event that has not finished arriving. */
  rest: string;
}

export function encodeSseData(payload: string): string {
  const lines = payload.split('\n').map((line) => `data: ${line}`);
  return `${lines.join('\n')}\n\n`;
}

function payloadOf(block: string): string | null {
  const dataLines = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /, ''));
  return dataLines.length > 0 ? dataLines.join('\n') : null;
}

/** Extracts complete events from `buffer`; call again with `rest` plus new bytes. */
export function parseSse(buffer: string): SseParseResult {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const payloads = blocks.map(payloadOf).filter((payload): payload is string => payload !== null);
  return { payloads, rest };
}
