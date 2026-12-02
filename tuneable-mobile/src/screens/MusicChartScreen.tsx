import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { Screen } from '@/src/components/Screen';
import { ArtworkLoader } from '@/src/components/ArtworkCube';
import { AddMediaPrompt } from '@/src/components/AddMediaPrompt';
import { ChartFilterToolbar } from '@/src/components/ChartFilterToolbar';
import {
  ParentScrollLock,
  useParentScrollLock,
} from '@/src/components/parentScrollLock';
import { ChartTrackRow } from '@/src/components/ChartTrackRow';
import { GlobalChartHero } from '@/src/components/GlobalChartHero';
import { TipSheet } from '@/src/components/TipSheet';
import { mediaAPI } from '@/src/api/media';
import { partyAPI } from '@/src/api/party';
import { matchesListenState, type ListenState } from '@/src/lib/listenState';
import { useAuth } from '@/src/auth/AuthContext';
import { usePlayerDockState } from '@/src/hooks/usePlayerDock';
import { usePlayableOnly } from '@/src/hooks/usePlayableOnly';
import {
  BPM_FILTER_ALL,
  type BpmFilterRange,
  computeTopTags,
  filterChartMedia,
  hasActiveChartFilters,
} from '@/src/lib/chartFilters';
import { buildChartRankMap } from '@/src/lib/playableFilterPref';
import {
  chartReleaseDate,
  DEFAULT_CHART_SORT,
  sortChartItems,
  type ChartSortKey,
} from '@/src/lib/chartSort';
import {
  chartLocationQuickPicks,
  formatLocation,
  locationScopeEmptyMessage,
  type ChartTopLocation,
  type LocationScope,
} from '@/src/lib/location';
import {
  formatArtist,
  getChartTipPence,
  isUploadPlayable,
  mediaId,
} from '@/src/lib/media';
import { useMusicPlayerStore } from '@/src/stores/musicPlayerStore';
import { colors } from '@/src/theme/colors';
import type { ResolvedLocation } from '@/src/types/user';
import type { ChartMediaKind } from '@/src/lib/chartKind';
import {
  CHART_PAGE_SIZE,
  GLOBAL_PARTY_ID,
  type ChartMediaItem,
  type TimePeriodKey,
} from '@/src/types/media';

type Props = {
  onChartKindChange: (kind: ChartMediaKind) => void;
};

