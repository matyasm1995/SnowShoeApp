import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

export function TripStatsScreen() {
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Guide Trip Statistics</Text>
      <Text style={styles.sub}>
        Open /stats on the web dashboard from a laptop browser to view full-season statistics and
        export CSV tables.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
  },
  sub: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 340,
  },
});
