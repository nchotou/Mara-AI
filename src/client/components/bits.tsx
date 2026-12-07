import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { BrainStatus } from '../../shared/types.ts';
import { errorCopy } from '../lib/format.ts';
import { Icon } from './Icon.tsx';

/** Small pieces shared by several pages. */

interface LoadingNoteProps {
  label: string;
}

export function LoadingNote({ label }: LoadingNoteProps) {
  return (
    <p className="loading-note" role="status">
      <span className="pulse-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {label}
    </p>
  );
}

interface ErrorNoteProps {
  code: string;
  onRetry?: () => void;
}

export function ErrorNote({ code, onRetry }: ErrorNoteProps) {
  return (
    <div className="notice notice--problem" role="alert">
      <Icon name="alert" />
      <p>{errorCopy(code)}</p>
      {onRetry && (
        <button className="button button--quiet" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

interface BrainChipProps {
  brain: BrainStatus;
}

/** Says which brain is answering, so nobody mistakes demo mode for the real thing. */
export function BrainChip({ brain }: BrainChipProps) {
  const live = brain.provider === 'claude';
  return (
    <span className={`chip ${live ? 'chip--live' : 'chip--demo'}`} title={brain.note}>
      <span className="chip__dot" aria-hidden="true" />
      {live ? `Claude · ${brain.model ?? 'model'}` : 'Demo mode · scripted replies'}
    </span>
  );
}

interface LevelMeterProps {
  /** Loudness from 0 to 1. */
  level: number;
  bars?: number;
}

export function LevelMeter({ level, bars = 12 }: LevelMeterProps) {
  const lit = Math.round(Math.min(1, Math.max(0, level)) * bars);
  return (
    <div className="meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
      {Array.from({ length: bars }, (_, index) => (
        <i key={index} className={index < lit ? 'is-lit' : undefined} />
      ))}
    </div>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, hint, disabled }: SwitchProps) {
  return (
    <label className={`switch ${disabled ? 'is-disabled' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch__track" aria-hidden="true" />
      <span className="switch__text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

interface EmptyStateProps {
  title: string;
  children: ReactNode;
  actionLabel: string;
  actionTo: string;
}

export function EmptyState({ title, children, actionLabel, actionTo }: EmptyStateProps) {
  return (
    <div className="empty">
      <h2 className="display display--small">{title}</h2>
      <p>{children}</p>
      <Link className="button button--primary" to={actionTo}>
        {actionLabel}
        <Icon name="arrow" size={18} />
      </Link>
    </div>
  );
}
