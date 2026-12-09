import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Seam } from './Kit';
import { motionReduced, native } from './Motion';
import { Text } from './ui';
import { fonts, space, ticket } from '../theme';

/**
 * Web-only CSS the RN style types do not name. react-native-web passes it
 * through: `touchAction` tells the browser which drags are ours, so a pull on a
 * sheet handle never scrolls the page under it.
 */
const webOnly = (css: Record<string, string>): ViewStyle | null =>
  Platform.OS === 'web' ? (css as unknown as ViewStyle) : null;

/** The drawer curve and the two drag-to-dismiss thresholds, as vaul ships them. */
const EASE = Easing.bezier(0.32, 0.72, 0, 1);
const DURATION = 500;
const CLOSE_THRESHOLD = 0.25;
const VELOCITY_THRESHOLD = 0.4; // px/ms, the unit PanResponder reports `vy` in

/**
 * A bottom sheet: a ticket torn off the roll and slid up from the thumb's edge.
 * Drag its head down past a quarter of its height, or flick it, and it goes;
 * short of that it settles back. The scrim, the hardware back button and the
 * close word all close it too, so the drag is never the only way out.
 *
 * Stays mounted through its exit, so closing slides out rather than vanishing.
 */
export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const { height: screen } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(screen)).current;
  const sheetHeight = useRef(screen);
  const [mounted, setMounted] = useState(visible);

  const slide = (to: number, done?: () => void) => {
    if (motionReduced()) {
      y.setValue(to);
      done?.();
      return;
    }
    Animated.timing(y, { toValue: to, duration: DURATION, easing: EASE, useNativeDriver: native }).start(
      ({ finished }) => finished && done?.(),
    );
  };

  useEffect(() => {
    if (visible) {
      setMounted(true);
      y.setValue(screen);
      slide(0);
    } else if (mounted) {
      // Out to the screen's height, not the sheet's: the scrim fades over that
      // range, so this is where it reaches zero.
      slide(screen, () => setMounted(false));
    }
    // Only the open/closed edge drives this, not every render.
  }, [visible]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderTerminationRequest: () => false,
      // Upward drag is resisted rather than followed: the sheet has nowhere to go.
      onPanResponderMove: (_, g) => y.setValue(g.dy > 0 ? g.dy : g.dy / 6),
      onPanResponderRelease: (_, g) => {
        if (g.dy > sheetHeight.current * CLOSE_THRESHOLD || g.vy > VELOCITY_THRESHOLD) onClose();
        else
          Animated.spring(y, { toValue: 0, speed: 20, bounciness: 0, useNativeDriver: native }).start();
      },
    }),
  ).current;

  const scrim = y.interpolate({ inputRange: [0, screen], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: scrim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="סגור" />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          onLayout={(e) => {
            sheetHeight.current = e.nativeEvent.layout.height;
          }}
          style={[styles.sheet, { paddingBottom: insets.bottom + space.s2, transform: [{ translateY: y }] }]}
        >
          <Seam />
          <View {...pan.panHandlers} style={[styles.head, webOnly({ touchAction: 'none' })]}>
            <View style={styles.grip} />
            <View style={styles.headRow}>
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={styles.close}>
                <Text style={styles.closeLabel}>סגור</Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.body}>{children}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * A row that can be swiped off sideways to hide it, the gesture Mail and Things
 * use for "not this one". Either direction works: in a right-to-left list the
 * trailing edge is a matter of argument, and the action is the same both ways.
 *
 * It only claims a drag that is clearly sideways, so the list still scrolls. Past
 * 35% of the width it slides out and calls `onSwipe`; short of that it settles
 * back. The caller offers the undo, because the drag is easy to do by accident.
 */
export function SwipeAway({
  label,
  onSwipe,
  children,
}: {
  label: string;
  onSwipe: () => void;
  children: React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(0)).current;
  const latest = useRef({ width, onSwipe });
  latest.current = { width, onSwipe };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(g.dx),
      onPanResponderRelease: (_, g) => {
        const { width: w, onSwipe: done } = latest.current;
        // Distance only, no flick: a muted ticket leaves every list, so a stray fast
        // drag must not be enough.
        const out = Math.abs(g.dx) > w * 0.35;
        if (!out) {
          Animated.spring(x, { toValue: 0, speed: 20, bounciness: 0, useNativeDriver: native }).start();
          return;
        }
        const to = Math.sign(g.dx) * w;
        if (motionReduced()) {
          done();
          return;
        }
        Animated.timing(x, { toValue: to, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: native }).start(
          // No reset: the row unmounts once the list re-ranks, and resetting first
          // would flash it back into place for a frame.
          () => done(),
        );
      },
      onPanResponderTerminate: () =>
        Animated.spring(x, { toValue: 0, speed: 20, bounciness: 0, useNativeDriver: native }).start(),
    }),
  ).current;

  const reveal = x.interpolate({ inputRange: [-80, -16, 0, 16, 80], outputRange: [1, 0, 0, 0, 1], extrapolate: 'clamp' });

  return (
    <View style={styles.swipe}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.action, { opacity: reveal }]} aria-hidden>
        <Text style={styles.actionLabel}>{label}</Text>
        <Text style={styles.actionLabel}>{label}</Text>
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={[{ transform: [{ translateX: x }] }, webOnly({ touchAction: 'pan-y' })]}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(20,16,31,0.45)' },
  sheet: { backgroundColor: ticket.ground, maxHeight: '86%' },
  head: { paddingHorizontal: space.s3, paddingTop: space.s2, paddingBottom: space.s2 },
  /* The grip says "this pulls"; the head around it is the 44dp+ target. */
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: ticket.muted, marginBottom: space.s2 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: ticket.onGround, flexShrink: 1 },
  close: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  closeLabel: { fontFamily: fonts.latinText, fontSize: 15, color: ticket.onGround2, textDecorationLine: 'underline' },
  body: { flexShrink: 1 },
  swipe: { overflow: 'hidden' },
  action: {
    backgroundColor: ticket.onGround,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.s4,
  },
  actionLabel: { fontFamily: fonts.display, fontSize: 20, color: ticket.ground },
});
