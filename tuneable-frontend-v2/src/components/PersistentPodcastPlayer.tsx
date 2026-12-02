import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePodcastPlayerStore, getEpisodeAudioUrl } from '../stores/podcastPlayerStore';
import { useAuth } from '../contexts/AuthContext';
import { useGlobalAverageTip } from '../lib/globalAverageTip';
import { useListeningHistoryTracker } from '../hooks/useListeningHistoryTracker';
import { DEFAULT_COVER_ART } from '../constants';
import { Play, Pause, Volume2, VolumeX, X, Heart } from 'lucide-react';
import { mediaAPI } from '../lib/api';
import BidConfirmationModal from './BidConfirmationModal';
import { penceToPoundsNumber, poundsToPence } from '../utils/currency';
import { ensureSpendableBalance } from '../utils/spendableBalance';
import { computeChampionTipContext, averageTipPounds } from '../utils/tipStats';
import { toast } from '../utils/toast';
import { claimMediaSession, clearMediaSession, updateMediaSession } from '../utils/mediaSession';

/** Almost-complete circle, arrow counter-clockwise, "15" inside (skip back 15s). */
const SkipBack15Icon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 29.2 A 12 12 0 1 0 14 6.8" />
    <path d="M14 6.8 L11.5 10.2 L16.5 10.2 Z" fill="currentColor" stroke="none" />
    <text x="18" y="18.5" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="8" fontWeight="600" fontFamily="system-ui, sans-serif">15</text>
  </svg>
);

/** Almost-complete circle, arrow clockwise, "30" inside (skip forward 30s). */
const SkipForward30Icon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 6.8 A 12 12 0 1 1 14 29.2" />
    <path d="M14 29.2 L11.5 25.8 L16.5 25.8 Z" fill="currentColor" stroke="none" />
    <text x="18" y="18.5" textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="8" fontWeight="600" fontFamily="system-ui, sans-serif">30</text>
  </svg>
);

