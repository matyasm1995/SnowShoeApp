import { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, Clock, Copy, Phone, X } from 'lucide-react-native';

import { PRIMARY_TAXI_CONTACT } from '../data/contacts';
import { colors, touchTarget } from '../theme';

interface TaxiOrderModalProps {
  visible: boolean;
  tourLabel?: string | null;
  onClose: () => void;
}

export function TaxiOrderModal({
  visible,
  tourLabel,
  onClose,
}: TaxiOrderModalProps) {
  const [copied, setCopied] = useState(false);

  const canCopy =
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.writeText);

  useEffect(() => {
    if (!visible) setCopied(false);
  }, [visible]);

  const handleCopyCode = async () => {
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(PRIMARY_TAXI_CONTACT.companyCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors on restricted contexts
    }
  };

  const handleCall = () => {
    void Linking.openURL(`tel:${PRIMARY_TAXI_CONTACT.phone}`);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBadge}>
                <Phone color={colors.warning} size={18} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={styles.title}>Order Taxi</Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {tourLabel || PRIMARY_TAXI_CONTACT.name}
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
            <Text style={styles.explanation}>
              Taxi is planned as transport for this tour, so you need to order it
              yourself. Tell {PRIMARY_TAXI_CONTACT.name} to charge Tromsø Outdoor
              using the company code below.
            </Text>

            <View style={styles.timingCard}>
              <View style={styles.timingHeader}>
                <Clock color={colors.ice} size={14} />
                <Text style={styles.timingHeaderText}>WHEN TO ORDER</Text>
              </View>

              <View style={styles.timingRow}>
                <Text style={styles.timingLabel}>Call to order</Text>
                <Text style={styles.timingDetail}>
                  ~1 hour before the tour (guest numbers can still change until then).
                </Text>
              </View>

              <View style={styles.timingRow}>
                <Text style={styles.timingLabel}>Pickup (start)</Text>
                <Text style={styles.timingDetail}>
                  5–10 minutes after the tour starts.
                </Text>
              </View>

              <View style={styles.timingRow}>
                <Text style={styles.timingLabel}>Pickup (return)</Text>
                <Text style={styles.timingDetail}>
                  20–25 min before tour end on Kvaløya (incl. Storelva) · 10–15 min before on Tromsøya.
                </Text>
              </View>

              <View style={styles.timingRow}>
                <Text style={styles.timingLabel}>Cancellation</Text>
                <Text style={styles.timingDetail}>
                  Must be cancelled more than 30 minutes before pickup.
                </Text>
              </View>
            </View>

            <View style={styles.codeCard}>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>COMPANY CODE</Text>
                <Text style={styles.codeValue} selectable>
                  {PRIMARY_TAXI_CONTACT.companyCode}
                </Text>
              </View>
              {canCopy ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCopyCode()}
                  style={({ pressed }) => [
                    styles.copyBtn,
                    copied && styles.copyBtnDone,
                    pressed && styles.pressed,
                  ]}
                >
                  {copied ? (
                    <Check color={colors.success} size={16} />
                  ) : (
                    <Copy color={colors.ice} size={16} />
                  )}
                  <Text
                    style={[styles.copyBtnText, copied && { color: colors.success }]}
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={handleCall}
              style={({ pressed }) => [
                touchTarget,
                styles.callBtn,
                pressed && styles.pressed,
              ]}
            >
              <Phone color={colors.background} size={18} />
              <Text style={styles.callBtnText}>
                Call {PRIMARY_TAXI_CONTACT.displayPhone}
              </Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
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
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomColor: colors.borderSubtle,
    borderBottomWidth: 1,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: { flex: 1, gap: 1 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 14,
  },
  explanation: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  timingCard: {
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  timingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timingHeaderText: {
    color: colors.ice,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  timingRow: {
    gap: 2,
  },
  timingLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
  },
  timingDetail: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  codeInfo: { gap: 2 },
  codeLabel: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  codeValue: {
    color: colors.accentSoft,
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  copyBtnDone: {
    backgroundColor: colors.successDarkBg,
    borderColor: colors.success,
  },
  copyBtnText: {
    color: colors.ice,
    fontSize: 13,
    fontWeight: '800',
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  callBtnText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: { opacity: 0.75 },
});
