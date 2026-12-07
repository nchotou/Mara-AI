import { useEffect } from 'react';

const APP_NAME = 'Tandem';

/** Sets the tab title while the calling page is shown. */
export function useTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
