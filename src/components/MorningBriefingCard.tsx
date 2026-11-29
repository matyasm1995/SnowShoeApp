import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Sparkles,
  Sunrise,
} from 'lucide-react-native';

import {
  fetchMorningBriefingFromServer,
  loadCachedMorningBriefing,
} from '../services/morningBriefingService';
import { colors } from '../theme';
import type { MorningBriefingData } from '../utils/morningBriefingFallback';

interface Props {
  dateIso: string;
  initials: string;
  fullName: string;
  fallbackBriefing: MorningBriefingData;
}

export function MorningBriefingCard({
  dateIso,
  initials,
  fullName,
  fallbackBriefing,
}: Props) {
  const [serverBriefing, setServerBriefing] = useState<MorningBriefingData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let active = true;
    setServerBriefing(null);

    if (!initials.trim()) return;

    void (async () => {
      const cached = await loadCachedMorningBriefing(dateIso, initials);
      if (active && cached) {
        setServerBriefing(cached);
      }

      try {
        const res = await fetchMorningBriefingFromServer({
          dateIso,
          initials,
          fullName,
          forceRefresh: false,
        });
        if (active && res.supported && res.briefing) {
          setServerBriefing(res.briefing);
        }
      } catch {
        // Stay cleanly on cached or local smart-rules briefing
      }
    })();

    return () => {
      active = false;
    };
  }, [dateIso, initials, fullName]);

  const handleRefresh = async () => {
    if (refreshing || !initials.trim()) return;
    setRefreshing(true);
    try {
      const res = await fetchMorningBriefingFromServer({
        dateIso,
        initials,
        fullName,
        forceRefresh: true,
      });
      if (res.supported && res.briefing) {
        setServerBriefing(res.briefing);
      }
    } catch {
      // Keep existing briefing
    } finally {
      setRefreshing(false);
    }
  };

  const activeBriefing = serverBriefing ?? fallbackBriefing;
  const isAi = activeBriefing.source === 'ai';
  const highlights =
    activeBriefing.highlights.length > 0
      ? activeBriefing.highlights
      : fallbackBriefing.highlights;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setCollapsed((v) => !v)}
          style={styles.headerLeft}
        >
          {isAi ? (
            <Sparkles color={colors.accent} size={17} />
          ) : (
            <Sunrise color={colors.accent} size={17} />
          )}
          <Text style={styles.heading}>MORNING BRIEFING</Text>
          <View style={[styles.badge, isAi && styles.badgeAi]}>
            <Text style={[styles.badgeText, isAi && styles.badgeTextAi]}>
              {isAi ? 'AI' : 'SMART'}
            </Text>
          </View>
        </Pressable>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh morning briefing"
            hitSlop={8}
            onPress={() => void handleRefresh()}
            disabled={refreshing}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            {refreshing ? (
              <ActivityIndicator color={colors.accent} size="small" />
            ) : (
              <RefreshCw color={colors.textSecondary} size={15} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={collapsed ? 'Expand morning briefing' : 'Collapse morning briefing'}
            hitSlop={8}
            onPress={() => setCollapsed((v) => !v)}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            {collapsed ? (
              <ChevronDown color={colors.textSecondary} size={18} />
            ) : (
              <ChevronUp color={colors.textSecondary} size={18} />
            )}
          </Pressable>
        </View>
      </View>

      {!collapsed ? (
        <View style={styles.body}>
          <Text style={styles.message}>{activeBriefing.message}</Text>
          {highlights.length > 0 ? (
            <View style={styles.chipsRow}>
              {highlights.map((tag, idx) => (
                <View key={`${tag}-${idx}`} style={styles.tagPill}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#0C1622',
    borderColor: '#1E3A5F',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  heading: {
    color: colors.accentSoft,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  badge: {
    backgroundColor: '#172554',
    borderColor: '#3B82F6',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeAi: {
    backgroundColor: '#1E1B4B',
    borderColor: '#818CF8',
  },
  badgeText: {
    color: '#93C5FD',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  badgeTextAi: {
    color: '#C7D2FE',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: { gap: 8 },
  message: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagPill: {
    backgroundColor: '#09090B',
    borderColor: '#1E3A5F',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tagText: {
    color: colors.ice,
    fontSize: 11,
    fontWeight: '800',
  },
  pressed: { opacity: 0.72 },
});
