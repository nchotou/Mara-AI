import { LIMITS } from '../../../shared/types.ts';
import type { CameraFrame } from '../../../shared/types.ts';
import { levelFromSamples, mediaProblemFor } from '../devices.ts';
import type { MediaProblem } from '../devices.ts';

/** Camera and microphone access through getUserMedia. */

export class MediaAccessError extends Error {
  override name = 'MediaAccessError';
  readonly problem: MediaProblem;

  constructor(problem: MediaProblem) {
    super(problem);
    this.problem = problem;
  }
}

export interface MediaRequest {
  audio: boolean;
  video: boolean;
  micDeviceId?: string | null;
  cameraDeviceId?: string | null;
}

export interface DeviceLists {
  mics: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
}

/** Frames are small on purpose: they give the persona a glance, not a recording. */
const FRAME_WIDTH = 384;
const FRAME_QUALITY = 0.6;
const LEVEL_INTERVAL_MS = 80;

function deviceConstraint(deviceId: string | null | undefined): { deviceId?: ConstrainDOMString } {
  return deviceId ? { deviceId: { ideal: deviceId } } : {};
}

export async function openMedia(request: MediaRequest): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new MediaAccessError('unsupported');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: request.audio ? { echoCancellation: true, noiseSuppression: true, ...deviceConstraint(request.micDeviceId) } : false,
      video: request.video ? { width: { ideal: 640 }, height: { ideal: 480 }, ...deviceConstraint(request.cameraDeviceId) } : false,
    });
  } catch (error) {
    throw new MediaAccessError(mediaProblemFor(error instanceof Error ? error.name : ''));
  }
}

export function closeMedia(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/** Device names are only filled in once the caller has granted access. */
export async function listDevices(): Promise<DeviceLists> {
  if (!navigator.mediaDevices?.enumerateDevices) return { mics: [], cameras: [] };
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    mics: devices.filter((device) => device.kind === 'audioinput' && device.deviceId),
    cameras: devices.filter((device) => device.kind === 'videoinput' && device.deviceId),
  };
}

/** Calls `onChange` when a microphone or camera is plugged in or removed. Returns a stop function. */
export function watchDeviceChanges(onChange: () => void): () => void {
  const devices = navigator.mediaDevices;
  if (!devices?.addEventListener) return () => {};
  devices.addEventListener('devicechange', onChange);
  return () => devices.removeEventListener('devicechange', onChange);
}

/** A small JPEG of what the camera sees now, or null if no picture is available. */
export function captureFrame(video: HTMLVideoElement | null): CameraFrame | null {
  if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
  const width = Math.min(FRAME_WIDTH, video.videoWidth);
  const height = Math.round((video.videoHeight / video.videoWidth) * width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(video, 0, 0, width, height);
  const data = canvas.toDataURL('image/jpeg', FRAME_QUALITY).split(',')[1] ?? '';
  return data && data.length <= LIMITS.frameDataMax ? { mediaType: 'image/jpeg', data } : null;
}

/** Reports the microphone's loudness (0 to 1) until the returned function is called. */
export function watchLevel(stream: MediaStream, onLevel: (level: number) => void): () => void {
  if (stream.getAudioTracks().length === 0 || !('AudioContext' in globalThis)) return () => {};
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(samples);
    onLevel(levelFromSamples(samples));
  }, LEVEL_INTERVAL_MS);
  return () => {
    clearInterval(timer);
    source.disconnect();
    // Closing can reject if the context is already closed; there is nothing left to release then.
    void context.close().catch(() => {});
  };
}
