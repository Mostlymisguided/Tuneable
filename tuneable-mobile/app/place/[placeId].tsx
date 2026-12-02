import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ArtworkLoader } from '@/src/components/ArtworkCube';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { locationAPI } from '@/src/api/locations';
import { ListenStatePanel } from '@/src/components/ListenStatePanel';
import { listenStateLabel, listenStateTriggerLabel, type ListenState } from '@/src/lib/listenState';
import { mediaAPI } from '@/src/api/media';
import { ChartTrackRow } from '@/src/components/ChartTrackRow';
import { Screen } from '@/src/components/Screen';
import { UserAvatar } from '@/src/components/UserAvatar';
import { TipSheet } from '@/src/components/TipSheet';
import { useAuth } from '@/src/auth/AuthContext';
import { usePlayerDockState } from '@/src/hooks/usePlayerDock';
import { formatPoundsFromPence } from '@/src/lib/format';
import { getPlaceProfileHref } from '@/src/lib/location';
import { getCreatorDisplay, isUploadPlayable, mediaId } from '@/src/lib/media';
import { usePlayableOnly } from '@/src/hooks/usePlayableOnly';
import { buildChartRankMap } from '@/src/lib/playableFilterPref';
import { collectiveTypeLabel } from '@/src/lib/collectiveTypes';
import {
  CHART_SORT_OPTIONS,
  chartReleaseDate,
  chartSortLabel,
  DEFAULT_CHART_SORT,
  sortChartItems,
  type ChartSortKey,
} from '@/src/lib/chartSort';
import { getTagProfileHref } from '@/src/lib/tagNormalizer';
import { useMusicPlayerStore } from '@/src/stores/musicPlayerStore';
import { colors } from '@/src/theme/colors';
import { DEFAULT_COVER_ART, TIME_PERIODS, type ChartMediaItem, type TimePeriodKey } from '@/src/types/media';

function formatTimePeriodLabel(period: TimePeriodKey): string {
  return TIME_PERIODS.find((p) => p.key === period)?.label ?? period;
}

