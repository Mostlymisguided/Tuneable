import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mediaAPI } from '@/src/api/media';
import { getApiErrorMessage } from '@/src/lib/apiError';
import { formatTuneBytes } from '@/src/lib/format';
import {
  TIP_PROJECTION_PERIODS,
  formatRank,
  normalizeProjectionPeriod,
  projectionPeriodLabel,
  requiredTipPence,
  type TipProjection,
  type TipProjectionPeriod,
} from '@/src/lib/tipProjection';
import { colors } from '@/src/theme/colors';

const PRESET_RANKS = [1, 3, 10];

function pounds(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

type Props = {
  mediaId: string;
  tipPounds: number;
  minTipPounds: number;
  tags: string[];
  placeId?: string | null;
  placeLabel?: string | null;
  initialPeriod?: string | null;
  onSetAmount: (pounds: number) => void;
  onClose: () => void;
};

export function TipProjectionPanel({
  mediaId,
  tipPounds,
  minTipPounds,
  tags,
  placeId,
  placeLabel,
  initialPeriod,
  onSetAmount,
  onClose,
}: Props) {
  const [period, setPeriod] = useState<TipProjectionPeriod>(normalizeProjectionPeriod(initialPeriod));
  const [aimRowId, setAimRowId] = useState('global');
  const [aimRank, setAimRank] = useState(1);
  const [rankDraft, setRankDraft] = useState('1');
  const [projection, setProjection] = useState<TipProjection | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const tagsKey = tags.join('\u0000');
  const tipPence = Math.max(0, Math.round((Number(tipPounds) || 0) * 100));
  const aimRankParam = PRESET_RANKS.includes(aimRank) ? undefined : aimRank;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const data = await mediaAPI.previewTipPlacement(mediaId, {
          tipPence,
          timePeriod: period,
          tags,
          placeId: placeId || null,
          placeLabel: placeLabel || null,
          aimRank: aimRankParam,
        });
        if (!cancelled) setProjection(data);
      } catch (err) {
        if (!cancelled) {
          setProjection(null);
          setError(getApiErrorMessage(err, 'Could not price this tip'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // tagsKey stands in for the tags array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId, tipPence, period, tagsKey, placeId, placeLabel, aimRankParam]);

  const rows = projection?.rows || [];
  const aimChoices = rows.filter((row) => row.counts);
  const aimRow = aimChoices.find((row) => row.id === aimRowId) || aimChoices[0] || null;
  const periodLabel = projectionPeriodLabel(period);

  useEffect(() => {
    if (aimRow && aimRow.id !== aimRowId) setAimRowId(aimRow.id);
  }, [aimRow, aimRowId]);

  const cutoffPending = Boolean(
    aimRow && loading && !aimRow.cutoffs.some((item) => item.rank === aimRank)
  );
  const aim = useMemo(() => {
    if (!aimRow || !projection || cutoffPending) return null;
    const cutoff = aimRow.cutoffs.find((item) => item.rank === aimRank) || null;
    const priced = requiredTipPence({
      currentRank: aimRow.currentRank,
      currentPence: aimRow.currentPence,
      targetRank: aimRank,
      occupantPence: cutoff?.pence ?? null,
      minPence: Math.max(projection.minTipPence || 1, Math.round(minTipPounds * 100)),
    });
    return { ...priced, passTitle: cutoff?.title || null };
  }, [aimRow, aimRank, projection, minTipPounds, cutoffPending]);

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.title}>Where this tip lands</Text>
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Back to tip">
          <Ionicons name="close" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      <Text style={styles.note}>
        By tips, for {pounds(tipPence)}. TuneBytes chart position is not quoted.
      </Text>
      <View style={styles.periodRow}>
        {TIP_PROJECTION_PERIODS.map((item) => {
          const selected = period === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setPeriod(item.id)}
              style={[styles.periodChip, selected && styles.periodChipOn]}>
              <Text style={[styles.periodText, selected && styles.periodTextOn]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.accentLight} size="small" />
          <Text style={styles.note}>Checking the charts…</Text>
        </View>
      ) : null}
      {error && !loading ? <Text style={styles.error}>{error}</Text> : null}
      {projection ? (
        <>
          <Text style={styles.bytes}>
            This tip adds {formatTuneBytes(projection.tuneBytesNow)} TuneBytes now. Later tips from other people add growth.
          </Text>
          {rows.map((row) => (
            <View key={row.id} style={styles.row}>
              <View style={styles.rowCopy}>
                <Text style={styles.rowLabel}>
                  {row.label} · {periodLabel}
                </Text>
                {!row.counts && row.reason ? <Text style={styles.reason}>{row.reason}</Text> : null}
              </View>
              {row.counts ? (
                <Text style={styles.ranks}>
                  {formatRank(row.currentRank)} → {formatRank(row.projectedRank)}
                </Text>
              ) : null}
            </View>
          ))}
          {aimRow && aim ? (
            <View style={styles.aim}>
              <Text style={styles.aimTitle}>Aim for a rank</Text>
              <View style={styles.periodRow}>
                {aimChoices.map((row) => {
                  const selected = row.id === aimRow.id;
                  return (
                    <Pressable
                      key={row.id}
                      onPress={() => setAimRowId(row.id)}
                      style={[styles.periodChip, selected && styles.periodChipOn]}>
                      <Text style={[styles.periodText, selected && styles.periodTextOn]}>{row.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.periodRow}>
                {PRESET_RANKS.map((rank) => {
                  const selected = aimRank === rank;
                  return (
                    <Pressable
                      key={rank}
                      onPress={() => {
                        setAimRank(rank);
                        setRankDraft(String(rank));
                      }}
                      style={[styles.periodChip, selected && styles.periodChipOn]}>
                      <Text style={[styles.periodText, selected && styles.periodTextOn]}>#{rank}</Text>
                    </Pressable>
                  );
                })}
                <TextInput
                  value={rankDraft}
                  onChangeText={(value) => {
                    setRankDraft(value);
                    const next = Math.round(Number(value));
                    if (Number.isFinite(next) && next >= 1 && next <= 100) setAimRank(next);
                  }}
                  keyboardType="number-pad"
                  style={styles.rankInput}
                  accessibilityLabel="Rank"
                />
              </View>
              <Text style={styles.aimBody}>
                {aim.alreadyThere
                  ? `Already ${formatRank(aimRow.currentRank ?? aimRank)} on ${aimRow.label} ${periodLabel.toLowerCase()}.`
                  : `${pounds(aim.requiredPence)} to reach #${aimRank} on ${aimRow.label} ${periodLabel.toLowerCase()}${aim.passTitle ? `, passing ${aim.passTitle}` : ''}.`}
              </Text>
              <Pressable
                disabled={aim.alreadyThere || aim.requiredPence < 1}
                onPress={() => {
                  onSetAmount(aim.requiredPence / 100);
                  onClose();
                }}
                style={[styles.setBtn, (aim.alreadyThere || aim.requiredPence < 1) && styles.setBtnOff]}>
                <Text style={styles.setBtnText}>
                  {aim.alreadyThere ? 'Already there' : `Set tip to ${pounds(aim.requiredPence)}`}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  note: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  error: { color: '#fca5a5', fontSize: 13 },
  bytes: { color: '#e9d5ff', fontSize: 12, lineHeight: 17 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  periodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  periodChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.inputBg,
  },
  periodChipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  periodText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  periodTextOn: { color: '#fff' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowCopy: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: 14 },
  reason: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  ranks: { color: '#fff', fontSize: 14, fontVariant: ['tabular-nums'] },
  aim: {
    marginTop: 4,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(17, 24, 39, 0.8)',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  aimTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  aimBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  rankInput: {
    width: 56,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    color: colors.text,
    textAlign: 'center',
    backgroundColor: colors.inputBg,
  },
  setBtn: {
    alignSelf: 'flex-end',
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  setBtnOff: { opacity: 0.45 },
  setBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
