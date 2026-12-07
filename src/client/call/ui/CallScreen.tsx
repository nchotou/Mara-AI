import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useNavigate } from 'react-router';
import { agentToPersona, builtInAgents } from '../../../shared/personas.ts';
import type { AgentProfile, ConversationDetail, ServerStatus, ToolExecutionRecord } from '../../../shared/types.ts';
import type { AvatarMood } from '../../components/AvatarFace.tsx';
import { AvatarRenderer } from '../../components/AvatarRenderer.tsx';
import { LoadingNote } from '../../components/bits.tsx';
import { Icon } from '../../components/Icon.tsx';
import { InterfaceSwitcher } from '../../components/InterfaceSwitcher.tsx';
import { personaStyle } from '../../components/personaStyle.ts';
import { Logo } from '../../components/Shell.tsx';
import { TranscriptAnnouncer } from '../../components/TranscriptList.tsx';
import { VideoPreview } from '../../components/VideoPreview.tsx';
import { useCallEngine } from '../../hooks/useCallEngine.ts';
import { useMedia } from '../../hooks/useMedia.ts';
import { usePrefs } from '../../hooks/usePrefs.ts';
import { api } from '../../lib/client.ts';
import { formatDuration } from '../../lib/format.ts';
import { paths } from '../../lib/routes.ts';
import type { CallEngine } from '../engine.ts';
import { remainingMs, isReplying } from '../state.ts';
import type { CallPhase, CallState, EndReason } from '../state.ts';
import { AmbientHudView } from './AmbientHudView.tsx';
import { ApprovalCard } from './ApprovalCard.tsx';
import { CallNotices } from './CallNotices.tsx';
import { CommandCenterView } from './CommandCenterView.tsx';
import { ControlDock } from './ControlDock.tsx';
import { GuidedCallView } from './GuidedCallView.tsx';
import { KillSwitchButton } from './KillSwitchButton.tsx';
import { TranscriptPanel } from './TranscriptPanel.tsx';

interface CallScreenProps {
  conversation: ConversationDetail;
  status: ServerStatus;
  agent: AgentProfile;
  agents?: readonly AgentProfile[];
}

/** What the transcript page is told about the call that just finished. */
export interface CallEndedState {
  justEnded: true;
  /** False when the server could not be told, so the call may still show as live. */
  confirmed: boolean;
  timedOut: boolean;
}

const PHASE_LABEL: Readonly<Record<CallPhase, string>> = {
  connecting: 'Connecting',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  ended: 'Call ended',
};

