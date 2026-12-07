import type { Role } from '../../shared/types.ts';

export interface TranscriptLine {
  id: string;
  /** Identity that outlives the line being stored, when `id` does not. */
  stableKey?: string;
  role: Role;
  text: string;
  interrupted: boolean;
  pending?: boolean;
}

interface TranscriptListProps {
  lines: readonly TranscriptLine[];
  personaName: string;
  className?: string;
}

const keyOf = (line: TranscriptLine): string => line.stableKey ?? line.id;
const speakerOf = (line: TranscriptLine, personaName: string): string => (line.role === 'assistant' ? personaName : 'You');

/** A conversation set out like a script: who spoke, then what they said. */
export function TranscriptList({ lines, personaName, className }: TranscriptListProps) {
  return (
    <ol className={`script ${className ?? ''}`} aria-label="Transcript">
      {lines.map((line) => (
        <li key={keyOf(line)} className={`script__line script__line--${line.role} ${line.pending ? 'is-pending' : ''}`}>
          <span className="script__who">{speakerOf(line, personaName)}</span>
          <p className="script__text">
            {line.text}
            {line.interrupted && (
              <>
                {' — '}
                <span className="script__cut">cut off</span>
              </>
            )}
          </p>
        </li>
      ))}
    </ol>
  );
}

interface TranscriptAnnouncerProps {
  lines: readonly TranscriptLine[];
  personaName: string;
  /** Read the persona's lines out as well: for when the browser has no voice for them. */
  includeReplies: boolean;
}

/**
 * Tells assistive tech about the newest line once it is complete. A line still
 * arriving is left out, so a reply is never read out word by word, and so are
 * the persona's lines while their own voice is saying them.
 */
export function TranscriptAnnouncer({ lines, personaName, includeReplies }: TranscriptAnnouncerProps) {
  const latest = lines.findLast((line) => !line.pending && (includeReplies || line.role === 'user'));
  return (
    <div className="visually-hidden" role="log" aria-live="polite" aria-relevant="additions" aria-label="Latest line of the conversation">
      {latest && (
        <p key={keyOf(latest)}>
          {speakerOf(latest, personaName)}: {latest.text}
          {latest.interrupted ? ' (cut off)' : ''}
        </p>
      )}
    </div>
  );
}
