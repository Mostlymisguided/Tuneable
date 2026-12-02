import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/src/theme/colors';
import {
  BPM_FILTER_ALL,
  type BpmFilterRange,
  type TopTagEntry,
  formatBpmFilterLabel,
  getSelectedTagFilters,
  isBpmFilterActive,
} from '@/src/lib/chartFilters';
import { BpmRangePicker } from '@/src/components/BpmRangePicker';
import {
  KeyboardDoneAccessory,
  KeyboardHideButton,
  useHideKeyboardAccessory,
} from '@/src/components/KeyboardDoneAccessory';
import { TIME_PERIODS, type TimePeriodKey } from '@/src/types/media';
import {
  CHART_SORT_OPTIONS,
  chartSortLabel,
  type ChartSortKey,
} from '@/src/lib/chartSort';
import {
  LISTEN_STATE_HINT,
  LISTEN_STATE_OPTIONS,
  listenStateLabel,
  listenStateTriggerLabel,
  type ListenState,
} from '@/src/lib/listenState';
type PeriodOption = { key: string; label: string };

type Props = {
  period: string;
  onPeriodChange: (period: string) => void;
  periods?: ReadonlyArray<PeriodOption>;
  selectedTagTerms: string[];
  onTagTermsChange: (terms: string[]) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  bpmFilterRange?: BpmFilterRange;
  onBpmFilterChange?: (range: BpmFilterRange) => void;
  showBpm?: boolean;
  showTime?: boolean;
  sort?: ChartSortKey;
  onSortChange?: (sort: ChartSortKey) => void;
  showSortPanel?: boolean;
  onToggleSortPanel?: () => void;
  sortHint?: string;
  topTags: TopTagEntry[];
  showTagPanel: boolean;
  showTimePanel: boolean;
  showBpmPanel?: boolean;
  onToggleTagPanel: () => void;
  onToggleTimePanel: () => void;
  onToggleBpmPanel?: () => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
  searchPlaceholder?: string;
  searchHint?: string;
  onSearchSubmit?: () => void;
  playableOnly?: boolean;
  onPlayableOnlyChange?: (next: boolean) => void;
  showPlayable?: boolean;
  listenState?: ListenState;
  onListenStateChange?: (next: ListenState) => void;
  showListenPanel?: boolean;
  onToggleListenPanel?: () => void;
  showListen?: boolean;
};

