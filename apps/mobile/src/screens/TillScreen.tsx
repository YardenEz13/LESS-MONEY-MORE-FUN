import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { displayMerchantName, formatValue, ticketFace, type Evaluation } from '@sbr/core';
import { Crest, Seam } from '../components/Kit';
import { PrimaryButton, Text } from '../components/ui';
import { programNames } from '../services/catalog';
import { deepOf, fonts, space, stock as stocks, ticket, type } from '../theme';

interface Props {
  evaluation: Evaluation;
  /** The stock the ticket had on the roll. */
  stock: string;
  onClose: () => void;
  onRedeemed: () => void;
}

/**
 * Till mode: the benefit and nothing else, held up to the cashier.
 *
 * The whole screen is the ticket's stock, the name scales to fit without clipping,
 * the figure and its unit dominate the center, and a crisp paper card carries the
 * exact offer terms for the cashier. The verdict sits on an ink strip at the foot.
 */
export function TillScreen({ evaluation, stock, onClose, onRedeemed }: Props) {
  const { width } = useWindowDimensions();
  const { benefit, actionsRequired } = evaluation;
  const { figure, unit } = formatValue(benefit);
  const face = ticketFace(evaluation);
  const name = displayMerchantName(benefit.merchant_name);
  const club = programNames[benefit.program_id] ?? benefit.program_id;
  // Scale headline and figure cleanly to fit without clipping Hebrew descenders or digits.
  const nameSize = name.length > 24 ? 36 : name.length > 15 ? 44 : 52;
  const figureSize = Math.round(Math.min(width * 0.44, 176) * Math.min(1, 3.5 / [...figure].length));
  const figureRtl = /^[֐-׿]/.test(figure);
  const live = face.state !== 'blocked';
  const fill = live ? stock : ticket.dead;

  return (
    <View style={[styles.screen, { backgroundColor: fill }]}>
      <View style={styles.top}>
        <View style={styles.club}>
          <Crest programId={benefit.program_id} size={24} />
          <Text style={styles.clubName} numberOfLines={1}>
            {club}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="סגור"
          onPress={onClose}
          style={({ pressed }) => [
            styles.close,
            { borderBottomColor: deepOf(fill) },
            pressed && styles.pressedDown,
          ]}
        >
          <Text style={styles.closeMark}>×</Text>
        </Pressable>
      </View>

      <View style={styles.head}>
        <Text style={styles.kicker}>הראו בקופה</Text>
        <Text
          style={[styles.name, { fontSize: nameSize, lineHeight: Math.round(nameSize * 1.12) }]}
          numberOfLines={2}
        >
          {name}
        </Text>
      </View>

      <View style={styles.body}>
        <View style={styles.figureBlock}>
          <Text
            style={[
              styles.figure,
              {
                fontSize: figureSize,
                lineHeight: Math.round(figureSize * 1.02),
                writingDirection: figureRtl ? 'rtl' : 'ltr',
              },
            ]}
            numberOfLines={1}
          >
            {figure}
          </Text>
          <Text style={styles.unit}>{unit}</Text>
        </View>

        <View style={[styles.termsCard, { borderBottomColor: deepOf(fill) }]}>
          <Seam color={fill} />
          <Text style={styles.termsLabel}>פירוט ההטבה</Text>
          <Text style={styles.termsText} numberOfLines={4}>
            {benefit.conditions.raw_text_summary}
          </Text>
          {actionsRequired.length > 0 && (
            <Text style={styles.termsStep}>
              להכין מראש: {actionsRequired.map((g) => g.label).join(' · ')}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.strip}>
        <Text style={[styles.stripVerdict, !live && styles.stripVerdictBlocked]} numberOfLines={2}>
          {face.stamp ? `${face.stamp} · ` : ''}
          {face.verdict}
        </Text>
        {live && (
          <View style={styles.stripAction}>
            <PrimaryButton label="מימשתי" onPress={onRedeemed} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s2,
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
  },
  club: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', columnGap: space.s2 },
  clubName: { flexShrink: 1, fontFamily: fonts.textMedium, fontSize: 15, lineHeight: 22, color: ticket.ink },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ticket.ground,
    borderBottomWidth: 4,
    flexShrink: 0,
  },
  pressedDown: { transform: [{ translateY: 2 }] },
  closeMark: { fontFamily: fonts.textBold, fontSize: 24, lineHeight: 26, color: ticket.ink },
  head: { paddingHorizontal: space.s3, paddingTop: space.s3 + 4, alignItems: 'flex-start', gap: space.s1 },
  kicker: { fontFamily: fonts.textMedium, fontSize: 14, lineHeight: 20, color: ticket.ink2 },
  name: { fontFamily: fonts.display, color: ticket.ink },
  body: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s4,
    gap: space.s3,
  },
  figureBlock: { alignItems: 'flex-start', gap: 2 },
  figure: {
    fontFamily: fonts.display,
    color: ticket.ink,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  unit: { fontFamily: fonts.textBold, fontSize: 22, lineHeight: 28, color: ticket.ink2 },
  termsCard: {
    backgroundColor: ticket.ground,
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s3,
    gap: space.s1 + 2,
    alignItems: 'flex-start',
    borderBottomWidth: 5,
  },
  termsLabel: { ...type.micro, color: ticket.muted, fontFamily: fonts.textMedium },
  termsText: { ...type.bodyStrong, color: ticket.ink },
  termsStep: { ...type.small, color: ticket.gold, fontFamily: fonts.textMedium },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s3,
    backgroundColor: ticket.ink,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 4,
  },
  stripVerdict: { flex: 1, fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: stocks.mint },
  stripVerdictBlocked: { color: stocks.coral },
  stripAction: { width: 132 },
});
