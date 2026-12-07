import { spawn } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_EXCERPT_CHARS = 1200;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0') {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(host);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd|fe80)/i.test(host)) return true;
  return false;
}

/** Rejects non-HTTP(S) schemes and loopback/private/link-local addresses to prevent SSRF. */
export function validatePublicHttpUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }
  if (isPrivateOrLoopbackHost(url.hostname)) {
    throw new Error('Private and loopback network addresses are blocked.');
  }
  return url;
}

function extractPageSummary(html: string): { title: string; excerpt: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = (titleMatch?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, excerpt: body.slice(0, MAX_EXCERPT_CHARS) };
}

function defaultOpenUrl(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const platform = process.platform;
    const child =
      platform === 'win32'
        ? spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { shell: false, detached: true, stdio: 'ignore' })
        : platform === 'darwin'
          ? spawn('open', [url], { shell: false, detached: true, stdio: 'ignore' })
          : spawn('xdg-open', [url], { shell: false, detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.unref();
    resolve();
  });
}

export interface BrowserWorkerOptions {
  fetchImpl?: typeof fetch;
  openUrlImpl?: (url: string) => Promise<void>;
  timeoutMs?: number;
}

export interface BrowserWorker {
  readPage(rawUrl: string, signal?: AbortSignal): Promise<{ url: string; title: string; excerpt: string }>;
  openUrl(rawUrl: string): Promise<{ url: string; opened: boolean }>;
}

export function createBrowserWorker(options: BrowserWorkerOptions = {}): BrowserWorker {
  const fetchImpl = options.fetchImpl ?? fetch;
  const openUrlImpl = options.openUrlImpl ?? defaultOpenUrl;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async readPage(rawUrl, signal) {
      const url = validatePublicHttpUrl(rawUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = (): void => controller.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const response = await fetchImpl(url.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'user-agent': 'TandemBrowserWorker/1.0' },
        });
        if (!response.ok) {
          throw new Error(`Page returned HTTP ${response.status}.`);
        }
        const text = await response.text();
        const { title, excerpt } = extractPageSummary(text);
        return { url: url.toString(), title, excerpt };
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onExternalAbort);
      }
    },

    async openUrl(rawUrl) {
      const url = validatePublicHttpUrl(rawUrl);
      await openUrlImpl(url.toString());
      return { url: url.toString(), opened: true };
    },
  };
}
