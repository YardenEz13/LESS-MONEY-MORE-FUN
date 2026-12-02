import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { Evaluation } from '@sbr/core';
import { Ticket, stockFor } from '../components/Ticket';
import { GhostButton, Panel, PrimaryButton, ScreenHeader, Text } from '../components/ui';
import type { ShareResult } from '../services/shareIntent';
import { border, space, ticket, type } from '../theme';

interface Props {
  result: ShareResult;
  onSelect: (evaluation: Evaluation) => void;
  onClose: () => void;
  /** Start watching the shared page's price. */
  onWatch: (url: string) => void;
}

/**
 * What you see a second after hitting Share in a mobile checkout. The channel
 * is pinned to online upstream, so anything shown here is genuinely usable on
 * this site — no "valid in stores only" teases.
 */
export function ShareResultScreen({ result, onSelect, onClose, onWatch }: Props) {
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {result.kind === 'match' ? (
          <>
            <ScreenHeader eyebrow={result.match.hostname} title={result.match.merchantName} />
            <Text style={styles.lede}>
              {result.match.evaluations.length === 1 ? (
                'הטבה אחת תקפה לקנייה באתר הזה.'
              ) : (
                <>
                  <Text style={styles.figureInline}>{result.match.evaluations.length}</Text>
                  {'  '}הטבות תקפות לקנייה באתר הזה, הטובה ביותר למעלה.
                </>
              )}
            </Text>
            {result.match.evaluations.map((evaluation, i) => (
              <Ticket
                key={evaluation.benefit.id}
                evaluation={evaluation}
                size={i === 0 ? 'big' : 'mid'}
                // No wallet here, so the stock follows the club alone.
                stock={stockFor(evaluation.benefit.program_id, [])}
                onPress={onSelect}
              />
            ))}
          </>
        ) : result.kind === 'no_benefits' ? (
          <>
            <ScreenHeader eyebrow={result.hostname} title={result.merchantName} />
            <Panel>
              <Text style={type.displaySmall}>אין כאן הטבה תקפה</Text>
              <Text style={type.small}>
                מזהים את האתר, אבל אף מועדון שסימנת לא נותן בו הטבה שתקפה לקנייה אונליין כרגע.
              </Text>
            </Panel>
          </>
        ) : (
          <>
            <ScreenHeader eyebrow="שיתוף" title="האתר לא בקטלוג" />
            <Panel>
              <Text style={type.displaySmall}>{result.hostname ?? 'לא זוהתה כתובת'}</Text>
              <Text style={type.small}>
                {result.hostname
                  ? 'הדומיין הזה עדיין לא ממופה לבית עסק. הוספה שלו לקטלוג היא התיקון הזול ביותר שאפשר לעשות כאן.'
                  : 'לא נמצאה כתובת אינטרנט בתוכן ששותף.'}
              </Text>
            </Panel>
          </>
        )}
        {/* Only offered when a page address came with the share: a watch with
            no page has no price to read. Says what it does, not "add". */}
        {result.sharedUrl && (
          <View style={styles.watch}>
            <GhostButton label="עקוב אחרי המחיר" onPress={() => onWatch(result.sharedUrl!)} />
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton label="סגור" tone="plate" onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  content: { paddingBottom: space.s5, gap: space.s3 },
  lede: { ...type.body, paddingHorizontal: space.s3 },
  figureInline: type.figureInline,
  watch: { paddingHorizontal: space.s3 },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 2,
    borderTopWidth: border.hairline,
    borderTopColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
});
