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
import { useFocusEffect, router } from 'expo-router';
import { Screen } from '@/src/components/Screen';
import { ArtworkLoader } from '@/src/components/ArtworkCube';
import { AddMediaPrompt } from '@/src/components/AddMediaPrompt';
import { ChartFilterToolbar } from '@/src/components/ChartFilterToolbar';
import { GlobalChartHero } from '@/src/components/GlobalChartHero';
import { PodcastEpisodeRow } from '@/src/components/PodcastEpisodeRow';
import { TipSheet } from '@/src/components/TipSheet';
import { mediaAPI } from '@/src/api/media';
import { podcastsAPI } from '@/src/api/podcasts';
import { matchesListenState, type ListenState } from '@/src/lib/listenState';
import { useAuth } from '@/src/auth/AuthContext';
import { usePlayerDockState } from '@/src/hooks/usePlayerDock';
import {
  chartLocationQuickPicks,
  formatLocation,
  locationScopeEmptyMessage,
  type ChartTopLocation,
  type LocationScope,
} from '@/src/lib/location';
import {
  computePodcastTopTags,
  episodeId,
  filterPodcastEpisodes,
  hasActivePodcastFilters,
  isEpisodePlayable,
  seriesTitle,
} from '@/src/lib/podcast';
import {
  DEFAULT_CHART_SORT,
  sortChartItems,
  toPodcastChartSort,
  type ChartSortKey,
} from '@/src/lib/chartSort';
import { usePodcastPlayerStore } from '@/src/stores/podcastPlayerStore';
import { colors } from '@/src/theme/colors';
import type { ResolvedLocation } from '@/src/types/user';
import type { ChartMediaKind } from '@/src/lib/chartKind';
import {
  PODCAST_CHART_PAGE_SIZE,
  PODCAST_TIME_RANGES,
  type PodcastEpisode,
  type PodcastTimeRangeKey,
} from '@/src/types/podcast';

type Props = {
  onChartKindChange: (kind: ChartMediaKind) => void;
};

