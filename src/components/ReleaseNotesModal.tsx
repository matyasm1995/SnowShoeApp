import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Sparkles, X } from 'lucide-react-native';

import {
  LATEST_RELEASE_NOTE,
  RELEASE_NOTES,
  type ReleaseNoteEntry,
} from '../data/releaseNotes';
import { colors, touchTarget } from '../theme';

interface ReleaseNotesModalProps {
  visible: boolean;
  onClose: () => void;
  showHistory?: boolean;
}

export function ReleaseNotesModal({
  visible,
  onClose,
  showHistory = false,
}: ReleaseNotesModalProps) {
  const entries: readonly ReleaseNoteEntry[] = showHistory
    ? RELEASE_NOTES
    : LATEST_RELEASE_NOTE
      ? [LATEST_RELEASE_NOTE]
      : [];

  if (entries.length === 0) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBadge}>
                <Sparkles color={colors.accent} size={18} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={styles.title} numberOfLines={1}>
                  {showHistory ? 'Recent Updates' : entries[0]!.title}
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {showHistory
                    ? `${entries.length} milestone update${entries.length === 1 ? '' : 's'}`
                    : entries[0]!.dateLabel}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <X color={colors.text} size={22} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {entries.map((entry, entryIdx) => (
              <View key={entry.id} style={styles.releaseBlock}>
                {showHistory ? (
                  <View style={styles.releaseDateRow}>
                    <Text style={styles.releaseDateLabel}>{entry.dateLabel}</Text>
                    {entryIdx === 0 ? (
                      <View style={styles.latestBadge}>
                        <Text style={styles.latestBadgeText}>LATEST</Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {entry.highlights.map((item, idx) => (
                  <View key={idx} style={styles.highlightCard}>
                    <Text style={styles.highlightTitle}>{item.title}</Text>
                    <Text style={styles.highlightDetail}>{item.detail}</Text>
                  </View>
                ))}
              </View>
            ))}

            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [touchTarget, styles.doneBtn, pressed && styles.pressed]}
            >
              <Text style={styles.doneBtnText}>Got it</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextCol: { flex: 1, gap: 1 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  subtitle: { color: colors.accentSoft, fontSize: 12, fontWeight: '700' },
  closeBtn: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
  body: { padding: 14, gap: 12, paddingBottom: 28 },
  releaseBlock: { gap: 8 },
  releaseDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  releaseDateLabel: {
    color: colors.accentSoft,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  latestBadge: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  latestBadgeText: {
    color: colors.accentSoft,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  highlightCard: {
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  highlightTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  highlightDetail: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  doneBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    minHeight: 48,
    marginTop: 4,
  },
  doneBtnText: { color: colors.background, fontSize: 15, fontWeight: '900' },
  pressed: { opacity: 0.75 },
});
