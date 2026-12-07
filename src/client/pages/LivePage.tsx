import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { builtInAgents } from '../../shared/personas.ts';
import type { AgentProfile, ConversationDetail, ServerStatus } from '../../shared/types.ts';
import { CallScreen } from '../call/ui/CallScreen.tsx';
import { AvatarRenderer } from '../components/AvatarRenderer.tsx';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { api } from '../lib/client.ts';
import { paths } from '../lib/routes.ts';

interface CallData {
  conversation: ConversationDetail;
  status: ServerStatus;
  agents: AgentProfile[];
}

async function loadCall(id: string): Promise<CallData> {
  const [conversation, status, agents] = await Promise.all([api.getConversation(id), api.status(), api.listAgents()]);
  return { conversation, status, agents };
}

function resolveAgent(id: string, agents: readonly AgentProfile[]): AgentProfile {
  return agents.find((agent) => agent.id === id) ?? builtInAgents()[0]!;
}

/**
 * Browsers only play speech after the visitor has interacted with the page.
 * One that cannot say whether they have is treated as if they have not.
 */
function hasInteracted(): boolean {
  return navigator.userActivation?.hasBeenActive ?? false;
}

interface JoinGateProps {
  conversation: ConversationDetail;
  agent: AgentProfile;
  onJoin: () => void;
}

/** Shown when the call page is opened cold (a reload, a bookmark), before any sound or microphone use. */
function JoinGate({ conversation, agent, onJoin }: JoinGateProps) {
  return (
    <div className="call call--waiting" style={personaStyle(agent)}>
      <div className="gate">
        <div className="gate__portrait">
          <AvatarRenderer agent={agent} persona={agent} />
        </div>
        <h1 className="display display--small">Rejoin your call with {agent.name}?</h1>
        <p>Tandem will use your microphone and play {agent.name}’s voice.</p>
        <div className="gate__actions">
          <button className="button button--primary button--large" type="button" onClick={onJoin}>
            Rejoin call
          </button>
          <Link className="button button--quiet" to={paths.conversation(conversation.id)}>
            Read the transcript instead
          </Link>
        </div>
      </div>
    </div>
  );
}

export function LivePage() {
  const { id = '' } = useParams();
  const { state, reload } = useLoad(() => loadCall(id), id);
  const [joined, setJoined] = useState(hasInteracted);
  const resolvedAgent = state.status === 'ready' ? resolveAgent(state.data.conversation.personaId, state.data.agents) : null;
  useTitle(resolvedAgent ? `Talking with ${resolvedAgent.name}` : 'Call');

  if (state.status === 'loading') {
    return (
      <div className="call call--waiting">
        <LoadingNote label="Setting up your call…" />
      </div>
    );
  }
  if (state.status === 'error') {
    if (state.code === 'not_shared') return <Navigate to={paths.unshared(id)} replace />;
    return (
      <div className="call call--waiting">
        <ErrorNote code={state.code} onRetry={reload} />
      </div>
    );
  }

  const { conversation, status, agents } = state.data;
  const agent = resolvedAgent ?? resolveAgent(conversation.personaId, agents);
  // Only the owner can be on the call, and only while it is still open.
  if (!conversation.isOwner || conversation.status !== 'live') return <Navigate to={paths.conversation(id)} replace />;
  if (!joined) return <JoinGate conversation={conversation} agent={agent} onJoin={() => setJoined(true)} />;
  return <CallScreen key={conversation.id} conversation={conversation} status={status} agent={agent} agents={agents} />;
}
