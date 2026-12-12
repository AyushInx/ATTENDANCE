import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { refreshCloudIfOnline } from '../services/cloudSync';

/**
 * Triggers a background sync on tab focus (throttled) and provides pull-to-refresh handlers.
 */
export function useCloudRefresh() {
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshCloudIfOnline().catch(() => {});
    }, [])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshCloudIfOnline({ force: true });
    } finally {
      setRefreshing(false);
    }
  }, []);

  return { refreshing, onRefresh };
}
