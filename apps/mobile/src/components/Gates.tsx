import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Gate } from '@sbr/core';
import { Text } from './ui';
import {
  colors,
  fonts,
  gateTone,
  gateVerdict,
    space,
  ticket,
  type,
  type GateTone,
} from '../theme';

/** Yellow is for errands; a caveat you can't act on gets the quiet tone. */
function toneFor(gate: Gate): GateTone {
  if (gate.state === 'blocked') return 'blocked';
  if (gate.state === 'met') return 'met';
  return gate.actionable ? 'action' : 'note';
}

/**
 * The verdict word sits on paper, not on the card, so it cannot use the card's
 * own fill: `cardYellow` is a 1.7:1 text colour and no size fixes that. Each
 * tone names the darkest member of its family that still reads as that family.
 */
const VERDICT_CHIP: Record<GateTone, { bg: string; border: string; fg: string }> = {
  met: { bg: colors.surfaceMetTint, border: ticket.good, fg: ticket.good },
  action: { bg: colors.surfaceActionTint, border: ticket.gold, fg: ticket.gold },
  note: { bg: ticket.ground2, border: ticket.rule, fg: ticket.onGround2 },
  blocked: { bg: colors.surfaceBlockedTint, border: colors.cardRedText, fg: colors.cardRedText },
};

/**
 * The expanded form on the detail screen: one row per gate, ordered so the
 * thing standing between you and the discount is the first thing you read.
 *
 * The marker is a round mark, the shape the roll's holes have; the verdict tag
 * carries the ruling in words so meaning never relies on colour alone.
 */
export function GateList({ gates }: { gates: readonly Gate[] }) {
  if (gates.length === 0) {
    return (
      <View style={[styles.row, styles.noGatesRow]}>
        <Text style={[type.bodyStrong, { color: colors.textInverse }]}>
          התקנון לא מציב תנאים נוספים על ההטבה הזו.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {gates.map((gate, index) => {
        const key = toneFor(gate);
        const tone = gateTone[key];
        const chip = VERDICT_CHIP[key];
        return (
          <View key={gate.code} style={[styles.row, index === gates.length - 1 && styles.rowLast]}>
            <View style={[styles.marker, { backgroundColor: tone.bg, borderColor: tone.border }]}>
              <Text style={[styles.markerNumber, { color: tone.fg }]}>{index + 1}</Text>
            </View>
            <View style={styles.rowText}>
              <View style={styles.rowHead}>
                <Text style={[type.bodyStrong, styles.rowLabel]}>{gate.label}</Text>
                <View style={[styles.verdictTag, { backgroundColor: chip.bg, borderColor: chip.border }]}>
                  <Text style={[styles.verdictText, { color: chip.fg }]}>{gateVerdict[key]}</Text>
                </View>
              </View>
              <Text style={[type.small, styles.rowDetail]}>{gate.detail}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Denominator line: "7 תנאים · 2 עליך · 2 מתקיימים".
 *
 * Counts only what the reader can act on or rely on. Caveats — no stacking,
 * excluded categories — are listed below but not tallied here; a number that
 * lumps "top up your basket" together with "excludes tobacco" tells you
 * nothing about whether you can use the benefit.
 */
export function gateSummary(gates: readonly Gate[]): string {
  if (gates.length === 0) return 'ללא תנאים בתקנון';
  const met = gates.filter((g) => g.state === 'met').length;
  const actions = gates.filter((g) => g.state === 'pending' && g.actionable).length;
  const blocked = gates.filter((g) => g.state === 'blocked').length;
  const parts = [`${gates.length} תנאים`];
  if (blocked > 0) parts.push(`${blocked} חוסמים`);
  if (actions > 0) parts.push(`${actions} עליך`);
  if (met > 0) parts.push(`${met} מתקיימים`);
  return parts.join(' · ');
}

const styles = StyleSheet.create({
  list: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: ticket.rule,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s12,
    paddingVertical: space.s12,
    paddingHorizontal: space.s3,
    borderBottomWidth: 1,
    borderBottomColor: ticket.rule,
  },
  rowLast: { borderBottomWidth: 0 },
  noGatesRow: {
    backgroundColor: colors.surfacePrimary,
    borderBottomWidth: 0,
    paddingVertical: space.s3,
  },
  /* A round mark, the same shape as the holes on the roll's tickets. */
  marker: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  markerNumber: { fontFamily: fonts.display, fontSize: 21, lineHeight: 24 },
  /* flex-start so a number-only label ("₪300+") aligns with a Hebrew one — see ui.tsx. */
  rowText: { flex: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: space.s2,
  },
  rowLabel: { flexShrink: 1 },
  rowDetail: { color: ticket.onGround2 },
  verdictTag: {
    paddingHorizontal: space.s2,
    paddingVertical: 2,
    borderWidth: 1,
    flexShrink: 0,
  },
  verdictText: {
    fontFamily: fonts.textMedium,
    fontSize: 12,
    lineHeight: 16,
  },
});