const MOOD: Readonly<Record<CallPhase, AvatarMood>> = {
  connecting: 'idle',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  ended: 'idle',
};

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Esc stops the reply and M mutes or unmutes, except while typing in a field. */
function useCallShortcuts(engine: CallEngine | null): void {
  useEffect(() => {
    if (!engine) return;
    const onKey = (event: KeyboardEvent): void => {
      // A held key repeats; one press is one action.
      if (event.repeat || isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') engine.interrupt();
      if (event.key.toLowerCase() === 'm') engine.setMicMuted(!engine.getState().micMuted);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine]);
}

/**
 * Ends the call and moves on to its transcript, once, however it ended.
 * Returns the hang-up action.
 */
function useCallExit(engine: CallEngine | null, state: CallState | null, conversationId: string): () => void {
  const navigate = useNavigate();
  const left = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const leave = useCallback(
    (reason: EndReason): void => {
      if (!engine) return;
      // Asking again is safe: the engine gives every caller the answer the first hang-up got.
      void engine.end(reason).then((confirmed) => {
        // Someone who has already gone elsewhere is not pulled back to the transcript.
        if (left.current || !mounted.current) return;
        left.current = true;
        const ended: CallEndedState = { justEnded: true, confirmed, timedOut: reason === 'timeout' };
        navigate(paths.conversation(conversationId), { replace: true, state: ended });
      });
    },
    [engine, conversationId, navigate],
  );

  // A session that runs out ends inside the engine; follow it to the transcript.
  const timedOut = state?.phase === 'ended' && state.endReason === 'timeout';
  useEffect(() => {
    if (timedOut) leave('timeout');
  }, [timedOut, leave]);

  return useCallback(() => leave('hangup'), [leave]);
}

interface PanelControls {
  open: boolean;
  /** Goes up each time the caller asks to type, so the cursor can be put in the box. */
  typingRequests: number;
  toggleRef: RefObject<HTMLButtonElement | null>;
  toggle: () => void;
  openForTyping: () => void;
  close: () => void;
}

function useTranscriptPanel(mustType: boolean): PanelControls {
  const [open, setOpen] = useState(false);
  const [typingRequests, setTypingRequests] = useState(0);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const openForTyping = useCallback((): void => {
    setOpen(true);
    setTypingRequests((count) => count + 1);
  }, []);
  // Voice input that cannot work leaves typing as the only way to talk, so show it.
  useEffect(() => {
    if (mustType) openForTyping();
  }, [mustType, openForTyping]);

  const close = (): void => {
    setOpen(false);
    // The close button is about to disappear; hand focus to the control that brings the panel back.
    toggleRef.current?.focus();
  };
  return { open, typingRequests, toggleRef, toggle: () => setOpen((value) => !value), openForTyping, close };
}

interface CaptionsProps {
  state: CallState;
  personaName: string;
}

/** Subtitles: the persona's current sentence, or the caller's words as they are heard. */
function Captions({ state, personaName }: CaptionsProps) {
  if (state.interim) {
    return (
      <p className="captions captions--you" aria-hidden="true">
        <span className="captions__who">You</span>
        {state.interim}
      </p>
    );
  }
  if (!state.caption) return <p className="captions" aria-hidden="true" />;
  return (
    <p className="captions" aria-hidden="true">
      <span className="captions__who">{personaName}</span>
      {state.caption}
    </p>
  );
}

interface CallHeaderProps {
  personaName: string;
  state: CallState;
  switcher: ReactNode;
  killSwitch: ReactNode;
}

function CallHeader({ personaName, state, switcher, killSwitch }: CallHeaderProps) {
  return (
    <header className="call__top">
      <span className="call__brand">
        <Logo size={24} />
        <span className="visually-hidden">Tandem</span>
      </span>
      <div className="nameplate">
        <h1>{personaName}</h1>
        <span className="ai-tag" title={`${personaName} is an AI persona, not a person`}>
          AI
        </span>
        <span className={`phase phase--${state.phase}`}>
          <span className="phase__dot" aria-hidden="true" />
          {PHASE_LABEL[state.phase]}
        </span>
      </div>
      {switcher}
      {killSwitch}
      <p className="call__clock" title="Time left in this session">
        <Icon name="clock" size={16} />
        <span className="visually-hidden">Time left: </span>
        {formatDuration(remainingMs(state))}
      </p>
      {/* Says what a keyboard shortcut just did, which nothing on screen with focus would. */}
      <p className="visually-hidden" role="status">
        {state.phase === 'ended' ? 'Call ended' : state.micMuted ? 'Microphone muted' : 'Microphone on'}
      </p>
    </header>
  );
}

export function CallScreen({ conversation, status, agent, agents = builtInAgents() }: CallScreenProps) {
  const persona = agentToPersona(agent);
  const [prefs, updatePrefs] = usePrefs();
  const [executions, setExecutions] = useState<ToolExecutionRecord[]>([]);
  const [killSwitchActive, setKillSwitchActive] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const upsertExecution = useCallback((execution: ToolExecutionRecord): void => {
    setExecutions((prev) => [execution, ...prev.filter((item) => item.id !== execution.id)]);
  }, []);

  const refreshTools = useCallback(async (): Promise<void> => {
    try {
      const [toolInfo, execs] = await Promise.all([api.listTools(), api.listToolExecutions()]);
      setKillSwitchActive(toolInfo.killSwitch.active);
      setExecutions(execs);
    } catch {
      // Offline resilient.
    }
  }, []);

  useEffect(() => {
    void refreshTools();
  }, [refreshTools]);

  const { engine, state } = useCallEngine({
    conversation,
    persona,
    sessionMinutes: status.sessionMinutes,
    micMuted: false,
    cameraOn: prefs.cameraOn,
    voiceInterrupt: prefs.voiceInterrupt,
    sendFrames: status.brain.sees,
    onToolEvent: upsertExecution,
    videoRef,
  });
  const media = useMedia({
    mic: state !== null && !state.micMuted && state.phase !== 'ended',
    camera: (state?.cameraOn ?? prefs.cameraOn) && state?.phase !== 'ended',
    micDeviceId: prefs.micDeviceId,
    cameraDeviceId: prefs.cameraDeviceId,
  });
  const hangUp = useCallExit(engine, state, conversation.id);
  const panel = useTranscriptPanel(state !== null && state.voiceInput !== 'ready');
  useCallShortcuts(engine);

  if (!engine || !state) {
    return (
      <div className="call call--waiting" style={personaStyle(persona)}>
        <LoadingNote label={`Connecting you to ${persona.name}…`} />
      </div>
    );
  }

  const toggleCamera = (): void => {
    engine.setCameraOn(!state.cameraOn);
    updatePrefs({ cameraOn: !state.cameraOn });
  };

  const triggerKillSwitch = async (): Promise<void> => {
    engine.interrupt();
    const statusRes = await api.setKillSwitch(true, 'ui_button');
    setKillSwitchActive(statusRes.active);
    void refreshTools();
  };

  const resetKillSwitch = async (): Promise<void> => {
    const statusRes = await api.setKillSwitch(false);
    setKillSwitchActive(statusRes.active);
    void refreshTools();
  };

  const approveExecution = async (id: string, confirmCode?: string): Promise<void> => {
    setApprovalBusy(true);
    try {
      const updated = await api.approveToolExecution(id, confirmCode);
      upsertExecution(updated);
    } finally {
      setApprovalBusy(false);
    }
  };

  const denyExecution = async (id: string): Promise<void> => {
    setApprovalBusy(true);
    try {
      const updated = await api.denyToolExecution(id);
      upsertExecution(updated);
    } finally {
      setApprovalBusy(false);
    }
  };

  const pendingApprovals = executions.filter((item) => item.status === 'pending_approval');
  const approvalBanner =
    pendingApprovals.length > 0 ? (
      <div className="approval-stack">
        {pendingApprovals.map((item) => (
          <ApprovalCard
            key={item.id}
            execution={item}
            busy={approvalBusy}
            onApprove={(id, code) => void approveExecution(id, code)}
            onDeny={(id) => void denyExecution(id)}
          />
        ))}
      </div>
    ) : null;

  const killSwitch = (
    <KillSwitchButton
      active={killSwitchActive}
      onTrigger={() => void triggerKillSwitch()}
      onReset={() => void resetKillSwitch()}
    />
  );

  const switcher = <InterfaceSwitcher mode={prefs.interfaceMode} onChange={(interfaceMode) => updatePrefs({ interfaceMode })} compact />;

  if (prefs.interfaceMode === 'ambient_hud') {
    return (
      <div className="call call--mode" style={personaStyle(persona)}>
        <AmbientHudView
          agent={agent}
          persona={persona}
          state={state}
          mood={MOOD[state.phase]}
          getMouth={engine.mouth}
          phaseLabel={PHASE_LABEL[state.phase]}
          micLevel={media.level}
          switcher={switcher}
          killSwitch={killSwitch}
          approvals={approvalBanner}
          onToggleMic={() => engine.setMicMuted(!state.micMuted)}
          onInterrupt={engine.interrupt}
          onSend={engine.sendText}
          onEnd={hangUp}
        />
        <TranscriptAnnouncer lines={state.transcript} personaName={persona.name} includeReplies={!state.voiceAudible} />
      </div>
    );
  }

  if (prefs.interfaceMode === 'command_center') {
    return (
      <div className="call call--mode" style={personaStyle(persona)}>
        <CommandCenterView
          agent={agent}
          agents={agents}
          persona={persona}
          brain={status.brain}
          state={state}
          mood={MOOD[state.phase]}
          getMouth={engine.mouth}
          phaseLabel={PHASE_LABEL[state.phase]}
          switcher={switcher}
          killSwitch={killSwitch}
          approvals={approvalBanner}
          executions={executions}
          onExecutionCreated={upsertExecution}
          onToggleMic={() => engine.setMicMuted(!state.micMuted)}
          onInterrupt={engine.interrupt}
          onSend={engine.sendText}
          onEnd={hangUp}
        />
        <TranscriptAnnouncer lines={state.transcript} personaName={persona.name} includeReplies={!state.voiceAudible} />
      </div>
    );
  }

  if (prefs.interfaceMode === 'guided_wizard') {
    return (
      <div className="call call--mode" style={personaStyle(persona)}>
        <GuidedCallView
          agent={agent}
          persona={persona}
          state={state}
          mood={MOOD[state.phase]}
          getMouth={engine.mouth}
          switcher={switcher}
          killSwitch={killSwitch}
          approvals={approvalBanner}
          onToggleMic={() => engine.setMicMuted(!state.micMuted)}
          onInterrupt={engine.interrupt}
          onSend={engine.sendText}
          onEnd={hangUp}
        />
        <TranscriptAnnouncer lines={state.transcript} personaName={persona.name} includeReplies={!state.voiceAudible} />
      </div>
    );
  }

  return (
    <div className={`call ${panel.open ? 'call--with-panel' : ''}`} style={personaStyle(persona)}>
      <div className="call__main">
        <CallHeader personaName={persona.name} state={state} switcher={switcher} killSwitch={killSwitch} />
        {approvalBanner}
        <CallNotices
          state={state}
          personaName={persona.name}
          micProblem={media.micProblem}
          cameraProblem={media.cameraProblem}
          onKeepGoing={engine.extend}
          onOpenTyping={panel.openForTyping}
        />

        <div className="stage">
          <div className={`portrait portrait--${state.phase}`}>
            <AvatarRenderer agent={agent} persona={persona} mood={MOOD[state.phase]} getMouth={engine.mouth} label={`${persona.name}, an AI persona`} />
          </div>
          {prefs.captions && <Captions state={state} personaName={persona.name} />}
          {state.cameraOn && media.cameraStream && <VideoPreview className="selfview" stream={media.cameraStream} videoRef={videoRef} label="Your camera" />}
        </div>
        <TranscriptAnnouncer lines={state.transcript} personaName={persona.name} includeReplies={!state.voiceAudible} />

        <ControlDock
          micMuted={state.micMuted}
          // A camera that could not be opened is not on, whatever was asked for.
          cameraOn={state.cameraOn && media.cameraProblem === null}
          captionsOn={prefs.captions}
          panelOpen={panel.open}
          canInterrupt={isReplying(state)}
          level={media.level}
          panelToggleRef={panel.toggleRef}
          onToggleMic={() => engine.setMicMuted(!state.micMuted)}
          onToggleCamera={toggleCamera}
          onToggleCaptions={() => updatePrefs({ captions: !prefs.captions })}
          onTogglePanel={panel.toggle}
          onInterrupt={engine.interrupt}
          onEnd={hangUp}
        />
      </div>

      {panel.open && (
        <TranscriptPanel
          personaName={persona.name}
          entries={state.transcript}
          brain={status.brain}
          ended={state.phase === 'ended'}
          focusRequests={panel.typingRequests}
          onSend={engine.sendText}
          onClose={panel.close}
        />
      )}
    </div>
  );
}
