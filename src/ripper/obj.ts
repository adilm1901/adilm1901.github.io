/**
 * Wavefront OBJ text for a ripped head.
 *
 * WHY OBJ: the painter already loads OBJ (and the starting-head store saves
 * files), so a rip becomes "files the user could have loaded themselves".
 * It's also a format Blender etc. open, so the download is useful on its own.
 * OBJ puts V=0 at the image bottom; the game's UVs put it at the top, hence 1 - v.
 */
import type { RipMesh } from './rip';

export function toObj(meshes: RipMesh[]): string {
  const lines = ['# Ripped from The Sims 4 by Makeup Painter'];
  let base = 1;
  for (const m of meshes) {
    lines.push(`o ${m.name}`);
    for (let i = 0; i < m.positions.length; i += 3) lines.push(`v ${m.positions[i]} ${m.positions[i + 1]} ${m.positions[i + 2]}`);
    for (let i = 0; i < m.uvs.length; i += 2) lines.push(`vt ${m.uvs[i]} ${1 - m.uvs[i + 1]}`);
    for (let i = 0; i < m.normals.length; i += 3) lines.push(`vn ${m.normals[i]} ${m.normals[i + 1]} ${m.normals[i + 2]}`);
    for (let i = 0; i < m.indices.length; i += 3) {
      const a = m.indices[i] + base;
      const b = m.indices[i + 1] + base;
      const c = m.indices[i + 2] + base;
      lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }
    base += m.positions.length / 3;
  }
  return lines.join('\n');
}
