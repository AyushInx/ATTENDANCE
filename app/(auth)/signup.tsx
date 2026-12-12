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
import { ArrowLeft, Lock, Mail, User } from 'lucide-react-native';
import { colors, fontFamily, fontSize, lineHeight, radii, shadow, spacing, withAlpha } from '../../src/theme';
import { useAuthStore } from '../../src/store';
import { syncOnSessionStart } from '../../src/services/cloudSync';
import { signupSchema, type SignupFormData } from '../../src/utils/validation';
import { Input } from '../../src/components/ui/Input';
import { PrimaryButton } from '../../src/components/ui/Button';
import { DecorativeBlob } from '../../src/components/decorative/Blob';
import { AccountSwitchGuard } from '../../src/components/AccountSwitchGuard';

export default function SignupScreen() {
  const router = useRouter();
  const {
    signup,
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
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (values: SignupFormData) => {
    clearError();
    const ok = await signup(values.name, values.email, values.password);
    if (ok) {
      await syncOnSessionStart().catch(() => {});
      router.replace('/(tabs)');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <DecorativeBlob
        variant="petal"
        size={210}
        opacity={0.5}
        color={colors.blush}
        style={styles.topBlob}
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
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="go back to sign in"
            style={styles.backButton}
          >
            <ArrowLeft size={20} color={colors.text} strokeWidth={1.5} />
          </Pressable>

          <Animated.View
            entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
            style={styles.header}
          >
            <Text style={styles.title}>create your account</Text>
            <Text style={styles.subtitle}>
              set up your planner once and keep every subject organized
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
              name="name"
              render={({ field: { onChange, value } }) => (
                <Input
                  label="your name"
                  value={value}
                  onChangeText={(text) => {
                    if (error) clearError();
                    onChange(text);
                  }}
                  autoCapitalize="words"
                  icon={User}
                  error={errors.name?.message}
                />
              )}
            />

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
                  label="password (min 8 characters)"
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

            <Controller
              control={control}
              name="confirmPassword"
              render={({ field: { onChange, value } }) => (
                <Input
                  label="confirm password"
                  value={value}
                  onChangeText={(text) => {
                    if (error) clearError();
                    onChange(text);
                  }}
                  secureTextEntry
                  autoCapitalize="none"
                  icon={Lock}
                  error={errors.confirmPassword?.message}
                />
              )}
            />

            <PrimaryButton
              title="create account"
              onPress={handleSubmit(onSubmit)}
              loading={isLoading}
              style={styles.submitButton}
            />

            <View style={styles.footerRow}>
              <Text style={styles.footerPrompt}>already have an account?</Text>
              <Pressable
                onPress={() => {
                  clearError();
                  router.replace('/(auth)/login');
                }}
                accessibilityRole="button"
                style={styles.footerLinkBtn}
              >
                <Text style={styles.footerLink}>sign in</Text>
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
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing[6],
    paddingTop: spacing[4],
    paddingBottom: spacing[8],
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radii.chip,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[6],
    ...shadow.small,
  },
  header: {
    alignItems: 'flex-start',
    marginBottom: spacing[6],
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
  submitButton: {
    marginTop: spacing[2],
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
});
