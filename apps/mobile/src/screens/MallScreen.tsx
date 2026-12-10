import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {
  activeDrawerFilterCount,
  computeMallFacets,
  DEFAULT_MALL_FILTER,
  filterMallEvaluations,
  findCombos,
  formatValue,
  groupEvaluationsByStore,
  hasAnyMallFilter,
  hiddenBenefitIds,
  MALL_CATEGORY_LABELS,
  MALL_SORT_LABELS,
  MALL_SORT_ORDER,
  MALL_SPEND_PRESETS,
  MALL_TYPE_LABELS,
  PUBLIC_PROGRAM_ID,
  rankBenefits,
  toggleFilterItem,
  type Combo,
  type Evaluation,
  type MallFilterState,
  type MallSourceFilter,
  type MallStoreGroup,
  type UserProfile,
  type Venue,
} from '@sbr/core';
import { Crest } from '../components/Kit';
import { ComboTicket, countLabel, NEVER_LISTED, VenueSheet } from '../components/MallParts';
import { stockFor, Ticket, type TicketSize } from '../components/Ticket';
import {
  GhostButton,
  LivePill,
  Panel,
  PrimaryButton,
  SearchField,
  Text,
} from '../components/ui';
import {
  benefits,
  benefitsAtVenue,
  merchantLine,
  merchantsById,
  ownedProgramIds,
  programNames,
  venuesById,
} from '../services/catalog';
import { currentVenue, dwellMinutes } from '../services/geofencing';
import { usePunches } from '../state/punches';
import { border, deepOf, fonts, radius, space, ticket, type, webInputReset } from '../theme';

type Row =
  | { kind: 'head'; key: string; title: string }
  | { kind: 'ticket'; key: string; evaluation: Evaluation; size: TicketSize }
  | { kind: 'combo'; key: string; combo: Combo }
  | { kind: 'store'; key: string; group: MallStoreGroup; expanded: boolean }
  | { kind: 'empty'; key: string }
  | { kind: 'fold'; key: string; count: number };

interface Props {
  profile: UserProfile;
  initialVenueId?: string;
  onSelect: (evaluation: Evaluation) => void;
  onBack: () => void;
  onOpenSettings: () => void;
}

/**
 * Dedicated in-mall screen: search, filter, price-check, sort, and group every
 * offer inside a tracked mall without leaving the punch-ticket design language.
 */