export function ChartFilterToolbar({
  period,
  onPeriodChange,
  periods = TIME_PERIODS,
  selectedTagTerms,
  onTagTermsChange,
  searchQuery,
  onSearchQueryChange,
  bpmFilterRange = BPM_FILTER_ALL,
  onBpmFilterChange,
  showBpm = true,
  showTime = true,
  sort = 'most-tunebytes',
  onSortChange,
  showSortPanel = false,
  onToggleSortPanel,
  sortHint,
  topTags,
  showTagPanel,
  showTimePanel,
  showBpmPanel = false,
  onToggleTagPanel,
  onToggleTimePanel,
  onToggleBpmPanel,
  onClearFilters,
  hasActiveFilters,
  searchPlaceholder = 'Title, artist, or tag…',
  searchHint,
  onSearchSubmit,
  playableOnly = false,
  onPlayableOnlyChange,
  showPlayable = false,
  listenState = 'all',
  onListenStateChange,
  showListenPanel = false,
  onToggleListenPanel,
  showListen = false,
}: Props) {
  const keyboard = useHideKeyboardAccessory();
  const selectedTags = getSelectedTagFilters(selectedTagTerms);
  const topTagsPreview = topTags.slice(0, 8);
  const periodLabel =
    periods.find((p) => p.key === period)?.label ??
    TIME_PERIODS.find((p) => p.key === (period as TimePeriodKey))?.label;

  const toggleTag = (tag: string) => {
    const hash = `#${tag}`;
    const exists = selectedTagTerms.some(
      (t) => t.toLowerCase() === hash.toLowerCase()
    );
    if (exists) {
      onTagTermsChange(
        selectedTagTerms.filter((t) => t.toLowerCase() !== hash.toLowerCase())
      );
    } else {
      onTagTermsChange([...selectedTagTerms, hash]);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.searchBlock}>
        <View style={styles.searchField}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchQueryChange}
            placeholder={searchPlaceholder}
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="search"
            blurOnSubmit
            onSubmitEditing={onSearchSubmit}
            inputAccessoryViewID={keyboard.nativeID}
            onFocus={keyboard.onFocus}
            onBlur={keyboard.onBlur}
            accessibilityLabel={searchPlaceholder}
          />
          <KeyboardHideButton visible={keyboard.focused} />
        </View>
        <KeyboardDoneAccessory
          nativeID={keyboard.nativeID}
          icon="chevron-down"
          label="Hide"
          accessibilityLabel="Hide keyboard"
        />
        {searchHint ? <Text style={styles.searchHint}>{searchHint}</Text> : null}
      </View>

      <View style={styles.triggers}>
        <FilterTrigger
          icon="pricetag-outline"
          label="Tag"
          active={showTagPanel || selectedTags.length > 0}
          detail={
            selectedTags.length > 0
              ? selectedTags.map((t) => `#${t}`).join(', ')
              : undefined
          }
          onPress={onToggleTagPanel}
        />
        {showTime ? (
          <>
            <FilterTrigger
              icon="time-outline"
              label={periodLabel ?? 'Time'}
              active={showTimePanel}
              onPress={onToggleTimePanel}
              accessibilityLabel={`Time period, ${periodLabel ?? 'Time'}`}
            />
            {onSortChange && onToggleSortPanel ? (
              <FilterTrigger
                icon="swap-vertical-outline"
                label="Sort"
                compact
                active={showSortPanel || sort !== 'most-tunebytes'}
                onPress={onToggleSortPanel}
                accessibilityLabel={`Sort by ${chartSortLabel(sort)}`}
              />
            ) : null}
          </>
        ) : null}
        {showBpm ? (
          <FilterTrigger
            icon="speedometer-outline"
            label={formatBpmFilterLabel(bpmFilterRange)}
            active={showBpmPanel || isBpmFilterActive(bpmFilterRange)}
            onPress={onToggleBpmPanel ?? (() => {})}
            accessibilityLabel={`BPM, ${formatBpmFilterLabel(bpmFilterRange)}`}
          />
        ) : null}
        {showListen && onListenStateChange && onToggleListenPanel ? (
          <FilterTrigger
            icon="sparkles-outline"
            label={listenStateTriggerLabel(listenState)}
            active={showListenPanel || listenState !== 'all'}
            onPress={onToggleListenPanel}
            accessibilityLabel={`Show ${listenStateLabel(listenState)}`}
          />
        ) : null}
        {showPlayable && onPlayableOnlyChange ? (
          <FilterTrigger
            icon="headset-outline"
            label={playableOnly ? 'Playable' : 'All'}
            active={playableOnly}
            onPress={() => onPlayableOnlyChange(!playableOnly)}
            accessibilityLabel={
              playableOnly
                ? 'Showing playable. Tap to show all.'
                : 'Showing all. Tap to show playable only.'
            }
          />
        ) : null}
      </View>

      {hasActiveFilters ? (
        <Pressable style={styles.clearBtn} onPress={onClearFilters}>
          <Text style={styles.clearText}>Clear filters</Text>
        </Pressable>
      ) : null}

      {showTagPanel ? (
        <FilterPanel title="Top Tags" onHide={onToggleTagPanel}>
          {selectedTags.length > 0 ? (
            <Pressable
              style={styles.panelAction}
              onPress={() =>
                onTagTermsChange(selectedTagTerms.filter((t) => !t.startsWith('#')))
              }>
              <Text style={styles.panelActionText}>Clear tag filters</Text>
            </Pressable>
          ) : null}
          {topTagsPreview.length > 0 ? (
            <View style={styles.chips}>
              {topTagsPreview.map(({ tag }) => {
                const hash = `#${tag}`;
                const selected = selectedTagTerms.some(
                  (t) => t.toLowerCase() === hash.toLowerCase()
                );
                return (
                  <Pressable
                    key={tag}
                    onPress={() => toggleTag(tag)}
                    style={[styles.chip, selected && styles.chipActive]}>
                    <Text
                      style={[styles.chipText, selected && styles.chipTextActive]}>
                      #{tag}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={styles.panelEmpty}>No tags in this chart yet.</Text>
          )}
        </FilterPanel>
      ) : null}

      {showTime && showTimePanel ? (
        <FilterPanel title="Time Period" onHide={onToggleTimePanel}>
          <View style={styles.chips}>
            {periods.map((p) => {
              const active = period === p.key;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => onPeriodChange(p.key)}
                  style={[styles.chip, active && styles.chipActive]}>
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </FilterPanel>
      ) : null}

      {showTime && showSortPanel && onSortChange && onToggleSortPanel ? (
        <FilterPanel title="Sort" onHide={onToggleSortPanel}>
          <View style={styles.chips}>
            {CHART_SORT_OPTIONS.map((option) => {
              const active = sort === option.key;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => onSortChange(option.key)}
                  style={[styles.chip, active && styles.chipActive]}>
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {sortHint ? <Text style={styles.searchHint}>{sortHint}</Text> : null}
        </FilterPanel>
      ) : null}

      {showListen && showListenPanel && onListenStateChange && onToggleListenPanel ? (
        <FilterPanel title="Show" onHide={onToggleListenPanel}>
          <View style={styles.chips}>
            {LISTEN_STATE_OPTIONS.map((option) => {
              const active = listenState === option.key;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => onListenStateChange(option.key)}
                  style={[styles.chip, active && styles.chipActive]}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.searchHint}>{LISTEN_STATE_HINT}</Text>
        </FilterPanel>
      ) : null}

      {showBpm && showBpmPanel && onBpmFilterChange && onToggleBpmPanel ? (
        <FilterPanel title="Filter by BPM" onHide={onToggleBpmPanel}>
          <BpmRangePicker value={bpmFilterRange} onChange={onBpmFilterChange} />
        </FilterPanel>
      ) : null}
    </View>
  );
}

function FilterTrigger({
  icon,
  label,
  detail,
  active,
  onPress,
  compact = false,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  detail?: string;
  active: boolean;
  onPress: () => void;
  compact?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={[
        styles.trigger,
        compact && styles.triggerCompact,
        active && styles.triggerActive,
      ]}>
      <Ionicons name={icon} size={14} color={colors.accentLight} />
      {compact ? null : (
        <>
          <Text style={styles.triggerLabel}>{label}</Text>
          {detail ? (
            <Text style={styles.triggerDetail} numberOfLines={1}>
              ({detail})
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

function FilterPanel({
  title,
  onHide,
  children,
}: {
  title: string;
  onHide: () => void;
  children: ReactNode;
}) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>{title}</Text>
        <Pressable onPress={onHide} hitSlop={8}>
          <Text style={styles.panelHide}>Hide</Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 14,
  },
  searchBlock: {
    marginBottom: 12,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 15,
  },
  triggers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    maxWidth: '48%',
  },
  triggerCompact: {
    maxWidth: 40,
    paddingHorizontal: 8,
  },
  triggerActive: {
    backgroundColor: 'rgba(55, 65, 81, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.45)',
  },
  triggerLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  triggerDetail: {
    color: '#c4b5fd',
    fontSize: 11,
    maxWidth: 72,
  },
  clearBtn: {
    alignSelf: 'center',
    marginTop: 8,
  },
  clearText: {
    color: '#c4b5fd',
    fontSize: 13,
    fontWeight: '500',
  },
  panel: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  panelTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  panelHide: {
    color: colors.textMuted,
    fontSize: 13,
  },
  panelAction: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  panelActionText: {
    color: '#c4b5fd',
    fontSize: 13,
  },
  panelEmpty: {
    color: colors.textMuted,
    fontSize: 13,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  chipActive: {
    backgroundColor: '#7e22ce',
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#fff',
  },
  searchHint: {
    marginTop: 8,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
