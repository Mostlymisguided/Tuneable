export interface User {
  id: string;
  _id?: string;
  uuid?: string;
  username: string;
  email: string;
  givenName?: string;
  familyName?: string;
  cellPhone?: string;
  profilePic?: string;
  personalInviteCode?: string;
  primaryInviteCode?: string;
  isFoundingCreator?: boolean;
  ambassador?: {
    status?: 'none' | 'active' | 'paused' | 'revoked';
    note?: string | null;
  };
  foundingSeatNumber?: number | null;
  balance: number; // pence
  tuneBytes?: number;
  role: string[];
  isActive: boolean;
  emailVerified?: boolean;
  parentInviteCode?: string | null;
  /** False for accounts that only sign in with Google/Facebook/Apple. */
  hasPassword?: boolean;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
  homeLocation?: ResolvedLocation | null;
  secondaryLocation?: ResolvedLocation | null;
  socialMedia?: {
    facebook?: string | null;
    instagram?: string | null;
    soundcloud?: string | null;
    spotify?: string | null;
    youtube?: string | null;
    twitter?: string | null;
  };
  preferences?: {
    anonymousMode?: boolean;
    favoriteTags?: string[];
    notifications?: {
      push?: boolean;
      email?: boolean;
    };
  };
  hasPushDevice?: boolean;
  onboarding?: {
    completedAt?: string;
    favoriteTagsSelectedAt?: string;
    importPromptSeenAt?: string;
    importSkipped?: boolean;
    notificationsPromptSeenAt?: string;
  };
  welcomeCreditOffer?: {
    status: 'eligible' | 'needs_invite' | 'needs_verification' | 'claimed' | 'unavailable';
    amountPence: number;
    remainingPence?: number;
    expiresAt?: string | null;
  };
}

/** Canonical default avatar — keep in sync with backend User.profilePic default */
export const DEFAULT_PROFILE_PIC =
  'https://uploads.tuneable.stream/profile-pictures/default-profile.png';

export function hasCustomProfilePic(profilePic?: string | null): boolean {
  return Boolean(profilePic && profilePic !== DEFAULT_PROFILE_PIC);
}

export interface LocationAncestor {
  placeId?: string;
  placetype?: string;
  label?: string;
  regionCode?: string;
  countryCode?: string;
  wikidataId?: string;
}

export interface ResolvedLocation {
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
  display?: string;
  placeId?: string;
  featureType?: string;
  label?: string;
  namePreferred?: string;
  placeFormatted?: string;
  fullAddress?: string;
  postcode?: string;
  ancestorIds?: string[];
  ancestors?: LocationAncestor[];
  detectedFromIP?: boolean;
  coordinates?: {
    lat?: number;
    lng?: number;
  };
}

export interface UserStats {
  totalBids: number;
  totalAmountBid: number;
  averageBidAmount: number;
  uniqueSongsCount: number;
}

export interface TuneBytesTagRanking {
  tag: string;
  tuneBytesEarned: number;
  rank: number;
  totalUsers: number;
  percentile: number;
}

export interface UserLibraryBid {
  userId?: {
    _id?: string;
    uuid?: string;
    username?: string;
    profilePic?: string;
  };
  amount?: number;
  createdAt?: string;
  status?: string;
}

export interface UserLibraryItem {
  mediaId: string;
  mediaUuid?: string;
  title: string;
  artist: string;
  coverArt?: string | null;
  duration?: number | null;
  bpm?: number | null;
  releaseDate?: string | null;
  releaseYear?: number | null;
  primaryLocation?: ResolvedLocation | null;
  tags?: string[];
  contentForm?: string[];
  sources?: Record<string, string>;
  rightsStatus?: 'cleared' | 'pending' | 'permitted' | 'disputed';
  rightsCleared?: boolean;
  isPlayable?: boolean;
  hasHostedAudio?: boolean;
  playabilityBlockReason?: 'rights' | 'audio' | 'disputed' | null;
  globalMediaAggregate?: number;
  globalMediaAggregateAvg?: number;
  globalUserMediaAggregate?: number;
  bidCount?: number;
  tuneBytesEarned?: number;
  /** Present only on the logged-in user's own library. */
  userTuneBytesEarned?: number;
  supporterCount?: number;
  viewerTipped?: boolean;
  viewerHeard?: boolean;
  lastBidAt?: string;
  firstBidAt?: string;
  bids?: UserLibraryBid[];
}

export interface UserProfileResponse {
  message?: string;
  user: User;
  blockedByMe?: boolean;
  stats: UserStats;
  topBids?: Array<{
    _id?: string;
    amount?: number;
    mediaId?: {
      _id?: string;
      uuid?: string;
      title?: string;
      artist?: string;
      coverArt?: string;
    };
  }>;
  mediaWithBids?: Array<{
    media?: {
      _id?: string;
      uuid?: string;
      title?: string;
      artist?: string;
      coverArt?: string;
      duration?: number;
      globalMediaAggregate?: number;
      tags?: string[];
    };
    totalAmount?: number;
    bidCount?: number;
  }>;
}

export interface UserLibraryResponse {
  library: UserLibraryItem[];
  total: number;
}

export interface TuneBytesTagRankingsResponse {
  tuneBytesTagRankings: TuneBytesTagRanking[];
}

export interface ChampionBadgeLocation {
  placeId: string;
  label?: string | null;
  featureType?: string | null;
  ancestorIds?: string[];
}

export interface TipTagChampion {
  entityType?: 'tag';
  tag: string;
  rank: number;
  totalAmount: number;
  bidCount?: number;
  totalUsers?: number;
  medal?: string | null;
  scope?: string;
  location?: ChampionBadgeLocation | null;
}

export interface MediaChampionTitle {
  entityType?: 'media';
  mediaId: string;
  uuid?: string;
  title: string;
  rank: number;
  totalAmount: number;
  bidCount?: number;
  medal?: string | null;
  scope?: string;
  location?: ChampionBadgeLocation | null;
}

export interface PlaceChampionTitle {
  entityType: 'place';
  rank: number;
  totalAmount: number;
  bidCount?: number;
  totalUsers?: number;
  medal?: string | null;
  scope?: string;
  location?: ChampionBadgeLocation | null;
}

export type ChampionBadge = (TipTagChampion | MediaChampionTitle | PlaceChampionTitle) & {
  entityType: 'tag' | 'media' | 'place';
};

export interface ChampionTitlesResponse {
  tags: TipTagChampion[];
  media: MediaChampionTitle[];
  places?: PlaceChampionTitle[];
  badges?: ChampionBadge[];
  podiumSize?: number;
  scope?: string;
  locationPlaceId?: string | null;
}

export interface LoginResponse {
  token: string;
  refreshToken?: string;
  user: User;
}
