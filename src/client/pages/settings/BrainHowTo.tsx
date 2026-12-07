import { BRAIN_OPTIONS } from '../../lib/brain.ts';

interface BrainHowToProps {
  /** A brain is already connected, so the steps are tucked away until asked for. */
  collapsed: boolean;
}

function Steps() {
  return (
    <>
      <p>
        Settings go in a <code>.env</code> file next to <code>package.json</code> on the machine running Tandem. Restart the server after changing
        them.
      </p>
      <ul>
        {BRAIN_OPTIONS.map((option) => (
          <li key={option.mode}>
            <strong>{option.name}</strong>: <code>TANDEM_BRAIN={option.mode}</code>. {option.needs}
          </li>
        ))}
      </ul>
      <p>
        The model is set with <code>TANDEM_MODEL</code>, camera frames with <code>TANDEM_VISION</code>, and reasoning effort with{' '}
        <code>TANDEM_REASONING_EFFORT</code>; the README says what each brain does by default. Keys stay in that file and are never shown here.
      </p>
    </>
  );
}

/** How to point the server at Claude, ChatGPT, Cursor, Antigravity or an OmniRoute gateway. */
export function BrainHowTo({ collapsed }: BrainHowToProps) {
  if (!collapsed) {
    return (
      <div className="howto">
        <p>To have real conversations, connect the Tandem server to a model:</p>
        <Steps />
      </div>
    );
  }
  return (
    <details className="howto">
      <summary>Connect a different brain</summary>
      <Steps />
    </details>
  );
}
