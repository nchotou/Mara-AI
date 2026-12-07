import { Link } from 'react-router';
import { builtInAgents, resolvePersonaOrFallback } from '../../shared/personas.ts';
import type { AgentProfile, Conversation } from '../../shared/types.ts';
import { EmptyState, ErrorNote, LoadingNote } from '../components/bits.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { api } from '../lib/client.ts';
import { formatWhen, pluralize } from '../lib/format.ts';
import { paths } from '../lib/routes.ts';

interface ConversationRowProps {
  conversation: Conversation;
  agents: readonly AgentProfile[];
  now: number;
}

function ConversationRow({ conversation, agents, now }: ConversationRowProps) {
  const persona = resolvePersonaOrFallback(conversation.personaId, agents);
  const live = conversation.status === 'live';
  return (
    <li className="history__row" style={personaStyle(persona)}>
      <span className="monogram" aria-hidden="true">
        {persona.name.charAt(0)}
      </span>
      <div className="history__text">
        <Link className="history__title" to={paths.conversation(conversation.id)}>
          {conversation.title}
        </Link>
        <p className="history__meta">
          With {persona.name} · {formatWhen(conversation.createdAt, now)} · {pluralize(conversation.messageCount, 'message')}
        </p>
      </div>
      <div className="history__tags">
        {conversation.shared && <span className="chip">Shared</span>}
        {live && (
          <Link className="button button--quiet button--small" to={paths.live(conversation.id)} aria-label={`Rejoin call: ${conversation.title}`}>
            Rejoin call
          </Link>
        )}
      </div>
    </li>
  );
}

export function ConversationsPage() {
  useTitle('Conversations');
  const { state, reload } = useLoad(() => api.listConversations(), 'conversations');
  const agentsLoad = useLoad(() => api.listAgents(), 'agents');
  const agents = agentsLoad.state.status === 'ready' ? agentsLoad.state.data : builtInAgents();

  return (
    <div className="page--narrow">
      <h1 className="display display--medium">Conversations</h1>
      <p className="lede">Everything you have talked through, kept in this browser’s name. Nobody else can open one unless you share it.</p>
      {state.status === 'loading' && <LoadingNote label="Finding your conversations…" />}
      {state.status === 'error' && <ErrorNote code={state.code} onRetry={reload} />}
      {state.status === 'ready' && state.data.length === 0 && (
        <EmptyState title="Nothing here yet." actionLabel="Start a conversation" actionTo={paths.home}>
          Your first call will show up here as soon as you say hello.
        </EmptyState>
      )}
      {state.status === 'ready' && state.data.length > 0 && (
        <ul className="history">
          {state.data.map((conversation) => (
            <ConversationRow key={conversation.id} conversation={conversation} agents={agents} now={Date.now()} />
          ))}
        </ul>
      )}
    </div>
  );
}
