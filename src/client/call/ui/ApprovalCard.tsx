import { useState } from 'react';
import type { ToolExecutionRecord } from '../../../shared/types.ts';
import { Icon } from '../../components/Icon.tsx';

interface ApprovalCardProps {
  execution: ToolExecutionRecord;
  busy?: boolean;
  onApprove: (id: string, confirmCode?: string) => void;
  onDeny: (id: string) => void;
}

export function ApprovalCard({ execution, busy = false, onApprove, onDeny }: ApprovalCardProps) {
  const [confirmCode, setConfirmCode] = useState('');
  const needsCode = execution.tier === 3;
  const codeReady = !needsCode || confirmCode.trim().toUpperCase() === 'CONFIRM';

  return (
    <section className="approval-card" role="alertdialog" aria-label="Action confirmation required">
      <div className="approval-card__head">
        <span className={`chip approval-tier approval-tier--${execution.tier}`}>Tier {execution.tier} Approval Required</span>
        <span className="chip">{execution.requestedByChannel}</span>
      </div>
      <p className="approval-card__summary">{execution.summary}</p>
      <p className="approval-card__note">
        {needsCode
          ? 'Critical financial or regulated action. Type CONFIRM below and approve out-of-band to execute.'
          : 'External or state-changing action. Review the summary above before approving.'}
      </p>
      {needsCode && (
        <input
          className="approval-card__input"
          type="text"
          value={confirmCode}
          onChange={(e) => setConfirmCode(e.target.value)}
          placeholder='Type "CONFIRM" to unlock Tier 3'
          aria-label="Tier 3 confirmation code"
        />
      )}
      <div className="approval-card__actions">
        <button
          type="button"
          className="button button--primary button--small"
          disabled={busy || !codeReady}
          onClick={() => onApprove(execution.id, needsCode ? confirmCode : undefined)}
        >
          <Icon name="check" size={14} />
          Approve
        </button>
        <button type="button" className="button button--quiet button--small" disabled={busy} onClick={() => onDeny(execution.id)}>
          <Icon name="close" size={14} />
          Deny
        </button>
      </div>
    </section>
  );
}
