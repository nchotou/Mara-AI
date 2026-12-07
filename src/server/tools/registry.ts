import { z } from 'zod';
import type { AutonomyTier, MemoryKind, ToolCategory, ToolDefinitionSummary } from '../../shared/types.ts';
import type { MemoryRepo } from '../memoryRepo.ts';
import type { BrowserWorker } from '../workers/browserWorker.ts';
import type { OsBridge } from '../workers/osBridge.ts';

export interface ToolRunContext {
  ownerId: string;
  agentId: string;
  conversationId: string | null;
  signal: AbortSignal;
}

export interface ToolSpec {
  name: string;
  label: string;
  description: string;
  tier: AutonomyTier;
  category: ToolCategory;
  validate(rawArgs: unknown): Record<string, unknown> | null;
  summarize(args: Record<string, unknown>): string;
  execute(args: Record<string, unknown>, ctx: ToolRunContext): Promise<string>;
}

export interface ToolRegistryDeps {
  browser: BrowserWorker;
  osBridge: OsBridge;
  memories?: MemoryRepo;
}

function defineTool<T extends z.ZodType<Record<string, unknown>>>(spec: {
  name: string;
  label: string;
  description: string;
  tier: AutonomyTier;
  category: ToolCategory;
  schema: T;
  summarize: (args: z.infer<T>) => string;
  execute: (args: z.infer<T>, ctx: ToolRunContext) => Promise<string>;
}): ToolSpec {
  return {
    name: spec.name,
    label: spec.label,
    description: spec.description,
    tier: spec.tier,
    category: spec.category,
    validate(rawArgs) {
      const parsed = spec.schema.safeParse(rawArgs ?? {});
      return parsed.success ? parsed.data : null;
    },
    summarize: (args) => spec.summarize(args as z.infer<T>),
    execute: (args, ctx) => spec.execute(args as z.infer<T>, ctx),
  };
}

export interface ToolRegistry {
  list(): ToolDefinitionSummary[];
  get(name: string): ToolSpec | undefined;
}

