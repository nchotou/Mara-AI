import { agentToPersona, builtInAgents } from '../../shared/personas.ts';
import type {
  AgentProfile,
  DepartmentPackSummary,
  OrchestrationRun,
  OrchestrationStep,
  PackConfig,
  SkillEntry,
  ToolExecutionRecord,
  VerticalPackId,
} from '../../shared/types.ts';
import type { AgentRepo } from '../agentsRepo.ts';
import type { BillingRepo } from '../billing/billingRepo.ts';
import type { Brain } from '../brain/types.ts';
import type { Logger } from '../logger.ts';
import { describeError } from '../logger.ts';
import { getVerticalPack } from '../packs/catalog.ts';
import { evaluateTradingRisk, redactPhi } from '../packs/compliance.ts';
import type { TradingRiskInput } from '../packs/compliance.ts';
import type { PacksRepo } from '../packs/packsRepo.ts';
import type { SkillRepo } from '../skillsRepo.ts';
import { extractToolDirectives } from '../tools/executor.ts';
import type { ToolSystem } from '../tools/executor.ts';

export interface OrchestratorDeps {
  packs: PacksRepo;
  agents: AgentRepo;
  skills: SkillRepo;
  tools?: ToolSystem;
  billing?: BillingRepo;
  brain: Brain;
  logger: Logger;
  now?: () => number;
}

export interface RunMissionInput {
  packId?: VerticalPackId | null;
  goal: string;
  agentIds?: string[];
  tradingOrderCheck?: TradingRiskInput;
}

