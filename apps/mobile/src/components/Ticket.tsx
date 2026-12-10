import React, { memo } from 'react';
import { Animated, Pressable, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native';
import {
  applyDoneSteps,
  displayMerchantName,
  formatLastVerified,
  formatValue,
  PUBLIC_PROGRAM_ID,
  ticketFace,
  type Evaluation,
  type HoleState,
} from '@sbr/core';
import { Seam } from './Kit';
import { PressDrop, usePunchPop } from './Motion';
import { Text } from './ui';
import { merchantLine, programNames } from '../services/catalog';
import { usePunches } from '../state/punches';
import { border, deepOf, fonts, space, ticket } from '../theme';

export type TicketSize = 'big' | 'mid' | 'slim';

function hashOf(text: string): number {
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
  return sum;
}

/**
 * The stock for a club: its place among the clubs this person holds.
 *
 * ponytail: six colours, so a seventh club repeats one. The card's name is always
 * printed, so nothing depends on the colour alone. Add stocks if real wallets
 * routinely pass six.
 */
export function stockFor(programId: string, ownedIds: readonly string[]): string {
  const at = ownedIds.indexOf(programId);
  return ticket.stocks[(at >= 0 ? at : hashOf(programId)) % ticket.stocks.length]!;
}

/**
 * A punched hole: the paper ground showing through, with the stock's deep tone
 * as the hole's inner wall. A punched step of the user's own can be tapped back.
 */
function Mark({
  state,
  size,
  deep,
  label,
  onPunch,
}: {
  state: HoleState;
  size: number;
  deep: string;
  label: string;
  /** Set when the user can punch this hole, or take their punch back. */
  onPunch: (() => void) | null;
}) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  // Called before the early return: hooks run in the same order every render.
  const pop = usePunchPop(state === 'punched');
  if (state === 'bad') {
    return (
      <View style={[shape, styles.bad]}>
        <View style={[styles.badBar, { width: size * 0.72 }]} />
      </View>
    );
  }
  const face =
    state === 'punched' ? (
      <Animated.View style={[shape, styles.hole, { borderTopColor: deep, transform: [{ scale: pop }] }]} />
    ) : (
      <View style={[shape, styles.open]}>
        <RNText style={styles.plus} allowFontScaling={false}>
          +
        </RNText>
      </View>
    );
  if (!onPunch) return face;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={state === 'open' ? `לנקב: ${label}` : `לבטל ניקוב: ${label}`}
      hitSlop={(48 - size) / 2 + 2}
      onPress={onPunch}
      // Padding, not only hitSlop: react-native-web ignores hitSlop, and a 36dp hole
      // is under the 44 a thumb needs. The negative margin keeps the layout as drawn.
      style={({ pressed }) => [
        { padding: Math.max(0, (44 - size) / 2), margin: -Math.max(0, (44 - size) / 2) },
        pressed && styles.pressedDown,
      ]}
    >
      {face}
    </Pressable>
  );
}

interface Props {
  evaluation: Evaluation;
  size: TicketSize;
  /** The stock for this card. A blocked ticket ignores it and turns grey. */
  stock: string;
  onPress: (evaluation: Evaluation) => void;
}

/**
 * One benefit, as a ticket. Size follows what it can do for you now: ready and at
 * the head of the roll is big, the rest of the live ones are mid, blocked are slim.
 *
 * The open circle shows what is left and opens the ticket. It does not punch yet:
 * a punch has to survive a restart and expire, which needs saved state that does
 * not exist. So it says so by not carrying the word "לנקב" from the prototype.
 */