export function MusicChartScreen({ onChartKindChange }: Props) {
  const { user, updateBalance } = useAuth();
  const { contentPaddingBottom } = usePlayerDockState();
  const [period, setPeriod] = useState<TimePeriodKey>('all-time');
  const [chartSort, setChartSort] = useState<ChartSortKey>(DEFAULT_CHART_SORT);
  const [locationPlaceId, setLocationPlaceId] = useState<string | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<ResolvedLocation | null>(
    null
  );
  const [locationScope, setLocationScope] = useState<LocationScope>('in');
  const [selectedTagTerms, setSelectedTagTerms] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [bpmFilterRange, setBpmFilterRange] = useState<BpmFilterRange>(BPM_FILTER_ALL);
  const [showTagPanel, setShowTagPanel] = useState(false);
  const [showTimePanel, setShowTimePanel] = useState(false);
  const [showSortPanel, setShowSortPanel] = useState(false);
  const [showBpmPanel, setShowBpmPanel] = useState(false);
  const [listenState, setListenState] = useState<ListenState>('all');
  const [showListenPanel, setShowListenPanel] = useState(false);
  const [media, setMedia] = useState<ChartMediaItem[]>([]);
  const [topLocations, setTopLocations] = useState<ChartTopLocation[]>([]);
  const [serverHiddenCount, setServerHiddenCount] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(CHART_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tipTarget, setTipTarget] = useState<ChartMediaItem | null>(null);
  const setQueueAndPlay = useMusicPlayerStore((s) => s.setQueueAndPlay);
  const { playableOnly, setPlayableOnly } = usePlayableOnly('chart');
  const scrollLock = useParentScrollLock<FlatList<ChartMediaItem>>();

  const filterState = useMemo(
    () => ({ selectedTagTerms, searchQuery, bpmFilterRange }),
    [selectedTagTerms, searchQuery, bpmFilterRange]
  );

  const filtersActive = hasActiveChartFilters(filterState) || listenState !== 'all';

  useEffect(() => {
    setVisibleCount(CHART_PAGE_SIZE);
  }, [period, locationPlaceId, selectedTagTerms, searchQuery, bpmFilterRange, chartSort, locationScope, playableOnly, listenState]);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300);
    return () => clearTimeout(handle);
  }, [searchQuery]);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await partyAPI.getMediaSortedByTime(GLOBAL_PARTY_ID, period, {
        locationPlaceId: locationPlaceId ?? undefined,
        locationScope: locationPlaceId ? locationScope : undefined,
        sortBy: chartSort,
        playableOnly,
        q: debouncedSearchQuery,
        listen: listenState,
      });
      setMedia(res.media ?? []);
      setTopLocations(Array.isArray(res.topLocations) ? res.topLocations : []);
      setServerHiddenCount(
        typeof res.hiddenCount === 'number' ? res.hiddenCount : null
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to load chart';
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [period, locationPlaceId, chartSort, locationScope, playableOnly, debouncedSearchQuery, listenState]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const locationQuickPicks = useMemo(
    () => chartLocationQuickPicks(topLocations, media, user?.homeLocation),
    [topLocations, media, user?.homeLocation]
  );

  const topTags = useMemo(
    () => computeTopTags(media, period),
    [media, period]
  );

  const matchingMedia = useMemo(
    () =>
      sortChartItems(filterChartMedia(media, filterState).filter((item) => matchesListenState(item, listenState)), chartSort, {
        getTip: (item) => getChartTipPence(item, period),
        getReleaseDate: (item) => chartReleaseDate(item),
      }),
    [media, filterState, chartSort, period, listenState]
  );

  const chartRanks = useMemo(
    () => buildChartRankMap(matchingMedia, mediaId),
    [matchingMedia]
  );

  const filteredMedia = useMemo(() => {
    if (!playableOnly) return matchingMedia;
    // New chart API already ranked among playable and reports excluded catalog.
    if (serverHiddenCount !== null) return matchingMedia;
    return matchingMedia.filter(isUploadPlayable);
  }, [matchingMedia, playableOnly, serverHiddenCount]);

  const hiddenPlayableCount = playableOnly
    ? (serverHiddenCount ?? (matchingMedia.length - matchingMedia.filter(isUploadPlayable).length))
    : 0;

  const visibleMedia = useMemo(
    () => filteredMedia.slice(0, visibleCount),
    [filteredMedia, visibleCount]
  );

  const playableCount = useMemo(
    () => filteredMedia.filter(isUploadPlayable).length,
    [filteredMedia]
  );

  const handleLocationChange = (location: ResolvedLocation | null) => {
    setSelectedLocation(location);
    setLocationPlaceId(location?.placeId ?? null);
  };

  const clearClientFilters = () => {
    setSelectedTagTerms([]);
    setSearchQuery('');
    setBpmFilterRange(BPM_FILTER_ALL);
    setListenState('all');
  };

  const onPlayItem = (item: ChartMediaItem) => {
    const index = filteredMedia.findIndex((m) => mediaId(m) === mediaId(item));
    if (index < 0) return;
    void setQueueAndPlay(filteredMedia, index);
  };

  const onPlayQueue = () => {
    void setQueueAndPlay(filteredMedia, 0);
  };

  const onConfirmTip = async (amountPounds: number, tags: string[]) => {
    if (!tipTarget) return;
    const id = mediaId(tipTarget);
    if (!id) throw new Error('Missing media id');
    const res = await mediaAPI.placeGlobalBid(id, amountPounds, { tags });
    const tipPence = Math.round(amountPounds * 100);
    if (typeof res.updatedBalance === 'number') {
      updateBalance(res.updatedBalance);
    }
    setMedia((prev) =>
      prev.map((m) => {
        if (mediaId(m) !== id) return m;
        return {
          ...m,
          viewerTipped: true,
          partyMediaAggregate: (m.partyMediaAggregate ?? 0) + tipPence,
          timePeriodBidValue: (m.timePeriodBidValue ?? 0) + tipPence,
        };
      })
    );
    return res;
  };

  const hasMore = visibleCount < filteredMedia.length;
  const noPlayableWithCatalog =
    playableOnly && filteredMedia.length === 0 && hiddenPlayableCount > 0;
  const emptyMessage =
    noPlayableWithCatalog
      ? 'No playable audio here yet.'
      : filtersActive
        ? 'No tunes match these filters.'
        : selectedLocation?.placeId
          ? locationScopeEmptyMessage(
              'tunes',
              formatLocation(selectedLocation),
              locationScope
            )
          : 'No tunes in this period yet.';

  return (
    <Screen>
      <ParentScrollLock lock={scrollLock.setLocked}>
      <FlatList
        ref={scrollLock.scrollRef}
        data={visibleMedia}
        keyExtractor={(item, index) => mediaId(item) || String(index)}
        scrollEnabled={scrollLock.scrollEnabled}
        canCancelContentTouches={scrollLock.scrollEnabled}
        onScroll={scrollLock.onScroll}
        onScrollEndDrag={scrollLock.onScroll}
        onMomentumScrollEnd={scrollLock.onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(96, contentPaddingBottom + 24) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.accentLight}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <GlobalChartHero
              chartKind="music"
              onChartKindChange={onChartKindChange}
              selectedLocation={selectedLocation}
              locationScope={locationScope}
              onLocationScopeChange={setLocationScope}
              onLocationChange={handleLocationChange}
              locationQuickPicks={locationQuickPicks}
            />

            <ChartFilterToolbar
              period={period}
              onPeriodChange={(next) => setPeriod(next as TimePeriodKey)}
              selectedTagTerms={selectedTagTerms}
              onTagTermsChange={setSelectedTagTerms}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              bpmFilterRange={bpmFilterRange}
              onBpmFilterChange={setBpmFilterRange}
              topTags={topTags}
              showTagPanel={showTagPanel}
              showTimePanel={showTimePanel}
              sort={chartSort}
              onSortChange={setChartSort}
              showSortPanel={showSortPanel}
              onToggleSortPanel={() => setShowSortPanel((open) => !open)}
              showBpmPanel={showBpmPanel}
              onToggleTagPanel={() => setShowTagPanel((open) => !open)}
              onToggleTimePanel={() => setShowTimePanel((open) => !open)}
              onToggleBpmPanel={() => setShowBpmPanel((open) => !open)}
              onClearFilters={clearClientFilters}
              hasActiveFilters={filtersActive}
              showPlayable
              playableOnly={playableOnly}
              onPlayableOnlyChange={setPlayableOnly}
              showListen={!!user}
              listenState={listenState}
              onListenStateChange={setListenState}
              showListenPanel={showListenPanel}
              onToggleListenPanel={() => setShowListenPanel((open) => !open)}
            />

            {playableCount > 0 ? (
              <Pressable
                style={styles.playBtn}
                onPress={onPlayQueue}
                accessibilityRole="button"
                accessibilityLabel={`Play ${playableCount} upload${playableCount !== 1 ? 's' : ''}`}>
                <Ionicons name="play" size={22} color="#fff" />
              </Pressable>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {loading && media.length === 0 ? (
              <ArtworkLoader style={styles.loader} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            searchQuery.trim() && matchingMedia.length === 0 ? (
              <AddMediaPrompt
                onPress={() => {
                  const q = searchQuery.trim();
                  router.push({ pathname: '/music-search', params: { q } });
                }}
              />
            ) : playableOnly && noPlayableWithCatalog ? (
              <View style={styles.emptyWrap}>
                <Text style={styles.empty}>{emptyMessage}</Text>
                <Pressable
                  style={styles.showCatalogBtn}
                  onPress={() => setPlayableOnly(false)}>
                  <Text style={styles.showCatalogText}>
                    Show catalog ({hiddenPlayableCount})
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Text style={styles.empty}>{emptyMessage}</Text>
            )
          ) : null
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              style={styles.showMoreBtn}
              onPress={() => setVisibleCount((n) => n + CHART_PAGE_SIZE)}>
              <Text style={styles.showMoreText}>
                Show more ({filteredMedia.length - visibleCount} remaining)
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item }) => (
          <ChartTrackRow
            rank={chartRanks.get(mediaId(item)) ?? 0}
            item={item}
            variant="rich"
            tipPence={getChartTipPence(item, period)}
            onOpen={() => {
              const id = mediaId(item);
              if (id) router.push(`/tune/${id}`);
            }}
            onPlay={() => onPlayItem(item)}
            onTip={() => setTipTarget(item)}
          />
        )}
      />
      </ParentScrollLock>

      <TipSheet
        visible={Boolean(tipTarget)}
        title={tipTarget?.title || 'Untitled'}
        subtitle={tipTarget ? formatArtist(tipTarget.artist) : undefined}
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
  listContent: {
    paddingHorizontal: 16,
  },
  header: {
    marginBottom: 8,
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
  error: {
    color: '#fca5a5',
    marginTop: 8,
    marginBottom: 4,
  },
  loader: {
    marginVertical: 24,
  },
  empty: {
    textAlign: 'center',
    color: colors.textSecondary,
    marginTop: 32,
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
  showMoreBtn: {
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 16,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(126, 34, 206, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  showMoreText: {
    color: '#e9d5ff',
    fontWeight: '600',
    fontSize: 14,
  },
});
