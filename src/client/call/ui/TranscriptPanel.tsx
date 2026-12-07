import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { BrainStatus } from '../../../shared/types.ts';
import { LIMITS } from '../../../shared/types.ts';
import { BrainChip } from '../../components/bits.tsx';
import { Icon } from '../../components/Icon.tsx';
import { TranscriptList } from '../../components/TranscriptList.tsx';
import type { TranscriptEntry } from '../state.ts';

/** Closer to the bottom than this counts as following the conversation. */
const FOLLOW_WITHIN_PX = 48;

interface ComposerProps {
  personaName: string;
  disabled: boolean;
  /** Goes up each time the caller asks to type; the cursor is put in the box when it does. */
  focusRequests: number;
  onSend: (text: string) => void;
}

/** Typing works alongside talking, and is the only way in when voice input is unavailable. */
export function Composer({ personaName, disabled, focusRequests, onSend }: ComposerProps) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusRequests > 0) inputRef.current?.focus();
  }, [focusRequests]);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
    // Sending empties the box and so disables the button; focus goes back to where the next line is typed.
    inputRef.current?.focus();
  };

  return (
    <form className="composer" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="composer-input">
        Type to {personaName}
      </label>
      <input
        id="composer-input"
        ref={inputRef}
        type="text"
        autoComplete="off"
        placeholder={`Type to ${personaName}…`}
        value={draft}
        maxLength={LIMITS.turnTextMax}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button className="composer__send" type="submit" aria-label="Send" disabled={disabled || !draft.trim()}>
        <Icon name="send" size={18} />
      </button>
    </form>
  );
}

interface TranscriptPanelProps {
  personaName: string;
  entries: readonly TranscriptEntry[];
  brain: BrainStatus;
  ended: boolean;
  focusRequests: number;
  onSend: (text: string) => void;
  onClose: () => void;
}

export function TranscriptPanel({ personaName, entries, brain, ended, focusRequests, onSend, onClose }: TranscriptPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** False once the reader has scrolled up, so new words stop pulling them back down. */
  const following = useRef(true);
  const lastText = entries.at(-1)?.text ?? '';

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller && following.current) scroller.scrollTop = scroller.scrollHeight;
  }, [entries.length, lastText]);

  const noteScroll = (): void => {
    const scroller = scrollRef.current;
    if (scroller) following.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= FOLLOW_WITHIN_PX;
  };

  return (
    <aside className="panel" aria-label="Transcript and typing">
      <header className="panel__head">
        <h2>Transcript</h2>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Hide transcript">
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="panel__brain">
        <BrainChip brain={brain} />
      </div>
      <div className="panel__scroll" ref={scrollRef} tabIndex={0} role="region" aria-label="Conversation so far" onScroll={noteScroll}>
        <TranscriptList lines={entries} personaName={personaName} />
      </div>
      <Composer personaName={personaName} disabled={ended} focusRequests={focusRequests} onSend={onSend} />
    </aside>
  );
}