export interface Orchestrator {
  installPack(ownerId: string, packId: VerticalPackId): DepartmentPackSummary | null;
  uninstallPack(ownerId: string, packId: VerticalPackId): boolean;
  runMission(ownerId: string, input: RunMissionInput): Promise<OrchestrationRun>;
  promoteRunToSkill(ownerId: string, runId: string, input: { name: string; triggerPhrase: string }): SkillEntry | null;
}

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const now = deps.now ?? Date.now;

  const resolveAgents = (ownerId: string, packId: VerticalPackId | null, requestedIds?: string[]): AgentProfile[] => {
    const pickIds = (ids: string[]): AgentProfile[] =>
      ids
        .map((id) => deps.agents.findForOwner(ownerId, id))
        .filter((item): item is AgentProfile => item !== null);

    if (requestedIds && requestedIds.length > 0) {
      const resolved = pickIds(requestedIds);
      if (resolved.length > 0) return resolved;
    }
    if (packId) {
      const installed = deps.packs.getInstalledPack(ownerId, packId);
      if (installed && installed.agentIds.length > 0) {
        const resolved = pickIds(installed.agentIds);
        if (resolved.length > 0) return resolved;
      }
    }
    return builtInAgents();
  };

  return {
    installPack(ownerId, packId) {
      const def = getVerticalPack(packId);
      if (!def) return null;

      const existing = deps.packs.getInstalledPack(ownerId, packId);
      if (existing) {
        return deps.packs.listPacksForOwner(ownerId).find((item) => item.id === packId) ?? null;
      }

      const createdAgentIds: string[] = [];
      for (const tpl of def.agents) {
        const agent = deps.agents.create(ownerId, {
          ...tpl,
          avatarMode: 'svg',
        });
        createdAgentIds.push(agent.id);
      }

      deps.skills.create(ownerId, {
        agentId: createdAgentIds[0] ?? null,
        name: def.starterSkill.name,
        triggerPhrase: def.starterSkill.triggerPhrase,
        instructions: def.starterSkill.instructions,
        requiredTier: def.starterSkill.requiredTier,
        enabled: true,
      });

      deps.packs.saveInstalledPack(ownerId, packId, createdAgentIds, def.defaultConfig);
      return deps.packs.listPacksForOwner(ownerId).find((item) => item.id === packId) ?? null;
    },

    uninstallPack(ownerId, packId) {
      const existing = deps.packs.getInstalledPack(ownerId, packId);
      if (!existing) return false;
      for (const id of existing.agentIds) {
        deps.agents.remove(ownerId, id);
      }
      return deps.packs.removeInstalledPack(ownerId, packId);
    },

    async runMission(ownerId, input) {
      const packId = input.packId ?? null;
      const packDef = packId ? getVerticalPack(packId) : null;
      const installed = packId ? deps.packs.getInstalledPack(ownerId, packId) : null;
      const config: PackConfig = installed?.config ?? packDef?.defaultConfig ?? {};

      let safeGoal = input.goal.trim();
      let phiRedactionCount = 0;
      const requiresHumanSignOff = packId === 'cro-ops' || packId === 'trading-ops';

      if (packId === 'cro-ops' || config.strictPhiRedaction) {
        const redaction = redactPhi(safeGoal);
        safeGoal = redaction.redacted;
        phiRedactionCount = redaction.count;
      }

      if (deps.tools?.killSwitch.isActive(ownerId)) {
        return deps.packs.saveRun(ownerId, {
          packId,
          goal: safeGoal,
          status: 'blocked',
          steps: [],
          phiRedactionCount,
          riskCheckNote: 'kill_switch_active',
          requiresHumanSignOff,
          completedAt: now(),
        });
      }

      if (deps.billing && !deps.billing.checkQuota(ownerId, 'orchestration_runs').allowed) {
        return deps.packs.saveRun(ownerId, {
          packId,
          goal: safeGoal,
          status: 'blocked',
          steps: [],
          phiRedactionCount,
          riskCheckNote: 'quota_exceeded',
          requiresHumanSignOff,
          completedAt: now(),
        });
      }

      let riskCheckNote: string | null = null;
      if (packId === 'trading-ops' && input.tradingOrderCheck) {
        const check = evaluateTradingRisk(input.tradingOrderCheck, config);
        riskCheckNote = check.reason;
        if (!check.allowed) {
          return deps.packs.saveRun(ownerId, {
            packId,
            goal: safeGoal,
            status: 'blocked',
            steps: [],
            phiRedactionCount,
            riskCheckNote: check.reason,
            requiresHumanSignOff: true,
            completedAt: now(),
          });
        }
      }

      const workers = resolveAgents(ownerId, packId, input.agentIds);
      const steps: OrchestrationStep[] = [];
      const controller = new AbortController();

      for (const [index, worker] of workers.entries()) {
        if (deps.tools?.killSwitch.isActive(ownerId)) {
          return deps.packs.saveRun(ownerId, {
            packId,
            goal: safeGoal,
            status: 'blocked',
            steps,
            phiRedactionCount,
            riskCheckNote: 'kill_switch_active',
            requiresHumanSignOff,
            completedAt: now(),
          });
        }

        const startMs = now();
        const priorContext =
          steps.length > 0
            ? `Previous specialist handoffs:\n${steps.map((s) => `- ${s.agentName} (${s.role}): ${s.output}`).join('\n')}`
            : undefined;
        const workerGoal =
          index === 0
            ? `Mission goal: ${safeGoal}`
            : `Continue this mission as ${worker.role} based on prior handoffs. Mission goal: ${safeGoal}`;

        let output = '';
        try {
          const deltas = deps.brain.reply({
            persona: agentToPersona(worker),
            history: [],
            userText: workerGoal,
            ...(priorContext ? { contextPrompt: priorContext } : {}),
            signal: controller.signal,
          });
          for await (const delta of deltas) {
            output += delta;
          }
        } catch (error) {
          deps.logger.error('Orchestration step failed', { agentId: worker.id, error: describeError(error) });
          return deps.packs.saveRun(ownerId, {
            packId,
            goal: safeGoal,
            status: 'failed',
            steps,
            phiRedactionCount,
            riskCheckNote,
            requiresHumanSignOff,
            completedAt: now(),
          });
        }

        const clean = output.trim();
        const toolEvents: ToolExecutionRecord[] = [];
        if (deps.tools && clean) {
          const { calls } = extractToolDirectives(clean);
          for (const call of calls) {
            try {
              const rec = await deps.tools.executor.requestExecution({
                ownerId,
                agentId: worker.id,
                agentMaxTier: worker.maxAutonomyTier,
                conversationId: null,
                channel: packId ? `pack:${packId}` : 'orchestrator',
                toolName: call.toolName,
                rawArgs: call.args,
              });
              toolEvents.push(rec);
            } catch (error) {
              deps.logger.warn('Orchestrator tool directive rejected', { toolName: call.toolName, error: describeError(error) });
            }
          }
        }

        steps.push({
          agentId: worker.id,
          agentName: worker.name,
          role: worker.role,
          output: clean,
          toolEvents,
          durationMs: Math.max(1, now() - startMs),
        });
      }

      deps.billing?.recordUsage(ownerId, 'orchestration_runs', 1, { packId: packId ?? 'custom' });
      return deps.packs.saveRun(ownerId, {
        packId,
        goal: safeGoal,
        status: 'completed',
        steps,
        phiRedactionCount,
        riskCheckNote,
        requiresHumanSignOff,
        completedAt: now(),
      });
    },

    promoteRunToSkill(ownerId, runId, input) {
      const run = deps.packs.findRunOwned(ownerId, runId);
      if (!run || run.status !== 'completed' || run.steps.length === 0) return null;
      const stepSummary = run.steps.map((step, i) => `${i + 1}. ${step.role}: ${step.output.slice(0, 140)}`).join(' | ');
      const instructions = `Workflow distilled from goal "${run.goal.slice(0, 120)}": ${stepSummary}`.slice(0, 1000);
      const skill = deps.skills.create(ownerId, {
        agentId: run.steps[0]?.agentId ?? null,
        name: input.name,
        triggerPhrase: input.triggerPhrase,
        instructions,
        requiredTier: run.requiresHumanSignOff ? 2 : 1,
        enabled: true,
      });
      deps.packs.markSkillPromoted(ownerId, runId, skill.id);
      return skill;
    },
  };
}
