import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BookText,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';

import { GUIDE_MANUAL_FALLBACK } from '../data/guideManualFallback';
import {
  loadOfflineGuideManual,
  syncGuideManualFromServer,
} from '../services/guideManualService';
import { colors, touchTarget } from '../theme';
import {
  searchGuideManual,
  type GuideManualCategory,
  type GuideManualDocument,
} from '../utils/guideManualParser';

const CATEGORY_TABS: { id: GuideManualCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'trips', label: 'Trips' },
  { id: 'safety', label: 'Safety' },
  { id: 'gear', label: 'Gear & Cars' },
  { id: 'routines', label: 'Routines' },
  { id: 'general', label: 'General' },
];

const CATEGORY_LABELS: Record<GuideManualCategory, string> = {
  trips: 'TRIPS',
  safety: 'SAFETY',
  gear: 'GEAR & CARS',
  routines: 'ROUTINES',
  general: 'GENERAL',
};

function categoryColor(cat: GuideManualCategory): string {
  switch (cat) {
    case 'safety':
      return colors.danger;
    case 'trips':
      return colors.accent;
    case 'gear':
      return colors.warning;
    case 'routines':
      return colors.success;
    default:
      return colors.ice;
  }
}

export function CompanyManualView() {
  const [doc, setDoc] = useState<GuideManualDocument>(GUIDE_MANUAL_FALLBACK);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GuideManualCategory | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadOfflineGuideManual().then((loaded) => {
      if (active) setDoc(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await syncGuideManualFromServer(doc);
      setDoc(res.document);
      setSyncMessage(res.message);
    } finally {
      setSyncing(false);
    }
  };

  const results = useMemo(
    () => searchGuideManual(doc.sections, query, category),
    [doc.sections, query, category]
  );

  const hasQuery = query.trim().length > 0;

  return (
    <View style={styles.wrap}>
      {/* Sync / Status Header */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <BookText color={colors.accent} size={20} />
          <View style={styles.headerCopy}>
            <Text style={styles.headerTitle}>{doc.title}</Text>
            <Text style={styles.headerSub}>
              {doc.lastReviewed ? `Reviewed ${doc.lastReviewed}` : `${doc.sections.length} sections`}
              {' · '}
              {doc.source === 'synced' ? 'Synced offline' : 'Offline ready'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSync()}
            disabled={syncing}
            style={({ pressed }) => [styles.syncBtn, pressed && styles.pressed]}
          >
            {syncing ? (
              <ActivityIndicator color={colors.background} size="small" />
            ) : (
              <RefreshCw color={colors.background} size={15} />
            )}
            <Text style={styles.syncBtnText}>{syncing ? 'Syncing' : 'Sync Doc'}</Text>
          </Pressable>
        </View>
        {syncMessage ? <Text style={styles.syncNotice}>{syncMessage}</Text> : null}
      </View>

      {/* Search Bar */}
      <View style={styles.searchWrap}>
        <Search color={colors.textSecondary} size={18} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search manual (lefse, skis, towing, ratio, 113…)"
          placeholderTextColor={colors.textSecondary}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {hasQuery ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={10}
            onPress={() => setQuery('')}
            style={styles.clearBtn}
          >
            <X color={colors.text} size={16} />
          </Pressable>
        ) : null}
      </View>

      {/* Category Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {CATEGORY_TABS.map((tab) => {
          const active = tab.id === category;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="button"
              onPress={() => setCategory(tab.id)}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Result count */}
      <Text style={styles.countText}>
        {hasQuery
          ? `${results.length} section${results.length === 1 ? '' : 's'} matching "${query.trim()}"`
          : `${results.length} section${results.length === 1 ? '' : 's'} · tap to read`}
      </Text>

      {/* Section Accordion List */}
      {results.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No matching manual sections</Text>
          <Text style={styles.emptySub}>
            Try another keyword or switch the category filter back to All.
          </Text>
        </View>
      ) : (
        results.map(({ section, matchCount, snippet }) => {
          const isOpen = openId === section.id;
          const catColor = categoryColor(section.category);

          return (
            <View
              key={section.id}
              style={[styles.sectionCard, isOpen && styles.sectionCardOpen]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setOpenId(isOpen ? null : section.id)}
                style={({ pressed }) => [
                  touchTarget,
                  styles.sectionHeaderPress,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.sectionHeaderTop}>
                  <View style={styles.sectionTitleWrap}>
                    <View style={styles.badgeRow}>
                      <Text style={[styles.catBadge, { color: catColor, borderColor: catColor }]}>
                        {CATEGORY_LABELS[section.category]}
                      </Text>
                      {hasQuery && matchCount > 0 ? (
                        <Text style={styles.matchBadge}>Match</Text>
                      ) : null}
                    </View>
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                  </View>
                  {isOpen ? (
                    <ChevronUp color={colors.accent} size={24} />
                  ) : (
                    <ChevronDown color={colors.textSecondary} size={24} />
                  )}
                </View>

                {!isOpen && snippet ? (
                  <Text
                    style={[styles.snippet, hasQuery && styles.snippetHighlight]}
                    numberOfLines={2}
                  >
                    {snippet}
                  </Text>
                ) : null}
              </Pressable>

              {isOpen ? (
                <View style={styles.sectionBody}>
                  {section.content.split(/\n{2,}/).map((para, idx) => (
                    <Text key={`${section.id}-p-${idx}`} style={styles.bodyText} selectable>
                      {para.trim()}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  headerCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerCopy: { flex: 1, gap: 2 },
  headerTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  headerSub: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minHeight: 38,
  },
  syncBtnText: { color: colors.background, fontSize: 12, fontWeight: '800' },
  syncNotice: {
    color: colors.accentSoft,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    paddingVertical: 10,
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#1F2937',
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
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
  countText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 2,
  },
  emptyBox: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 18,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  emptySub: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  sectionCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sectionCardOpen: {
    borderColor: colors.accent,
  },
  sectionHeaderPress: {
    width: '100%',
    alignItems: 'stretch',
    gap: 6,
  },
  sectionHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionTitleWrap: { flex: 1, gap: 4 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  catBadge: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  matchBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.background,
    backgroundColor: colors.accent,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
  },
  snippet: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  snippetHighlight: {
    color: colors.ice,
  },
  sectionBody: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 10,
  },
  bodyText: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  pressed: { opacity: 0.78 },
});
