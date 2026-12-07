import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { getPersona } from '../../shared/personas.ts';
import type { ConversationDetail, ServerStatus } from '../../shared/types.ts';
import { CallScreen } from '../call/ui/CallScreen.tsx';
import { AvatarFace } from '../components/AvatarFace.tsx';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { api } from '../lib/client.ts';
import { paths } from '../lib/routes.ts';

interface CallData {
  conversation: ConversationDetail;
  status: ServerStatus;
}

async function loadCall(id: string): Promise<CallData> {
  const [conversation, status] = await Promise.all([api.getConversation(id), api.status()]);
  return { conversation, status };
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
  onJoin: () => void;
}

/** Shown when the call page is opened cold (a reload, a bookmark), before any sound or microphone use. */
function JoinGate({ conversation, onJoin }: JoinGateProps) {
  const persona = getPersona(conversation.personaId);
  return (
    <div className="call call--waiting" style={personaStyle(persona)}>
      <div className="gate">
        <div className="gate__portrait">
          <AvatarFace persona={persona} />
        </div>
        <h1 className="display display--small">Rejoin your call with {persona.name}?</h1>
        <p>Tandem will use your microphone and play {persona.name}’s voice.</p>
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
  useTitle(state.status === 'ready' ? `Talking with ${getPersona(state.data.conversation.personaId).name}` : 'Call');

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

  const { conversation, status } = state.data;
  // Only the owner can be on the call, and only while it is still open.
  if (!conversation.isOwner || conversation.status !== 'live') return <Navigate to={paths.conversation(id)} replace />;
  if (!joined) return <JoinGate conversation={conversation} onJoin={() => setJoined(true)} />;
  return <CallScreen key={conversation.id} conversation={conversation} status={status} />;
}
