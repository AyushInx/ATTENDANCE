import React, { useEffect, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, KeyRound } from 'lucide-react-native';
import { colors, fontFamily, fontSize, lineHeight, radii, shadow, spacing, withAlpha } from '../../src/theme';
import { useAuthStore } from '../../src/store';
import { otpSchema, type OtpFormData } from '../../src/utils/validation';
import { Input } from '../../src/components/ui/Input';
import { PrimaryButton } from '../../src/components/ui/Button';
import { DecorativeBlob } from '../../src/components/decorative/Blob';

export default function OtpScreen() {
  const router = useRouter();
  const { email = '' } = useLocalSearchParams<{ email?: string }>();
  const { verifyOtp, forgotPassword, isLoading, error, clearError } = useAuthStore();

  const [resentMessage, setResentMessage] = useState('');

  useEffect(() => {
    clearError();
  }, [clearError]);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<OtpFormData>({
    resolver: zodResolver(otpSchema),
    defaultValues: { otp: '' },
  });

  const onSubmit = async (values: OtpFormData) => {
    clearError();
    const ok = await verifyOtp(String(email), values.otp);
    if (ok) {
      router.push({
        pathname: '/(auth)/reset-password',
        params: { email: String(email), otp: values.otp.trim() },
      });
    }
  };

  const handleResend = async () => {
    if (!email) return;
    clearError();
    setResentMessage('');
    const ok = await forgotPassword(String(email));
    if (ok) {
      setResentMessage('a fresh 6-digit code has been sent');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <DecorativeBlob
        variant="flower"
        size={200}
        opacity={0.48}
        color={colors.primarySoft}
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
            <Text style={styles.title}>check your email</Text>
            <Text style={styles.subtitle}>
              enter the 6-digit code sent to{' '}
              <Text style={styles.emailHighlight}>{email || 'your inbox'}</Text>.
              codes expire in 10 minutes.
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

            {resentMessage ? (
              <View style={styles.infoBanner}>
                <Text style={styles.infoBannerText}>{resentMessage}</Text>
              </View>
            ) : null}

            <Controller
              control={control}
              name="otp"
              render={({ field: { onChange, value } }) => (
                <Input
                  label="6-digit code"
                  value={value}
                  onChangeText={(text) => {
                    if (error) clearError();
                    onChange(text.replace(/[^0-9]/g, '').slice(0, 6));
                  }}
                  keyboardType="number-pad"
                  autoCapitalize="none"
                  icon={KeyRound}
                  error={errors.otp?.message}
                />
              )}
            />

            <PrimaryButton
              title="verify code"
              onPress={handleSubmit(onSubmit)}
              loading={isLoading}
              style={styles.submitButton}
            />

            <Pressable
              onPress={handleResend}
              disabled={isLoading}
              accessibilityRole="button"
              style={styles.resendBtn}
            >
              <Text style={styles.resendText}>didn&apos;t receive it? resend code</Text>
            </Pressable>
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
  emailHighlight: {
    fontFamily: fontFamily.bodyBold,
    color: colors.text,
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
  infoBanner: {
    backgroundColor: withAlpha(colors.present, 0.2),
    borderWidth: 1,
    borderColor: colors.present,
    borderRadius: radii.input,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  infoBannerText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.text,
  },
  submitButton: {
    marginTop: spacing[2],
  },
  resendBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  resendText: {
    fontFamily: fontFamily.bodySemiBold,
    fontSize: fontSize.bodySmall,
    color: colors.primaryDeep,
  },
});
