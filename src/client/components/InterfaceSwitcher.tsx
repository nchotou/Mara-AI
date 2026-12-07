import type { InterfaceMode } from '../../shared/types.ts';

export const INTERFACE_MODES: ReadonlyArray<{ id: InterfaceMode; label: string; hint: string }> = [
  { id: 'video_call', label: 'Video Call', hint: 'Full face-to-face call' },
  { id: 'ambient_hud', label: 'Ambient HUD', hint: 'Compact floating assistant' },
  { id: 'command_center', label: 'Command Center', hint: 'Multi-agent + memory + skills' },
  { id: 'guided_wizard', label: 'Guided', hint: 'Simple non-technical view' },
];

interface InterfaceSwitcherProps {
  mode: InterfaceMode;
  onChange: (mode: InterfaceMode) => void;
  compact?: boolean;
}

export function InterfaceSwitcher({ mode, onChange, compact = false }: InterfaceSwitcherProps) {
  return (
    <div className={`mode-switcher ${compact ? 'mode-switcher--compact' : ''}`} role="radiogroup" aria-label="Interface mode">
      {INTERFACE_MODES.map((item) => {
        const active = item.id === mode;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={item.hint}
            className={`mode-switcher__btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
