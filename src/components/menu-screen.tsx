'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fetchMenu, formatPrice, groupByScreen, type MenuItem, type MenuSection } from '@/lib/menu-data';

const POLL_INTERVAL_MS = 120_000;

// Simple line-art icons in the spirit of the reference PDF's small section
// glyphs (flask, cup, whisk, etc.) — hand-drawn outlines, not emoji.
type IconKey = 'flask' | 'cup' | 'pitcher' | 'whisk' | 'tea' | 'glass' | 'croissant' | 'cake' | 'sandwich' | 'dot';

function Icon({ name, style }: { name: IconKey; style?: React.CSSProperties }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const paths: Record<IconKey, React.ReactNode> = {
    flask: (
      <>
        <path d="M9 2h6M10 2v6l-5 10a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-10V2" />
        <path d="M7.5 15h9" />
      </>
    ),
    cup: (
      <>
        <path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Z" />
        <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" />
        <path d="M4 8V5h13v3" />
      </>
    ),
    pitcher: <path d="M6 3h8l-1 4h2l2 3-3 11H8L5 10l2-3h2L6 3Z" />,
    whisk: (
      <>
        <path d="M4 12c0 4 3.5 8 8 8s8-4 8-8" />
        <path d="M12 2v6M9 3l1 5M15 3l-1 5" />
      </>
    ),
    tea: (
      <>
        <path d="M5 10h11a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3H8a4 4 0 0 1-4-4v-3Z" />
        <path d="M5 11H2M9 6v4" />
        <path d="M18 11l3-1-1 4" />
      </>
    ),
    glass: (
      <>
        <path d="M7 4h10l-1.3 15.2a2 2 0 0 1-2 1.8h-3.4a2 2 0 0 1-2-1.8L7 4Z" />
        <path d="M14 2l1 6" />
      </>
    ),
    croissant: <path d="M4 15c2-7 8-11 14-10-1 1-2 2-2 4 2 0 3 1 4 2-1 3-4 5-7 5-1 2-2 3-4 3-3 0-5-2-5-4Z" />,
    cake: (
      <>
        <path d="M4 20h16M6 20l1-9 5-6 5 6 1 9" />
        <path d="M9 11h6" />
      </>
    ),
    sandwich: (
      <>
        <path d="M3 11h18l-2 7a2 2 0 0 1-2 1.6H7A2 2 0 0 1 5 18l-2-7Z" />
        <path d="M3 11c1-4 4-7 9-7s8 3 9 7" />
      </>
    ),
    dot: <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />,
  };
  return (
    <svg {...common} width="1em" height="1em" style={style}>
      {paths[name]}
    </svg>
  );
}

// Per-screen layout: which section is the big "featured" hero box (if any),
// and the display order / icon / numbering for the rest. Sections not
// listed here still render, appended at the end in whatever order the API
// returned them, so nothing from the live data ever silently disappears.
interface ScreenConfig {
  pageLabel: string;
  title: string;
  hero: { name: string; tagline: string } | null;
  order: { name: string; icon: IconKey; tagline?: string }[];
  // When set, the hero shows this one generic price instead of listing
  // individual items (screen 1 points here to screen 3 for the full list).
  heroPrice?: number;
  // Which screen's live data to fetch, when it differs from the page's own
  // number (screen 3 mirrors screen 1's Lab Experience data, rather than
  // needing its own duplicate rows in the DB).
  dataScreen?: number;
  // Render only the hero section — no other sections, Add-Ons, or
  // Good to know / Cold foam footers.
  heroOnly?: boolean;
}

const SCREEN_CONFIG: Record<number, ScreenConfig> = {
  1: {
    pageLabel: 'MENU — 01 / 02',
    title: 'COFFEE',
    hero: { name: 'The Lab Experience', tagline: 'FEATURED · SLOW BREWS, ESPRESSO & MATCHA' },
    order: [
      { name: 'Classic', icon: 'cup' },
      { name: 'Speciality Espresso', icon: 'pitcher' },
      { name: 'Winter Lattes', icon: 'whisk' },
    ],
  },
  2: {
    pageLabel: 'MENU — 02 / 02',
    title: 'BEYOND COFFEE',
    hero: null,
    order: [
      { name: 'Matcha Bar', icon: 'whisk' },
      { name: 'Chai', icon: 'tea' },
      { name: 'Refreshers', icon: 'glass' },
      { name: 'Deli', icon: 'sandwich' },
      { name: 'Viennoiserie', icon: 'croissant', tagline: 'Freshly baked, ask your barista' },
      { name: 'Patisserie', icon: 'cake', tagline: 'Ask your barista' },
    ],
  },
  3: {
    pageLabel: 'FEATURED MENU',
    title: 'THE LAB EXPERIENCE',
    hero: { name: 'The Lab Experience', tagline: 'FEATURED · SLOW BREWS, ESPRESSO & MATCHA' },
    order: [],
    dataScreen: 1,
    heroOnly: true,
  },
};

