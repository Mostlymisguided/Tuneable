import { api } from './client';
import type { SortedMediaResponse } from '@/src/types/media';

export type AddMediaBody = {
  url?: string;
  title: string;
  artist: string;
  bidAmount: number; // pounds
  platform?: string;
  duration?: number;
  coverArt?: string | null;
  category?: string;
  tags?: string[];
  externalIds?: Record<string, string>;
  album?: string | null;
  releaseDate?: string | null;
  releaseYear?: number | null;
};

export type AddMediaResponse = {
  message?: string;
  updatedBalance?: number;
  isNewMedia?: boolean;
  isDuplicate?: boolean;
};

export const partyAPI = {
  getMediaSortedByTime: async (
    partyId: string,
    timePeriod: string,
    options?: { locationPlaceId?: string; locationScope?: string; sortBy?: string; playableOnly?: boolean; q?: string; listen?: string }
  ): Promise<SortedMediaResponse> => {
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
    const response = await api.get<SortedMediaResponse>(
      `/parties/${partyId}/media/sorted/${timePeriod}`,
      { params }
    );
    return response.data;
  },

  addMediaToParty: async (
    partyId: string,
    body: AddMediaBody
  ): Promise<AddMediaResponse> => {
    const response = await api.post<AddMediaResponse>(
      `/parties/${partyId}/media/add`,
      body
    );
    return response.data;
  },
};
