import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Bell,
  BookOpen,
  BookText,
  Bug,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Download,
  Sparkles,
} from 'lucide-react-native';

import { BugReportModal } from '../components/BugReportModal';
import { CompanyManualModal } from '../components/CompanyManualModal';
import { GuideManualModal } from '../components/GuideManualModal';
import { ReleaseNotesModal } from '../components/ReleaseNotesModal';
import { RoadAlertSettingsCard } from '../components/RoadStatusCard';
import { CONFIG } from '../config';
import { useActiveTour } from '../context/ActiveTourContext';
import { useTracking } from '../context/TrackingContext';
import {
  LATEST_RELEASE_NOTE,
  markLatestReleaseNoteSeen,
} from '../data/releaseNotes';
import {
  applyPendingUpdate,
  checkForUpdateManually,
  getInstalledUpdateInfo,
  subscribeUpdateReady,
} from '../services/appUpdateService';
import {
  getGuideProfile,
  saveGuideProfile,
  type ContractType,
  type GuideProfile,
} from '../services/googleSheetsService';
import {
  isServerPushRegistered,
  registerDeviceForPushDispatch,
} from '../services/notificationService';
import {
  enableWebPushNotifications,
  getWebPushStatus,
  syncWebPushIfGranted,
  type WebPushStatus,
} from '../services/webPushService';
import { colors, sharedStyles, touchTarget } from '../theme';
import { osloDateKey } from '../utils/format';

