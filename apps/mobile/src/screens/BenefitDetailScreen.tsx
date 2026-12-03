import React from 'react';
import { Linking, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  extractHostname,
  formatLastVerified,
  formatSaving,
  formatValue,
  type Evaluation,
} from '@sbr/core';
import { GateList, gateSummary } from '../components/Gates';
import { Crest, Seam } from '../components/Kit';
import { GhostButton, ListRow, Panel, PrimaryButton, ScreenHeader, Section, Text } from '../components/ui';
import { programNames, programsById } from '../services/catalog';
import { border, colors, fonts, space, ticket, type } from '../theme';

interface Props {
  evaluation: Evaluation;
  /** The stock the ticket had on the roll, so the colour carries across the tap. */
  stock: string;
  isMuted: boolean;
  isRejected: boolean;
  onReport: () => void;
  onBack: () => void;
  onRedeemed: () => void;
  onTill: () => void;
  onToggleMute: () => void;
}

export function BenefitDetailScreen({
  evaluation,
  stock,
  isMuted,
  isRejected,
  onReport,
  onBack,
  onRedeemed,
  onTill,
  onToggleMute,
}: Props) {
  const { width } = useWindowDimensions();
  const { benefit, gates, actionsRequired } = evaluation;
  const { figure, unit } = formatValue(benefit);
  const saving = formatSaving(evaluation);
  // Scale the hero figure cleanly to the viewport width without clipping off-edge.
  const bigSize = Math.round(Math.min(width * 0.34, 132) * Math.min(1, 3.5 / [...figure].length));
  const figureRtl = /^[֐-׿]/.test(figure);

  // Where this came from, in two parts, because they are two different claims.
  // `source_url` is the page we actually read — for 2731 of 2763 benefits that
  // is easy.co.il, a directory, not the club's own terms. The club's catalog is
  // where the binding version lives. Naming the listing host rather than just
  // offering a button matters: "we read this on a directory" and "we read this
  // on max.co.il" deserve different amounts of trust, and only one of them is
  // the issuer.
  const listing = extractHostname(benefit.source_url) ?? benefit.source_url;
  const club = programsById.get(benefit.program_id);
  const clubLabel = programNames[benefit.program_id] ?? benefit.program_id;
  const verifiedLabel = formatLastVerified(benefit);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Title first with club byline underneath — avoids an inert eyebrow above
            the head and eliminates echoing the club name a second time in the strip. */}
        <ScreenHeader title={benefit.merchant_name} onBack={onBack}>
          <View style={styles.clubByline}>
            <Crest programId={benefit.program_id} size={20} />
            <Text style={styles.clubBylineText}>{clubLabel}</Text>
          </View>
        </ScreenHeader>

        {/* The one bright element on the screen: full-bleed club stock with the
            discount figure, ready/action line, and perforated tear seam. */}
        <View>
          <View style={[styles.till, { backgroundColor: stock }]}>
            <View style={styles.figureBlock}>
              <Text
                style={[
                  styles.bigFigure,
                  {
                    fontSize: bigSize,
                    lineHeight: Math.round(bigSize * 1.02),
                    writingDirection: figureRtl ? 'rtl' : 'ltr',
                  },
                ]}
                numberOfLines={1}
              >
                {figure}
              </Text>
              <View style={styles.unitRow}>
                <Text style={styles.tillUnit}>{unit}</Text>
                {saving && <Text style={styles.tillSaving}>· {saving}</Text>}
              </View>
            </View>
            <View style={styles.tillRule} />
            <Text style={styles.tillNote}>
              {actionsRequired.length === 0
                ? 'אין מה להכין מראש — אפשר ללכת לקופה'
                : actionsRequired.length === 1
                  ? actionsRequired[0]!.detail
                  : `להכין מראש: ${actionsRequired.map((g) => g.label).join(' · ')}`}
            </Text>
          </View>
          <View>
            <Seam />
          </View>
        </View>

        {/* Quiet monochrome facts strip: conditions count, steps on you, verification age. */}
        <View style={styles.strip}>
          <StripCell figure={String(gates.length)} label="תנאים" />
          <View style={styles.cellDivider} />
          <StripCell figure={String(actionsRequired.length)} label="צעדים עליך" />
          <View style={styles.cellDivider} />
          <StripCell figure={verifiedLabel} label="אימות" textValue />
        </View>

        <Section eyebrow={gateSummary(gates)}>
          <GateList gates={gates} />
        </Section>

        <Section eyebrow="לשון התקנון">
          <Panel>
            <Text style={type.body}>{benefit.conditions.raw_text_summary}</Text>
          </Panel>
        </Section>

        <Section eyebrow="מקור ואמינות">
          <View style={styles.trustList}>
            <TrustRow label="אימות אחרון" value={formatLastVerified(benefit)} />
            <TrustRow
              label="ציון חילוץ"
              value={`${benefit.confidence_score.toFixed(2)}${
                benefit.reviewed_by_human ? ' · אושר ידנית' : ''
              }`}
            />
            <TrustRow label="נקרא מתוך" value={listing} />
          </View>
          <View style={styles.linkActions}>
            <GhostButton
              label={`פתח את הדף ב-${listing}`}
              onPress={() => void Linking.openURL(benefit.source_url)}
            />
            {club?.catalog_url && (
              <GhostButton
                label={`התקנון אצל ${club.name}`}
                onPress={() => void Linking.openURL(club.catalog_url!)}
              />
            )}
          </View>
          <Text style={styles.disclaimer}>
            אנחנו לא מנחשים תנאים. מה שלא כתוב בתקנון מסומן כ״לא צוין״ ולא כ״אין הגבלה״.
            הדף שנקרא הוא מה שראינו; התקנון המחייב הוא של המועדון.
          </Text>

          {/* Placed with the source links rather than beside "I redeemed this":
              reporting is a claim that the catalog disagrees with the page above,
              so the two belong next to each other. */}
          <View style={styles.reportBlock}>
            {isRejected ? (
              <Text style={type.small}>
                דווח כשגוי. ההטבה הוסתרה ותוחזר לבדיקה בעדכון הקטלוג הבא.
              </Text>
            ) : (
              <GhostButton label="דווח על הטבה שגויה" tone="danger" onPress={onReport} />
            )}
          </View>
        </Section>
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton label="מצב קופה" onPress={onTill} />
        <GhostButton label="מימשתי" onPress={onRedeemed} style={styles.footerBtn} />
        <GhostButton
          label={isMuted ? 'בטל השתקה' : 'השתק'}
          onPress={onToggleMute}
          style={styles.footerBtn}
        />
      </View>
    </View>
  );
}

