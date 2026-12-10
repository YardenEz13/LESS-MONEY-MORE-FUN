import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import {
  catalogIsStale,
  displayMerchantName,
  findCombos,
  hiddenBenefitIds,
  matchesQuery,
  rankBenefits,
  type Combo,
  type Coordinates,
  type Evaluation,
  type UserProfile,
} from '@sbr/core';
import { ComboTicket, countLabel, NEVER_LISTED, VenueSheet } from '../components/MallParts';
import { SwipeAway } from '../components/Gestures';
import { FadeIn, native, PressDrop, useCountUp } from '../components/Motion';
import { stockFor, Ticket, type TicketSize } from '../components/Ticket';
import { GhostButton, LivePill, SearchField, Text } from '../components/ui';
import {
  benefits,
  benefitsAtVenue,
  benefitsNear,
  merchantLine,
  nearestCatalogPlace,
  ownedProgramIds,
  programNames,
} from '../services/catalog';
import { isAdvisorConfigured } from '../services/advisor';
import { currentVenue } from '../services/geofencing';
import { usePunches } from '../state/punches';
import { border, colors, fonts, space, stock, ticket, useCompact } from '../theme';

/**
 * How far "here" reaches when the fix lands outside every mall.
 *
 * ponytail: one fixed radius. 500m is roughly a five-minute walk and keeps a
 * Tel Aviv high street from returning half the city — 2258 of the 3925
 * catalogued branches are in Tel Aviv alone. Make it a setting when someone
 * driving complains, not before.
 */
const WALKING_RADIUS_M = 500;

type Row =
  | { kind: 'head'; key: string; title: string; count: number }
  | { kind: 'ticket'; key: string; evaluation: Evaluation; size: TicketSize }
  | { kind: 'combo'; key: string; combo: Combo }
  | { kind: 'empty'; key: string }
  | { kind: 'fold'; key: string; count: number };

interface Props {
  profile: UserProfile;
  geofenceStatus: string;
  geofenceActive: boolean;
  onSelect: (evaluation: Evaluation) => void;
  onOpenMall: (venueId?: string) => void;
  onOpenSettings: () => void;
  onOpenStats: () => void;
  onOpenAdvisor: () => void;
  onOpenWatch: () => void;
  /** Mute or unmute one benefit; the same call undoes itself. */
  onToggleMute: (benefitId: string) => void;
}

