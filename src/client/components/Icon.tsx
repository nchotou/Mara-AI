export type IconName =
  | 'mic'
  | 'micOff'
  | 'camera'
  | 'cameraOff'
  | 'hangUp'
  | 'captions'
  | 'transcript'
  | 'stop'
  | 'send'
  | 'link'
  | 'trash'
  | 'pencil'
  | 'check'
  | 'arrow'
  | 'close'
  | 'clock'
  | 'alert';

interface IconProps {
  name: IconName;
  size?: number;
}

/** Stroke paths on a 24px grid. */
const PATHS: Readonly<Record<IconName, readonly string[]>> = {
  mic: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M5.5 11.5a6.5 6.5 0 0 0 13 0', 'M12 18v3'],
  micOff: ['M9 9v3a3 3 0 0 0 5 2.2', 'M15 10V6a3 3 0 0 0-5.7-1.3', 'M5.5 11.5a6.5 6.5 0 0 0 10.6 5', 'M18.5 11.5c0 .9-.2 1.7-.5 2.5', 'M12 18v3', 'M4 4l16 16'],
  camera: ['M3.5 8.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2Z', 'M15.5 10.5l5-3v9l-5-3'],
  cameraOff: ['M3.5 9.5v6a2 2 0 0 0 2 2h8a2 2 0 0 0 1.6-.8', 'M9 6.5h4.5a2 2 0 0 1 2 2v4', 'M15.5 10.5l5-3v9l-3.2-1.9', 'M4 4l16 16'],
  hangUp: ['M3.2 14.2c5-5 12.6-5 17.6 0l-1.9 2.6-3.4-1.4v-2.6a9.5 9.5 0 0 0-7 0v2.6l-3.4 1.4Z'],
  captions: ['M3.5 7.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z', 'M7 13.5h4', 'M13.5 13.5H17', 'M7 10.5h2', 'M11.5 10.5H17'],
  transcript: ['M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3Z', 'M8 9.2h8', 'M8 12.2h5'],
  stop: ['M7.5 7.5h9v9h-9Z'],
  send: ['M4.5 12 19.5 5l-4 14-3.5-5.5Z', 'M12 13.5 19.5 5'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  trash: ['M5 7.5h14', 'M9.5 7.5V5.5h5v2', 'M7 7.5l.8 11a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4l.8-11', 'M10.5 11v5.5', 'M13.5 11v5.5'],
  pencil: ['M5 19l.8-3.8L15.5 5.5l3 3-9.7 9.7Z', 'M13.5 7.5l3 3'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  arrow: ['M5 12h14', 'M13.5 6.5 19 12l-5.5 5.5'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7.5V12l3 2'],
  alert: ['M12 4 21 19.5H3Z', 'M12 10v4.5', 'M12 17.2v.1'],
};

/** Decorative; the control around it carries the accessible name. */
export function Icon({ name, size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
