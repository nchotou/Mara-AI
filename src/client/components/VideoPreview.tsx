import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface VideoPreviewProps {
  stream: MediaStream | null;
  /** Lets the caller read frames from the same element. */
  videoRef?: RefObject<HTMLVideoElement | null>;
  label: string;
  className?: string;
}

/** The caller's own camera, mirrored the way a mirror would show them. */
export function VideoPreview({ stream, videoRef, label, className }: VideoPreviewProps) {
  const ownRef = useRef<HTMLVideoElement>(null);
  const ref = videoRef ?? ownRef;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    return () => {
      video.srcObject = null;
    };
  }, [ref, stream]);

  return <video ref={ref} className={className} aria-label={label} autoPlay playsInline muted />;
}