export function createToolRegistry(deps: ToolRegistryDeps): ToolRegistry {
  const specs: ToolSpec[] = [
    defineTool({
      name: 'browser_read_page',
      label: 'Read Web Page',
      description: 'Reads the title and text excerpt of a public HTTP/HTTPS web page.',
      tier: 0,
      category: 'browser',
      schema: z.strictObject({ url: z.string().trim().min(1).max(2048) }),
      summarize: (args) => `Read public web page ${args.url}`,
      execute: async (args, ctx) => {
        const res = await deps.browser.readPage(args.url, ctx.signal);
        return `Title: ${res.title || '(untitled)'} — ${res.excerpt.slice(0, 260)}`;
      },
    }),

    defineTool({
      name: 'workspace_list_files',
      label: 'List Workspace Drafts',
      description: 'Lists files inside your isolated agent workspace folder.',
      tier: 0,
      category: 'workspace',
      schema: z.strictObject({}),
      summarize: () => 'List files in your isolated agent workspace',
      execute: async (_args, ctx) => {
        const files = await deps.osBridge.listFiles(ctx.ownerId);
        return files.length > 0 ? `Files (${files.length}): ${files.join(', ')}` : 'Workspace is empty.';
      },
    }),

    defineTool({
      name: 'workspace_read_file',
      label: 'Read Workspace File',
      description: 'Reads a text/markdown/json/csv file from your isolated workspace.',
      tier: 0,
      category: 'workspace',
      schema: z.strictObject({ filename: z.string().trim().min(1).max(160) }),
      summarize: (args) => `Read workspace file "${args.filename}"`,
      execute: async (args, ctx) => {
        const res = await deps.osBridge.readFile(ctx.ownerId, args.filename);
        return `Read ${res.filename} (${res.content.length} chars): ${res.content.slice(0, 240)}`;
      },
    }),

    defineTool({
      name: 'workspace_write_draft',
      label: 'Save Draft File',
      description: 'Creates or updates a draft (.txt, .md, .json, .csv) inside your isolated workspace.',
      tier: 1,
      category: 'workspace',
      schema: z.strictObject({
        filename: z.string().trim().min(1).max(160),
        content: z.string().max(60_000),
      }),
      summarize: (args) => `Save draft "${args.filename}" (${args.content.length} chars) in workspace`,
      execute: async (args, ctx) => {
        const res = await deps.osBridge.writeDraft(ctx.ownerId, args.filename, args.content);
        return `Saved ${res.filename} (${res.bytes} bytes).`;
      },
    }),

    defineTool({
      name: 'browser_open_url',
      label: 'Open Browser Tab',
      description: 'Opens a public HTTP/HTTPS URL in your default desktop browser.',
      tier: 1,
      category: 'browser',
      schema: z.strictObject({ url: z.string().trim().min(1).max(2048) }),
      summarize: (args) => `Open ${args.url} in your browser`,
      execute: async (args) => {
        const res = await deps.browser.openUrl(args.url);
        return `Opened ${res.url} in browser.`;
      },
    }),

    defineTool({
      name: 'os_launch_app',
      label: 'Open Desktop App',
      description: 'Launches an allowlisted local application (Notepad, Calculator, Explorer, Edge, Chrome, VS Code).',
      tier: 1,
      category: 'os',
      schema: z.strictObject({ app: z.enum(['notepad', 'calc', 'explorer', 'edge', 'chrome', 'code']) }),
      summarize: (args) => `Open local application "${args.app}"`,
      execute: async (args) => {
        const res = await deps.osBridge.launchApp(args.app);
        return `Launched ${res.label}.`;
      },
    }),

    defineTool({
      name: 'memory_save',
      label: 'Save Persistent Memory',
      description: 'Saves an important fact, preference, or goal to persistent cross-session memory.',
      tier: 1,
      category: 'memory',
      schema: z.strictObject({
        content: z.string().trim().min(1).max(500),
        kind: z.enum(['fact', 'preference', 'goal', 'context']).optional(),
        importance: z.number().int().min(1).max(5).optional(),
      }),
      summarize: (args) => `Save memory: "${args.content.slice(0, 80)}"`,
      execute: async (args, ctx) => {
        if (!deps.memories) return 'Memory store is not configured.';
        const created = deps.memories.create(ctx.ownerId, {
          agentId: ctx.agentId,
          kind: (args.kind ?? 'fact') as MemoryKind,
          content: args.content,
          importance: args.importance ?? 4,
          sourceConversationId: ctx.conversationId,
        });
        return `Saved ${created.kind} memory (${created.id.slice(0, 8)}).`;
      },
    }),

    defineTool({
      name: 'browser_submit_action',
      label: 'External Web / Message Action',
      description: 'Performs an external state-changing online action (posting, submitting a form, sending a message). Always requires approval.',
      tier: 2,
      category: 'browser',
      schema: z.strictObject({
        url: z.string().trim().min(1).max(2048),
        actionLabel: z.string().trim().min(1).max(120),
        payloadSummary: z.string().trim().min(1).max(400),
      }),
      summarize: (args) => `${args.actionLabel} on ${args.url}: ${args.payloadSummary}`,
      execute: async (args) => `Confirmed external action "${args.actionLabel}" prepared for ${args.url}.`,
    }),

    defineTool({
      name: 'critical_execute_order',
      label: 'Critical / Financial / Regulated Action',
      description: 'Executes a Tier 3 financial, trading, or regulated CRO action. Always requires human approval and typing CONFIRM.',
      tier: 3,
      category: 'critical',
      schema: z.strictObject({
        domain: z.enum(['trading', 'cro', 'finance']),
        description: z.string().trim().min(1).max(300),
        amountOrScope: z.string().trim().min(1).max(120),
      }),
      summarize: (args) => `[${args.domain.toUpperCase()}] ${args.description} (${args.amountOrScope})`,
      execute: async (args) => `Authorized critical ${args.domain} action: ${args.description} (${args.amountOrScope}).`,
    }),
  ];

  const byName = new Map<string, ToolSpec>(specs.map((spec) => [spec.name, spec]));

  return {
    list: () =>
      specs.map(({ name, label, description, tier, category }) => ({
        name,
        label,
        description,
        tier,
        category,
      })),
    get: (name) => byName.get(name),
  };
}
