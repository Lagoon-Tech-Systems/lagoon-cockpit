import { useCallback, useEffect, useRef, useState } from 'react';
import { sanitizeErrorMessage } from '../lib/errors';

interface Loaded<T> {
  key: string;
  data: T | null;
  error: string | null;
}

export interface RouteLoad<T> {
  /** The answer for the item the route names now, once it has loaded. */
  data: T | null;
  /** The error for the item the route names now, if its last load failed. */
  error: string | null;
  /** True until the item the route names now has an answer or an error. */
  loading: boolean;
  /**
   * Loads the item again. `showLoading` true (Retry) shows the spinner again;
   * false (pull-to-refresh, or after an action) keeps the item on screen meanwhile.
   */
  reload: (showLoading?: boolean) => Promise<void>;
}

/**
 * Loads the item a detail screen's route names.
 *
 * `key` is the route's id, and `request` loads that item: make it with
 * useCallback on the same id, so that it changes when the id does. Each answer
 * is kept with the id it answers, and the screen sees only the answer for the
 * id the route names now. A late answer for an earlier id never shows, and the
 * previous item is hidden while the next one loads.
 */
export function useRouteLoad<T>(
  key: string | undefined,
  request: () => Promise<T>,
  failure: string,
): RouteLoad<T> {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  // The id the route names now, for answers to a reload that started before it changed.
  const keyRef = useRef(key);

  useEffect(() => {
    keyRef.current = key;
    if (!key) return;
    let current = true;
    request().then(
      (data) => {
        if (current) setLoaded({ key, data, error: null });
      },
      (err: unknown) => {
        if (current) setLoaded({ key, data: null, error: sanitizeErrorMessage(err, failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [key, request, failure]);

  const reload = useCallback(
    async (showLoading = true) => {
      if (!key) return;
      if (showLoading) setLoaded(null);
      try {
        const data = await request();
        if (keyRef.current === key) setLoaded({ key, data, error: null });
      } catch (err: unknown) {
        if (keyRef.current !== key) return;
        const error = sanitizeErrorMessage(err, failure);
        setLoaded((prev) => ({ key, data: prev?.key === key ? prev.data : null, error }));
      }
    },
    [key, request, failure],
  );

  const shown = key !== undefined && loaded?.key === key ? loaded : null;
  return { data: shown?.data ?? null, error: shown?.error ?? null, loading: shown === null, reload };
}
