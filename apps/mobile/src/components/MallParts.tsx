import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  displayMerchantName,
  REFERENCE_BASKET_ILS,
  type BlockerCode,
  type Combo,
  type Venue,
} from '@sbr/core';
import { Seam } from './Kit';
import { Text } from './ui';
import { programNames, venues } from '../services/catalog';
import { border, colors, deepOf, fonts, space, ticket } from '../theme';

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
      <View style={styles.comboParts}>
        <Text style={styles.comboLine} numberOfLines={1}>
          {first.benefit.conditions.raw_text_summary}
        </Text>
        <Text style={styles.comboLine} numberOfLines={1}>
          {second.benefit.conditions.raw_text_summary}
        </Text>
      </View>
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
    <View style={styles.sheet}>
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>{title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="סגור"
          onPress={onClose}
          hitSlop={12}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.sheetCloseAction}>סגור</Text>
        </Pressable>
      </View>
      <ScrollView
        style={styles.sheetList}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {venues.map((v, i) => {
          const active = v.id === selectedVenueId;
          return (
            <Pressable
              key={v.id}
              accessibilityRole="button"
              accessibilityLabel={`${v.name}, ${v.city}`}
              aria-selected={active}
              onPress={() => onChoose(v)}
              style={({ pressed }) => [
                styles.sheetRow,
                i === venues.length - 1 && styles.sheetRowLast,
                active && styles.sheetRowActive,
                pressed && styles.sheetRowPressed,
              ]}
            >
              <View style={styles.sheetRowMeta}>
                <Text style={[styles.sheetRowName, active && styles.sheetRowNameActive]} numberOfLines={1}>
                  {v.name}
                </Text>
                <Text style={styles.sheetRowCity} numberOfLines={1}>
                  {v.city}
                </Text>
              </View>
              <View style={[styles.sheetCountPill, active && styles.sheetCountPillActive]}>
                <Text style={[styles.sheetCount, active && styles.sheetCountActive]}>{countAt(v.id)}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.86 },

  combo: {
    backgroundColor: COMBO_STOCK,
    borderBottomWidth: 5,
    borderBottomColor: deepOf(COMBO_STOCK),
    paddingHorizontal: space.s3,
    paddingVertical: space.s3,
    gap: space.s2,
    alignItems: 'flex-start',
  },
  comboTop: { flexDirection: 'row', alignItems: 'flex-start', columnGap: space.s2 + 4, alignSelf: 'stretch' },
  comboIdentity: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 2 },
  comboName: { fontFamily: fonts.textBold, fontSize: 21, lineHeight: 26, color: ticket.ink },
  comboLine: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 19, color: ticket.ink2 },
  comboParts: {
    alignSelf: 'stretch',
    paddingTop: space.s2,
    borderTopWidth: border.hairline,
    borderTopColor: colors.borderOnPlate,
    gap: 2,
    alignItems: 'flex-start',
  },
  comboFigureCol: { alignItems: 'flex-end', flexShrink: 0 },
  comboFigure: {
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 44,
    color: ticket.ink,
    writingDirection: 'ltr',
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  comboVerdict: { fontFamily: fonts.display, fontSize: 15, lineHeight: 20, color: ticket.ink },

  sheet: {
    alignSelf: 'stretch',
    borderWidth: border.hairline,
    borderColor: ticket.onGround,
    backgroundColor: ticket.ground2,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 2,
    borderBottomWidth: border.hairline,
    borderBottomColor: ticket.rule,
    backgroundColor: ticket.ground3,
  },
  sheetTitle: { fontFamily: fonts.display, fontSize: 18, lineHeight: 22, color: ticket.onGround },
  sheetCloseAction: {
    fontFamily: fonts.textMedium,
    fontSize: 14,
    color: ticket.onGround,
    textDecorationLine: 'underline',
  },
  sheetList: { maxHeight: 300 },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s2,
    minHeight: 50,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2,
    borderBottomWidth: border.hairline,
    borderBottomColor: ticket.rule,
  },
  sheetRowLast: { borderBottomWidth: 0 },
  sheetRowActive: {
    backgroundColor: ticket.ground,
    ...(Platform.OS === 'web'
      ? {
          borderRightWidth: border.marker,
          borderRightColor: colors.surfaceAccent,
          paddingRight: space.s3 - border.marker,
        }
      : {
          borderStartWidth: border.marker,
          borderStartColor: colors.surfaceAccent,
          paddingStart: space.s3 - border.marker,
        }),
  },
  sheetRowPressed: { backgroundColor: ticket.ground3 },
  sheetRowMeta: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 1 },
  sheetRowName: { fontFamily: fonts.textMedium, fontSize: 15, lineHeight: 20, color: ticket.onGround },
  sheetRowNameActive: { fontFamily: fonts.textBold },
  sheetRowCity: { fontFamily: fonts.latinText, fontSize: 12.5, lineHeight: 16, color: ticket.muted },
  sheetCountPill: {
    paddingHorizontal: space.s2,
    paddingVertical: 2,
    backgroundColor: ticket.ground3,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
  },
  sheetCountPillActive: {
    backgroundColor: colors.surfaceAccent,
    borderColor: colors.surfaceAccent,
  },
  sheetCount: {
    fontFamily: fonts.textMedium,
    fontSize: 13,
    lineHeight: 18,
    color: ticket.onGround2,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  sheetCountActive: { color: ticket.ink },
});
