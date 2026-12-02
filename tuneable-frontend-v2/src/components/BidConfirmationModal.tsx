import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Music, Tag, AlertCircle, Loader2, MapPin, Minus, Plus, Navigation, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from '../utils/toast';
import { isLocationMatch, formatLocation, formatLocationFilter } from '../utils/locationHelpers';
import { partyAPI } from '../lib/api';
import type { Party } from '../types';
import type { User } from '../contexts/AuthContext';
import { useAuth } from '../contexts/AuthContext';
import { useCurrentLocation } from '../contexts/CurrentLocationContext';
import { isGeolocationSupported } from '../utils/currentLocationCache';
import { appendTipChips, isKnownElement, normalizeTipChipForDisplay } from '../utils/elementNormalizer';
import { tagsMatch } from '../utils/tagNormalizer';
import TipStatChips from './TipStatChips';
import TipProjectionDialog from './TipProjectionDialog';
import { viewerChampionStatusLabel } from '../utils/tipStats';
import { TipAmountWheel, useCoarsePointer } from './TipAmountWheel';
import WaveformBars, { waveformPeaksOf, type TipMoment } from './WaveformBars';

type ProgressStep = 'placing' | 'processing' | 'updating' | null;

function formatMoment(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

interface BidConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (
    tags: string[],
    amount: number,
    setProgress?: (step: ProgressStep) => void,
    moment?: TipMoment | null
  ) => void;
  /** Real scanned peaks. The moment step is hidden without them. */
  waveformPeaks?: number[] | null;
  durationSeconds?: number | null;
  bidAmount: number;
  mediaTitle: string;
  mediaArtist?: string;
  userBalance?: number;
  isLoading?: boolean;
  party?: Party;
  user?: User | null;
  isNonPlayable?: boolean;
  /** Minimum allowed tip (pounds). Defaults to 0.01. */
  minTip?: number;
  /** Average tip on this media (pounds). Shown as a shortcut chip when provided. */
  avgTip?: number;
  /** #1 tipper aggregate on this media (pounds). Enables the Champion shortcut. */
  championAggregate?: number;
  /** Current user's aggregate on this media (pounds). Shown when they have already tipped. */
  viewerAggregate?: number;
  /** True when the current user already holds #1. */
  viewerIsChampion?: boolean;
  /** 1-based standing on this media. Used for champion #2 / #3 and "not a champion". */
  viewerRank?: number | null;
  /** Tags pre-selected when the modal opens (e.g. the tag page the tip came from). */
  initialTags?: string[];
  /** Existing media tags. Shown unselected so the tipper can agree with them. */
  existingTags?: string[] | null;
  /** Media id for the chart-placement quote. The sparkles chip stays hidden without it. */
  mediaId?: string | null;
  /** Chart period to open the placement quote on. Defaults to today. */
  initialProjectionPeriod?: string | null;
}

