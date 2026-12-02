import axios, { type AxiosRequestConfig } from 'axios';
import type { SupportPerPlayReport } from '../utils/supportPerPlay';

// Define types directly to avoid import issues
interface User {
  id: string;
  uuid?: string; // UUIDv7 for external API
  createdAt?: string;
  lastLoginAt?: string;
  username: string;
  email: string;
  profilePic?: string;
  personalInviteCode: string; // Legacy - kept for backward compatibility
  personalInviteCodes?: Array<{
    _id: string;
    code: string;
    label?: string;
    isActive: boolean;
    createdAt: string;
    usageCount: number;
  }>;
  primaryInviteCode?: string;
  balance: number;
  inviteCredits?: number;
  tuneBytes?: number;
  homeLocation?: {
    city?: string;
    region?: string;
    country?: string;
    countryCode?: string;
    coordinates?: {
      lat: number;
      lng: number;
    };
    detectedFromIP?: boolean;
  };
  secondaryLocation?: {
    city?: string;
    region?: string;
    country?: string;
    countryCode?: string;
    coordinates?: {
      lat: number;
      lng: number;
    };
  } | null;
  role: string[];
  isActive: boolean;
  joinedParties?: {
    partyId: string;
    joinedAt: string;
    role: 'partier' | 'host' | 'moderator';
  }[];
  globalUserAggregateRank?: number;
  globalUserBidAvg?: number;
  globalUserBids?: number;
  emailVerified?: boolean;
  parentInviteCode?: string | null;
  welcomeCreditOffer?: {
    status: 'eligible' | 'needs_invite' | 'needs_verification' | 'claimed' | 'unavailable';
    amountPence: number;
    remainingPence?: number;
    expiresAt?: string | null;
  };
  oauthVerified?: {
    facebook?: boolean;
    soundcloud?: boolean;
    google?: boolean;
    instagram?: boolean;
    apple?: boolean;
    spotify?: boolean;
  };
  preferences?: {
    theme?: string;
    anonymousMode?: boolean;
    favoriteTags?: string[];
  };
  onboarding?: {
    completedAt?: string;
    favoriteTagsSelectedAt?: string;
    importPromptSeenAt?: string;
    importSkipped?: boolean;
    notificationsPromptSeenAt?: string;
  };
  creatorProfile?: {
    artistName?: string;
    verificationStatus?: 'pending' | 'verified' | 'rejected';
    bio?: string;
    genres?: string[];
    roles?: string[];
    website?: string;
    socialMedia?: Record<string, string>;
    label?: string;
    management?: string;
    distributor?: string;
    reviewNotes?: string;
    verifiedBy?: string;
    verifiedAt?: Date;
    submittedAt?: Date;
  };
}

interface Party {
  _id?: string; // MongoDB ObjectId (from backend)
  id?: string; // Transformed ID (may be _id or uuid)
  name: string;
  location: string;
  host: string | { id: string; username: string; uuid?: string; userId?: string; _id?: string };
  partyCode: string;
  partiers: (string | { id: string; username: string; uuid?: string; userId?: string; _id?: string })[];
  media: any[];
  songs?: any[]; // Legacy support during migration
  startTime: string;
  endTime?: string;
  privacy: 'public' | 'private';
  type: 'remote' | 'live' | 'global' | 'tag' | 'location';
  status: 'scheduled' | 'active' | 'ended';
  watershed: boolean;
  minimumBid?: number;
  mediaSource?: 'youtube' | 'direct_upload' | 'mixed';
  locationFilter?: {
    city?: string;
    region?: string;
    country?: string;
    countryCode?: string;
  };
  createdAt: string;
  updatedAt: string;
  host_uuid?: string; // UUID reference for host
}

// Unused interfaces removed to fix linting warnings

const API_BASE_URL = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:8000';

// Create axios instance with base configuration
const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Token getter: AuthContext registers this so we use in-memory token when localStorage
// was cleared by another tab (avoids "No token provided" when user state is stale)
let authTokenGetter: (() => string | null) | null = null;
export const setAuthTokenGetter = (getter: (() => string | null) | null) => {
  authTokenGetter = getter;
};

/** Set after a refresh so requests do not keep sending the access token that just expired. */
let latestAccessToken: string | null | undefined;

export function rememberAccessToken(token: string | null) {
  latestAccessToken = token;
  if (token) localStorage.setItem('token', token);
  else localStorage.removeItem('token');
}

function readAccessToken(): string | null {
  if (latestAccessToken !== undefined) return latestAccessToken;
  return authTokenGetter?.() ?? localStorage.getItem('token');
}

const REFRESH_LOCK = 'tuneable.refreshLock';

