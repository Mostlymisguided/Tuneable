import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '../utils/toast';
import { useAuth } from '../contexts/AuthContext';
import { useGlobalAverageTip } from '../lib/globalAverageTip';
import { mediaAPI, locationAPI, exchangeOAuthCode } from '../lib/api';
import BidConfirmationModal from '../components/BidConfirmationModal';
import MediaChampions from '../components/MediaChampions';
import GlobalChartLocationHero, { type LocationQuickPick } from '../components/GlobalChartLocationHero';
import PodcastQueueMediaCard from '../components/PodcastQueueMediaCard';
import PodcastSeriesStrip from '../components/PodcastSeriesStrip';
import EntertainingLoader from '../components/EntertainingLoader';
import { 
  Clock, 
  Music,
  Search,
  Link as LinkIcon,
  Loader,
  Share2,
  Copy,
  Check,
  ChevronDown,
  Twitter,
  Facebook,
  Linkedin,
  Tag,
  Music2,
  Upload,
  Crown
} from 'lucide-react';
import AddMediaPrompt from '../components/AddMediaPrompt';
import { penceToPounds, penceToPoundsNumber } from '../utils/currency';
import { usePodcastPlayerStore, getEpisodeAudioUrl } from '../stores/podcastPlayerStore';
import { requireAuthToPlay } from '../utils/playAuth';
import { getCanonicalTag } from '../utils/tagNormalizer';
import {
  ChartSortPanel,
  ChartSortTrigger,
} from '../components/ChartSortControl';
import {
  ListenStatePanel,
  ListenStateTrigger,
} from '../components/ListenStateControl';
import type { ListenState } from '../utils/listenState';
import { DEFAULT_CHART_SORT, toPodcastChartSort, type ChartSortKey } from '../utils/chartSort';
import {
  formatLocation,
  getCountryPickFromLocation,
  locationScopeEmptyMessage,
  normalizeLocationScope,
  quickPicksFromTopLocations,
  type ChartTopLocation,
  type LocationScope,
  type ResolvedLocation,
} from '../utils/locationHelpers';
import { resolveTipStatInputs } from '../utils/tipStats';
import { clarifyOAuthErrorMessage, isSpotifyAllowlistOAuthFailure } from '../utils/oauthErrorMessage';
import { buildSpotifyRequestAccessPath } from '../utils/authHelpers';
import { DEFAULT_COVER_ART } from '../constants';

type SpotifyPodcastResolveStatus = 'rss_matched' | 'unresolved' | 'in_library';

interface SpotifyPodcastImportItem {
  key: string;
  spotifyId: string;
  title: string;
  publisher?: string;
  coverArt?: string | null;
  description?: string;
  resolveStatus: SpotifyPodcastResolveStatus;
  resolveSource?: string | null;
  rssUrl?: string | null;
  podcastIndexId?: string | null;
  playable: boolean;
  selected: boolean;
  matchedTitle?: string | null;
  confidence?: number;
  existingSeriesId?: string | null;
}

interface SpotifyPodcastImportSummary {
  total: number;
  inLibrary: number;
  rssMatched: number;
  unresolved: number;
  selectedCount: number;
  selectableCount: number;
}

const backendBase = () =>
  import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

async function pollPodcastImportJob(jobId: string, token: string, onProgress?: (msg: string) => void) {
  const started = Date.now();
  const timeoutMs = 10 * 60 * 1000;
  while (Date.now() - started < timeoutMs) {
    const res = await fetch(`${backendBase()}/api/podcasts/import-jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const job = await res.json();
    if (!res.ok) throw new Error(job.error || 'Failed to poll import job');
    if (job.message) onProgress?.(job.message);
    if (job.status === 'complete') return job.result;
    if (job.status === 'error') {
      const err = new Error(job.error || 'Import job failed');
      (err as Error & { code?: string }).code = job.errorCode;
      throw err;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error('Import timed out — try again with fewer shows');
}

interface PodcastEpisode {
  _id?: string;
  id?: string;
  title: string;
  description?: string;
  coverArt?: string;
  duration?: number;
  globalMediaAggregate?: number;
  playCount?: number;
  popularity?: number;
  releaseDate?: string;
  publishedAt?: string | Date; // For Taddy and other external sources
  host?: Array<{ name: string }>;
  podcastSeries?: {
    _id: string;
    title: string;
    coverArt?: string;
    genres?: string[];
    tags?: string[];
  };
  genres?: string[];
  tags?: string[];
  category?: string;
  creatorDisplay?: string;
  // External source fields
  source?: 'local' | 'podcastindex' | 'taddy' | 'apple';
  isExternal?: boolean;
  podcastTitle?: string;
  podcastAuthor?: string;
  podcastImage?: string;
  // External IDs for import
  podcastIndexId?: number;
  feedId?: number;
  taddyUuid?: string;
  appleId?: string;
  collectionId?: string;
  // Raw data for import
  rawData?: any;
  // Audio source (chart/media), or external
  sources?: Record<string, string> | { get?(k: string): string };
  audioUrl?: string;
  enclosure?: { url?: string };
  isPlayable?: boolean;
  minimumBid?: number;
  globalMediaBidTop?: number;
  globalMediaAggregateAvg?: number;
  globalMediaAggregateTop?: number;
  globalMediaAggregateTopUser?: { _id?: string; uuid?: string; id?: string } | string | null;
  // Bids for top supporters
  bids?: Array<{
    _id?: string;
    userId: {
      username: string;
      profilePic?: string;
      uuid: string;
      homeLocation?: ResolvedLocation;
      secondaryLocation?: ResolvedLocation;
    };
    amount: number;
    createdAt: string;
    status?: string;
    bidderLocationAncestorIds?: string[];
    bidderLocationDisplay?: string;
  }>;
}

const EPISODE_PAGE_SIZE = 10;

function episodeDedupeKey(ep: PodcastEpisode): string {
  return `${ep.title}|${ep.podcastTitle || ep.podcastSeries?.title || ''}`.toLowerCase();
}

function episodeMatchesLiveQuery(episode: PodcastEpisode, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const title = (episode.title || '').toLowerCase();
  const series = (episode.podcastSeries?.title || episode.podcastTitle || '').toLowerCase();
  const tags = (Array.isArray(episode.tags) ? episode.tags : []).join(' ').toLowerCase();
  return title.includes(q) || series.includes(q) || tags.includes(q);
}

type CatalogShowSource = 'apple' | 'taddy' | 'podcastindex';

interface CatalogShow {
  key: string;
  title: string;
  author: string;
  description: string;
  image: string | null;
  categories: string[];
  language: string;
  rssUrl: string;
  sources: CatalogShowSource[];
  releaseDate?: string;
  appleId?: string;
  iTunesId?: string;
  taddyUuid?: string;
  podcastIndexId?: string;
}

const CATALOG_SOURCE_LABEL: Record<CatalogShowSource, string> = {
  apple: 'Apple',
  taddy: 'Taddy',
  podcastindex: 'Podcast Index',
};

function catalogSourceLabel(sources: CatalogShowSource[]): string {
  return sources.map((source) => CATALOG_SOURCE_LABEL[source]).join(' · ');
}

function catalogReleaseIso(raw: any): string | undefined {
  const value = raw?.releaseDate ?? raw?.publishedAt ?? null;
  if (value == null || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

function formatCatalogDate(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function normalizeCatalogShow(raw: any, source: CatalogShowSource): CatalogShow | null {
  const title = String(raw?.title || '').trim();
  if (!title) return null;
  const author = String(raw?.author || '').trim();
  const externalId = raw?.iTunesId ?? raw?.appleId ?? raw?.podcastIndexId ?? raw?.taddyUuid ?? title;
  const appleId = raw?.iTunesId ?? raw?.appleId;
  return {
    key: `${source}:${externalId}`,
    title,
    author,
    description: String(raw?.description || ''),
    image: raw?.image || null,
    categories: Array.isArray(raw?.categories) ? raw.categories.map((item: unknown) => String(item)) : [],
    language: typeof raw?.language === 'string' ? raw.language : 'en',
    rssUrl: typeof raw?.rssUrl === 'string' ? raw.rssUrl : '',
    sources: [source],
    releaseDate: catalogReleaseIso(raw),
    appleId: appleId != null ? String(appleId) : undefined,
    iTunesId: appleId != null ? String(appleId) : undefined,
    taddyUuid: raw?.taddyUuid ? String(raw.taddyUuid) : undefined,
    podcastIndexId: raw?.podcastIndexId != null ? String(raw.podcastIndexId) : undefined,
  };
}

function mergeCatalogShows(shows: CatalogShow[]): CatalogShow[] {
  const merged = new Map<string, CatalogShow>();
  for (const show of shows) {
    const key = `${show.title}|${show.author}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...show, sources: [...show.sources] });
      continue;
    }
    existing.sources = Array.from(new Set([...existing.sources, ...show.sources]));
    existing.rssUrl = existing.rssUrl || show.rssUrl;
    existing.image = existing.image || show.image;
    existing.description = existing.description || show.description;
    existing.appleId = existing.appleId || show.appleId;
    existing.iTunesId = existing.iTunesId || show.iTunesId;
    existing.taddyUuid = existing.taddyUuid || show.taddyUuid;
    existing.podcastIndexId = existing.podcastIndexId || show.podcastIndexId;
    existing.releaseDate = existing.releaseDate || show.releaseDate;
    if (!existing.categories.length) existing.categories = show.categories;
  }
  return Array.from(merged.values()).slice(0, 12);
}

async function readCatalogShows(
  settled: PromiseSettledResult<Response>,
  source: CatalogShowSource
): Promise<CatalogShow[]> {
  if (settled.status !== 'fulfilled' || !settled.value.ok) return [];
  try {
    const data = await settled.value.json();
    return (data.podcasts || [])
      .map((podcast: any) => normalizeCatalogShow(podcast, source))
      .filter((show: CatalogShow | null): show is CatalogShow => Boolean(show));
  } catch {
    return [];
  }
}