function StripCell({
  figure,
  label,
  textValue,
}: {
  figure: string;
  label: string;
  textValue?: boolean;
}) {
  return (
    <View style={styles.cell}>
      <Text
        style={textValue ? styles.cellText : styles.cellFigure}
        numberOfLines={textValue ? 2 : 1}
      >
        {figure}
      </Text>
      <Text style={styles.cellLabel}>{label}</Text>
    </View>
  );
}

function TrustRow({ label, value }: { label: string; value: string }) {
  return (
    <ListRow>
      <Text style={[type.small, styles.trustLabel]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.trustValue]}>{value}</Text>
    </ListRow>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  content: { paddingBottom: space.s5, gap: space.s3 },
  clubByline: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  clubBylineText: { fontFamily: fonts.textMedium, fontSize: 14, lineHeight: 20, color: ticket.onGround2 },
  till: {
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s20,
    gap: space.s2,
    alignItems: 'flex-start',
  },
  figureBlock: { alignSelf: 'stretch', alignItems: 'flex-start', gap: 2 },
  bigFigure: {
    fontFamily: fonts.display,
    color: ticket.ink,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  unitRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s2 },
  tillUnit: { fontFamily: fonts.textBold, fontSize: 18, lineHeight: 24, color: ticket.ink },
  tillSaving: { fontFamily: fonts.textMedium, fontSize: 15, lineHeight: 20, color: ticket.ink2 },
  tillRule: { height: 1, alignSelf: 'stretch', backgroundColor: colors.borderOnStock, marginVertical: space.s1 },
  tillNote: { ...type.bodyStrong, color: ticket.ink },
  trustList: {
    borderTopWidth: border.hairline,
    borderColor: ticket.rule,
  },
  /**
   * The label is two fixed words and never earns a break; the value is the
   * variable half, so it is the one that gives. `minWidth: 0` is the part that
   * matters on web — without it a flex item cannot go below its own content
   * width, so an unbreakable value pushes the row past the screen instead of
   * wrapping inside it.
   */
  trustLabel: { flexShrink: 0, color: ticket.onGround2 },
  trustValue: { flex: 1, minWidth: 0, textAlign: 'left' },
  linkActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: space.s3,
    gap: space.s2,
  },
  reportBlock: {
    paddingHorizontal: space.s3,
    paddingTop: space.s1,
    alignItems: 'flex-start',
  },
  disclaimer: { ...type.caption, marginHorizontal: space.s3 },
  strip: {
    flexDirection: 'row',
    borderTopWidth: border.hairline,
    borderBottomWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground2,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.s12,
    paddingHorizontal: space.s2,
    gap: 2,
  },
  cellDivider: { width: border.hairline, backgroundColor: ticket.rule, alignSelf: 'stretch' },
  cellFigure: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 32,
    color: ticket.onGround,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  cellText: {
    fontFamily: fonts.textBold,
    fontSize: 13.5,
    lineHeight: 18,
    color: ticket.onGround,
    textAlign: 'center',
  },
  cellLabel: { fontFamily: fonts.latinText, fontSize: 12.5, lineHeight: 16, color: ticket.muted },
  footer: {
    flexDirection: 'row',
    alignItems: 'stretch',
    columnGap: space.s2,
    paddingHorizontal: space.s3,
    paddingVertical: space.s12,
    borderTopWidth: border.hairline,
    borderTopColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
  footerBtn: { alignSelf: 'stretch', justifyContent: 'center', minHeight: 54 },
});
