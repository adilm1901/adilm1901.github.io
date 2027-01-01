/**
 * Hand-drawn line icons (24x24, stroke = currentColor) so they pick up the
 * theme colour of whatever button they sit in. Inline SVG strings: no icon
 * font or extra requests, and they stay crisp at any size.
 */
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  lipstick: svg(
    '<path d="M3 12c2.5-3 5-4.5 6.5-4.5 1 0 1.8.7 2.5.7s1.5-.7 2.5-.7C16 7.5 18.5 9 21 12c-2.5 3.2-5.5 5-9 5s-6.5-1.8-9-5Z"/><path d="M3 12c3 .9 6 1.2 9 1.2s6-.3 9-1.2"/>',
  ),
  eyeshadow: svg(
    '<path d="M2.5 13c2.6-3.6 5.8-5.4 9.5-5.4s6.9 1.8 9.5 5.4"/><path d="M5 10.5c2-2.6 4.4-4 7-4s5 1.4 7 4" opacity=".5"/><circle cx="12" cy="14" r="2.6"/><path d="M2.5 13c2.6 2.6 5.8 4 9.5 4s6.9-1.4 9.5-4"/>',
  ),
  eyeliner: svg(
    '<path d="M2.5 13c2.6-3.6 5.8-5.4 9.5-5.4 3.2 0 6 1.3 8.4 4"/><path d="M20.4 11.6 22 8.5"/><path d="M2.5 13c2.6 2.6 5.8 4 9.5 4s6.9-1.4 9.5-4"/><circle cx="12" cy="13" r="2.4"/>',
  ),
  blush: svg(
    '<circle cx="12" cy="13" r="6.5"/><path d="M8.5 14.5c1.2.8 2.4 1.2 3.5 1.2" opacity=".6"/><path d="M18.5 3.5v3M17 5h3"/>',
  ),
  facepaint: svg(
    '<path d="m12 3 2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8Z"/>',
  ),
  freckles: svg(
    '<circle cx="7" cy="9" r="1.2" fill="currentColor"/><circle cx="11.5" cy="7.5" r=".9" fill="currentColor"/><circle cx="16" cy="9.5" r="1.3" fill="currentColor"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="14" cy="13.5" r=".8" fill="currentColor"/><circle cx="18" cy="14" r="1" fill="currentColor"/><circle cx="6" cy="15.5" r=".8" fill="currentColor"/><circle cx="12" cy="17" r="1.1" fill="currentColor"/>',
  ),
  moles: svg(
    '<path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10Z"/><circle cx="14.5" cy="11" r="1.6" fill="currentColor"/>',
  ),
  skindetail: svg(
    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8.5 1.1 2.4 2.4 1.1-2.4 1.1L12 15.5l-1.1-2.4L8.5 12l2.4-1.1Z" fill="currentColor"/>',
  ),
  brush: svg(
    '<path d="M14.5 4.5 19.5 9.5 11 18l-5-5Z"/><path d="M6 13c-2 .5-3 2.2-3 4.5V21h3.5c2.3 0 4-1 4.5-3"/><path d="m16.5 2.5 5 5"/>',
  ),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  mirror: svg(
    '<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7C6 7 4.5 9.5 4.5 12S6 17 9 17"/><path d="M15 7c3 0 4.5 2.5 4.5 5S18 17 15 17"/>',
  ),
  eraser: svg(
    '<path d="m7 21-4.3-4.3a1.5 1.5 0 0 1 0-2.1L13.6 3.7a1.5 1.5 0 0 1 2.1 0l4.6 4.6a1.5 1.5 0 0 1 0 2.1L11 19.7"/><path d="M7 21h13"/><path d="m8.5 9.5 6 6"/>',
  ),
  trash: svg(
    '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M5.5 7 6.5 20h11l1-13"/><path d="M9 7V4h6v3"/>',
  ),
  lash: svg('<path d="M3 14c2.5-2.6 5.6-4 9-4s6.5 1.4 9 4"/><path d="M5.5 11.6 4 8.5M9 10.4 8.3 7M12 10V6.6M15 10.4l.7-3.4M18.5 11.6 20 8.5"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg(
    '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/>',
  ),
  upload: svg('<path d="M12 15V4"/><path d="m7 9 5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  download: svg('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  image: svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>'),
  head: svg('<path d="M12 3c-4 0-6.5 3-6.5 7 0 3 1.2 5.5 3 7v3h7v-3c1.8-1.5 3-4 3-7 0-4-2.5-7-6.5-7Z"/>'),
  bareface: svg('<path d="M12 2.5c-4.6 0-7 3.4-7 7.8 0 5 3.4 11.2 7 11.2s7-6.2 7-11.2c0-4.4-2.4-7.8-7-7.8Z"/><path d="M7.8 10.6c.8.9 2 .9 2.8 0M13.4 10.6c.8.9 2 .9 2.8 0"/><path d="M10.2 16.2c1.1.8 2.5.8 3.6 0"/>'),
  brows: svg('<path d="M3 13.500c2.200-3.800 6-6 10-6 3.200 0 5.800 1 8 3-3.200-.8-5.600-1-8.200-.7-3.800.4-6.800 1.600-9.800 3.700Z"/><path d="M6.500 17.500c1.600-1.400 3.500-2 5.500-2s3.900.6 5.500 2" opacity=".5"/>'),
  strand: svg('<path d="M5 20C6 12 11 6 20 4"/>'),
  move: svg('<path d="M12 3v18M3 12h18M12 3 9.500 5.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500"/>'),
  sparkle: svg(
    '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" fill="currentColor"/><path d="M19 15.5v4M17 17.5h4"/>',
  ),
  flask: svg('<path d="M9 3h6"/><path d="M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  dropper: svg('<path d="m14.5 6.5 3 3"/><path d="M16.8 4.2a2.1 2.1 0 0 1 3 3l-1.6 1.6-3-3 1.6-1.6Z"/><path d="M15.2 8.8 7 17l-3 1 1-3 8.2-8.2"/>'),
  blend: svg('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5" opacity=".55"/><path d="M12 7.6v8.8" stroke-dasharray="1.5 2"/>'),
  flip: svg('<path d="M4 12a8 8 0 0 1 14-5.3L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-14 5.3L4 15"/><path d="M4 20v-5h5"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'),
  layers: svg('<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>'),
} as const;

export type IconName = keyof typeof ICONS;
