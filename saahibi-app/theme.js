/**
 * Central design tokens for Saahibi.
 *
 * Change the app's look by editing values here — every screen and component
 * imports its colors, spacing, and radii from this file. No component should
 * hardcode a hex value.
 *
 * The look follows a dark "ATC" style: navy-black surfaces, yellow-orange
 * primary actions, magenta highlights, and condensed uppercase headings.
 */

export const COLORS = {
  // Surfaces
  background: '#12141F', // navy-black app background
  surface: '#1C1F2D', // cards
  surfaceAlt: '#252939', // subtle inset panels (notes, chips, tracks)
  surfaceDeep: '#FFB224', // filled primary surfaces (primary buttons)

  // Deep purple panels (card backs, "up next" panels) with light text
  panelDeep: '#2B1650',
  onPanel: '#FFFFFF',

  // Brand
  primary: '#FFB224', // yellow-orange — actions, active states, accents on dark
  primarySoft: '#3A2E14', // tinted yellow wash (icon chips, highlights)
  accent: '#D63AF9', // magenta — current item, highlight borders
  accentSoft: '#3A1B4A', // soft magenta wash — highlighted word background
  onAccent: '#FFFFFF',

  // Root meaning (card back + root letters inside words)
  root: '#C93C45', // filled red surfaces (card back) — light text on top
  rootSoft: '#3A1D24',
  onRoot: '#FFF5F4', // text on the red card back

  // Arabic word segment coloring
  rootLetters: '#FF6B70', // root letters inside a word
  particle: '#56D6A0', // particles / prefixes (في، بِ، ال …)

  // Mastery (Vocab tiles, quiz review) — weak red, strong green
  weak: '#FF5A5F',
  weakSoft: '#3A1D24',
  weakBorder: '#6B2A33',
  strong: '#3DDC84',
  strongSoft: '#16352A',
  strongBorder: '#24684A',
  // Deeper versions for filled surfaces that carry light text
  weakFill: '#B8323B',
  strongFill: '#1C7A4B',

  // Text
  textPrimary: '#FFFFFF',
  textSecondary: '#A9ADC1',
  textMuted: '#6E7390',
  onPrimary: '#14161F', // text on yellow

  // Cheat-sheet paper — stays light on the dark app
  paper: '#fffdf8',
  paperFold: '#ebe6d8',
  paperEdge: '#d8d0bc',
  paperHighlight: '#ffffff',
  paperInk: '#1d1d1b',
  paperInkSecondary: '#6b6b63',
  paperInkMuted: '#9b998c',
  paperAccent: '#123e33',
  paperBorder: '#e4e0d2',
  paperBorderStrong: '#d4d0bf',
  paperRoot: '#b3392f',
  paperParticle: '#1d5c46',
  masculine: '#2c4a86',
  feminine: '#b54d7a',

  // Quiz space
  night: '#161327',
  nightDeep: '#0B0C14',
  nightSurface: '#232038',
  nightText: '#FFFFFF',
  nightMuted: '#A3A6BD',
  lantern: '#FFB224',
  lanternOff: '#34314A',
  nightMiss: '#5A2333',

  // Overlays and frosted controls
  scrim: 'rgba(5, 6, 12, 0.7)',
  scrimLight: 'rgba(5, 6, 12, 0.4)',
  glass: 'rgba(255, 255, 255, 0.10)',
  glassStrong: 'rgba(255, 255, 255, 0.18)',
  glassBorder: 'rgba(255, 255, 255, 0.22)',
  primaryGlow: 'rgba(255, 178, 36, 0.25)',
  shimmer: 'rgba(255, 255, 255, 0.35)',

  // Feedback coachmark — marker-ink blue matches the hand-drawn arrow asset
  marker: '#3B6FE0',
  markerSoft: '#dce7ff',

  // Lines & misc
  border: '#2A2E40',
  borderStrong: '#3A3F55',
  danger: '#FF5A5F',
  shadow: '#000000',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
};

export const TYPE = {
  arabicLarge: 34,
  arabicHuge: 44,
  arabicPhrase: 30,
  kicker: 11,
  title: 22,
  body: 15,
};

/** Custom typefaces. Components must use these tokens — never hardcode a family. */
export const FONTS = {
  // QPC Uthmanic Hafs V22 — Madinah Mushaf style for Quranic Arabic
  arabic: 'QPCHafs',
  // Barlow Condensed — heavy uppercase headings
  display: 'BarlowCondensed-ExtraBold',
  displayMedium: 'BarlowCondensed-SemiBold',
};

/** Ready-made text styles for the condensed display face. */
export const TEXT = {
  display: {
    fontFamily: FONTS.display,
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  title: {
    fontFamily: FONTS.display,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  kicker: {
    fontFamily: FONTS.displayMedium,
    fontSize: 13,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
};

/** Animation timings (ms). Keep interactions quick. */
export const MOTION = {
  fast: 120,
  base: 180,
  slow: 260,
  pressScale: 0.96,
};
