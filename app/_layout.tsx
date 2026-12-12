import React, { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { DefaultTheme, Stack, ThemeProvider, type Theme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import {
  PlayfairDisplay_400Regular,
  PlayfairDisplay_600SemiBold,
  PlayfairDisplay_700Bold,
} from '@expo-google-fonts/playfair-display';
import {
  Nunito_400Regular,
  Nunito_600SemiBold,
  Nunito_700Bold,
} from '@expo-google-fonts/nunito';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initializeDb } from '../src/db';
import { useAuthStore, useSettingsStore, useSubjectsStore } from '../src/store';
import {
  initializeSyncState,
  refreshCloudIfOnline,
  syncOnSessionStart,
} from '../src/services/cloudSync';
import { colors } from '../src/theme';
import {
  setupNotificationResponseHandler,
  syncScheduledNotifications,
  toDateString,
} from '../src/utils';

SplashScreen.preventAutoHideAsync();

const plannerTheme: Theme = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primaryDeep,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    notification: colors.blush,
  },
};

/**
 * Root layout responsible for font loading, local database and store
 * initialization, notification handlers, theme provisioning, and auth-gated routing.
 */
export default function RootLayout() {
  const [isAppReady, setIsAppReady] = useState(false);

  const { user, token, isInitialized: isAuthInitialized } = useAuthStore();

  const [fontsLoaded, fontError] = useFonts({
    PlayfairDisplay_400Regular,
    PlayfairDisplay_600SemiBold,
    PlayfairDisplay_700Bold,
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
  });

  useEffect(() => {
    let isMounted = true;

    async function prepareApp() {
      try {
        await initializeDb();
        useSubjectsStore.getState().loadSubjects();
        useSubjectsStore.getState().loadHolidays();
        await Promise.all([
          useAuthStore.getState().initialize(),
          useSettingsStore.getState().initialize(),
          initializeSyncState(),
        ]);

        if (useAuthStore.getState().user) {
          useAuthStore.getState().refreshProfile().catch(() => {});
          const { subjects, archivedSubjects, holidays } = useSubjectsStore.getState();
          const isLocalEmpty =
            subjects.length === 0 &&
            archivedSubjects.length === 0 &&
            holidays.length === 0;
          if (isLocalEmpty) {
            await syncOnSessionStart().catch(() => {});
          } else {
            syncOnSessionStart().catch(() => {});
          }
        }

        const { notificationsEnabled, reminderLeadMinutes } =
          useSettingsStore.getState();
        await syncScheduledNotifications(
          notificationsEnabled,
          reminderLeadMinutes
        );
      } catch (error) {
        console.warn('Failed to initialize app state:', error);
      } finally {
        if (isMounted) {
          setIsAppReady(true);
        }
      }
    }

    prepareApp();

    const subscription = setupNotificationResponseHandler(
      (subjectId, slotId, status) => {
        useSubjectsStore
          .getState()
          .markAttendance(subjectId, slotId, toDateString(new Date()), status);
      }
    );

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && useAuthStore.getState().user) {
        refreshCloudIfOnline().catch(() => {});
      }
    });

    const handleWebFocusOrOnline = () => {
      if (useAuthStore.getState().user) {
        refreshCloudIfOnline().catch(() => {});
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('focus', handleWebFocusOrOnline);
      window.addEventListener('online', handleWebFocusOrOnline);
    }

    return () => {
      appStateSub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWebFocusOrOnline);
        window.removeEventListener('online', handleWebFocusOrOnline);
      }
    };
  }, []);

  const fontsReady = fontsLoaded || Boolean(fontError);
  const readyToRender = fontsReady && isAppReady && isAuthInitialized;

  useEffect(() => {
    if (readyToRender) {
      SplashScreen.hideAsync();
    }
  }, [readyToRender]);

  if (!readyToRender) {
    return null;
  }

  const isAuthenticated = Boolean(user && token);

  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider value={plannerTheme}>
        <StatusBar style="dark" />
        <NavigationBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: 'fade',
            animationDuration: 240,
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Protected guard={!isAuthenticated}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          <Stack.Protected guard={isAuthenticated}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="routine" />
            <Stack.Screen name="subject/add" />
            <Stack.Screen name="subject/[id]" />
            <Stack.Screen name="subject/edit" />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