const BidConfirmationModal: React.FC<BidConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  bidAmount,
  mediaTitle,
  mediaArtist,
  userBalance = 0,
  isLoading = false,
  party,
  user,
  isNonPlayable = false,
  minTip = 0.01,
  avgTip,
  championAggregate,
  viewerAggregate = 0,
  viewerIsChampion = false,
  viewerRank = null,
  initialTags,
  existingTags,
  waveformPeaks,
  durationSeconds,
  mediaId,
  initialProjectionPeriod,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const sawLoading = useRef(false);
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [amountInput, setAmountInput] = useState('');
  const [userLocationParty, setUserLocationParty] = useState<{ id?: string; _id?: string } | null>(null);
  const [progressStep, setProgressStep] = useState<ProgressStep>(null);
  const [markOpen, setMarkOpen] = useState(false);
  const [markRatio, setMarkRatio] = useState(0);
  const [momentNote, setMomentNote] = useState('');
  const scannedPeaks = waveformPeaksOf(waveformPeaks);
  const momentDuration = typeof durationSeconds === 'number' && durationSeconds > 0 ? durationSeconds : 0;
  const [isEnablingCurrentLocation, setIsEnablingCurrentLocation] = useState(false);
  const [projectionOpen, setProjectionOpen] = useState(false);
  const coarsePointer = useCoarsePointer();
  const { user: authUser, refreshUser } = useAuth();
  const liveBalancePounds =
    typeof authUser?.balance === 'number' ? authUser.balance / 100 : userBalance;
  // Prefer explicit prop (party tips); fall back to auth so chart influence shows everywhere
  const effectiveUser = user ?? authUser;
  const {
    currentLocation,
    status: currentLocationStatus,
    locationChecked,
    enableCurrentLocation,
  } = useCurrentLocation();

  const homeLocation = effectiveUser?.homeLocation || null;
  const homeLabel = homeLocation ? formatLocation(homeLocation) : null;
  const currentLabel = currentLocation ? formatLocation(currentLocation) : null;
  const samePlace =
    !!(homeLocation?.placeId && currentLocation?.placeId && homeLocation.placeId === currentLocation.placeId);
  const geoSupported = isGeolocationSupported();
  // Denied needs browser settings; missing geolocation can't retry. Timeouts and
  // POSITION_UNAVAILABLE are transient — still offer Enable / Try again.
  const canOfferCurrentLocation =
    geoSupported && currentLocationStatus !== 'denied';
  const locationNeedsRetry =
    currentLocationStatus === 'unavailable' || currentLocationStatus === 'error';
  const currentStatusLabel =
    currentLabel ||
    (currentLocationStatus === 'denied'
      ? 'Permission denied'
      : !geoSupported || currentLocationStatus === 'unavailable' || currentLocationStatus === 'error'
        ? 'Couldn’t detect'
        : currentLocationStatus === 'loading' || isEnablingCurrentLocation
          ? 'Detecting…'
          : 'Not enabled');

  const handleEnableCurrentLocation = async () => {
    setIsEnablingCurrentLocation(true);
    try {
      const location = await enableCurrentLocation();
      if (location) {
        toast.success(`Current location: ${formatLocation(location)}`);
        return;
      }
      const { getCurrentLocationStatus } = await import('../utils/currentLocationCache');
      if (getCurrentLocationStatus() === 'denied') {
        toast.error('Location permission denied. You can enable it in browser settings.');
      } else {
        toast.error('Could not detect your current location');
      }
    } finally {
      setIsEnablingCurrentLocation(false);
    }
  };
  
  // Check if location mismatch and fetch user's location party
  const isLocationMismatch = party?.type === 'location' && 
    party?.locationFilter && 
    party.locationFilter.countryCode &&
    effectiveUser?.homeLocation && 
    !isLocationMatch(party.locationFilter as { city?: string; countryCode: string }, effectiveUser.homeLocation);
  
  useEffect(() => {
    if (isLocationMismatch && effectiveUser?.homeLocation?.countryCode) {
      // Fetch user's location party
      partyAPI.findLocationParty(
        effectiveUser.homeLocation.countryCode,
        effectiveUser.homeLocation.city
      ).then(({ party }) => {
        if (party) {
          setUserLocationParty({ id: party.id, _id: party._id });
        }
      }).catch(() => {
        // Location party doesn't exist yet - that's okay
        setUserLocationParty(null);
      });
    } else {
      setUserLocationParty(null);
    }
  }, [isLocationMismatch, effectiveUser?.homeLocation]);

  // Reset progress step when modal closes
  useEffect(() => {
    if (!isOpen) {
      setProgressStep(null);
      setMarkOpen(false);
      setMarkRatio(0);
      setMomentNote('');
      setProjectionOpen(false);
    }
  }, [isOpen]);

  // Seed the editable amount from the incoming default whenever the modal opens
  // (or the target media / default changes while open).
  useEffect(() => {
    if (isOpen) {
      setAmountInput(bidAmount.toFixed(2));
    }
  }, [isOpen, bidAmount]);

  const existingTagList = useMemo(() => {
    const out: string[] = [];
    for (const raw of existingTags || []) {
      const chip = normalizeTipChipForDisplay(String(raw || ''));
      if (!chip || out.some((item) => tagsMatch(item, chip))) continue;
      out.push(chip);
      if (out.length >= 8) break;
    }
    return out;
  }, [existingTags]);

  // Pre-select chips on open (e.g. tipping from a tag profile page)
  const initialTagsKey = (initialTags || []).join(',');
  useEffect(() => {
    if (isOpen) {
      setTags(appendTipChips([], initialTags || []));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTagsKey]);

  const parsedAmount = parseFloat(amountInput);
  const effectiveAmount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
  const isAmountValid = Number.isFinite(parsedAmount) && parsedAmount >= minTip;

  const adjustAmount = (delta: number) => {
    const current = Number.isFinite(parsedAmount) ? parsedAmount : minTip;
    const next = Math.max(minTip, current + delta);
    setAmountInput(next.toFixed(2));
  };

  const setAmountTo = (value: number) => {
    setAmountInput(Math.max(minTip, value).toFixed(2));
  };

  const handleAddTag = () => {
    const input = tagInput.trim();
    if (!input) return;

    // Split by comma; classify display form client-side (backend re-classifies on save)
    const next = appendTipChips(tags, input.split(','));
    if (next.length === tags.length) return;
    setTags(next);
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter(tag => tag !== tagToRemove));
  };

  const toggleExistingTag = (tag: string) => {
    if (tags.some((item) => tagsMatch(item, tag))) {
      setTags(tags.filter((item) => !tagsMatch(item, tag)));
      return;
    }
    setTags(appendTipChips(tags, [tag]));
  };

  const customTags = tags.filter(
    (tag) => !existingTagList.some((existing) => tagsMatch(existing, tag))
  );

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddTag();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setSubmitting(false);
      sawLoading.current = false;
      return;
    }
    if (isLoading) sawLoading.current = true;
    else if (sawLoading.current) {
      setSubmitting(false);
      sawLoading.current = false;
    }
  }, [isOpen, isLoading]);

  useEffect(() => {
    if (!isOpen) return;
    void refreshUser();
  }, [isOpen, refreshUser]);

  const handleSubmit = () => {
    if (submitting || isLoading || !isAmountValid) return;
    // Lock before the parent flips isLoading. A second click in that gap
    // used to place the tip again and earn TuneBytes again.
    setSubmitting(true);
    const moment = markOpen && scannedPeaks && momentDuration
      ? {
          timestampSeconds: Math.round(markRatio * momentDuration * 10) / 10,
          note: momentNote.trim(),
        }
      : null;
    onConfirm(tags, effectiveAmount, setProgressStep, moment);
    setTags([]);
    setTagInput('');
  };

  const handleClose = () => {
    setTags([]);
    setTagInput('');
    setProgressStep(null);
    onClose();
  };

  if (!isOpen) return null;

  const hasInsufficientFunds = effectiveAmount > liveBalancePounds;
  const championStatusLabel = viewerChampionStatusLabel(viewerRank, viewerIsChampion);
  const actionLabel = 'Tip';
  const actionLabelLower = 'tip';

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[10000] p-4">
      <div className="bg-gray-800 rounded-lg p-6 w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-white">Confirm Your {actionLabel}</h2>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-200 transition-colors"
            disabled={isLoading}
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Media Info */}
        <div className="mb-4 p-3 bg-gray-700 rounded-lg">
          <div className="flex items-center space-x-2 mb-1">
            <Music className="h-4 w-4 text-purple-400" />
            <span className="text-sm font-medium text-gray-300">
              Tipping on:
            </span>
          </div>
          <p className="text-white font-medium">{mediaTitle}</p>
          {mediaArtist && (
            <p className="text-gray-400 text-sm">by {mediaArtist}</p>
          )}
          {isNonPlayable && (
            <p className="text-amber-300/90 text-xs mt-2">
              This track is not playable yet. Your tip still adds support for this listing.
            </p>
          )}
          {(viewerAggregate > 0 || championStatusLabel) && (
            <div className="mt-2 pt-2 border-t border-gray-600/80 space-y-0.5">
              {viewerAggregate > 0 && (
                <p className="text-sm text-gray-300">
                  Your tip{' '}
                  <span className="font-semibold text-white">£{viewerAggregate.toFixed(2)}</span>
                </p>
              )}
              {championStatusLabel && (
                <p className="text-sm font-medium text-amber-200">{championStatusLabel}</p>
              )}
            </div>
          )}
        </div>

        {/* Tip Amount Entry */}
        <div className="mb-4 p-4 bg-purple-900/30 rounded-lg border border-purple-600">
          <span className="text-sm text-gray-300">Your {actionLabel} Amount</span>

          {coarsePointer ? (
            <TipAmountWheel
              value={effectiveAmount}
              min={minTip}
              disabled={isLoading}
              onChange={setAmountTo}
            />
          ) : (
            <div className="mt-3 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => adjustAmount(-0.01)}
                disabled={isLoading || effectiveAmount <= minTip}
                aria-label="Decrease tip"
                className="flex items-center justify-center w-10 h-10 rounded-full bg-white text-black hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Minus className="h-4 w-4" />
              </button>

              <div className="flex items-center">
                <span className="text-2xl font-bold text-purple-400">£</span>
                <input
                  type="number"
                  step="0.01"
                  min={minTip}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  disabled={isLoading}
                  className="w-24 bg-transparent text-2xl font-bold text-purple-400 text-center focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>

              <button
                type="button"
                onClick={() => adjustAmount(0.01)}
                disabled={isLoading}
                aria-label="Increase tip"
                className="flex items-center justify-center w-10 h-10 rounded-full bg-white text-black hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Tip stat shortcuts */}
          <div className="mt-4 flex w-full items-center justify-center flex-wrap gap-2">
            <TipStatChips
              className="contents"
              minTip={minTip}
              avgTip={avgTip}
              championAggregate={championAggregate}
              viewerAggregate={viewerAggregate}
              viewerIsChampion={viewerIsChampion}
              disabled={isLoading}
              onSelect={setAmountTo}
            />
            {mediaId ? (
              <button
                type="button"
                onClick={() => setProjectionOpen(true)}
                disabled={isLoading}
                title="Where this tip lands, by tips"
                aria-label="Where this tip lands"
                className="px-3 py-1 rounded-full border text-xs transition-colors bg-purple-800/50 border-purple-500/40 text-purple-200 hover:bg-purple-600 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>

          {!isAmountValid && (
            <p className="mt-3 text-xs text-red-400 text-center">
              Minimum {actionLabelLower} is £{minTip.toFixed(2)}
            </p>
          )}
        </div>

        {/* Insufficient Funds Warning */}
        {hasInsufficientFunds && (
          <div className="mb-4 p-3 bg-red-900/30 border border-red-600 rounded-lg flex items-start space-x-2">
            <AlertCircle className="h-5 w-5 text-red-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium text-red-300">Insufficient Funds</p>
              <p className="text-xs text-red-400 mt-1">
                You need £{effectiveAmount.toFixed(2)} but only have £{liveBalancePounds.toFixed(2)}
              </p>
            </div>
          </div>
        )}

        {/* Chart influence: home + current location */}
        {effectiveUser && (
          <div className="mb-4 p-3 bg-gray-700/80 border border-gray-600 rounded-lg">
            <div className="flex items-start gap-2">
              <MapPin className="h-5 w-5 text-purple-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white">Chart influence</p>

                {samePlace && currentLabel ? (
                  <p className="text-xs text-gray-300 mt-1">
                    Home &amp; current: <span className="text-white">{currentLabel}</span>
                  </p>
                ) : (
                  <div className="mt-1 space-y-1 text-xs text-gray-300">
                    <p>
                      Home:{' '}
                      <span className="text-white">
                        {homeLabel || 'Not set'}
                      </span>
                    </p>
                    <p>
                      Current:{' '}
                      <span className="text-white">
                        {currentStatusLabel}
                      </span>
                    </p>
                  </div>
                )}

                {currentLocation && !homeLabel && (
                  <p className="text-xs text-gray-400 mt-2">
                    This tip will influence charts where you are now.
                  </p>
                )}

                {!currentLocation && canOfferCurrentLocation && locationChecked && (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-gray-400">
                      {locationNeedsRetry
                        ? 'We couldn’t detect your location. Try again, or tip with your home place only.'
                        : 'Also count this tip where you are now. Location is only used while this site is open.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleEnableCurrentLocation}
                      disabled={isLoading || isEnablingCurrentLocation || currentLocationStatus === 'loading'}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 disabled:bg-gray-600 disabled:cursor-not-allowed rounded-md transition-colors shrink-0"
                    >
                      {isEnablingCurrentLocation || currentLocationStatus === 'loading' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Detecting…
                        </>
                      ) : (
                        <>
                          <Navigation className="h-3.5 w-3.5" />
                          {locationNeedsRetry ? 'Try again' : 'Also count this tip where I am'}
                        </>
                      )}
                    </button>
                  </div>
                )}

                {!currentLocation && locationChecked && currentLocationStatus === 'denied' && (
                  <p className="text-xs text-amber-300/90 mt-2">
                    Location blocked in browser settings — tip will use home only.
                  </p>
                )}

                {!currentLocation && !geoSupported && (
                  <p className="text-xs text-gray-400 mt-2">
                    Location isn’t available in this browser — tip will use home only.
                  </p>
                )}

                {!homeLabel && !currentLocation && (
                  <p className="text-xs text-gray-400 mt-2">
                    Add a home location on your profile so tips count on local charts.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Location Mismatch Info */}
        {isLocationMismatch && party?.locationFilter && effectiveUser?.homeLocation && (
          <div className="mb-4 p-3 bg-blue-900/30 border border-blue-600 rounded-lg flex items-start space-x-2">
            <MapPin className="h-5 w-5 text-blue-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium text-blue-300">Your {actionLabel} Location</p>
              <p className="text-xs text-blue-400 mt-1">
                Your {actionLabelLower} will appear in the <strong>{formatLocation(effectiveUser.homeLocation)}</strong> party, 
                not this {formatLocationFilter(party.locationFilter)} party. 
                This helps support artists in your local community!
              </p>
              {userLocationParty && (
                <Link
                  to={`/party/${(userLocationParty as any)?.id || (userLocationParty as any)?._id || ''}`}
                  onClick={() => onClose()}
                  className="inline-block text-xs text-blue-300 underline mt-1 hover:text-blue-200 transition-colors"
                >
                  View {formatLocation(effectiveUser.homeLocation)} Party →
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Tip chips: discovery tags + musical elements (classified on save) */}
        <div className="mb-4">
          <div className="flex items-center space-x-2 mb-2">
            <Tag className="h-4 w-4 text-purple-400" />
            <label className="text-sm font-medium text-gray-300">
              Add Tags & Elements (Optional)
            </label>
          </div>

          {existingTagList.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {existingTagList.map((tag) => {
                const selected = tags.some((item) => tagsMatch(item, tag));
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleExistingTag(tag)}
                    disabled={isLoading}
                    className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
                      selected
                        ? 'bg-purple-600 text-white'
                        : 'bg-gray-800 text-gray-200 hover:bg-gray-700'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          )}
          
          <div className="flex space-x-2 mb-2">
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="e.g., chill, guitar, workout"
              className="flex-1 px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-500 focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm"
              maxLength={32}
              disabled={isLoading}
            />
            <button
              onClick={handleAddTag}
              disabled={!tagInput.trim() || isLoading}
              className="px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors text-sm"
            >
              Add
            </button>
          </div>
          <p className="text-xs text-gray-400">
            Press Enter to add
          </p>

          {customTags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {customTags.map((tag, index) => {
                const asElement = isKnownElement(tag);
                return (
                  <span
                    key={index}
                    className={`px-3 py-1 text-white text-sm rounded-full flex items-center gap-2 ${
                      asElement ? 'bg-teal-600' : 'bg-purple-600'
                    }`}
                    title={asElement ? 'Musical element' : 'Discovery tag'}
                  >
                    {tag}
                    <button
                      onClick={() => handleRemoveTag(tag)}
                      className={`ml-1 ${
                        asElement
                          ? 'text-teal-200 hover:text-white'
                          : 'text-purple-200 hover:text-white'
                      }`}
                      type="button"
                      disabled={isLoading}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {scannedPeaks && momentDuration > 0 && (
          <div className="mb-4">
            <button
              type="button"
              onClick={() => setMarkOpen((open) => !open)}
              className="text-sm font-medium text-purple-300 hover:text-white"
              disabled={isLoading}
            >
              {markOpen ? 'Skip the moment' : 'Mark a moment (optional)'}
            </button>
            {markOpen && (
              <div className="mt-2">
                <WaveformBars
                  peaks={scannedPeaks}
                  progress={markRatio}
                  onSelect={setMarkRatio}
                />
                <div className="mt-1 text-xs text-gray-400 tabular-nums">
                  {formatMoment(markRatio * momentDuration)}
                </div>
                <input
                  type="text"
                  value={momentNote}
                  maxLength={140}
                  onChange={(event) => setMomentNote(event.target.value)}
                  placeholder="Note (optional)"
                  disabled={isLoading}
                  className="mt-2 w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-500 text-sm focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                />
              </div>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex space-x-3">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 px-4 py-2 text-sm font-medium text-gray-300 bg-gray-700 hover:bg-gray-600 rounded-md transition-colors"
            disabled={isLoading}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="flex-1 px-4 py-2 text-sm font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            disabled={submitting || isLoading || hasInsufficientFunds || !isAmountValid}
          >
            {submitting || isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {progressStep === 'placing' && `Placing ${actionLabelLower}...`}
                  {progressStep === 'processing' && 'Processing transaction...'}
                  {progressStep === 'updating' && 'Updating party...'}
                  {!progressStep && 'Processing...'}
                </span>
              </>
            ) : (
              `Confirm ${actionLabel}`
            )}
          </button>
        </div>
      </div>
      {mediaId ? (
        <TipProjectionDialog
          open={projectionOpen}
          onClose={() => setProjectionOpen(false)}
          mediaId={mediaId}
          tipPounds={effectiveAmount}
          minTipPounds={minTip}
          tags={tags}
          placeId={currentLocation?.placeId || homeLocation?.placeId || null}
          placeLabel={currentLocation?.placeId ? (currentLabel || null) : homeLabel}
          initialPeriod={initialProjectionPeriod}
          onSetAmount={setAmountTo}
        />
      ) : null}
    </div>
  );
};

export default BidConfirmationModal;