const TIME_RANGE_OPTIONS = [
  { key: 'all', label: 'All Time' },
  { key: 'year', label: 'This Year' },
  { key: 'month', label: 'This Month' },
  { key: 'week', label: 'This Week' },
  { key: 'day', label: 'Today' },
] as const;

function formatTimeRangeLabel(range: string): string {
  return TIME_RANGE_OPTIONS.find((p) => p.key === range)?.label ?? range;
}

function getTimeRangeStartDate(range: string): Date | null {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  switch (range) {
    case 'day':
      return new Date(now - day);
    case 'week':
      return new Date(now - 7 * day);
    case 'month':
      return new Date(now - 28 * day);
    case 'year':
      return new Date(now - 365 * day);
    default:
      return null;
  }
}

const Podcasts: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, token, handleOAuthCallback, refreshUser, updateBalance } = useAuth();
  const globalAverageTip = useGlobalAverageTip();
  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);
  const [serverTopLocations, setServerTopLocations] = useState<ChartTopLocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({
    category: '',
    genre: '',
    tag: '',
    timeRange: 'all',
    sortBy: DEFAULT_CHART_SORT as ChartSortKey,
    listen: 'all' as ListenState,
  });
  const [showListenPanel, setShowListenPanel] = useState(false);
  const [availableFilters, setAvailableFilters] = useState({
    categories: [] as string[],
    genres: [] as string[],
    tags: [] as string[]
  });
  const [showTagFilterCloud, setShowTagFilterCloud] = useState(false);
  const [showTimeFilter, setShowTimeFilter] = useState(false);
  const [showSortPanel, setShowSortPanel] = useState(false);
  const [showLocationFilter, setShowLocationFilter] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<ResolvedLocation | null>(null);
  const [locationScope, setLocationScope] = useState<LocationScope>(() =>
    normalizeLocationScope(searchParams.get('scope'))
  );
  const [visibleEpisodeCount, setVisibleEpisodeCount] = useState(EPISODE_PAGE_SIZE);
  
  // Tag filtering state (for top tags click functionality)
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  
  // Search/Import state
  const [searchQuery, setSearchQuery] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isImportingLink, setIsImportingLink] = useState(false);
  const [searchResults, setSearchResults] = useState<PodcastEpisode[]>([]);
  const [catalogShows, setCatalogShows] = useState<CatalogShow[]>([]);
  const [addingShowKey, setAddingShowKey] = useState<string | null>(null);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [showImportSection, setShowImportSection] = useState(false);
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [isImportingSpotify, setIsImportingSpotify] = useState(false);
  const [isScanningSpotify, setIsScanningSpotify] = useState(false);
  const [spotifyImportItems, setSpotifyImportItems] = useState<SpotifyPodcastImportItem[]>([]);
  const [spotifyImportSummary, setSpotifyImportSummary] = useState<SpotifyPodcastImportSummary | null>(null);
  const [spotifyImportProgress, setSpotifyImportProgress] = useState<string | null>(null);
  const [episodesPerShow, setEpisodesPerShow] = useState(10);
  const [isImportingOpml, setIsImportingOpml] = useState(false);
  const [opmlFile, setOpmlFile] = useState<File | null>(null);
  const [openingSeriesTitle, setOpeningSeriesTitle] = useState<string | null>(null);
  
  // Search pagination state
  const [searchOffset, setSearchOffset] = useState(0);
  const [hasMoreLocal, setHasMoreLocal] = useState(false);
  const [totalLocal, setTotalLocal] = useState<number | null>(null);
  const [taddyPage, setTaddyPage] = useState(1);
  const [hasMoreTaddy, setHasMoreTaddy] = useState(false);
  const [totalTaddy, setTotalTaddy] = useState<number | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Tipping state
  const [showBidConfirmationModal, setShowBidConfirmationModal] = useState(false);
  const [selectedEpisode, setSelectedEpisode] = useState<PodcastEpisode | null>(null);
  const [isPlacingBid, setIsPlacingBid] = useState(false);
  const selectedEpisodeTipStats = useMemo(
    () => resolveTipStatInputs(selectedEpisode, user),
    [selectedEpisode, user]
  );
  const selectedEpisodeMinTip = selectedEpisode?.minimumBid ?? 0.01;
  const selectedEpisodeDefaultTip = Math.max(
    selectedEpisodeMinTip,
    globalAverageTip
  );

  // Share state
  const [isMobile, setIsMobile] = useState(false);
  const [showShareDropdown, setShowShareDropdown] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const shareDropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Top Podcast Series
  const [topPodcastSeries, setTopPodcastSeries] = useState<Array<{
    _id: string;
    title: string;
    coverArt?: string;
    description?: string;
    genres?: string[];
    tuneBytes?: number;
    episodeCount: number;
  }>>([]);
  const [isLoadingTopSeries, setIsLoadingTopSeries] = useState(true);

  useEffect(() => {
    fetchChart();
    setVisibleEpisodeCount(EPISODE_PAGE_SIZE);
  }, [filters, selectedLocation?.placeId, locationScope, token]);

  // Fetch Spotify connection status when user is logged in
  useEffect(() => {
    if (user && token) {
      fetch(`${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/podcasts/spotify-status`, {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then(res => res.json())
        .then(data => setSpotifyConnected(!!data.connected))
        .catch(() => setSpotifyConnected(false));
    } else {
      setSpotifyConnected(false);
    }
  }, [user, token]);

  // Handle OAuth callback when returning from Spotify connect
  useEffect(() => {
    const urlToken = searchParams.get('token');
    const oauthSuccess = searchParams.get('oauth_success');
    const error = searchParams.get('error');
    const message = searchParams.get('message');
    if (urlToken && oauthSuccess === 'true') {
      exchangeOAuthCode(searchParams.get('code')).then((exchanged) =>
        handleOAuthCallback(exchanged?.token || urlToken, exchanged?.refreshToken)
      ).then(() => {
        refreshUser?.();
        const next = new URLSearchParams(searchParams);
        next.delete('token');
        next.delete('code');
        next.delete('oauth_success');
        setSearchParams(next, { replace: true });
        toast.success('Spotify connected! You can now import your podcasts.');
      }).catch(() => toast.error('Failed to complete Spotify connection'));
    } else if (error === 'spotify_auth_failed') {
      if (
        isSpotifyAllowlistOAuthFailure({
          reason: searchParams.get('reason'),
          message,
        })
      ) {
        navigate(buildSpotifyRequestAccessPath(), { replace: true });
        return;
      }
      toast.error(
        clarifyOAuthErrorMessage(message, 'Spotify connection failed. Please try again.'),
        { autoClose: 12000, pauseOnHover: true }
      );
      const next = new URLSearchParams(searchParams);
      next.delete('error');
      next.delete('message');
      next.delete('reason');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, handleOAuthCallback, refreshUser, setSearchParams, navigate]);

  useEffect(() => {
    fetchTopSeries();
  }, []);

  // Sync selectedTags with filters.tag
  useEffect(() => {
    if (filters.tag) {
      // Add the filter tag to selectedTags if not already present
      setSelectedTags(prev => {
        const tagLower = filters.tag.toLowerCase();
        if (!prev.some(t => t.toLowerCase() === tagLower)) {
          return [...prev, filters.tag];
        }
        return prev;
      });
    } else {
      // Clear selectedTags when filter is cleared
      setSelectedTags([]);
    }
  }, [filters.tag]);

  const locationPlaceIdFromUrl = searchParams.get('location');
  const locationScopeFromUrl = searchParams.get('scope');

  useEffect(() => {
    if (!locationPlaceIdFromUrl) {
      setSelectedLocation(null);
      return;
    }

    let cancelled = false;
    locationAPI.resolve(locationPlaceIdFromUrl)
      .then((response) => {
        if (!cancelled) {
          setSelectedLocation(response.location as ResolvedLocation);
          setShowLocationFilter(true);
        }
      })
      .catch((error) => {
        console.error('Failed to resolve location from URL:', error);
        if (!cancelled) {
          setSelectedLocation({ placeId: locationPlaceIdFromUrl, display: locationPlaceIdFromUrl });
          setShowLocationFilter(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [locationPlaceIdFromUrl]);

  useEffect(() => {
    const nextScope = normalizeLocationScope(locationScopeFromUrl);
    setLocationScope((prev) => (prev === nextScope ? prev : nextScope));
  }, [locationScopeFromUrl]);

  const handleLocationFilterChange = (location: ResolvedLocation | null) => {
    setSelectedLocation(location);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (location?.placeId) next.set('location', location.placeId);
      else next.delete('location');
      return next;
    }, { replace: true });
  };

  const handleLocationScopeChange = (scope: LocationScope) => {
    setLocationScope(scope);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (scope === 'in') next.delete('scope');
      else next.set('scope', scope);
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Click outside to close share dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (shareDropdownRef.current && !shareDropdownRef.current.contains(event.target as Node)) {
        setShowShareDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setShowSearchResults(false);
      setSearchResults([]);
      setCatalogShows([]);
    }
  }, [searchQuery]);

  const fetchChart = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.category) params.append('category', filters.category);
      if (filters.genre) params.append('genre', filters.genre);
      if (filters.tag) params.append('tag', filters.tag);
      params.append('timeRange', filters.timeRange);
      params.append('sortBy', toPodcastChartSort(filters.sortBy));
      params.append('limit', '50');
      if (filters.listen && filters.listen !== 'all') params.append('listen', filters.listen);
      if (selectedLocation?.placeId) {
        params.append('locationPlaceId', selectedLocation.placeId);
        params.append('locationScope', locationScope);
      }

      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(
        `${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/podcasts/chart?${params}`,
        { headers }
      );

      if (!response.ok) {
        throw new Error('Failed to fetch podcast chart');
      }

      const data = await response.json();
      const episodesList = data.episodes || [];
      setEpisodes(episodesList);
      setServerTopLocations(Array.isArray(data.topLocations) ? data.topLocations : []);
      setAvailableFilters(data.filters || { categories: [], genres: [], tags: [] });
    } catch (error: any) {
      console.error('Error fetching chart:', error);
      toast.error('Failed to load podcast chart');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchTopSeries = async () => {
    setIsLoadingTopSeries(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/podcasts/top-series?limit=10`
      );

      if (!response.ok) {
        throw new Error('Failed to fetch top podcast series');
      }

      const data = await response.json();
      setTopPodcastSeries(data.series || []);
    } catch (error: any) {
      console.error('Error fetching top podcast series:', error);
      // Don't show toast error for this - it's not critical
    } finally {
      setIsLoadingTopSeries(false);
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      toast.error('Please enter a search query');
      return;
    }

    setIsSearching(true);
    setShowSearchResults(true);
    setCatalogShows([]);
    setSearchOffset(0);
    setTaddyPage(1);
    setHasMoreTaddy(false);
    setTotalTaddy(null);
    const allResults: PodcastEpisode[] = [];
    const seenGuids = new Set<string>();

    const addResults = (episodes: PodcastEpisode[], source: string) => {
      episodes.forEach(ep => {
        const key = episodeDedupeKey(ep);
        if (!seenGuids.has(key)) {
          seenGuids.add(key);
          allResults.push({
            ...ep,
            source: source as PodcastEpisode['source'],
            isExternal: source !== 'local',
            globalMediaAggregate: ep.globalMediaAggregate || 0
          });
        }
      });
    };

    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';

    try {
      const localParams = new URLSearchParams();
      localParams.append('q', searchQuery);
      if (filters.category) localParams.append('category', filters.category);
      if (filters.genre) localParams.append('genre', filters.genre);
      if (filters.tag) localParams.append('tag', filters.tag);
      localParams.append('limit', '50');
      localParams.append('offset', '0');

      const taddyParams = new URLSearchParams();
      taddyParams.append('q', searchQuery);
      taddyParams.append('max', '25');
      taddyParams.append('page', '1');

      const appleParams = new URLSearchParams();
      appleParams.append('q', searchQuery);
      appleParams.append('max', '50');

      const showParams = new URLSearchParams();
      showParams.append('q', searchQuery.trim());
      showParams.append('max', '12');

      const [localResponse, taddyResponse, appleResponse, appleShowsRes, taddyShowsRes, indexShowsRes] = await Promise.allSettled([
        fetch(`${backendUrl}/api/podcasts/search-episodes?${localParams}`),
        fetch(`${backendUrl}/api/podcasts/discovery/taddy/search-episodes?${taddyParams}`),
        fetch(`${backendUrl}/api/podcasts/discovery/apple/search-episodes?${appleParams}`),
        fetch(`${backendUrl}/api/podcasts/discovery/apple/search-podcasts?${showParams}`),
        fetch(`${backendUrl}/api/podcasts/discovery/taddy/search-podcasts?${showParams}`),
        fetch(`${backendUrl}/api/podcasts/discovery/podcastindex/search-podcasts?${showParams}`)
      ]);

      if (localResponse.status === 'fulfilled' && localResponse.value.ok) {
        const localData = await localResponse.value.json();
        const localEpisodes = (localData.episodes || []).map((ep: PodcastEpisode) => ({
          ...ep,
          source: 'local' as const,
          isExternal: false
        }));
        addResults(localEpisodes, 'local');
        setHasMoreLocal(localData.hasMore || false);
        setTotalLocal(localData.total || null);
        setSearchOffset(50);
      } else if (localResponse.status === 'rejected') {
        console.error('Error searching local database:', localResponse.reason);
      }

      if (taddyResponse.status === 'fulfilled' && taddyResponse.value.ok) {
        const taddyData = await taddyResponse.value.json();
        const episodesWithRaw = (taddyData.episodes || []).map((ep: any) => ({
          ...ep,
          rawData: ep
        }));
        addResults(episodesWithRaw, 'taddy');
        setHasMoreTaddy(taddyData.hasMore || false);
        setTotalTaddy(taddyData.total ?? null);
        setTaddyPage(1);
      } else if (taddyResponse.status === 'rejected') {
        console.error('Error searching Taddy:', taddyResponse.reason);
      }

      if (appleResponse.status === 'fulfilled' && appleResponse.value.ok) {
        const appleData = await appleResponse.value.json();
        const appleEpisodes = (appleData.episodes || []).map((ep: any) => ({
          ...ep,
          rawData: ep
        }));
        addResults(appleEpisodes, 'apple');
      } else if (appleResponse.status === 'rejected') {
        console.error('Error searching Apple Podcasts:', appleResponse.reason);
      }

      setSearchResults(allResults);
      const mergedShows = mergeCatalogShows(
        (await Promise.all([
          readCatalogShows(appleShowsRes, 'apple'),
          readCatalogShows(taddyShowsRes, 'taddy'),
          readCatalogShows(indexShowsRes, 'podcastindex'),
        ])).flat()
      );
      setCatalogShows(mergedShows);

      if (allResults.length === 0 && mergedShows.length === 0) {
        toast.info('No podcasts found. Try a different search term.');
      } else if (mergedShows.length > 0 && allResults.length === 0) {
        toast.success(`Found ${mergedShows.length} podcast${mergedShows.length === 1 ? '' : 's'} you can add`);
      } else {
        const sourceCounts = allResults.reduce((acc, ep) => {
          acc[ep.source || 'unknown'] = (acc[ep.source || 'unknown'] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);
        const sources = Object.entries(sourceCounts).map(([source, count]) => `${source} (${count})`).join(', ');
        const showNote = mergedShows.length
          ? ` and ${mergedShows.length} podcast${mergedShows.length === 1 ? '' : 's'}`
          : '';
        toast.success(`Found ${allResults.length} episodes${showNote} from: ${sources}`);
      }
    } catch (error: any) {
      console.error('Error searching:', error);
      toast.error('Failed to search podcasts');
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddCatalogShow = async (show: CatalogShow) => {
    if (!user) {
      toast.info('Please log in to add podcasts');
      navigate('/login');
      return;
    }

    setAddingShowKey(show.key);
    try {
      const token = localStorage.getItem('token');
      const language = /^[a-z]{2}$/i.test(show.language) ? show.language : 'en';
      const response = await fetch(
        `${backendBase()}/api/podcasts/discovery/create-or-find-series`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            seriesData: {
              title: show.title,
              description: show.description,
              author: show.author,
              image: show.image,
              categories: show.categories,
              language,
              rssUrl: show.rssUrl || undefined,
              taddyUuid: show.taddyUuid,
              podcastIndexId: show.podcastIndexId,
              iTunesId: show.iTunesId,
              appleId: show.appleId,
            },
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to add podcast');
      }
      if (!data.series?._id) {
        throw new Error('Podcast was created without an id');
      }

      toast.success(`Added ${data.series.title || show.title}`);
      navigate(`/podcast/${data.series._id}`);
    } catch (error: any) {
      console.error('Error adding podcast:', error);
      toast.error(error.message || 'Failed to add podcast');
    } finally {
      setAddingShowKey(null);
    }
  };

  const handleLoadMoreSearch = async () => {
    if (!searchQuery.trim() || isLoadingMore || (!hasMoreLocal && !hasMoreTaddy)) return;

    setIsLoadingMore(true);
    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000';
    const seenKeys = new Set(searchResults.map(episodeDedupeKey));
    const newEpisodes: PodcastEpisode[] = [];

    try {
      const fetches: Promise<void>[] = [];

      if (hasMoreLocal) {
        fetches.push((async () => {
          const params = new URLSearchParams();
          params.append('q', searchQuery);
          if (filters.category) params.append('category', filters.category);
          if (filters.genre) params.append('genre', filters.genre);
          if (filters.tag) params.append('tag', filters.tag);
          params.append('limit', '50');
          params.append('offset', searchOffset.toString());

          const localResponse = await fetch(`${backendUrl}/api/podcasts/search-episodes?${params}`);
          if (!localResponse.ok) return;

          const localData = await localResponse.json();
          const localEpisodes = (localData.episodes || []).map((ep: PodcastEpisode) => ({
            ...ep,
            source: 'local' as const,
            isExternal: false
          }));

          localEpisodes.forEach((ep: PodcastEpisode) => {
            const key = episodeDedupeKey(ep);
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              newEpisodes.push(ep);
            }
          });

          setHasMoreLocal(localData.hasMore || false);
          setSearchOffset(searchOffset + 50);
        })());
      }

      if (hasMoreTaddy) {
        const nextTaddyPage = taddyPage + 1;
        fetches.push((async () => {
          const taddyParams = new URLSearchParams();
          taddyParams.append('q', searchQuery);
          taddyParams.append('max', '25');
          taddyParams.append('page', nextTaddyPage.toString());

          const taddyResponse = await fetch(`${backendUrl}/api/podcasts/discovery/taddy/search-episodes?${taddyParams}`);
          if (!taddyResponse.ok) return;

          const taddyData = await taddyResponse.json();
          const taddyEpisodes = (taddyData.episodes || []).map((ep: any) => ({
            ...ep,
            source: 'taddy' as const,
            isExternal: true,
            rawData: ep
          }));

          taddyEpisodes.forEach((ep: PodcastEpisode) => {
            const key = episodeDedupeKey(ep);
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              newEpisodes.push(ep);
            }
          });

          setHasMoreTaddy(taddyData.hasMore || false);
          setTotalTaddy(taddyData.total ?? totalTaddy);
          setTaddyPage(nextTaddyPage);
        })());
      }

      await Promise.all(fetches);

      if (newEpisodes.length > 0) {
        setSearchResults(prev => [...prev, ...newEpisodes]);
        toast.success(`Loaded ${newEpisodes.length} more episodes`);
      } else {
        toast.info('No more unique episodes found');
      }
    } catch (error: any) {
      console.error('Error loading more search results:', error);
      toast.error('Failed to load more results');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleImportLink = async () => {
    if (!linkUrl.trim()) {
      toast.error('Please enter a podcast URL');
      return;
    }

    if (!user) {
      toast.error('Please log in to import podcasts');
      navigate('/login');
      return;
    }

    setIsImportingLink(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${backendBase()}/api/podcasts/import-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: linkUrl.trim(), maxEpisodes: 20 }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to import podcast');
      }

      const data = await response.json();

      if (data.type === 'episode' && data.episode) {
        const playableNote = data.playable === false ? ' (metadata only — no full audio yet)' : '';
        toast.success(`Imported episode: ${data.episode.title}${playableNote}`);
        fetchChart();
        setLinkUrl('');
      } else if (data.type === 'series' && data.series) {
        const epCount = data.episodesImported != null ? ` (+${data.episodesImported} episodes)` : '';
        toast.success(`Imported series: ${data.series.title}${epCount}`);
        setLinkUrl('');
        fetchChart();
      }
    } catch (error: any) {
      console.error('Error importing link:', error);
      toast.error(error.message || 'Failed to import podcast from URL');
    } finally {
      setIsImportingLink(false);
    }
  };

  const handleConnectSpotify = () => {
    if (!user) {
      toast.error('Please log in to connect Spotify');
      navigate('/login');
      return;
    }
    const baseUrl = import.meta.env.VITE_API_URL?.replace('/api', '') || backendBase();
    const redirectUrl = encodeURIComponent(`${window.location.origin}/podcasts?oauth_success=true`);
    const token = localStorage.getItem('token');
    window.location.href = `${baseUrl}/api/auth/spotify?link_account=true&redirect=${redirectUrl}${token ? `&token=${encodeURIComponent(token)}` : ''}`;
  };

  const handleScanSpotifyPodcasts = async () => {
    if (!user) {
      toast.error('Please log in to import podcasts');
      navigate('/login');
      return;
    }
    if (!spotifyConnected) {
      handleConnectSpotify();
      return;
    }

    const token = localStorage.getItem('token');
    if (!token) {
      toast.error('Please log in again');
      return;
    }

    setIsScanningSpotify(true);
    setSpotifyImportProgress('Starting Spotify scan…');
    setSpotifyImportItems([]);
    setSpotifyImportSummary(null);

    try {
      const startRes = await fetch(`${backendBase()}/api/podcasts/import-spotify/preview/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ limit: 50 }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) throw new Error(startData.error || 'Failed to start scan');

      const preview = await pollPodcastImportJob(startData.jobId, token, setSpotifyImportProgress);
      setSpotifyImportItems(preview.items || []);
      setSpotifyImportSummary(preview.summary || null);
      toast.success(
        `Found ${preview.summary?.total || 0} shows — ${preview.summary?.rssMatched || 0} matched to playable RSS`
      );
    } catch (err: any) {
      if (err.code === 'SPOTIFY_REAUTH' || /reconnect Spotify/i.test(err.message || '')) {
        setSpotifyConnected(false);
        toast.error('Spotify session expired — reconnect to continue');
      } else {
        toast.error(err.message || 'Failed to scan Spotify podcasts');
      }
    } finally {
      setIsScanningSpotify(false);
      setSpotifyImportProgress(null);
    }
  };

  const toggleSpotifyImportItem = (key: string) => {
    setSpotifyImportItems((prev) =>
      prev.map((item) =>
        item.key === key && item.resolveStatus !== 'in_library'
          ? { ...item, selected: !item.selected }
          : item
      )
    );
  };

  const setAllSpotifySelectable = (selected: boolean) => {
    setSpotifyImportItems((prev) =>
      prev.map((item) => (item.resolveStatus === 'in_library' ? item : { ...item, selected }))
    );
  };

  const handleImportSelectedSpotify = async () => {
    if (!user) {
      toast.error('Please log in to import podcasts');
      return;
    }
    const token = localStorage.getItem('token');
    if (!token) return;

    const selected = spotifyImportItems.filter((i) => i.selected);
    if (!selected.length) {
      toast.error('Select at least one show to import');
      return;
    }

    setIsImportingSpotify(true);
    setSpotifyImportProgress('Importing selected shows…');
    try {
      const startRes = await fetch(`${backendBase()}/api/podcasts/import-spotify/execute/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: selected, episodesPerShow }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) throw new Error(startData.error || 'Failed to start import');

      const results = await pollPodcastImportJob(startData.jobId, token, setSpotifyImportProgress);
      toast.success(
        `Imported ${results.seriesImported || 0} series and ${results.episodesImported || 0} playable episodes`
      );
      setSpotifyImportItems([]);
      setSpotifyImportSummary(null);
      fetchChart();
    } catch (err: any) {
      toast.error(err.message || 'Failed to import from Spotify');
    } finally {
      setIsImportingSpotify(false);
      setSpotifyImportProgress(null);
    }
  };

  const handleImportOpml = async () => {
    if (!user) {
      toast.error('Please log in to import podcasts');
      navigate('/login');
      return;
    }
    if (!opmlFile) {
      toast.error('Please select an OPML file first');
      return;
    }
    setIsImportingOpml(true);
    try {
      const formData = new FormData();
      formData.append('file', opmlFile);
      const res = await fetch(`${backendBase()}/api/podcasts/import-opml`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      toast.success(
        `Imported ${data.imported?.seriesCount || 0} series and ${data.imported?.episodeCount || 0} episodes from OPML`
      );
      setOpmlFile(null);
      fetchChart();
    } catch (err: any) {
      toast.error(err.message || 'Failed to import OPML');
    } finally {
      setIsImportingOpml(false);
    }
  };

  const handleImportAndTip = async (episode: PodcastEpisode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) {
      toast.info('Please log in to import and tip podcast episodes');
      navigate('/login');
      return;
    }

    // If already in database, just open tip modal
    if (!episode.isExternal && episode._id) {
      setSelectedEpisode(episode);
      setShowBidConfirmationModal(true);
      return;
    }

    // Import external episode first
    setIsPlacingBid(true);
    try {
      const token = localStorage.getItem('token');
      const raw = episode.rawData as any;

      // Build episodeData + seriesData per source. Backend expects series-first flow:
      // create/find series, then import episode and link it (artwork + series info come from series).
      let episodeData: any;
      let seriesData: any = null;

      if (episode.source === 'taddy') {
        // Taddy search returns converted format (title, podcastTitle, podcastImage, etc.).
        // Adapter expects raw-Taddy shape (uuid, name, podcastSeries: { uuid, name, imageUrl, rssUrl }).
        const podcastTitle = raw?.podcastTitle ?? episode.podcastTitle ?? '';
        const podcastImage = raw?.podcastImage ?? episode.podcastImage ?? null;
        const podcastSeriesUuid = raw?.podcastSeriesUuid ?? (episode as any).podcastSeriesUuid;
        const rssUrl = raw?.rssUrl ?? (episode as any).rssUrl ?? '';
        const publishedAt = raw?.publishedAt ?? raw?.releaseDate ?? episode.releaseDate ?? episode.publishedAt;
        let datePublishedSec = Math.floor(Date.now() / 1000);
        if (publishedAt) {
          const d = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
          if (!isNaN(d.getTime())) datePublishedSec = Math.floor(d.getTime() / 1000);
        }
        episodeData = {
          uuid: raw?.taddyUuid ?? episode.taddyUuid,
          name: raw?.title ?? episode.title,
          description: raw?.description ?? episode.description ?? '',
          duration: raw?.duration ?? episode.duration ?? 0,
          episodeNumber: raw?.episodeNumber ?? (episode as any).episodeNumber ?? null,
          seasonNumber: raw?.seasonNumber ?? (episode as any).seasonNumber ?? null,
          audioUrl: raw?.audioUrl ?? (episode as any).audioUrl ?? '',
          fileLength: raw?.audioSize ?? null,
          datePublished: datePublishedSec,
          podcastSeries: {
            uuid: podcastSeriesUuid,
            name: podcastTitle,
            imageUrl: podcastImage,
            rssUrl
          }
        };
        // Series must be created/found first so episode gets correct artwork and series link.
        if (podcastTitle) {
          seriesData = {
            title: podcastTitle,
            image: podcastImage,
            taddyUuid: podcastSeriesUuid || undefined,
            rssUrl: rssUrl || undefined,
            language: raw?.language ?? 'en'
          };
        }
      } else if (episode.source === 'podcastindex') {
        episodeData = {
          title: episode.title,
          description: episode.description,
          feedTitle: episode.podcastTitle,
          feedId: episode.feedId,
          feedImage: episode.podcastImage,
          feedAuthor: episode.podcastAuthor,
          duration: episode.duration || 0,
          enclosureUrl: (episode as any).audioUrl || '',
          datePublished: episode.releaseDate ? Math.floor(new Date(episode.releaseDate).getTime() / 1000) : Math.floor(Date.now() / 1000),
          id: episode.podcastIndexId,
          guid: (episode as any).guid || ''
        };
        if (episode.podcastTitle) {
          seriesData = {
            title: episode.podcastTitle,
            description: '',
            author: episode.podcastAuthor || '',
            image: episode.podcastImage || null,
            categories: episode.genres || [],
            language: 'en',
            podcastIndexId: episode.feedId?.toString()
          };
        }
      } else if (episode.source === 'apple') {
        episodeData = {
          trackName: episode.title,
          description: episode.description,
          collectionName: episode.podcastTitle,
          collectionId: episode.collectionId,
          artworkUrl600: episode.podcastImage,
          artistName: episode.podcastAuthor,
          trackTimeMillis: (episode.duration || 0) * 1000,
          trackId: episode.appleId,
          releaseDate: episode.releaseDate || new Date().toISOString()
        };
        if (episode.podcastTitle) {
          seriesData = {
            title: episode.podcastTitle,
            description: '',
            author: episode.podcastAuthor || '',
            image: episode.podcastImage || null,
            categories: episode.genres || [],
            language: 'en',
            iTunesId: episode.collectionId
          };
        }
      } else {
        episodeData = raw || {};
      }

      const response = await fetch(
        `${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/podcasts/discovery/import-single-episode`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            source: episode.source,
            episodeData,
            seriesData
          })
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to import episode');
      }

      const data = await response.json();
      const imported = data.episode;

      toast.success(`Imported: ${imported.title}`);

      // Use API response for artwork and series (populated when series was created/found)
      const coverArt = imported.coverArt ?? imported.podcastSeries?.coverArt ?? episode.podcastImage ?? episode.coverArt;
      const podcastSeries = imported.podcastSeries ?? (episode.podcastTitle ? { _id: '', title: episode.podcastTitle, coverArt: episode.podcastImage } : undefined);

      const updatedEpisode: PodcastEpisode = {
        ...episode,
        _id: imported._id,
        isExternal: false,
        source: 'local',
        globalMediaAggregate: imported.globalMediaAggregate ?? 0,
        coverArt: coverArt || undefined,
        podcastSeries: podcastSeries ? { _id: podcastSeries._id, title: podcastSeries.title, coverArt: podcastSeries.coverArt } : undefined,
        podcastTitle: podcastSeries?.title ?? episode.podcastTitle
      };

      setSearchResults(prev => prev.map(ep =>
        ep.title === episode.title && ep.podcastTitle === episode.podcastTitle
          ? updatedEpisode
          : ep
      ));

      setSelectedEpisode(updatedEpisode);
      setShowBidConfirmationModal(true);
    } catch (error: any) {
      console.error('Error importing episode:', error);
      toast.error(error.message || 'Failed to import episode');
    } finally {
      setIsPlacingBid(false);
    }
  };

  const handleTipClick = (episode: PodcastEpisode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) {
      toast.info('Please log in to tip podcast episodes');
      navigate('/login');
      return;
    }
    setSelectedEpisode(episode);
    setShowBidConfirmationModal(true);
  };

  const handlePlaceBid = async (tags: string[], amount: number) => {
    if (!selectedEpisode || !user) return;

    const tipAmount = Number.isFinite(amount) && amount > 0 ? amount : selectedEpisodeDefaultTip;
    if (tipAmount < selectedEpisodeMinTip) {
      toast.error(`Minimum tip is £${selectedEpisodeMinTip.toFixed(2)}`);
      return;
    }

    setIsPlacingBid(true);
    try {
      const episodeId = selectedEpisode._id || selectedEpisode.id;
      if (!episodeId) {
        toast.error('Episode ID not found');
        return;
      }
      const result = await mediaAPI.placeGlobalBid(episodeId, tipAmount, undefined, tags);
      if (typeof result.updatedBalance === 'number') updateBalance(result.updatedBalance);
      const tipPence = Math.round(tipAmount * 100);
      setEpisodes((prev) =>
        prev.map((episode) => {
          const id = episode._id || episode.id;
          if (id !== episodeId) return episode;
          return {
            ...episode,
            globalMediaAggregate: (episode.globalMediaAggregate || 0) + tipPence,
          };
        })
      );
      toast.success(`Tip of £${tipAmount.toFixed(2)} placed successfully!`);
      setShowBidConfirmationModal(false);
      setSelectedEpisode(null);
    } catch (error: any) {
      console.error('Error placing bid:', error);
      toast.error(error.response?.data?.error || 'Failed to place tip');
    } finally {
      setIsPlacingBid(false);
    }
  };

  const { setCurrentEpisode, play, currentEpisode } = usePodcastPlayerStore();

  const handleEpisodeClick = (episode: PodcastEpisode) => {
    const episodeId = episode._id || episode.id;
    if (episodeId) {
      navigate(`/podcasts/${episodeId}`);
    }
  };

  const [fetchingPlayId, setFetchingPlayId] = useState<string | null>(null);

  const handleQueuePlay = async (episode: PodcastEpisode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!requireAuthToPlay()) return;
    const ep = {
      _id: episode._id,
      id: episode.id,
      title: episode.title,
      duration: episode.duration,
      coverArt: episode.coverArt || episode.podcastImage || episode.podcastSeries?.coverArt,
      podcastSeries: episode.podcastSeries,
      podcastTitle: episode.podcastTitle,
      sources: episode.sources,
      audioUrl: episode.audioUrl,
      enclosure: episode.enclosure,
    };
    if (getEpisodeAudioUrl(ep)) {
      setCurrentEpisode(ep);
      play();
      toast.success(`Now playing: ${episode.title}`);
      return;
    }
    const id = episode._id || episode.id;
    if (!id) {
      toast.error('No playable audio for this episode');
      return;
    }
    setFetchingPlayId(id);
    const toastId = toast.loading('Loading episode...');
    try {
      const { media } = await mediaAPI.getProfile(id);
      const loaded = {
        _id: media._id,
        id: media.uuid,
        title: media.title,
        duration: media.duration,
        coverArt: media.coverArt,
        podcastSeries: typeof media.podcastSeries === 'object' ? media.podcastSeries : undefined,
        sources: media.sources,
      };
      if (!getEpisodeAudioUrl(loaded)) {
        toast.error('No playable audio for this episode');
        return;
      }
      setCurrentEpisode(loaded);
      play();
      toast.success(`Now playing: ${media.title}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to load episode');
    } finally {
      setFetchingPlayId(null);
      toast.dismiss(toastId);
    }
  };

  const handleSeriesClick = async (episode: PodcastEpisode, e: React.MouseEvent) => {
    e.stopPropagation();
    
    if (!user) {
      toast.info('Please log in to view podcast series');
      navigate('/login');
      return;
    }

    // If series already exists in database, navigate directly
    if (episode.podcastSeries?._id) {
      navigate(`/podcast/${episode.podcastSeries._id}`);
      return;
    }

    // Otherwise, create or find the series first
    try {
      setOpeningSeriesTitle(episode.podcastTitle || 'this show');
      const token = localStorage.getItem('token');
      
      // Prepare series data based on episode source
      let seriesData: any = null;
      
      if (episode.podcastTitle) {
        seriesData = {
          title: episode.podcastTitle,
          description: '',
          author: episode.podcastAuthor || '',
          image: episode.podcastImage || episode.coverArt || null,
          categories: episode.genres || [],
          language: 'en'
        };
        
        // Add external IDs and RSS URL based on source
        if (episode.source === 'taddy') {
          if ((episode as any).podcastSeriesUuid) {
            seriesData.taddyUuid = (episode as any).podcastSeriesUuid;
          }
          // Get RSS URL from episode's rawData (from Taddy search)
          if ((episode as any).rawData?.podcastSeries?.rssUrl) {
            seriesData.rssUrl = (episode as any).rawData.podcastSeries.rssUrl;
          }
        } else if (episode.source === 'podcastindex' && episode.feedId) {
          seriesData.podcastIndexId = episode.feedId.toString();
        } else if (episode.source === 'apple' && episode.collectionId) {
          seriesData.iTunesId = episode.collectionId;
        }
      }

      if (!seriesData) {
        toast.error('Unable to determine podcast series information');
        return;
      }

      // Create or find series via backend
      const response = await fetch(
        `${import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'}/api/podcasts/discovery/create-or-find-series`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ seriesData })
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create/find series');
      }

      const data = await response.json();
      navigate(`/podcast/${data.series._id}`);
    } catch (error: any) {
      console.error('Error creating/finding series:', error);
      toast.error(error.message || 'Failed to load podcast series');
    } finally {
      setOpeningSeriesTitle(null);
    }
  };

  const handleTimeRangeChange = (timeRange: string) => {
    setFilters((prev) => ({ ...prev, timeRange }));
  };

  // Share functionality
  const shareUrl = window.location.href;
  const shareText = `Check out the top podcast episodes on Tuneable! Support your favourite Creators and discover new content.`;

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Tuneable Podcast Chart',
          text: shareText,
          url: shareUrl,
        });
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Error sharing:', err);
        }
      }
    } else {
      handleCopyLink();
    }
  };

  const handleShare = (platform: string) => {
    try {
      const encodedUrl = encodeURIComponent(shareUrl);
      const encodedText = encodeURIComponent(shareText);

      const shareUrls: Record<string, string> = {
        twitter: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
        facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}&hashtag=Tuneable`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      };

      if (shareUrls[platform]) {
        const shareWindow = window.open(
          shareUrls[platform], 
          '_blank', 
          'width=600,height=400,menubar=no,toolbar=no,resizable=yes,scrollbars=yes'
        );
        
        if (!shareWindow || shareWindow.closed || typeof shareWindow.closed === 'undefined') {
          toast.warning('Popup blocked. Please allow popups for this site to share.');
        }
      }
    } catch (error) {
      console.error(`Error sharing to ${platform}:`, error);
      toast.error(`Failed to open ${platform} share. Please try again.`);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopySuccess(true);
      toast.success('Link copied to clipboard!');
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
      toast.error('Failed to copy link');
    }
  };

  const displayEpisodes = useMemo(() => {
    if (showSearchResults) return searchResults;
    const liveTerm = searchQuery.trim();
    if (!liveTerm) return episodes;
    return episodes.filter((episode) => episodeMatchesLiveQuery(episode, liveTerm));
  }, [showSearchResults, searchResults, episodes, searchQuery]);

  const topLocations = useMemo(() => {
    if (displayEpisodes.length === 0) {
      return [] as Array<{ pick: NonNullable<ReturnType<typeof getCountryPickFromLocation>>; total: number; count: number }>;
    }
    const startDate = getTimeRangeStartDate(filters.timeRange);
    const counts: Record<string, { pick: NonNullable<ReturnType<typeof getCountryPickFromLocation>>; total: number; count: number }> = {};

    for (const episode of displayEpisodes) {
      for (const bid of episode.bids || []) {
        if (bid.status && bid.status !== 'active') continue;
        if (startDate) {
          const created = bid.createdAt ? new Date(bid.createdAt) : null;
          if (!created || created < startDate) continue;
        }

        const countryPick = getCountryPickFromLocation(bid.userId?.homeLocation)
          || getCountryPickFromLocation(bid.userId?.secondaryLocation);
        if (!countryPick?.placeId) continue;

        const key = countryPick.placeId;
        const amount = typeof bid.amount === 'number' ? bid.amount : 0;
        if (!counts[key]) counts[key] = { pick: countryPick, total: 0, count: 0 };
        counts[key].total += amount;
        counts[key].count += 1;
      }
    }

    return Object.values(counts).sort((a, b) => b.total - a.total || b.count - a.count);
  }, [displayEpisodes, filters.timeRange]);

  const locationQuickPicks = useMemo((): LocationQuickPick[] => {
    const home = user?.homeLocation || user?.secondaryLocation;
    if (serverTopLocations.length > 0) {
      return quickPicksFromTopLocations(serverTopLocations, home);
    }
    const userPlaceId = getCountryPickFromLocation(home)?.placeId;
    const picks: LocationQuickPick[] = [];

    for (const { pick, total } of topLocations) {
      if (picks.length >= 18) break;
      if (picks.some((p) => p.placeId === pick.placeId)) continue;
      picks.push({
        ...pick,
        total,
        isUser: Boolean(userPlaceId && userPlaceId === pick.placeId),
      });
    }

    return picks;
  }, [serverTopLocations, topLocations, user?.homeLocation, user?.secondaryLocation]);

  // Top Tags cloud (similar to Party page)
  const topTags = useMemo(() => {
    if (displayEpisodes.length === 0) return [] as Array<{ tag: string; total: number; count: number }>;
    const counts: Record<string, { total: number; count: number }> = {};

    for (const episode of displayEpisodes) {
      const tags: string[] = Array.isArray(episode.tags) ? episode.tags : [];
      const value = typeof episode.globalMediaAggregate === 'number' ? episode.globalMediaAggregate : 0;

      for (const raw of tags) {
        const t = (raw || '').trim().toLowerCase();
        if (!t) continue;
        if (!counts[t]) counts[t] = { total: 0, count: 0 };
        counts[t].total += value;
        counts[t].count += 1;
      }
    }

    return Object.entries(counts)
      .map(([tag, v]) => ({ tag, total: v.total, count: v.count }))
      .sort((a, b) => b.total - a.total || b.count - a.count)
      .slice(0, 15);
  }, [displayEpisodes]);

  // Selected tag filters (canonical form for matching)
  const selectedTagFilters = useMemo(() => {
    return selectedTags
      .map(t => t && typeof t === 'string' ? getCanonicalTag(t) : '')
      .filter(t => t);
  }, [selectedTags]);

  const visibleEpisodes = showSearchResults
    ? displayEpisodes
    : displayEpisodes.slice(0, visibleEpisodeCount);

  const canPlayEpisode = (episode: PodcastEpisode) => {
    if (episode.isPlayable === true) return true;
    if (
      getEpisodeAudioUrl({
        title: episode.title,
        _id: episode._id,
        id: episode.id,
        sources: episode.sources,
        audioUrl: episode.audioUrl,
        enclosure: episode.enclosure,
      })
    ) {
      return true;
    }
    return !!(episode._id || episode.id);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-900 via-purple-900/20 to-gray-900 text-white">
      <GlobalChartLocationHero
        chartKind="podcasts"
        onChartKindChange={(kind) => {
          if (kind === 'podcasts') return;
          navigate(kind === 'books' ? '/books' : '/party/global?period=all-time');
        }}
        contentNoun="Podcasts"
        selectedLocation={selectedLocation}
        locationScope={locationScope}
        onLocationScopeChange={handleLocationScopeChange}
        showLocationFilter={showLocationFilter}
        onToggleLocationFilter={() => setShowLocationFilter((open) => !open)}
        onLocationChange={handleLocationFilterChange}
        locationQuickPicks={locationQuickPicks}
        popularLocationsLabel={filters.timeRange !== 'all' ? formatTimeRangeLabel(filters.timeRange).toLowerCase() : undefined}
      />

      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 sm:py-3">
        {/* Tag / Time / Search / Share controls */}
        <div className="mb-4 md:mb-6">
          <div className="flex flex-wrap justify-center items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTagFilterCloud((open) => !open)}
              className={`px-3 sm:px-4 py-2 rounded-lg hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm flex items-center gap-1.5 sm:gap-2 ${
                showTagFilterCloud ? 'bg-gray-700 ring-1 ring-purple-500/50' : 'bg-gray-800'
              }`}
            >
              <Tag className="h-4 w-4 text-purple-400 flex-shrink-0" />
              Tag
              {selectedTagFilters.length > 0 && (
                <span className="text-xs text-purple-300 font-normal truncate max-w-[8rem] sm:max-w-[12rem]">
                  ({selectedTagFilters.map((t) => `#${t}`).join(', ')})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowTimeFilter((open) => !open)}
              className={`px-3 sm:px-4 py-2 rounded-lg hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm flex items-center gap-1.5 sm:gap-2 ${
                showTimeFilter ? 'bg-gray-700 ring-1 ring-purple-500/50' : 'bg-gray-800'
              }`}
            >
              <Clock className="h-4 w-4 text-purple-400 flex-shrink-0" />
              {formatTimeRangeLabel(filters.timeRange)}
            </button>
            <ChartSortTrigger
              sort={filters.sortBy}
              open={showSortPanel}
              onToggle={() => setShowSortPanel((open) => !open)}
            />
            {user ? (
              <ListenStateTrigger
                state={filters.listen}
                open={showListenPanel}
                onToggle={() => setShowListenPanel((open) => !open)}
              />
            ) : null}
            <div className="relative" ref={shareDropdownRef}>
              {isMobile && 'share' in navigator ? (
                <button
                  onClick={handleNativeShare}
                  className="px-3 sm:px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm flex items-center gap-1.5"
                >
                  <Share2 className="h-4 w-4 text-purple-400" />
                  Share
                </button>
              ) : (
                <>
                  <button
                    onClick={() => setShowShareDropdown(!showShareDropdown)}
                    className="px-3 sm:px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm flex items-center gap-1.5"
                  >
                    <Share2 className="h-4 w-4 text-purple-400" />
                    Share
                    <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${showShareDropdown ? 'rotate-180' : ''}`} />
                  </button>
                  {showShareDropdown && (
                    <div className="absolute top-full right-0 mt-2 w-48 bg-gray-900 border border-gray-700 rounded-lg shadow-xl z-50">
                      <div className="py-2">
                        <button onClick={() => { handleShare('twitter'); setShowShareDropdown(false); }} className="w-full px-4 py-2 text-left flex items-center gap-3 hover:bg-gray-800 transition-colors">
                          <Twitter className="h-4 w-4 text-blue-400" /><span className="text-sm text-white">Twitter/X</span>
                        </button>
                        <button onClick={() => { handleShare('facebook'); setShowShareDropdown(false); }} className="w-full px-4 py-2 text-left flex items-center gap-3 hover:bg-gray-800 transition-colors">
                          <Facebook className="h-4 w-4 text-blue-500" /><span className="text-sm text-white">Facebook</span>
                        </button>
                        <button onClick={() => { handleShare('linkedin'); setShowShareDropdown(false); }} className="w-full px-4 py-2 text-left flex items-center gap-3 hover:bg-gray-800 transition-colors">
                          <Linkedin className="h-4 w-4 text-blue-600" /><span className="text-sm text-white">LinkedIn</span>
                        </button>
                        <div className="border-t border-gray-700 my-1" />
                        <button onClick={() => { handleCopyLink(); setShowShareDropdown(false); }} className="w-full px-4 py-2 text-left flex items-center gap-3 hover:bg-gray-800 transition-colors">
                          {copySuccess ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4 text-gray-400" />}
                          <span className="text-sm text-white">{copySuccess ? 'Copied!' : 'Copy Link'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {showTagFilterCloud && (
            <div className="card p-3 md:p-6 mt-3">
              <div className="flex items-center justify-between mb-1 md:mb-3">
                <h3 className="text-lg font-semibold text-white flex items-center">
                  <Tag className="h-4 w-4 mr-2 text-purple-400" />
                  Top Tags
                </h3>
                <div className="flex items-center gap-2">
                  {selectedTags.length > 0 && (
                    <button onClick={() => { setSelectedTags([]); setFilters((f) => ({ ...f, tag: '' })); }} className="text-sm text-purple-300 hover:text-white">
                      Clear tags
                    </button>
                  )}
                  <button type="button" onClick={() => setShowTagFilterCloud(false)} className="text-sm text-gray-400 hover:text-white">
                    Hide
                  </button>
                </div>
              </div>
              {topTags.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {topTags.map(({ tag, total }) => {
                    const selected = selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
                    const weight = Math.max(0.75, Math.min(1.25, total / 50));
                    const sizeClass = weight > 1.1 ? 'text-sm' : weight > 0.95 ? 'text-xs' : 'text-[10px]';
                    return (
                      <button
                        key={tag}
                        onClick={() => {
                          if (selected) {
                            setSelectedTags((prev) => prev.filter((t) => t.toLowerCase() !== tag.toLowerCase()));
                            if (filters.tag === tag) setFilters((f) => ({ ...f, tag: '' }));
                          } else {
                            setSelectedTags((prev) => [...prev, tag]);
                            setFilters((f) => ({ ...f, tag }));
                          }
                        }}
                        className={`rounded-full px-3 py-1 transition-colors ${sizeClass} ${
                          selected ? 'bg-purple-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-800'
                        }`}
                        title={`${penceToPounds(total)} total across episodes`}
                      >
                        #{tag}
                        <span className="ml-2 text-[10px] opacity-70">{penceToPounds(total)}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-gray-400 text-sm">No tags yet.</p>
              )}
              <div className="mt-4 pt-4 border-t border-gray-700/50">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-2 gap-1">
                  <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5 text-amber-400" />
                    Champions
                  </h4>
                  {selectedLocation?.placeId ? (
                    <span className="text-xs text-purple-300">
                      Scoped with chart location
                    </span>
                  ) : (
                    <span className="text-xs text-gray-400">For the playing episode</span>
                  )}
                </div>
                {(() => {
                  const focusEpisode = currentEpisode || selectedEpisode;
                  const mediaId =
                    (focusEpisode as any)?._id ||
                    (focusEpisode as any)?.id ||
                    (focusEpisode as any)?.uuid ||
                    null;
                  if (!mediaId) {
                    return (
                      <p className="text-xs text-gray-500 text-center py-3">
                        Play an episode to see its Champions.
                      </p>
                    );
                  }
                  return (
                    <div className="max-h-[28rem] overflow-y-auto pr-1">
                      <MediaChampions
                        mediaId={String(mediaId)}
                        maxDisplay={10}
                        compact
                        mediaTitle={(focusEpisode as any)?.title}
                        seedLocation={selectedLocation}
                      />
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {showTimeFilter && (
            <div className="card p-3 md:p-6 mt-3 max-w-2xl mx-auto">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-lg font-semibold text-white flex items-center">
                  <Clock className="h-4 w-4 mr-2 text-purple-400" />
                  Time Period
                </h3>
                <button type="button" onClick={() => setShowTimeFilter(false)} className="text-sm text-gray-400 hover:text-white">
                  Hide
                </button>
              </div>
              <div className="flex flex-row flex-nowrap gap-1 sm:gap-2 justify-center items-center max-w-full overflow-hidden">
                {TIME_RANGE_OPTIONS.map((period) => (
                  <button
                    key={period.key}
                    onClick={() => handleTimeRangeChange(period.key)}
                    className={`flex-1 min-w-0 px-1.5 sm:px-3 py-1.5 sm:py-2 rounded-md font-medium transition-colors text-xs sm:text-sm truncate ${
                      filters.timeRange === period.key
                        ? 'bg-purple-700 text-white'
                        : 'bg-gray-800 text-gray-300 hover:bg-gray-600'
                    }`}
                  >
                    {period.label}
                  </button>
                ))}
              </div>
              {(availableFilters.categories.length > 0 || availableFilters.genres.length > 0) && (
                <div className="mt-4 pt-4 border-t border-gray-700/50 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {availableFilters.categories.length > 0 && (
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Category</label>
                      <select
                        value={filters.category}
                        onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
                        className="w-full bg-gray-700 text-white rounded-lg px-3 py-2 border border-gray-600 text-sm focus:border-purple-500 focus:outline-none"
                      >
                        <option value="">All Categories</option>
                        {availableFilters.categories.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {availableFilters.genres.length > 0 && (
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Genre</label>
                      <select
                        value={filters.genre}
                        onChange={(e) => setFilters((f) => ({ ...f, genre: e.target.value }))}
                        className="w-full bg-gray-700 text-white rounded-lg px-3 py-2 border border-gray-600 text-sm focus:border-purple-500 focus:outline-none"
                      >
                        <option value="">All Genres</option>
                        {availableFilters.genres.map((genre) => (
                          <option key={genre} value={genre}>{genre}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {showListenPanel && user ? (
            <ListenStatePanel
              state={filters.listen}
              onChange={(next) => setFilters((f) => ({ ...f, listen: next }))}
              onHide={() => setShowListenPanel(false)}
            />
          ) : null}

          {showSortPanel && (
            <ChartSortPanel
              sort={filters.sortBy}
              onChange={(next) => setFilters((f) => ({ ...f, sortBy: next }))}
              onHide={() => setShowSortPanel(false)}
            />
          )}

          <div className="w-full max-w-2xl mx-auto mt-3">
            <div className="relative flex items-center bg-gray-800 rounded-xl border border-gray-700 focus-within:border-purple-500 transition-colors">
              <Search className="ml-3 h-5 w-5 text-gray-400 flex-shrink-0" aria-hidden />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearch();
                  }
                }}
                placeholder="Filter by title, series, or tag"
                className="flex-1 py-2.5 pl-2 pr-3 bg-transparent text-white placeholder-gray-400 focus:outline-none text-sm sm:text-base"
                aria-label="Filter podcasts in this chart"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <button
                type="button"
                onClick={() => setShowImportSection(!showImportSection)}
                aria-expanded={showImportSection}
                className={`px-3 sm:px-4 py-2 rounded-lg hover:bg-gray-700 text-gray-200 font-medium transition-colors text-xs sm:text-sm ${
                  showImportSection ? 'bg-gray-700 ring-1 ring-purple-500/50' : 'bg-gray-800'
                }`}
              >
                Import
              </button>
            </div>
            {searchQuery.trim() && !showSearchResults && (
              <div className="mt-3 flex flex-col items-center gap-2">
                {displayEpisodes.length > 0 && (
                  <p className="text-xs text-purple-300">
                    {displayEpisodes.length} episode{displayEpisodes.length !== 1 ? 's' : ''} in chart match
                  </p>
                )}
                <AddMediaPrompt
                  loading={isSearching}
                  onClick={() => {
                    void handleSearch();
                  }}
                />
              </div>
            )}

            {showImportSection ? (
              <div className="card p-4 sm:p-6 mt-3">
                <div className="space-y-4">
                  <p className="text-xs text-gray-400">
                    Spotify &amp; Apple identify shows you care about; we match them to RSS / Podcast Index so episodes are fully playable on Tuneable.
                  </p>
                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Import from URL</h4>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        value={linkUrl}
                        onChange={(e) => setLinkUrl(e.target.value)}
                        placeholder="Paste Apple Podcasts, Spotify show/episode, or RSS URL…"
                        className="flex-1 bg-gray-700 text-white rounded-lg px-4 py-3 border border-gray-600 focus:border-purple-500 focus:outline-none"
                      />
                      <button
                        onClick={handleImportLink}
                        disabled={isImportingLink || !linkUrl.trim()}
                        className="px-6 py-3 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center justify-center gap-2"
                      >
                        {isImportingLink ? <><Loader className="h-5 w-5 animate-spin" /><span>Importing...</span></> : <><LinkIcon className="h-5 w-5" /><span>Import</span></>}
                      </button>
                    </div>
                    {isImportingLink && (
                      <div className="mt-3">
                        <EntertainingLoader
                          flavor="podcast"
                          size="inline"
                          headline="Importing this show…"
                          detail="Resolving the URL and pulling episodes from the feed."
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Import from Spotify</h4>
                    <p className="text-xs text-gray-500 mb-2">
                      Scans your saved shows, matches each to a playable RSS feed, then lets you choose what to import.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        onClick={handleScanSpotifyPodcasts}
                        disabled={isScanningSpotify || isImportingSpotify || !user}
                        className="px-4 py-2.5 bg-green-600 hover:bg-green-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-2"
                      >
                        {isScanningSpotify
                          ? <><Loader className="h-5 w-5 animate-spin" /><span>Scanning…</span></>
                          : spotifyConnected
                            ? <><Music2 className="h-5 w-5" /><span>Scan My Spotify Podcasts</span></>
                            : <><Music2 className="h-5 w-5" /><span>Connect Spotify &amp; Scan</span></>}
                      </button>
                      {spotifyImportItems.length > 0 && (
                        <>
                          <label className="text-xs text-gray-400 flex items-center gap-2">
                            Episodes / show
                            <select
                              value={episodesPerShow}
                              onChange={(e) => setEpisodesPerShow(Number(e.target.value))}
                              className="bg-gray-700 border border-gray-600 rounded px-2 py-1 text-white"
                            >
                              {[5, 10, 20, 30, 50].map((n) => (
                                <option key={n} value={n}>{n}</option>
                              ))}
                            </select>
                          </label>
                          <button
                            onClick={handleImportSelectedSpotify}
                            disabled={isImportingSpotify || !spotifyImportItems.some((i) => i.selected)}
                            className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-2"
                          >
                            {isImportingSpotify
                              ? <><Loader className="h-5 w-5 animate-spin" /><span>Importing…</span></>
                              : <span>Import selected ({spotifyImportItems.filter((i) => i.selected).length})</span>}
                          </button>
                        </>
                      )}
                    </div>
                    {(spotifyImportProgress || isScanningSpotify || isImportingSpotify) && (
                      <p className="text-xs text-purple-300 mt-2">{spotifyImportProgress || 'Working…'}</p>
                    )}
                    {spotifyImportSummary && (
                      <p className="text-xs text-gray-400 mt-2">
                        {spotifyImportSummary.total} shows · {spotifyImportSummary.rssMatched} playable matches · {spotifyImportSummary.inLibrary} already in library · {spotifyImportSummary.unresolved} unresolved
                      </p>
                    )}
                    {spotifyImportItems.length > 0 && (
                      <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-gray-700 divide-y divide-gray-700/80">
                        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-gray-800/95 px-3 py-2 text-xs text-gray-400">
                          <button type="button" className="hover:text-white" onClick={() => setAllSpotifySelectable(true)}>Select all</button>
                          <button type="button" className="hover:text-white" onClick={() => setAllSpotifySelectable(false)}>Clear</button>
                        </div>
                        {spotifyImportItems.map((item) => {
                          const badge =
                            item.resolveStatus === 'in_library'
                              ? { label: 'In library', className: 'bg-green-900/40 text-green-300' }
                              : item.resolveStatus === 'rss_matched'
                                ? { label: 'Playable RSS', className: 'bg-blue-900/40 text-blue-300' }
                                : { label: 'No RSS match', className: 'bg-amber-900/40 text-amber-200' };
                          return (
                            <label
                              key={item.key}
                              className={`flex items-start gap-3 px-3 py-2.5 ${item.resolveStatus === 'in_library' ? 'opacity-60' : 'hover:bg-gray-700/40 cursor-pointer'}`}
                            >
                              <input
                                type="checkbox"
                                className="mt-1"
                                checked={!!item.selected}
                                disabled={item.resolveStatus === 'in_library'}
                                onChange={() => toggleSpotifyImportItem(item.key)}
                              />
                              {item.coverArt ? (
                                <img src={item.coverArt} alt="" className="h-10 w-10 rounded object-cover flex-shrink-0" />
                              ) : (
                                <div className="h-10 w-10 rounded bg-gray-700 flex-shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm text-white truncate">{item.title}</span>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded border border-transparent ${badge.className}`}>{badge.label}</span>
                                </div>
                                <p className="text-xs text-gray-500 truncate">{item.publisher || 'Unknown publisher'}</p>
                                {item.matchedTitle && item.matchedTitle !== item.title && (
                                  <p className="text-[11px] text-gray-500 truncate">Matched: {item.matchedTitle}</p>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Import from OPML</h4>
                    <p className="text-xs text-gray-500 mb-2">
                      Best for Apple Podcasts / Overcast / Pocket Casts: export an OPML of your subscriptions, then upload it here.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <label className="flex-1 flex items-center gap-2 px-4 py-2.5 bg-gray-700 rounded-lg border border-gray-600 cursor-pointer hover:bg-gray-600 transition-colors">
                        <Upload className="h-5 w-5 text-purple-400" />
                        <span className="text-sm text-gray-300 truncate">{opmlFile ? opmlFile.name : 'Choose OPML file...'}</span>
                        <input type="file" accept=".opml,.xml" className="hidden" onChange={(e) => setOpmlFile(e.target.files?.[0] || null)} />
                      </label>
                      <button
                        onClick={handleImportOpml}
                        disabled={isImportingOpml || !opmlFile || !user}
                        className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center justify-center gap-2"
                      >
                        {isImportingOpml ? <><Loader className="h-5 w-5 animate-spin" /><span>Importing...</span></> : <><Upload className="h-5 w-5" /><span>Import OPML</span></>}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

              {showSearchResults && (searchResults.length > 0 || catalogShows.length > 0) && (
                <button
                  onClick={() => { setShowSearchResults(false); setSearchQuery(''); setSearchResults([]); setCatalogShows([]); }}
                  className="mt-4 text-sm text-purple-400 hover:text-purple-300"
                >
                  ← Back to Chart
                </button>
              )}
            </div>
        </div>

        {/* Episode queue */}
        {showSearchResults && (
          <p className="text-center text-sm text-purple-300 mb-3">Search results</p>
        )}

        {showSearchResults && catalogShows.length > 0 && !isSearching && (
          <div className="mb-6">
            <p className="text-sm font-medium text-white mb-1">Podcasts you can add</p>
            <p className="text-xs text-gray-400 mb-3">
              These shows are from Apple, Podcast Index, and Taddy, including ones that are not in Tuneable yet.
            </p>
            <div className="space-y-2">
              {catalogShows.map((show) => {
                const releaseLabel = formatCatalogDate(show.releaseDate);
                return (
                <div
                  key={show.key}
                  className="flex items-center gap-3 rounded-xl bg-gray-900/50 border border-white/10 p-3"
                >
                  <img
                    src={show.image || DEFAULT_COVER_ART}
                    alt=""
                    className="h-14 w-14 rounded object-cover flex-shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-white font-medium truncate">{show.title}</p>
                    <p className="text-xs text-gray-400 flex items-baseline gap-1 min-w-0">
                      <span className="truncate min-w-0">{show.author || 'Unknown host'}</span>
                      {releaseLabel ? (
                        <>
                          <span className="shrink-0 text-gray-600" aria-hidden>·</span>
                          <span className="shrink-0 tabular-nums">{releaseLabel}</span>
                        </>
                      ) : null}
                      <span className="shrink-0 text-gray-600" aria-hidden>·</span>
                      <span className="shrink-0">{catalogSourceLabel(show.sources)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void handleAddCatalogShow(show);
                    }}
                    disabled={addingShowKey === show.key}
                    className="px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg text-sm font-medium flex-shrink-0"
                  >
                    {addingShowKey === show.key ? 'Adding…' : 'Add'}
                  </button>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {isLoading || isSearching ? (
          <EntertainingLoader
            flavor="podcast"
            size="section"
            headline={isSearching ? 'Searching shows & episodes…' : 'Loading the podcast chart…'}
            detail={
              isSearching
                ? 'Checking Tuneable, Taddy, and Apple Podcasts.'
                : 'Ranking tipped episodes.'
            }
          />
        ) : displayEpisodes.length === 0 ? (
          showSearchResults && catalogShows.length > 0 ? (
            <p className="text-center text-gray-500 text-sm py-6">
              No matching episodes yet. Add a podcast above to bring it into Tuneable.
            </p>
          ) : searchQuery.trim() && !showSearchResults ? (
            <div className="text-center py-16">
              <p className="text-gray-400">Nothing in this chart matches.</p>
              <p className="text-gray-500 text-sm mt-2">
                Press return to search Apple, Podcast Index, and Taddy.
              </p>
            </div>
          ) : (
          <div className="text-center py-20">
            <Music className="h-16 w-16 text-gray-600 mx-auto mb-4" />
            <p className="text-gray-400 text-lg">
              {showSearchResults
                ? 'No episodes found'
                : selectedLocation?.placeId
                  ? locationScopeEmptyMessage(
                      'podcast episodes',
                      formatLocation(selectedLocation),
                      locationScope
                    )
                  : 'No podcast episodes found'}
            </p>
            <p className="text-gray-500 text-sm mt-2">
              {showSearchResults ? 'Try a different search term' : 'Try adjusting your filters or search for podcasts'}
            </p>
          </div>
          )
        ) : (
          <div className="space-y-3">
            {visibleEpisodes.map((episode, index) => {
              const epId = episode._id || episode.id;
              const isExternal = !!episode.isExternal;
              return (
                <PodcastQueueMediaCard
                  key={`${epId || episode.title}-${index}`}
                  episode={episode}
                  index={index}
                  showRank={!showSearchResults}
                  isBidding={isPlacingBid && selectedEpisode?.title === episode.title}
                  isPlayLoading={!!fetchingPlayId && fetchingPlayId === epId}
                  canPlay={canPlayEpisode(episode)}
                  tipLabel={isExternal ? 'Add & Tip' : 'Tip'}
                  episodePath={epId ? `/podcasts/${epId}` : undefined}
                  showDate={showSearchResults}
                  onEpisodeClick={(ep) => handleEpisodeClick(ep as PodcastEpisode)}
                  onSeriesClick={(ep, e) => handleSeriesClick(ep as PodcastEpisode, e)}
                  onPlay={(ep, e) => handleQueuePlay(ep as PodcastEpisode, e)}
                  onTip={(ep, e) => (isExternal ? handleImportAndTip(ep as PodcastEpisode, e) : handleTipClick(ep as PodcastEpisode, e))}
                />
              );
            })}

            {!showSearchResults && displayEpisodes.length > visibleEpisodeCount && (
              <div className="flex justify-center pt-4 pb-2">
                <button
                  type="button"
                  onClick={() => setVisibleEpisodeCount((prev) => prev + EPISODE_PAGE_SIZE)}
                  className="px-6 py-3 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 font-medium transition-colors flex items-center gap-2"
                >
                  <ChevronDown className="h-5 w-5" />
                  Show more ({displayEpisodes.length - visibleEpisodeCount} remaining)
                </button>
              </div>
            )}

            {showSearchResults && searchResults.length > 0 && (
              <div className="mt-6 flex flex-col items-center space-y-4">
                <p className="text-sm text-gray-400">
                  {totalLocal !== null && searchResults.some((ep) => ep.source === 'local') && (
                    <>Showing {searchResults.filter((ep) => ep.source === 'local').length} of {totalLocal} local</>
                  )}
                  {searchResults.some((ep) => ep.source === 'taddy') && (
                    <>
                      {totalLocal !== null && searchResults.some((ep) => ep.source === 'local') ? ' · ' : ''}
                      {searchResults.filter((ep) => ep.source === 'taddy').length}
                      {totalTaddy != null ? ` of ${totalTaddy}` : ''} from Taddy
                    </>
                  )}
                  {searchResults.some((ep) => ep.source === 'apple') && (
                    <>
                      {(totalLocal !== null || searchResults.some((ep) => ep.source === 'taddy')) ? ' · ' : ''}
                      {searchResults.filter((ep) => ep.source === 'apple').length} from Apple
                    </>
                  )}
                </p>
                {(hasMoreLocal || hasMoreTaddy) && (
                  <button
                    onClick={handleLoadMoreSearch}
                    disabled={isLoadingMore}
                    className="px-6 py-3 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-2"
                  >
                    {isLoadingMore ? <><Loader className="h-5 w-5 animate-spin" /><span>Loading more...</span></> : <><ChevronDown className="h-5 w-5" /><span>Load More Search Results</span></>}
                  </button>
                )}
              </div>
            )}

            {!showSearchResults && (
              <PodcastSeriesStrip
                series={topPodcastSeries}
                isLoading={isLoadingTopSeries}
                onSeriesClick={(id) => navigate(`/podcast/${id}`)}
              />
            )}
          </div>
        )}
      </div>

      {openingSeriesTitle && (
        <div className="fixed inset-0 z-50 bg-gray-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg">
            <EntertainingLoader
              flavor="podcast"
              size="section"
              headline={`Opening ${openingSeriesTitle}…`}
              detail="Finding or creating this show on Tuneable, then we’ll load episodes."
            />
          </div>
        </div>
      )}

      {/* Bid Confirmation Modal */}
      <BidConfirmationModal
        isOpen={showBidConfirmationModal}
        onClose={() => {
          setShowBidConfirmationModal(false);
          setSelectedEpisode(null);
        }}
        onConfirm={handlePlaceBid}
        bidAmount={selectedEpisodeDefaultTip}
        minTip={selectedEpisodeMinTip}
        avgTip={selectedEpisodeTipStats.avgTip}
        championAggregate={selectedEpisodeTipStats.championAggregate}
        viewerAggregate={selectedEpisodeTipStats.viewerAggregate}
        viewerIsChampion={selectedEpisodeTipStats.viewerIsChampion}
        viewerRank={selectedEpisodeTipStats.viewerRank}
        mediaId={selectedEpisode?._id}
        mediaTitle={selectedEpisode?.title || ''}
        mediaArtist={
          selectedEpisode?.creatorDisplay
          || selectedEpisode?.podcastSeries?.title
          || selectedEpisode?.podcastTitle
          || 'Unknown'
        }
        userBalance={user ? penceToPoundsNumber((user as any).balance) : 0}
        isLoading={isPlacingBid}
        user={user}
        existingTags={selectedEpisode?.tags}
      />
    </div>
  );
};

export default Podcasts;

