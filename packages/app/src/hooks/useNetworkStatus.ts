import { useState, useEffect } from 'react';
import { Platform, AppState, type AppStateStatus } from 'react-native';
import { useServerStore } from '../stores/serverStore';

/**
 * Lightweight network status hook.
 * - Web: uses navigator.onLine + online/offline events
 * - Native: asks the connected server for its health route on app foreground.
 *   No other address is called, so the check tells no third party the app is open.
 */
export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);
      const goOnline = () => setIsOnline(true);
      const goOffline = () => setIsOnline(false);
      window.addEventListener('online', goOnline);
      window.addEventListener('offline', goOffline);
      return () => {
        window.removeEventListener('online', goOnline);
        window.removeEventListener('offline', goOffline);
      };
    }

    // Native: check on app foreground
    const handleAppState = (state: AppStateStatus) => {
      const serverUrl = useServerStore.getState().getActiveUrl();
      if (state === 'active' && serverUrl) {
        fetch(`${serverUrl}/health`, { method: 'HEAD' })
          .then(() => setIsOnline(true))
          .catch(() => setIsOnline(false));
      }
    };

    const sub = AppState.addEventListener('change', handleAppState);
    return () => sub.remove();
  }, []);

  return isOnline;
}
