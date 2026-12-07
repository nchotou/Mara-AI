import { useEffect, useState } from 'react';
import { closeMedia, listDevices, MediaAccessError, openMedia, watchDeviceChanges, watchLevel } from '../call/adapters/media.ts';
import type { DeviceLists } from '../call/adapters/media.ts';
import { quantizeLevel } from '../call/devices.ts';
import type { MediaProblem } from '../call/devices.ts';

export interface MediaOptions {
  /** Ask for the microphone. Off until the caller has chosen to be asked. */
  mic: boolean;
  camera: boolean;
  micDeviceId: string | null;
  cameraDeviceId: string | null;
}

export interface MediaState {
  micStream: MediaStream | null;
  cameraStream: MediaStream | null;
  micProblem: MediaProblem | null;
  cameraProblem: MediaProblem | null;
  /** Microphone loudness from 0 to 1. */
  level: number;
  devices: DeviceLists;
}

interface TrackState {
  stream: MediaStream | null;
  problem: MediaProblem | null;
}

const NO_TRACK: TrackState = { stream: null, problem: null };
const NO_DEVICES: DeviceLists = { mics: [], cameras: [] };

/** Calls `onLost` if the device behind `stream` stops by itself (unplugged, say). Returns a stop function. */
function watchForLoss(stream: MediaStream, onLost: () => void): () => void {
  const tracks = stream.getTracks();
  tracks.forEach((track) => track.addEventListener('ended', onLost));
  return () => tracks.forEach((track) => track.removeEventListener('ended', onLost));
}

/** Opens one kind of device while `wanted`, and releases it afterwards. */
function useTrack(kind: 'audio' | 'video', wanted: boolean, deviceId: string | null): TrackState {
  const [track, setTrack] = useState<TrackState>(NO_TRACK);

  useEffect(() => {
    // Whatever was open belongs to the previous request and is being closed; do not keep showing it.
    setTrack(NO_TRACK);
    if (!wanted) return;
    let current = true;
    let opened: MediaStream | null = null;
    let stopWatching: () => void = () => {};
    const request = kind === 'audio' ? { audio: true, video: false, micDeviceId: deviceId } : { audio: false, video: true, cameraDeviceId: deviceId };
    openMedia(request).then(
      (stream) => {
        if (!current) return closeMedia(stream);
        opened = stream;
        stopWatching = watchForLoss(stream, () => setTrack({ stream: null, problem: 'lost' }));
        setTrack({ stream, problem: null });
      },
      (error: unknown) => {
        if (current) setTrack({ stream: null, problem: error instanceof MediaAccessError ? error.problem : 'unknown' });
      },
    );
    return () => {
      current = false;
      // Stopping a track ourselves does not fire `ended`, but the listener goes first all the same.
      stopWatching();
      closeMedia(opened);
    };
  }, [kind, wanted, deviceId]);

  return track;
}

/** The microphones and cameras on offer, kept current as devices come and go. */
function useDeviceLists(micStream: MediaStream | null, cameraStream: MediaStream | null): DeviceLists {
  const [devices, setDevices] = useState<DeviceLists>(NO_DEVICES);

  useEffect(() => {
    let current = true;
    const refresh = (): void => {
      listDevices().then(
        (lists) => {
          if (current) setDevices(lists);
        },
        () => {
          if (current) setDevices(NO_DEVICES);
        },
      );
    };
    // Labels only appear after access is granted, so this also runs again whenever a stream opens.
    refresh();
    const stopWatching = watchDeviceChanges(refresh);
    return () => {
      current = false;
      stopWatching();
    };
  }, [micStream, cameraStream]);

  return devices;
}

/**
 * The microphone and camera are opened separately, so a missing or refused
 * camera never costs the caller their microphone.
 */
export function useMedia(options: MediaOptions): MediaState {
  const mic = useTrack('audio', options.mic, options.micDeviceId);
  const camera = useTrack('video', options.camera, options.cameraDeviceId);
  const [level, setLevel] = useState(0);
  const devices = useDeviceLists(mic.stream, camera.stream);

  useEffect(() => {
    setLevel(0);
    if (!mic.stream) return;
    // Rounded to a few steps so the screen redraws when the meter would change, not on every reading.
    return watchLevel(mic.stream, (reading) => setLevel(quantizeLevel(reading)));
  }, [mic.stream]);

  return {
    micStream: mic.stream,
    cameraStream: camera.stream,
    micProblem: mic.problem,
    cameraProblem: camera.problem,
    level,
    devices,
  };
}
