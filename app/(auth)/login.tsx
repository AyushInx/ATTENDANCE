import React, { useEffect } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Lock, Mail } from 'lucide-react-native';
import { colors, fontFamily, fontSize, lineHeight, radii, spacing, withAlpha } from '../../src/theme';
import { useAuthStore } from '../../src/store';
import { syncOnSessionStart } from '../../src/services/cloudSync';
import { loginSchema, type LoginFormData } from '../../src/utils/validation';
import { Input } from '../../src/components/ui/Input';
import { PrimaryButton } from '../../src/components/ui/Button';
import { DecorativeBlob } from '../../src/components/decorative/Blob';
import { AccountSwitchGuard } from '../../src/components/AccountSwitchGuard';

export default function LoginScreen() {
  const router = useRouter();
  const {
    login,
    isLoading,
    error,
    clearError,
    pendingAccountSwitch,
    confirmAccountSwitch,
    cancelAccountSwitch,
  } = useAuthStore();

  useEffect(() => {
    clearError();
  }, [clearError]);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormData) => {
    clearError();
    const ok = await login(values.email, values.password);
    if (ok) {
      await syncOnSessionStart().catch(() => {});
      router.replace('/(tabs)');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <DecorativeBlob
        variant="flower"
        size={220}
        opacity={0.55}
        color={colors.primarySoft}
        style={styles.topBlob}
      />
      <DecorativeBlob
        variant="petal"
        size={170}
        opacity={0.45}
        color={colors.blush}
        style={styles.bottomBlob}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
            style={styles.header}
          >
            <Text style={styles.eyebrow}>attendance planner</Text>
            <Text style={styles.title}>welcome back</Text>
            <Text style={styles.subtitle}>
              we missed you — pick up right where your classes left off
            </Text>
          </Animated.View>

          <Animated.View
            entering={FadeInDown.delay(60).duration(240).easing(Easing.out(Easing.cubic))}
            style={styles.form}
          >
            {error ? (
              <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                <Text style={styles.errorBannerText}>{error}</Text>
              </View>
            ) : null}

            {pendingAccountSwitch ? (
              <AccountSwitchGuard
                pending={pendingAccountSwitch}
                loading={isLoading}
                onCancel={cancelAccountSwitch}
                onDiscardAndSwitch={async () => {
                  const switched = await confirmAccountSwitch();
                  if (switched) {
                    await syncOnSessionStart().catch(() => {});
                    router.replace('/(tabs)');
                  }
                }}
              />
            ) : null}

            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, value } }) => (
                <Input
                  label="email address"
                  value={value}
                  onChangeText={(text) => {
                    if (error) clearError();
                    onChange(text);
                  }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  icon={Mail}
                  error={errors.email?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, value } }) => (
                <Input
                  label="password"
                  value={value}
                  onChangeText={(text) => {
                    if (error) clearError();
                    onChange(text);
                  }}
                  secureTextEntry
                  autoCapitalize="none"
                  icon={Lock}
                  error={errors.password?.message}
                />
              )}
            />

            <Pressable
              onPress={() => {
                clearError();
                router.push('/(auth)/forgot-password');
              }}
              accessibilityRole="button"
              style={styles.forgotLink}
            >
              <Text style={styles.forgotText}>forgot your password?</Text>
            </Pressable>

            <PrimaryButton
              title="sign in"
              onPress={handleSubmit(onSubmit)}
              loading={isLoading}
              style={styles.submitButton}
            />

            <View style={styles.footerRow}>
              <Text style={styles.footerPrompt}>don&apos;t have an account?</Text>
              <Pressable
                onPress={() => {
                  clearError();
                  router.push('/(auth)/signup');
                }}
                accessibilityRole="button"
                style={styles.footerLinkBtn}
              >
                <Text style={styles.footerLink}>sign up</Text>
              </Pressable>
            </View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  topBlob: {
    top: -40,
    right: -50,
  },
  bottomBlob: {
    bottom: -40,
    left: -60,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing[6],
    paddingTop: spacing[12],
    paddingBottom: spacing[8],
    justifyContent: 'center',
  },
  header: {
    alignItems: 'flex-start',
    marginBottom: spacing[8],
  },
  eyebrow: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
    letterSpacing: 0.6,
    marginBottom: spacing[2],
  },
  title: {
    fontFamily: fontFamily.heading,
    fontSize: fontSize.screenTitle,
    lineHeight: lineHeight.screenTitle,
    color: colors.text,
    textAlign: 'left',
  },
  subtitle: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
    marginTop: spacing[2],
    textAlign: 'left',
  },
  form: {
    gap: spacing[4],
  },
  errorBanner: {
    backgroundColor: withAlpha(colors.absent, 0.16),
    borderWidth: 1,
    borderColor: colors.absent,
    borderRadius: radii.input,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  errorBannerText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.text,
  },
  forgotLink: {
    alignSelf: 'flex-end',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing[1],
  },
  forgotText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.primaryDeep,
  },
  submitButton: {
    marginTop: spacing[1],
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: spacing[2],
    marginTop: spacing[2],
  },
  footerPrompt: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.body,
    color: colors.textMuted,
  },
  footerLinkBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing[1],
  },
  footerLink: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.primaryDeep,
  },
  serverSection: {
    marginTop: spacing[8],
    gap: spacing[3],
  },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 44,
    alignSelf: 'flex-start',
  },
  serverToggleText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.textMuted,
  },
  serverCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[3],
  },
  savedNote: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.caption,
    color: colors.primaryDeep,
  },
});
