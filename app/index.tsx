import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect, type Href } from 'expo-router';
import { useAuthStore } from '../src/store';
import { colors, fontFamily, fontSize, spacing } from '../src/theme';
import { DecorativeBlob } from '../src/components/decorative/Blob';
import { EmptyState } from '../src/components/decorative/EmptyState';

/**
 * Root entry route showing the planner splash view while initializing
 * and redirecting into either the authenticated tabs or auth stack.
 */
export default function Index() {
  const { user, token, isInitialized } = useAuthStore();

  if (!isInitialized) {
    return (
      <View style={styles.splash}>
        <DecorativeBlob
          variant="flower"
          size={240}
          opacity={0.45}
          color={colors.primarySoft}
          style={styles.topBlob}
        />
        <DecorativeBlob
          variant="petal"
          size={180}
          opacity={0.4}
          color={colors.blush}
          style={styles.bottomBlob}
        />
        <EmptyState
          variant="flower"
          title="attendance"
          subtitle="your quiet daily class planner"
        />
        <Text style={styles.caption}>preparing your planner...</Text>
      </View>
    );
  }

  const isAuthenticated = Boolean(user && token);
  const target: Href = isAuthenticated ? '/(tabs)' : '/(auth)/login';

  return <Redirect href={target} />;
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[6],
  },
  topBlob: {
    top: -40,
    right: -50,
  },
  bottomBlob: {
    bottom: -30,
    left: -50,
  },
  caption: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginTop: spacing[2],
  },
});