export function SettingsScreen() {
  const { reloadProfileAndCache, activeAssignment, selectedDate } = useActiveTour();
  const { trackingActive } = useTracking();
  const [initials, setInitials] = useState<string>(CONFIG.defaults.guideInitials);
  const [fullName, setFullName] = useState<string>(CONFIG.defaults.guideFullName);
  const [contractType, setContractType] = useState<ContractType>(CONFIG.defaults.contractType);
  const [defaultMountain, setDefaultMountain] = useState<string>(CONFIG.defaults.defaultMountain);
  const [saved, setSaved] = useState(false);
  const [showCompanyManual, setShowCompanyManual] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [showBugReport, setShowBugReport] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [serverPushActive, setServerPushActive] = useState(false);
  const [webPushStatus, setWebPushStatus] = useState<WebPushStatus>('unsupported');
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [webPushMessage, setWebPushMessage] = useState<string | null>(null);

  const updateInfo = getInstalledUpdateInfo();

  useEffect(() => subscribeUpdateReady(setUpdateReady), []);

  useEffect(() => {
    void (async () => {
      const [profile, pushReg, wpStatus] = await Promise.all([
        getGuideProfile(),
        isServerPushRegistered(),
        getWebPushStatus(),
      ]);
      setInitials(profile.initials);
      setFullName(profile.fullName);
      setContractType(profile.contractType);
      setDefaultMountain(profile.defaultMountain);
      setServerPushActive(pushReg);
      setWebPushStatus(wpStatus);
    })();
  }, []);

  const handleEnableWebPush = async () => {
    setWebPushBusy(true);
    setWebPushMessage(null);
    try {
      const currentProfile: GuideProfile = {
        initials: initials.trim() || CONFIG.defaults.guideInitials,
        fullName: fullName.trim() || CONFIG.defaults.guideFullName,
        contractType,
        defaultMountain,
      };
      const res = await enableWebPushNotifications(currentProfile);
      setWebPushStatus(res.status);
      setWebPushMessage(res.message);
    } finally {
      setWebPushBusy(false);
    }
  };

  const handleSave = async () => {
    const updated: GuideProfile = {
      initials: initials.trim() || CONFIG.defaults.guideInitials,
      fullName: fullName.trim() || CONFIG.defaults.guideFullName,
      contractType,
      defaultMountain,
    };
    await saveGuideProfile(updated);
    await reloadProfileAndCache();
    if (Platform.OS === 'web') {
      const ok = await syncWebPushIfGranted(updated, true);
      if (ok) {
        setWebPushStatus('active');
        setWebPushMessage('Profile & notifications updated.');
      }
    } else {
      const ok = await registerDeviceForPushDispatch(updated, true);
      setServerPushActive(ok);
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    if (Platform.OS !== 'web') {
      Alert.alert('Settings Saved', 'Profile preferences updated.');
    }
  };

  const handleCheckUpdate = async () => {
    if (updateReady) {
      if (trackingActive) {
        Alert.alert(
          'GPS Tracking Active',
          'Stop live GPS tracking before restarting to apply the update.'
        );
        return;
      }
      await applyPendingUpdate();
      return;
    }

    setCheckingUpdate(true);
    try {
      const result = await checkForUpdateManually();
      if (result === 'updated') {
        if (trackingActive) {
          Alert.alert(
            'Update Downloaded',
            'Saved and ready. Stop GPS tracking first, then tap Restart to apply.'
          );
        } else {
          Alert.alert(
            'Update Downloaded',
            'A new version of TO Guides is ready. Restart now to apply it?',
            [
              { text: 'Later', style: 'cancel' },
              { text: 'Restart Now', onPress: () => void applyPendingUpdate() },
            ]
          );
        }
      } else if (result === 'up_to_date') {
        Alert.alert('Up to Date', 'You already have the latest TO Guides update.');
      } else if (result === 'unavailable') {
        Alert.alert(
          'Updates Unavailable',
          'Over-the-air updates are only active in installed Play Store / EAS builds.'
        );
      } else {
        Alert.alert(
          'Check Failed',
          'Could not check for updates right now. Make sure you are online.'
        );
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <ScrollView style={sharedStyles.screen} contentContainerStyle={sharedStyles.content}>
      <Text style={sharedStyles.sectionTitle}>Guide Profile & Settings</Text>
      <Text style={sharedStyles.secondary}>
        Configure your identity and employment terms. The app uses these to scan the dispatch sheet and determine your days off.
      </Text>

      {/* 1. Identity Card */}
      <View style={[sharedStyles.card, styles.cardGap]}>
        <Text style={styles.cardHeader}>GUIDE IDENTITY</Text>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Initials on Schedule (e.g. Mh, He, To)</Text>
          <TextInput
            value={initials}
            onChangeText={setInitials}
            placeholder="Mh"
            placeholderTextColor={colors.textSecondary}
            style={styles.textInput}
            autoCapitalize="characters"
            maxLength={6}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Full Name on Roster (e.g. Michal, Tomas)</Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Michal"
            placeholderTextColor={colors.textSecondary}
            style={styles.textInput}
            autoCapitalize="words"
          />
        </View>
      </View>

      {/* 2. Employment Contract Type */}
      <View style={[sharedStyles.card, styles.cardGap]}>
        <Text style={styles.cardHeader}>EMPLOYMENT TYPE (DAYS-OFF LOGIC)</Text>
        <Text style={styles.caption}>
          Governs how staff columns (BQ–CY) interpret empty cells.
        </Text>

        <View style={styles.toggleGroup}>
          <Pressable
            onPress={() => setContractType('full-time')}
            style={[
              touchTarget,
              styles.contractBtn,
              contractType === 'full-time' && styles.contractBtnActive,
            ]}
          >
            <Building2
              color={contractType === 'full-time' ? colors.background : colors.text}
              size={20}
            />
            <View style={styles.contractTextCol}>
              <Text
                style={[
                  styles.contractTitle,
                  contractType === 'full-time' && styles.contractTextActive,
                ]}
              >
                Full-Time (100%)
              </Text>
              <Text
                style={[
                  styles.contractSub,
                  contractType === 'full-time' && styles.contractTextActive,
                ]}
              >
                Empty = Base Duty · Initials (Mh) = Day Off
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={() => setContractType('part-time')}
            style={[
              touchTarget,
              styles.contractBtn,
              contractType === 'part-time' && styles.contractBtnActive,
            ]}
          >
            <Clock
              color={contractType === 'part-time' ? colors.background : colors.text}
              size={20}
            />
            <View style={styles.contractTextCol}>
              <Text
                style={[
                  styles.contractTitle,
                  contractType === 'part-time' && styles.contractTextActive,
                ]}
              >
                Part-Time (20%)
              </Text>
              <Text
                style={[
                  styles.contractSub,
                  contractType === 'part-time' && styles.contractTextActive,
                ]}
              >
                Empty cell = Day Off
              </Text>
            </View>
          </Pressable>
        </View>
      </View>

      {/* 3. Mountain Preference */}
      <View style={[sharedStyles.card, styles.cardGap]}>
        <Text style={styles.cardHeader}>DEFAULT KVALØYA MOUNTAIN</Text>
        <View style={styles.toggleRow}>
          <Pressable
            onPress={() => setDefaultMountain('tverrfjellet')}
            style={[
              touchTarget,
              styles.mountainBtn,
              defaultMountain === 'tverrfjellet' && styles.mountainBtnActive,
            ]}
          >
            <Text
              style={[
                styles.mountainText,
                defaultMountain === 'tverrfjellet' && styles.mountainTextActive,
              ]}
            >
              Tverrfjellet (524m)
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setDefaultMountain('rundfjellet')}
            style={[
              touchTarget,
              styles.mountainBtn,
              defaultMountain === 'rundfjellet' && styles.mountainBtnActive,
            ]}
          >
            <Text
              style={[
                styles.mountainText,
                defaultMountain === 'rundfjellet' && styles.mountainTextActive,
              ]}
            >
              Rundfjellet (472m)
            </Text>
          </Pressable>
        </View>
      </View>

      {/* 4. Save Button */}
      <Pressable
        onPress={() => void handleSave()}
        style={({ pressed }) => [touchTarget, styles.saveBtn, pressed && styles.pressed]}
      >
        <Check color={colors.background} size={22} strokeWidth={3} />
        <Text style={styles.saveBtnText}>{saved ? 'Preferences Saved!' : 'Save Settings'}</Text>
      </Pressable>

      {/* 4b. Web / iPhone PWA Push Notifications */}
      {Platform.OS === 'web' ? (
        <View
          style={[
            sharedStyles.card,
            styles.cardGap,
            webPushStatus === 'active' && styles.webPushActiveCard,
          ]}
        >
          <View style={styles.webPushHeader}>
            <Bell
              color={webPushStatus === 'active' ? colors.success : colors.accent}
              size={20}
            />
            <View style={styles.contractTextCol}>
              <Text style={styles.previewTitle}>
                {webPushStatus === 'active'
                  ? 'All Notifications Active'
                  : 'All Notifications'}
              </Text>
              <Text style={styles.previewSub}>
                {webPushStatus === 'needs_home_screen'
                  ? 'On iPhone: tap Share → Add to Home Screen, then open TO Guides from the Home Screen icon to enable notifications.'
                  : webPushStatus === 'denied'
                    ? 'Notifications are blocked for this site. Enable them in your iPhone / browser notification settings.'
                    : webPushStatus === 'unsupported'
                      ? 'This browser does not support Web Push (requires iOS 16.4+ Home Screen app or Chrome/Safari).'
                      : webPushStatus === 'active'
                        ? 'This device receives the 08:30 morning briefing, 18:30 tomorrow schedule, and post-trip report reminders.'
                        : 'Tap below to allow the 08:30 morning briefing, 18:30 tomorrow schedule, and post-trip report reminders.'}
              </Text>
            </View>
          </View>

          {webPushStatus === 'prompt' || webPushStatus === 'active' ? (
            <Pressable
              onPress={() => void handleEnableWebPush()}
              disabled={webPushBusy}
              style={({ pressed }) => [
                touchTarget,
                webPushStatus === 'active' ? styles.webPushResyncBtn : styles.webPushEnableBtn,
                pressed && styles.pressed,
              ]}
            >
              {webPushBusy ? (
                <ActivityIndicator
                  color={webPushStatus === 'active' ? colors.text : colors.background}
                  size="small"
                />
              ) : (
                <Bell
                  color={webPushStatus === 'active' ? colors.text : colors.background}
                  size={18}
                />
              )}
              <Text
                style={
                  webPushStatus === 'active'
                    ? styles.webPushResyncText
                    : styles.webPushEnableText
                }
              >
                {webPushStatus === 'active'
                  ? 'Re-sync Notifications'
                  : 'Enable All Notifications'}
              </Text>
            </Pressable>
          ) : null}

          {webPushMessage ? <Text style={styles.webPushFeedback}>{webPushMessage}</Text> : null}
        </View>
      ) : null}

      {/* 4c. Vegvesen Road Status Notification Switches (Auto Assigned Tour vs Manual Routes) */}
      <RoadAlertSettingsCard />

      {/* 5. Tromsø Outdoor Company Guide Manual */}
      <Pressable
        onPress={() => setShowCompanyManual(true)}
        style={({ pressed }) => [
          sharedStyles.card,
          styles.manualBtn,
          pressed && styles.pressed,
        ]}
      >
        <BookText color={colors.accent} size={20} />
        <View style={styles.contractTextCol}>
          <Text style={styles.previewTitle}>Company Guide Manual</Text>
          <Text style={styles.previewSub}>
            Searchable Tromsø Outdoor handbook (offline + Google Doc sync)
          </Text>
        </View>
        <ChevronRight color={colors.textSecondary} size={20} />
      </Pressable>

      {/* 6. App Help & Features */}
      <Pressable
        onPress={() => setShowManual(true)}
        style={({ pressed }) => [
          sharedStyles.card,
          styles.manualBtn,
          pressed && styles.pressed,
        ]}
      >
        <BookOpen color={colors.accent} size={20} />
        <View style={styles.contractTextCol}>
          <Text style={styles.previewTitle}>App Help & Features</Text>
          <Text style={styles.previewSub}>
            App onboarding, status colors, GPS pacing & tips
          </Text>
        </View>
        <ChevronRight color={colors.textSecondary} size={20} />
      </Pressable>

      {/* 6b. Check / Apply App Updates (native) or Reload Web App (web) */}
      {Platform.OS === 'web' ? (
        <Pressable
          onPress={() => {
            if (typeof window !== 'undefined') {
              window.location.reload();
            }
          }}
          style={({ pressed }) => [
            sharedStyles.card,
            styles.manualBtn,
            pressed && styles.pressed,
          ]}
        >
          <Download color={colors.accent} size={20} />
          <View style={styles.contractTextCol}>
            <Text style={styles.previewTitle}>Reload Latest Web Version</Text>
            <Text style={styles.previewSub}>
              Refresh to pull the newest TO Guides web updates immediately
            </Text>
          </View>
          <ChevronRight color={colors.textSecondary} size={20} />
        </Pressable>
      ) : (
        <Pressable
          onPress={() => void handleCheckUpdate()}
          disabled={checkingUpdate}
          style={({ pressed }) => [
            sharedStyles.card,
            styles.manualBtn,
            updateReady && styles.updateReadyCard,
            pressed && styles.pressed,
          ]}
        >
          {checkingUpdate ? (
            <ActivityIndicator color={colors.accent} size="small" />
          ) : (
            <Download color={updateReady ? colors.ice : colors.accent} size={20} />
          )}
          <View style={styles.contractTextCol}>
            <Text style={[styles.previewTitle, updateReady && { color: colors.ice }]}>
              {updateReady ? 'Update Ready — Tap to Restart' : 'Check for App Updates'}
            </Text>
            <Text style={styles.previewSub}>
              {updateReady
                ? 'New version downloaded · Applies in ~1 second'
                : 'Pull the latest over-the-air update without waiting'}
            </Text>
          </View>
          <ChevronRight color={updateReady ? colors.ice : colors.textSecondary} size={20} />
        </Pressable>
      )}

      {/* 6b. What's New / Recent Updates */}
      {LATEST_RELEASE_NOTE ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setShowReleaseNotes(true);
            void markLatestReleaseNoteSeen();
          }}
          style={({ pressed }) => [
            sharedStyles.card,
            styles.manualBtn,
            pressed && styles.pressed,
          ]}
        >
          <Sparkles color={colors.accent} size={20} />
          <View style={styles.contractTextCol}>
            <Text style={styles.previewTitle}>What&apos;s New</Text>
            <Text style={styles.previewSub} numberOfLines={2}>
              {LATEST_RELEASE_NOTE.dateLabel} · {LATEST_RELEASE_NOTE.bannerHeadline}
            </Text>
          </View>
          <ChevronRight color={colors.textSecondary} size={20} />
        </Pressable>
      ) : null}

      {/* 7. Report a Bug / Feedback */}
      <Pressable
        accessibilityRole="button"
        onPress={() => setShowBugReport(true)}
        style={({ pressed }) => [
          sharedStyles.card,
          styles.manualBtn,
          pressed && styles.pressed,
        ]}
      >
        <Bug color={colors.accent} size={20} />
        <View style={styles.contractTextCol}>
          <Text style={styles.previewTitle}>Report a Bug / Feedback</Text>
          <Text style={styles.previewSub}>
            Auto-attaches your name, initials & v{CONFIG.app.version} ({Platform.OS})
          </Text>
        </View>
        <ChevronRight color={colors.textSecondary} size={20} />
      </Pressable>

      {/* 8. App & Integration Info */}
      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>
          {CONFIG.app.name} v{CONFIG.app.version}
        </Text>
        <Text style={styles.infoLine}>• Active Tab: {CONFIG.sheet.tabName}</Text>
        <Text style={styles.infoLine}>
          • Mode: {Platform.OS === 'web' ? 'Web / PWA (Offline Cache)' : 'Offline-First AsyncStorage'}
        </Text>
        <Text style={styles.infoLine}>
          • Notifications:{' '}
          {Platform.OS === 'web'
            ? webPushStatus === 'active'
              ? 'Active (Web Push)'
              : webPushStatus === 'needs_home_screen'
                ? 'Add to Home Screen on iPhone'
                : 'Not enabled yet'
            : serverPushActive
              ? 'Active (Live Server)'
              : 'Local Fallback'}
        </Text>
        <Text style={styles.infoLine}>• Weather API: MET Norway Locationforecast 2.0</Text>
        {updateInfo.shortId ? (
          <Text style={styles.infoLine}>
            • OTA Build: {updateInfo.shortId}
            {updateInfo.createdAtLabel ? ` (${updateInfo.createdAtLabel})` : ''}
          </Text>
        ) : null}
      </View>

      <CompanyManualModal
        visible={showCompanyManual}
        onClose={() => setShowCompanyManual(false)}
      />
      <GuideManualModal visible={showManual} onClose={() => setShowManual(false)} />
      <ReleaseNotesModal
        visible={showReleaseNotes}
        showHistory
        onClose={() => setShowReleaseNotes(false)}
      />
      <BugReportModal
        visible={showBugReport}
        guideName={fullName}
        initials={initials}
        versionPlatform={`${CONFIG.app.version} · ${Platform.OS}${updateInfo.shortId ? ` · ota-${updateInfo.shortId}` : ''}`}
        activeContext={
          activeAssignment
            ? `${osloDateKey(selectedDate)} · ${activeAssignment.tourName}`
            : null
        }
        onClose={() => setShowBugReport(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cardGap: { gap: 10 },
  cardHeader: { color: colors.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  caption: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  field: { gap: 6 },
  fieldLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  textInput: {
    minHeight: 52,
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  toggleGroup: { gap: 8 },
  contractBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    justifyContent: 'flex-start',
  },
  contractBtnActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  contractTextCol: { flex: 1 },
  contractTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  contractSub: { color: colors.textSecondary, fontSize: 12 },
  contractTextActive: { color: colors.background },
  toggleRow: { flexDirection: 'row', gap: 8 },
  mountainBtn: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
  },
  mountainBtnActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  mountainText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  mountainTextActive: { color: colors.background },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: 16,
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  saveBtnText: { color: colors.background, fontSize: 18, fontWeight: '800' },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  manualBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  updateReadyCard: {
    borderColor: colors.ice,
    backgroundColor: colors.iceDarkBg,
  },
  previewTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  previewSub: { color: colors.textSecondary, fontSize: 12 },
  webPushActiveCard: {
    borderColor: colors.success,
    backgroundColor: colors.successDarkBg,
  },
  webPushHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  webPushEnableBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  webPushEnableText: {
    color: colors.background,
    fontSize: 15,
    fontWeight: '800',
  },
  webPushResyncBtn: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  webPushResyncText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  webPushFeedback: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  infoCard: { alignItems: 'center', gap: 4, paddingVertical: 16 },
  infoTitle: { color: colors.textSecondary, fontSize: 13, fontWeight: '800' },
  infoLine: { color: colors.textSecondary, fontSize: 12 },
  pressed: { opacity: 0.75 },
});