// Display-only renames — the underlying DB section name (used for data
// lookups above) stays "Matcha Bar" so the live screens are unaffected.
const DISPLAY_NAME: Record<string, string> = {
  'Matcha Bar': 'Ceremonial Matcha',
};

// Presentation overrides for The Lab Experience: every item shows as one
// size, with Aeropress and Pour Over specifically as hot (the rest stay
// iced, inherited from the real data).
function labOverrides(item: MenuItem): { hot?: boolean; iced?: boolean; sizes?: string[] } {
  if (item.name === 'Pour Over') return { hot: true, iced: false, sizes: ['ONE SIZE'] };
  if (item.name === 'Aeropress') return { hot: true, iced: false, sizes: ['ONE SIZE'] };
  return { sizes: ['ONE SIZE'] };
}

// Draft-only: "Pour Over" doesn't exist as a real menu item yet, so it's
// injected here (not written to the DB) right after Aeropress, matching
// the owner's reference layout without touching the live Lab Experience data.
function withPourOver(items: MenuItem[]): MenuItem[] {
  const aeropressIndex = items.findIndex((i) => i.name === 'Aeropress');
  if (aeropressIndex === -1) return items;
  const pourOver: MenuItem = {
    ...items[aeropressIndex],
    id: 'draft-pour-over',
    name: 'Pour Over',
    description: '',
  };
  const result = items.slice();
  result.splice(aeropressIndex + 1, 0, pourOver);
  return result;
}

// Draft-only, same approach as withPourOver above: "Winter Lattes" isn't a
// real section in the DB, so it's built here and slotted into screen 1's
// order (below Speciality Espresso) without touching live data.
function winterLattesSection(): MenuSection {
  const base = { screen: 1, section: 'Winter Lattes', sectionOrder: 0, hotPrice: '', coldPrice: '', price: 7.95, imageUrl: null, sortOrder: 0, description: '' };
  return {
    name: 'Winter Lattes',
    items: [
      { ...base, id: 'draft-winter-1', name: 'Peppermint White Mocha Latte', hotIced: 'Hot/Iced', hotSize: '12/16 oz', coldSize: '16/20 oz', sortOrder: 0 },
      { ...base, id: 'draft-winter-2', name: 'Tiramisu Latte', hotIced: 'Hot/Iced', hotSize: '12/16 oz', coldSize: '16/20 oz', sortOrder: 1 },
      { ...base, id: 'draft-winter-3', name: 'Ube Latte', hotIced: 'Hot', hotSize: '12/16 oz', coldSize: '', sortOrder: 2 },
    ],
  };
}

const ADD_ONS = ['Go large — $1', 'Add a double shot — $3', 'Alternative milk — $0.50', 'Add foam — $1', 'Add a flavor — $1'];
const COLD_FOAM = ['Vanilla', 'Banana', 'Strawberry', 'Fall'];

// Presentation-only "signature" badge — not stored in the DB, so the
// marked items/sections are hardcoded here, same approach as DISPLAY_NAME.
const SIGNATURE_ITEMS = new Set(['Salep Latte', 'Banana Bread Latte', 'Biscoff Latte', 'Mango Dragon Fruit', 'Strawberry Acai']);
const SIGNATURE_SECTIONS = new Set(['Matcha Bar']);
function isSignatureItem(item: MenuItem): boolean {
  return SIGNATURE_ITEMS.has(item.name) || SIGNATURE_SECTIONS.has(item.section);
}

