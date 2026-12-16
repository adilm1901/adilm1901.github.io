/**
 * Preset colour palettes, shown as swatch tabs like Facecard's colour panel.
 *
 * WHY presets: most makeup-game players pick from swatches and only rarely
 * open a colour wheel. Curated palettes also nudge people towards colours
 * that read as makeup on a face rather than pure RGB primaries.
 */
export const PALETTES: { id: string; name: string; colors: string[] }[] = [
  {
    id: 'classic',
    name: 'Classic',
    colors: ['#b0303c', '#d2475a', '#e07a8a', '#f2a7b3', '#c8553d', '#e38b6d', '#8e2c48', '#6b2238', '#8a5a8c', '#5b3a6e', '#7b4a32', '#1a1414'],
  },
  {
    id: 'nudes',
    name: 'Nudes',
    colors: ['#f0c8b4', '#e4ad94', '#d39a83', '#c98b7a', '#b9786a', '#a8675a', '#94574b', '#80473d', '#6c3a31', '#5a2f28', '#46241f', '#331a16'],
  },
  {
    id: 'pastel',
    name: 'Pastel',
    colors: ['#ffc4d6', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#a0c4ff', '#bdb2ff', '#ffc6ff', '#f1c0e8', '#cfbaf0', '#a3c4f3', '#90dbf4'],
  },
  {
    id: 'bold',
    name: 'Bold',
    colors: ['#ff006e', '#fb5607', '#ffbe0b', '#8ac926', '#06d6a0', '#00b4d8', '#3a86ff', '#8338ec', '#c77dff', '#ff5d8f', '#ffffff', '#000000'],
  },
];

const RECENT_KEY = 'recent-colours';
const RECENT_MAX = 12;

export function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** Move a colour to the front of the "Recent" list (most recent first). */
export function pushRecent(hex: string): string[] {
  const list = [hex, ...loadRecent().filter((c) => c !== hex)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  return list;
}
