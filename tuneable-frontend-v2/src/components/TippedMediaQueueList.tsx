import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from '../utils/toast';
import { Play } from 'lucide-react';
import { DEFAULT_COVER_ART } from '../constants';
import { mediaAPI, partyAPI } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useGlobalAverageTip } from '../lib/globalAverageTip';
import { useWebPlayerStore } from '../stores/webPlayerStore';
import { usePodcastPlayerStore } from '../stores/podcastPlayerStore';
import { enrichMediaWithPlayability, isMediaPlayable, isWrittenMedia, playerPlayabilityFields } from '../utils/mediaPlayability';
import { resolveBookCoverArt } from '../utils/coverArt';
import { getMediaProfileUrl } from '../utils/mediaNavigation';
import { getCreatorDisplay } from '../utils/creatorDisplay';
import { penceToPoundsNumber } from '../utils/currency';
import { ensureSpendableBalance } from '../utils/spendableBalance';
import { resolveTipStatInputs } from '../utils/tipStats';
import { buildLoginUrl, getCurrentReturnPath } from '../utils/authHelpers';
import { requireAuthToPlay } from '../utils/playAuth';
import { usePlayableOnly } from '../hooks/usePlayableOnly';
import { buildChartRankMap } from '../utils/playableFilterPref';
import {
  ChartRefreshBar,
  PlayableEmptyState,
  PlayableFilterTrigger,
  useChartLag,
} from './PlayableFilterControl';
import QueueMediaCard, { normalizeQueueMediaData } from './QueueMediaCard';
import BidConfirmationModal from './BidConfirmationModal';

/** Media shape accepted by the tipped-media queue (tag profiles, related tunes, etc.) */
export interface TippedQueueItem {
  _id: string;
  uuid?: string;
  slug?: string | null;
  title: string;
  artist?: unknown;
  featuring?: unknown;
  creatorDisplay?: string | null;
  coverArt?: string | null;
  duration?: number;
  waveformPeaks?: number[];
  bpm?: number | null;
  releaseDate?: string | Date | null;
  releaseYear?: number | null;
  primaryLocation?: {
    city?: string;
    region?: string;
    country?: string;
    countryCode?: string;
    display?: string;
    placeId?: string;
    featureType?: string;
    ancestors?: Array<{
      placeId: string;
      label: string;
      placetype: string;
      countryCode?: string;
    }>;
  } | null;
  tags?: string[];
  bids?: Array<{
    amount?: number;
    userId?: {
      _id?: string;
      uuid?: string;
      username: string;
      profilePic?: string;
    };
  }>;
  globalMediaAggregate?: number;
  tuneBytesEarned?: number;
  globalMediaAggregateAvg?: number;
  globalMediaAggregateTop?: number;
  globalMediaAggregateTopUser?: string | {
    _id?: string;
    uuid?: string;
    id?: string;
  };
  sources?: Record<string, string>;
  contentType?: string[] | string;
  contentForm?: string[] | string;
  rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
  rightsCleared?: boolean;
  isPlayable?: boolean;
  hasHostedAudio?: boolean;
}

interface TippedMediaQueueListProps {
  items: TippedQueueItem[];
  /** Rendered left of the Play-all button, above the list (e.g. section heading). */
  header?: React.ReactNode;
  /** Tags pre-selected in the tip modal (e.g. the tag page the list belongs to). */
  defaultTipTags?: string[];
  /** Called after a tip is successfully placed, so the parent can refresh data. */
  onTipPlaced?: () => void | Promise<void>;
  /** When false, the parent owns play-all (e.g. a music-screen-style button). Default true. */
  showPlayAll?: boolean;
  /** When false, hide the Playable toggle (parent owns it). Default true. */
  showPlayableFilter?: boolean;
  playableOnly?: boolean;
  onPlayableOnlyChange?: (next: boolean) => void;
}

function isQueueItemPlayable(item: TippedQueueItem) {
  const enriched = enrichMediaWithPlayability({
    sources: item.sources || {},
    contentForm: item.contentForm,
    contentType: item.contentType,
    rightsStatus: item.rightsStatus,
    rightsCleared: item.rightsCleared,
    isPlayable: item.isPlayable,
    hasHostedAudio: item.hasHostedAudio,
  } as any);
  return isMediaPlayable(enriched);
}

/**
 * Chart-style list of QueueMediaCards with built-in play-queue and tip flows.
 * Mirrors the Related Tunes rail on TuneProfile / PodcastEpisodeProfile.
 */
