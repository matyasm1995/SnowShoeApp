import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Bug, Check, ExternalLink, Send, X } from 'lucide-react-native';

import {
  BUG_REPORT_SCREENS,
  BUG_REPORT_TYPES,
  buildPrefilledBugFormUrl,
  submitBugReport,
  type BugReportPayload,
} from '../services/bugReportService';
import { colors, touchTarget } from '../theme';

interface Props {
  visible: boolean;
  guideName: string;
  initials: string;
  versionPlatform: string;
  activeContext?: string | null;
  onClose: () => void;
}

export function BugReportModal({
  visible,
  guideName,
  initials,
  versionPlatform,
  activeContext,
  onClose,
}: Props) {
  const [selectedType, setSelectedType] = useState<string>(BUG_REPORT_TYPES[0]);
  const [selectedScreen, setSelectedScreen] = useState<string>(BUG_REPORT_SCREENS[0]);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setSelectedType(BUG_REPORT_TYPES[0]);
      setSelectedScreen(BUG_REPORT_SCREENS[0]);
      setDescription('');
      setSubmitting(false);
      setSubmittedOk(false);
      setErrorText(null);
    }
  }, [visible]);

  const buildPayload = (): BugReportPayload => {
    const descTrimmed = description.trim();
    const fullDescription = activeContext
      ? `${descTrimmed}\n\n[Context: ${activeContext}]`
      : descTrimmed;

    return {
      guideName: guideName.trim() || initials.trim() || 'Unknown Guide',
      initials: initials.trim() || '-',
      versionPlatform,
      typeScreen: `${selectedType} · ${selectedScreen}`,
      description: fullDescription,
    };
  };

  const handleSubmit = async () => {
    if (description.trim().length < 4) {
      setErrorText('Please write a short description of what happened.');
      return;
    }

    setErrorText(null);
    setSubmitting(true);
    try {
      await submitBugReport(buildPayload());
      setSubmittedOk(true);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Network error';
      setErrorText(`Could not send right now (${detail}). You can retry or open the pre-filled form.`);
    } finally {
      setSubmitting(false);
    }
  };

  const openPrefilledForm = async () => {
    const url = buildPrefilledBugFormUrl(buildPayload());
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        await Linking.openURL(url);
      }
    } catch {
      Alert.alert('Could Not Open Form', 'Please check your internet connection.');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Bug color={colors.accent} size={20} />
              <Text style={styles.title}>Report a Bug / Feedback</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close bug report modal"
              hitSlop={10}
              onPress={onClose}
              style={styles.closeBtn}
            >
              <X color={colors.text} size={20} />
            </Pressable>
          </View>

          {submittedOk ? (
            <View style={styles.successBox}>
              <View style={styles.successIconWrap}>
                <Check color={colors.background} size={28} strokeWidth={3} />
              </View>
              <Text style={styles.successTitle}>Bug Report Sent!</Text>
              <Text style={styles.successSub}>
                Thanks {guideName || initials || 'guide'} — your report with app diagnostics (
                {versionPlatform}) has been logged.
              </Text>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [touchTarget, styles.doneBtn, pressed && styles.pressed]}
              >
                <Text style={styles.doneBtnText}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
            >
              {/* Auto-captured metadata card */}
              <View style={styles.metaCard}>
                <Text style={styles.metaHeading}>AUTO-ATTACHED INFO</Text>
                <Text style={styles.metaLine}>
                  Guide: <Text style={styles.metaVal}>{guideName || '—'}</Text> (
                  <Text style={styles.metaVal}>{initials || '—'}</Text>)
                </Text>
                <Text style={styles.metaLine}>
                  App: <Text style={styles.metaVal}>{versionPlatform}</Text>
                </Text>
                {activeContext ? (
                  <Text style={styles.metaLine} numberOfLines={1}>
                    Tour: <Text style={styles.metaVal}>{activeContext}</Text>
                  </Text>
                ) : null}
              </View>

              {/* Issue Type */}
              <View style={styles.section}>
                <Text style={styles.label}>ISSUE TYPE</Text>
                <View style={styles.chipsWrap}>
                  {BUG_REPORT_TYPES.map((t) => {
                    const active = selectedType === t;
                    return (
                      <Pressable
                        key={t}
                        onPress={() => setSelectedType(t)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {t}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Screen */}
              <View style={styles.section}>
                <Text style={styles.label}>WHERE IN THE APP?</Text>
                <View style={styles.chipsWrap}>
                  {BUG_REPORT_SCREENS.map((s) => {
                    const active = selectedScreen === s;
                    return (
                      <Pressable
                        key={s}
                        onPress={() => setSelectedScreen(s)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {s}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Description */}
              <View style={styles.section}>
                <Text style={styles.label}>WHAT HAPPENED?</Text>
                <TextInput
                  value={description}
                  onChangeText={(txt) => {
                    setDescription(txt);
                    if (errorText) setErrorText(null);
                  }}
                  placeholder="Describe the bug or idea (e.g. button didn't respond, wrong time shown...)"
                  placeholderTextColor={colors.textSecondary}
                  style={styles.textArea}
                  multiline
                  textAlignVertical="top"
                />
              </View>

              {errorText ? <Text style={styles.errorText}>{errorText}</Text> : null}

              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSubmit()}
                disabled={submitting}
                style={({ pressed }) => [
                  touchTarget,
                  styles.submitBtn,
                  submitting && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator color={colors.background} size="small" />
                ) : (
                  <Send color={colors.background} size={18} />
                )}
                <Text style={styles.submitBtnText}>
                  {submitting ? 'Sending Report…' : 'Send Bug Report'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => void openPrefilledForm()}
                style={({ pressed }) => [styles.fallbackLink, pressed && styles.pressed]}
              >
                <ExternalLink color={colors.textSecondary} size={14} />
                <Text style={styles.fallbackLinkText}>Open pre-filled Google Form in browser</Text>
              </Pressable>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.background,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingBottom: 22,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontSize: 17, fontWeight: '900' },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: { padding: 16, gap: 14 },
  metaCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  metaHeading: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  metaLine: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  metaVal: { color: colors.text, fontWeight: '800' },
  section: { gap: 8 },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
  },
  chipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTextActive: { color: colors.accentSoft, fontWeight: '800' },
  textArea: {
    minHeight: 110,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
  },
  errorText: { color: '#FCA5A5', fontSize: 13, fontWeight: '700' },
  submitBtn: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingHorizontal: 16,
  },
  disabledBtn: { opacity: 0.6 },
  submitBtnText: { color: colors.background, fontSize: 16, fontWeight: '900' },
  fallbackLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  fallbackLinkText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  successBox: {
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  successIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.success,
    justifyContent: 'center',
    alignItems: 'center',
  },
  successTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  successSub: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  doneBtn: {
    width: '100%',
    backgroundColor: colors.accent,
    borderRadius: 14,
    marginTop: 6,
  },
  doneBtnText: { color: colors.background, fontSize: 16, fontWeight: '900' },
  pressed: { opacity: 0.78 },
});
