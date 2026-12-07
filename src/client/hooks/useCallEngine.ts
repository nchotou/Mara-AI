import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Persona } from '../../shared/personas.ts';
import type { ConversationDetail, ToolExecutionRecord } from '../../shared/types.ts';
import { captureFrame } from '../call/adapters/media.ts';
import { createBrowserRecognizer } from '../call/adapters/recognizer.ts';
import { createBrowserSpeaker } from '../call/adapters/speaker.ts';
import { createCallEngine } from '../call/engine.ts';
import type { CallEngine } from '../call/engine.ts';
import type { CallState } from '../call/state.ts';
import { api } from '../lib/client.ts';

export interface CallSetup {
  conversation: ConversationDetail;
  persona: Persona;
  sessionMinutes: number;
  micMuted: boolean;
  cameraOn: boolean;
  voiceInterrupt: boolean;
  /** Only a brain that can see is sent camera frames. */
  sendFrames: boolean;
  onToolEvent?: (execution: ToolExecutionRecord) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
}

export interface LiveCall {
  engine: CallEngine | null;
  state: CallState | null;
}

/**
 * Development double-mounts components. Starting a beat later means the
 * throwaway first mount is disposed before it can speak or open the mic.
 */
const START_DELAY_MS = 60;

/** Creates the engine for one conversation and keeps its state in React. */
export function useCallEngine(setup: CallSetup): LiveCall {
  const [call, setCall] = useState<LiveCall>({ engine: null, state: null });
  const initial = useRef(setup);
  const conversationId = setup.conversation.id;

  useEffect(() => {
    const options = initial.current;
    const engine = createCallEngine({
      conversation: options.conversation,
      persona: options.persona,
      api,
      createSpeaker: createBrowserSpeaker(options.persona.voice),
      createRecognizer: createBrowserRecognizer,
      captureFrame: () => (options.sendFrames ? captureFrame(options.videoRef.current) : null),
      sessionMinutes: options.sessionMinutes,
      micMuted: options.micMuted,
      cameraOn: options.cameraOn,
      voiceInterrupt: options.voiceInterrupt,
      onToolEvent: options.onToolEvent,
    });
    // A call opened while offline should say so from the start, not at the next change.
    engine.setOnline(navigator.onLine);
    setCall({ engine, state: engine.getState() });
    const unsubscribe = engine.subscribe((state) => setCall({ engine, state }));
    const startTimer = setTimeout(() => engine.start(), START_DELAY_MS);
    const goOnline = (): void => engine.setOnline(true);
    const goOffline = (): void => engine.setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);

    return () => {
      clearTimeout(startTimer);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubscribe();
      engine.dispose();
    };
  }, [conversationId]);

  return call;
}
