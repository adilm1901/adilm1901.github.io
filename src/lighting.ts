/**
 * The Lighting card: how bright, how shadowed and how warm the head is lit.
 *
 * WHY it exists: the game multiplies makeup by its own lights, so the same
 * paint looks different here if our lights differ. The default comes from one
 * measured spot (solid #3a86ff face paint in a Create-a-Sim screenshot); rooms
 * and CAS backgrounds vary, so the sliders let you match what you see.
 */
import type { HeadScene, Lighting } from './scene';

export const GAME_LIGHT: Lighting = { brightness: 1, shadows: 0.35, warmth: 0.4 };
const KEY = 'makeup.lighting';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function setupLighting(view: HeadScene): void {
  const fields = { brightness: 'lightBrightness', shadows: 'lightShadows', warmth: 'lightWarmth' } as const;
  let now: Lighting = { ...GAME_LIGHT };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    for (const k of Object.keys(fields) as (keyof Lighting)[]) if (Number.isFinite(saved?.[k])) now[k] = saved[k];
  } catch {
    /* unreadable setting: keep the default */
  }
  const show = () => {
    view.setLighting(now);
    for (const k of Object.keys(fields) as (keyof Lighting)[]) {
      const el = $<HTMLInputElement>(fields[k]);
      el.value = String(now[k]);
      el.style.setProperty('--p', `${((now[k] - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100}%`);
      $(`${fields[k]}Out`).textContent = `${Math.round(now[k] * 100)}%`;
    }
    $('lightReset').hidden = (Object.keys(fields) as (keyof Lighting)[]).every((k) => now[k] === GAME_LIGHT[k]);
  };
  for (const k of Object.keys(fields) as (keyof Lighting)[])
    $<HTMLInputElement>(fields[k]).oninput = (e) => {
      now[k] = Number((e.target as HTMLInputElement).value);
      localStorage.setItem(KEY, JSON.stringify(now));
      show();
    };
  $('lightReset').onclick = () => {
    now = { ...GAME_LIGHT };
    localStorage.removeItem(KEY);
    show();
  };
  show();
}