// "12/16 oz" -> ['M','L']; "8/12/16 oz" -> ['S','M','L']; "5 oz" -> ['ONE SIZE']
function sizeLabels(value: string): string[] {
  const segments = value
    .replace(/oz/gi, '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length <= 1) return ['ONE SIZE'];
  if (segments.length === 2) return ['M', 'L'];
  return ['S', 'M', 'L'];
}

// Scales up the ceiling (the 3rd, viewport-width-capped value) of every
// clamp() in a style object, leaving the mobile-facing min/slope alone —
// used to give screen 1's item rows extra size now that removing the Lab
// Experience list freed up room on the 55in TV, without touching how the
// same styles render on phones or on other screens.
function scaleClamps(value: string, factor: number): string {
  return value.replace(/clamp\(([^,]+),([^,]+),([^)]+)\)/g, (_match, min, pref, max) => {
    const trimmedMax = (max as string).trim();
    const num = parseFloat(trimmedMax);
    if (Number.isNaN(num)) return `clamp(${min},${pref},${max})`;
    const unit = trimmedMax.replace(/^-?[\d.]+/, '');
    const newMax = Math.round(num * factor * 100) / 100;
    return `clamp(${min},${pref},${newMax}${unit})`;
  });
}

function scaleStyle(style: React.CSSProperties, factor?: number): React.CSSProperties {
  if (!factor) return style;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(style)) {
    if (typeof value === 'string') out[key] = scaleClamps(value, factor);
    else if (typeof value === 'number' && key !== 'fontWeight') out[key] = Math.round(value * factor * 100) / 100;
    else out[key] = value;
  }
  return out as React.CSSProperties;
}

function DrinkRow({
  item,
  dark,
  overrides,
  scale,
}: {
  item: MenuItem;
  dark?: boolean;
  overrides?: { hot?: boolean; iced?: boolean; sizes?: string[] };
  scale?: number;
}) {
  const showHot = overrides?.hot ?? Boolean(item.hotSize);
  const showIced = overrides?.iced ?? Boolean(item.coldSize);
  const sizes = overrides?.sizes ?? sizeLabels(item.hotSize || item.coldSize);
  // When scaled up (screen 1), let the row wrap trailing badges/price to a
  // second line instead of squeezing the name below its narrowest word —
  // the combination of a bigger name font plus a SIGNATURE badge otherwise
  // has nowhere near enough room to keep everything on one line.
  const nameStyle = { ...scaleStyle(dark ? styles.rowNameDark : styles.rowName, scale), ...(scale ? { minWidth: 'min-content' as const } : {}) };
  const lineStyle = { ...scaleStyle(styles.rowLine, scale), ...(scale ? { flexWrap: 'wrap' as const } : {}) };
  return (
    <div style={scaleStyle(styles.row, scale)}>
      <div style={lineStyle}>
        <span style={nameStyle}>{item.name}</span>
        {isSignatureItem(item) && <span style={{ ...styles.pill, ...styles.pillSignature }}>SIGNATURE</span>}
        {showHot && <span style={{ ...styles.pill, ...styles.pillHot }}>HOT</span>}
        {showIced && <span style={{ ...styles.pill, ...styles.pillIced }}>ICED</span>}
        <span style={dark ? styles.leaderDark : styles.leader} />
        {sizes.map((s) => (
          <span key={s} style={dark ? styles.sizeBoxDark : styles.sizeBox}>
            {s}
          </span>
        ))}
        <span style={scaleStyle(dark ? styles.rowPriceDark : styles.rowPrice, scale)}>{formatPrice(item.price)}</span>
      </div>
      {item.description && <p style={scaleStyle(dark ? styles.rowDescDark : styles.rowDesc, scale)}>{item.description}</p>}
    </div>
  );
}

function FoodRow({ item, dark, scale }: { item: MenuItem; dark?: boolean; scale?: number }) {
  const nameStyle = { ...scaleStyle(dark ? styles.rowNameDark : styles.rowName, scale), ...(scale ? { minWidth: 'min-content' as const } : {}) };
  const lineStyle = { ...scaleStyle(styles.rowLine, scale), ...(scale ? { flexWrap: 'wrap' as const } : {}) };
  return (
    <div style={scaleStyle(styles.row, scale)}>
      <div style={lineStyle}>
        <span style={nameStyle}>{item.name}</span>
        <span style={dark ? styles.leaderDark : styles.leader} />
        <span style={scaleStyle(dark ? styles.rowPriceDark : styles.rowPrice, scale)}>{formatPrice(item.price)}</span>
      </div>
      {item.description && <p style={scaleStyle(dark ? styles.rowDescDark : styles.rowDesc, scale)}>{item.description}</p>}
    </div>
  );
}

