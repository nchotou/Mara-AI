import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

const DEFAULT_WORKSPACE_ROOT = resolve('data/agent-workspaces');
const MAX_READ_BYTES = 32 * 1024;
const MAX_WRITE_BYTES = 64 * 1024;
const ALLOWED_DRAFT_EXTENSIONS = new Set(['.txt', '.md', '.json', '.csv']);
const SAFE_OWNER_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export interface AllowedAppSpec {
  label: string;
  command: string;
  args: readonly string[];
}

export const ALLOWED_APPS: Readonly<Record<string, AllowedAppSpec>> = {
  notepad: { label: 'Notepad', command: 'notepad.exe', args: [] },
  calc: { label: 'Calculator', command: 'calc.exe', args: [] },
  explorer: { label: 'File Explorer', command: 'explorer.exe', args: [] },
  edge: { label: 'Microsoft Edge', command: 'msedge.exe', args: [] },
  chrome: { label: 'Google Chrome', command: 'chrome.exe', args: [] },
  code: { label: 'Visual Studio Code', command: 'code', args: [] },
};

/** Resolves a relative path strictly inside `<rootDir>/<ownerId>/`, rejecting traversal or absolute paths. */
export function resolveWorkspaceFile(rootDir: string, ownerId: string, relPath: string): string {
  if (!SAFE_OWNER_ID.test(ownerId)) {
    throw new Error('Invalid owner workspace.');
  }
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.includes('\0') || isAbsolute(trimmed)) {
    throw new Error('Invalid file path.');
  }
  const ownerRoot = resolve(rootDir, ownerId);
  const target = resolve(ownerRoot, trimmed);
  const rel = relative(ownerRoot, target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Path escapes workspace boundary.');
  }
  return target;
}

function defaultLaunchApp(appKey: string): Promise<void> {
  const spec = ALLOWED_APPS[appKey];
  if (!spec) return Promise.reject(new Error('Application is not allowlisted.'));
  return new Promise((resolveLaunch, rejectLaunch) => {
    const child = spawn(spec.command, spec.args, {
      shell: false,
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', rejectLaunch);
    child.unref();
    resolveLaunch();
  });
}

export interface OsBridgeOptions {
  workspaceRoot?: string;
  launchAppImpl?: (appKey: string) => Promise<void>;
}

export interface OsBridge {
  listFiles(ownerId: string): Promise<string[]>;
  readFile(ownerId: string, filename: string): Promise<{ filename: string; content: string }>;
  writeDraft(ownerId: string, filename: string, content: string): Promise<{ filename: string; bytes: number }>;
  launchApp(appKey: string): Promise<{ app: string; label: string; launched: boolean }>;
}

export function createOsBridge(options: OsBridgeOptions = {}): OsBridge {
  const workspaceRoot = resolve(options.workspaceRoot ?? DEFAULT_WORKSPACE_ROOT);
  const launchAppImpl = options.launchAppImpl ?? defaultLaunchApp;

  const ownerDir = async (ownerId: string): Promise<string> => {
    if (!SAFE_OWNER_ID.test(ownerId)) throw new Error('Invalid owner workspace.');
    const dir = join(workspaceRoot, ownerId);
    await mkdir(dir, { recursive: true });
    return dir;
  };

  return {
    async listFiles(ownerId) {
      const dir = await ownerDir(ownerId);
      const entries = await readdir(dir, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .sort();
    },

    async readFile(ownerId, filename) {
      await ownerDir(ownerId);
      const target = resolveWorkspaceFile(workspaceRoot, ownerId, filename);
      const buf = await readFile(target);
      if (buf.byteLength > MAX_READ_BYTES) {
        throw new Error('File exceeds 32 KB read limit.');
      }
      return { filename: filename.trim(), content: buf.toString('utf8') };
    },

    async writeDraft(ownerId, filename, content) {
      await ownerDir(ownerId);
      const target = resolveWorkspaceFile(workspaceRoot, ownerId, filename);
      const ext = extname(target).toLowerCase();
      if (!ALLOWED_DRAFT_EXTENSIONS.has(ext)) {
        throw new Error('Only .txt, .md, .json, and .csv drafts are allowed.');
      }
      const bytes = Buffer.byteLength(content, 'utf8');
      if (bytes > MAX_WRITE_BYTES) {
        throw new Error('Draft exceeds 64 KB size limit.');
      }
      await writeFile(target, content, 'utf8');
      return { filename: filename.trim(), bytes };
    },

    async launchApp(appKey) {
      const spec = ALLOWED_APPS[appKey];
      if (!spec) {
        throw new Error('Application is not allowlisted.');
      }
      await launchAppImpl(appKey);
      return { app: appKey, label: spec.label, launched: true };
    },
  };
}