export const Ticket = memo(function Ticket({ evaluation: given, size, stock, onPress }: Props) {
  const { width } = useWindowDimensions();
  // Punches apply here, so every screen showing a ticket can be punched, and the
  // evaluation handed on to the detail screen carries them.
  const { doneSteps, punched, punch } = usePunches();
  const evaluation = applyDoneSteps(given, doneSteps);
  const { benefit } = evaluation;
  const { figure, unit } = formatValue(benefit);
  const face = ticketFace(evaluation);
  const name = displayMerchantName(benefit.merchant_name);
  const club = programNames[benefit.program_id] ?? benefit.program_id;
  const isPublic = benefit.program_id === PUBLIC_PROGRAM_ID;
  const sourceLine = isPublic
    ? `מבצע פתוח לכולם · ${formatLastVerified(benefit)}`
    : `בכרטיס ${club} · ${formatLastVerified(benefit)}`;
  const place = merchantLine(benefit.merchant_id);

  // The head ticket leads as the screen's one bright full-bleed stock; mid
  // tickets sit on quiet paper with their club's stock color concentrated in
  // the figure stamp, so the roll breathes instead of shouting edge to edge.
  const isHero = size === 'big';
  const base = isHero ? Math.min(width * 0.25, 92) : size === 'mid' ? 44 : 28;
  // Display figures run to "עד 3.5%": shrink what is long, since the web build has
  // no `adjustsFontSizeToFit` to fall back on.
  const figureSize = Math.round(base * Math.min(1, 3.5 / [...figure].length));
  const figureNode = (
    <View
      style={[
        styles.figureCol,
        size === 'mid' && [
          styles.figureStamp,
          { backgroundColor: stock, borderBottomColor: deepOf(stock) },
        ],
      ]}
    >
      <Text
        style={[
          styles.figure,
          { fontSize: figureSize, lineHeight: Math.round(figureSize * 1.04) },
          // "עד 15%" starts in Hebrew and has to read from the right.
          { writingDirection: /^[֐-׿]/.test(figure) ? 'rtl' : 'ltr' },
        ]}
        numberOfLines={1}
      >
        {figure}
      </Text>
      {size !== 'slim' && (
        <Text style={[styles.unit, size === 'mid' && styles.unitOnStamp]}>{unit}</Text>
      )}
    </View>
  );

  const label = `${figure} ${unit} ב${name}, ${face.stamp ? `${face.stamp}, ` : ''}${face.verdict}, ${isPublic ? 'מבצע פתוח לכולם' : `בכרטיס ${club}`}`;
  const cardFill =
    face.state === 'blocked' ? ticket.dead : isHero ? stock : ticket.ground2;
  const background = { backgroundColor: cardFill };
  // Overprint band under the bright hero ticket; quiet 1px hairline under paper roll tickets.
  const depth =
    face.state === 'blocked'
      ? styles.blockedEdge
      : isHero
        ? { borderBottomWidth: 6, borderBottomColor: deepOf(stock) }
        : styles.midEdge;

  if (size === 'slim') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => onPress(evaluation)}
        style={({ pressed }) => [styles.slim, background, pressed && styles.pressed]}
      >
        <Seam />
        <View style={[styles.grow, styles.identity]}>
          <Text style={styles.slimName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.slimVerdict} numberOfLines={2}>
            <Text style={styles.stampWord}>{face.stamp}. </Text>
            {face.verdict}
          </Text>
        </View>
        {figureNode}
      </Pressable>
    );
  }

  const holeSize = size === 'big' ? 42 : 34;
  const keyOf = (code: string) => `${benefit.id}:${code}`;
  const punchable = (hole: (typeof face.holes)[number]) =>
    hole.state === 'open' || punched.has(keyOf(hole.code));
  // The stub: torn off along a perforation, notched at both edges like a real ticket.
  // Rendered as a sibling of the main Pressable so punchable holes never nest a
  // <button> inside another <button> on web.
  const rail = face.holes.length > 0 && (
    <View style={styles.rail}>
      <Seam />
      <View style={[styles.notch, styles.notchStart]} />
      <View style={[styles.notch, styles.notchEnd]} />
      {face.holes.map((hole) => (
        <View key={hole.code} style={styles.cell}>
          <Mark
            state={hole.state}
            size={holeSize}
            deep={isHero ? deepOf(stock) : ticket.rule}
            label={hole.label}
            onPunch={punchable(hole) ? () => punch(keyOf(hole.code)) : null}
          />
          <Text style={styles.cellLabel} numberOfLines={2}>
            {hole.label}
          </Text>
        </View>
      ))}
    </View>
  );

  const identity = (
    <>
      <Text style={size === 'big' ? styles.nameBig : styles.name} numberOfLines={2}>
        {name}
      </Text>
      {place && (
        <Text style={styles.line} numberOfLines={1}>
          {place}
        </Text>
      )}
      <Text style={styles.line} numberOfLines={1}>
        {sourceLine}
      </Text>
    </>
  );

  return (
    <View style={[styles.ticketWrap, background, depth]}>
      <Seam />
      <PressDrop
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityActions={face.holes.filter(punchable).map((h) => ({
          name: h.code,
          label: h.state === 'open' ? `לנקב: ${h.label}` : `לבטל ניקוב: ${h.label}`,
        }))}
        onAccessibilityAction={(e) => punch(keyOf(e.nativeEvent.actionName))}
        onPress={() => onPress(evaluation)}
        style={styles.ticketBody}
      >
        {size === 'big' ? (
          <>
            <View style={styles.identity}>{identity}</View>
            <View style={styles.bigRow}>
              <Text style={styles.verdictBig}>{face.verdict}</Text>
              {figureNode}
            </View>
          </>
        ) : (
          <>
            <View style={styles.midRow}>
              <View style={[styles.identity, styles.grow]}>{identity}</View>
              {figureNode}
            </View>
            <Text style={styles.verdict}>{face.verdict}</Text>
          </>
        )}
      </PressDrop>
      {rail}
    </View>
  );
});

