import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../lib/api.ts';

export type Loadable<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; code: string };

export interface LoadResult<T> {
  state: Loadable<T>;
  reload: () => void;
  /** Replaces the loaded value, for showing the result of an edit without refetching. */
  setData: (data: T) => void;
}

/** Loads a value when `key` changes, ignoring answers that arrive after a newer request. */
export function useLoad<T>(load: () => Promise<T>, key: string): LoadResult<T> {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setState({ status: 'loading' });
    load().then(
      (data) => {
        if (current) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (current) setState({ status: 'error', code: error instanceof ApiError ? error.code : 'server_error' });
      },
    );
    return () => {
      current = false;
    };
    // `load` is recreated on every render; `key` says when the request really changes.
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  const setData = useCallback((data: T) => setState({ status: 'ready', data }), []);
  return { state, reload, setData };
}
