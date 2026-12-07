import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { LIMITS } from '../../../shared/types.ts';
import type { ConversationDetail } from '../../../shared/types.ts';
import { ErrorNote, Switch } from '../../components/bits.tsx';
import { Icon } from '../../components/Icon.tsx';
import { ApiError } from '../../lib/api.ts';
import { api } from '../../lib/client.ts';
import { shareUrl } from '../../lib/routes.ts';

interface TitleEditorProps {
  conversation: ConversationDetail;
  onSaved: (conversation: ConversationDetail) => void;
  /** Called with null when a new attempt starts, so an old failure stops showing. */
  onError: (code: string | null) => void;
}

const codeOf = (error: unknown): string => (error instanceof ApiError ? error.code : 'server_error');

/**
 * Runs `whenClosed` once `open` has gone from true to false. Used to put focus
 * back on the control that opened something, after that something has gone.
 */
function useAfterClosing(open: boolean, whenClosed: () => void): void {
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) whenClosed();
    wasOpen.current = open;
    // `whenClosed` is recreated on every render; only the change in `open` matters.
  }, [open]);
}

/** The title, with an inline rename for the owner. */
export function TitleEditor({ conversation, onSaved, onError }: TitleEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(conversation.title);
  const [saving, setSaving] = useState(false);
  const renameRef = useRef<HTMLButtonElement>(null);
  useAfterClosing(editing, () => renameRef.current?.focus());

  const startEditing = (): void => {
    // Start from the title as it stands, not from an edit that was abandoned earlier.
    setDraft(conversation.title);
    setEditing(true);
  };

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    onError(null);
    const title = draft.trim();
    if (!title || title === conversation.title) return setEditing(false);
    setSaving(true);
    try {
      onSaved(await api.updateConversation(conversation.id, { title }));
      setEditing(false);
    } catch (error) {
      onError(codeOf(error));
    } finally {
      setSaving(false);
    }
  };

  const cancelOnEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') setEditing(false);
  };

  if (!editing) {
    return (
      <div className="title-row">
        <h1 className="display display--medium">{conversation.title}</h1>
        {conversation.isOwner && (
          <button ref={renameRef} className="icon-button" type="button" aria-label="Rename conversation" onClick={startEditing}>
            <Icon name="pencil" size={18} />
          </button>
        )}
      </div>
    );
  }
  return (
    <form className="title-row" onSubmit={(event) => void save(event)} onKeyDown={cancelOnEscape}>
      <label className="visually-hidden" htmlFor="title-input">
        Conversation title
      </label>
      <input id="title-input" className="title-input" value={draft} maxLength={LIMITS.titleMax} autoFocus onChange={(event) => setDraft(event.target.value)} />
      <button className="button button--primary button--small" type="submit" disabled={saving}>
        Save
      </button>
      <button className="button button--quiet button--small" type="button" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </form>
  );
}

type CopyState = 'idle' | 'copied' | 'failed';

const COPY_NOTE: Readonly<Record<CopyState, string>> = {
  idle: '',
  copied: 'Link copied.',
  failed: 'Couldn’t copy the link. Select it and copy it by hand.',
};

interface ShareLinkProps {
  link: string;
}

function ShareLink({ link }: ShareLinkProps) {
  const [copyState, setCopyState] = useState<CopyState>('idle');

  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyState('copied');
    } catch {
      // Clipboard access can be refused; the link is on screen to copy by hand, and the note says so.
      setCopyState('failed');
    }
  };

  return (
    <div className="share-link">
      <label className="visually-hidden" htmlFor="share-link">
        Link to this conversation
      </label>
      <input id="share-link" readOnly value={link} onFocus={(event) => event.target.select()} />
      <button className="button button--quiet button--small" type="button" onClick={() => void copyLink()}>
        <Icon name={copyState === 'copied' ? 'check' : 'link'} size={16} />
        {copyState === 'copied' ? 'Copied' : 'Copy link'}
      </button>
      <p className={`share-link__note ${copyState === 'failed' ? 'share-link__note--problem' : 'visually-hidden'}`} role="status">
        {COPY_NOTE[copyState]}
      </p>
    </div>
  );
}

interface DeleteControlProps {
  deleting: boolean;
  onDelete: () => void;
}

/** Delete, behind a second question. Focus moves into the question and back out of it. */
function DeleteControl({ deleting, onDelete }: DeleteControlProps) {
  const [confirming, setConfirming] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  useAfterClosing(confirming, () => deleteRef.current?.focus());

  useEffect(() => {
    // Landing on the safe answer also makes a screen reader read the question out.
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button ref={deleteRef} className="button button--quiet button--small" type="button" onClick={() => setConfirming(true)}>
        <Icon name="trash" size={16} />
        Delete
      </button>
    );
  }
  const cancelOnEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !deleting) setConfirming(false);
  };
  return (
    <div className="confirm" role="alertdialog" aria-labelledby="delete-question" onKeyDown={cancelOnEscape}>
      <p id="delete-question">Delete this conversation for good? This cannot be undone.</p>
      {/* Marked busy rather than disabled while the request runs: a disabled button would drop keyboard focus. */}
      <button className="button button--danger button--small" type="button" aria-disabled={deleting} onClick={() => !deleting && onDelete()}>
        {deleting ? 'Deleting…' : 'Delete forever'}
      </button>
      <button ref={keepRef} className="button button--quiet button--small" type="button" aria-disabled={deleting} onClick={() => !deleting && setConfirming(false)}>
        Keep it
      </button>
    </div>
  );
}

interface OwnerToolsProps {
  conversation: ConversationDetail;
  onChanged: (conversation: ConversationDetail) => void;
  onDeleted: () => void;
}

/** Sharing and deleting, which only the owner may do. */
export function OwnerTools({ conversation, onChanged, onDeleted }: OwnerToolsProps) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const sharing = useRef(false);
  const link = shareUrl(window.location.origin, conversation.id);

  const setShared = async (shared: boolean): Promise<void> => {
    // One change at a time: two answers arriving out of order could leave the switch showing the wrong one.
    if (sharing.current) return;
    sharing.current = true;
    setError(null);
    try {
      onChanged(await api.updateConversation(conversation.id, { shared }));
    } catch (failure) {
      setError(codeOf(failure));
    } finally {
      sharing.current = false;
    }
  };

  const remove = async (): Promise<void> => {
    setError(null);
    setDeleting(true);
    try {
      await api.deleteConversation(conversation.id);
      onDeleted();
    } catch (failure) {
      setError(codeOf(failure));
      setDeleting(false);
    }
  };

  return (
    <section className="owner-tools" aria-label="Sharing and deleting">
      <Switch
        checked={conversation.shared}
        onChange={(shared) => void setShared(shared)}
        label="Share with a link"
        hint={conversation.shared ? 'Anyone with the link can read this conversation.' : 'Only this browser can open it.'}
      />
      {conversation.shared && <ShareLink link={link} />}
      <DeleteControl deleting={deleting} onDelete={() => void remove()} />
      {error && <ErrorNote code={error} />}
    </section>
  );
}
