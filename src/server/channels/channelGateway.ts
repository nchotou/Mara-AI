import { agentToPersona, DEFAULT_PERSONA_ID, getPersona, isPersonaId } from '../../shared/personas.ts';
import type { ChannelBinding, ChannelInboundResult, ToolExecutionRecord } from '../../shared/types.ts';
import type { AgentRepo } from '../agentsRepo.ts';
import type { Brain } from '../brain/types.ts';
import type { Logger } from '../logger.ts';
import type { MemoryRepo } from '../memoryRepo.ts';
import type { ConversationRepo } from '../repo.ts';
import type { SkillRepo } from '../skillsRepo.ts';
import type { ToolSystem } from '../tools/executor.ts';
import { isSpokenKillCommand } from '../tools/killSwitch.ts';
import { prepareTurn, streamReply } from '../turns.ts';
import type { ChannelRepo } from './channelsRepo.ts';

const REMOTE_STOP_COMMAND = /^\/stop\b/i;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildTwimlResponse(spokenReply: string, gatherActionUrl: string): string {
  const safeReply = escapeXml(spokenReply);
  const safeAction = escapeXml(gatherActionUrl);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<Response>` +
    `<Say>${safeReply}</Say>` +
    `<Gather input="speech" action="${safeAction}" method="POST" speechTimeout="auto"/>` +
    `</Response>`
  );
}

export interface ChannelGatewayDeps {
  repo: ConversationRepo;
  agents?: AgentRepo;
  memories?: MemoryRepo;
  skills?: SkillRepo;
  tools?: ToolSystem;
  channels: ChannelRepo;
  brain: Brain;
  logger: Logger;
}

export interface ChannelInboundInput {
  ownerId: string;
  binding: ChannelBinding;
  senderHandle?: string;
  text: string;
  mode?: 'message' | 'voice_call';
}

export interface ChannelGateway {
  processInbound(input: ChannelInboundInput): Promise<ChannelInboundResult>;
}

export function createChannelGateway(deps: ChannelGatewayDeps): ChannelGateway {
  const resolveGreeting = (ownerId: string, agentId: string): { personaId: string; greeting: string } => {
    const custom = deps.agents?.findForOwner(ownerId, agentId);
    if (custom) {
      const p = agentToPersona(custom);
      return { personaId: p.id, greeting: p.greeting };
    }
    const fallback = isPersonaId(agentId) ? getPersona(agentId) : getPersona(DEFAULT_PERSONA_ID);
    return { personaId: fallback.id, greeting: fallback.greeting };
  };

  return {
    async processInbound({ ownerId, binding, senderHandle, text, mode = 'message' }) {
      const cleanText = text.trim();
      if (REMOTE_STOP_COMMAND.test(cleanText) || isSpokenKillCommand(cleanText)) {
        const status = deps.tools?.killSwitch.trigger(ownerId, `channel:${binding.platform}`);
        return {
          conversationId: binding.lastConversationId ?? '',
          replyText: `Emergency stop activated from ${binding.platform}. Halted ${status?.abortedCount ?? 0} pending or running actions.`,
          toolEvents: [],
          killSwitchTriggered: true,
        };
      }

      let conversation = binding.lastConversationId ? deps.repo.findById(binding.lastConversationId) : null;
      if (!conversation || conversation.ownerId !== ownerId || conversation.status !== 'live') {
        const resolved = resolveGreeting(ownerId, binding.agentId);
        conversation = deps.repo.create({
          ownerId,
          personaId: resolved.personaId,
          greeting: resolved.greeting,
        });
        deps.channels.setLastConversation(binding.id, conversation.id);
      }

      const prefixedText = senderHandle ? `[${binding.platform} ${mode} from ${senderHandle}] ${cleanText}` : cleanText;
      const body = { text: prefixedText };
      const prepared = prepareTurn(deps.repo, conversation, body);

      let replyText = '';
      const toolEvents: ToolExecutionRecord[] = [];
      const controller = new AbortController();

      await streamReply(
        {
          repo: deps.repo,
          agents: deps.agents,
          memories: deps.memories,
          skills: deps.skills,
          tools: binding.allowRemoteTools ? deps.tools : undefined,
          brain: deps.brain,
          logger: deps.logger,
        },
        { conversation, prepared, body, signal: controller.signal },
        async (event) => {
          if (event.type === 'delta') replyText += event.text;
          if (event.type === 'tool_event') toolEvents.push(event.execution);
        },
      );

      return {
        conversationId: conversation.id,
        replyText: replyText.trim(),
        toolEvents,
        killSwitchTriggered: false,
      };
    },
  };
}
