import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { errorCopy } from '../../lib/format.ts';
import type { MediaProblem } from '../devices.ts';
import { mediaProblemCopy } from '../devices.ts';
import { isEndingSoon } from '../state.ts';
import type { CallState } from '../state.ts';

interface CallNoticesProps {
  state: CallState;
  personaName: string;
  micProblem: MediaProblem | null;
  cameraProblem: MediaProblem | null;
  onKeepGoing: () => void;
  onOpenTyping: () => void;
}

interface NoticeAction {
  label: string;
  run: () => void;
}

interface NoticeItem {
  key: string;
  tone: 'info' | 'problem';
  body: ReactNode;
  action?: NoticeAction;
}

const MAX_SHOWN = 3;

function voiceNotice(state: CallState, personaName: string, micProblem: MediaProblem | null, typeInstead: NoticeAction): NoticeItem | null {
  if (state.voiceInput === 'unsupported') {
    return { key: 'voice', tone: 'info', body: `This browser can’t turn speech into text. Type to ${personaName} instead; Chrome and Edge support voice.`, action: typeInstead };
  }
  if (state.voiceInput === 'blocked') {
    const reason = mediaProblemCopy(micProblem ?? 'blocked', 'microphone');
    return { key: 'voice', tone: 'problem', body: `${reason} You can type in the meantime.`, action: typeInstead };
  }
  if (state.voiceInput === 'network') {
    return { key: 'voice', tone: 'problem', body: 'Your browser’s speech service stopped responding. Type instead, or rejoin the call to try voice again.', action: typeInstead };
  }
  // Speech recognition can work while the level meter's own microphone stream does not.
  if (micProblem && !state.micMuted) return { key: 'voice', tone: 'problem', body: mediaProblemCopy(micProblem, 'microphone') };
  return null;
}

function reminders(props: CallNoticesProps, typeInstead: NoticeAction): Array<NoticeItem | null> {
  const { state } = props;
  return [
    // The wording stays fixed: a countdown here would be read out afresh every second. The clock above shows it.
    isEndingSoon(state) ? { key: 'ending', tone: 'info', body: 'This session is about to end.', action: { label: 'Keep going', run: props.onKeepGoing } } : null,
    state.hearing === 'silent'
      ? { key: 'silent', tone: 'info', body: 'We can’t hear you. Check your microphone isn’t muted on your device, or type instead.', action: typeInstead }
      : null,
    state.voiceAudible
      ? null
      : { key: 'voice-out', tone: 'info', body: 'This browser isn’t reading replies aloud. Follow along in the captions or the transcript.', action: { label: 'Open transcript', run: props.onOpenTyping } },
  ];
}

/** Problems come before reminders, so when space runs out it is never a failure that goes unshown. */
function collectNotices(props: CallNoticesProps): NoticeItem[] {
  const { state, personaName, micProblem, cameraProblem } = props;
  const typeInstead: NoticeAction = { label: 'Type instead', run: props.onOpenTyping };
  const items: Array<NoticeItem | null> = [
    state.online ? null : { key: 'offline', tone: 'problem', body: 'Connection lost. Tandem will carry on when you’re back online.' },
    state.error ? { key: 'error', tone: 'problem', body: errorCopy(state.error) } : null,
    voiceNotice(state, personaName, micProblem, typeInstead),
    state.cameraOn && cameraProblem ? { key: 'camera', tone: 'problem', body: mediaProblemCopy(cameraProblem, 'camera') } : null,
    ...reminders(props, typeInstead),
  ];
  const present = items.filter((item): item is NoticeItem => item !== null);
  const problems = present.filter((item) => item.tone === 'problem');
  const others = present.filter((item) => item.tone !== 'problem');
  return [...problems, ...others].slice(0, MAX_SHOWN);
}

export function CallNotices(props: CallNoticesProps) {
  const notices = collectNotices(props);
  return (
    <div className="call-notices" role="status" aria-live="polite">
      {notices.map((notice) => (
        <div key={notice.key} className={`toast toast--${notice.tone}`}>
          <Icon name={notice.key === 'ending' ? 'clock' : 'alert'} size={18} />
          <p>{notice.body}</p>
          {notice.action && (
            <button className="toast__action" type="button" onClick={notice.action.run}>
              {notice.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
