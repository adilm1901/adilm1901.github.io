/** Small colour helpers shared by the preview shader, calibration page and UI. */

export function overlay(skin: number, o: number): number {
  return skin < 0.5 ? 2 * skin * o : 1 - 2 * (1 - skin) * (1 - o);
}

export function hexToRgb01(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