function TwoColGrid({
  items,
  food,
  dark,
  getOverrides,
  scale,
  vGap,
}: {
  items: MenuItem[];
  food?: boolean;
  dark?: boolean;
  getOverrides?: (item: MenuItem) => { hot?: boolean; iced?: boolean; sizes?: string[] } | undefined;
  scale?: number;
  // Vertical space between items — independent of `scale`, which only
  // governs font size and must stay driven by the horizontal fit
  // measurement, not by how much empty space happens to be left below.
  vGap?: number;
}) {
  const splitAt = Math.ceil(items.length / 2);
  const cols = [items.slice(0, splitAt), items.slice(splitAt)];
  return (
    <div style={styles.grid}>
      {cols.map(
        (col, i) =>
          col.length > 0 && (
            <div key={i} style={{ ...scaleStyle(styles.gridCol, scale), ...(vGap !== undefined ? { gap: vGap } : {}) }}>
              {col.map((item) =>
                food ? (
                  <FoodRow key={item.id} item={item} dark={dark} scale={scale} />
                ) : (
                  <DrinkRow key={item.id} item={item} dark={dark} overrides={getOverrides?.(item)} scale={scale} />
                )
              )}
            </div>
          )
      )}
    </div>
  );
}

function HeroSection({
  section,
  index,
  tagline,
  price,
}: {
  section: MenuSection;
  index: number;
  tagline: string;
  // When set, the hero shows a single generic price instead of listing
  // individual items — used on screen 1, where the Lab Experience has
  // moved to its own dedicated screen-3 display.
  price?: number;
}) {
  return (
    <div style={styles.hero}>
      <p style={styles.heroKicker}>
        {String(index).padStart(2, '0')} — {tagline}
      </p>
      <div style={styles.heroHead}>
        <h2 style={styles.heroTitle}>{section.name}</h2>
        <div style={styles.heroNote}>
          <p style={styles.heroNoteTitle}>Choose your drink</p>
          <p style={styles.heroNoteBody}>Any drink here can be made with the beans of your choice.</p>
        </div>
        {price !== undefined && (
          <div style={styles.heroPrice}>
            <p style={styles.heroPriceLabel}>Starting at</p>
            <p style={styles.heroPriceValue}>{formatPrice(price)}</p>
          </div>
        )}
      </div>
      {price === undefined && <TwoColGrid items={withPourOver(section.items)} dark getOverrides={labOverrides} />}
    </div>
  );
}

function NumberedSection({
  section,
  index,
  icon,
  food,
  tagline,
  scale,
  vGap,
}: {
  section: MenuSection;
  index: number;
  icon: IconKey;
  food: boolean;
  tagline?: string;
  scale?: number;
  vGap?: number;
}) {
  return (
    <section style={styles.section}>
      <div style={styles.sectionHead}>
        <span style={styles.sectionNum}>{String(index).padStart(2, '0')}</span>
        <h2 style={styles.sectionTitle}>{DISPLAY_NAME[section.name] ?? section.name}</h2>
        {SIGNATURE_SECTIONS.has(section.name) && <span style={{ ...styles.pill, ...styles.pillSignature }}>SIGNATURE</span>}
        <div style={styles.sectionRule} />
        <Icon name={icon} style={styles.sectionIcon} />
      </div>
      {tagline && <p style={styles.sectionTagline}>{tagline}</p>}
      <TwoColGrid items={section.items} food={food} scale={scale} vGap={vGap} />
    </section>
  );
}

function GoodToKnow() {
  return (
    <div style={styles.gtk}>
      <p style={styles.gtkTitle}>Good to know</p>
      <div style={styles.gtkRow}>
        <span style={styles.gtkKey}>M · Medium</span>
        <span>12 oz hot · 16 oz iced</span>
      </div>
      <div style={styles.gtkRow}>
        <span style={styles.gtkKey}>L · Large</span>
        <span>16 oz hot · 20 oz iced</span>
      </div>
    </div>
  );
}