const TippedMediaQueueList: React.FC<TippedMediaQueueListProps> = ({
  items,
  header,
  defaultTipTags,
  onTipPlaced,
  showPlayAll = true,
  showPlayableFilter = true,
  playableOnly: playableOnlyProp,
  onPlayableOnlyChange,
}) => {
  const navigate = useNavigate();
  const { user, updateBalance, refreshUser } = useAuth();
  const globalAverageTip = useGlobalAverageTip();
  const { setCurrentMedia, setQueue, setGlobalPlayerActive, setCurrentPartyId, play } =
    useWebPlayerStore();
  const internalPref = usePlayableOnly('chart');
  const playableOnly = playableOnlyProp ?? internalPref.playableOnly;
  const setPlayableOnly =
    onPlayableOnlyChange ?? internalPref.setPlayableOnly;

  const [minimumBid, setMinimumBid] = useState<number>(0.01);
  const [itemToTip, setItemToTip] = useState<TippedQueueItem | null>(null);
  const [isPlacingTip, setIsPlacingTip] = useState(false);

  const tipStats = useMemo(
    () => resolveTipStatInputs(itemToTip, user),
    [itemToTip, user]
  );

  useEffect(() => {
    let cancelled = false;
    partyAPI
      .getParties()
      .then((response) => {
        const globalParty = response.parties.find((p: any) => p.type === 'global');
        if (!cancelled && globalParty?.minimumBid) {
          setMinimumBid(globalParty.minimumBid);
        }
      })
      .catch(() => {
        // Keep the 0.01 default if the fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const chartRanks = useMemo(
    () => buildChartRankMap(items, (item) => String(item._id || item.uuid || '')),
    [items]
  );

  const visibleItems = useMemo(
    () => (playableOnly ? items.filter(isQueueItemPlayable) : items),
    [items, playableOnly]
  );
  const deferredItems = useDeferredValue(visibleItems);
  const filterPending = deferredItems !== visibleItems;
  const showFilterLag = useChartLag(filterPending);

  const hiddenPlayableCount = items.length - visibleItems.length;

  const toQueueShape = (item: TippedQueueItem) => ({
    _id: item._id,
    id: item.uuid || item._id,
    uuid: item.uuid || item._id,
    slug: item.slug || undefined,
    title: item.title,
    artist: item.artist,
    featuring: item.featuring,
    creatorDisplay: item.creatorDisplay,
    coverArt: isWrittenMedia(item) ? resolveBookCoverArt(item.coverArt) : (item.coverArt || DEFAULT_COVER_ART),
    duration: item.duration || 0,
    bpm: item.bpm ?? null,
    releaseDate: item.releaseDate ?? null,
    releaseYear: item.releaseYear ?? null,
    primaryLocation: item.primaryLocation ?? null,
    tags: item.tags || [],
    bids: item.bids || [],
    globalMediaAggregate: item.globalMediaAggregate || 0,
    tuneBytesEarned: item.tuneBytesEarned,
    waveformPeaks: item.waveformPeaks,
    sources: item.sources || {},
  });

  const formatForPlayer = (item: TippedQueueItem) => ({
    id: item._id || item.uuid,
    _id: item._id,
    title: item.title,
    artist: getCreatorDisplay(item),
    duration: item.duration || 0,
    coverArt: isWrittenMedia(item) ? resolveBookCoverArt(item.coverArt) : (item.coverArt || DEFAULT_COVER_ART),
    sources: item.sources || {},
    globalMediaAggregate: item.globalMediaAggregate || 0,
    bids: [],
    addedBy: null,
    totalBidValue: item.globalMediaAggregate || 0,
    ...playerPlayabilityFields(item),
  });

  const startQueue = (startItem?: TippedQueueItem) => {
    if (!requireAuthToPlay()) return;
    const playableItems = visibleItems.filter(isQueueItemPlayable);

    if (playableItems.length === 0) {
      if (startItem) {
        toast.info('This track is not playable yet — opening its profile instead.');
        navigate(getMediaProfileUrl(startItem));
      } else {
        toast.info('No playable tracks yet.');
      }
      return;
    }

    let startIndex = 0;
    if (startItem) {
      const matchIndex = playableItems.findIndex(
        (item) => item._id === startItem._id || item.uuid === startItem.uuid
      );
      if (matchIndex < 0) {
        toast.info('This track is not playable yet — opening its profile instead.');
        navigate(getMediaProfileUrl(startItem));
        return;
      }
      startIndex = matchIndex;
    }

    usePodcastPlayerStore.getState().clear();

    const queue = playableItems.map(formatForPlayer);
    setQueue(queue as any);
    setCurrentMedia(queue[startIndex] as any, startIndex);
    play();
    setGlobalPlayerActive(true);
    setCurrentPartyId(null);
    toast.success(`Now playing: ${queue[startIndex].title}`);
  };

  const handleOpenTip = (item: TippedQueueItem) => {
    if (!user) {
      toast.info('Please log in to support this tune');
      navigate(buildLoginUrl(getCurrentReturnPath()));
      return;
    }
    setItemToTip(item);
  };

  const handleConfirmTip = async (
    tags: string[],
    amount: number,
    _setProgress?: unknown,
    moment?: { timestampSeconds: number; note: string } | null
  ) => {
    if (!user || !itemToTip) return;

    const tipAmount =
      Number.isFinite(amount) && amount > 0 ? amount : globalAverageTip;
    if (tipAmount < minimumBid) {
      toast.error(`Minimum tip is £${minimumBid.toFixed(2)}`);
      return;
    }

    const canAfford = await ensureSpendableBalance(
      (user as any)?.balance,
      Math.round(tipAmount * 100),
      refreshUser
    );
    if (!canAfford) {
      toast.error('Insufficient balance. Please top up your wallet.');
      navigate('/wallet');
      return;
    }

    const tipMediaId = itemToTip._id || itemToTip.uuid;
    if (!tipMediaId) return;

    setIsPlacingTip(true);
    try {
      const result = await mediaAPI.placeGlobalBid(tipMediaId, tipAmount, undefined, tags, moment);
      if (typeof result.updatedBalance === 'number') updateBalance(result.updatedBalance);
      toast.success(`Placed £${tipAmount.toFixed(2)} tip on "${itemToTip.title}"!`);
      setItemToTip(null);
      void onTipPlaced?.();
    } catch (err: any) {
      console.error('Error placing tip:', err);
      toast.error(err.response?.data?.error || 'Failed to place tip');
    } finally {
      setIsPlacingTip(false);
    }
  };

  const hasPlayable = items.some(isQueueItemPlayable);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 md:mb-4">
        {header ? <div className="min-w-0">{header}</div> : <div />}
        <div className="flex items-center gap-2 flex-shrink-0 ml-auto">
          {showPlayableFilter ? (
            <PlayableFilterTrigger
              playableOnly={playableOnly}
              busy={filterPending}
              onToggle={() => setPlayableOnly(!playableOnly)}
            />
          ) : null}
          {showPlayAll && hasPlayable ? (
            <button
              type="button"
              onClick={() => startQueue()}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium transition-colors"
              aria-label="Play all"
            >
              <Play className="h-4 w-4" fill="currentColor" />
              Play
            </button>
          ) : null}
        </div>
      </div>

      {showFilterLag && visibleItems.length > 0 ? (
        <ChartRefreshBar
          label={playableOnly ? 'Filtering to playable tunes…' : 'Showing the full chart…'}
        />
      ) : null}

      {visibleItems.length === 0 ? (
        playableOnly && hiddenPlayableCount > 0 ? (
          <PlayableEmptyState
            hiddenCount={hiddenPlayableCount}
            onShowAll={() => setPlayableOnly(false)}
          />
        ) : null
      ) : (
      <div className={`space-y-3 transition-opacity duration-200 ${filterPending ? 'opacity-70' : ''}`}>
        {deferredItems.map((item, index) => {
          const queueShape = toQueueShape(item);
          const mediaData = normalizeQueueMediaData(queueShape);

          return (
            <QueueMediaCard
              key={item._id}
              item={queueShape}
              index={index}
              rank={chartRanks.get(String(item._id || item.uuid || '')) ?? index + 1}
              mediaData={mediaData}
              showActions={false}
              isBidding={isPlacingTip}
              onActionClick={() => {}}
              onPlay={() => startQueue(item)}
              onTip={() => handleOpenTip(item)}
              mediaHref={getMediaProfileUrl(item)}
            />
          );
        })}
      </div>
      )}

      <BidConfirmationModal
        isOpen={!!itemToTip}
        onClose={() => setItemToTip(null)}
        onConfirm={handleConfirmTip}
        bidAmount={globalAverageTip}
        minTip={minimumBid}
        avgTip={tipStats.avgTip}
        championAggregate={tipStats.championAggregate}
        viewerAggregate={tipStats.viewerAggregate}
        viewerIsChampion={tipStats.viewerIsChampion}
        viewerRank={tipStats.viewerRank}
        mediaId={itemToTip?._id}
        mediaTitle={itemToTip?.title || 'Unknown'}
        mediaArtist={itemToTip ? getCreatorDisplay(itemToTip) : undefined}
        userBalance={penceToPoundsNumber((user as any)?.balance)}
        isLoading={isPlacingTip}
        isNonPlayable={itemToTip ? !isQueueItemPlayable(itemToTip) : false}
        waveformPeaks={itemToTip?.waveformPeaks}
        durationSeconds={itemToTip?.duration}
        initialTags={defaultTipTags}
        existingTags={itemToTip?.tags}
        user={user}
      />
    </>
  );
};

export default TippedMediaQueueList;
