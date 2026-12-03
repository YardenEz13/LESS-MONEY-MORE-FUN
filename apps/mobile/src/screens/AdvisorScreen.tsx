import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import type { Evaluation, UserProfile } from '@sbr/core';
import { Ticket, stockFor } from '../components/Ticket';
import { GhostButton, Panel, PrimaryButton, ScreenHeader, Section, Text } from '../components/ui';
import { askAdvisor, isAdvisorConfigured, type AdvisorAnswer } from '../services/advisor';
import { ownedProgramIds } from '../services/catalog';
import { border, colors, deepOf, space, ticket, type, webInputReset } from '../theme';

const EXAMPLES = [
  'איפה הכי משתלם לתדלק?',
  'אני צריך לקנות מצרכים לשבת',
  'משהו לארוחת ערב עם הילדים',
];

interface Props {
  profile: UserProfile;
  onSelect: (evaluation: Evaluation) => void;
  onBack: () => void;
}

/**
 * Ask in Hebrew, get an answer drawn from benefits you already hold.
 *
 * The ticket under the answer is the same `Ticket` the roll uses, on purpose:
 * the advisor is a way *into* the catalog, not a second source of truth with its
 * own idea of what a benefit says.
 */
export function AdvisorScreen({ profile, onSelect, onBack }: Props) {
  const [question, setQuestion] = useState('');
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AdvisorAnswer | null>(null);

  const configured = isAdvisorConfigured();
  const owned = useMemo(() => ownedProgramIds(profile.program_ids), [profile.program_ids]);

  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || pending) return;
    setQuestion(trimmed);
    setPending(true);
    setError(null);
    setResult(null);
    try {
      setResult(await askAdvisor(trimmed, profile));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader eyebrow="שאל אותי" title="מה משתלם עכשיו" onBack={onBack} />

        <View style={styles.ask}>
          <TextInput
            value={question}
            onChangeText={setQuestion}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            editable={configured && !pending}
            placeholder="למשל: איפה הכי משתלם לתדלק?"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              !configured && styles.inputDisabled,
              focused && configured && styles.inputFocused,
              webInputReset,
            ]}
            multiline
            textAlign="right"
            onSubmitEditing={() => void ask(question)}
            accessibilityLabel="שאלה לעוזר"
          />
          <PrimaryButton
            label={pending ? 'חושב…' : 'שאל'}
            disabled={pending || !question.trim() || !configured}
            onPress={() => void ask(question)}
          />
        </View>

        {!configured && (
          <Panel>
            <Text style={type.displaySmall}>העוזר החכם כבוי בגרסה זו</Text>
            <Text style={type.small}>
              אין שרת עוזר מוגדר בחבילה הזו, כדי לא לכלול מפתחות API באפליקציה. כל שאר המסכים
              והחיפוש בקטלוג עובדים כרגיל ובאופן מקומי.
            </Text>
            <Text selectable style={styles.configNote}>
              EXPO_PUBLIC_ADVISOR_URL · EXPO_PUBLIC_GEMINI_API_KEY
            </Text>
          </Panel>
        )}

        {configured && !result && !pending && (
          <Section eyebrow="דוגמאות לשאלות">
            <View style={styles.examples}>
              {EXAMPLES.map((example) => (
                <GhostButton key={example} label={example} onPress={() => void ask(example)} />
              ))}
            </View>
          </Section>
        )}

        {pending && (
          <View style={styles.pending}>
            <ActivityIndicator color={ticket.good} />
            <Text style={type.caption}>מחפש בין ההטבות שלך…</Text>
          </View>
        )}

        {error && (
          <Panel style={styles.errorPanel}>
            <Text style={[type.small, styles.errorText]}>{error}</Text>
          </Panel>
        )}

        {result && (
          <>
            <Panel style={styles.answer}>
              <Text style={styles.answerText}>{result.answer}</Text>
              {result.caveat && <Text style={styles.caveat}>שים לב · {result.caveat}</Text>}
            </Panel>

            {result.best && (
              <Section eyebrow="ההמלצה">
                <Ticket
                  evaluation={result.best}
                  size="big"
                  stock={stockFor(result.best.benefit.program_id, owned)}
                  onPress={onSelect}
                />
              </Section>
            )}

            {result.runnerUp && (
              <Section eyebrow="חלופה">
                <Ticket
                  evaluation={result.runnerUp}
                  size="mid"
                  stock={stockFor(result.runnerUp.benefit.program_id, owned)}
                  onPress={onSelect}
                />
              </Section>
            )}

            <Text style={styles.footnote}>
              התשובה נוסחה על ידי Gemini מתוך ההטבות שכבר יש לך. הדירוג עצמו נעשה במכשיר, לפי
              התנאים בתקנון — ומה שלא כתוב שם לא הופך לטובת ההטבה.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  content: { paddingBottom: space.s6, gap: space.s3 },
  ask: { paddingHorizontal: space.s3, gap: space.s2 },
  input: {
    ...type.body,
    backgroundColor: ticket.ground2,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    paddingHorizontal: space.s3,
    paddingVertical: space.s3 - 4,
    minHeight: 76,
    textAlignVertical: 'top',
    writingDirection: 'rtl',
  },
  inputFocused: {
    backgroundColor: ticket.ground,
    borderColor: ticket.ink,
    borderWidth: border.rule,
  },
  inputDisabled: {
    backgroundColor: ticket.ground2,
    borderColor: ticket.rule,
    opacity: 0.65,
  },
  configNote: {
    ...type.micro,
    fontFamily: 'monospace',
    color: ticket.onGround2,
    backgroundColor: ticket.ground3,
    paddingHorizontal: space.s2,
    paddingVertical: space.s1,
    writingDirection: 'ltr',
    alignSelf: 'flex-start',
  },
  examples: { paddingHorizontal: space.s3, gap: space.s2, alignItems: 'flex-start' },
  pending: { paddingVertical: space.s4, alignItems: 'center', gap: space.s2 },
  errorPanel: { backgroundColor: '#F2E0E0' },
  errorText: { color: colors.cardRedText },
  /* The answer is the one bone ticket on the screen: ink on a stock, like a benefit. */
  answer: {
    backgroundColor: colors.surfacePlate,
    borderBottomWidth: 5,
    borderBottomColor: deepOf(colors.surfacePlate),
  },
  answerText: { ...type.lead, color: colors.textInverse },
  caveat: { ...type.small, color: colors.textMutedInverse },
  footnote: { ...type.caption, marginHorizontal: space.s3 },
});
