import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PendingAccountSwitch } from '../store/authStore';
import { colors, fontFamily, fontSize, lineHeight, radii, spacing, withAlpha } from '../theme';
import { PrimaryButton, SecondaryButton } from './ui/Button';

interface AccountSwitchGuardProps {
  pending: PendingAccountSwitch;
  loading?: boolean;
  onDiscardAndSwitch: () => void;
  onCancel: () => void;
}

export function AccountSwitchGuard({
  pending,
  loading = false,
  onDiscardAndSwitch,
  onCancel,
}: AccountSwitchGuardProps) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>unsaved data for {pending.prevEmail}</Text>
      <Text style={styles.body}>
        you have {pending.pendingCount} unsynced local change
        {pending.pendingCount === 1 ? '' : 's'}. switching to{' '}
        {pending.nextUser.email} will discard those local changes, or cancel to
        sign back into {pending.prevEmail}.
      </Text>
      <View style={styles.actions}>
        <SecondaryButton
          title="keep & cancel"
          onPress={onCancel}
          disabled={loading}
          style={styles.btn}
        />
        <PrimaryButton
          title="discard & switch"
          onPress={onDiscardAndSwitch}
          loading={loading}
          style={styles.btn}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: withAlpha(colors.warning, 0.2),
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.warning,
    padding: spacing[4],
    gap: spacing[3],
  },
  title: {
    fontFamily: fontFamily.bodyBold,
    fontSize: fontSize.body,
    color: colors.text,
  },
  body: {
    fontFamily: fontFamily.body,
    fontSize: fontSize.bodySmall,
    lineHeight: lineHeight.body,
    color: colors.textMuted,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing[3],
  },
  btn: {
    flex: 1,
  },
});
