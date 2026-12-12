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
import { ArrowLeft, Mail } from 'lucide-react-native';
import { colors, fontFamily, fontSize, lineHeight, radii, shadow, spacing, withAlpha } from '../../src/theme';
import { useAuthStore } from '../../src/store';
import { forgotPasswordSchema, type ForgotPasswordFormData } from '../../src/utils/validation';
import { Input } from '../../src/components/ui/Input';
import { PrimaryButton } from '../../src/components/ui/Button';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { forgotPassword, isLoading, error, clearError } = useAuthStore();

  useEffect(() => {
    clearError();
  }, [clearError]);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordFormData>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormData) => {
    clearError();
    const ok = await forgotPassword(values.email);
    if (ok) {
      router.push({
        pathname: '/(auth)/otp',
        params: { email: values.email.trim() },
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <DecorativeBlob
        variant="circle"
        size={200}
        opacity={0.5}
        color={colors.lilacMist}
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
            accessibilityLabel="go back"
            style={styles.backButton}
          >
            <ArrowLeft size={20} color={colors.text} strokeWidth={1.5} />
          </Pressable>

          <Animated.View
            entering={FadeInDown.duration(240).easing(Easing.out(Easing.cubic))}
            style={styles.header}
          >
            <Text style={styles.title}>forgot your password?</Text>
            <Text style={styles.subtitle}>
              no worries — we&apos;ll send a 6-digit reset code to your email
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

            <PrimaryButton
              title="send reset code"
              onPress={handleSubmit(onSubmit)}
              loading={isLoading}
              style={styles.submitButton}
            />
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
});
