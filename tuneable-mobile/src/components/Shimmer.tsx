import { useEffect } from 'react';
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const SWEEP_MS = 1500;

type Props = {
  width: DimensionValue;
  height: number;
  radius?: number;
  /** 0–1 offset so neighbouring bones catch the light at different moments. */
  phase?: number;
  style?: StyleProp<ViewStyle>;
};

export function ShimmerBlock({ width, height, radius = 8, phase = 0, style }: Props) {
  const measured = useSharedValue(0);
  const shift = useSharedValue(phase);
  const progress = useSharedValue(0);

  useEffect(() => {
    shift.value = phase;
  }, [phase, shift]);

  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, {
        duration: SWEEP_MS,
        easing: Easing.linear,
        reduceMotion: ReduceMotion.System,
      }),
      -1,
      false,
    );
    return () => cancelAnimation(progress);
  }, [progress]);

  const sheen = useAnimatedStyle(() => {
    const span = measured.value;
    if (span <= 0) return { opacity: 0 };
    const band = Math.max(42, span * 0.62);
    const t = (progress.value + shift.value) % 1;
    return {
      opacity: 1,
      width: band,
      transform: [{ translateX: -band + t * (span + band) }],
    };
  });

  return (
    <View
      accessible={false}
      pointerEvents="none"
      onLayout={(event) => {
        const next = event.nativeEvent.layout.width;
        if (Math.abs(measured.value - next) > 0.5) measured.value = next;
      }}
      style={[
        styles.bone,
        { width, height, borderRadius: radius },
        style,
      ]}>
      <Animated.View pointerEvents="none" style={[styles.sheen, sheen]}>
        <LinearGradient
          colors={[
            'rgba(255,255,255,0)',
            'rgba(216,180,254,0.2)',
            'rgba(255,255,255,0.72)',
            'rgba(251,191,36,0.28)',
            'rgba(255,255,255,0)',
          ]}
          locations={[0, 0.28, 0.5, 0.72, 1]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bone: {
    overflow: 'hidden',
    backgroundColor: 'rgba(168, 85, 247, 0.16)',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
});
