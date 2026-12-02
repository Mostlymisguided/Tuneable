import { useCallback, useEffect, useRef } from 'react';
import { userAPI } from '../lib/api';

type SourceType = 'user_queue' | 'library' | 'party' | 'search' | 'profile' | 'direct' | 'unknown';

interface ListeningHistoryTrackerOptions {
  mediaId?: string | null;
  title?: string;
  artist?: string;
  coverArt?: string;
  currentTime: number;
  duration: number;
  sourceType?: SourceType;
  enabled?: boolean;
  isPlaying?: boolean;
}

interface Snapshot {
  mediaId: string | null;
  title: string;
  artist: string;
  coverArt: string;
  currentTime: number;
  duration: number;
  sourceType: SourceType;
  enabled: boolean;
  isPlaying: boolean;
}

interface Session {
  sessionId: string;
  startedAt: string;
  mediaId: string;
  title: string;
  artist: string;
  coverArt: string;
  sourceType: SourceType;
  lastPosition: number;
  lastDuration: number;
}

function artistLabel(artist: unknown): string {
  if (!artist) return '';
  if (typeof artist === 'string') return artist;
  if (Array.isArray(artist)) {
    return artist
      .map((entry) => (typeof entry === 'string' ? entry : (entry as { name?: string })?.name))
      .filter(Boolean)
      .join(' & ');
  }
  if (typeof artist === 'object' && artist && 'name' in artist) {
    return String((artist as { name?: string }).name || '');
  }
  return '';
}

function createSessionId(mediaId: string) {
  return `${mediaId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

const HEARTBEAT_MS = 15_000;
// A replay, loop, or seek back to the start is a new play.
// A jump in the first moments of a session is the track loading.
const RESTART_GRACE_MS = 2_000;
const RESTART_MIN_PREVIOUS_SECONDS = 3;
const RESTART_MAX_POSITION_SECONDS = 1.5;

function isTrackRestart(previousPosition: number, nextPosition: number, startedAt: string) {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started) || Date.now() - started < RESTART_GRACE_MS) return false;
  return previousPosition > RESTART_MIN_PREVIOUS_SECONDS
    && nextPosition <= RESTART_MAX_POSITION_SECONDS;
}

export function useListeningHistoryTracker({
  mediaId,
  title = '',
  artist = '',
  coverArt = '',
  currentTime,
  duration,
  sourceType = 'unknown',
  enabled = true,
  isPlaying = false,
}: ListeningHistoryTrackerOptions) {
  const snapshotRef = useRef<Snapshot>({
    mediaId: mediaId || null,
    title,
    artist: artistLabel(artist),
    coverArt: typeof coverArt === 'string' ? coverArt : '',
    currentTime,
    duration,
    sourceType,
    enabled,
    isPlaying,
  });
  const sessionRef = useRef<Session | null>(null);
  const lastMediaIdRef = useRef<string | null>(mediaId || null);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopHeartbeat = useCallback(() => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  }, []);

  const flush = useCallback((forceCompleted = false, { keepalive = false } = {}) => {
    const session = sessionRef.current;
    if (!session) return;

    const payload = {
      mediaId: session.mediaId,
      sessionId: session.sessionId,
      sourceType: session.sourceType,
      startedAt: session.startedAt,
      currentTime: session.lastPosition,
      duration: session.lastDuration,
      completed: forceCompleted,
      mediaTitle: session.title,
      mediaArtist: session.artist,
      mediaCoverArt: session.coverArt,
      client: 'web' as const,
    };

    if (keepalive) {
      userAPI.trackListeningHistoryKeepalive(payload);
      return;
    }

    userAPI.trackListeningHistory(payload).catch((error) => {
      console.error('Failed to track listening history:', error);
    });
  }, []);

  useEffect(() => {
    const nextMediaId = mediaId || null;
    const existing = sessionRef.current;
    const restarted = Boolean(
      existing
      && existing.mediaId === nextMediaId
      && isTrackRestart(existing.lastPosition, currentTime, existing.startedAt)
    );

    snapshotRef.current = {
      mediaId: nextMediaId,
      title,
      artist: artistLabel(artist),
      coverArt: typeof coverArt === 'string' ? coverArt : '',
      currentTime,
      duration,
      sourceType,
      enabled,
      isPlaying,
    };

    if (restarted) {
      flush(false);
      sessionRef.current = null;
      if (isPlaying && nextMediaId) {
        sessionRef.current = {
          sessionId: createSessionId(nextMediaId),
          startedAt: new Date().toISOString(),
          mediaId: nextMediaId,
          title,
          artist: artistLabel(artist),
          coverArt: typeof coverArt === 'string' ? coverArt : '',
          sourceType,
          lastPosition: currentTime,
          lastDuration: duration,
        };
        flush(false);
      }
      return;
    }

    if (sessionRef.current && sessionRef.current.mediaId === nextMediaId) {
      sessionRef.current.lastPosition = currentTime;
      sessionRef.current.lastDuration = duration;
      sessionRef.current.title = title;
      sessionRef.current.artist = artistLabel(artist);
      sessionRef.current.coverArt = typeof coverArt === 'string' ? coverArt : '';
      sessionRef.current.sourceType = sourceType;
    }
  }, [artist, coverArt, currentTime, duration, enabled, flush, isPlaying, mediaId, sourceType, title]);

  const ensureSession = useCallback(() => {
    const snapshot = snapshotRef.current;
    if (!snapshot.enabled || !snapshot.mediaId) return false;
    if (!sessionRef.current || sessionRef.current.mediaId !== snapshot.mediaId) {
      sessionRef.current = {
        sessionId: createSessionId(snapshot.mediaId),
        startedAt: new Date().toISOString(),
        mediaId: snapshot.mediaId,
        title: snapshot.title,
        artist: snapshot.artist,
        coverArt: snapshot.coverArt,
        sourceType: snapshot.sourceType,
        lastPosition: snapshot.currentTime,
        lastDuration: snapshot.duration,
      };
    }
    return true;
  }, []);

  const endSession = useCallback((forceCompleted = false, keepalive = false) => {
    flush(forceCompleted, { keepalive });
    sessionRef.current = null;
    stopHeartbeat();
  }, [flush, stopHeartbeat]);

  const startHeartbeat = useCallback(() => {
    stopHeartbeat();
    heartbeatRef.current = setInterval(() => {
      if (snapshotRef.current.isPlaying) {
        flush(false);
      }
    }, HEARTBEAT_MS);
  }, [flush, stopHeartbeat]);

  useEffect(() => {
    const previousMediaId = lastMediaIdRef.current;
    const nextMediaId = mediaId || null;
    if (previousMediaId && previousMediaId !== nextMediaId) {
      endSession(false);
    }
    lastMediaIdRef.current = nextMediaId;
  }, [endSession, mediaId]);

  useEffect(() => {
    if (!enabled || !mediaId) {
      endSession(false);
      return undefined;
    }

    if (isPlaying) {
      const isNew = !sessionRef.current || sessionRef.current.mediaId !== mediaId;
      ensureSession();
      if (isNew) flush(false);
      startHeartbeat();
    } else {
      flush(false);
      stopHeartbeat();
    }

    return undefined;
  }, [enabled, ensureSession, endSession, flush, isPlaying, mediaId, startHeartbeat, stopHeartbeat]);

  useEffect(() => {
    const onHide = () => flush(false, { keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onHide();
    };

    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
      stopHeartbeat();
      flush(false, { keepalive: true });
    };
  }, [flush, stopHeartbeat]);

  return {
    markCompleted: () => {
      ensureSession();
      endSession(true);
    },
  };
}
