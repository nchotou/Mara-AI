import type { CSSProperties, RefObject } from 'react';
import { Icon } from '../../components/Icon.tsx';
import type { IconName } from '../../components/Icon.tsx';

interface DockButtonProps {
  icon: IconName;
  /** What the control is. For an on/off control this never changes; `pressed` carries the state. */
  label: string;
  /** Tooltip saying what a click will do. */
  hint: string;
  onClick: () => void;
  /** For on/off controls: whether the thing is currently on. */
  pressed?: boolean;
  tone?: 'plain' | 'off' | 'danger';
  /** For a control that opens a panel. */
  expanded?: boolean;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}

function DockButton({ icon, label, hint, onClick, pressed, tone = 'plain', expanded, buttonRef }: DockButtonProps) {
  return (
    <button ref={buttonRef} className={`dock__button dock__button--${tone}`} type="button" onClick={onClick} aria-label={label} title={hint} aria-pressed={pressed} aria-expanded={expanded}>
      <Icon name={icon} size={22} />
    </button>
  );
}

interface ControlDockProps {
  micMuted: boolean;
  cameraOn: boolean;
  captionsOn: boolean;
  panelOpen: boolean;
  canInterrupt: boolean;
  /** Microphone loudness, shown as a glow so the caller can see they are heard. */
  level: number;
  /** The transcript button, so focus can return to it when the panel closes. */
  panelToggleRef: RefObject<HTMLButtonElement | null>;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleCaptions: () => void;
  onTogglePanel: () => void;
  onInterrupt: () => void;
  onEnd: () => void;
}

export function ControlDock(props: ControlDockProps) {
  const glow = props.micMuted ? 0 : Math.min(1, props.level * 1.4);
  return (
    <div className="dock" role="group" aria-label="Call controls">
      <span className="dock__mic" style={{ '--level': glow.toFixed(2) } as CSSProperties}>
        <DockButton
          icon={props.micMuted ? 'micOff' : 'mic'}
          label="Microphone"
          hint={props.micMuted ? 'Unmute microphone (M)' : 'Mute microphone (M)'}
          pressed={!props.micMuted}
          tone={props.micMuted ? 'off' : 'plain'}
          onClick={props.onToggleMic}
        />
      </span>
      <DockButton
        icon={props.cameraOn ? 'camera' : 'cameraOff'}
        label="Camera"
        hint={props.cameraOn ? 'Turn camera off' : 'Turn camera on'}
        pressed={props.cameraOn}
        tone={props.cameraOn ? 'plain' : 'off'}
        onClick={props.onToggleCamera}
      />
      <DockButton
        icon="captions"
        label="Captions"
        hint={props.captionsOn ? 'Hide captions' : 'Show captions'}
        pressed={props.captionsOn}
        tone={props.captionsOn ? 'plain' : 'off'}
        onClick={props.onToggleCaptions}
      />
      <DockButton
        icon="transcript"
        label="Transcript and typing"
        hint={props.panelOpen ? 'Hide transcript' : 'Show transcript and type'}
        expanded={props.panelOpen}
        buttonRef={props.panelToggleRef}
        onClick={props.onTogglePanel}
      />
      {/* Always present, so keyboard focus is not lost when a reply ends; it only acts while there is one to stop. */}
      <button
        className="dock__interrupt"
        type="button"
        // Named here as well as in the text, because a narrow screen shows the icon alone.
        aria-label="Interrupt"
        title="Stop the reply (Esc)"
        aria-disabled={!props.canInterrupt}
        onClick={() => props.canInterrupt && props.onInterrupt()}
      >
        <Icon name="stop" size={18} />
        <span className="dock__interrupt-label">Interrupt</span>
      </button>
      <span className="dock__gap" aria-hidden="true" />
      <DockButton icon="hangUp" label="End call" hint="End call" tone="danger" onClick={props.onEnd} />
    </div>
  );
}
