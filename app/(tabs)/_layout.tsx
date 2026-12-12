import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router/js-tabs';
import { AlertCircle, BarChart3, BookOpen, Calendar, Home, User } from 'lucide-react-native';
import { CustomTabBar } from '../../src/components/ui/TabBar';
import { useSyncStore } from '../../src/services/cloudSync';
import { useAuthStore } from '../../src/store/authStore';
import { colors, fontFamily, fontSize, spacing, withAlpha } from '../../src/theme';

/**
 * Bottom tab navigator for the authenticated planner experience.
 */
export default function TabsLayout() {
  const syncStatus = useSyncStore((s) => s.status);
  const promptReauth = useAuthStore((s) => s.promptReauth);

  return (
    <View style={styles.container}>
      {syncStatus === 'authExpired' ? (
        <SafeAreaView edges={['top']} style={styles.bannerSafe}>
          <Pressable
            onPress={() => {
              promptReauth().catch(() => {});
            }}
            accessibilityRole="button"
            style={styles.expiredBanner}
          >
            <AlertCircle size={16} color={colors.text} strokeWidth={1.5} />
            <Text style={styles.expiredText}>
              Session expired, sign in again
            </Text>
          </Pressable>
        </SafeAreaView>
      ) : null}
      <Tabs
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primaryDeep,
        tabBarInactiveTintColor: colors.textMuted,
        animation: 'fade',
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarLabel: 'Home',
          tabBarIcon: ({ color }) => (
            <Home size={20} color={color as string} strokeWidth={1.5} />
          ),
        }}
      />
      <Tabs.Screen
        name="subjects"
        options={{
          title: 'Subjects',
          tabBarLabel: 'Subjects',
          tabBarIcon: ({ color }) => (
            <BookOpen size={20} color={color as string} strokeWidth={1.5} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarLabel: 'Calendar',
          tabBarIcon: ({ color }) => (
            <Calendar size={20} color={color as string} strokeWidth={1.5} />
          ),
        }}
      />
      <Tabs.Screen
        name="stats"
        options={{
          title: 'Stats',
          tabBarLabel: 'Stats',
          tabBarIcon: ({ color }) => (
            <BarChart3 size={20} color={color as string} strokeWidth={1.5} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarLabel: 'Profile',
          tabBarIcon: ({ color }) => (
            <User size={20} color={color as string} strokeWidth={1.5} />
          ),
        }}
      />
    </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  bannerSafe: {
    backgroundColor: withAlpha(colors.warning, 0.45),
  },
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  expiredText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.text,
  },
});