function AddOns() {
  return (
    <section style={styles.section}>
      <div style={styles.sectionHead}>
        <h2 style={styles.sectionTitle}>Add-Ons</h2>
        <div style={styles.sectionRule} />
      </div>
      <div style={styles.chips}>
        {ADD_ONS.map((a) => (
          <span key={a} style={styles.chip}>
            {a}
          </span>
        ))}
      </div>
    </section>
  );
}

function ColdFoam() {
  return (
    <section style={styles.section}>
      <div style={styles.sectionHead}>
        <h2 style={styles.sectionTitle}>Add A Cold Foam</h2>
        <div style={styles.sectionRule} />
      </div>
      <div style={styles.chips}>
        {COLD_FOAM.map((f) => (
          <span key={f} style={styles.chip}>
            {f}
          </span>
        ))}
      </div>
    </section>
  );
}

// Screen 1's Classic/Speciality Espresso rows get enlarged to use the room
// freed up by moving the Lab Experience list to screen 3 — but CSS clamp()
// alone can't target "only when there's room to spare": its ceiling is flat
// for any width past ~714px, so a flat scale factor that fits a 1920px TV
// wraps badges onto a second line on a narrower laptop or a TV whose real
// browser viewport isn't quite 1920. Instead of guessing a breakpoint, this
// measures the actual rendered row widths right after the unscaled content
// first mounts and solves for the largest scale that still keeps every
// row's badges and price on one line, with a safety margin for
// cross-device font-rendering differences. It recomputes on resize so it
// keeps adapting if the kiosk window or a browser's zoom level changes.
const MIN_ITEM_SCALE = 1;
const MAX_ITEM_SCALE = 1.3;
const ITEM_SCALE_SAFETY_MARGIN = 0.92;

function computeItemScale(root: HTMLElement): number | null {
  const sections = root.querySelectorAll('section');
  let minFactor = Infinity;
  sections.forEach((sec) => {
    const grid = sec.children[1];
    if (!grid) return;
    Array.from(grid.children).forEach((col) => {
      Array.from(col.children).forEach((row) => {
        const line = row.children[0] as HTMLElement | undefined;
        if (!line || line.children.length < 2) return;
        const children = Array.from(line.children) as HTMLElement[];
        const nameEl = children[0];
        const priceEl = children[children.length - 1];
        const scalablePortion = nameEl.getBoundingClientRect().width + priceEl.getBoundingClientRect().width;
        if (scalablePortion <= 0) return;
        // Everything between name and price except the flexible dotted
        // leader (the only empty-text child) has a fixed width we don't
        // scale, so it comes straight out of the budget available to grow
        // the name/price into.
        const fixed = children
          .slice(1, -1)
          .filter((c) => (c.textContent ?? '').trim() !== '')
          .reduce((sum, c) => sum + c.getBoundingClientRect().width, 0);
        const gapPx = parseFloat(getComputedStyle(line).columnGap || getComputedStyle(line).gap || '0');
        const available = line.getBoundingClientRect().width - fixed - gapPx * (children.length - 1);
        const factor = available / scalablePortion;
        if (factor < minFactor) minFactor = factor;
      });
    });
  });
  if (!Number.isFinite(minFactor)) return null;
  return Math.max(MIN_ITEM_SCALE, Math.min(MAX_ITEM_SCALE, minFactor * ITEM_SCALE_SAFETY_MARGIN));
}