const PersistentPodcastPlayer: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const globalAverageTip = useGlobalAverageTip();
  const navigate = useNavigate();
  const audioRef = useRef<HTMLAudioElement>(null);
  const isSeekingRef = useRef(false);
  const sessionToken = useRef(0);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);

  const {
    currentEpisode,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackRate,
    togglePlayPause,
    setCurrentTime,
    setDuration,
    setVolume,
    toggleMute,
    cyclePlaybackRate,
    clear,
  } = usePodcastPlayerStore();

  const [isPlayerReady, setIsPlayerReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isTipModalOpen, setIsTipModalOpen] = useState(false);
  const [isPlacingTip, setIsPlacingTip] = useState(false);

  const audioUrl = getEpisodeAudioUrl(currentEpisode);
  const { markCompleted } = useListeningHistoryTracker({
    mediaId: currentEpisode?._id || currentEpisode?.id || null,
    title: currentEpisode?.title,
    artist: currentEpisode?.podcastTitle,
    coverArt: currentEpisode?.coverArt || currentEpisode?.podcastSeries?.coverArt,
    currentTime,
    duration,
    sourceType: (currentEpisode?.sourceType || 'direct') as any,
    enabled: !!user && !!currentEpisode,
    isPlaying,
  });

  const resolveFullUrl = (url: string): string => {
    if (url.startsWith('http')) return url;
    if (url.startsWith('/uploads/media-uploads/')) {
      const r2Key = url.replace('/uploads/', '');
      return `https://uploads.tuneable.stream/${r2Key}`;
    }
    if (url.startsWith('/uploads/')) return `https://uploads.tuneable.stream${url}`;
    return `${window.location.origin}${url}`;
  };

  useEffect(() => {
    if (!currentEpisode || !audioUrl || !audioRef.current) {
      setIsPlayerReady(false);
      setIsLoading(false);
      // Episode in the player but no audio URL — advance so the queue doesn't stall
      if (currentEpisode && !audioUrl) {
        usePodcastPlayerStore.getState().next();
      }
      return;
    }

    const fullUrl = resolveFullUrl(audioUrl);
    setIsPlayerReady(false);
    setIsLoading(true);
    const pending = usePodcastPlayerStore.getState().pendingSeek;
    const episodeKey = String(currentEpisode._id || currentEpisode.id || '');
    if (!pending || pending.episodeKey !== episodeKey) {
      setCurrentTime(0);
    }
    setDuration(0);

    const el = audioRef.current;
    el.src = fullUrl;
    el.volume = volume / 100;
    el.muted = isMuted;
    el.playbackRate = usePodcastPlayerStore.getState().playbackRate;

    el.onloadedmetadata = () => {
      const loadedDuration = el.duration && isFinite(el.duration) ? el.duration : 0;
      const dur = loadedDuration || currentEpisode.duration || 0;
      if (dur) setDuration(dur);
      const pending = usePodcastPlayerStore.getState().pendingSeek;
      const loadedKey = String(currentEpisode._id || currentEpisode.id || '');
      if (pending && pending.episodeKey === loadedKey && dur) {
        const t = Math.max(0, Math.min(pending.time, dur));
        el.currentTime = t;
        setCurrentTime(t);
        usePodcastPlayerStore.getState().clearPendingSeek();
      }
      setIsPlayerReady(true);
      setIsLoading(false);
    };

    el.onerror = () => {
      setIsLoading(false);
      const episodeKey = currentEpisode?._id || currentEpisode?.id;
      const active = usePodcastPlayerStore.getState().currentEpisode;
      const activeKey = active?._id || active?.id;
      if (!episodeKey || episodeKey !== activeKey) return;
      // Skip broken episodes so the podcast queue keeps moving
      usePodcastPlayerStore.getState().next();
    };

    el.onended = () => {
      markCompleted();
      usePodcastPlayerStore.getState().next();
    };

    el.load();
    return () => {
      el.onerror = null;
      el.onended = null;
      el.pause();
      el.src = '';
    };
  }, [currentEpisode?._id ?? currentEpisode?.id, audioUrl]);

  useEffect(() => {
    if (!audioRef.current || !isPlayerReady) return;
    if (isPlaying) {
      const p = audioRef.current.play();
      if (p?.catch) p.catch(() => usePodcastPlayerStore.getState().pause());
    } else {
      audioRef.current.pause();
    }
  }, [isPlaying, isPlayerReady]);

  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = volume / 100;
    audioRef.current.muted = isMuted;
  }, [volume, isMuted]);

  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    if (!audioRef.current || !isPlayerReady || isSeekingRef.current) return;
    const t = setInterval(() => {
      if (audioRef.current && !isSeekingRef.current) {
        setCurrentTime(audioRef.current.currentTime);
      }
    }, 500);
    return () => clearInterval(t);
  }, [isPlayerReady]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlayPause]);

  const handleSeek = (newTime: number) => {
    if (!audioRef.current) return;
    isSeekingRef.current = true;
    const audioDuration = audioRef.current.duration;
    const limit = Number.isFinite(audioDuration) && audioDuration > 0 ? audioDuration : duration || 0;
    const t = limit ? Math.max(0, Math.min(newTime, limit)) : Math.max(0, newTime);
    setCurrentTime(t);
    audioRef.current.currentTime = t;
    setTimeout(() => { isSeekingRef.current = false; }, 100);
  };

  const pendingSeekNonce = usePodcastPlayerStore((state) => state.pendingSeek?.nonce ?? 0);

  useEffect(() => {
    if (!pendingSeekNonce || !isPlayerReady || !currentEpisode || !audioRef.current) return;
    const pending = usePodcastPlayerStore.getState().pendingSeek;
    if (!pending) return;
    const key = String(currentEpisode._id || currentEpisode.id || '');
    if (pending.episodeKey !== key) return;
    const audioDuration = audioRef.current.duration;
    if (!Number.isFinite(audioDuration) || audioDuration <= 0 || audioRef.current.readyState < 1) return;
    handleSeek(Math.min(pending.time, audioDuration));
    usePodcastPlayerStore.getState().clearPendingSeek();
  }, [pendingSeekNonce, isPlayerReady, duration, currentEpisode?._id, currentEpisode?.id]);

  const skipBack = () => handleSeek(Math.max(0, currentTime - 15));
  const skipForward = () => handleSeek(Math.min(duration || 0, currentTime + 30));

  useEffect(() => {
    sessionToken.current = claimMediaSession();
    return () => clearMediaSession(sessionToken.current);
  }, []);

  useEffect(() => {
    currentTimeRef.current = currentTime;
    durationRef.current = duration;
  }, [currentTime, duration]);

  useEffect(() => {
    if (!currentEpisode) {
      clearMediaSession(sessionToken.current);
      return;
    }
    const coverArt =
      currentEpisode.coverArt ??
      currentEpisode.podcastSeries?.coverArt ??
      DEFAULT_COVER_ART;
    const artist =
      currentEpisode.podcastSeries?.title ?? currentEpisode.podcastTitle ?? '';
    updateMediaSession({
      title: currentEpisode.title,
      artist,
      artwork: coverArt,
      duration,
      position: currentTimeRef.current,
      playbackRate,
      playing: isPlaying,
      handlers: {
        play: () => {
          const state = usePodcastPlayerStore.getState();
          if (!state.isPlaying) state.play();
        },
        pause: () => {
          const state = usePodcastPlayerStore.getState();
          if (state.isPlaying) state.pause();
        },
        seekbackward: (offset) =>
          handleSeek(Math.max(0, currentTimeRef.current - offset)),
        seekforward: (offset) =>
          handleSeek(Math.min(durationRef.current || 0, currentTimeRef.current + offset)),
        seekto: (time) => handleSeek(time),
        nexttrack: () => usePodcastPlayerStore.getState().next(),
      },
    }, sessionToken.current);
  }, [
    currentEpisode,
    isPlaying,
    duration,
    playbackRate,
  ]);

  const handleScrubberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleSeek(parseFloat(e.target.value));
  };

  const getAverageTip = () => {
    const avg = (currentEpisode as any)?.globalMediaAggregateAvg;
    if (typeof avg === 'number' && avg > 0) return avg / 100;
    return averageTipPounds((currentEpisode as any)?.bids);
  };

  const championTip = computeChampionTipContext((currentEpisode as any)?.bids, user, {
    fallbackChampionAggregatePence: (currentEpisode as any)?.globalMediaAggregateTop,
    fallbackChampionUser: (currentEpisode as any)?.globalMediaAggregateTopUser,
  });

  const handleOpenTipModal = () => {
    if (!currentEpisode) {
      return;
    }
    if (!user) {
      toast.info('Please log in to place a tip');
      navigate('/login');
      return;
    }
    setIsTipModalOpen(true);
  };

  const handlePlaceTip = async (tags: string[], amount: number) => {
    if (!currentEpisode || !user) {
      return;
    }
    const minimumBid = currentEpisode.minimumBid ?? 0.01;
    if (isNaN(amount) || amount < minimumBid) {
      toast.error(`Minimum tip is £${minimumBid.toFixed(2)}`);
      return;
    }
    if (!(await ensureSpendableBalance((user as any)?.balance, poundsToPence(amount), refreshUser))) {
      toast.error('Insufficient balance');
      return;
    }

    const mediaId = currentEpisode._id || currentEpisode.id;
    if (!mediaId) {
      return;
    }

    setIsPlacingTip(true);
    try {
      await mediaAPI.placeGlobalBid(mediaId, amount, undefined, tags);
      toast.success(`Tip of £${amount.toFixed(2)} placed successfully!`);
      setIsTipModalOpen(false);
    } catch (error: any) {
      console.error('PersistentPodcastPlayer: Error placing tip:', error);
      toast.error(error.response?.data?.error || 'Failed to place tip');
    } finally {
      setIsPlacingTip(false);
    }
  };

  const formatTime = (s: number): string => {
    if (!s || isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const episodeId = currentEpisode?._id ?? currentEpisode?.id;
  const cover = currentEpisode?.coverArt ?? currentEpisode?.podcastSeries?.coverArt ?? DEFAULT_COVER_ART;
  const showTitle = currentEpisode?.podcastSeries?.title ?? currentEpisode?.podcastTitle ?? '';
  const seriesHref = currentEpisode?.podcastSeries?._id
    ? `/podcast/${currentEpisode.podcastSeries._id}`
    : null;

  if (!currentEpisode) return null;

  return (
    <>
      <audio ref={audioRef} className="hidden" />
      <div
        className="fixed bottom-0 left-0 right-0 z-[9999] backdrop-blur-xl border-t border-gray-700/50 shadow-2xl"
        style={{
          background: 'linear-gradient(to top, rgba(17, 24, 39, 0.95), rgba(31, 41, 55, 0.9))',
        }}
      >
        <div
          className="w-full h-1 bg-gray-800/80 cursor-pointer group"
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            handleSeek((x / rect.width) * duration);
          }}
        >
          <div
            className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all"
            style={{ width: duration ? `${(currentTime / duration) * 100}%` : '0%' }}
          />
        </div>

        <div className="px-4 py-3 max-w-7xl mx-auto">
          <div className="flex items-center gap-4">
            {episodeId ? (
              <Link
                to={`/podcasts/${episodeId}`}
                className="flex w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 bg-gray-800/50 hover:opacity-90 transition-opacity"
              >
                <img src={cover} alt={currentEpisode.title} className="w-full h-full object-cover" />
              </Link>
            ) : (
              <div className="w-12 h-12 rounded-lg bg-gray-800/50 flex-shrink-0 flex items-center justify-center">
                <Play className="w-5 h-5 text-amber-400/70" />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {episodeId && (
                  <Link to={`/podcasts/${episodeId}`} className="hover:opacity-90 transition-opacity min-w-0">
                    <h4 className="text-sm font-semibold text-white truncate">{currentEpisode.title}</h4>
                  </Link>
                )}
                {!episodeId && <h4 className="text-sm font-semibold text-gray-400 truncate">No episode</h4>}
              </div>
              {showTitle && seriesHref ? (
                <Link
                  to={seriesHref}
                  className="text-xs text-amber-200/80 truncate mt-0.5 hover:text-amber-100 hover:underline"
                >
                  {showTitle}
                </Link>
              ) : showTitle ? (
                <p className="text-xs text-amber-200/80 truncate mt-0.5">{showTitle}</p>
              ) : null}
            </div>

            <div className="text-xs text-gray-400 font-mono tabular-nums hidden sm:block">
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>

            <div className="flex-1 max-w-xs hidden md:block">
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                onChange={handleScrubberChange}
                disabled={!isPlayerReady}
                className="w-full h-2 bg-gray-600/50 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed slider-thumb"
                style={{
                  background: duration
                    ? `linear-gradient(to right, #d97706 0%, #d97706 ${(currentTime / duration) * 100}%, rgba(75,85,99,0.5) ${(currentTime / duration) * 100}%, rgba(75,85,99,0.5) 100%)`
                    : undefined,
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleOpenTipModal}
                disabled={!currentEpisode}
                className="w-9 h-9 rounded-full bg-purple-900/40 border border-purple-500/40 hover:bg-purple-600 hover:text-white hover:border-purple-500 flex items-center justify-center text-purple-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title={currentEpisode ? 'Send a tip' : 'No episode playing'}
                aria-label="Send a tip"
              >
                <Heart className="w-4 h-4" />
              </button>

              <button
                onClick={skipBack}
                disabled={!isPlayerReady}
                className="w-9 h-9 rounded-full bg-gray-700/80 hover:bg-gray-600 flex items-center justify-center text-gray-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Back 15 seconds"
              >
                <SkipBack15Icon className="w-5 h-5" />
              </button>

              <button
                onClick={togglePlayPause}
                disabled={!isPlayerReady || isLoading}
                className="w-10 h-10 rounded-full bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center text-gray-900 transition-colors"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isLoading ? (
                  <div className="w-4 h-4 border-2 border-gray-900 border-t-transparent rounded-full animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5" />
                )}
              </button>

              <button
                onClick={skipForward}
                disabled={!isPlayerReady}
                className="w-9 h-9 rounded-full bg-gray-700/80 hover:bg-gray-600 flex items-center justify-center text-gray-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Forward 30 seconds"
              >
                <SkipForward30Icon className="w-5 h-5" />
              </button>

              <button
                onClick={cyclePlaybackRate}
                disabled={!isPlayerReady}
                className="min-w-[2.25rem] h-9 px-2 rounded-full bg-gray-700/80 hover:bg-gray-600 flex items-center justify-center text-gray-300 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Playback speed"
              >
                {playbackRate}x
              </button>

              <button
                onClick={toggleMute}
                className="w-9 h-9 rounded-full bg-gray-700/80 hover:bg-gray-600 flex items-center justify-center text-gray-300 transition-colors"
                title={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <input
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setVolume(v);
                  if (v > 0 && isMuted) toggleMute();
                }}
                className="w-20 h-1.5 bg-gray-600/50 rounded-full appearance-none cursor-pointer slider-thumb hidden lg:block"
              />

              <button
                onClick={clear}
                className="w-9 h-9 rounded-full bg-gray-700/80 hover:bg-gray-600 flex items-center justify-center text-gray-400 hover:text-white transition-colors"
                title="Close player"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        .slider-thumb::-webkit-slider-thumb {
          appearance: none;
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: white;
          cursor: pointer;
          box-shadow: 0 1px 4px rgba(0,0,0,0.3);
        }
        .slider-thumb::-moz-range-thumb {
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: white;
          cursor: pointer;
          border: 0;
          box-shadow: 0 1px 4px rgba(0,0,0,0.3);
        }
      `}</style>

      <BidConfirmationModal
        isOpen={isTipModalOpen}
        onClose={() => setIsTipModalOpen(false)}
        onConfirm={handlePlaceTip}
        bidAmount={Math.max(currentEpisode?.minimumBid || 0.01, globalAverageTip)}
        minTip={currentEpisode?.minimumBid || 0.01}
        avgTip={getAverageTip()}
        championAggregate={championTip?.championAggregate}
        viewerAggregate={championTip?.viewerAggregate}
        viewerIsChampion={championTip?.viewerIsChampion}
        viewerRank={championTip?.viewerRank}
        mediaId={currentEpisode?._id || currentEpisode?.id}
        mediaTitle={currentEpisode?.title || 'Unknown'}
        mediaArtist={currentEpisode?.artist || currentEpisode?.podcastTitle || currentEpisode?.podcastSeries?.title || 'Unknown show'}
        userBalance={penceToPoundsNumber((user as any)?.balance)}
        isLoading={isPlacingTip}
        existingTags={currentEpisode?.tags}
      />
    </>
  );
};

export default PersistentPodcastPlayer;