export default function PlaceProfileScreen() {
  const { placeId: placeIdParam } = useLocalSearchParams<{ placeId: string }>();
  const placeId =
    typeof placeIdParam === 'string' ? decodeURIComponent(placeIdParam) : '';
  const { user, updateBalance } = useAuth();
  const { contentPaddingBottom } = usePlayerDockState();
  const setQueueAndPlay = useMusicPlayerStore((s) => s.setQueueAndPlay);
  const { playableOnly, setPlayableOnly } = usePlayableOnly('chart');

  const [placeName, setPlaceName] = useState('Place');
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const [tipTotal, setTipTotal] = useState(0);
  const [total, setTotal] = useState(0);
  const [relatedPlaces, setRelatedPlaces] = useState<
    Array<{ placeId: string; name: string }>
  >([]);
  const [relatedTags, setRelatedTags] = useState<Array<{ name: string; slug: string }>>(
    []
  );
  const [venues, setVenues] = useState<
    Array<{
      _id: string;
      name: string;
      slug: string;
      type?: string | string[] | null;
      venueKind?: string | null;
      profilePicture?: string | null;
    }>
  >([]);
  const [media, setMedia] = useState<ChartMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tipTarget, setTipTarget] = useState<ChartMediaItem | null>(null);
  const [period, setPeriod] = useState<TimePeriodKey>('all-time');
  const [chartSort, setChartSort] = useState<ChartSortKey>(DEFAULT_CHART_SORT);
  const [showTimePanel, setShowTimePanel] = useState(false);
  const [showSortPanel, setShowSortPanel] = useState(false);
  const [listenState, setListenState] = useState<ListenState>('all');
  const [showListenPanel, setShowListenPanel] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (!placeId) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await locationAPI.getProfile(placeId, {
          limit: 50,
          timePeriod: period,
          sortBy: chartSort,
          listen: listenState !== 'all' ? listenState : undefined,
        });
        const place = data.place;
        setPlaceName(place?.name || place?.display || 'Place');
        if (place?.featureType === 'country') {
          setSubtitle(null);
        } else {
          const parts = [place?.region, place?.country].filter(Boolean);
          setSubtitle(parts.length ? parts.join(', ') : null);
        }
        setTipTotal(data.stats?.globalPlaceAggregate ?? 0);
        setTotal(data.pagination?.total ?? data.media?.length ?? 0);
        setRelatedPlaces(data.relatedPlaces || []);
        setRelatedTags(data.relatedTags || []);
        setVenues(data.venues || []);
        setMedia(data.media || []);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Place not found or failed to load.'
        );
        if (!isRefresh) {
          setMedia([]);
          setRelatedPlaces([]);
          setRelatedTags([]);
          setVenues([]);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [placeId, period, chartSort, listenState]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const sortedMedia = useMemo(
    () =>
      sortChartItems(media, chartSort, {
        getDate: (item) => item.createdAt || item.queuedAt,
        getReleaseDate: (item) => chartReleaseDate(item),
      }),
    [media, chartSort]
  );

  const chartRanks = useMemo(
    () => buildChartRankMap(sortedMedia, mediaId),
    [sortedMedia]
  );

  const displayedMedia = useMemo(
    () => (playableOnly ? sortedMedia.filter(isUploadPlayable) : sortedMedia),
    [playableOnly, sortedMedia]
  );

  const hiddenPlayableCount = sortedMedia.length - displayedMedia.length;

  const playableCount = useMemo(
    () => displayedMedia.filter(isUploadPlayable).length,
    [displayedMedia]
  );

  const mosaicCovers = useMemo(
    () =>
      media.slice(0, 4).map((item, index) => ({
        id: mediaId(item) || `${item.title || 'cover'}-${index}`,
        uri: item.coverArt || DEFAULT_COVER_ART,
      })),
    [media]
  );

  const onPlayItem = (item: ChartMediaItem) => {
    const playable = displayedMedia.filter(isUploadPlayable);
    const index = playable.findIndex((m) => mediaId(m) === mediaId(item));
    if (index < 0) {
      const fallback = displayedMedia.findIndex((m) => mediaId(m) === mediaId(item));
      void setQueueAndPlay(displayedMedia, Math.max(0, fallback));
      return;
    }
    void setQueueAndPlay(playable, index);
  };

  const onPlayQueue = () => {
    void setQueueAndPlay(displayedMedia, 0);
  };

  const onConfirmTip = async (amountPounds: number, tags: string[]) => {
    if (!tipTarget) return;
    const id = mediaId(tipTarget);
    if (!id) throw new Error('Missing media id');
    const res = await mediaAPI.placeGlobalBid(id, amountPounds, { tags });
    if (typeof res.updatedBalance === 'number') {
      updateBalance(res.updatedBalance);
    }
    void load(true);
    return res;
  };

  const listHeader = (
    <View style={styles.hero}>
      <View style={styles.mosaicWrap}>
        {mosaicCovers.length >= 4 ? (
          <View style={styles.mosaicGrid}>
            {mosaicCovers.map((cover) => (
              <Image key={cover.id} source={{ uri: cover.uri }} style={styles.mosaicTile} />
            ))}
          </View>
        ) : mosaicCovers.length > 0 ? (
          <Image source={{ uri: mosaicCovers[0].uri }} style={styles.mosaicSingle} />
        ) : (
          <View style={[styles.mosaicSingle, styles.mosaicFallback]}>
            <Ionicons name="location" size={42} color="#38bdf8" />
          </View>
        )}
      </View>

      <Text style={styles.eyebrow}>Place</Text>
      <Text style={styles.title}>{placeName}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

      <View style={styles.statChips}>
        <View style={styles.statChip}>
          <Ionicons name="musical-notes-outline" size={14} color={colors.textMuted} />
          <Text style={styles.statChipText}>
            {loading ? '…' : `${total} ${total === 1 ? 'track' : 'tracks'}`}
          </Text>
        </View>
        {!loading && tipTotal > 0 ? (
          <View style={styles.statChip}>
            <Ionicons name="cash-outline" size={14} color={colors.textMuted} />
            <Text style={styles.statChipText}>{formatPoundsFromPence(tipTotal)}</Text>
            <Text style={styles.statChipMuted}>
              {period === 'all-time'
                ? 'total support'
                : `${formatTimePeriodLabel(period).toLowerCase()} support`}
            </Text>
          </View>
        ) : null}
      </View>

      {!loading && relatedPlaces.length > 0 ? (
        <View style={styles.chipRow}>
          {relatedPlaces.map((related) => {
            const href = getPlaceProfileHref(related.placeId);
            if (!href) return null;
            return (
              <Pressable
                key={related.placeId}
                onPress={() => router.push(href as Href)}
                style={styles.placeChip}>
                <Ionicons name="location" size={12} color="#38bdf8" />
                <Text style={styles.placeChipText}>{related.name}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {!loading && relatedTags.length > 0 ? (
        <View style={styles.chipRow}>
          {relatedTags.map((related) => (
            <Pressable
              key={related.slug}
              onPress={() => router.push(getTagProfileHref(related.name) as Href)}
              style={styles.tagChip}>
              <Ionicons name="pricetag" size={12} color="#c084fc" />
              <Text style={styles.tagChipText}>{related.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!loading && venues.length > 0 ? (
        <View style={styles.chipRow}>
          {venues.map((venue) => {
            const typeLabel = collectiveTypeLabel(venue.type);
            return (
              <Pressable
                key={venue._id || venue.slug}
                onPress={() => router.push(`/collective/${venue.slug}` as Href)}
                style={styles.venueChip}
                accessibilityRole="button"
                accessibilityLabel={`${venue.name}, ${typeLabel}`}>
                <UserAvatar
                  name={venue.name}
                  profilePic={venue.profilePicture}
                  style={styles.venueAvatar}
                />
                <Text style={styles.venueChipText}>
                  {venue.name}
                  <Text style={styles.venueChipKind}> · {typeLabel}</Text>
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Top Tunes</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => {
              setShowSortPanel(false);
              setShowTimePanel((open) => !open);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Time period, ${formatTimePeriodLabel(period)}`}
            style={[
              styles.timeTrigger,
              (showTimePanel || period !== 'all-time') && styles.timeTriggerActive,
            ]}>
            <Ionicons name="time-outline" size={14} color={colors.accentLight} />
            <Text style={styles.timeTriggerLabel} numberOfLines={1}>
              {formatTimePeriodLabel(period)}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setShowTimePanel(false);
              setShowSortPanel((open) => !open);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Sort by ${chartSortLabel(chartSort)}`}
            style={[
              styles.timeTrigger,
              styles.sortTrigger,
              (showSortPanel || chartSort !== DEFAULT_CHART_SORT) && styles.timeTriggerActive,
            ]}>
            <Ionicons name="swap-vertical-outline" size={14} color={colors.accentLight} />
          </Pressable>
          {user ? (
            <Pressable
              onPress={() => {
                setShowTimePanel(false);
                setShowSortPanel(false);
                setShowListenPanel((open) => !open);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Show ${listenStateLabel(listenState)}`}
              style={[
                styles.timeTrigger,
                (showListenPanel || listenState !== 'all') && styles.timeTriggerActive,
              ]}>
              <Ionicons name="sparkles-outline" size={14} color={colors.accentLight} />
              <Text style={styles.timeTriggerLabel}>{listenStateTriggerLabel(listenState)}</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setPlayableOnly(!playableOnly)}
            accessibilityRole="button"
            accessibilityLabel={
              playableOnly
                ? 'Showing playable. Tap to show all.'
                : 'Showing all. Tap to show playable only.'
            }
            style={[
              styles.timeTrigger,
              playableOnly && styles.timeTriggerActive,
            ]}>
            <Ionicons name="headset-outline" size={14} color={colors.accentLight} />
            <Text style={styles.timeTriggerLabel}>
              {playableOnly ? 'Playable' : 'All'}
            </Text>
          </Pressable>
        </View>
      </View>

      {showTimePanel ? (
        <View style={styles.timePanel}>
          <View style={styles.timePanelHeader}>
            <Text style={styles.timePanelTitle}>Time Period</Text>
            <Pressable onPress={() => setShowTimePanel(false)} hitSlop={8}>
              <Text style={styles.timePanelHide}>Hide</Text>
            </Pressable>
          </View>
          <View style={styles.timeChips}>
            {TIME_PERIODS.map((p) => {
              const active = period === p.key;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => setPeriod(p.key)}
                  style={[styles.timeChip, active && styles.timeChipActive]}>
                  <Text
                    style={[styles.timeChipText, active && styles.timeChipTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {showSortPanel ? (
        <View style={styles.timePanel}>
          <View style={styles.timePanelHeader}>
            <Text style={styles.timePanelTitle}>Sort</Text>
            <Pressable onPress={() => setShowSortPanel(false)} hitSlop={8}>
              <Text style={styles.timePanelHide}>Hide</Text>
            </Pressable>
          </View>
          <View style={styles.timeChips}>
            {CHART_SORT_OPTIONS.map((option) => {
              const active = chartSort === option.key;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => setChartSort(option.key)}
                  style={[styles.timeChip, active && styles.timeChipActive]}>
                  <Text
                    style={[styles.timeChipText, active && styles.timeChipTextActive]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {showListenPanel && user ? (
        <ListenStatePanel
          state={listenState}
          onChange={setListenState}
          onHide={() => setShowListenPanel(false)}
        />
      ) : null}

      {playableCount > 0 ? (
        <Pressable
          style={styles.playBtn}
          onPress={onPlayQueue}
          accessibilityRole="button"
          accessibilityLabel={`Play ${playableCount} upload${playableCount !== 1 ? 's' : ''}`}>
          <Ionicons name="play" size={22} color="#fff" />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Screen padForPlayer={false}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
          <Ionicons name="chevron-back" size={28} color={colors.text} />
        </Pressable>
      </View>

      {loading && media.length === 0 && !error ? (
        <ArtworkLoader style={{ marginTop: 48 }} />
      ) : error && media.length === 0 ? (
        <View style={styles.centered}>
          <Text style={styles.error}>{error}</Text>
          <Pressable style={styles.retryBtn} onPress={() => void load()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={displayedMedia}
          keyExtractor={(item, index) => mediaId(item) || `place-media-${index}`}
          ListHeaderComponent={listHeader}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: Math.max(96, contentPaddingBottom + 24),
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
              tintColor={colors.accentLight}
            />
          }
          ListEmptyComponent={
            !loading ? (
              playableOnly && sortedMedia.length > 0 && displayedMedia.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Text style={styles.empty}>No playable audio here yet.</Text>
                  <Pressable
                    style={styles.showCatalogBtn}
                    onPress={() => setPlayableOnly(false)}>
                    <Text style={styles.showCatalogText}>
                      Show catalog ({hiddenPlayableCount})
                    </Text>
                  </Pressable>
                </View>
              ) : (
              <Text style={styles.empty}>
                {period === 'all-time' ? (
                  <>
                    No tracks from <Text style={styles.emptyStrong}>{placeName}</Text> yet.
                  </>
                ) : (
                  <>
                    No tips from <Text style={styles.emptyStrong}>{placeName}</Text> in{' '}
                    {formatTimePeriodLabel(period).toLowerCase()}.
                  </>
                )}
              </Text>
              )
            ) : null
          }
          renderItem={({ item }) => (
            <ChartTrackRow
              rank={chartRanks.get(mediaId(item)) ?? 0}
              item={item}
              tipPence={item.timePeriodBidValue ?? item.globalMediaAggregate}
              variant="rich"
              onOpen={() => {
                const id = mediaId(item);
                if (id) router.push(`/tune/${id}`);
              }}
              onPlay={() => onPlayItem(item)}
              onTip={() => setTipTarget(item)}
            />
          )}
        />
      )}

      <TipSheet
        visible={Boolean(tipTarget)}
        title={tipTarget?.title || 'Untitled'}
        subtitle={tipTarget ? getCreatorDisplay(tipTarget) : undefined}
        balancePence={user?.balance ?? 0}
        tipMedia={tipTarget}
        projectionPeriod={period}
        onClose={() => setTipTarget(null)}
        onConfirm={onConfirmTip}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    marginBottom: 4,
  },
  back: { marginLeft: -2 },
  hero: {
    marginBottom: 8,
  },
  mosaicWrap: {
    alignItems: 'center',
    marginBottom: 16,
  },
  mosaicGrid: {
    width: 168,
    height: 168,
    borderRadius: 12,
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  mosaicTile: {
    width: '50%',
    height: '50%',
    backgroundColor: colors.card,
  },
  mosaicSingle: {
    width: 168,
    height: 168,
    borderRadius: 12,
    backgroundColor: colors.card,
  },
  mosaicFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    backgroundColor: 'rgba(14, 165, 233, 0.18)',
  },
  eyebrow: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginBottom: 4,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 4,
  },
  subtitle: {
    color: 'rgba(186, 230, 253, 0.85)',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 12,
  },
  statChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 12,
  },
  statChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  statChipText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  statChipMuted: {
    color: colors.textMuted,
    fontSize: 12,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 10,
  },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(168, 85, 247, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.3)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tagChipText: {
    color: '#e9d5ff',
    fontSize: 12,
    fontWeight: '600',
  },
  placeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(14, 165, 233, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  placeChipText: {
    color: '#bae6fd',
    fontSize: 12,
    fontWeight: '600',
  },
  venueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.35)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  venueAvatar: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  venueChipText: {
    color: '#fde68a',
    fontSize: 12,
    fontWeight: '600',
  },
  venueChipKind: {
    color: 'rgba(253, 230, 138, 0.7)',
    fontSize: 11,
    fontWeight: '500',
  },
  sectionHeader: {
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 8,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  sortTrigger: {
    paddingHorizontal: 8,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  timeTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  timeTriggerActive: {
    backgroundColor: 'rgba(55, 65, 81, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.45)',
  },
  timeTriggerLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  timePanel: {
    marginBottom: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  timePanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  timePanelTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  timePanelHide: {
    color: colors.textMuted,
    fontSize: 13,
  },
  timeChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  timeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  timeChipActive: {
    backgroundColor: '#7e22ce',
  },
  timeChipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  timeChipTextActive: {
    color: '#fff',
  },
  playBtn: {
    alignSelf: 'center',
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  centered: {
    alignItems: 'center',
    paddingHorizontal: 24,
    marginTop: 48,
    gap: 12,
  },
  error: {
    color: colors.danger,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  retryText: {
    color: '#fff',
    fontWeight: '700',
  },
  empty: {
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 24,
    paddingHorizontal: 16,
  },
  emptyStrong: {
    color: colors.text,
    fontWeight: '700',
  },
  emptyWrap: {
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  showCatalogBtn: {
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(126, 34, 206, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  showCatalogText: {
    color: '#e9d5ff',
    fontWeight: '600',
    fontSize: 14,
  },
});
