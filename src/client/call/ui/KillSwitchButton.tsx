import { useEffect } from 'react';
import { Icon } from '../../components/Icon.tsx';

interface KillSwitchButtonProps {
  active: boolean;
  onTrigger: () => void;
  onReset: () => void;
}

export function KillSwitchButton({ active, onTrigger, onReset }: KillSwitchButtonProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!active) onTrigger();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, onTrigger]);

  if (active) {
    return (
      <button
        type="button"
        className="kill-btn is-active"
        title="Kill Switch active — click to resume agent actions"
        onClick={onReset}
      >
        <Icon name="alert" size={14} />
        Halted · Resume
      </button>
    );
  }

  return (
    <button
      type="button"
      className="kill-btn"
      title="Emergency Kill Switch (Ctrl+Shift+K)"
      onClick={onTrigger}
    >
      <Icon name="stop" size={14} />
      Kill Switch
    </button>
  );
}
