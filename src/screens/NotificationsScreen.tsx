import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ClipboardCheck,
  CloudLightning,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react-native';

import { RoadAlertSettingsCard } from '../components/RoadStatusCard';
import { useActiveTour } from '../context/ActiveTourContext';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  loadNotificationPreferences,
  saveNotificationPreferences,
  subscribeNotificationPreferences,
  type GuideNotificationPreferences,
} from '../services/notificationPreferencesService';
import {
  cancelAllTripReportNotifications,
  cancelTomorrowDispatchNotification,
  getNativeNotificationPermissionStatus,
  isServerPushRegistered,
  registerDeviceForPushDispatch,
} from '../services/notificationService';
import {
  enableWebPushNotifications,
  getWebPushStatus,
  type WebPushStatus,
} from '../services/webPushService';
import { colors, sharedStyles, touchTarget } from '../theme';

export function NotificationsScreen() {
  const { profile } = useActiveTour();
  const [prefs, setPrefs] = useState<GuideNotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<keyof GuideNotificationPreferences | null>(null);

  const [nativePerm, setNativePerm] = useState<
    'granted' | 'denied' | 'undetermined' | 'unsupported'
  >('undetermined');
  const [serverPushActive, setServerPushActive] = useState(false);
  const [nativeBusy, setNativeBusy] = useState(false);

  const [webPushStatus, setWebPushStatus] = useState<WebPushStatus>('unsupported');
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [webPushMessage, setWebPushMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [loadedPrefs, pushReg, permStatus, wpStatus] = await Promise.all([
        loadNotificationPreferences(),
        isServerPushRegistered(),
        getNativeNotificationPermissionStatus(),
        getWebPushStatus(),
      ]);
      if (!active) return;
      setPrefs(loadedPrefs);
      setServerPushActive(pushReg);
      setNativePerm(permStatus);
      setWebPushStatus(wpStatus);
    })();
    const unsub = subscribeNotificationPreferences((next) => {
      if (active) setPrefs(next);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const handleTogglePref = useCallback(
    async (key: keyof GuideNotificationPreferences, nextValue: boolean) => {
      const nextPrefs: GuideNotificationPreferences = {
        ...prefs,
        [key]: nextValue,
      };
      setPrefs(nextPrefs);
      setSavingKey(key);
      setSyncNote(null);

      try {
        if (!nextValue && key === 'eveningDispatch') {
          await cancelTomorrowDispatchNotification();
        }
        if (!nextValue && key === 'tripReportReminders') {
          await cancelAllTripReportNotifications();
        }

        const { synced } = await saveNotificationPreferences(nextPrefs, profile);
        setSyncNote(
          synced
            ? 'Saved and synced to dispatch server.'
            : 'Saved on this device (syncs automatically when online).'
        );
      } finally {
        setSavingKey(null);
      }
    },
    [prefs, profile]
  );

  const handleSyncNativePush = async () => {
    if (Platform.OS === 'web' || nativeBusy) return;
    setNativeBusy(true);
    setSyncNote(null);
    try {
      const ok = await registerDeviceForPushDispatch(profile, true, true);
      const [permStatus, pushReg] = await Promise.all([
        getNativeNotificationPermissionStatus(),
        isServerPushRegistered(),
      ]);
      setNativePerm(permStatus);
      setServerPushActive(pushReg);
      if (ok) {
        setSyncNote('Push notifications synced for this device.');
      } else if (permStatus === 'denied') {
        setSyncNote('Notifications are blocked in Android settings.');
      } else {
        setSyncNote('Could not reach dispatch server right now — try again when online.');
      }
    } finally {
      setNativeBusy(false);
    }
  };

  const handleEnableWebPush = async () => {
    if (Platform.OS !== 'web' || webPushBusy) return;
    setWebPushBusy(true);
    setWebPushMessage(null);
    try {
      const result = await enableWebPushNotifications(profile);
      setWebPushStatus(result.status);
      setWebPushMessage(result.message);
    } finally {
      setWebPushBusy(false);
    }
  };

  const anyScheduleOn =
    prefs.morningBriefing || prefs.eveningDispatch || prefs.tripReportReminders;

  return (
    <ScrollView
      style={sharedStyles.screen}
      contentContainerStyle={sharedStyles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* 1. Device Push Status */}
      {Platform.OS === 'web' ? (
        <View
          style={[
            sharedStyles.card,
            styles.cardGap,
            webPushStatus === 'active' && styles.activeStatusCard,
          ]}
        >
          <View style={styles.statusHeader}>
            <Bell
              color={webPushStatus === 'active' ? colors.success : colors.accent}
              size={20}
            />
            <View style={styles.statusTextCol}>
              <Text style={styles.statusTitle}>
                {webPushStatus === 'active'
                  ? 'Push Notifications Active'
                  : 'Device Push Setup'}
              </Text>
              <Text style={styles.statusSub}>
                {webPushStatus === 'needs_home_screen'
                  ? 'On iPhone: tap Share → Add to Home Screen, then open TO Guides from the Home Screen icon to enable push notifications.'
                  : webPushStatus === 'denied'
                    ? 'Notifications are blocked for this site. Re-enable them in your browser / iPhone settings.'
                    : webPushStatus === 'unsupported'
                      ? 'This browser does not support Web Push (requires iOS 16.4+ Home Screen app or Chrome/Safari).'
                      : webPushStatus === 'active'
                        ? 'This device is registered for live server push. Choose which alerts you want below.'
                        : 'Allow push notifications on this device so your selected alerts below can arrive.'}
              </Text>
            </View>
          </View>

          {webPushStatus === 'prompt' || webPushStatus === 'active' ? (
            <Pressable
              onPress={() => void handleEnableWebPush()}
              disabled={webPushBusy}
              style={({ pressed }) => [
                touchTarget,
                webPushStatus === 'active' ? styles.resyncBtn : styles.enableBtn,
                pressed && styles.pressed,
              ]}
            >
              {webPushBusy ? (
                <ActivityIndicator
                  color={webPushStatus === 'active' ? colors.text : colors.background}
                  size="small"
                />
              ) : (
                <RefreshCw
                  color={webPushStatus === 'active' ? colors.text : colors.background}
                  size={16}
                />
              )}
              <Text
                style={
                  webPushStatus === 'active' ? styles.resyncBtnText : styles.enableBtnText
                }
              >
                {webPushStatus === 'active'
                  ? 'Re-sync Push Registration'
                  : 'Enable Push Notifications'}
              </Text>
            </Pressable>
          ) : null}

          {webPushMessage ? <Text style={styles.feedbackText}>{webPushMessage}</Text> : null}
        </View>
      ) : (
        <View
          style={[
            sharedStyles.card,
            styles.cardGap,
            serverPushActive && nativePerm === 'granted' && styles.activeStatusCard,
          ]}
        >
          <View style={styles.statusHeader}>
            {serverPushActive && nativePerm === 'granted' ? (
              <CheckCircle2 color={colors.success} size={20} />
            ) : nativePerm === 'denied' ? (
              <BellOff color={colors.warning} size={20} />
            ) : (
              <Bell color={colors.accent} size={20} />
            )}
            <View style={styles.statusTextCol}>
              <Text style={styles.statusTitle}>
                {serverPushActive && nativePerm === 'granted'
                  ? 'Live Push Active'
                  : nativePerm === 'denied'
                    ? 'Notifications Blocked on Device'
                    : 'Enable Push Notifications'}
              </Text>
              <Text style={styles.statusSub}>
                {serverPushActive && nativePerm === 'granted'
                  ? `Registered as ${profile.initials || 'Guide'} · Choose which notifications you want below.`
                  : nativePerm === 'denied'
                    ? 'Turn on notifications for TO Guides in Android system settings to receive alerts.'
                    : 'Tap below to register this phone for live schedule, report, and road alerts.'}
              </Text>
            </View>
          </View>

          {nativePerm === 'denied' ? (
            <Pressable
              onPress={() => void Linking.openSettings()}
              style={({ pressed }) => [touchTarget, styles.enableBtn, pressed && styles.pressed]}
            >
              <Bell color={colors.background} size={17} />
              <Text style={styles.enableBtnText}>Open System Notification Settings</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void handleSyncNativePush()}
              disabled={nativeBusy}
              style={({ pressed }) => [
                touchTarget,
                serverPushActive ? styles.resyncBtn : styles.enableBtn,
                pressed && styles.pressed,
              ]}
            >
              {nativeBusy ? (
                <ActivityIndicator
                  color={serverPushActive ? colors.text : colors.background}
                  size="small"
                />
              ) : (
                <RefreshCw
                  color={serverPushActive ? colors.text : colors.background}
                  size={16}
                />
              )}
              <Text style={serverPushActive ? styles.resyncBtnText : styles.enableBtnText}>
                {serverPushActive ? 'Re-sync Push Registration' : 'Enable Push Notifications'}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* 2. Daily & Tour Notification Switches */}
      <View style={[sharedStyles.card, styles.cardGap]}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.cardHeader}>DAILY & TOUR NOTIFICATIONS</Text>
          <Text style={styles.sectionBadge}>
            {anyScheduleOn ? 'ACTIVE' : 'PAUSED'}
          </Text>
        </View>

        <ToggleRow
          icon={<Sun color={prefs.morningBriefing ? colors.accent : colors.textSecondary} size={19} />}
          title="Morning Briefing (08:30)"
          subtitle="Today's tours, weather & dressing summary before departure."
          value={prefs.morningBriefing}
          busy={savingKey === 'morningBriefing'}
          onValueChange={(v) => void handleTogglePref('morningBriefing', v)}
        />

        <View style={styles.divider} />

        <ToggleRow
          icon={<Moon color={prefs.eveningDispatch ? colors.ice : colors.textSecondary} size={19} />}
          title="Evening Schedule (18:30)"
          subtitle="Tomorrow's tours, base duty, or day off from Sheet 1.6."
          value={prefs.eveningDispatch}
          busy={savingKey === 'eveningDispatch'}
          onValueChange={(v) => void handleTogglePref('eveningDispatch', v)}
        />

        <View style={styles.divider} />

        <ToggleRow
          icon={
            <ClipboardCheck
              color={prefs.tripReportReminders ? colors.success : colors.textSecondary}
              size={19}
            />
          }
          title="Post-Trip Report Reminders"
          subtitle="Reminder after guided tours if the report hasn't been submitted yet."
          value={prefs.tripReportReminders}
          busy={savingKey === 'tripReportReminders'}
          onValueChange={(v) => void handleTogglePref('tripReportReminders', v)}
        />

        {syncNote ? <Text style={styles.feedbackText}>{syncNote}</Text> : null}
      </View>

      {/* 3. Vegvesen Road Alerts */}
      <RoadAlertSettingsCard />

      {/* 4. Future Alert Categories Placeholder */}
      <View style={styles.futureCard}>
        <CloudLightning color={colors.textSecondary} size={17} />
        <Text style={styles.futureText}>
          More alert types (severe weather, Kvaløya bridge gusts, avalanche level 3+) will appear
          here as they are added.
        </Text>
      </View>
    </ScrollView>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  value,
  busy,
  onValueChange,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  value: boolean;
  busy: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
    >
      <View style={styles.toggleIconWrap}>{icon}</View>
      <View style={styles.toggleTextCol}>
        <Text style={styles.toggleTitle}>{title}</Text>
        <Text style={styles.toggleSub}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={busy}
        trackColor={{ false: '#27272A', true: colors.accent }}
        thumbColor={value ? '#FFFFFF' : '#A1A1AA'}
        ios_backgroundColor="#27272A"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardGap: { gap: 10 },
  activeStatusCard: {
    borderColor: colors.success,
    backgroundColor: '#0A1C12',
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  statusTextCol: { flex: 1, gap: 2 },
  statusTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  statusSub: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  enableBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 14,
  },
  enableBtnText: { color: colors.background, fontSize: 14, fontWeight: '900' },
  resyncBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#12151C',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  resyncBtnText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeader: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  sectionBadge: {
    color: colors.accentSoft,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
    minHeight: 54,
  },
  toggleIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toggleTextCol: { flex: 1, gap: 2 },
  toggleTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  toggleSub: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  feedbackText: {
    color: colors.ice,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  futureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0E1116',
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  futureText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: { opacity: 0.75 },
});