export default function MenuScreen({ screen }: { screen: 1 | 2 | 3 }) {
  const [sections, setSections] = useState<MenuSection[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [itemScale, setItemScale] = useState(1);
  const mainRef = useRef<HTMLElement>(null);
  const config = SCREEN_CONFIG[screen];
  const dataScreen = config.dataScreen ?? screen;
  // Screens 1 and 2 both get the larger, more spaced-out item rows and the
  // Lab Experience dark-brown header; screen 3 (the dedicated Lab
  // Experience display) is left as it was.
  const enlarged = screen === 1 || screen === 2;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const items = await fetchMenu();
      if (!cancelled) {
        setSections(groupByScreen(items, dataScreen));
        setLoaded(true);
      }
    }
    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [dataScreen]);

  useLayoutEffect(() => {
    if (!enlarged || !loaded) return;
    const root = mainRef.current;
    if (!root) return;
    // The DOM is already laid out at the baseline (unscaled) size here, so
    // this measures real glyph widths synchronously before the browser
    // paints — no flicker on load.
    const initial = computeItemScale(root);
    if (initial !== null) setItemScale(initial);

    // A real kiosk display never resizes, but fall back to baseline and
    // remeasure a frame later if the window ever does (e.g. during local
    // testing), so the next measurement reflects actual widths rather than
    // compounding an earlier guess.
    let raf = 0;
    const onResize = () => {
      setItemScale(1);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = computeItemScale(root);
        if (next !== null) setItemScale(next);
      });
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [screen, loaded]);

  const byName = new Map(sections.map((s) => [s.name, s]));
  const hero = config.hero ? byName.get(config.hero.name) : undefined;
  const orderedNames = new Set(config.order.map((o) => o.name).concat(config.hero ? [config.hero.name] : []));
  // Sections configured above always render their header — even with zero
  // items (e.g. Viennoiserie/Patisserie kept as empty placeholders) —
  // instead of disappearing when there's no matching data.
  const rest = config.order.map((o) => ({
    section: o.name === 'Winter Lattes' ? winterLattesSection() : byName.get(o.name) ?? { name: o.name, items: [] },
    icon: o.icon,
    tagline: o.tagline,
  }));
  // Anything the API returns that isn't explicitly placed above still shows,
  // using a generic icon, instead of silently vanishing from the draft.
  const extra = sections
    .filter((s) => !orderedNames.has(s.name))
    .map((s) => ({ section: s, icon: 'dot' as IconKey, tagline: undefined as string | undefined }));
  const allSections = config.heroOnly ? [] : [...rest, ...extra];

  return (
    <main style={styles.page} ref={mainRef}>
      <div style={enlarged || screen === 3 ? { ...styles.headerBar, backgroundColor: LAB_BG } : styles.headerBar}>
        <div>
          <p style={styles.pageLabel}>{config.pageLabel}</p>
          <h1 style={styles.pageTitle}>{config.title}</h1>
        </div>
      </div>

      {/* Same treatment as the live menu screens: a big, low-opacity, centered
          watermark behind the content, blended with 'multiply' so the logo's
          white background drops out against the cream page. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/logo.jpg" alt="" style={styles.watermark} />

      <div style={enlarged ? { ...styles.body, maxWidth: 1700, gap: 50 } : styles.body}>
        {!loaded ? (
          <p style={styles.emptyText}>Loading…</p>
        ) : (
          <>
            {hero && <HeroSection section={hero} index={1} tagline={config.hero!.tagline} price={config.heroPrice} />}
            {allSections.map((r, i) => (
              <NumberedSection
                key={r.section.name}
                section={r.section}
                index={i + (hero ? 2 : 1)}
                icon={r.icon}
                tagline={r.tagline}
                food={!r.section.items.some((it) => it.hotSize || it.coldSize)}
                scale={enlarged && itemScale > 1 ? itemScale : undefined}
                vGap={enlarged ? 30 : undefined}
              />
            ))}
            {!config.heroOnly && <AddOns />}
            {screen === 1 && <GoodToKnow />}
            {screen === 2 && <ColdFoam />}
          </>
        )}
      </div>

      <div style={styles.footerBar}>
        <span>Ask your barista about milk options</span>
        <span>18g Coffee &amp; Roastery</span>
      </div>
    </main>
  );
}

const MAROON = '#8B4238';
const MAROON_DARK = '#6E342C';
const CREAM = '#F3ECDE';
const INK = '#2A1E17';
const GOLD = '#E8C77A';
const LAB_BG = '#3A281F';

const styles: Record<string, React.CSSProperties> = {
  page: {
    position: 'relative',
    minHeight: '100vh',
    width: '100%',
    backgroundColor: CREAM,
    display: 'flex',
    flexDirection: 'column',
    fontFamily: 'var(--font-menu)',
    overflow: 'hidden',
  },
  watermark: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: '70%',
    maxWidth: 640,
    height: 'auto',
    opacity: 0.1,
    mixBlendMode: 'multiply',
    pointerEvents: 'none',
  },
  headerBar: {
    backgroundColor: MAROON,
    padding: 'clamp(20px, 3vw, 36px) clamp(24px, 4vw, 48px)',
    display: 'flex',
    alignItems: 'center',
  },
  pageLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 'clamp(11px, 2.2vw, 18px)',
    fontWeight: 700,
    letterSpacing: '3px',
    margin: 0,
  },
  pageTitle: {
    color: '#fff',
    fontSize: 'clamp(32px, 9vw, 76px)',
    fontWeight: 800,
    letterSpacing: '1px',
    textTransform: 'uppercase',
    margin: 0,
  },
  // Same content width as the live screens (menu-screen.tsx) — this is
  // meant to sit on the same 55in TV.
  body: {
    position: 'relative',
    flex: 1,
    padding: 'clamp(24px, 4vw, 48px)',
    display: 'flex',
    flexDirection: 'column',
    gap: 34,
    maxWidth: 1200,
    width: '100%',
    marginInline: 'auto',
  },
  emptyText: {
    color: 'rgba(42,30,23,0.5)',
    fontSize: 28,
  },
  hero: {
    backgroundColor: LAB_BG,
    borderRadius: 14,
    border: `1px solid rgba(243,236,222,0.25)`,
    padding: 'clamp(20px, 3vw, 36px)',
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
  },
  heroKicker: {
    color: 'rgba(243,236,222,0.6)',
    fontSize: 'clamp(12px, 2.6vw, 17px)',
    fontWeight: 700,
    letterSpacing: '2px',
    margin: 0,
  },
  heroHead: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16,
  },
  heroTitle: {
    color: CREAM,
    fontSize: 'clamp(28px, 8vw, 68px)',
    fontWeight: 800,
    letterSpacing: '1px',
    textTransform: 'uppercase',
    margin: 0,
  },
  heroNote: {
    border: `1px solid rgba(243,236,222,0.3)`,
    borderRadius: 8,
    padding: '12px 18px',
    maxWidth: 400,
  },
  heroNoteTitle: {
    color: '#E0A84E',
    fontSize: 'clamp(11px, 2.2vw, 15px)',
    fontWeight: 700,
    letterSpacing: '1.5px',
    margin: '0 0 5px',
  },
  heroNoteBody: {
    color: 'rgba(243,236,222,0.8)',
    fontSize: 'clamp(12px, 2.4vw, 17px)',
    lineHeight: 1.4,
    margin: 0,
  },
  heroPrice: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 2,
  },
  heroPriceLabel: {
    color: 'rgba(243,236,222,0.6)',
    fontSize: 'clamp(11px, 2.2vw, 15px)',
    fontWeight: 700,
    letterSpacing: '1.5px',
    textTransform: 'uppercase',
    margin: 0,
  },
  heroPriceValue: {
    color: '#E0A84E',
    fontSize: 'clamp(28px, 6vw, 52px)',
    fontWeight: 800,
    fontVariantNumeric: 'tabular-nums',
    margin: 0,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
  },
  sectionHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
  },
  sectionNum: {
    color: MAROON,
    fontSize: 'clamp(13px, 2.8vw, 20px)',
    fontWeight: 800,
    fontVariantNumeric: 'tabular-nums',
  },
  sectionTitle: {
    backgroundColor: LAB_BG,
    color: '#fff',
    fontSize: 'clamp(15px, 3.6vw, 26px)',
    fontWeight: 800,
    letterSpacing: '1px',
    textTransform: 'uppercase',
    padding: 'clamp(6px, 1.6vw, 10px) clamp(12px, 3vw, 22px)',
    borderRadius: 6,
    margin: 0,
    whiteSpace: 'nowrap',
  },
  sectionRule: {
    flex: 1,
    height: 0,
    borderTop: `2px solid ${MAROON_DARK}`,
    opacity: 0.4,
  },
  sectionIcon: {
    fontSize: 'clamp(18px, 4vw, 30px)',
    color: MAROON,
    opacity: 0.6,
    flexShrink: 0,
  },
  sectionTagline: {
    color: MAROON,
    fontSize: 'clamp(12px, 2.4vw, 18px)',
    fontStyle: 'italic',
    fontWeight: 600,
    margin: 0,
  },
  grid: {
    display: 'flex',
    gap: 'clamp(16px, 4vw, 42px)',
    flexWrap: 'wrap',
    minWidth: 0,
  },
  gridCol: {
    flex: '1 1 320px',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 15,
  },
  row: {
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
  },
  rowLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 'clamp(5px, 1.4vw, 10px)',
  },
  // Deliberately NOT nowrap: a long name needs to wrap to a second line
  // instead of pushing the pills/size boxes/price off the edge of the
  // screen — that's what was clipping corners at the larger font size.
  rowName: {
    color: INK,
    fontSize: 'clamp(16px, 4.2vw, 30px)',
    fontWeight: 800,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  rowNameDark: {
    color: CREAM,
    fontSize: 'clamp(16px, 4.2vw, 30px)',
    fontWeight: 800,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  pill: {
    fontSize: 'clamp(10px, 2.2vw, 15px)',
    fontWeight: 800,
    letterSpacing: '0.5px',
    padding: 'clamp(2px, 0.6vw, 4px) clamp(6px, 1.6vw, 10px)',
    borderRadius: 4,
    color: '#fff',
    whiteSpace: 'nowrap',
  },
  pillHot: {
    backgroundColor: '#B34A3C',
  },
  pillIced: {
    backgroundColor: '#3A5A74',
  },
  pillSignature: {
    backgroundColor: GOLD,
    color: INK,
  },
  leader: {
    flex: 1,
    height: 0,
    borderBottom: `2px dotted rgba(42,30,23,0.3)`,
    marginTop: 10,
  },
  leaderDark: {
    flex: 1,
    height: 0,
    borderBottom: `2px dotted rgba(243,236,222,0.3)`,
    marginTop: 10,
  },
  sizeBox: {
    border: `1.5px solid rgba(42,30,23,0.4)`,
    borderRadius: 5,
    padding: 'clamp(2px, 0.5vw, 3px) clamp(6px, 1.6vw, 10px)',
    fontSize: 'clamp(11px, 2.6vw, 18px)',
    fontWeight: 700,
    color: INK,
    whiteSpace: 'nowrap',
  },
  sizeBoxDark: {
    border: `1.5px solid rgba(243,236,222,0.4)`,
    borderRadius: 5,
    padding: 'clamp(2px, 0.5vw, 3px) clamp(6px, 1.6vw, 10px)',
    fontSize: 'clamp(11px, 2.6vw, 18px)',
    fontWeight: 700,
    color: CREAM,
    whiteSpace: 'nowrap',
  },
  rowPrice: {
    color: MAROON,
    fontSize: 'clamp(16px, 4.2vw, 30px)',
    fontWeight: 800,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  rowPriceDark: {
    color: '#E0A84E',
    fontSize: 'clamp(16px, 4.2vw, 30px)',
    fontWeight: 800,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  rowDesc: {
    color: INK,
    fontSize: 'clamp(12px, 2.4vw, 17px)',
    fontWeight: 600,
    fontStyle: 'italic',
    margin: 0,
    lineHeight: 1.3,
  },
  rowDescDark: {
    color: 'rgba(243,236,222,0.65)',
    fontSize: 'clamp(13px, 2.6vw, 19px)',
    fontStyle: 'italic',
    margin: 0,
  },
  gtk: {
    border: `1.5px solid ${MAROON}`,
    borderRadius: 10,
    padding: '20px 26px',
    maxWidth: 480,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  gtkTitle: {
    color: MAROON,
    fontSize: 'clamp(12px, 2.4vw, 18px)',
    fontWeight: 800,
    letterSpacing: '1.5px',
    textTransform: 'uppercase',
    margin: '0 0 4px',
  },
  gtkRow: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 16,
    fontSize: 'clamp(13px, 2.6vw, 19px)',
    color: INK,
  },
  gtkKey: {
    fontWeight: 800,
  },
  chips: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 18,
  },
  chip: {
    border: `1.5px solid rgba(42,30,23,0.4)`,
    borderRadius: 10,
    padding: 'clamp(8px, 2vw, 16px) clamp(12px, 3vw, 26px)',
    fontSize: 'clamp(14px, 3vw, 24px)',
    fontWeight: 700,
    color: INK,
  },
  footerBar: {
    backgroundColor: MAROON_DARK,
    color: 'rgba(255,255,255,0.85)',
    fontSize: 'clamp(11px, 2.2vw, 16px)',
    fontWeight: 700,
    letterSpacing: '1px',
    textTransform: 'uppercase',
    padding: 'clamp(8px, 1.6vw, 16px) clamp(24px, 4vw, 48px)',
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 16px',
    justifyContent: 'space-between',
  },
};
