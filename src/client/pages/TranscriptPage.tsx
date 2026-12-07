import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { builtInAgents, resolvePersonaOrFallback } from '../../shared/personas.ts';
import type { Persona } from '../../shared/personas.ts';
import type { AgentProfile, ConversationDetail } from '../../shared/types.ts';
import type { CallEndedState } from '../call/ui/CallScreen.tsx';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { Icon } from '../components/Icon.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { TranscriptList } from '../components/TranscriptList.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { api } from '../lib/client.ts';
import { formatDuration, formatWhen, pluralize } from '../lib/format.ts';
import { paths } from '../lib/routes.ts';
import { OwnerTools, TitleEditor } from './transcript/OwnerTools.tsx';

function readEndedState(value: unknown): CallEndedState | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Partial<CallEndedState>;
  return candidate.justEnded === true ? { justEnded: true, confirmed: candidate.confirmed !== false, timedOut: candidate.timedOut === true } : null;
}

interface EndedBannerProps {
  conversation: ConversationDetail;
  persona: Persona;
  ended: CallEndedState;
}

function EndedBanner({ conversation, persona, ended }: EndedBannerProps) {
  const length = conversation.endedAt ? ` after ${formatDuration(conversation.endedAt - conversation.createdAt)}` : '';
  const bannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Arriving from the call, focus starts here so the outcome is the first thing read out.
    bannerRef.current?.focus();
  }, []);
  return (
    <div className="ended-banner" ref={bannerRef} tabIndex={-1}>
      <p className="ended-banner__title">{ended.timedOut ? `Your session with ${persona.name} ran out of time` : `Call ended${length}`}</p>
      {!ended.confirmed && <p>Tandem couldn’t confirm the end with the server, so this call may still show as live for a while.</p>}
      <Link className="button button--primary button--small" to={paths.home}>
        Talk again
        <Icon name="arrow" size={16} />
      </Link>
    </div>
  );
}

interface TranscriptViewProps {
  conversation: ConversationDetail;
  agents: readonly AgentProfile[];
  ended: CallEndedState | null;
  onChanged: (conversation: ConversationDetail) => void;
}

function TranscriptView({ conversation, agents, ended, onChanged }: TranscriptViewProps) {
  const navigate = useNavigate();
  const persona = resolvePersonaOrFallback(conversation.personaId, agents);
  const [titleError, setTitleError] = useState<string | null>(null);
  const live = conversation.status === 'live';

  return (
    <article className="page--narrow" style={personaStyle(persona)}>
      {ended && <EndedBanner conversation={conversation} persona={persona} ended={ended} />}
      <TitleEditor conversation={conversation} onSaved={onChanged} onError={setTitleError} />
      {titleError && <ErrorNote code={titleError} />}
      <p className="transcript-meta">
        <span className="monogram monogram--small" aria-hidden="true">
          {persona.name.charAt(0)}
        </span>
        With {persona.name}, an AI persona · {formatWhen(conversation.createdAt, Date.now())} · {pluralize(conversation.messages.length, 'message')}
        {live && <span className="chip chip--live">Live</span>}
      </p>

      {conversation.isOwner && live && (
        <Link className="button button--primary button--small" to={paths.live(conversation.id)}>
          Rejoin call
        </Link>
      )}
      {conversation.isOwner ? (
        <OwnerTools conversation={conversation} onChanged={onChanged} onDeleted={() => navigate(paths.conversations, { replace: true })} />
      ) : (
        <p className="notice">
          Someone shared this conversation with you. You can read it, but not change it. <Link to={paths.home}>Start your own</Link>.
        </p>
      )}

      <TranscriptList lines={conversation.messages} personaName={persona.name} className="script--page" />
    </article>
  );
}

export function TranscriptPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  // Read once: the banner belongs to the moment the call ended, not to this page for good.
  const [ended] = useState(() => readEndedState(location.state));
  useEffect(() => {
    // Cleared from history so that a reload or the Back button does not bring the banner back.
    if (ended) navigate(location.pathname, { replace: true, state: null });
    // Runs once on arrival; later changes of location are not this effect's business.
  }, []);
  const { state, reload, setData } = useLoad(() => api.getConversation(id), id);
  const agentsLoad = useLoad(() => api.listAgents(), 'agents');
  const agents = agentsLoad.state.status === 'ready' ? agentsLoad.state.data : builtInAgents();
  useTitle(state.status === 'ready' ? state.data.title : 'Conversation');

  if (state.status === 'loading') return <LoadingNote label="Opening the conversation…" />;
  if (state.status === 'error') {
    if (state.code === 'not_shared') return <Navigate to={paths.unshared(id)} replace />;
    return <ErrorNote code={state.code} onRetry={reload} />;
  }
  return <TranscriptView conversation={state.data} agents={agents} ended={ended} onChanged={setData} />;
}
