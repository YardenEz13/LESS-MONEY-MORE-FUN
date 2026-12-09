import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  View,
  type DimensionValue,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { deepOf, space, stock, ticket } from '../theme';

/**
 * Motion, in the ticket's terms: things drop, punch and slide a few points.
 * Transform and opacity only, no overshoot, nothing that blurs or glows.
 *
 * The OS "reduce motion" setting is read once here, not per component: a roll
 * mounts dozens of tickets and each would otherwise hold its own listener. On
 * web, react-native-web answers it from `prefers-reduced-motion`. When it is on,
 * every animation below jumps to its end state.
 */
let reduced = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((on) => {
    reduced = on;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
  reduced = on;
});
export const motionReduced = () => reduced;

/** react-native-web has no native driver; asking for one only earns a warning. */
export const native = Platform.OS !== 'web';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** The overprint drop a press makes, and the lift a mouse hover gives. */
const DROP = 3;
const LIFT = -2;

/**
 * A Pressable that drops onto its overprint band rather than snapping to it, and
 * lifts a little under a mouse. Hover only fires for a real pointer: on a phone
 * the browser's emulated mouse events never reach `onHoverIn`, which is the
 * `(hover: hover)` rule in Pressable's terms.
 *
 * `style` is a plain style, not a function of `pressed`: the drop is the press state.
 */
export function PressDrop({
  style,
  disabled,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  ...rest
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const y = useRef(new Animated.Value(0)).current;
  const hovered = useRef(false);
  const to = (value: number) => {
    if (reduced) return y.setValue(value);
    Animated.spring(y, { toValue: value, speed: 40, bounciness: 0, useNativeDriver: native }).start();
  };
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        to(DROP);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(hovered.current ? LIFT : 0);
        onPressOut?.(e);
      }}
      onHoverIn={(e) => {
        hovered.current = true;
        if (!disabled) to(LIFT);
        onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        hovered.current = false;
        to(0);
        onHoverOut?.(e);
      }}
      style={[style, { transform: [{ translateY: y }] }]}
    />
  );
}

/**
 * Fades and rises into place once, on mount, when `play` is set. Without `play`
 * it is a plain view, so a list can wrap every row the same way and only let the
 * first screenful move: a FlatList remounts rows as they scroll back in, and those
 * must not replay.
 */
export function FadeIn({
  play = true,
  delay = 0,
  offset = 8,
  style,
  children,
}: {
  play?: boolean;
  delay?: number;
  offset?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const shown = useRef(new Animated.Value(play && !reduced ? 0 : 1)).current;
  useEffect(() => {
    if (!play || reduced) return shown.setValue(1);
    const run = Animated.timing(shown, {
      toValue: 1,
      duration: 240,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    });
    run.start();
    return () => run.stop();
    // Mount only: an entrance, not a reaction to later renders.
  }, []);
  const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] });
  return <Animated.View style={[style, { opacity: shown, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** A whole number that counts to its value instead of jumping there. */
export function useCountUp(value: number, duration = 600): number {
  const [shown, setShown] = useState(reduced ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (reduced) {
      from.current = value;
      setShown(value);
      return;
    }
    const n = new Animated.Value(from.current);
    const id = n.addListener(({ value: v }) => {
      from.current = Math.round(v);
      setShown(from.current);
    });
    Animated.timing(n, { toValue: value, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    return () => {
      n.stopAnimation();
      n.removeListener(id);
    };
  }, [value, duration]);
  return shown;
}

/**
 * Scale for a punched hole: when `punched` turns on, the hole pops from 0.6 to
 * full size on a stiff, fully damped spring, so it lands rather than bounces.
 */
export function usePunchPop(punched: boolean): Animated.Value {
  const scale = useRef(new Animated.Value(1)).current;
  const was = useRef(punched);
  // Layout effect: set 0.6 before paint, or the hole flashes at full size first.
  useLayoutEffect(() => {
    if (punched && !was.current && !reduced) {
      scale.setValue(0.6);
      Animated.spring(scale, { toValue: 1, stiffness: 350, damping: 40, mass: 1, useNativeDriver: native }).start();
    }
    was.current = punched;
  }, [punched, scale]);
  return scale;
}

/**
 * What the screen shows while the fonts and the saved profile load: the roll's
 * shape in its own stocks, breathing, instead of a lone spinner on paper. No
 * text, since the faces are what is still loading.
 */
export function BootRoll() {
  const breath = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 0.55, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        Animated.timing(breath, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      ]),
    );
    loop.start();
    // The shared flag may not have been read yet this early in launch: ask directly.
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (!on) return;
        loop.stop();
        breath.setValue(1);
      })
      .catch(() => {});
    return () => loop.stop();
  }, [breath]);
  const block = (backgroundColor: string, height: number, width: DimensionValue = '100%') => (
    <View style={{ backgroundColor, height, width, borderBottomWidth: 5, borderBottomColor: deepOf(backgroundColor) }} />
  );
  return (
    <Animated.View
      accessibilityLabel="טוען"
      accessibilityRole="progressbar"
      style={{ flex: 1, backgroundColor: ticket.ground, padding: space.s3, gap: space.s3, opacity: breath }}
    >
      <View style={{ height: 40, width: '62%', alignSelf: 'flex-start', backgroundColor: ticket.ground3 }} />
      <View style={{ height: 20, width: '48%', alignSelf: 'flex-start', backgroundColor: ticket.ground2 }} />
      {block(stock.coral, 220)}
      {block(stock.marigold, 120)}
      {block(stock.mint, 120)}
    </Animated.View>
  );
}