export function PodcastChartScreen({ onChartKindChange }: Props) {
  const { user, updateBalance } = useAuth();
  const { contentPaddingBottom } = usePlayerDockState();
  const [period, setPeriod] = useState<PodcastTimeRangeKey>('all');
  const [chartSort, setChartSort] = useState<ChartSortKey>(DEFAULT_CHART_SORT);
  const [locationPlaceId, setLocationPlaceId] = useState<string | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<ResolvedLocation | null>(
    null
  );
  const [locationScope, setLocationScope] = useState<LocationScope>('in');
  const [selectedTagTerms, setSelectedTagTerms] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTagPanel, setShowTagPanel] = useState(false);
  const [showTimePanel, setShowTimePanel] = useState(false);
  const [showSortPanel, setShowSortPanel] = useState(false);
  const [listenState, setListenState] = useState<ListenState>('all');
  const [showListenPanel, setShowListenPanel] = useState(false);
  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);
  const [topLocations, setTopLocations] = useState<ChartTopLocation[]>([]);
  const [visibleCount, setVisibleCount] = useState(PODCAST_CHART_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tipTarget, setTipTarget] = useState<PodcastEpisode | null>(null);
  const setQueueAndPlay = usePodcastPlayerStore((s) => s.setQueueAndPlay);

  const filterState = useMemo(
    () => ({ selectedTagTerms, searchQuery }),
    [selectedTagTerms, searchQuery]
  );

  const filtersActive = hasActivePodcastFilters(filterState) || listenState !== 'all';

  useEffect(() => {
    setVisibleCount(PODCAST_CHART_PAGE_SIZE);
  }, [period, locationPlaceId, selectedTagTerms, searchQuery, chartSort, locationScope, listenState]);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await podcastsAPI.getChart({
          limit: 50,
          timeRange: period,
          sortBy: toPodcastChartSort(chartSort),
          locationPlaceId: locationPlaceId ?? undefined,
          locationScope: locationPlaceId ? locationScope : undefined,
          listen: listenState,
        });
        setEpisodes(res.episodes ?? []);
        setTopLocations(Array.isArray(res.topLocations) ? res.topLocations : []);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load podcasts'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, locationPlaceId, chartSort, locationScope, listenState]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const locationQuickPicks = useMemo(
    () => chartLocationQuickPicks(topLocations, episodes, user?.homeLocation),
    [topLocations, episodes, user?.homeLocation]
  );

  const topTags = useMemo(
    () => computePodcastTopTags(episodes),
    [episodes]
  );

  const filteredEpisodes = useMemo(
    () =>
      sortChartItems(filterPodcastEpisodes(episodes, filterState).filter((item) => matchesListenState(item, listenState)), chartSort, {
        getDate: (item) => item.releaseDate || item.publishedAt,
        getTip: (item) => item.globalMediaAggregate ?? 0,
      }),
    [episodes, filterState, chartSort, listenState]
  );

  const visibleEpisodes = useMemo(
    () => filteredEpisodes.slice(0, visibleCount),
    [filteredEpisodes, visibleCount]
  );

  const playableCount = useMemo(
    () => filteredEpisodes.filter(isEpisodePlayable).length,
    [filteredEpisodes]
  );

  const handleLocationChange = (location: ResolvedLocation | null) => {
    setSelectedLocation(location);
    setLocationPlaceId(location?.placeId ?? null);
  };

  const clearClientFilters = () => {
    setSelectedTagTerms([]);
    setSearchQuery('');
    setListenState('all');
  };

  const onPlayItem = (episode: PodcastEpisode) => {
    const index = filteredEpisodes.findIndex(
      (e) => episodeId(e) === episodeId(episode)
    );
    if (index < 0) return;
    void setQueueAndPlay(filteredEpisodes, index);
  };

  const onPlayQueue = () => {
    void setQueueAndPlay(filteredEpisodes, 0);
  };

  const onConfirmTip = async (amountPounds: number, tags: string[]) => {
    if (!tipTarget) return;
    const id = episodeId(tipTarget);
    if (!id) throw new Error('Missing episode id');
    const res = await mediaAPI.placeGlobalBid(id, amountPounds, { tags });
    const tipPence = Math.round(amountPounds * 100);
    if (typeof res.updatedBalance === 'number') {
      updateBalance(res.updatedBalance);
    }
    setEpisodes((prev) =>
      prev
        .map((e) =>
          episodeId(e) === id
            ? {
                ...e,
                viewerTipped: true,
                globalMediaAggregate: (e.globalMediaAggregate ?? 0) + tipPence,
              }
            : e
        )
        .sort(
          (a, b) =>
            (b.globalMediaAggregate ?? 0) - (a.globalMediaAggregate ?? 0)
        )
    );
    return res;
  };

  const hasMore = visibleCount < filteredEpisodes.length;
  const emptyMessage = filtersActive
    ? 'No episodes match these filters.'
    : selectedLocation?.placeId
      ? locationScopeEmptyMessage(
          'podcast episodes',
          formatLocation(selectedLocation),
          locationScope
        )
      : 'No podcast episodes in this period yet.';

  return (
    <Screen>
      <FlatList
        data={visibleEpisodes}
        keyExtractor={(item, index) => episodeId(item) || String(index)}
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
              chartKind="podcasts"
              onChartKindChange={onChartKindChange}
              contentNoun="Podcasts"
              selectedLocation={selectedLocation}
              locationScope={locationScope}
              onLocationScopeChange={setLocationScope}
              onLocationChange={handleLocationChange}
              locationQuickPicks={locationQuickPicks}
            />

            <ChartFilterToolbar
              period={period}
              onPeriodChange={(next) => setPeriod(next as PodcastTimeRangeKey)}
              periods={PODCAST_TIME_RANGES}
              selectedTagTerms={selectedTagTerms}
              onTagTermsChange={setSelectedTagTerms}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              showBpm={false}
              topTags={topTags}
              showTagPanel={showTagPanel}
              showTimePanel={showTimePanel}
              sort={chartSort}
              onSortChange={setChartSort}
              showSortPanel={showSortPanel}
              onToggleSortPanel={() => setShowSortPanel((open) => !open)}
              onToggleTagPanel={() => setShowTagPanel((open) => !open)}
              onToggleTimePanel={() => setShowTimePanel((open) => !open)}
              onClearFilters={clearClientFilters}
              hasActiveFilters={filtersActive}
              showListen={!!user}
              listenState={listenState}
              onListenStateChange={setListenState}
              showListenPanel={showListenPanel}
              onToggleListenPanel={() => setShowListenPanel((open) => !open)}
              searchPlaceholder="Title, series, or tag…"
              onSearchSubmit={() => {
                const q = searchQuery.trim();
                if (q.length < 2 || filteredEpisodes.length > 0) return;
                router.push({ pathname: '/podcast-search', params: { q } });
              }}
            />

            {searchQuery.trim() && filteredEpisodes.length > 0 ? (
              <AddMediaPrompt
                onPress={() => {
                  const q = searchQuery.trim();
                  router.push({ pathname: '/podcast-search', params: { q } });
                }}
              />
            ) : null}

            {playableCount > 0 ? (
              <Pressable
                style={styles.playBtn}
                onPress={onPlayQueue}
                accessibilityRole="button"
                accessibilityLabel={`Play ${playableCount} episode${playableCount !== 1 ? 's' : ''}`}>
                <Ionicons name="play" size={22} color="#fff" />
              </Pressable>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {loading && episodes.length === 0 ? (
              <ArtworkLoader style={styles.loader} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            searchQuery.trim() && filteredEpisodes.length === 0 ? (
              <AddMediaPrompt
                onPress={() => {
                  const q = searchQuery.trim();
                  router.push({ pathname: '/podcast-search', params: { q } });
                }}
              />
            ) : (
              <Text style={styles.empty}>{emptyMessage}</Text>
            )
          ) : null
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              style={styles.showMoreBtn}
              onPress={() =>
                setVisibleCount((n) => n + PODCAST_CHART_PAGE_SIZE)
              }>
              <Text style={styles.showMoreText}>
                Show more ({filteredEpisodes.length - visibleCount} remaining)
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item, index }) => (
          <PodcastEpisodeRow
            rank={index + 1}
            episode={item}
            tipPence={item.globalMediaAggregate ?? 0}
            onPlay={() => onPlayItem(item)}
            onTip={() => setTipTarget(item)}
            onOpenProfile={() => {
              const tid = episodeId(item);
              if (tid) router.push(`/podcast/${tid}`);
            }}
          />
        )}
      />

      <TipSheet
        visible={Boolean(tipTarget)}
        title={tipTarget?.title || 'Episode'}
        subtitle={tipTarget ? seriesTitle(tipTarget) : undefined}
        balancePence={user?.balance ?? 0}
        tipMedia={tipTarget}
        projectionPeriod={
          period === 'day' ? 'today'
          : period === 'week' ? 'this-week'
          : period === 'month' ? 'this-month'
          : period === 'year' ? 'this-year'
          : 'all-time'
        }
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