let refreshPromise: Promise<boolean> | null = null;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Renew the access token. False means this device must sign in again. */
export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const previousRefresh = localStorage.getItem('refreshToken');
      if (!previousRefresh) return false;
      const lock = Number(localStorage.getItem(REFRESH_LOCK) || 0);
      if (lock && Date.now() - lock < 10000) {
        await sleep(400);
        const newerRefresh = localStorage.getItem('refreshToken');
        const newerAccess = localStorage.getItem('token');
        if (newerRefresh && newerRefresh !== previousRefresh && newerAccess) {
          rememberAccessToken(newerAccess);
          return true;
        }
      }
      localStorage.setItem(REFRESH_LOCK, String(Date.now()));
      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken) return false;
        const response = await axios.post(`${API_BASE_URL}/api/auth/refresh`, { refreshToken });
        const token = response.data?.token as string | undefined;
        const nextRefresh = response.data?.refreshToken as string | undefined;
        if (!token || !nextRefresh) return false;
        rememberAccessToken(token);
        localStorage.setItem('refreshToken', nextRefresh);
        return true;
      } catch (error) {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        if (status === 401 || status === 403) {
          const newerRefresh = localStorage.getItem('refreshToken');
          const newerAccess = localStorage.getItem('token');
          if (newerRefresh && newerRefresh !== previousRefresh && newerAccess) {
            rememberAccessToken(newerAccess);
            return true;
          }
          return false;
        }
        throw error;
      } finally {
        localStorage.removeItem(REFRESH_LOCK);
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function exchangeOAuthCode(
  code: string | null
): Promise<{ token?: string; refreshToken?: string } | null> {
  if (!code) return null;
  try {
    const response = await axios.post(`${API_BASE_URL}/api/auth/exchange`, { code });
    return response.data;
  } catch {
    return null;
  }
}

function isSessionEndpoint(url: string): boolean {
  return (
    url.includes('/users/login') ||
    url.includes('/users/register') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/exchange') ||
    url.includes('/auth/logout')
  );
}

// Request interceptor to add auth token
api.interceptors.request.use((config) => {
  const token = readAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  
  // Don't set Content-Type for FormData - let browser handle it automatically with boundary
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  
  return config;
});

// Response interceptor to handle auth errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as AxiosRequestConfig & { _retry?: boolean };
    const url = config?.url || '';
    if (error.response?.status !== 401 || !config || config._retry || isSessionEndpoint(url)) {
      return Promise.reject(error);
    }
    const errorMessage = String(error.response?.data?.error || error.response?.data?.message || '');
    const isProviderReauth =
      error.response?.data?.code === 'PROVIDER_REAUTH_REQUIRED' ||
      /spotify|soundcloud|reconnect/i.test(errorMessage);
    const hadToken = readAccessToken();
    if (isProviderReauth || !hadToken) return Promise.reject(error);

    try {
      const renewed = await refreshSession();
      if (!renewed) {
        rememberAccessToken(null);
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
        setTimeout(() => {
          window.location.href = '/login?expired=true';
        }, 100);
        return Promise.reject(error);
      }
      config._retry = true;
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${readAccessToken()}`;
      return api(config);
    } catch {
      return Promise.reject(error);
    }
  }
);

// Auth API
export const authAPI = {
  login: async (identifier: string, password: string) => {
    const response = await api.post('/users/login', { identifier, password });
    return response.data;
  },
  
  register: async (userData: any) => {
    const response = await api.post('/users/register', userData);
    return response.data;
  },
  
  getProfile: async (): Promise<{ user: User }> => {
    const response = await api.get('/users/profile');
    return response.data;
  },
  
  updateProfile: async (userData: Partial<User>) => {
    const response = await api.put('/users/profile', userData);
    return response.data;
  },
  
  uploadProfilePic: async (file: File) => {
    const formData = new FormData();
    formData.append('profilePic', file);
    // Don't set Content-Type manually - let axios/browser handle it automatically
    // This ensures the boundary parameter is included correctly
    const response = await api.put('/users/profile-pic', formData);
    return response.data;
  },

  removeProfilePic: async () => {
    const response = await api.delete('/users/profile-pic');
    return response.data;
  },
  
  refreshToken: async () => {
    const ok = await refreshSession();
    if (!ok) throw new Error('Session expired');
    return { token: localStorage.getItem('token'), refreshToken: localStorage.getItem('refreshToken') };
  },

  logoutDevice: async () => {
    const refreshToken = localStorage.getItem('refreshToken');
    const access = readAccessToken();
    try {
      await axios.post(
        `${API_BASE_URL}/api/auth/logout`,
        { refreshToken },
        {
          headers: access ? { Authorization: `Bearer ${access}` } : undefined,
          timeout: 5000,
        }
      );
    } catch {
      // Local sign-out still proceeds when the server is unreachable.
    }
  },

  appleSignIn: async (body: {
    identityToken: string;
    invite?: string;
    inviteTag?: string;
    invitePlaceId?: string;
    email?: string;
    fullName?: { givenName?: string; familyName?: string };
  }) => {
    const response = await api.post('/auth/apple', body);
    return response.data as { message: string; token: string; refreshToken?: string; user: User };
  },
  
  getReferrals: async (code?: string) => {
    const params = code ? { code } : {};
    const response = await api.get('/users/referrals', { params });
    return response.data;
  },

  validateInvite: async (code: string) => {
    const response = await api.get(`/users/validate-invite/${encodeURIComponent(code.trim())}`);
    return response.data as { valid: boolean; inviterUsername?: string };
  },

  // Invite code management
  createInviteCode: async (label?: string) => {
    const response = await api.post('/users/invite-codes', { label });
    return response.data;
  },

  updateInviteCode: async (codeId: string, updates: { isActive?: boolean; label?: string }) => {
    const response = await api.patch(`/users/invite-codes/${codeId}`, updates);
    return response.data;
  },

  deleteInviteCode: async (codeId: string) => {
    const response = await api.delete(`/users/invite-codes/${codeId}`);
    return response.data;
  },

  // Password reset
  requestPasswordReset: async (email: string) => {
    const response = await api.post('/email/password-reset/request', { email });
    return response.data;
  },

  confirmPasswordReset: async (token: string, newPassword: string, acceptPasswordWarnings = false) => {
    const response = await api.post('/email/password-reset/confirm', { token, newPassword, acceptPasswordWarnings });
    return response.data;
  },

  /** Signs out other sessions; returns a fresh token for this one. */
  changePassword: async (currentPassword: string, newPassword: string, acceptPasswordWarnings = false) => {
    const response = await api.post('/users/me/password', { currentPassword, newPassword, acceptPasswordWarnings });
    return response.data as { message: string; token: string; refreshToken?: string };
  },
};

// Payment API
export const paymentAPI = {
  createCheckoutSession: async (amount: number, currency: string = 'gbp', totalCharge?: number) => {
    const response = await api.post('/payments/create-checkout-session', {
      amount, // Amount to add to wallet
      totalCharge, // Total amount to charge (including fees) - if not provided, uses amount
      currency,
    });
    return response.data;
  },
  
  createPaymentIntent: async (amount: number, currency: string = 'gbp') => {
    const response = await api.post('/payments/create-payment-intent', {
      amount,
      currency,
    });
    return response.data;
  },
  
  confirmPayment: async (amount: number) => {
    const response = await api.post('/payments/confirm-payment', {
      amount,
    });
    return response.data;
  },
  
  confirmCheckoutSession: async (sessionId: string) => {
    const response = await api.post('/payments/confirm-checkout-session', {
      stripeSessionId: sessionId,
    });
    return response.data;
  },

  updateBalance: async (amount: number, stripeSessionId?: string) => {
    const response = await api.post('/payments/update-balance', {
      amount,
      stripeSessionId,
    });
    return response.data;
  },
};

// Party API
export const partyAPI = {
  createParty: async (partyData: any) => {
    const response = await api.post('/parties', partyData);
    return response.data;
  },
  
  getParties: async (): Promise<{ parties: Party[] }> => {
    const response = await api.get('/parties');
    return response.data;
  },
  
  searchByCode: async (code: string): Promise<{ party: any }> => {
    const response = await api.get(`/parties/search-by-code/${code}`);
    return response.data;
  },
  
  findLocationParty: async (countryCode: string, city?: string): Promise<{ party: Party | null }> => {
    const url = city 
      ? `/parties/location/${countryCode}/${encodeURIComponent(city)}`
      : `/parties/location/${countryCode}`;
    try {
      const response = await api.get(url);
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 404) {
        return { party: null };
      }
      throw error;
    }
  },
  
  // Admin: Get party statistics
  getStats: async () => {
    const response = await api.get('/parties/admin/stats');
    return response.data;
  },
  
  getPartyDetails: async (partyId: string, options?: { playableOnly?: boolean }): Promise<{ party: Party }> => {
    const params: Record<string, string> = {};
    if (typeof options?.playableOnly === 'boolean') {
      params.playableOnly = String(options.playableOnly);
    }
    const response = await api.get(`/parties/${partyId}/details`, { params });
    return response.data;
  },
  
  joinParty: async (partyId: string, inviteCode?: string, location?: any) => {
    const response = await api.post(`/parties/join/${partyId}`, { inviteCode, location });
    return response.data;
  },
  
  followParty: async (partyId: string) => {
    const response = await api.post(`/parties/${partyId}/follow`);
    return response.data;
  },
  
  unfollowParty: async (partyId: string) => {
    const response = await api.delete(`/parties/${partyId}/follow`);
    return response.data;
  },
  
  addMediaToParty: async (partyId: string, mediaData: any) => {
    const { getTipCurrentLocation } = await import('../utils/currentLocationCache');
    const currentLocation = getTipCurrentLocation();
    const response = await api.post(`/parties/${partyId}/media/add`, {
      ...mediaData,
      ...(currentLocation ? { currentLocation } : {}),
    });
    return response.data;
  },
  
  placeBid: async (
    partyId: string,
    mediaId: string,
    bidAmount: number,
    tags?: string[],
    moment?: { timestampSeconds: number; note?: string } | null
  ) => {
    const { getTipCurrentLocation } = await import('../utils/currentLocationCache');
    const currentLocation = getTipCurrentLocation();
    const response = await api.post(`/parties/${partyId}/media/${mediaId}/bid`, {
      bidAmount,
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(currentLocation ? { currentLocation } : {}),
      ...(moment && Number.isFinite(moment.timestampSeconds)
        ? { moment: { timestampSeconds: moment.timestampSeconds, note: moment.note || '' } }
        : {}),
    });
    return response.data;
  },
  
  searchPartyQueue: async (partyId: string, query: string) => {
    const response = await api.get(`/parties/${partyId}/search`, {
      params: { q: query }
    });
    return response.data;
  },
  
  playSong: async (partyId: string, songId: string) => {
    const response = await api.post(`/parties/${partyId}/media/${songId}/play`);
    return response.data;
  },
  
  // Media playback control
  completeMedia: async (partyId: string, mediaId: string) => {
    const response = await api.post(`/parties/${partyId}/media/${mediaId}/complete`);
    return response.data;
  },
  
  removeMedia: async (partyId: string, mediaId: string) => {
    const response = await api.delete(`/parties/${partyId}/media/${mediaId}`);
    return response.data;
  },
  
  vetoMedia: async (partyId: string, mediaId: string, reason?: string) => {
    const response = await api.post(`/parties/${partyId}/media/veto`, {
      mediaId,
      reason,
    });
    return response.data;
  },
  
  unvetoMedia: async (partyId: string, mediaId: string) => {
    const response = await api.post(`/parties/${partyId}/media/${mediaId}/unveto`);
    return response.data;
  },
  
  removeTip: async (partyId: string, bidId: string) => {
    const response = await api.post(`/parties/${partyId}/bids/${bidId}/remove`);
    return response.data;
  },
  
  requestRefund: async (partyId: string, bidId: string, reason: string) => {
    const response = await api.post(`/parties/${partyId}/bids/${bidId}/request-refund`, {
      reason
    });
    return response.data;
  },
  
  kickUser: async (partyId: string, userId: string, reason?: string) => {
    const response = await api.post(`/parties/${partyId}/kick/${userId}`, { reason });
    return response.data;
  },
  
  unkickUser: async (partyId: string, userId: string) => {
    const response = await api.post(`/parties/${partyId}/unkick/${userId}`);
    return response.data;
  },
  
  resetMedia: async (partyId: string) => {
    const response = await api.post(`/parties/${partyId}/media/reset`);
    return response.data;
  },
  
  // Legacy aliases for backwards compatibility
  completeSong: async (partyId: string, songId: string) => {
    return partyAPI.completeMedia(partyId, songId);
  },
  removeSong: async (partyId: string, songId: string) => {
    return partyAPI.removeMedia(partyId, songId);
  },
  vetoSong: async (partyId: string, songId: string) => {
    return partyAPI.vetoMedia(partyId, songId);
  },
  unvetoSong: async (partyId: string, songId: string) => {
    return partyAPI.unvetoMedia(partyId, songId);
  },
  resetSongs: async (partyId: string) => {
    return partyAPI.resetMedia(partyId);
  },
  updateStatuses: async () => {
    const response = await api.post('/parties/update-statuses');
    return response.data;
  },
  
  endParty: async (partyId: string) => {
    const response = await api.post(`/parties/${partyId}/end`);
    return response.data;
  },
  
  skipNext: async (partyId: string) => {
    const response = await api.post(`/parties/${partyId}/skip-next`);
    return response.data;
  },
  
  skipPrevious: async (partyId: string) => {
    const response = await api.post(`/parties/${partyId}/skip-previous`);
    return response.data;
  },
  
  getMediaSortedByTime: async (partyId: string, timePeriod: string, options?: { locationPlaceId?: string; locationScope?: string; sortBy?: string; playableOnly?: boolean; q?: string; listen?: string }) => {
    const params: Record<string, string> = {};
    if (options?.locationPlaceId) {
      params.locationPlaceId = options.locationPlaceId;
    }
    if (options?.locationScope) {
      params.locationScope = options.locationScope;
    }
    if (options?.sortBy) {
      params.sortBy = options.sortBy;
    }
    if (typeof options?.playableOnly === 'boolean') {
      params.playableOnly = String(options.playableOnly);
    }
    if (options?.q && options.q.trim().length >= 2) {
      params.q = options.q.trim();
    }
    if (options?.listen && options.listen !== 'all') {
      params.listen = options.listen;
    }
    const response = await api.get(`/parties/${partyId}/media/sorted/${timePeriod}`, { params });
    return response.data;
  },
  
  // Legacy alias
  getSongsSortedByTime: async (partyId: string, timePeriod: string) => {
    return partyAPI.getMediaSortedByTime(partyId, timePeriod);
  },
};

// Media API
export const mediaAPI = {
  getMedia: async (params?: { sortBy?: string; filterBy?: string; limit?: number }) => {
    const response = await api.get('/media', { params });
    return response.data;
  },

  // Discover media by production gear (DAW / plugin / hardware) name
  getMediaByGear: async (params: {
    gear: string;
    gearType?: 'daw' | 'plugin' | 'hardware';
    gearSlug?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/media', { params });
    return response.data;
  },

  getPublicMedia: async (params?: { sortBy?: string; filterBy?: string; limit?: number }) => {
    const response = await api.get('/media/public', { params });
    return response.data;
  },

  // Admin: Get media statistics
  getStats: async () => {
    const response = await api.get('/media/admin/stats');
    return response.data as {
      totalMedia: number;
      playsToday: number;
      playsThisWeek: number;
      uniqueListenersThisWeek: number;
    };
  },

  getMediaPlays: async (mediaId: string, params?: { page?: number; limit?: number; counted?: boolean }) => {
    const response = await api.get(`/media/admin/${encodeURIComponent(mediaId)}/plays`, {
      params: {
        ...params,
        counted: params?.counted === false ? 'false' : 'true',
      },
    });
    return response.data as {
      media: { _id: string; title: string; playCount: number; creatorDisplay: string };
      summary: { qualifiedPlays: number; uniqueListeners: number };
      sessions: Array<{
        _id: string;
        sourceType: string;
        client: string;
        status: string;
        startedAt?: string;
        lastPlayedAt?: string;
        qualifiedAt?: string | null;
        listenDurationSeconds: number;
        completionPercent: number;
        countedAsPlay: boolean;
        user: { _id: string; username: string; uuid?: string | null; profilePic?: string } | null;
      }>;
      pagination: { page: number; limit: number; total: number; totalPages: number };
    };
  },

  // Admin: Get all media with filtering
  getAllMedia: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: 'uploadedAt' | 'title' | 'globalMediaAggregate' | 'globalMediaBidTop' | 'playCount' | 'popularity' | 'createdAt' | 'duration' | 'fileSize' | 'artist';
    sortOrder?: 'asc' | 'desc';
    contentType?: string | string[];
    contentForm?: string | string[];
    search?: string;
    addedBy?: string;
    labelId?: string;
    rightsCleared?: boolean;
    rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
    dateFrom?: string;
    dateTo?: string;
  }) => {
    const response = await api.get('/media/admin/all', { params });
    return response.data;
  },

  uploadMedia: async (file: File, metadata: { title: string; artist: string }) => {
    const formData = new FormData();
    formData.append('audioFile', file);
    formData.append('title', metadata.title);
    formData.append('artistName', metadata.artist);
    formData.append('rightsConfirmed', 'true');
    formData.append('licence', JSON.stringify({
      personalStreaming: true,
      personalDownload: false,
      openToRework: false,
      openToCommercial: false,
    }));
    const response = await api.post('/media/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  getProfile: async (mediaId: string) => {
    const response = await api.get(`/media/${encodeURIComponent(mediaId)}/profile`);
    return response.data;
  },

  getCopyAccess: async (mediaId: string) => {
    const response = await api.get(`/media/${encodeURIComponent(mediaId)}/copy-access`);
    return response.data as {
      mode?: 'share' | 'pence' | 'closed';
      sharePercent: number | null;
      thresholdPence: number | null;
      tipperCount: number;
      userTotalPence: number | null;
      unlocked: boolean;
      grandfathered: boolean;
    };
  },
  
  getComments: async (mediaId: string, page = 1, limit = 20) => {
    const response = await api.get(`/media/${mediaId}/comments?page=${page}&limit=${limit}`);
    return response.data;
  },
  
  createComment: async (mediaId: string, content: string) => {
    const response = await api.post(`/media/${mediaId}/comments`, { content });
    return response.data;
  },
  
  likeComment: async (commentId: string) => {
    const response = await api.post(`/comments/${commentId}/like`);
    return response.data;
  },
  
  deleteComment: async (commentId: string) => {
    const response = await api.delete(`/comments/${commentId}`);
    return response.data;
  },

  getTimeline: async (mediaId: string) => {
    const response = await api.get(`/media/${mediaId}/timeline`);
    return response.data as {
      marks: Array<{
        _id: string;
        timestampSeconds: number;
        note: string;
        amountPence: number;
        createdAt: string;
        user: {
          _id: string;
          username: string;
          profilePic?: string | null;
          uuid?: string | null;
        };
      }>;
      viewer: { unusedBidCount: number; canMark: boolean } | null;
    };
  },

  createTimelineMark: async (
    mediaId: string,
    body: { timestampSeconds: number; note?: string; bidId?: string }
  ) => {
    const response = await api.post(`/media/${mediaId}/timeline`, body);
    return response.data as { mark: unknown };
  },

  deleteTimelineMark: async (mediaId: string, markId: string) => {
    const response = await api.delete(`/media/${mediaId}/timeline/${markId}`);
    return response.data;
  },

  // Upload cover art for existing media
  uploadCoverArt: async (mediaId: string, file: File) => {
    const formData = new FormData();
    formData.append('coverArtFile', file);
    const response = await api.put(`/media/${mediaId}/cover-art`, formData);
    return response.data;
  },

  // Remove cover art and reset to default fallback image
  removeCoverArt: async (mediaId: string) => {
    const response = await api.delete(`/media/${mediaId}/cover-art`);
    return response.data;
  },

  attachUpload: async (
    mediaId: string,
    audioFile: File,
    options?: {
      uploaderRole?: 'owner' | 'third_party';
      rightsDisclaimer?: string;
      replaceExisting?: boolean;
      bpm?: string | number;
      key?: string;
      libraryXmlFile?: File;
      rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
      permissionFromName?: string;
      permissionFromEmail?: string;
      permissionFromInstagram?: string;
      permissionNote?: string;
    },
    request?: Pick<AxiosRequestConfig, 'onUploadProgress' | 'signal'>
  ) => {
    const formData = new FormData();
    formData.append('audioFile', audioFile);
    formData.append('rightsConfirmed', 'true');
    if (options?.uploaderRole) {
      formData.append('uploaderRole', options.uploaderRole);
    }
    if (options?.rightsDisclaimer) {
      formData.append('rightsDisclaimer', options.rightsDisclaimer);
    }
    if (options?.replaceExisting) {
      formData.append('replaceExisting', 'true');
    }
    if (options?.bpm != null && options.bpm !== '') {
      formData.append('bpm', String(options.bpm));
    }
    if (options?.key) {
      formData.append('key', options.key);
    }
    if (options?.libraryXmlFile) {
      formData.append('libraryXmlFile', options.libraryXmlFile);
    }
    if (options?.rightsStatus) {
      formData.append('rightsStatus', options.rightsStatus);
    }
    for (const field of ['permissionFromName', 'permissionFromEmail', 'permissionFromInstagram', 'permissionNote'] as const) {
      const value = options?.[field]?.trim();
      if (value) formData.append(field, value);
    }
    const response = await api.post(`/media/${mediaId}/attach-upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...request,
    });
    return response.data;
  },

  parseLibraryXml: async (libraryXmlFile: File) => {
    const formData = new FormData();
    formData.append('libraryXmlFile', libraryXmlFile);
    const response = await api.post('/media/library-xml/parse', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data as {
      source: 'rekordbox' | 'itunes';
      trackCount: number;
      hasKeyData: boolean;
      message?: string;
      tracks: Array<{
        basename: string | null;
        title: string;
        artist: string;
        album?: string;
        bpm: number | null;
        key: string | null;
        duration?: number | null;
        genre?: string;
      }>;
    };
  },

  previewLibraryXmlEnrichment: async (
    libraryXmlFile: File,
    scope: 'mine' | 'all' = 'mine',
    limit = 5000,
  ) => {
    const formData = new FormData();
    formData.append('libraryXmlFile', libraryXmlFile);
    formData.append('scope', scope);
    formData.append('limit', String(limit));
    const response = await api.post('/media/library-xml/enrich/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  executeLibraryXmlEnrichment: async (
    updates: Array<{
      mediaId: string;
      title?: string;
      bpm?: number | null;
      key?: string | null;
      rekordboxTrackId?: string | null;
    }>,
  ) => {
    const response = await api.post('/media/library-xml/enrich/execute', { updates });
    return response.data as {
      updated: number;
      skipped: number;
      failed: number;
      items: Array<{ mediaId: string; title?: string; status: string; error?: string }>;
    };
  },

  updateMediaLicence: async (mediaId: string, licence: {
    personalDownload: boolean;
    personalDownloadUnlockPence: number | null;
    openToRework: boolean;
    openToCommercial: boolean;
  }) => {
    const response = await api.put(`/media/${mediaId}/licence`, { licence });
    return response.data as { licence: typeof licence & { chosen: boolean } };
  },

  updateMedia: async (mediaId: string, updates: {
    title?: string;
    artist?: string;
    producer?: string;
    featuring?: string[];
    album?: string;
    genre?: string;
    releaseDate?: string;
    duration?: number;
    explicit?: boolean;
    isrc?: string;
    upc?: string;
    bpm?: number;
    pitch?: number;
    key?: string;
    elements?: string[];
    tags?: string[];
    category?: string;
    timeSignature?: string;
    lyrics?: string;
    rightsHolder?: string;
    rightsHolderEmail?: string;
    description?: string;
    sources?: { [key: string]: string };
    rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
  }) => {
    // Use regular endpoint which supports all field updates (tags, genres, elements, etc.)
    // This endpoint checks permissions: admin OR media owner OR verified creator
    const response = await api.put(`/media/${mediaId}`, updates);
    return response.data;
  },

  getOwnership: async (mediaId: string) => {
    const response = await api.get(`/media/${mediaId}/ownership`);
    return response.data;
  },

  updateOwnership: async (
    mediaId: string,
    payload: {
      owners: Array<{
        userId: string;
        ownershipPercentage: number;
        role?: string;
        verifiedAt?: string | null;
        verifiedBy?: string | null;
        verificationMethod?: string | null;
        verificationNotes?: string | null;
        verificationSource?: string | null;
        addedAt?: string | null;
        addedBy?: string | null;
      }>;
      note?: string;
    }
  ) => {
    const response = await api.put(`/media/${mediaId}/ownership`, payload);
    return response.data;
  },

  // Global veto (admin only)
  vetoMedia: async (mediaId: string, reason?: string) => {
    const response = await api.post(`/media/${mediaId}/veto`, { reason });
    return response.data;
  },

  unvetoMedia: async (mediaId: string) => {
    const response = await api.post(`/media/${mediaId}/unveto`);
    return response.data;
  },

  getVetoedMedia: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: 'vetoedAt' | 'title';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/media/vetoed', { params });
    return response.data;
  },

  deleteMedia: async (mediaId: string, reason?: string) => {
    const response = await api.delete(`/media/${mediaId}`, {
      data: reason ? { reason } : undefined,
    });
    return response.data;
  },

  getDeletedMedia: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: 'deletedAt' | 'title';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/media/deleted', { params });
    return response.data;
  },

  restoreMedia: async (mediaId: string) => {
    const response = await api.post(`/media/${mediaId}/restore`);
    return response.data;
  },

  purgeMedia: async (mediaId: string) => {
    const response = await api.delete(`/media/${mediaId}/purge`);
    return response.data;
  },

  previewMediaMerge: async (sourceId: string, keepId: string) => {
    const response = await api.post('/media/admin/merge/preview', { sourceId, keepId });
    return response.data;
  },

  mergeMedia: async (sourceId: string, keepId: string, dryRun = false) => {
    const response = await api.post('/media/admin/merge', { sourceId, keepId, dryRun });
    return response.data;
  },

  getLikelyDuplicates: async (limit = 50) => {
    const response = await api.get('/media/admin/likely-duplicates', { params: { limit } });
    return response.data;
  },

  getEnrichments: async (params?: {
    status?: string;
    group?: 'review' | 'in_progress' | 'done' | 'ignored';
    page?: number;
    limit?: number;
    importSource?: string;
  }) => {
    const response = await api.get('/media/admin/enrichment', { params });
    return response.data;
  },

  getEnrichmentCoverage: async () => {
    const response = await api.get('/media/admin/enrichment/coverage');
    return response.data;
  },

  processEnrichmentQueue: async (limit = 20) => {
    const response = await api.post('/media/admin/enrichment/process', { limit });
    return response.data;
  },

  enqueueEnrichmentBackfill: async (params?: {
    limit?: number;
    onlyLinked?: boolean;
    linkage?: 'linked' | 'unlinked' | 'any';
    processImmediately?: boolean;
    mode?: 'supplement' | 'untagged';
  }) => {
    const response = await api.post('/media/admin/enrichment/backfill', params || {});
    return response.data;
  },

  runEnrichmentDrip: async (params?: {
    dryRun?: boolean;
    skipTags?: boolean;
    skipLocations?: boolean;
    tagsOnly?: boolean;
    locationsOnly?: boolean;
    tagLimit?: number;
    locationLimit?: number;
    unlinkedTagLimit?: number;
    tagMode?: 'supplement' | 'untagged';
    tagLinkage?: 'linked' | 'unlinked' | 'any';
    nameSearch?: boolean;
    upgradeInferred?: boolean;
    includeCoverage?: boolean;
  }) => {
    const response = await api.post('/media/admin/enrichment/drip', params || {});
    return response.data;
  },

  runLocationBackfill: async (params?: {
    dryRun?: boolean;
    execute?: boolean;
    statsOnly?: boolean;
    limit?: number;
    mode?: 'missing' | 'artist_home' | 'musicbrainz';
    artistHomeOnly?: boolean;
    musicbrainzOnly?: boolean;
    nameSearch?: boolean;
    upgradeInferred?: boolean;
    includeStats?: boolean;
    quiet?: boolean;
  }) => {
    const response = await api.post('/media/admin/enrichment/location-backfill', params || {});
    return response.data;
  },

  batchApplyEnrichments: async (ids: string[], overrides?: Record<string, unknown>) => {
    const response = await api.post('/media/admin/enrichment/batch-apply', {
      ids,
      overrides: overrides || {},
    });
    return response.data;
  },

  batchDismissEnrichments: async (ids: string[], adminNotes?: string) => {
    const response = await api.post('/media/admin/enrichment/batch-dismiss', {
      ids,
      adminNotes,
    });
    return response.data;
  },

  applyEnrichment: async (id: string, overrides?: Record<string, unknown>) => {
    const response = await api.post(`/media/admin/enrichment/${id}/apply`, overrides || {});
    return response.data;
  },

  dismissEnrichment: async (id: string, adminNotes?: string) => {
    const response = await api.post(`/media/admin/enrichment/${id}/dismiss`, { adminNotes });
    return response.data;
  },

  chooseEnrichmentCandidate: async (id: string, candidateIndex: number) => {
    const response = await api.post(`/media/admin/enrichment/${id}/choose-candidate`, { candidateIndex });
    return response.data;
  },

  previewEnrichmentCandidate: async (id: string, candidateIndex: number) => {
    const response = await api.post(`/media/admin/enrichment/${id}/preview-candidate`, { candidateIndex });
    return response.data;
  },

  // Place global bid (chart support)
  placeGlobalBid: async (mediaId: string, amount: number, externalMedia?: {
    title: string;
    artist: string;
    coverArt?: string | null;
    duration?: number;
    category?: string;
    tags?: string[];
    sources: Record<string, string>;
  }, tags?: string[], moment?: { timestampSeconds: number; note?: string } | null) => {
    const { getTipCurrentLocation } = await import('../utils/currentLocationCache');
    const currentLocation = getTipCurrentLocation();
    const momentPayload = moment && Number.isFinite(moment.timestampSeconds)
      ? { moment: { timestampSeconds: moment.timestampSeconds, note: moment.note || '' } }
      : {};
    const payload = externalMedia
      ? { amount, externalMedia, ...(currentLocation ? { currentLocation } : {}), ...momentPayload }
      : {
          amount,
          ...(tags && tags.length > 0 ? { tags } : {}),
          ...(currentLocation ? { currentLocation } : {}),
          ...momentPayload,
        };
    const response = await api.post(`/media/${mediaId}/global-bid`, payload);
    return response.data as {
      message?: string;
      updatedBalance?: number;
      bid?: unknown;
      globalPartyId?: string;
      media?: { tags?: string[]; elements?: string[]; globalMediaAggregate?: number };
      rankedTags?: Array<{
        tag: string;
        canonicalTag?: string;
        aggregate?: number;
        tipperCount?: number;
      }>;
      suggestedAgreeTags?: string[];
      canAgreeTopTags?: boolean;
    };
  },

  /** Where a tip amount would place this media on tip charts. */
  previewTipPlacement: async (mediaId: string, body: {
    tipPence: number;
    timePeriod?: string;
    tags?: string[];
    placeId?: string | null;
    placeLabel?: string | null;
    aimRank?: number;
  }) => {
    const response = await api.post(`/media/${encodeURIComponent(mediaId)}/tip-projection`, body);
    return response.data as import('../utils/tipProjection').TipProjection;
  },

  /** Tipper claims tags post-tip, or agrees with top £-backed tags. */
  claimMediaTags: async (
    mediaId: string,
    body: { tags?: string[]; agreeTop?: boolean; agreeLimit?: number }
  ) => {
    const response = await api.post(`/media/${mediaId}/tag-claims`, body);
    return response.data as {
      message?: string;
      claimedTags?: string[];
      tags?: string[];
      elements?: string[];
      rankedTags?: Array<{
        tag: string;
        canonicalTag?: string;
        aggregate?: number;
        tipperCount?: number;
      }>;
      userTipPence?: number;
    };
  },

  // Get top parties for media
  getTopPartiesForMedia: async (mediaId: string) => {
    const response = await api.get(`/media/${mediaId}/top-parties`);
    return response.data;
  },

  // Get tag rankings for media
  getTagRankings: async (mediaId: string) => {
    const response = await api.get(`/media/${mediaId}/tag-rankings`);
    return response.data;
  },

  // Get primaryLocation place rankings for media (city + country)
  getLocationRankings: async (mediaId: string, limit?: number) => {
    const response = await api.get(`/media/${mediaId}/location-rankings`, {
      params: limit != null ? { limit } : undefined,
    });
    return response.data;
  },

  // Tip-aggregate champions (global or place-scoped via Mapbox place id)
  getChampions: async (
    mediaId: string,
    params?: { locationPlaceId?: string; limit?: number }
  ) => {
    const response = await api.get(`/media/${mediaId}/champions`, {
      params: {
        locationPlaceId: params?.locationPlaceId || undefined,
        limit: params?.limit,
      },
    });
    return response.data;
  },

  // Get related playlist rails for media
  getRelatedPlaylists: async (mediaId: string, params?: { relatedLimit?: number; fansLimit?: number }) => {
    const response = await api.get(`/media/${mediaId}/related-playlists`, { params });
    return response.data;
  },

  // Report a media item (legacy - use reportAPI.reportMedia instead)
  reportMedia: async (mediaId: string, reportData: { category: string; description: string; contactEmail?: string }) => {
    const response = await api.post(`/reports/media/${mediaId}/report`, reportData);
    return response.data;
  },
};

