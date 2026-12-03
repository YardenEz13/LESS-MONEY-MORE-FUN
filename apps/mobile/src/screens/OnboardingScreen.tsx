import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { matchesQuery, type Program, type UserProfile } from '@sbr/core';
import { Crest } from '../components/Kit';
import { PrimaryButton, ScreenHeader, SearchField, Section, Text } from '../components/ui';
import { benefits, programs } from '../services/catalog';
import { toggleProgram } from '../state/profile';
import { border, colors, fonts, space, ticket, type } from '../theme';

/**
 * `public` is deliberately absent. It is granted to everyone rather than
 * chosen, and the `order` below is what decides which sections render — a
 * category with no title here simply cannot appear on this screen.
 */
const SECTION_TITLES: Partial<Record<Program['category'], string>> = {
  credit_card: 'כרטיסי אשראי',
  employer_club: 'מועדוני מעסיק וארגון',
  retail_club: 'מועדוני קמעונאות',
};

interface Props {
  profile: UserProfile;
  onChange: (profile: UserProfile) => void;
  onDone: () => void;
}

/**
 * The 60-second onboarding: tap what you hold, done. The copy leads with what
 * we *don't* ask for, because that's the unusual part and the reason someone
 * would trust this screen at all.
 */
export function OnboardingScreen({ profile, onChange, onDone }: Props) {
  const sections = useMemo(() => {
    // Only clubs the catalog can actually pay off on.
    //
    // The program list is generated from every discount list easy publishes,
    // which is far more clubs than we hold benefits for. Offering one with
    // nothing behind it is a promise the app cannot keep: the user ticks it,
    // and their list is no longer than before. A program reappears here the
    // moment a reviewed benefit ships for it, so this needs no maintenance.
    const withBenefits = new Set(benefits.map((b) => b.program_id));
    const offered = programs.filter(
      (p) => withBenefits.has(p.id) || (p.parent_id && withBenefits.has(p.parent_id)),
    );
    const order: Program['category'][] = ['credit_card', 'employer_club', 'retail_club'];
    return order.map((category) => ({
      category,
      items: offered.filter((p) => p.category === category),
    }));
  }, []);

  const [query, setQuery] = useState('');

  // Filtered after the sections are built, so a club keeps its section heading
  // when it is the only match — "which kind of thing is this" is most of what a
  // name like מפתח or יחד tells you.
  const shownSections = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          items: section.items.filter((p) => matchesQuery([p.name, p.hint], query)),
        }))
        .filter((section) => section.items.length > 0),
    [sections, query],
  );
  const matchCount = shownSections.reduce((n, s) => n + s.items.length, 0);

  const selected = profile.program_ids.length;

  return (
    <View style={styles.screen}>
      <ScreenHeader eyebrow="הגדרה חד-פעמית" title="מה יש לך בארנק?">
        <View style={[styles.countPill, selected > 0 && styles.countPillActive]}>
          <Text style={[styles.countFigure, selected > 0 && styles.countFigureActive]}>
            {selected}
          </Text>
          <Text style={[styles.countLabel, selected > 0 && styles.countLabelActive]}>
            {selected === 1 ? 'מועדון נבחר' : 'מועדונים נבחרו'}
          </Text>
        </View>
      </ScreenHeader>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <Text style={styles.introText}>
            סמן את המועדונים והכרטיסים שברשותך. בלי ת״ז, בלי סיסמה ובלי מספר כרטיס — הסימון נשמר
            במכשיר שלך בלבד.
          </Text>
        </View>

        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="חיפוש מועדון או כרטיס"
          resultCount={matchCount}
        />

        {matchCount === 0 && query.trim() !== '' && (
          <View style={styles.intro}>
            <Text style={type.body}>
              {`לא נמצא מועדון שמתאים ל״${query.trim()}״. מוצגים כאן רק מועדונים שיש להם הטבות בקטלוג.`}
            </Text>
          </View>
        )}

        {shownSections.map((section) => (
          <Section key={section.category} eyebrow={SECTION_TITLES[section.category] ?? ''}>
            <View style={styles.sectionList}>
              {section.items.map((program) => (
                <ProgramRow
                  key={program.id}
                  program={program}
                  selected={profile.program_ids.includes(program.id)}
                  onPress={() => onChange(toggleProgram(profile, program.id))}
                />
              ))}
            </View>
          </Section>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <PrimaryButton
          label={selected === 0 ? 'סמן לפחות מועדון אחד' : `סיימתי · ${selected} נבחרו`}
          disabled={selected === 0}
          onPress={onDone}
        />
      </View>
    </View>
  );
}

function ProgramRow({
  program,
  selected,
  onPress,
}: {
  program: Program;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      /* aria-checked, not accessibilityState — see the note in components/ui. */
      aria-checked={selected}
      accessibilityLabel={program.name}
      onPress={onPress}
      style={({ pressed }) => [
        styles.programRow,
        selected && styles.programRowSelected,
        pressed && styles.programRowPressed,
      ]}
    >
      <View style={[styles.box, selected && styles.boxOn]}>
        {selected && <Text style={styles.check}>✓</Text>}
      </View>
      <View style={styles.rowText}>
        <Text style={type.bodyStrong}>{program.name}</Text>
        {program.hint && <Text style={type.caption}>{program.hint}</Text>}
      </View>
      {/* The crest sits on the trailing edge so the leading checkbox stays uncluttered. */}
      <Crest programId={program.id} size={26} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  content: { paddingTop: space.s1, paddingBottom: space.s5, gap: space.s3 - 4 },
  intro: { paddingHorizontal: space.s3, gap: space.s2 },
  introText: { ...type.small, color: ticket.onGround2 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.s1 + 2,
    paddingHorizontal: space.s2 + 2,
    paddingVertical: space.s1,
    backgroundColor: ticket.ground2,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
  },
  countPillActive: {
    backgroundColor: colors.surfacePrimary,
    borderColor: colors.surfacePrimary,
  },
  countFigure: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 24,
    color: ticket.onGround,
    fontVariant: ['tabular-nums', 'lining-nums'],
    writingDirection: 'ltr',
  },
  countFigureActive: { color: ticket.ink },
  countLabel: { fontFamily: fonts.textMedium, fontSize: 13.5, lineHeight: 19, color: ticket.onGround2 },
  countLabelActive: { color: ticket.ink },
  sectionList: {
    borderTopWidth: border.hairline,
    borderColor: ticket.rule,
  },
  programRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3 - 4,
    minHeight: 56,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 2,
    borderBottomWidth: border.hairline,
    borderBottomColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
  programRowSelected: {
    backgroundColor: ticket.ground2,
    ...(Platform.OS === 'web'
      ? {
          borderRightWidth: border.marker,
          borderRightColor: colors.surfacePrimary,
          paddingRight: space.s3 - border.marker,
        }
      : {
          borderStartWidth: border.marker,
          borderStartColor: colors.surfacePrimary,
          paddingStart: space.s3 - border.marker,
        }),
  },
  programRowPressed: { backgroundColor: ticket.ground3 },
  /* flex-start so Latin club names ("Max") align with Hebrew ones — see ui.tsx. */
  rowText: { flex: 1, minWidth: 0, gap: 1, alignItems: 'flex-start' },
  box: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: ticket.muted,
    backgroundColor: ticket.ground,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  boxOn: { backgroundColor: colors.surfacePrimary, borderColor: ticket.ink },
  check: { color: colors.textInverse, fontFamily: fonts.textBold, fontSize: 13, lineHeight: 16 },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: space.s3,
    paddingVertical: space.s2 + 2,
    borderTopWidth: border.hairline,
    borderTopColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
});
