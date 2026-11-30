import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  LISTEN_STATE_HINT,
  LISTEN_STATE_OPTIONS,
  type ListenState,
} from '@/src/lib/listenState';
import { colors } from '@/src/theme/colors';

type Props = {
  state: ListenState;
  onChange: (next: ListenState) => void;
  onHide: () => void;
};

export function ListenStatePanel({ state, onChange, onHide }: Props) {
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Show</Text>
        <Pressable onPress={onHide} hitSlop={8}>
          <Text style={styles.hide}>Hide</Text>
        </Pressable>
      </View>
      <View style={styles.chips}>
        {LISTEN_STATE_OPTIONS.map((option) => {
          const active = state === option.key;
          return (
            <Pressable
              key={option.key}
              onPress={() => onChange(option.key)}
              style={[styles.chip, active && styles.chipActive]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>{LISTEN_STATE_HINT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  hide: {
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
  hint: {
    marginTop: 8,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
});