export function HomeScreen({
  profile,
  geofenceStatus,
  geofenceActive,
  onSelect,
  onOpenMall,
  onOpenSettings,
  onOpenStats,
  onOpenAdvisor,
  onOpenWatch,
  onToggleMute,
}: Props) {
  const [query, setQuery] = useState('');
  const [foldOpen, setFoldOpen] = useState(false);

  /** A fix that landed outside every mall: still a place, just not a named one. */
  const [here, setHere] = useState<Coordinates | null>(null);
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);

  /** The ticket just swiped away, while its undo is still on offer. */
  const [undo, setUndo] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!undo) return;
    // Long enough to notice: once it goes, a muted ticket is out of every list.
    const timer = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(timer);
  }, [undo]);
  const hide = useCallback(
    (e: Evaluation) => {
      onToggleMute(e.benefit.id);
      setUndo({ id: e.benefit.id, name: displayMerchantName(e.benefit.merchant_name) });
    },
    [onToggleMute],
  );

  /** Scroll offset, on the native thread: drives the large title's collapse. */
  const scrollY = useRef(new Animated.Value(0)).current;
  const list = useRef<FlatList<Row>>(null);

  const locate = useCallback(async () => {
    setLocating(true);
    const where = await currentVenue();
    setLocating(false);
    if (!where.ok) {
      setPicking(true);
      return;
    }
    if (where.venue) {
      setHere(null);
      setPicking(false);
      onOpenMall(where.venue.id);
      return;
    }
    // Standing in no tracked mall is the normal case, not a failure: pin the
    // point and let the list answer from walking-distance branch coordinates.
    setHere(where.here);
  }, [onOpenMall]);

  /** Steps punched today: they decide which group a ticket sits in. */
  const { doneSteps } = usePunches();

  const owned = useMemo(() => ownedProgramIds(profile.program_ids), [profile.program_ids]);

  // Channel is left unset here: the user isn't at a till or in a checkout yet,
  // so an in-store-only benefit is a note rather than a blocker. Blocked rows are
  // kept this time, because "not now" is an answer worth folding, not hiding.
  const ranked = useMemo(() => {
    const mine = new Set(owned);
    return rankBenefits(
      benefits.filter((b) => mine.has(b.program_id)),
      { now: new Date(), ownedProgramIds: owned, mutedBenefitIds: hiddenBenefitIds(profile), doneSteps },
      { hideBlocked: false },
    );
  }, [owned, profile.muted_benefit_ids, profile.rejected_benefit_ids, doneSteps]);

  const evaluations = useMemo(() => ranked.filter((e) => e.status !== 'blocked'), [ranked]);
  const notNow = useMemo(
    () =>
      ranked.filter(
        (e) => e.status === 'blocked' && !e.blockers.some((b) => NEVER_LISTED.has(b.code)),
      ),
    [ranked],
  );

  // Checked against the whole catalog rather than the filtered list: the answer
  // is about the bundle's age, not about what this user happens to hold.
  const catalogStale = useMemo(() => catalogIsStale(benefits, new Date()), []);

  // Two offers on one purchase. Kept high in the roll because a combo is the one
  // thing a user cannot work out by scrolling — it only exists between two
  // tickets, never on either of them.
  const combos = useMemo(() => findCombos(evaluations, { limit: 2 }), [evaluations]);

  // Readiness is "nothing left to do", not "no caveats at all" — see Gate
  // in @sbr/core. Counting caveats here would make the number permanently 0.
  const readyCount = useMemo(
    () => evaluations.filter((e) => e.actionsRequired.length === 0).length,
    [evaluations],
  );

  const hereIds = useMemo(() => {
    if (here) return new Set(benefitsNear(here, WALKING_RADIUS_M).map((b) => b.id));
    return null;
  }, [here]);

  // Searched over the trade and city as well as the name, because most of the
  // catalog is businesses nobody has heard of: "מכולת" and "גבעתיים" are how you
  // find one whose name you never knew — the same line the ticket already shows.
  const visible = useCallback(
    (e: Evaluation) =>
      (!hereIds || hereIds.has(e.benefit.id)) &&
      (query.trim() === '' ||
        matchesQuery(
          [e.benefit.merchant_name, merchantLine(e.benefit.merchant_id), programNames[e.benefit.program_id]],
          query,
        )),
    [hereIds, query],
  );

  const shownLive = useMemo(() => evaluations.filter(visible), [evaluations, visible]);
  const shownNotNow = useMemo(() => notNow.filter(visible), [notNow, visible]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const toRow = (evaluation: Evaluation, size: TicketSize): Row => ({
      kind: 'ticket',
      key: evaluation.benefit.id,
      evaluation,
      size,
    });
    // A combo answers the same question as the list under it: both halves have to
    // be here and match the search, or it is an offer for somewhere else.
    const comboRows = combos
      .filter((combo) => combo.parts.every(visible))
      .map((combo): Row => ({ kind: 'combo', key: combo.parts.map((p) => p.benefit.id).join('+'), combo }));
    const ready = shownLive.filter((e) => e.actionsRequired.length === 0);
    const steps = shownLive.filter((e) => e.actionsRequired.length > 0);

    // One big ticket: the answer. Then the combos, then everything else mid, so
    // the first thing that needs doing is not several screens down.
    if (ready.length > 0) {
      out.push({ kind: 'head', key: 'head-ready', title: 'תקף עכשיו', count: ready.length });
      ready.forEach((e, i) => {
        out.push(toRow(e, i === 0 ? 'big' : 'mid'));
        if (i === 0) out.push(...comboRows);
      });
    }
    if (steps.length > 0) {
      out.push({ kind: 'head', key: 'head-steps', title: 'עוד צעד ממך', count: steps.length });
      if (ready.length === 0) out.push(...comboRows);
      steps.forEach((e) => out.push(toRow(e, 'mid')));
    }
    if (shownLive.length === 0) out.push({ kind: 'empty', key: 'empty' });
    if (shownNotNow.length > 0) {
      out.push({ kind: 'fold', key: 'fold', count: shownNotNow.length });
      if (foldOpen) shownNotNow.forEach((e) => out.push(toRow(e, 'slim')));
    }
    return out;
  }, [combos, foldOpen, shownLive, shownNotNow, visible]);

  // Counted off `evaluations`, not the visible rows: this reports what the place
  // is worth to the user, and must not drop as they type in the search below it.
  const hereCount = hereIds ? evaluations.filter((e) => hereIds.has(e.benefit.id)).length : 0;
  const hereNotNow = hereIds ? notNow.filter((e) => hereIds.has(e.benefit.id)).length : 0;

  /**
   * How many benefits a venue is worth *to this user*.
   *
   * Counting the catalog instead would advertise a mall as having 8 when the
   * list below it shows 5 — the other three belong to clubs they do not hold
   * or are blocked right now. A count that disagrees with the list under it
   * teaches the reader to distrust both. The "not now" fold is counted apart
   * for the same reason: a bare 0 over a fold that holds offers disagrees too.
   */
  const countAt = useCallback(
    (venueId: string) => {
      const ids = new Set(benefitsAtVenue(venueId).map((b) => b.id));
      const at = (e: Evaluation) => ids.has(e.benefit.id);
      return countLabel(evaluations.filter(at).length, notNow.filter(at).length);
    },
    [evaluations, notNow],
  );

  // The roll's entrance: the first screenful rises in on mount, and the slim rows
  // when the fold opens. Rows a FlatList remounts on scroll never replay it.
  const fade = useRef({ until: Date.now() + 800, from: 0 });
  const enter = (index: number, node: React.ReactNode) => {
    const at = index - fade.current.from;
    const play = Date.now() < fade.current.until && at >= 0 && at < 8;
    return (
      <FadeIn play={play} delay={play ? at * 40 : 0}>
        {node}
      </FadeIn>
    );
  };

  const renderRow = useCallback(
    ({ item, index }: { item: Row; index: number }) => {
      switch (item.kind) {
        case 'head':
          return (
            <View style={styles.rollHeadRow}>
              <Text accessibilityRole="header" style={styles.rollHead}>
                {item.title}
              </Text>
              <Text style={styles.rollCount}>{item.count}</Text>
            </View>
          );
        case 'ticket':
          return enter(
            index,
            <SwipeAway label="השתק" onSwipe={() => hide(item.evaluation)}>
              <Ticket
                evaluation={item.evaluation}
                size={item.size}
                stock={stockFor(item.evaluation.benefit.program_id, owned)}
                onPress={onSelect}
              />
            </SwipeAway>,
          );
        case 'combo':
          return enter(index, <ComboTicket combo={item.combo} onPress={() => onSelect(item.combo.parts[0])} />);
        case 'fold':
          return (
            <Pressable
              accessibilityRole="button"
              aria-expanded={foldOpen}
              accessibilityLabel={`לא עכשיו, ${item.count} הטבות`}
              onPress={() => {
                if (!foldOpen) fade.current = { until: Date.now() + 600, from: index + 1 };
                setFoldOpen((open) => !open);
              }}
              style={styles.fold}
            >
              <Text style={styles.foldTitle}>לא עכשיו · {item.count}</Text>
              <Text style={styles.foldAction}>{foldOpen ? 'סגירה' : 'פתיחה'}</Text>
            </Pressable>
          );
        case 'empty':
          return query.trim() !== '' ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>אין תוצאות</Text>
              <Text style={styles.emptyBody}>
                {`לא נמצא בית עסק שמתאים ל״${query.trim()}״ מבין ${evaluations.length} ההטבות שלך.`}
              </Text>
              <GhostButton label="נקה חיפוש" onPress={() => setQuery('')} />
            </View>
          ) : (
            <EmptyState
              hasPrograms={profile.program_ids.length > 0}
              here={hereIds ? here : null}
              catalogStale={catalogStale}
              onEditPrograms={onOpenSettings}
            />
          );
      }
    },
    [
      catalogStale,
      evaluations.length,
      foldOpen,
      here,
      hide,
      hereIds,
      onOpenSettings,
      onSelect,
      owned,
      profile.program_ids.length,
      query,
    ],
  );

  const pinned = here != null;
  const advisorReady = isAdvisorConfigured();

  return (
    <View style={styles.screen}>
      {/* FlatList, not map-in-a-ScrollView: someone holding a few clubs has
          thousands of rows, and mounting them all froze the screen on a phone. */}
      <Animated.FlatList
        ref={list}
        data={rows}
        keyExtractor={(row: Row) => row.key}
        renderItem={renderRow}
        initialNumToRender={12}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: native,
        })}
        scrollEventThrottle={16}
        // Pull down to ask "where am I?": the same as the button, in the thumb's
        // reach. Native only; react-native-web has no pull gesture to give it.
        refreshControl={
          <RefreshControl refreshing={locating} onRefresh={locate} tintColor={ticket.onGround} colors={[ticket.ink]} />
        }
        ListHeaderComponent={
          <View style={styles.head}>
            <View style={styles.titleRow}>
              <Animated.Text
                accessibilityRole="header"
                style={[styles.title, { opacity: scrollY.interpolate({ inputRange: [0, 48], outputRange: [1, 0], extrapolate: 'clamp' }) }]}
              >
                {pinned ? 'מה אפשר פה עכשיו' : 'מה אפשר עכשיו'}
              </Animated.Text>
              {/* Geofencing armed is the one genuinely live state; off sits quietly
                  inline beside the title so it does not eat a whole banner row. */}
              {geofenceActive ? (
                <LivePill />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${geofenceStatus}. להפעלת התזכורת`}
                  onPress={onOpenSettings}
                  hitSlop={8}
                  style={({ pressed }) => [styles.geofenceChip, pressed && styles.geofenceChipPressed]}
                >
                  <Text style={styles.geofenceChipLabel}>הפעל תזכורת</Text>
                </Pressable>
              )}
            </View>

            {/* Quiet monochrome ledger strip: figures in ink, labels muted,
                keeping the chrome calm so the lead punch ticket carries the color. */}
            <View style={styles.stats}>
              <Stat figure={readyCount} label="מוכנות" />
              <View style={styles.statDivider} />
              <Stat figure={evaluations.length - readyCount} label="דורשות צעד" />
              <View style={styles.statDivider} />
              <Stat figure={owned.length} label="מועדונים" />
            </View>

            <WhereAmI
              nearby={here != null}
              count={
                hereCount === 0 && hereNotNow > 0
                  ? countLabel(hereCount, hereNotNow)
                  : `${hereCount} הטבות כאן`
              }
              locating={locating}
              onLocate={locate}
              onPick={() => setPicking(true)}
              onClear={() => setHere(null)}
            />


            <View style={styles.searchRow}>
              <SearchField
                tone="ink"
                compact
                value={query}
                onChange={setQuery}
                placeholder="חיפוש בית עסק, תחום או עיר"
                resultCount={shownLive.length}
              />
            </View>
          </View>
        }
      />

      {/* The large title, collapsed: once the head scrolls away, a slim bar keeps
          the question and the ready count in view and a way back to search. It sits
          above the screen's top edge until then, so it never catches a tap. */}
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.compact,
          {
            opacity: scrollY.interpolate({ inputRange: [40, 72], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [
              { translateY: scrollY.interpolate({ inputRange: [40, 72], outputRange: [-64, 0], extrapolate: 'clamp' }) },
            ],
          },
        ]}
      >
        <Text style={styles.compactTitle} numberOfLines={1}>
          {pinned ? 'מה אפשר פה עכשיו' : 'מה אפשר עכשיו'}
        </Text>
        <Text style={styles.compactCount}>{readyCount} מוכנות</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="חזרה לראש הרשימה ולחיפוש"
          onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
          style={styles.compactButton}
        >
          <Text style={styles.compactButtonLabel}>חיפוש ↑</Text>
        </Pressable>
      </Animated.View>

      <VenueSheet
        visible={picking}
        countAt={countAt}
        onChoose={(chosen) => {
          setHere(null);
          setPicking(false);
          onOpenMall(chosen.id);
        }}
        onClose={() => setPicking(false)}
      />

      {undo && (
        <FadeIn style={styles.toast}>
          <Text style={styles.toastText} numberOfLines={1}>
            הושתק: {undo.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`ביטול ההשתקה של ${undo.name}`}
            onPress={() => {
              onToggleMute(undo.id);
              setUndo(null);
            }}
            style={styles.toastButton}
          >
            <Text style={styles.toastAction}>ביטול</Text>
          </Pressable>
        </FadeIn>
      )}

      {/* At the bottom, where a thumb reaches while the other hand holds a wallet. */}
      <View style={styles.actions}>
        <BarAction label="מדדים" onPress={onOpenStats} />
        <BarAction label="מעקב" onPress={onOpenWatch} />
        <BarAction label="שאל" onPress={onOpenAdvisor} primary={advisorReady} />
        <BarAction label="הגדרות" onPress={onOpenSettings} />
      </View>
    </View>
  );
}

/**
 * "Where are you" — the foreground half of location.
 *
 * Two affordances rather than one because GPS is not reliable indoors, which
 * is exactly where a mall is: the locate button is the fast path, the manual
 * list opens the dedicated in-mall filter screen directly.
 */
function WhereAmI({
  nearby,
  count,
  locating,
  onLocate,
  onPick,
  onClear,
}: {
  /** A fix outside every mall — a place with no name, but still a place. */
  nearby: boolean;
  count: string;
  locating: boolean;
  onLocate: () => void;
  onPick: () => void;
  onClear: () => void;
}) {
  if (nearby) {
    return (
      <View style={styles.whereRow}>
        <View style={styles.whereActive}>
          <Text style={styles.whereActiveText} numberOfLines={1}>
            קרוב אליך · {count}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="בחר קניון מתוך רשימה"
          onPress={onPick}
          style={styles.whereButton}
        >
          <Text style={styles.whereLabel}>קניון</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="הצג הטבות מכל המיקומים"
          onPress={onClear}
          style={styles.whereButton}
        >
          <Text style={styles.whereLabel}>הכול</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.whereRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="אתר את המיקום שלי"
        onPress={onLocate}
        disabled={locating}
        style={({ pressed }) => [styles.whereButton, styles.whereButtonPrimary, pressed && styles.whereButtonPressed]}
      >
        {locating ? (
          <ActivityIndicator size="small" color={ticket.onGround} />
        ) : (
          <Text style={styles.whereLabelPrimary}>איפה אני?</Text>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="בחר מיקום מתוך רשימה"
        onPress={onPick}
        style={({ pressed }) => [styles.whereButton, styles.whereButtonFill, pressed && styles.whereButtonPressed]}
      >
        <Text style={styles.whereLabel}>בחר קניון</Text>
      </Pressable>
    </View>
  );
}

function Stat({
  figure,
  label,
}: {
  figure: number;
  label: string;
}) {
  const compact = useCompact();
  const shown = useCountUp(figure);
  return (
    <View style={[styles.stat, compact && styles.statCompact]}>
      {/* The label carries the final figure, so a screen reader never hears the count. */}
      <Text style={[styles.statFigure, compact && styles.statFigureCompact]} accessibilityLabel={String(figure)}>
        {shown}
      </Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Quiet bottom navigation chrome: flat paper tabs that never compete with the ticket roll. */
function BarAction({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <PressDrop
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.barAction,
        primary && styles.barActionPrimary,
      ]}
    >
      <Text style={[styles.barLabel, primary && styles.barLabelPrimary]}>{label}</Text>
    </PressDrop>
  );
}

function EmptyState({
  hasPrograms,
  here,
  catalogStale,
  onEditPrograms,
}: {
  hasPrograms: boolean;
  /** A pinned point that returned nothing — the coverage case, not the no-deals case. */
  here: Coordinates | null;
  /** The list is empty because the catalog aged out — see `catalogIsStale`. */
  catalogStale: boolean;
  onEditPrograms: () => void;
}) {
  // Nothing within walking distance has two very different causes, and telling
  // them apart is the whole job of this branch. "every benefit is blocked right
  // now" is a statement about the day; "the catalog does not reach this city"
  // is a statement about the catalog, and showing the first when the second is
  // true is how an app reads as broken to everyone outside Gush Dan.
  const nearest = here ? nearestCatalogPlace(here) : null;

  // Staleness is checked before the user's own choices, because it outranks
  // them: when the catalog has aged out every row is blocked no matter what is
  // ticked, and telling someone to go pick more clubs would send them to fix
  // the one thing that is not broken.
  const copy = catalogStale
    ? {
        title: 'הקטלוג לא עודכן מזמן',
        body: 'כל ההטבות אומתו לפני יותר מ-45 יום, ולכן אינן מוצגות כתקפות. עדכן את האפליקציה כדי לקבל קטלוג חדש — הרשימה תחזור מיד.',
      }
    : !hasPrograms
    ? {
        title: 'עוד לא סימנת מועדונים',
        body: 'פתח הגדרות וסמן את הכרטיסים והמועדונים שברשותך. זה לוקח פחות מדקה.',
      }
    : nearest
      ? {
          title: 'הקטלוג לא מגיע לכאן',
          body: `אין בקטלוג בית עסק בטווח הליכה מכאן. הקרוב ביותר נמצא ב${nearest.city}, כ-${Math.round(nearest.km)} ק״מ מכאן. הכיסוי כרגע מרוכז בגוש דן.`,
        }
      : {
          title: 'אין הטבות להצגה',
          body: 'כל ההטבות שלך חסומות כרגע. עדיף רשימה ריקה מהטבה שתגלה בקופה שאינה תקפה.',
        };

  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{copy.title}</Text>
      <Text style={styles.emptyBody}>{copy.body}</Text>
      {!hasPrograms && <GhostButton label="עריכת המועדונים" onPress={onEditPrograms} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  list: { paddingBottom: space.s5 },

  /* flex-start so a Latin or number-only line aligns with a Hebrew one: see ui.tsx. */
  head: {
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s2,
    gap: space.s12,
    alignItems: 'flex-start',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: space.s2,
  },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: ticket.onGround, flexShrink: 1 },
  geofenceChip: {
    minHeight: 32,
    paddingHorizontal: space.s2,
    justifyContent: 'center',
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground2,
    flexShrink: 0,
  },
  geofenceChipPressed: { backgroundColor: ticket.ground3 },
  geofenceChipLabel: { fontFamily: fonts.textMedium, fontSize: 12.5, lineHeight: 16, color: ticket.onGround2 },
  searchRow: { alignSelf: 'stretch' },

  whereRow: { flexDirection: 'row', alignItems: 'center', gap: space.s2, alignSelf: 'stretch' },
  whereButton: {
    minHeight: 40,
    paddingHorizontal: space.s12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
  whereButtonPrimary: {
    flex: 1,
    backgroundColor: ticket.ground2,
    borderColor: ticket.onGround,
  },
  whereButtonFill: { flex: 1, backgroundColor: ticket.ground },
  whereButtonPressed: { backgroundColor: ticket.ground3 },
  whereLabel: { fontFamily: fonts.textMedium, fontSize: 14, color: ticket.onGround },
  whereLabelPrimary: { fontFamily: fonts.textBold, fontSize: 14, color: ticket.onGround },
  /* A pinned place is a fact, so it reads as a filled plate rather than an outline. */
  whereActive: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
    paddingHorizontal: space.s12,
    backgroundColor: colors.surfaceAccent,
  },
  whereActiveText: { flexShrink: 1, fontFamily: fonts.textMedium, fontSize: 14, color: ticket.ink },

  rollHeadRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s2,
  },
  compact: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: space.s2,
    minHeight: 52,
    paddingHorizontal: space.s3,
    backgroundColor: ticket.ground,
    borderBottomWidth: 1,
    borderBottomColor: ticket.rule,
  },
  compactTitle: { flexShrink: 1, fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: ticket.onGround },
  compactCount: { flex: 1, fontFamily: fonts.latinText, fontSize: 13.5, color: ticket.good },
  compactButton: { minHeight: 44, paddingHorizontal: space.s2, justifyContent: 'center' },
  compactButtonLabel: { fontFamily: fonts.latinText, fontSize: 14, color: ticket.onGround, textDecorationLine: 'underline' },

  /* The undo sits right above the bar, where the thumb that swiped already is. */
  toast: {
    position: 'absolute',
    left: space.s3,
    right: space.s3,
    bottom: 92,
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: space.s2,
    minHeight: 52,
    paddingStart: space.s3,
    backgroundColor: ticket.onGround,
  },
  toastText: { flex: 1, fontFamily: fonts.latinText, fontSize: 14.5, color: ticket.ground },
  toastButton: { minHeight: 52, minWidth: 64, paddingHorizontal: space.s3, alignItems: 'center', justifyContent: 'center' },
  toastAction: { fontFamily: fonts.display, fontSize: 18, color: stock.marigold },

  rollHead: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 27,
    color: ticket.onGround,
  },
  rollCount: {
    fontFamily: fonts.textMedium,
    fontSize: 13.5,
    lineHeight: 18,
    color: ticket.muted,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },

  fold: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: space.s3,
    marginTop: space.s3,
    borderTopWidth: border.hairline,
    borderBottomWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground2,
  },
  foldTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 25, color: ticket.onGround },
  foldAction: { fontFamily: fonts.textMedium, fontSize: 14, color: ticket.onGround2, textDecorationLine: 'underline' },

  empty: { paddingHorizontal: space.s3, paddingVertical: space.s5, gap: space.s12, alignItems: 'flex-start' },
  emptyTitle: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: ticket.onGround },
  emptyBody: { fontFamily: fonts.latinText, fontSize: 15, lineHeight: 22, color: ticket.onGround2 },

  stats: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    borderTopWidth: border.hairline,
    borderBottomWidth: border.hairline,
    borderColor: ticket.rule,
    paddingVertical: space.s2,
  },
  stat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    columnGap: space.s1,
    paddingHorizontal: space.s1,
  },
  statCompact: { columnGap: space.s1, paddingHorizontal: 2 },
  statDivider: { width: border.hairline, backgroundColor: ticket.rule, alignSelf: 'stretch' },
  statFigure: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 28,
    color: ticket.onGround,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  statFigureCompact: { fontSize: 22, lineHeight: 24 },
  statLabel: { fontFamily: fonts.latinText, fontSize: 13, lineHeight: 18, color: ticket.muted },

  actions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: border.hairline,
    borderTopColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
  barAction: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ticket.ground,
  },
  barActionPrimary: {
    backgroundColor: stock.mint,
  },
  barLabel: { fontFamily: fonts.textMedium, fontSize: 14, lineHeight: 20, color: ticket.onGround },
  barLabelPrimary: { fontFamily: fonts.textBold, color: ticket.ink },
});
