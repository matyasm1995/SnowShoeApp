import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react-native';

import { LEFSE_INFO, LEFSE_LABEL_IMAGE } from '../data/lefseAllergens';
import { colors } from '../theme';

interface LefseAllergensModalProps {
  visible: boolean;
  onClose: () => void;
}

export function LefseAllergensModal({ visible, onClose }: LefseAllergensModalProps) {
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
            <View style={styles.headerTextCol}>
              <Text style={styles.title} numberOfLines={1}>
                Lefse Ingredients & Allergens
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {LEFSE_INFO.productName} · {LEFSE_INFO.producer}
              </Text>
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
            {/* Allergen Warning Box */}
            <View style={styles.allergenCard}>
              <View style={styles.allergenHeader}>
                <AlertTriangle color={colors.warning} size={16} />
                <Text style={styles.allergenHeading}>CONTAINS MAJOR ALLERGENS</Text>
              </View>
              <View style={styles.badgeRow}>
                {LEFSE_INFO.allergens.map((item) => (
                  <View key={item.id} style={styles.allergenBadge}>
                    <Text style={styles.allergenBadgeText}>{item.label}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.allergenDetailsList}>
                {LEFSE_INFO.allergens.map((item) => (
                  <Text key={item.id} style={styles.allergenDetailLine}>
                    <Text style={styles.boldText}>{item.label}: </Text>
                    {item.detail}
                  </Text>
                ))}
              </View>
            </View>

            {/* Guest Quick FAQ */}
            <View style={styles.infoCard}>
              <View style={styles.infoHeader}>
                <CheckCircle2 color={colors.ice} size={15} />
                <Text style={styles.infoHeading}>GUEST DIETARY FAQ</Text>
              </View>
              {LEFSE_INFO.quickFacts.map((fact, idx) => (
                <Text key={idx} style={styles.factLine}>
                  • {fact}
                </Text>
              ))}
            </View>

            {/* English Ingredients */}
            <View style={styles.infoCard}>
              <Text style={styles.labelHeading}>INGREDIENTS (ENGLISH)</Text>
              <Text style={styles.bodyText} selectable>
                {LEFSE_INFO.ingredientsEn}
              </Text>
            </View>

            {/* Original Norwegian Label Text */}
            <View style={styles.infoCard}>
              <Text style={styles.labelHeading}>ORIGINAL NORWEGIAN LABEL</Text>
              <Text style={styles.bodyText} selectable>
                {LEFSE_INFO.ingredientsNo}
              </Text>
              <Text style={styles.producerFoot}>{LEFSE_INFO.producerLocation}</Text>
            </View>

            {/* Real Label Photo */}
            <View style={styles.photoCard}>
              <Text style={styles.labelHeading}>PACKAGING LABEL PHOTO</Text>
              <Image
                source={LEFSE_LABEL_IMAGE}
                style={styles.labelPhoto}
                resizeMode="contain"
              />
            </View>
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
    maxHeight: '88%',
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
  headerTextCol: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  subtitle: { color: colors.accentSoft, fontSize: 12, fontWeight: '700' },
  closeBtn: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
  body: { padding: 14, gap: 10, paddingBottom: 30 },
  allergenCard: {
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  allergenHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  allergenHeading: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  allergenBadge: {
    backgroundColor: '#7C2D12',
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  allergenBadgeText: { color: '#FEF3C7', fontSize: 12, fontWeight: '800' },
  allergenDetailsList: { gap: 4 },
  allergenDetailLine: { color: colors.text, fontSize: 13, lineHeight: 18 },
  boldText: { fontWeight: '800', color: '#FDE68A' },
  infoCard: {
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    gap: 5,
  },
  infoHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoHeading: {
    color: colors.ice,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  labelHeading: {
    color: colors.accentSoft,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  factLine: { color: colors.text, fontSize: 13, lineHeight: 19 },
  bodyText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  producerFoot: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  photoCard: {
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  labelPhoto: {
    width: '100%',
    height: 240,
    borderRadius: 8,
    backgroundColor: '#000',
  },
});
