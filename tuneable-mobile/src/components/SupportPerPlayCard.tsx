import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { userAPI } from '@/src/api/user';
import { formatPoundsFromPence } from '@/src/lib/format';
import {
  barWidthPercent,
  formatPencePerPlay,
  spotifyComparison,
  supportBars,
  supportFootnote,
  type SupportPerPlayReport,
} from '@/src/lib/supportPerPlay';
import { colors } from '@/src/theme/colors';

export function SupportPerPlayCard() {
  const [report, setReport] = useState<SupportPerPlayReport | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      userAPI
        .getSupportPerPlay()
        .then((data) => {
          if (!cancelled) setReport(data);
        })
        .catch(() => {
          if (!cancelled) setReport((current) => current);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [])
  );

  if (loading) {
    return (
      <View style={styles.card}>
        <Text style={styles.muted}>Loading your support rate…</Text>
      </View>
    );
  }

  if (!report) return null;

  const plays = report.user.qualifiedPlays;
  const hasPlays = plays > 0;
  const bars = supportBars(report);
  const max = Math.max(...bars.map((row) => row.pence ?? 0), 0);
  const comparison = spotifyComparison(report);
  const playLabel = plays === 1 ? 'play' : 'plays';

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Your support per play</Text>
      <Text style={styles.headline}>
        {hasPlays ? formatPencePerPlay(report.user.pencePerPlay) : '—'}
      </Text>
      <Text style={styles.body}>
        {hasPlays
          ? `Creators receive ${formatPencePerPlay(report.user.artistPencePerPlay)} (${report.artistSharePercent}%). Based on ${plays.toLocaleString()} ${playLabel}.`
          : 'Listen for 30 seconds to count a play. Listening is free. This rate is support, not a charge.'}
        {!hasPlays && report.user.activeTipPence > 0
          ? ` You've tipped ${formatPoundsFromPence(report.user.activeTipPence)} so far.`
          : ''}
      </Text>
      {comparison ? <Text style={styles.comparison}>{comparison}</Text> : null}
      {report.user.activeTipPence <= 0 ? (
        <Pressable
          onPress={() => router.push('/(tabs)/charts')}
          accessibilityRole="button"
          accessibilityLabel="Find something to tip">
          <Text style={styles.link}>Find something to tip</Text>
        </Pressable>
      ) : null}
      <View style={styles.bars}>
        {bars.map((row) => {
          const width = barWidthPercent(row.pence, max);
          const yours = row.id === 'you';
          return (
            <View key={row.id}>
              <View style={styles.barLabelRow}>
                <Text style={yours ? styles.barLabelYours : styles.barLabel}>{row.label}</Text>
                <Text style={styles.barValue}>{formatPencePerPlay(row.pence)}</Text>
              </View>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    yours ? styles.fillYours : styles.fillOther,
                    { width: `${width}%` },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>
      <Text style={styles.footnote}>{supportFootnote(report)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.35)',
    backgroundColor: 'rgba(17, 24, 39, 0.72)',
    padding: 16,
    gap: 6,
  },
  kicker: {
    color: colors.accentLight,
    fontSize: 13,
    fontWeight: '600',
  },
  headline: {
    color: colors.text,
    fontSize: 32,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  body: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  comparison: {
    marginTop: 4,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  link: {
    marginTop: 4,
    color: colors.accentLight,
    fontSize: 14,
    fontWeight: '700',
  },
  muted: {
    color: colors.textMuted,
    fontSize: 13,
  },
  bars: {
    marginTop: 8,
    gap: 8,
  },
  barLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  barLabel: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  barLabelYours: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  barValue: {
    color: colors.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.35)',
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: 4,
  },
  fillYours: {
    backgroundColor: '#c084fc',
  },
  fillOther: {
    backgroundColor: 'rgba(126, 34, 206, 0.85)',
  },
  footnote: {
    marginTop: 8,
    color: 'rgba(229, 231, 235, 0.45)',
    fontSize: 11,
    lineHeight: 16,
  },
});