// Search API
export const searchAPI = {
  search: async (query: string, source: string = 'musicbrainz', pageToken?: string, accessToken?: string, forceExternal?: boolean) => {
    const params: any = { query, source, pageToken };
    if (accessToken) {
      params.accessToken = accessToken;
    }
    if (forceExternal) {
      params.forceExternal = 'true';
    }
    const response = await api.get('/search', { params });
    return response.data;
  },
  
  searchByYouTubeUrl: async (url: string) => {
    const response = await api.get('/search/youtube-url', {
      params: { url }
    });
    return response.data;
  },

  // Get quota status
  getQuotaStatus: async () => {
    const response = await api.get('/search/quota-status');
    return response.data;
  },
};

// Production gear catalog API
export const gearAPI = {
  getProfile: async (
    slug: string,
    params?: { page?: number; limit?: number; type?: 'daw' | 'plugin' | 'hardware'; refresh?: boolean }
  ) => {
    const response = await api.get(`/gear/${encodeURIComponent(slug)}/profile`, { params });
    return response.data;
  },

  search: async (params?: {
    search?: string;
    type?: 'daw' | 'plugin' | 'hardware';
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/gear', { params });
    return response.data;
  },

  getRankings: async (params?: {
    type?: 'daw' | 'plugin' | 'hardware';
    sortBy?: 'mediaCount' | 'aggregate';
    limit?: number;
  }) => {
    const response = await api.get('/gear/rankings', { params });
    return response.data;
  },
};

// Tag profile API
export const tagAPI = {
  getPopular: async (limit = 40) => {
    const response = await api.get('/tags/popular', { params: { limit } });
    return response.data as { tags: Array<{ tag: string; count: number; aggregate: number }> };
  },
  getProfile: async (
    slug: string,
    params?: { page?: number; limit?: number; timePeriod?: string; type?: 'music' | 'podcast'; sortBy?: string; listen?: string }
  ) => {
    const response = await api.get(`/tags/${encodeURIComponent(slug)}/profile`, { params });
    return response.data as {
      tag: { name: string; slug: string; canonicalTag?: string; kind?: 'tag' | 'year' | 'bpm' };
      timePeriod?: string;
      contentScope?: 'music' | 'podcast';
      stats?: { mediaCount?: number; globalTagAggregate?: number; tuneBytesAggregate?: number };
      relatedTags?: Array<{ name: string; slug: string }>;
      topOriginPlaces?: Array<{ placeId: string; name: string; featureType?: string | null }>;
      topSupportPlaces?: Array<{ placeId: string; name: string; featureType?: string | null }>;
      media?: unknown[];
      pagination?: { page: number; limit: number; total: number; pages: number };
      relatedParty?: unknown;
      ambassadors?: Array<{
        username: string;
        uuid?: string;
        profilePic?: string | null;
        artistName?: string | null;
        label?: string | null;
        tag?: string | null;
        placeLabel?: string | null;
      }>;
    };
  },
  getChampions: async (
    slug: string,
    params?: { locationPlaceId?: string; limit?: number }
  ) => {
    const response = await api.get(`/tags/${encodeURIComponent(slug)}/champions`, {
      params: {
        locationPlaceId: params?.locationPlaceId || undefined,
        limit: params?.limit,
      },
    });
    return response.data;
  },
};

// Artist champions API
export const artistAPI = {
  getChampions: async (params: {
    userId?: string;
    name?: string;
    locationPlaceId?: string;
    limit?: number;
  }) => {
    const response = await api.get('/artists/champions', {
      params: {
        userId: params.userId || undefined,
        name: params.name || undefined,
        locationPlaceId: params.locationPlaceId || undefined,
        limit: params.limit,
      },
    });
    return response.data;
  },
};

export const artistCatalogAPI = {
  getIndex: async () => {
    const response = await api.get('/artist-catalog/index');
    return response.data as {
      artists: Array<{ slug: string; name: string; aliases?: string[] }>;
    };
  },
  get: async (slug: string) => {
    const response = await api.get(`/artist-catalog/${encodeURIComponent(slug)}`);
    return response.data;
  },
  submitClaim: async (slug: string, formData: FormData) => {
    const response = await api.post(`/artist-catalog/${encodeURIComponent(slug)}/claim`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },
  suggest: async (q: string) => {
    const response = await api.get('/artist-catalog/admin/suggest', { params: { q } });
    return response.data as {
      suggestions: Array<{ name: string; count: number; catalog: { slug: string; name: string } | null }>;
    };
  },
  preview: async (names: string[]) => {
    const response = await api.post('/artist-catalog/admin/preview', { names });
    return response.data;
  },
  list: async () => {
    const response = await api.get('/artist-catalog/admin');
    return response.data;
  },
  create: async (body: Record<string, unknown>) => {
    const response = await api.post('/artist-catalog/admin', body);
    return response.data;
  },
  update: async (id: string, body: Record<string, unknown>) => {
    const response = await api.patch(`/artist-catalog/admin/${encodeURIComponent(id)}`, body);
    return response.data;
  },
  uploadProfilePic: async (id: string, file: File) => {
    const formData = new FormData();
    formData.append('profilePic', file);
    const response = await api.put(
      `/artist-catalog/admin/${encodeURIComponent(id)}/profile-pic`,
      formData,
    );
    return response.data as { profilePic: string };
  },
  removeProfilePic: async (id: string) => {
    const response = await api.delete(`/artist-catalog/admin/${encodeURIComponent(id)}/profile-pic`);
    return response.data as { profilePic: string };
  },
  listClaims: async (status = 'pending') => {
    const response = await api.get('/artist-catalog/admin/claims', { params: { status } });
    return response.data;
  },
  reviewClaim: async (
    claimId: string,
    body: { status: 'approved' | 'rejected'; reviewNotes?: string; clearRights?: boolean }
  ) => {
    const response = await api.patch(`/artist-catalog/admin/claims/${encodeURIComponent(claimId)}`, body);
    return response.data as { message?: string; warnings?: string[]; clearedCount?: number; escrowPence?: number };
  },
};

// Top Tunes API
export const topTunesAPI = {
  getTopTunes: async (sortBy: string = 'globalMediaAggregate', limit: number = 10, timePeriod: string = 'all-time', search?: string, tags?: string[]) => {
    const params: any = { sortBy, limit, timePeriod };
    if (search) params.search = search;
    if (tags && tags.length > 0) params.tags = tags;
    
    const response = await api.get('/media/top-tunes', { params });
    return response.data;
  },
};

// Location API (Mapbox geocoding via backend + place profiles)
export const locationAPI = {
  suggest: async (q: string, options?: { country?: string; worldview?: string; limit?: number; mode?: 'venue' | 'place'; sessionToken?: string }) => {
    const response = await api.get('/locations/suggest', {
      params: { q, ...options },
    });
    return response.data as {
      suggestions: {
        mapboxId: string;
        label: string;
        placeFormatted: string | null;
        featureType: string | null;
      }[];
    };
  },

  resolve: async (mapboxId: string, options?: { sessionToken?: string }) => {
    const response = await api.post('/locations/resolve', { mapboxId, ...options });
    return response.data as { location: Record<string, unknown> };
  },

  reverse: async (longitude: number, latitude: number) => {
    const response = await api.post('/locations/reverse', { longitude, latitude });
    return response.data as { location: Record<string, unknown> };
  },

  getChart: async (params?: {
    parentPlaceId?: string;
    scope?: string;
    limit?: number;
  }) => {
    const response = await api.get('/locations/chart', { params });
    return response.data as {
      places: Array<{
        placeId: string;
        name: string;
        featureType?: string | null;
        country?: string | null;
        countryCode?: string | null;
        supportPence: number;
        mediaCount?: number;
        bidCount?: number;
      }>;
      count: number;
      parentPlaceId: string | null;
      scope: string;
      topLocations?: Array<{
        placeId?: string;
        label?: string;
        country?: string;
        countryCode?: string;
        display?: string;
        kind?: string;
        featureType?: string;
        total?: number;
        count?: number;
      }>;
    };
  },

  getProfile: async (placeId: string, params?: { page?: number; limit?: number; timePeriod?: string; sortBy?: string; listen?: string }) => {
    const response = await api.get(`/locations/${encodeURIComponent(placeId)}/profile`, { params });
    return response.data;
  },

  getChampions: async (
    placeId: string,
    params?: { locationPlaceId?: string; limit?: number }
  ) => {
    const response = await api.get(`/locations/${encodeURIComponent(placeId)}/champions`, {
      params: {
        locationPlaceId: params?.locationPlaceId || undefined,
        limit: params?.limit,
      },
    });
    return response.data;
  },
};

export type ImportJobStatus = {
  id: string;
  type: 'preview' | 'execute';
  source: 'spotify' | 'soundcloud';
  status: 'queued' | 'running' | 'complete' | 'error';
  stage: string;
  current: number;
  total: number;
  message: string;
  partial?: {
    tipped?: number;
    skipped?: number;
    failed?: number;
    totalSpentPence?: number;
  } | null;
  result?: any;
  error?: string | null;
  errorCode?: string | null;
  details?: any;
  startedAt?: string;
  updatedAt?: string;
};

export type BlockedUser = {
  id: string;
  uuid?: string;
  _id?: string;
  username?: string;
  profilePic?: string;
};

export interface HomeListenQueueItem {
  mediaId: string;
  mediaUuid: string;
  slug?: string | null;
  title: string;
  artist: string;
  coverArt?: string | null;
  duration?: number | null;
  contentForm?: string[];
  tags?: string[];
  sources?: Record<string, string>;
  rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
  rightsCleared?: boolean;
  isPlayable?: boolean;
  hasHostedAudio?: boolean;
  playabilityBlockReason?: 'rights' | 'audio' | 'disputed' | null;
  queued: boolean;
  addedAt?: string | null;
  heard: boolean;
  qualifiedAt?: string | null;
  tipped: boolean;
  userBidTotal: number;
  lastBidAt?: string | null;
}

export const userAPI = {
  deleteAccount: async () => {
    const response = await api.delete('/users/me');
    return response.data;
  },

  getProfile: async (userId: string) => {
    const response = await api.get(`/users/${encodeURIComponent(userId)}/profile`);
    return response.data;
  },

  getBlockedUsers: async (): Promise<{ blocked: BlockedUser[] }> => {
    const response = await api.get('/users/me/blocked');
    return response.data;
  },

  blockUser: async (userId: string): Promise<{ blocked: boolean; userId?: string }> => {
    const response = await api.post(`/users/${encodeURIComponent(userId)}/block`);
    return response.data;
  },

  unblockUser: async (userId: string): Promise<{ blocked: boolean; userId?: string }> => {
    const response = await api.delete(`/users/${encodeURIComponent(userId)}/block`);
    return response.data;
  },

  // Detect user location from IP address
  detectLocation: async () => {
    const response = await api.get('/users/detect-location');
    return response.data;
  },

  // Update social media URL
  updateSocialMedia: async (platform: string, url: string) => {
    const response = await api.put('/users/profile/social-media', { platform, url });
    return response.data;
  },
  
  // Claim promotional welcome credit after an invite code is on the account
  claimWelcomeCredit: async () => {
    const response = await api.post('/users/me/welcome-credit/claim', {
      acceptedPromoTerms: true,
    });
    return response.data;
  },

  // Admin: update another user's profile fields
  adminUpdateProfile: async (userId: string, userData: Partial<User>) => {
    const response = await api.put(`/users/admin/${encodeURIComponent(userId)}/profile`, userData);
    return response.data;
  },

  adminUploadProfilePic: async (userId: string, file: File) => {
    const formData = new FormData();
    formData.append('profilePic', file);
    const response = await api.put(`/users/admin/${encodeURIComponent(userId)}/profile-pic`, formData);
    return response.data;
  },

  adminRemoveProfilePic: async (userId: string) => {
    const response = await api.delete(`/users/admin/${encodeURIComponent(userId)}/profile-pic`);
    return response.data;
  },

  // Admin: Get all users (admin only)
  getAllUsers: async (limit?: number, skip?: number, search?: string) => {
    const params: any = {};
    if (limit) params.limit = limit;
    if (skip) params.skip = skip;
    if (search) params.search = search;
    const response = await api.get('/users/admin/all', { params });
    return response.data;
  },

  // Admin: Get invite requests
  getInviteRequests: async (status?: string) => {
    const params = status ? { status } : {};
    const response = await api.get('/users/admin/invite-requests', { params });
    return response.data;
  },
  
  // Admin: Approve invite request
  approveInviteRequest: async (requestId: string) => {
    const response = await api.patch(`/users/admin/invite-requests/${requestId}/approve`);
    return response.data;
  },
  
  // Admin: Reject invite request
  rejectInviteRequest: async (requestId: string, reason?: string) => {
    const response = await api.patch(`/users/admin/invite-requests/${requestId}/reject`, { reason });
    return response.data;
  },
  
  // Get user's warnings
  getWarnings: async (userId?: string) => {
    const params = userId ? { userId } : {};
    const response = await api.get('/users/warnings', { params });
    return response.data;
  },

  // Acknowledge a warning
  acknowledgeWarning: async (warningIndex: number) => {
    const response = await api.post(`/users/warnings/${warningIndex}/acknowledge`);
    return response.data;
  },

  // Admin: Issue warning to user
  issueWarning: async (userId: string, type: string, message: string, reason?: string, expiresInDays?: number) => {
    const response = await api.post('/users/admin/warnings', {
      userId,
      type,
      message,
      reason,
      expiresInDays
    });
    return response.data;
  },

  // Admin: Get all warnings for a user
  getUserWarnings: async (userId: string) => {
    const response = await api.get(`/users/admin/users/${userId}/warnings`);
    return response.data;
  },

  // Admin: Unlock user account
  unlockUserAccount: async (userId: string) => {
    const response = await api.post(`/users/admin/users/${userId}/unlock`);
    return response.data;
  },

  // Admin: Create a flagged test user
  createTestUser: async (payload: { username: string; password?: string; balance?: number }) => {
    const response = await api.post('/users/admin/test-users', payload);
    return response.data as {
      message: string;
      password: string;
      passwordGenerated: boolean;
      user: { username: string; _id?: string };
    };
  },

  // Admin: Preview what a user purge would unwind
  getUserPurgePreview: async (userId: string) => {
    const response = await api.get(`/users/admin/users/${userId}/purge-preview`);
    return response.data as {
      user: { isTestUser?: boolean; username?: string };
      counts: {
        bids: number;
        activeBids: number;
        activeBidPence: number;
        ledgerEntries: number;
        parties: number;
        mediaAdded: number;
        mediaOwned: number;
      };
    };
  },

  // Admin: Flag an existing account as a test user (required before purge)
  markTestUser: async (userId: string, confirmUsername: string) => {
    const response = await api.post(`/users/admin/users/${userId}/mark-test`, {
      confirmUsername,
    });
    return response.data as { message?: string; username?: string; isTestUser?: boolean };
  },

  // Admin: Permanently delete a test user and unwind their tips
  purgeUser: async (userId: string, confirmUsername: string) => {
    const response = await api.delete(`/users/admin/users/${userId}`, {
      data: { confirmUsername },
    });
    return response.data as {
      message?: string;
      username?: string;
      tips?: { refundedCount?: number; refundedPence?: number };
    };
  },

  // Admin: Revoke/Delete warning
  revokeWarning: async (userId: string, warningIndex: number) => {
    const response = await api.delete(`/users/admin/users/${userId}/warnings/${warningIndex}`);
    return response.data;
  },

  // Get user's tag rankings
  getTagRankings: async (userId: string, limit?: number) => {
    const params = limit ? { limit } : {};
    const response = await api.get(`/users/${encodeURIComponent(userId)}/tag-rankings`, { params });
    return response.data;
  },

  // Tip-based champion titles (#1–#3 on tags and media)
  getChampionTitles: async (
    userId: string,
    params?: {
      mediaLimit?: number;
      checkMediaLimit?: number;
      locationPlaceId?: string;
      tagLimit?: number;
      checkTagLimit?: number;
      badgeLimit?: number;
    }
  ) => {
    const response = await api.get(`/users/${encodeURIComponent(userId)}/champion-titles`, { params });
    return response.data;
  },

  // TuneBytes discovery tag rankings (champion badges on profile)
  getTuneBytesTagRankings: async (userId: string, limit?: number) => {
    const params = limit ? { limit } : {};
    const response = await api.get(`/users/${encodeURIComponent(userId)}/tunebytes-tag-rankings`, { params });
    return response.data;
  },

  // Update notification preferences
  updateNotificationPreferences: async (preferences: {
    bid_received?: boolean;
    bid_outbid?: boolean;
    comment_reply?: boolean;
    tune_bytes_earned?: boolean;
    email?: boolean;
    anonymousMode?: boolean;
  }) => {
    const response = await api.put('/users/notification-preferences', preferences);
    return response.data;
  },

  // Update migration preference (beta mode)
  updateMigrationPreference: async (preference: 'transfer' | 'fresh') => {
    const response = await api.put('/users/migration-preference', { migrationPreference: preference });
    return response.data;
  },

  // Get list of users invited by current user
  getInvitedUsers: async () => {
    const response = await api.get('/users/invited');
    return response.data;
  },

  getAmbassadors: async () => {
    const response = await api.get('/users/admin/ambassadors');
    return response.data as {
      ambassadors: Array<{
        userId: string;
        username: string;
        email: string | null;
        artistName: string | null;
        isFoundingCreator: boolean;
        hasInviteCode: boolean;
        status: 'active' | 'paused' | 'revoked';
        note: string | null;
        assignedAt: string | null;
        signupCount: number;
        verifiedCreatorCount: number;
        activeWindowCount: number;
        commissionPence: number;
        assignments?: Array<{
          id: string;
          tag: string | null;
          placeId: string | null;
          placeLabel: string | null;
          status: 'active' | 'paused' | 'revoked';
          label: string;
          signupCount: number;
          verifiedCreatorCount: number;
          activeWindowCount: number;
          commissionPence: number;
          sceneCount: number;
        }>;
      }>;
    };
  },

  addAmbassadorAssignment: async (userId: string, body: {
    tag?: string | null;
    place?: {
      placeId: string;
      placeLabel?: string | null;
      featureType?: string | null;
      ancestorIds?: string[];
    } | null;
  }) => {
    const response = await api.post(`/users/admin/ambassadors/${userId}/assignments`, body);
    return response.data;
  },

  setAmbassadorAssignmentStatus: async (userId: string, assignmentId: string, status: string) => {
    const response = await api.patch(`/users/admin/ambassadors/${userId}/assignments/${assignmentId}`, { status });
    return response.data;
  },

  setAmbassadorStatus: async (body: { identifier?: string; userId?: string; status: string; note?: string }) => {
    if (body.userId) {
      const response = await api.patch(`/users/admin/ambassadors/${body.userId}`, {
        status: body.status,
        note: body.note,
      });
      return response.data;
    }
    const response = await api.post('/users/admin/ambassadors', {
      identifier: body.identifier,
      status: body.status,
      note: body.note,
    });
    return response.data;
  },

  getAmbassadorInvitees: async (userId: string) => {
    const response = await api.get(`/users/admin/ambassadors/${userId}/invitees`);
    return response.data;
  },

  // Public Founding Creators program status
  getFoundingCreatorsStatus: async () => {
    const response = await api.get('/users/founding-creators');
    return response.data;
  },

  // Current user's founding seat + upload allowance
  getMyFoundingCreator: async () => {
    const response = await api.get('/users/me/founding-creator');
    return response.data;
  },

  // Attach an invite to the current account and become eligible for a founding seat
  attachFoundingInvite: async (code: string, context?: { inviteTag?: string; invitePlaceId?: string }) => {
    const response = await api.post('/users/me/founding-invite', {
      code,
      inviteTag: context?.inviteTag || undefined,
      invitePlaceId: context?.invitePlaceId || undefined,
    });
    return response.data as { message: string; code: string; inviterUsername?: string; eligible: boolean };
  },

  // Ask to become eligible for a founding seat. Does not assign the seat.
  requestFoundingSeat: async (note?: string) => {
    const response = await api.post('/users/me/founding-request', { note: note || '' });
    return response.data as { message: string; foundingRequestStatus: string; alreadyPending?: boolean };
  },

  getFoundingRequests: async (status: 'pending' | 'approved' | 'rejected' = 'pending') => {
    const response = await api.get('/users/admin/founding-requests', { params: { status } });
    return response.data as {
      requests: Array<{
        userId: string;
        username: string;
        email: string;
        artistName: string | null;
        note: string;
        requestedAt: string | null;
        status: string;
      }>;
    };
  },

  reviewFoundingRequest: async (userId: string, action: 'approve' | 'reject') => {
    const response = await api.post(`/users/admin/founding-requests/${userId}/review`, { action });
    return response.data as { message: string; foundingRequestStatus: string; eligible: boolean };
  },

  // Admin: backfill founding seats for earliest original uploaders
  backfillFoundingCreators: async () => {
    const response = await api.post('/users/admin/backfill-founding-creators');
    return response.data;
  },

  // Admin: Replenish invite credits for a user
  replenishInviteCredits: async (userId: string, credits: number) => {
    const response = await api.post('/users/admin/replenish-invite-credits', { userId, credits });
    return response.data;
  },

  // Admin: Top up user balance
  topUpBalance: async (userId: string, amount: number, description?: string) => {
    const response = await api.post('/users/admin/top-up-balance', { userId, amount, description });
    return response.data;
  },

  // Admin: Revoke unspent welcome credit
  revokeWelcomeCredit: async (userId: string, reason?: string) => {
    const response = await api.post('/users/admin/revoke-welcome-credit', { userId, reason });
    return response.data;
  },

  // Admin: Freeze / unfreeze wallet (tips, pledges, payouts)
  freezeWallet: async (userId: string, reason?: string) => {
    const response = await api.post('/users/admin/freeze-wallet', { userId, reason });
    return response.data;
  },

  unfreezeWallet: async (userId: string) => {
    const response = await api.post('/users/admin/unfreeze-wallet', { userId });
    return response.data;
  },

  holdPayout: async (userId: string, reason?: string) => {
    const response = await api.post('/users/admin/hold-payout', { userId, reason });
    return response.data;
  },

  releasePayoutHold: async (userId: string) => {
    const response = await api.post('/users/admin/release-payout-hold', { userId });
    return response.data;
  },

  // Admin: Top up user tunebytes
  topUpTunebytes: async (userId: string, amount: number, description?: string) => {
    const response = await api.post('/users/admin/top-up-tunebytes', { userId, amount, description });
    return response.data;
  },

  // Get user's tune library (all media they've bid on)
  getTuneLibrary: async () => {
    const response = await api.get('/users/me/tune-library');
    return response.data;
  },

  getSupportPerPlay: async (): Promise<SupportPerPlayReport> => {
    const response = await api.get<SupportPerPlayReport>('/users/me/support-per-play');
    return response.data;
  },

  previewTipRaise: async (targetPounds: number, mediaIds?: string[]) => {
    const response = await api.post('/users/me/tip-raise/preview', {
      targetPounds,
      ...(mediaIds && mediaIds.length > 0 ? { mediaIds } : {}),
    });
    return response.data;
  },

  confirmTipRaise: async (payload: {
    targetPounds: number;
    idempotencyKey: string;
    mediaIds?: string[];
  }) => {
    const response = await api.post('/users/me/tip-raise/confirm', payload);
    return response.data;
  },

  getHomeListenQueue: async () => {
    const response = await api.get('/users/me/home-queue');
    return response.data as {
      unheard: HomeListenQueueItem[];
      heard: HomeListenQueueItem[];
      counts: { unheard: number; heard: number; tipped: number };
    };
  },

  // Get authenticated user's personal playback queue
  getPlaybackQueue: async () => {
    const response = await api.get('/users/me/queue');
    return response.data as {
      queue: Array<{
        index: number;
        addedAt: string;
        sourceType: string;
        note?: string;
        mediaId: string;
        mediaUuid: string;
        slug?: string | null;
        title: string;
        artist: string;
        coverArt?: string;
        duration?: number;
        tags?: string[];
        contentForm?: string[];
        sources?: Record<string, string>;
      }>;
      total: number;
    };
  },

  addToPlaybackQueue: async (payload: {
    mediaId: string;
    sourceType?: string;
    note?: string;
    position?: 'start' | 'end';
  }) => {
    const response = await api.post('/users/me/queue', payload);
    return response.data;
  },

  reorderPlaybackQueue: async (mediaIds: string[]) => {
    const response = await api.post('/users/me/queue/reorder', { mediaIds });
    return response.data;
  },

  removeFromPlaybackQueue: async (mediaId: string) => {
    const response = await api.delete(`/users/me/queue/${mediaId}`);
    return response.data;
  },

  clearPlaybackQueue: async () => {
    const response = await api.delete('/users/me/queue');
    return response.data;
  },

  trackListeningHistory: async (payload: {
    mediaId: string;
    sessionId: string;
    sourceType?: 'user_queue' | 'library' | 'party' | 'search' | 'profile' | 'direct' | 'unknown';
    startedAt?: string;
    currentTime?: number;
    duration?: number;
    completed?: boolean;
    mediaTitle?: string;
    mediaArtist?: string;
    mediaCoverArt?: string;
    client?: 'web' | 'mobile' | 'ios';
  }) => {
    const response = await api.post('/users/me/listening-history/track', payload);
    return response.data;
  },

  trackListeningHistoryKeepalive: (payload: {
    mediaId: string;
    sessionId: string;
    sourceType?: 'user_queue' | 'library' | 'party' | 'search' | 'profile' | 'direct' | 'unknown';
    startedAt?: string;
    currentTime?: number;
    duration?: number;
    completed?: boolean;
    mediaTitle?: string;
    mediaArtist?: string;
    mediaCoverArt?: string;
    client?: 'web' | 'mobile' | 'ios';
  }) => {
    const token = authTokenGetter?.() ?? localStorage.getItem('token');
    if (!token) return;
    fetch(`${API_BASE_URL}/api/users/me/listening-history/track`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ...payload, client: payload.client || 'web' }),
    }).catch(() => {});
  },

  getListeningHistory: async (params?: {
    status?: 'in_progress' | 'partial' | 'completed';
    sourceType?: 'user_queue' | 'library' | 'party' | 'search' | 'profile' | 'direct' | 'unknown';
    page?: number;
    limit?: number;
    countedAsPlay?: boolean;
  }) => {
    const { countedAsPlay, ...rest } = params || {};
    const response = await api.get('/users/me/listening-history', {
      params: {
        ...rest,
        ...(countedAsPlay ? { countedAsPlay: 'true' } : {}),
      },
    });
    return response.data;
  },

  // Get another user's tune library by userId (for viewing their profile)
  getTuneLibraryByUserId: async (userId: string) => {
    const response = await api.get(`/users/${encodeURIComponent(userId)}/tune-library`);
    return response.data;
  },

  getSpotifyStatus: async () => {
    const response = await api.get('/users/me/spotify-status');
    return response.data as {
      connected: boolean;
      oauthAvailable?: boolean;
      publicImport?: boolean;
      request?: {
        id?: string;
        status: 'pending' | 'allowlisted' | 'rejected';
        spotifyAccount?: string | null;
        createdAt?: string | null;
        rejectedReason?: string | null;
      } | null;
    };
  },

  getSpotifyLikedTracks: async (limit = 50) => {
    const response = await api.get('/users/me/spotify-liked-tracks', {
      params: { limit }
    });
    return response.data as { source: 'spotify'; tracks: any[]; total: number };
  },

  previewSpotifyImport: async (limit = 50) => {
    const response = await api.get('/users/me/import/spotify/preview', { params: { limit } });
    return response.data;
  },

  startSpotifyImportPreview: async (limit = 50) => {
    const response = await api.post('/users/me/import/spotify/preview/start', { limit });
    return response.data as { jobId: string; status: string };
  },

  executeSpotifyImport: async (
    items: Array<{
      key: string;
      title?: string;
      selected?: boolean;
      mediaId?: string;
      amount: number;
      externalMedia?: Record<string, unknown>;
      skipIfInLibrary?: boolean;
      matchStatus?: string;
      useSuggestedMatch?: boolean;
      crossRefStatus?: string;
    }>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/spotify/execute', { items, defaultTip });
    return response.data as {
      success: boolean;
      tipped: number;
      skipped: number;
      failed: number;
      totalSpent: number;
      updatedBalance: number;
      items: Array<{ key: string; title: string; status: string; error?: string }>;
    };
  },

  startSpotifyImportExecute: async (
    items: Array<Record<string, unknown>>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/spotify/execute/start', { items, defaultTip });
    return response.data as { jobId: string; status: string };
  },

  getSoundCloudStatus: async () => {
    const response = await api.get('/users/me/soundcloud-status');
    return response.data as { connected: boolean };
  },

  getYouTubeStatus: async () => {
    const response = await api.get('/users/me/youtube-status');
    return response.data as { connected: boolean };
  },

  previewSoundCloudImport: async (limit = 50, crossRefMode: 'spotify_only' | 'full' | 'none' = 'spotify_only') => {
    const response = await api.get('/users/me/import/soundcloud/preview', {
      params: { limit, crossRefMode },
    });
    return response.data;
  },

  startSoundCloudImportPreview: async (
    limit = 50,
    crossRefMode: 'spotify_only' | 'full' | 'none' = 'spotify_only'
  ) => {
    const response = await api.post('/users/me/import/soundcloud/preview/start', {
      limit,
      crossRefMode,
    });
    return response.data as { jobId: string; status: string };
  },

  executeSoundCloudImport: async (
    items: Array<{
      key: string;
      title?: string;
      selected?: boolean;
      mediaId?: string;
      amount: number;
      externalMedia?: Record<string, unknown>;
      skipIfInLibrary?: boolean;
      matchStatus?: string;
      useSuggestedMatch?: boolean;
      crossRefStatus?: string;
    }>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/soundcloud/execute', { items, defaultTip });
    return response.data as {
      success: boolean;
      tipped: number;
      skipped: number;
      failed: number;
      totalSpent: number;
      updatedBalance: number;
      items: Array<{ key: string; title: string; status: string; error?: string }>;
    };
  },

  startSoundCloudImportExecute: async (
    items: Array<Record<string, unknown>>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/soundcloud/execute/start', { items, defaultTip });
    return response.data as { jobId: string; status: string };
  },

  listRekordboxPlaylists: async (libraryXmlFile: File) => {
    const formData = new FormData();
    formData.append('libraryXmlFile', libraryXmlFile);
    const response = await api.post('/users/me/import/rekordbox/playlists', formData);
    return response.data as {
      source: 'rekordbox';
      trackCount: number;
      playlistCount: number;
      playlists: Array<{
        name: string;
        fullPath: string;
        trackCount: number;
        missingFiles: number;
        localFiles: number;
      }>;
    };
  },

  startRekordboxImportPreview: async (
    libraryXmlFile: File,
    playlists: string[]
  ) => {
    const formData = new FormData();
    formData.append('libraryXmlFile', libraryXmlFile);
    formData.append('playlists', JSON.stringify(playlists));
    const response = await api.post('/users/me/import/rekordbox/preview/start', formData);
    return response.data as { jobId: string; status: string };
  },

  startRekordboxImportExecute: async (
    items: Array<Record<string, unknown>>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/rekordbox/execute/start', { items, defaultTip });
    return response.data as { jobId: string; status: string };
  },

  startRekordboxIngestPreview: async (
    libraryXmlFile: File,
    playlists: string[],
    options?: { minBitrate?: number; createUnmatched?: boolean; limit?: number; musicRoot?: string }
  ) => {
    const formData = new FormData();
    formData.append('libraryXmlFile', libraryXmlFile);
    formData.append('playlists', JSON.stringify(playlists));
    if (options?.minBitrate != null) formData.append('minBitrate', String(options.minBitrate));
    if (options?.createUnmatched === false) formData.append('createUnmatched', 'false');
    if (options?.limit) formData.append('limit', String(options.limit));
    if (options?.musicRoot) formData.append('musicRoot', options.musicRoot);
    const response = await api.post('/users/me/import/rekordbox/ingest/preview/start', formData);
    return response.data as { jobId: string; status: string };
  },

  startRekordboxIngestExecute: async (
    items: Array<{
      key: string;
      action: 'attach' | 'create' | 'skip';
      selected?: boolean;
      title?: string;
      artist?: string;
      filePath?: string | null;
      mediaId?: string | null;
      playlistName?: string | null;
    }>,
    options?: { createParties?: boolean; partyLocation?: string }
  ) => {
    const response = await api.post('/users/me/import/rekordbox/ingest/execute/start', {
      items,
      createParties: options?.createParties !== false,
      partyLocation: options?.partyLocation || 'Library Import',
    });
    return response.data as { jobId: string; status: string };
  },

  ingestRekordboxFile: async (
    item: Record<string, unknown>,
    audioFile: File,
    options?: { createParties?: boolean; partyLocation?: string }
  ) => {
    const formData = new FormData();
    formData.append('audioFile', audioFile);
    formData.append('item', JSON.stringify(item));
    formData.append('createParties', options?.createParties === false ? 'false' : 'true');
    if (options?.partyLocation) formData.append('partyLocation', options.partyLocation);
    const response = await api.post('/users/me/import/rekordbox/ingest/file', formData);
    return response.data as {
      key?: string;
      title?: string;
      status: string;
      mediaId?: string | null;
      uuid?: string | null;
      reason?: string;
      error?: string;
    };
  },

  requestSpotifyImport: async (spotifyAccount: string, note?: string) => {
    const response = await api.post('/users/me/import/spotify/request', { spotifyAccount, note });
    return response.data as {
      message: string;
      request: { id: string; status: string; spotifyAccount: string; createdAt?: string };
    };
  },

  startYouTubeImportPreview: async (playlistUrl: string | undefined, limit = 50, mode: 'playlist' | 'likes' = 'playlist') => {
    const response = await api.post('/users/me/import/youtube/preview/start', {
      playlistUrl,
      limit,
      mode,
    });
    return response.data as { jobId: string; status: string };
  },

  startYouTubeImportExecute: async (
    items: Array<Record<string, unknown>>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/youtube/execute/start', { items, defaultTip });
    return response.data as { jobId: string; status: string };
  },

  startDeezerImportPreview: async (url: string, limit = 50) => {
    const response = await api.post('/users/me/import/deezer/preview/start', { url, limit });
    return response.data as { jobId: string; status: string };
  },

  startDeezerImportExecute: async (
    items: Array<Record<string, unknown>>,
    defaultTip?: number
  ) => {
    const response = await api.post('/users/me/import/deezer/execute/start', { items, defaultTip });
    return response.data as { jobId: string; status: string };
  },

  rematchYouTubeImportItem: async (payload: {
    key: string;
    title: string;
    artist: string;
    duration?: number;
    coverArt?: string | null;
    originalTitle?: string | null;
    originalArtist?: string | null;
    album?: string | null;
    externalMedia?: Record<string, unknown>;
  }) => {
    const response = await api.post('/users/me/import/youtube/rematch', payload);
    return response.data as { item: Record<string, unknown>; stats?: { high?: number; medium?: number; none?: number } };
  },

  getSpotifyImportRequests: async (status?: string) => {
    const params = status ? { status } : {};
    const response = await api.get('/users/admin/spotify-import-requests', { params });
    return response.data as { requests: any[]; count: number };
  },

  allowlistSpotifyImportRequest: async (requestId: string) => {
    const response = await api.patch(`/users/admin/spotify-import-requests/${requestId}/allowlist`);
    return response.data;
  },

  rejectSpotifyImportRequest: async (requestId: string, reason?: string) => {
    const response = await api.patch(`/users/admin/spotify-import-requests/${requestId}/reject`, { reason });
    return response.data;
  },

  getImportJob: async (jobId: string) => {
    const response = await api.get(`/users/me/import/jobs/${jobId}`);
    return response.data as ImportJobStatus;
  },

  /**
   * Poll an async import job until complete/error.
   * Calls onProgress on each poll tick.
   */
  waitForImportJob: async <T = any>(
    jobId: string,
    onProgress?: (job: ImportJobStatus) => void,
    options?: { intervalMs?: number; timeoutMs?: number }
  ): Promise<T> => {
    const intervalMs = options?.intervalMs ?? 500;
    const timeoutMs = options?.timeoutMs ?? 10 * 60 * 1000;
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
      const job = await userAPI.getImportJob(jobId);
      onProgress?.(job);
      if (job.status === 'complete') {
        return job.result as T;
      }
      if (job.status === 'error') {
        const err = new Error(job.error || 'Import job failed') as Error & {
          code?: string | null;
          details?: unknown;
          response?: { data: { error?: string; code?: string | null; details?: unknown } };
        };
        err.code = job.errorCode;
        err.details = job.details;
        err.response = {
          data: {
            error: job.error || 'Import job failed',
            code: job.errorCode,
            details: job.details,
          },
        };
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    throw new Error('Import job timed out — please try again with fewer tracks');
  },

  getTuneBytesHistory: async (userId: string, params?: { limit?: number; offset?: number }) => {
    const response = await api.get(`/users/${encodeURIComponent(userId)}/tunebytes/history`, {
      params: { limit: params?.limit ?? 30, offset: params?.offset ?? 0 },
    });
    return response.data;
  },

  getChampionPodiumEvents: async (params?: { limit?: number; offset?: number }) => {
    const response = await api.get('/users/me/champion-podium', {
      params: { limit: params?.limit ?? 30, offset: params?.offset ?? 0 },
    });
    return response.data;
  },

  // Get user's tip history (all individual bids/tips)
  getTipHistory: async (params?: {
    partyId?: string;
    mediaId?: string;
    status?: 'active' | 'vetoed' | 'refunded';
    startDate?: string;
    endDate?: string;
    bidScope?: 'party' | 'global';
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/users/me/tip-history', { params });
    return response.data;
  },

  // Get user's wallet transaction history
  getWalletHistory: async (params?: {
    type?: 'topup' | 'refund' | 'adjustment' | 'beta_credit' | 'beta_credit_revoke' | 'gift';
    status?: 'pending' | 'completed' | 'failed' | 'refunded';
    paymentMethod?: 'stripe' | 'manual' | 'beta' | 'gift';
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/users/me/wallet-history', { params });
    return response.data;
  },

  // Get creator stats (for creators/admins)
  getCreatorStats: async () => {
    const response = await api.get('/users/me/creator-stats');
    return response.data;
  },

  // Get user's owned media (media where user is mediaOwner)
  getMyMedia: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/users/me/my-media', { params });
    return response.data;
  },

  getCollectiveMemberships: async () => {
    const response = await api.get('/users/me/collective-memberships');
    return response.data;
  },

  getLabelAffiliations: async () => {
    const response = await api.get('/users/me/labels');
    return response.data;
  },

  // Admin: Get vetoed bids
  getVetoedBids: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: 'vetoedAt' | 'createdAt' | 'amount';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/users/admin/bids/vetoed', { params });
    return response.data;
  },

  // Admin: Get all vetoes (global, party, and bid vetoes)
  getAllVetoes: async (params?: {
    page?: number;
    limit?: number;
    type?: 'all' | 'global' | 'party' | 'bid';
    sortBy?: 'vetoedAt';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get('/users/admin/vetoes', { params });
    return response.data;
  },

  // Admin: Get all bids with filtering
  getAllBids: async (params?: {
    page?: number;
    limit?: number;
    sortBy?: 'createdAt' | 'amount' | 'vetoedAt' | 'username' | 'mediaTitle' | 'partyName';
    sortOrder?: 'asc' | 'desc';
    status?: 'active' | 'vetoed' | 'refunded';
    userId?: string;
    partyId?: string;
    mediaId?: string;
    search?: string;
    bidScope?: 'party' | 'global';
    dateFrom?: string;
    dateTo?: string;
  }) => {
    const response = await api.get('/users/admin/bids', { params });
    return response.data;
  },

  // Admin: Veto a single bid
  vetoBid: async (bidId: string, reason?: string) => {
    const response = await api.post(`/users/admin/bids/${bidId}/veto`, { reason });
    return response.data;
  },

  // Admin: Change an active tip amount. Keeps the bid, place, and original ledger tip.
  adjustBidAmount: async (bidId: string, amountPence: number, reason: string) => {
    const response = await api.post(`/users/admin/bids/${bidId}/amount`, { amountPence, reason });
    return response.data;
  },

  // Admin: List tip refund requests
  getRefundRequests: async (params?: {
    status?: 'pending' | 'approved' | 'rejected' | '';
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/users/admin/refunds', { params });
    return response.data;
  },

  // Admin: Approve or reject a tip refund request
  processRefundRequest: async (
    requestId: string,
    status: 'approved' | 'rejected',
    rejectionReason?: string
  ) => {
    const response = await api.post(`/users/admin/refunds/${requestId}/process`, {
      status,
      rejectionReason,
    });
    return response.data;
  },

  // Search users by username or email
  searchUsers: async (params?: {
    search?: string;
    limit?: number;
  }) => {
    const response = await api.get('/users/search', { params });
    return response.data;
  },
};

export const labelAPI = {
  // Get all labels (public)
  getLabels: async (params?: {
    page?: number;
    limit?: number;
    genre?: string;
    sortBy?: 'globalLabelAggregate' | 'totalBidAmount' | 'artistCount' | 'name';
    sortOrder?: 'asc' | 'desc';
    search?: string;
  }) => {
    const response = await api.get('/labels', { params });
    return response.data;
  },

  // Get label by slug (public)
  getLabelBySlug: async (slug: string, refresh?: boolean) => {
    const params = refresh ? { refresh: true } : {};
    const response = await api.get(`/labels/${slug}`, { params });
    return response.data;
  },

  // Get label's artists (public)
  getLabelArtists: async (slug: string) => {
    const response = await api.get(`/labels/${slug}/artists`);
    return response.data;
  },

  // Get label's media (public)
  getLabelMedia: async (slug: string, params?: {
    page?: number;
    limit?: number;
    sortBy?: 'releaseDate' | 'globalMediaAggregate' | 'totalBidAmount';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get(`/labels/${slug}/media`, { params });
    return response.data;
  },

  // Get label team roster (owners/admins/members)
  getTeam: async (slug: string) => {
    const response = await api.get(`/labels/${slug}/team`);
    return response.data;
  },

  // Invite admin to label (owners only)
  inviteAdmin: async (slug: string, data: { userId?: string; email?: string }) => {
    const response = await api.post(`/labels/${slug}/invite-admin`, data);
    return response.data;
  },

  // Invite artist to label (owners and admins)
  inviteArtist: async (slug: string, data: { userId?: string; email?: string; role?: 'artist' | 'producer' | 'manager' | 'staff' }) => {
    const response = await api.post(`/labels/${slug}/invite-artist`, data);
    return response.data;
  },

  // Accept label invitation (admin or artist)
  acceptInvite: async (slug: string, inviteType: 'admin' | 'artist') => {
    const response = await api.post(`/labels/${slug}/accept-invite`, { inviteType });
    return response.data;
  },

  // Decline label invitation (admin or artist)
  declineInvite: async (slug: string, inviteType: 'admin' | 'artist') => {
    const response = await api.post(`/labels/${slug}/decline-invite`, { inviteType });
    return response.data;
  },

  // Create label (authenticated)
  createLabel: async (labelData: FormData | {
    name: string;
    description?: string;
    email: string;
    website?: string;
    genres?: string[];
    foundedYear?: number;
  }) => {
    // Handle both FormData (with file upload) and plain object
    const response = labelData instanceof FormData
      ? await api.post('/labels', labelData, {
          headers: {
            'Content-Type': 'multipart/form-data'
          }
        })
      : await api.post('/labels', labelData);
    return response.data;
  },

  // Update label (authenticated, admin only)
  updateLabel: async (labelId: string, updates: {
    name?: string;
    description?: string;
    email?: string;
    website?: string;
    genres?: string[];
    foundedYear?: number;
    profilePicture?: string;
    coverImage?: string;
    location?: {
      city?: string;
      country?: string;
      coordinates?: {
        lat: number;
        lng: number;
      };
    };
    socialMedia?: {
      instagram?: string;
      facebook?: string;
      soundcloud?: string;
      spotify?: string;
      youtube?: string;
      tiktok?: string;
    };
  }) => {
    const response = await api.put(`/labels/${labelId}`, updates);
    return response.data;
  },

  // Add admin to label (authenticated, owner only)
  addAdmin: async (labelId: string, userId: string, role: 'admin') => {
    const response = await api.post(`/labels/${labelId}/admins`, { userId, role });
    return response.data;
  },

  // Remove admin from label (authenticated, owner only, or self-removal)
  removeAdmin: async (slug: string, userId: string) => {
    const response = await api.delete(`/labels/${slug}/admins/${userId}`);
    return response.data;
  },

  // Remove artist from label (authenticated, admin/owner only, or self-removal)
  removeArtist: async (slug: string, userId: string) => {
    const response = await api.delete(`/labels/${slug}/artists/${userId}`);
    return response.data;
  },

  // Change admin role (authenticated, owner only)
  changeAdminRole: async (slug: string, userId: string, role: 'owner' | 'admin') => {
    const response = await api.patch(`/labels/${slug}/admins/${userId}/role`, { role });
    return response.data;
  },

  // Admin: Verify label
  verifyLabel: async (labelId: string) => {
    const response = await api.post(`/labels/${labelId}/verify`);
    return response.data;
  },

  // Admin: Get all labels
  getAllLabels: async (params?: {
    verificationStatus?: string;
    genre?: string;
    search?: string;
    sortBy?: 'name' | 'verificationStatus' | 'globalLabelAggregate' | 'totalBidAmount' | 'artistCount' | 'releaseCount' | 'createdAt' | 'lastBidAt';
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/labels/admin/all', { params });
    return response.data;
  },

  // Admin: Recalculate label stats
  recalculateStats: async (labelId?: string) => {
    const response = await api.post('/labels/admin/recalculate-stats', { labelId });
    return response.data;
  },

  // Upload label profile picture (authenticated, label admin/owner only)
  uploadProfilePicture: async (labelId: string, file: File) => {
    const formData = new FormData();
    formData.append('profilePicture', file);
    const response = await api.put(`/labels/${labelId}/profile-picture`, formData);
    return response.data;
  },
};

export const collectiveAPI = {
  // Get all collectives (public)
  getCollectives: async (params?: {
    page?: number;
    limit?: number;
    genre?: string;
    type?: 'band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other';
    placeId?: string;
    sortBy?: 'globalCollectiveAggregate' | 'totalBidAmount' | 'rankingAggregate' | 'tuneBytes' | 'memberCount' | 'name';
    sortOrder?: 'asc' | 'desc';
    search?: string;
  }) => {
    const response = await api.get('/collectives', { params });
    return response.data;
  },

  // Get collective by slug (public)
  getCollectiveBySlug: async (slug: string, refresh?: boolean) => {
    const params = refresh ? { refresh: true } : {};
    const response = await api.get(`/collectives/${slug}`, { params });
    return response.data;
  },

  // Get collective's members (public)
  getCollectiveMembers: async (slug: string) => {
    const response = await api.get(`/collectives/${slug}/members`);
    return response.data;
  },

  // Get collective team roster (founders/admins/members)
  getTeam: async (slug: string) => {
    const response = await api.get(`/collectives/${slug}/team`);
    return response.data;
  },

  // Invite admin to collective (founders only)
  inviteAdmin: async (slug: string, data: { userId?: string; email?: string }) => {
    const response = await api.post(`/collectives/${slug}/invite-admin`, data);
    return response.data;
  },

  // Invite member to collective (founders and admins). They join after they accept.
  inviteMember: async (slug: string, data: { userId?: string; email?: string; role?: 'member' | 'admin'; instrument?: string }) => {
    const response = await api.post(`/collectives/${slug}/invite-member`, data);
    return response.data;
  },

  getMyInvites: async () => {
    const response = await api.get('/collectives/me/invites');
    return response.data;
  },

  acceptInvite: async (slug: string) => {
    const response = await api.post(`/collectives/${slug}/accept-invite`);
    return response.data;
  },

  declineInvite: async (slug: string) => {
    const response = await api.post(`/collectives/${slug}/decline-invite`);
    return response.data;
  },

  cancelInvite: async (slug: string, userId: string) => {
    const response = await api.delete(`/collectives/${slug}/invites/${userId}`);
    return response.data;
  },

  // Remove member from collective (authenticated, founder/admin only, or self-removal)
  removeMember: async (slug: string, userId: string) => {
    const response = await api.delete(`/collectives/${slug}/members/${userId}`);
    return response.data;
  },

  // Change member role (founders and platform admins: any role; collective admins: admin or member)
  changeMemberRole: async (slug: string, userId: string, role: 'founder' | 'admin' | 'member') => {
    const response = await api.patch(`/collectives/${slug}/members/${userId}/role`, { role });
    return response.data;
  },

  // Get collective's media (public)
  getCollectiveMedia: async (slug: string, params?: {
    page?: number;
    limit?: number;
    sortBy?: 'releaseDate' | 'globalMediaAggregate' | 'totalBidAmount';
    sortOrder?: 'asc' | 'desc';
  }) => {
    const response = await api.get(`/collectives/${slug}/media`, { params });
    return response.data;
  },

  // Create collective (authenticated)
  createCollective: async (collectiveData: FormData | {
    name: string;
    description?: string;
    email: string;
    website?: string;
    genres?: string[];
    foundedAt?: string | null;
    foundedYear?: number;
    type?: ('band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other') | ('band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other')[];
    venueKind?: string; // deprecated
  }) => {
    // Handle both FormData (with file upload) and plain object
    const response = collectiveData instanceof FormData
      ? await api.post('/collectives', collectiveData, {
          headers: {
            'Content-Type': 'multipart/form-data'
          }
        })
      : await api.post('/collectives', collectiveData);
    return response.data;
  },

  // Update collective (authenticated, admin/founder only)
  updateCollective: async (collectiveId: string, updates: {
    name?: string;
    description?: string;
    email?: string;
    website?: string;
    genres?: string[];
    foundedAt?: string | null;
    foundedYear?: number;
    type?: ('band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other') | ('band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other')[];
    venueKind?: string; // deprecated
    location?: Record<string, unknown> | null;
    profilePicture?: string;
    coverImage?: string;
    socialMedia?: {
      instagram?: string;
      facebook?: string;
      soundcloud?: string;
      spotify?: string;
      youtube?: string;
      twitter?: string;
      tiktok?: string;
    };
  }) => {
    const response = await api.put(`/collectives/${collectiveId}`, updates);
    return response.data;
  },

  // Delete collective (authenticated, founder or platform admin)
  deleteCollective: async (collectiveId: string) => {
    const response = await api.delete(`/collectives/${collectiveId}`);
    return response.data;
  },


  // Upload collective profile picture (authenticated, collective admin/founder only)
  uploadProfilePicture: async (collectiveId: string, file: File) => {
    const formData = new FormData();
    formData.append('profilePicture', file);
    const response = await api.put(`/collectives/${collectiveId}/profile-picture`, formData);
    return response.data;
  },

  // Get all collectives (admin only)
  getAllCollectives: async (params?: {
    verificationStatus?: string;
    genre?: string;
    type?: 'band' | 'collective' | 'production_company' | 'promoter' | 'radio' | 'studio' | 'record_store' | 'venue' | 'bar' | 'club' | 'cafe' | 'restaurant' | 'hostel' | 'festival' | 'other';
    search?: string;
    sortBy?: 'name' | 'verificationStatus' | 'globalCollectiveAggregate' | 'totalBidAmount' | 'memberCount' | 'releaseCount' | 'createdAt' | 'lastBidAt';
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/collectives/admin/all', { params });
    return response.data;
  },

  // Verify collective (admin only)
  verifyCollective: async (collectiveId: string) => {
    const response = await api.post(`/collectives/${collectiveId}/verify`);
    return response.data;
  },
};

export const claimAPI = {
  submitClaim: async (formData: FormData) => {
    const response = await api.post('/claims/submit', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },
  
  getMyClaims: async () => {
    const response = await api.get('/claims/my-claims');
    return response.data;
  },
  
  // Admin only
  getAllClaims: async (status?: string) => {
    const params = status ? { status } : {};
    const response = await api.get('/claims/all', { params });
    return response.data;
  },

  // Admin only
  getClaimsForMedia: async (mediaId: string) => {
    const response = await api.get(`/claims/media/${mediaId}`);
    return response.data;
  },
  
  // Admin only
  reviewClaim: async (claimId: string, status: 'approved' | 'rejected', reviewNotes?: string) => {
    const response = await api.patch(`/claims/${claimId}/review`, { status, reviewNotes });
    return response.data as {
      message: string;
      claim: any;
      escrowTransfer?: {
        count: number;
        totalAmount: number;
        totalAmountPounds: number;
      };
      takedown?: {
        refundedBidsCount: number;
        refundedUsersCount: number;
        refundedAmount: number;
      };
    };
  },
};

export const creatorAPI = {
  // Submit creator application
  apply: async (formData: FormData) => {
    const response = await api.post('/creator/apply', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },
  
  // Get creator status
  getStatus: async () => {
    const response = await api.get('/creator/status');
    return response.data;
  },
  
  // Update creator profile
  updateProfile: async (profileData: any) => {
    const response = await api.patch('/creator/profile', profileData);
    return response.data;
  },

  // Admin: update another user's creator profile
  adminUpdateProfile: async (userId: string, profileData: any) => {
    const response = await api.patch(`/creator/admin/users/${encodeURIComponent(userId)}/profile`, profileData);
    return response.data;
  },
  
  // Admin only: Get all applications
  getAllApplications: async (status?: string) => {
    const params = status ? { status } : {};
    const response = await api.get('/creator/applications', { params });
    return response.data;
  },
  
  // Admin only: Review application
  reviewApplication: async (userId: string, status: 'verified' | 'rejected', reviewNotes?: string) => {
    const response = await api.patch(`/creator/applications/${userId}/review`, { status, reviewNotes });
    return response.data;
  },
};

// Report API
export const reportAPI = {
  // Report a media item
  reportMedia: async (mediaId: string, reportData: { category: string; description: string; contactEmail?: string }) => {
    const response = await api.post(`/reports/media/${mediaId}/report`, reportData);
    return response.data;
  },

  // Report a user
  reportUser: async (userId: string, reportData: { category: string; description: string; contactEmail?: string }) => {
    const response = await api.post(`/reports/users/${userId}/report`, reportData);
    return response.data;
  },

  // Report a label
  reportLabel: async (labelId: string, reportData: { category: string; description: string; contactEmail?: string }) => {
    const response = await api.post(`/reports/labels/${labelId}/report`, reportData);
    return response.data;
  },

  // Report a collective
  reportCollective: async (collectiveId: string, reportData: { category: string; description: string; contactEmail?: string }) => {
    const response = await api.post(`/reports/collectives/${collectiveId}/report`, reportData);
    return response.data;
  },

  // Get all reports (admin only)
  getReports: async (status?: string, category?: string, reportType?: string, limit?: number, skip?: number) => {
    const params: any = {};
    if (status) params.status = status;
    if (category) params.category = category;
    if (reportType) params.reportType = reportType;
    if (limit) params.limit = limit;
    if (skip) params.skip = skip;
    const response = await api.get('/reports/admin/reports', { params });
    return response.data;
  },

  // Update report status (admin only)
  updateReport: async (reportId: string, updateData: { status?: string; adminNotes?: string }) => {
    const response = await api.patch(`/reports/admin/reports/${reportId}`, updateData);
    return response.data;
  },
};

export const emailAPI = {
  confirmVerification: async (token: string) => {
    const response = await api.post('/email/verify/confirm', { token });
    return response.data;
  },

  resendVerification: async () => {
    const response = await api.post('/email/verify/send');
    return response.data;
  },

  sendInvite: async (emails: string[]) => {
    const response = await api.post('/email/invite', { emails });
    return response.data;
  },

  registerFundingInterest: async (payload: {
    name: string;
    email: string;
    note?: string;
    acknowledged: boolean;
  }) => {
    const response = await api.post('/email/funding-interest', payload);
    return response.data;
  },
};

// TuneBytes API functions
// Notification API
export const notificationAPI = {
  // Get user's notifications
  getNotifications: async (page: number = 1, limit: number = 20, unreadOnly: boolean = false) => {
    const response = await api.get('/notifications', {
      params: { page, limit, unreadOnly }
    });
    return response.data;
  },

  // Get unread count
  getUnreadCount: async () => {
    const response = await api.get('/notifications/unread-count');
    return response.data;
  },

  // Mark notification as read
  markAsRead: async (notificationId: string) => {
    const response = await api.put(`/notifications/${notificationId}/read`);
    return response.data;
  },

  // Mark all notifications as read
  markAllAsRead: async () => {
    const response = await api.put('/notifications/read-all');
    return response.data;
  },

  // Delete notification
  deleteNotification: async (notificationId: string) => {
    const response = await api.delete(`/notifications/${notificationId}`);
    return response.data;
  },

  // Admin: Send notification to user(s)
  sendNotification: async (userIds: string[], title: string, message: string, link?: string, linkText?: string, type: string = 'admin_announcement') => {
    const response = await api.post('/notifications/admin/send', {
      userIds,
      title,
      message,
      link,
      linkText,
      type
    });
    return response.data;
  },

  // Admin: Broadcast notification to all users
  broadcastNotification: async (title: string, message: string, link?: string, linkText?: string, type: string = 'admin_announcement') => {
    const response = await api.post('/notifications/admin/broadcast', {
      title,
      message,
      link,
      linkText,
      type
    });
    return response.data;
  },
};

export const tuneBytesAPI = {
  // Get user's TuneBytes statistics
  getStats: async (userId: string) => {
    const response = await api.get(`/users/${userId}/tunebytes`);
    return response.data;
  },

  // Get user's TuneBytes transaction history
  getHistory: async (userId: string, limit = 50, offset = 0) => {
    const response = await api.get(`/users/${userId}/tunebytes/history`, {
      params: { limit, offset }
    });
    return response.data;
  },

  // Recalculate TuneBytes for a media item (admin only)
  recalculate: async (userId: string, mediaId: string) => {
    const response = await api.post(`/users/${userId}/tunebytes/recalculate`, {
      mediaId
    });
    return response.data;
  },
};

export const artistEscrowAPI = {
  // Get artist escrow balance and history
  getInfo: async () => {
    const response = await api.get('/artist-escrow/info');
    return response.data;
  },

  savePerkFund: async (perkFundTipPercent: number) => {
    const response = await api.patch('/artist-escrow/perk-fund', { perkFundTipPercent });
    return response.data;
  },

  payoutQuote: async (currency: string) => {
    const response = await api.get<{
      balancePence: number;
      currency: string;
      amountMajor: number | null;
      gbpPerUnit?: number;
      rateAsOf?: string | null;
      rateSource?: string;
    }>('/artist-escrow/payout-quote', { params: { currency } });
    return response.data;
  },

  // Match unknown artist allocations to current user
  match: async (artistName: string, youtubeChannelId?: string, externalIds?: Record<string, string>) => {
    const response = await api.post('/artist-escrow/match', {
      artistName,
      youtubeChannelId,
      externalIds
    });
    return response.data;
  },

  // Request payout (manual processing for MVP)
  requestPayout: async (amount?: number, payoutMethod?: string, payoutDetails?: Record<string, any>) => {
    const response = await api.post('/artist-escrow/request-payout', {
      amount,
      payoutMethod,
      payoutDetails
    });
    return response.data;
  },

  // Get escrow statistics
  getStats: async () => {
    const response = await api.get('/artist-escrow/stats');
    return response.data;
  },

  // Admin: Get all payout requests (with optional status filter)
  getPayouts: async (status?: 'pending' | 'processing' | 'completed' | 'rejected' | 'all') => {
    const params = status ? { status } : {};
    const response = await api.get('/artist-escrow/admin/payouts', { params });
    return response.data;
  },

  // Admin: Process a payout (complete or reject)
  processPayout: async (requestId: string, status: 'completed' | 'rejected', payoutMethod?: string, payoutDetails?: Record<string, any>, notes?: string) => {
    const response = await api.post('/artist-escrow/admin/process-payout', {
      requestId,
      status,
      payoutMethod,
      payoutDetails,
      notes
    });
    return response.data;
  },
};

export const ledgerAPI = {
  // Get ledger statistics for dashboard
  getStats: async () => {
    const response = await api.get('/ledger/stats');
    return response.data;
  },

  // Get ledger entries with filtering and pagination
  getEntries: async (params?: {
    transactionType?: 'TIP' | 'REFUND' | 'TOP_UP' | 'PAY_OUT' | 'ADJUSTMENT';
    userId?: string;
    mediaId?: string;
    startDate?: string;
    endDate?: string;
    minAmount?: number;
    maxAmount?: number;
    sortBy?: string;
    sortDirection?: 'asc' | 'desc';
    page?: number;
    limit?: number;
    search?: string;
  }) => {
    const response = await api.get('/ledger/entries', { params });
    return response.data;
  },

  // Get single ledger entry details
  getEntry: async (entryId: string) => {
    const response = await api.get(`/ledger/entry/${entryId}`);
    return response.data;
  },

  // Get user's ledger history
  getUserLedger: async (userId: string, limit = 100) => {
    const response = await api.get(`/ledger/user/${userId}`, {
      params: { limit }
    });
    return response.data;
  },

  // Get media's ledger history
  getMediaLedger: async (mediaId: string, limit = 100) => {
    const response = await api.get(`/ledger/media/${mediaId}`, {
      params: { limit }
    });
    return response.data;
  },

  // Verify ledger integrity
  verifyIntegrity: async (limit = 1000) => {
    const response = await api.post('/ledger/verify', { limit });
    return response.data;
  },

  // Search ledger entries
  search: async (query: string, type: 'all' | 'uuid' | 'sequence' | 'hash' | 'user' | 'media' = 'all') => {
    const response = await api.get('/ledger/search', {
      params: { q: query, type }
    });
    return response.data;
  },

  // Reconcile user balance or media aggregate with ledger
  reconcile: async (params: { userId?: string; mediaId?: string }) => {
    const response = await api.get('/ledger/reconciliation', { params });
    return response.data;
  },

  // Admin: Get all payout requests (with optional status filter)
  getPayouts: async (status?: 'pending' | 'processing' | 'completed' | 'rejected' | 'all') => {
    const params = status ? { status } : {};
    const response = await api.get('/artist-escrow/admin/payouts', { params });
    return response.data;
  },

  // Admin: Process a payout (complete or reject)
  processPayout: async (requestId: string, status: 'completed' | 'rejected', payoutMethod?: string, payoutDetails?: Record<string, any>, notes?: string) => {
    const response = await api.post('/artist-escrow/admin/process-payout', {
      requestId,
      status,
      payoutMethod,
      payoutDetails,
      notes
    });
    return response.data;
  },

  // Admin: Get unclaimed allocations
  getUnclaimed: async () => {
    const response = await api.get('/artist-escrow/admin/unclaimed');
    return response.data;
  },
};

export const conversationAPI = {
  list: async (params?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
    mine?: boolean;
  }) => {
    const response = await api.get('/conversations', {
      params: {
        ...params,
        mine: params?.mine ? 'true' : undefined,
      },
    });
    return response.data as {
      conversations: any[];
      total: number;
      page: number;
      totalPages: number;
    };
  },

  get: async (id: string) => {
    const response = await api.get(`/conversations/${id}`);
    return response.data as { conversation: any };
  },

  create: async (payload: {
    title: string;
    description?: string;
    topic?: string;
    goalAmount: number;
    minimumPledge?: number;
    requireAcceptance?: boolean;
    privacy?: 'public' | 'private';
    participants: Array<{
      kind?: 'person' | 'podcast';
      role?: 'participant' | 'moderator' | 'host';
      displayName?: string;
      userId?: string;
      mediaId?: string;
    }>;
  }) => {
    const response = await api.post('/conversations', payload);
    return response.data as { conversation: any };
  },

  pledge: async (id: string, amount: number, message?: string) => {
    const response = await api.post(`/conversations/${id}/pledge`, { amount, message });
    return response.data as { conversation: any; userBalance: number };
  },

  withdrawPledge: async (id: string) => {
    const response = await api.post(`/conversations/${id}/withdraw-pledge`);
    return response.data as { conversation: any; refunded: number; userBalance: number };
  },

  respond: async (id: string, responseValue: 'accepted' | 'declined') => {
    const response = await api.post(`/conversations/${id}/respond`, { response: responseValue });
    return response.data as { conversation: any };
  },

  schedule: async (id: string, payload: { scheduledAt?: string; livestreamUrl?: string }) => {
    const response = await api.post(`/conversations/${id}/schedule`, payload);
    return response.data as { conversation: any };
  },

  complete: async (id: string, payload?: { recordingUrl?: string; resultingMediaId?: string }) => {
    const response = await api.post(`/conversations/${id}/complete`, payload || {});
    return response.data as { conversation: any };
  },

  cancel: async (id: string, reason?: string) => {
    const response = await api.post(`/conversations/${id}/cancel`, { reason });
    return response.data as { conversation: any };
  },

  suggestTopic: async (id: string, text: string) => {
    const response = await api.post(`/conversations/${id}/topics`, { text });
    return response.data as { conversation: any };
  },

  voteTopic: async (id: string, topicId: string) => {
    const response = await api.post(`/conversations/${id}/topics/${topicId}/vote`);
    return response.data as { conversation: any };
  },
};

export const booksAPI = {
  searchOpenLibrary: async (q: string, limit = 20) => {
    const response = await api.get('/books/discovery/open-library/search', { params: { q, limit } });
    return response.data as { books: any[]; count: number; query: string };
  },
  searchGoogleBooks: async (q: string, limit = 20) => {
    const response = await api.get('/books/discovery/google-books/search', { params: { q, limit } });
    return response.data as { books: any[]; count: number; disabled?: boolean; message?: string };
  },
  discoveryStatus: async () => {
    const response = await api.get('/books/discovery/status');
    return response.data as { openLibrary: boolean; googleBooks: boolean };
  },
  importBook: async (payload: Record<string, unknown>) => {
    const response = await api.post('/books/import', payload);
    return response.data as { created: boolean; match: string; book: any };
  },
  searchCatalog: async (q: string, params?: { limit?: number; offset?: number }) => {
    const response = await api.get('/books/search', { params: { q, ...params } });
    return response.data as { books: any[]; total: number; hasMore: boolean; query: string };
  },
  getChart: async (params?: {
    limit?: number;
    timePeriod?: string;
    sortBy?: string;
    locationPlaceId?: string;
    locationScope?: string;
    tag?: string;
    listen?: string;
  }) => {
    const response = await api.get('/books/chart', { params });
    return response.data as {
      books: any[];
      count: number;
      timePeriod?: string;
      locationPlaceId?: string | null;
      locationScope?: string;
      topLocations?: Array<{
        placeId?: string;
        label?: string;
        country?: string;
        countryCode?: string;
        display?: string;
        kind?: string;
        featureType?: string;
        total?: number;
        count?: number;
      }>;
    };
  },
  getBook: async (bookId: string) => {
    const response = await api.get(`/books/${bookId}`);
    return response.data as { book: any };
  },
  boost: async (bookId: string, amount: number, currentLocation?: unknown) => {
    const response = await api.post(`/books/${bookId}/boost`, { amount, currentLocation });
    return response.data as { book: any; updatedBalance: number; message: string };
  },
};

export const rightsAPI = {
  getMeta: async () => {
    const response = await api.get('/rights/admin/meta');
    return response.data as {
      statuses: string[];
      roles: string[];
      sources: string[];
      templates: string[];
      replyTo: string;
    };
  },
  getQueues: async () => {
    const response = await api.get('/rights/admin/queues');
    return response.data as {
      counts: {
        limbo: number;
        followUps: number;
        open: number;
        inbound: number;
        stalled: number;
        all: number;
      };
      mediaStatuses: {
        pending: number;
        permitted: number;
        cleared: number;
        disputed: number;
      };
      outreach: {
        total: number;
        outbound: number;
        inbound: number;
        notes: number;
        byChannel: Record<string, number>;
        lastAt: string | null;
      };
    };
  },
  getCatalogue: async (params?: {
    rightsStatus?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/rights/admin/catalogue', { params });
    return response.data as { media: any[]; total: number; page: number; limit: number };
  },
  getLimbo: async (params?: { page?: number; limit?: number; uncontacted?: boolean; search?: string }) => {
    const response = await api.get('/rights/admin/limbo', { params });
    return response.data as { media: any[]; total: number; page: number; limit: number };
  },
  getCases: async (params?: {
    queue?: string;
    status?: string;
    source?: string;
    search?: string;
    page?: number;
    limit?: number;
    mediaId?: string;
  }) => {
    const response = await api.get('/rights/admin/cases', { params });
    return response.data as { cases: any[]; total: number; page: number; limit: number };
  },
  getCase: async (id: string) => {
    const response = await api.get(`/rights/admin/cases/${id}`);
    return response.data as { case: any };
  },
  createCase: async (body: {
    mediaId: string;
    party: {
      displayName: string;
      role?: string;
      userId?: string | null;
      labelId?: string | null;
      collectiveId?: string | null;
      contacts?: Array<{
        type: string;
        value: string;
        notes?: string;
        source?: string;
        confidence?: string;
      }>;
    };
    source?: string;
    notes?: string;
  }) => {
    const response = await api.post('/rights/admin/cases', body);
    return response.data as { case: any; created: boolean };
  },
  updateCase: async (id: string, body: Record<string, unknown>) => {
    const response = await api.patch(`/rights/admin/cases/${id}`, body);
    return response.data as { case: any };
  },
  sendOutreach: async (id: string, body: Record<string, unknown>) => {
    const response = await api.post(`/rights/admin/cases/${id}/outreach`, body);
    return response.data as { case: any };
  },
  previewOutreach: async (id: string, body: {
    template?: string;
    customMessage?: string;
    format?: 'email' | 'instagram' | 'link';
  }) => {
    const response = await api.post(`/rights/admin/cases/${id}/preview`, body);
    return response.data as {
      template: string;
      subject: string;
      text: string;
      tuneUrl?: string;
      registerUrl?: string;
      format?: string;
      instagramHandle?: string | null;
    };
  },
  searchContacts: async (params: { name?: string; role?: string; mediaId?: string }) => {
    const response = await api.get('/rights/admin/contacts', { params });
    return response.data as { candidates: RightsContactCandidate[] };
  },
  listArtists: async (params?: {
    filter?: string;
    search?: string;
    sort?: string;
    staleDays?: number;
    page?: number;
    limit?: number;
  }) => {
    const response = await api.get('/rights/admin/artists', { params });
    return response.data as {
      artists: CatalogArtist[];
      total: number;
      page: number;
      limit: number;
      filter: string;
      sort: string;
      staleDays: number;
      counts: Record<string, number>;
    };
  },
  getArtist: async (partyKey: string) => {
    const response = await api.get('/rights/admin/artists/detail', { params: { partyKey } });
    return response.data as { artist: CatalogArtist };
  },
  previewArtistOutreach: async (body: {
    partyKey: string;
    template?: string;
    customMessage?: string;
    format?: 'email' | 'instagram' | 'link';
  }) => {
    const response = await api.post('/rights/admin/artists/preview', body);
    return response.data as {
      template: string;
      subject: string;
      text: string;
      tuneUrl?: string;
      registerUrl?: string;
      format?: string;
      instagramHandle?: string | null;
      email?: string | null;
    };
  },
  sendArtistOutreach: async (body: {
    partyKey: string;
    channel: 'email' | 'instagram' | 'link';
    template?: string;
    customMessage?: string;
    to?: string;
    body?: string;
  }) => {
    const response = await api.post('/rights/admin/artists/outreach', body);
    return response.data as { artist: CatalogArtist };
  },
  saveArtistContacts: async (body: { partyKey: string; email?: string; instagram?: string }) => {
    const response = await api.post('/rights/admin/artists/contacts', body);
    return response.data as { artist: CatalogArtist };
  },
  importArtists: async (csv: string) => {
    const response = await api.post('/rights/admin/artists/import', { csv });
    return response.data as {
      imported: number;
      updated: number;
      unchanged: number;
      unmatched: Array<{ artist: string; email?: string; instagram?: string; reason: string }>;
      warnings: Array<{ artist: string; message: string }>;
    };
  },
};

export interface CatalogArtist {
  partyKey: string;
  displayName: string;
  email: string;
  instagram: string;
  status: string;
  tunes: {
    total: number;
    pending: number;
    permitted: number;
    cleared: number;
    disputed: number;
  };
  lastOutboundAt: string | null;
  lastInboundAt: string | null;
  nextFollowUpAt: string | null;
  caseCount: number;
  flagshipMediaId?: string | null;
  flagshipCaseId?: string | null;
  media?: Array<{
    _id: string;
    title: string;
    uuid?: string;
    rightsStatus?: string;
    coverArt?: string | null;
  }>;
  outreach?: Array<{
    _id?: string;
    sentAt?: string;
    channel?: string;
    direction?: string;
    template?: string;
    subject?: string;
    body?: string;
    to?: string;
    caseId?: string;
    mediaTitle?: string;
  }>;
}

export interface RightsContactCandidate {
  id: string;
  displayName: string;
  role?: string | null;
  email?: string | null;
  contacts?: Array<{ type: string; value: string }>;
  userId?: string | null;
  labelId?: string | null;
  collectiveId?: string | null;
  source: string;
  confidence: 'verified' | 'reused' | 'likely' | 'weak' | 'manual' | string;
  evidence?: string;
  usedOnCases?: number;
  allowSend?: boolean;
}

export default api;