export function MallScreen({
  profile,
  initialVenueId,
  onSelect,
  onBack,
  onOpenSettings,
}: Props) {
  const [venue, setVenue] = useState<Venue | null>(
    () => (initialVenueId ? venuesById.get(initialVenueId) ?? null : null),
  );
  const [picking, setPicking] = useState(!venue);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState<string | null>(null);
  const [minute, setMinute] = useState<number | null>(null);

  const [filter, setFilter] = useState<MallFilterState>(DEFAULT_MALL_FILTER);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [spendText, setSpendText] = useState('');
  const [spendFocused, setSpendFocused] = useState(false);
  const [foldOpen, setFoldOpen] = useState(false);
  const [expandedStores, setExpandedStores] = useState<Record<string, boolean>>({});

  // Sync if the navigator sends a new venueId (e.g. tapping another geofence alert).
  useEffect(() => {
    if (!initialVenueId) return;
    const next = venuesById.get(initialVenueId) ?? null;
    if (next && next.id !== venue?.id) {
      setVenue(next);
      setPicking(false);
      setLocateNote(null);
      setFilter((prev) => ({
        ...prev,
        query: '',
        categories: [],
        programIds: [],
      }));
      setExpandedStores({});
    }
  }, [initialVenueId, venue?.id]);

  useEffect(() => {
    if (!venue) {
      setMinute(null);
      return;
    }
    let cancelled = false;
    void dwellMinutes(venue.id).then((m) => {
      if (!cancelled) setMinute(m);
    });
    return () => {
      cancelled = true;
    };
  }, [venue]);

  const selectVenue = useCallback((chosen: Venue) => {
    setVenue(chosen);
    setPicking(false);
    setLocateNote(null);
    setExpandedStores({});
    // Keep spend/channel/sort preferences across mall switches, reset mall-specific facets.
    setFilter((prev) => ({
      ...prev,
      query: '',
      categories: [],
      programIds: [],
    }));
  }, []);

  const locate = useCallback(async () => {
    setLocating(true);
    setLocateNote(null);
    const where = await currentVenue();
    setLocating(false);
    if (where.ok && where.venue) {
      selectVenue(where.venue);
      return;
    }
    setPicking(true);
    setLocateNote(
      where.ok
        ? 'לא זוהה קניון סביבך — בחר קניון מהרשימה'
        : 'לא ניתן היה לאתר מיקום — בחר קניון מהרשימה',
    );
  }, [selectVenue]);

  const { doneSteps } = usePunches();
  const owned = useMemo(() => ownedProgramIds(profile.program_ids), [profile.program_ids]);
  const hidden = useMemo(() => hiddenBenefitIds(profile), [profile]);

  // One stable evaluation timestamp per filter/profile change so facet counts &
  // `endingSoon` checks share the exact same clock.
  const now = useMemo(
    () => new Date(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [venue?.id, owned, hidden, doneSteps, filter.includeOnline, filter.cartAmount],
  );

  // Evaluate only this mall's benefits for the user's owned programs.
  // Inside a mall, default channel is `'in_store'` so physical-till gates turn
  // green and online-only vouchers honestly fold into "לא עכשיו".
  const rankedMall = useMemo(() => {
    if (!venue) return [];
    const mine = new Set(owned);
    const mallBenefits = benefitsAtVenue(venue.id).filter((b) => mine.has(b.program_id));
    return rankBenefits(
      mallBenefits,
      {
        now,
        ownedProgramIds: owned,
        mutedBenefitIds: hidden,
        doneSteps,
        channel: filter.includeOnline ? undefined : 'in_store',
        cartAmount: filter.cartAmount ?? undefined,
      },
      { hideBlocked: false },
    );
  }, [venue, owned, hidden, doneSteps, now, filter.includeOnline, filter.cartAmount]);

  const allLive = useMemo(() => rankedMall.filter((e) => e.status !== 'blocked'), [rankedMall]);
  const allNotNow = useMemo(
    () =>
      rankedMall.filter(
        (e) => e.status === 'blocked' && !e.blockers.some((b) => NEVER_LISTED.has(b.code)),
      ),
    [rankedMall],
  );

  const filterCtx = useMemo(
    () => ({
      merchantsById,
      programNames,
      now,
      merchantLine,
    }),
    [now],
  );

  const facets = useMemo(
    () => computeMallFacets(allLive, filter, filterCtx),
    [allLive, filter, filterCtx],
  );

  const { live: shownLive, notNow: shownNotNow } = useMemo(
    () => filterMallEvaluations(allLive, allNotNow, filter, filterCtx),
    [allLive, allNotNow, filter, filterCtx],
  );

  const combos = useMemo(() => findCombos(shownLive, { limit: 2 }), [shownLive]);

  const storeGroups = useMemo(
    () => groupEvaluationsByStore(shownLive, merchantsById),
    [shownLive],
  );

  const readyCount = useMemo(
    () => shownLive.filter((e) => e.actionsRequired.length === 0).length,
    [shownLive],
  );

  // Only rank the full catalog across all 14 venues while the venue switcher is open.
  const allVenuesEvaluated = useMemo(() => {
    if (!picking) return null;
    const mine = new Set(owned);
    const ranked = rankBenefits(
      benefits.filter((b) => mine.has(b.program_id)),
      {
        now,
        ownedProgramIds: owned,
        mutedBenefitIds: hidden,
        doneSteps,
        channel: filter.includeOnline ? undefined : 'in_store',
        cartAmount: filter.cartAmount ?? undefined,
      },
      { hideBlocked: false },
    );
    return {
      live: ranked.filter((e) => e.status !== 'blocked'),
      notNow: ranked.filter(
        (e) => e.status === 'blocked' && !e.blockers.some((b) => NEVER_LISTED.has(b.code)),
      ),
    };
  }, [picking, owned, hidden, doneSteps, now, filter.includeOnline, filter.cartAmount]);

  const countAt = useCallback(
    (venueId: string) => {
      if (!allVenuesEvaluated) return '';
      const ids = new Set(benefitsAtVenue(venueId).map((b) => b.id));
      const at = (e: Evaluation) => ids.has(e.benefit.id);
      return countLabel(
        allVenuesEvaluated.live.filter(at).length,
        allVenuesEvaluated.notNow.filter(at).length,
      );
    },
    [allVenuesEvaluated],
  );

  const drawerBadge = activeDrawerFilterCount(filter);
  const anyFilter = hasAnyMallFilter(filter);

  const resetFilters = useCallback(() => {
    setFilter((prev) => ({ ...DEFAULT_MALL_FILTER, viewMode: prev.viewMode }));
    setSpendText('');
  }, []);

  const applySpendPreset = useCallback((amount: number | null) => {
    setFilter((prev) => ({ ...prev, cartAmount: amount }));
    setSpendText(amount != null ? String(amount) : '');
  }, []);

  const onSpendInputChange = useCallback((raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '');
    setSpendText(digits);
    const parsed = digits.length > 0 ? Number(digits) : null;
    setFilter((prev) => ({
      ...prev,
      cartAmount: parsed != null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
    }));
  }, []);

  const toggleStore = useCallback((key: string) => {
    setExpandedStores((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (!venue) return [];
    const out: Row[] = [];
    const toTicket = (evaluation: Evaluation, size: TicketSize): Row => ({
      kind: 'ticket',
      key: evaluation.benefit.id,
      evaluation,
      size,
    });

    if (filter.viewMode === 'stores') {
      if (storeGroups.length > 0) {
        out.push({ kind: 'head', key: 'head-stores', title: `חנויות בקניון · ${storeGroups.length}` });
        for (const group of storeGroups) {
          const expanded = !!expandedStores[group.key];
          out.push({ kind: 'store', key: `store:${group.key}`, group, expanded });
          if (expanded) {
            for (const evaluation of group.evaluations) {
              out.push({
                kind: 'ticket',
                key: `store-t:${group.key}:${evaluation.benefit.id}`,
                evaluation,
                size: 'mid',
              });
            }
          }
        }
      } else {
        out.push({ kind: 'empty', key: 'empty' });
      }
    } else {
      const comboRows: Row[] = combos.map((combo) => ({
        kind: 'combo',
        key: `combo:${combo.parts.map((p) => p.benefit.id).join('+')}`,
        combo,
      }));
      const ready = shownLive.filter((e) => e.actionsRequired.length === 0);
      const steps = shownLive.filter((e) => e.actionsRequired.length > 0);

      if (ready.length > 0) {
        out.push({ kind: 'head', key: 'head-ready', title: 'תקף עכשיו' });
        ready.forEach((e, i) => {
          out.push(toTicket(e, i === 0 ? 'big' : 'mid'));
          if (i === 0) out.push(...comboRows);
        });
      }
      if (steps.length > 0) {
        out.push({ kind: 'head', key: 'head-steps', title: 'עוד צעד ממך' });
        if (ready.length === 0) out.push(...comboRows);
        steps.forEach((e) => out.push(toTicket(e, 'mid')));
      }
      if (shownLive.length === 0) {
        out.push({ kind: 'empty', key: 'empty' });
      }
    }

    if (shownNotNow.length > 0) {
      out.push({ kind: 'fold', key: 'fold', count: shownNotNow.length });
      if (foldOpen) {
        shownNotNow.forEach((e) => out.push(toTicket(e, 'slim')));
      }
    }
    return out;
  }, [venue, filter.viewMode, storeGroups, expandedStores, combos, shownLive, shownNotNow, foldOpen]);

  const activePills = useMemo(() => {
    const pills: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (filter.cartAmount != null) {
      pills.push({
        key: 'cart',
        label: `סל ₪${filter.cartAmount}`,
        onRemove: () => applySpendPreset(null),
      });
    }
    for (const c of filter.categories) {
      pills.push({
        key: `cat:${c}`,
        label: MALL_CATEGORY_LABELS[c],
        onRemove: () =>
          setFilter((p) => ({ ...p, categories: p.categories.filter((x) => x !== c) })),
      });
    }
    if (filter.source !== 'all') {
      pills.push({
        key: 'source',
        label: filter.source === 'my_cards' ? 'הכרטיסים שלי' : 'מבצעי קניון',
        onRemove: () => setFilter((p) => ({ ...p, source: 'all' })),
      });
    }
    for (const pid of filter.programIds) {
      pills.push({
        key: `prog:${pid}`,
        label: pid === PUBLIC_PROGRAM_ID ? 'מבצעי קניון' : (programNames[pid] ?? pid),
        onRemove: () =>
          setFilter((p) => ({ ...p, programIds: p.programIds.filter((x) => x !== pid) })),
      });
    }
    for (const t of filter.types) {
      pills.push({
        key: `type:${t}`,
        label: MALL_TYPE_LABELS[t],
        onRemove: () => setFilter((p) => ({ ...p, types: p.types.filter((x) => x !== t) })),
      });
    }
    if (filter.readyOnly) {
      pills.push({
        key: 'ready',
        label: 'מוכן לקופה',
        onRemove: () => setFilter((p) => ({ ...p, readyOnly: false })),
      });
    }
    if (filter.noVoucherOnly) {
      pills.push({
        key: 'novoucher',
        label: 'ללא שובר מראש',
        onRemove: () => setFilter((p) => ({ ...p, noVoucherOnly: false })),
      });
    }
    if (filter.stackableOnly) {
      pills.push({
        key: 'stack',
        label: 'כפל מבצעים',
        onRemove: () => setFilter((p) => ({ ...p, stackableOnly: false })),
      });
    }
    if (filter.endingSoonOnly) {
      pills.push({
        key: 'soon',
        label: 'נגמר בקרוב',
        onRemove: () => setFilter((p) => ({ ...p, endingSoonOnly: false })),
      });
    }
    if (filter.includeOnline) {
      pills.push({
        key: 'online',
        label: 'כולל אונליין',
        onRemove: () => setFilter((p) => ({ ...p, includeOnline: false })),
      });
    }
    if (filter.sortBy !== 'recommended') {
      pills.push({
        key: 'sort',
        label: `מיון: ${MALL_SORT_LABELS[filter.sortBy]}`,
        onRemove: () => setFilter((p) => ({ ...p, sortBy: 'recommended' })),
      });
    }
    return pills;
  }, [filter, applySpendPreset]);

  const renderRow = useCallback(
    ({ item }: { item: Row }) => {
      switch (item.kind) {
        case 'head':
          return (
            <Text accessibilityRole="header" style={styles.rollHead}>
              {item.title}
            </Text>
          );
        case 'ticket':
          return (
            <Ticket
              evaluation={item.evaluation}
              size={item.size}
              stock={stockFor(item.evaluation.benefit.program_id, owned)}
              onPress={onSelect}
            />
          );
        case 'combo':
          return <ComboTicket combo={item.combo} onPress={() => onSelect(item.combo.parts[0])} />;
        case 'store': {
          const { group, expanded } = item;
          const bestVal = formatValue(group.best.benefit);
          const count = group.evaluations.length;
          const single = count === 1;
          const badgeFill = stockFor(group.best.benefit.program_id, owned);
          return (
            <Pressable
              accessibilityRole="button"
              aria-expanded={single ? undefined : expanded}
              accessibilityLabel={`${group.name}, ${count} הטבות, הכי טוב ${bestVal.figure} ${bestVal.unit}`}
              onPress={() => (single ? onSelect(group.best) : toggleStore(group.key))}
              style={({ pressed }) => [
                styles.storeRow,
                expanded && styles.storeRowOpen,
                pressed && styles.storeRowPressed,
              ]}
            >
              <View style={styles.storeInfo}>
                <Text style={styles.storeName} numberOfLines={1}>
                  {group.name}
                </Text>
                <Text style={styles.storeMeta} numberOfLines={1}>
                  {[
                    group.trade,
                    count === 1 ? 'הטבה אחת' : `${count} הטבות`,
                    group.readyCount > 0 ? `${group.readyCount} מוכנות` : 'דורש צעד',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <View style={styles.storeRight}>
                <View
                  style={[
                    styles.storeBadge,
                    { backgroundColor: badgeFill, borderBottomColor: deepOf(badgeFill) },
                  ]}
                >
                  <Text style={styles.storeBadgeFigure} numberOfLines={1}>
                    {bestVal.figure}
                  </Text>
                </View>
                <Text style={styles.storeChevron}>
                  {single ? '‹' : expanded ? '▲' : '▼'}
                </Text>
              </View>
            </Pressable>
          );
        }
        case 'fold':
          return (
            <Pressable
              accessibilityRole="button"
              aria-expanded={foldOpen}
              accessibilityLabel={`לא עכשיו, ${item.count} הטבות`}
              onPress={() => setFoldOpen((open) => !open)}
              style={styles.fold}
            >
              <Text style={styles.foldTitle}>לא עכשיו · {item.count}</Text>
              <Text style={styles.foldAction}>{foldOpen ? 'סגירה' : 'פתיחה'}</Text>
            </Pressable>
          );
        case 'empty':
          return (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>
                {anyFilter ? 'אין הטבות שתואמות לסינון' : 'אין הטבות תקפות כרגע בקניון'}
              </Text>
              <Text style={styles.emptyBody}>
                {anyFilter
                  ? `מתוך ${allLive.length} הטבות פעילות ב${venue?.name ?? 'קניון'}, אף אחת לא עונה לכל התנאים שבחרת.`
                  : profile.program_ids.length === 0
                    ? 'סמן את כרטיסי האשראי והמועדונים שלך כדי לראות כאן גם הטבות כרטיס.'
                    : 'נסה להפעיל ״כולל אונליין״ או לבדוק את רשימת ״לא עכשיו״ למטה.'}
              </Text>
              <View style={styles.emptyActions}>
                {anyFilter && <GhostButton label="נקה סינונים" onPress={resetFilters} />}
                {!anyFilter && profile.program_ids.length === 0 && (
                  <GhostButton label="עריכת המועדונים" onPress={onOpenSettings} />
                )}
                <GhostButton label="החלף קניון" onPress={() => setPicking(true)} />
              </View>
            </View>
          );
      }
    },
    [
      owned,
      onSelect,
      toggleStore,
      foldOpen,
      anyFilter,
      allLive.length,
      venue?.name,
      profile.program_ids.length,
      resetFilters,
      onOpenSettings,
    ],
  );

  const sourceOptions: Array<{ value: MallSourceFilter; label: string; count: number }> = [
    { value: 'all', label: 'הכול', count: facets.sources.all },
    { value: 'my_cards', label: 'הכרטיסים שלי', count: facets.sources.my_cards },
    { value: 'mall_public', label: 'מבצעי קניון', count: facets.sources.mall_public },
  ];

  const header = (
    <View style={styles.head}>
      <View style={styles.topBar}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="חזרה"
          hitSlop={12}
          style={styles.back}
        >
          <Text style={styles.backGlyph}>›</Text>
          <Text style={styles.backLabel}>חזרה</Text>
        </Pressable>

        <View style={styles.topControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="אתר את הקניון שלי"
            onPress={() => void locate()}
            disabled={locating}
            style={styles.topBtn}
          >
            {locating ? (
              <ActivityIndicator size="small" color={ticket.onGround} />
            ) : (
              <Text style={styles.topBtnLabel}>אתר</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="החלף קניון"
            onPress={() => setPicking((p) => !p)}
            style={[styles.topBtn, picking && styles.topBtnActive]}
          >
            <Text style={styles.topBtnLabel}>{picking ? 'סגור רשימה' : 'החלף קניון'}</Text>
          </Pressable>
        </View>
      </View>

      {venue ? (
        <>
          <Text accessibilityRole="header" style={styles.title}>
            {venue.name}
          </Text>
          <View style={styles.subtitleRow}>
            {minute != null && <LivePill minute={minute} />}
            <Text style={styles.subtitle}>
              {venue.city} · {!filter.includeOnline ? 'בסניפים' : 'סניפים ואונליין'}
            </Text>
          </View>
        </>
      ) : (
        <Text accessibilityRole="header" style={styles.title}>
          בחר קניון
        </Text>
      )}

      {locateNote && <Text style={styles.locateNote}>{locateNote}</Text>}

      {picking && (
        <VenueSheet
          title="בחר קניון לסינון"
          selectedVenueId={venue?.id}
          countAt={countAt}
          onChoose={selectVenue}
          onClose={() => setPicking(false)}
        />
      )}

      {venue && (
        <>
          <View style={styles.stats}>
            <Stat figure={readyCount} label="מוכנות" />
            <View style={styles.vDivider} />
            <Stat figure={shownLive.length - readyCount} label="דורשות צעד" />
            <View style={styles.vDivider} />
            <Stat figure={storeGroups.length} label="חנויות" />
          </View>

          <View style={styles.searchRow}>
            <SearchField
              tone="ink"
              compact
              value={filter.query}
              onChange={(q) => setFilter((p) => ({ ...p, query: q }))}
              placeholder="חיפוש חנות, מוצר או מועדון"
              resultCount={shownLive.length}
            />
          </View>

          {/* Astryx TabList-inspired underline source strip: quiet chrome with a 2px ink indicator */}
          <View accessibilityRole="tablist" style={styles.sourceTabs}>
            {sourceOptions.map((opt) => {
              const active = filter.source === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="tab"
                  accessibilityLabel={`${opt.label}, ${opt.count}`}
                  aria-selected={active}
                  onPress={() => setFilter((p) => ({ ...p, source: opt.value }))}
                  style={[styles.sourceTab, active && styles.sourceTabActive]}
                >
                  <Text
                    style={[styles.sourceTabText, active && styles.sourceTabTextActive]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                  <Text style={[styles.sourceTabCount, active && styles.sourceTabCountActive]}>
                    {opt.count}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Horizontal store-category strip: quiet paper chips, ink fill when active */}
          {facets.categories.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catScroll}
              style={styles.catBar}
            >
              <Chip
                label="כל התחומים"
                count={allLive.length}
                active={filter.categories.length === 0}
                onPress={() => setFilter((p) => ({ ...p, categories: [] }))}
              />
              {facets.categories.map((cat) => (
                <Chip
                  key={cat.value}
                  label={cat.label}
                  count={cat.count}
                  active={filter.categories.includes(cat.value)}
                  onPress={() =>
                    setFilter((p) => ({
                      ...p,
                      categories: toggleFilterItem(p.categories, cat.value),
                    }))
                  }
                />
              ))}
            </ScrollView>
          )}

          {/* Filter Drawer trigger + View SegmentedControl on one quiet 40px utility row */}
          <View style={styles.utilityRow}>
            <Pressable
              accessibilityRole="button"
              aria-expanded={drawerOpen}
              accessibilityLabel={
                drawerBadge > 0 ? `סינון ומיון, ${drawerBadge} פעילים` : 'סינון ומיון'
              }
              onPress={() => setDrawerOpen((o) => !o)}
              style={({ pressed }) => [
                styles.drawerBtn,
                (drawerOpen || drawerBadge > 0) && styles.drawerBtnActive,
                pressed && styles.drawerBtnPressed,
              ]}
            >
              <Text
                style={[
                  styles.drawerBtnLabel,
                  (drawerOpen || drawerBadge > 0) && styles.drawerBtnLabelActive,
                ]}
              >
                {drawerBadge > 0 ? `סינון ומיון · ${drawerBadge}` : 'סינון ומיון'}
              </Text>
            </Pressable>

            <View accessibilityRole="tablist" style={styles.viewToggle}>
              <Pressable
                accessibilityRole="tab"
                aria-selected={filter.viewMode === 'tickets'}
                onPress={() => setFilter((p) => ({ ...p, viewMode: 'tickets' }))}
                style={[
                  styles.viewTab,
                  filter.viewMode === 'tickets' && styles.viewTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.viewTabText,
                    filter.viewMode === 'tickets' && styles.viewTabTextActive,
                  ]}
                >
                  הטבות
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                aria-selected={filter.viewMode === 'stores'}
                onPress={() => setFilter((p) => ({ ...p, viewMode: 'stores' }))}
                style={[
                  styles.viewTab,
                  filter.viewMode === 'stores' && styles.viewTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.viewTabText,
                    filter.viewMode === 'stores' && styles.viewTabTextActive,
                  ]}
                >
                  חנויות
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Active filter pills strip when drawer is collapsed */}
          {!drawerOpen && activePills.length > 0 && (
            <View style={styles.activeBar}>
              <View style={styles.activePills}>
                {activePills.map((pill) => (
                  <Pressable
                    key={pill.key}
                    accessibilityRole="button"
                    accessibilityLabel={`הסר סינון ${pill.label}`}
                    onPress={pill.onRemove}
                    style={styles.activePill}
                  >
                    <Text style={styles.activePillText}>{pill.label} ×</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="נקה את כל הסינונים"
                onPress={resetFilters}
                hitSlop={8}
              >
                <Text style={styles.clearLink}>נקה הכול</Text>
              </Pressable>
            </View>
          )}

          {/* Collapsible Filter & Sort Panel */}
          {drawerOpen && (
            <Panel style={styles.drawer}>
              {/* 1. Planned spend (cartAmount) */}
              <View style={styles.drawerBlock}>
                <Text style={styles.drawerHead}>סכום קנייה מתוכנן (₪)</Text>
                <Text style={styles.drawerHint}>
                  בודק מינימום קנייה ומחשב חיסכון מדויק בשקלים
                </Text>
                <View style={styles.spendGrid}>
                  <Chip
                    label="ללא הגבלה"
                    gridCell
                    active={filter.cartAmount == null}
                    onPress={() => applySpendPreset(null)}
                  />
                  {MALL_SPEND_PRESETS.map((amt) => (
                    <Chip
                      key={amt}
                      label={`₪${amt}`}
                      ltr
                      gridCell
                      active={filter.cartAmount === amt}
                      onPress={() => applySpendPreset(amt)}
                    />
                  ))}
                </View>
                <View style={styles.spendInputRow}>
                  <TextInput
                    value={spendText}
                    onChangeText={onSpendInputChange}
                    onFocus={() => setSpendFocused(true)}
                    onBlur={() => setSpendFocused(false)}
                    placeholder="או הזן סכום אחר בשקלים (למשל 280)"
                    placeholderTextColor={ticket.muted}
                    keyboardType="numeric"
                    style={[styles.spendInput, spendFocused && styles.spendInputFocused, webInputReset]}
                    accessibilityLabel="סכום קנייה מתוכנן בשקלים"
                  />
                  {spendText.length > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="נקה סכום"
                      onPress={() => applySpendPreset(null)}
                      style={styles.spendClear}
                    >
                      <Text style={styles.clearLink}>נקה</Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {/* 2. Cards & Clubs active in this mall */}
              {facets.programs.length > 0 && (
                <View style={styles.drawerBlock}>
                  <Text style={styles.drawerHead}>כרטיסים ומועדונים בקניון</Text>
                  <View style={styles.chipWrap}>
                    {facets.programs.map((prog) => {
                      const active = filter.programIds.includes(prog.id);
                      return (
                        <Pressable
                          key={prog.id}
                          accessibilityRole="button"
                          aria-pressed={active}
                          accessibilityLabel={`${prog.name}, ${prog.count}`}
                          onPress={() =>
                            setFilter((p) => ({
                              ...p,
                              programIds: toggleFilterItem(p.programIds, prog.id),
                            }))
                          }
                          style={[styles.progChip, active && styles.chipActive]}
                        >
                          {!prog.isPublic && <Crest programId={prog.id} size={18} />}
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {prog.name} {prog.count}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* 3. Benefit types */}
              {facets.types.length > 0 && (
                <View style={styles.drawerBlock}>
                  <Text style={styles.drawerHead}>סוג הטבה</Text>
                  <View style={styles.chipWrap}>
                    {facets.types.map((t) => (
                      <Chip
                        key={t.value}
                        label={t.label}
                        count={t.count}
                        active={filter.types.includes(t.value)}
                        onPress={() =>
                          setFilter((p) => ({
                            ...p,
                            types: toggleFilterItem(p.types, t.value),
                          }))
                        }
                      />
                    ))}
                  </View>
                </View>
              )}

              {/* 4. Readiness & Conditions */}
              <View style={styles.drawerBlock}>
                <Text style={styles.drawerHead}>תנאים ומוכנות</Text>
                <View style={styles.chipWrap}>
                  <Chip
                    label="מוכן לקופה עכשיו"
                    count={facets.flags.readyOnly}
                    active={filter.readyOnly}
                    onPress={() => setFilter((p) => ({ ...p, readyOnly: !p.readyOnly }))}
                  />
                  <Chip
                    label="ללא שובר מראש"
                    count={facets.flags.noVoucherOnly}
                    active={filter.noVoucherOnly}
                    onPress={() => setFilter((p) => ({ ...p, noVoucherOnly: !p.noVoucherOnly }))}
                  />
                  <Chip
                    label="כפל מבצעים"
                    count={facets.flags.stackableOnly}
                    active={filter.stackableOnly}
                    onPress={() => setFilter((p) => ({ ...p, stackableOnly: !p.stackableOnly }))}
                  />
                  <Chip
                    label="נגמר בקרוב"
                    count={facets.flags.endingSoonOnly}
                    active={filter.endingSoonOnly}
                    onPress={() =>
                      setFilter((p) => ({ ...p, endingSoonOnly: !p.endingSoonOnly }))
                    }
                  />
                  <Chip
                    label="כולל אונליין"
                    active={filter.includeOnline}
                    onPress={() => setFilter((p) => ({ ...p, includeOnline: !p.includeOnline }))}
                  />
                </View>
              </View>

              {/* 5. Sort order */}
              <View style={styles.drawerBlock}>
                <Text style={styles.drawerHead}>מיון</Text>
                <View accessibilityRole="radiogroup" style={styles.chipWrap}>
                  {MALL_SORT_ORDER.map((mode) => {
                    const active = filter.sortBy === mode;
                    return (
                      <Pressable
                        key={mode}
                        accessibilityRole="radio"
                        aria-checked={active}
                        accessibilityLabel={MALL_SORT_LABELS[mode]}
                        onPress={() => setFilter((p) => ({ ...p, sortBy: mode }))}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {MALL_SORT_LABELS[mode]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.drawerFooter}>
                <PrimaryButton
                  label={`הצג ${shownLive.length} הטבות`}
                  onPress={() => setDrawerOpen(false)}
                />
                {anyFilter && <GhostButton label="נקה הכול" onPress={resetFilters} />}
              </View>
            </Panel>
          )}
        </>
      )}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={rows}
        keyExtractor={(row: Row) => row.key}
        renderItem={renderRow}
        initialNumToRender={12}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        ListHeaderComponent={header}
      />
    </View>
  );
}

function Chip({
  label,
  count,
  active,
  ltr,
  gridCell,
  onPress,
}: {
  label: string;
  count?: number;
  active: boolean;
  ltr?: boolean;
  gridCell?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={active}
      accessibilityLabel={count != null ? `${label}, ${count}` : label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        gridCell && styles.chipGridCell,
        active && styles.chipActive,
        pressed && !active && styles.chipPressed,
      ]}
    >
      <Text
        style={[
          styles.chipText,
          active && styles.chipTextActive,
          ltr && styles.chipTextLtr,
        ]}
        numberOfLines={1}
      >
        {label}
        {count != null ? ` ${count}` : ''}
      </Text>
    </Pressable>
  );
}

function Stat({
  figure,
  label,
}: {
  figure: number;
  label: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statFigure}>{figure}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ticket.ground },
  list: { paddingBottom: space.s6 },

  head: {
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s2,
    gap: space.s2,
    alignItems: 'flex-start',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: space.s2,
  },
  back: { flexDirection: 'row', alignItems: 'center', gap: space.s1, minHeight: 40 },
  backGlyph: { fontSize: 22, lineHeight: 24, color: ticket.muted },
  backLabel: { fontFamily: fonts.latinText, fontSize: 15, lineHeight: 22, color: ticket.onGround2 },
  topControls: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  topBtn: {
    minHeight: 36,
    paddingHorizontal: space.s12,
    justifyContent: 'center',
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground,
  },
  topBtnActive: { backgroundColor: ticket.ground2, borderColor: ticket.onGround },
  topBtnLabel: { fontFamily: fonts.textMedium, fontSize: 13.5, color: ticket.onGround },

  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.s2, flexWrap: 'wrap' },
  subtitle: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 19, color: ticket.muted },
  title: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: ticket.onGround },
  locateNote: { fontFamily: fonts.latinText, fontSize: 13.5, lineHeight: 19, color: ticket.muted },

  stats: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    paddingVertical: space.s2,
    borderTopWidth: border.hairline,
    borderBottomWidth: border.hairline,
    borderColor: ticket.rule,
  },
  stat: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: space.s1,
    paddingHorizontal: space.s1,
  },
  vDivider: { width: border.hairline, backgroundColor: ticket.rule, alignSelf: 'stretch' },
  statFigure: {
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 26,
    color: ticket.onGround,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  statLabel: { fontFamily: fonts.latinText, fontSize: 13, lineHeight: 18, color: ticket.muted },

  searchRow: { alignSelf: 'stretch' },

  sourceTabs: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    borderBottomWidth: border.hairline,
    borderBottomColor: ticket.rule,
  },
  sourceTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s1,
    minHeight: 40,
    paddingHorizontal: space.s1,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  sourceTabActive: { borderBottomColor: ticket.onGround },
  sourceTabText: { fontFamily: fonts.latinText, fontSize: 13.5, color: ticket.muted },
  sourceTabTextActive: { color: ticket.onGround, fontFamily: fonts.textBold },
  sourceTabCount: {
    fontFamily: fonts.latinText,
    fontSize: 12,
    color: ticket.muted,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  sourceTabCountActive: { color: ticket.onGround, fontFamily: fonts.textMedium },

  catBar: { alignSelf: 'stretch', marginHorizontal: -space.s3 },
  catScroll: { paddingHorizontal: space.s3, gap: space.s2, paddingVertical: 2 },

  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    gap: space.s2,
  },
  drawerBtn: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: space.s12,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: ticket.ground2,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
  },
  drawerBtnActive: {
    backgroundColor: ticket.onGround,
    borderColor: ticket.onGround,
  },
  drawerBtnPressed: { opacity: 0.85 },
  drawerBtnLabel: { fontFamily: fonts.textMedium, fontSize: 14, lineHeight: 20, color: ticket.onGround },
  drawerBtnLabelActive: { color: ticket.ground },

  viewToggle: {
    flexDirection: 'row',
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground2,
  },
  viewTab: {
    minHeight: 40,
    paddingHorizontal: space.s12,
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  viewTabActive: { backgroundColor: ticket.onGround },
  viewTabText: { fontFamily: fonts.latinText, fontSize: 13.5, color: ticket.onGround2 },
  viewTabTextActive: { color: ticket.ground, fontFamily: fonts.textMedium },

  activeBar: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s2,
    paddingTop: space.s1,
  },
  activePills: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.s1 },
  activePill: {
    paddingHorizontal: space.s2,
    paddingVertical: space.s1,
    backgroundColor: ticket.ground2,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
  },
  activePillText: { fontFamily: fonts.latinText, fontSize: 12.5, color: ticket.onGround },
  clearLink: {
    fontFamily: fonts.textMedium,
    fontSize: 13.5,
    color: ticket.ink,
    textDecorationLine: 'underline',
  },

  drawer: {
    alignSelf: 'stretch',
    marginHorizontal: -space.s3,
    marginTop: space.s1,
    gap: space.s3,
  },
  drawerBlock: { alignSelf: 'stretch', gap: space.s2, alignItems: 'flex-start' },
  drawerHead: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: ticket.onGround },
  drawerHint: { ...type.caption },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  /* Even 3x2 grid for the 6 spend presets — eliminates the lone orphan chip (Hallmark F20). */
  spendGrid: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s2,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: space.s12,
    justifyContent: 'center',
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground,
    borderRadius: radius.sharp,
  },
  chipGridCell: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: space.s2,
  },
  chipPressed: { backgroundColor: ticket.ground3 },
  progChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
    paddingHorizontal: space.s12,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground,
    borderRadius: radius.sharp,
  },
  chipActive: {
    backgroundColor: ticket.onGround,
    borderColor: ticket.onGround,
  },
  chipText: { fontFamily: fonts.latinText, fontSize: 13.5, color: ticket.onGround },
  chipTextActive: { color: ticket.ground, fontFamily: fonts.textMedium },
  chipTextLtr: { writingDirection: 'ltr', fontVariant: ['tabular-nums', 'lining-nums'] },

  spendInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: space.s2,
  },
  spendInput: {
    flex: 1,
    ...type.body,
    backgroundColor: ticket.ground,
    borderWidth: border.hairline,
    borderColor: ticket.rule,
    paddingHorizontal: space.s12,
    paddingVertical: space.s2,
    textAlign: 'right',
    writingDirection: 'rtl',
    minHeight: 40,
  },
  spendInputFocused: {
    borderColor: ticket.ink,
  },
  spendClear: { paddingHorizontal: space.s2, paddingVertical: space.s2 },

  drawerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: space.s2,
    paddingTop: space.s1,
  },

  rollHead: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 27,
    color: ticket.onGround,
    paddingHorizontal: space.s3,
    paddingTop: space.s3,
    paddingBottom: space.s2,
    alignSelf: 'flex-start',
  },

  storeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s12,
    minHeight: 60,
    paddingHorizontal: space.s3,
    paddingVertical: space.s12,
    backgroundColor: ticket.ground,
    borderBottomWidth: border.hairline,
    borderBottomColor: ticket.rule,
  },
  storeRowOpen: { backgroundColor: ticket.ground2 },
  storeRowPressed: { backgroundColor: ticket.ground3 },
  storeInfo: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 2 },
  storeName: { fontFamily: fonts.textBold, fontSize: 17, lineHeight: 22, color: ticket.onGround },
  storeMeta: { fontFamily: fonts.latinText, fontSize: 13, lineHeight: 18, color: ticket.onGround2 },
  storeRight: { flexDirection: 'row', alignItems: 'center', gap: space.s2, flexShrink: 0 },
  storeBadge: {
    paddingHorizontal: space.s12,
    paddingVertical: space.s1,
    minWidth: 56,
    alignItems: 'center',
    borderBottomWidth: 3,
  },
  storeBadgeFigure: {
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 22,
    color: ticket.ink,
    fontVariant: ['tabular-nums', 'lining-nums'],
  },
  storeChevron: { fontFamily: fonts.latinText, fontSize: 14, color: ticket.muted },

  fold: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: space.s3,
    marginTop: space.s3,
    borderTopWidth: border.hairline,
    borderBottomWidth: border.hairline,
    borderColor: ticket.rule,
    backgroundColor: ticket.ground2,
  },
  foldTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 25, color: ticket.onGround },
  foldAction: { fontFamily: fonts.textMedium, fontSize: 14, color: ticket.onGround2, textDecorationLine: 'underline' },

  empty: {
    paddingHorizontal: space.s3,
    paddingTop: space.s5,
    gap: space.s3,
    alignItems: 'flex-start',
  },
  emptyTitle: { fontFamily: fonts.display, fontSize: 28, lineHeight: 33, color: ticket.onGround },
  emptyBody: { fontFamily: fonts.latinText, fontSize: 15, lineHeight: 22, color: ticket.onGround2 },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
});