const styles = StyleSheet.create({
  ticketWrap: {},
  midEdge: { borderBottomWidth: border.hairline, borderBottomColor: ticket.rule },
  blockedEdge: { borderBottomWidth: border.hairline, borderBottomColor: ticket.ground },
  ticketBody: {
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s12,
  },
  pressed: { opacity: 0.88 },
  /* The hole drops onto its wall on press. */
  pressedDown: { transform: [{ translateY: 2 }] },
  grow: { flex: 1, minWidth: 0 },
  /* flex-start so a Latin or number-only line aligns with a Hebrew one: see ui.tsx. */
  identity: { alignItems: 'flex-start', gap: 2 },
  midRow: { flexDirection: 'row', alignItems: 'flex-start', columnGap: space.s12 },
  bigRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    columnGap: space.s12,
    marginTop: space.s2,
  },

  nameBig: { fontFamily: fonts.textBold, fontSize: 28, lineHeight: 34, color: ticket.ink },
  name: { fontFamily: fonts.textBold, fontSize: 20, lineHeight: 26, color: ticket.onGround },
  line: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 19, color: ticket.ink2 },

  figureCol: { alignItems: 'flex-end', flexShrink: 0 },
  figureStamp: {
    minWidth: 84,
    paddingHorizontal: space.s12,
    paddingVertical: space.s2,
    alignItems: 'center',
    borderBottomWidth: 4,
  },
  figure: { fontFamily: fonts.display, color: ticket.ink, fontVariant: ['tabular-nums', 'lining-nums'] },
  unit: { fontFamily: fonts.textMedium, fontSize: 13.5, lineHeight: 17, color: ticket.ink2 },
  unitOnStamp: { fontSize: 12.5, lineHeight: 16, color: ticket.ink },

  verdict: {
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 22,
    color: ticket.onGround,
    marginTop: space.s2,
  },
  verdictBig: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 28,
    color: ticket.ink,
    marginBottom: space.s1,
  },

  rail: {
    flexDirection: 'row',
    columnGap: space.s1,
    paddingHorizontal: space.s3,
    paddingTop: space.s12,
    paddingBottom: space.s12,
  },
  /* Half off the ticket's edge, in the ground colour: a bite out of the stock. */
  notch: {
    position: 'absolute',
    top: -11,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: ticket.ground,
  },
  notchStart: { left: -11 },
  notchEnd: { right: -11 },
  /* A quarter of the row whatever the count, so holes line up from ticket to ticket. */
  cell: { width: '24%', alignItems: 'center', rowGap: space.s1 },
  cellLabel: {
    fontFamily: fonts.latinText,
    fontSize: 12.5,
    lineHeight: 15,
    color: ticket.ink,
    textAlign: 'center',
  },

  /* The deep top edge is the hole's wall, seen at an angle. */
  hole: { backgroundColor: ticket.ground, borderTopWidth: 5 },
  open: {
    backgroundColor: ticket.punch,
    borderWidth: 3,
    borderColor: ticket.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: { fontFamily: fonts.display, fontSize: 24, lineHeight: 26, color: ticket.ink },
  bad: { borderWidth: 3, borderColor: ticket.void, alignItems: 'center', justifyContent: 'center' },
  badBar: { height: 3, backgroundColor: ticket.void, transform: [{ rotate: '45deg' }] },

  slim: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: space.s12,
    paddingHorizontal: space.s3,
    paddingVertical: space.s12,
  },
  slimName: { fontFamily: fonts.text, fontSize: 19, lineHeight: 24, color: ticket.ink },
  slimVerdict: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 18, color: ticket.void },
  stampWord: { fontFamily: fonts.display, color: ticket.void },
});
