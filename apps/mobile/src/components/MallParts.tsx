import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  displayMerchantName,
  REFERENCE_BASKET_ILS,
  type BlockerCode,
  type Combo,
  type Venue,
} from '@sbr/core';
import { Seam } from './Kit';
import { FadeIn } from './Motion';
import { Text, type Pointer } from './ui';
import { programNames, venues } from '../services/catalog';
import { fonts, space, ticket } from '../theme';

/** Blocked for a reason about this person's list, not about today: never shown. */
export const NEVER_LISTED: ReadonlySet<BlockerCode> = new Set<BlockerCode>([
  'program_not_owned',
  'muted',
  'low_confidence',
  // The automatic verifier retired it: a vanished page, self-contradicting
  // terms, or repeated reports. Not "not now" — not at all.
  'rejected',
]);

/** Bone: a combo belongs to two clubs, so it takes neither club's stock. */
const COMBO_STOCK = ticket.stocks[5];

/** A bare 0 reads as an empty place; when the fold under it holds offers, say so. */
export function countLabel(now: number, notNow: number): string {
  return now === 0 && notNow > 0 ? `0 עכשיו · ${notNow} לא עכשיו` : String(now);
}

/**
 * A stackable pair. Printed apart from a benefit: the figure is an *estimate of a
 * combination*, which is a weaker claim than a single ticket's, and the last line
 * says so rather than hiding it.
 */
export function ComboTicket({ combo, onPress }: { combo: Combo; onPress: () => void }) {
  const [first, second] = combo.parts;
  const firstName = displayMerchantName(first.benefit.merchant_name);
  const secondName = displayMerchantName(second.benefit.merchant_name);
  const estimate = `₪${Math.round(combo.estimatedSavingIls)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`שילוב הטבות ב${combo.merchantName}, חיסכון משוער ${Math.round(
        combo.estimatedSavingIls,
      )} שקלים`}
      onPress={onPress}
      style={({ pressed }) => [styles.combo, pressed && styles.pressed]}
    >
      <Seam />
      <View style={styles.comboTop}>
        <View style={styles.comboIdentity}>
          <Text style={styles.comboLine} numberOfLines={1}>
            אפשר לשלב ב{displayMerchantName(combo.merchantName)}
          </Text>
          <Text style={styles.comboName} numberOfLines={2}>
            {first.benefit.merchant_name === second.benefit.merchant_name
              ? `${programNames[first.benefit.program_id]} + ${programNames[second.benefit.program_id]}`
              : `${firstName} + ${secondName}`}
          </Text>
        </View>
        <View style={styles.comboFigureCol}>
          <Text style={styles.comboFigure} numberOfLines={1}>
            {estimate}
          </Text>
          <Text style={styles.comboLine}>
            {combo.isEstimate ? `יחד, בסל של ₪${REFERENCE_BASKET_ILS}` : 'יחד'}
          </Text>
        </View>
      </View>
      <Text style={styles.comboLine} numberOfLines={1}>
        {first.benefit.conditions.raw_text_summary}
      </Text>
      <Text style={styles.comboLine} numberOfLines={1}>
        {second.benefit.conditions.raw_text_summary}
      </Text>
      <Text style={styles.comboVerdict} numberOfLines={2}>
        {combo.confirmed
          ? 'שני התקנונים מתירים כפל · ההערכה לפי הסדר הפחות מיטיב'
          : combo.caveats.join(' · ')}
      </Text>
    </Pressable>
  );
}

/** The manual fallback: every tracked mall, tap to open or switch into it. */
export function VenueSheet({
  countAt,
  onChoose,
  onClose,
  selectedVenueId,
  title = 'איפה אתה עכשיו?',
}: {
  countAt: (venueId: string) => string;
  onChoose: (venue: Venue) => void;
  onClose: () => void;
  selectedVenueId?: string | null;
  title?: string;
}) {
  return (
    <FadeIn style={styles.sheet}>
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>{title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="סגור"
          onPress={onClose}
          hitSlop={12}
        >
          <Text style={styles.sheetClose}>סגור</Text>
        </Pressable>
      </View>
      <ScrollView style={styles.sheetList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {venues.map((v) => {
          const active = v.id === selectedVenueId;
          return (
            <Pressable
              key={v.id}
              accessibilityRole="button"
              accessibilityLabel={`${v.name}, ${v.city}`}
              aria-selected={active}
              onPress={() => onChoose(v)}
              style={({ pressed, hovered }: Pointer) => [
                styles.sheetRow,
                (active || pressed || hovered) && styles.sheetRowPressed,
              ]}
            >
              <View style={styles.sheetRowMeta}>
                <Text style={styles.sheetRowName} numberOfLines={1}>
                  {v.name}
                </Text>
                <Text style={styles.sheetRowCity} numberOfLines={1}>
                  {v.city}
                </Text>
              </View>
              <Text style={styles.sheetClose}>{countAt(v.id)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </FadeIn>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.86 },

  combo: {
    backgroundColor: COMBO_STOCK,
    paddingHorizontal: space.s3,
    paddingVertical: space.s3 - 2,
    gap: space.s1,
    alignItems: 'flex-start',
  },
  comboTop: { flexDirection: 'row', alignItems: 'flex-start', columnGap: space.s2 + 4, alignSelf: 'stretch' },
  comboIdentity: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  comboName: { fontFamily: fonts.text, fontSize: 22, lineHeight: 27, color: ticket.ink },
  comboLine: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 19, color: ticket.ink2 },
  comboFigureCol: { alignItems: 'flex-end', flexShrink: 0 },
  comboFigure: {
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 46,
    color: ticket.ink,
    writingDirection: 'ltr',
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  comboVerdict: { fontFamily: fonts.display, fontSize: 14, lineHeight: 19, color: ticket.ink, marginTop: space.s1 },

  sheet: { alignSelf: 'stretch', borderWidth: 1, borderColor: ticket.muted, backgroundColor: ticket.ground2 },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 2,
    borderBottomWidth: 1,
    borderBottomColor: ticket.rule,
  },
  sheetTitle: { fontFamily: fonts.display, fontSize: 17, lineHeight: 22, color: ticket.onGround },
  sheetClose: { fontFamily: fonts.latinText, fontSize: 14, color: ticket.onGround2 },
  sheetList: { maxHeight: 300 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s2,
    minHeight: 48,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2,
    borderBottomWidth: 1,
    borderBottomColor: ticket.rule,
  },
  sheetRowPressed: { backgroundColor: ticket.ground3 },
  sheetRowMeta: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  sheetRowName: { fontFamily: fonts.latinText, fontSize: 15, color: ticket.onGround },
  sheetRowCity: { fontFamily: fonts.latinText, fontSize: 12.5, lineHeight: 16, color: ticket.muted },
});
