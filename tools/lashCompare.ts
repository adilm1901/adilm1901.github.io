// Our exports in Mods vs real CC lashes for adults: tag bytes against distance from the lash line, texture rows used root→tip, and every CASP field that differs.
import { readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Package } from '../src/ripper/dbpf';
import { parseGeom, type Geom } from '../src/ripper/formats';
import { decodeRLE2 } from '../src/ripper/textures';
import { readCasp } from '../src/pack/casp';
import type { LashLine } from '../src/ripper/lashLine';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const line = JSON.parse(await readFile('public/local/test-sim_lashline.json', 'utf8')) as LashLine;
const pts = [...line.left, ...line.right].map((p) => p.rest);
const rows: { name: string; casp: any }[] = [];
const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.package') && (/lash/i.test(f) || statSync(dir + f).mtimeMs > Date.parse('2026-12-20')));
let n = 0;
for (const f of files) {
  const p = await Package.open(await nodeSource(dir + f)); const recent = statSync(dir + f).mtimeMs > Date.parse('2026-12-20');
  const ce = p.entries.find((e) => e.type === 0x034aeecb), ges = p.entries.filter((e) => e.type === 0x015a1849);
  n++; if (!ce || !ges.length) continue;
  const casp = readCasp(await p.read(ce)); if (![11, 57].includes(casp.bodyType) || !(casp.ageGender & 0x20)) continue;
  const g: Geom = parseGeom(await p.read(ges[0])); const N = g.positions.length / 3; const name = `${recent ? 'OURS?' : 'cc'}#${n}`;
  console.log(`\n${name} slot ${casp.bodyType} changed ${statSync(dir + f).mtime.toISOString().slice(0, 16)} verts ${N} stitches ${g.stitchUv1.size}`);
  const bins = new Map<number, { n: number; b2: number[]; y: number[]; w: number[] }>();
  for (let v = 0; v < N; v++) {
    const d = Math.min(...pts.map((q) => Math.hypot(q[0] - g.positions[v * 3], q[1] - g.positions[v * 3 + 1], q[2] - g.positions[v * 3 + 2]))) * 1000;
    const k = Math.min(12, Math.floor(d / 1.5)); const b = bins.get(k) ?? bins.set(k, { n: 0, b2: [], y: [], w: [] }).get(k)!;
    b.n++; b.b2.push((g.tags![v] >> 16) & 255); b.y.push(g.uvs[v * 2 + 1] * 2048);
  }
  for (const [k, b] of [...bins].sort((a, c) => a[0] - c[0])) console.log(`  ${(k * 1.5).toFixed(1)}mm from line: ${b.n} verts, b2 ${Math.min(...b.b2).toString(16)}–${Math.max(...b.b2).toString(16)} mean ${(b.b2.reduce((s, x) => s + x, 0) / b.n).toFixed(0)}, texture rows ${Math.min(...b.y).toFixed(0)}–${Math.max(...b.y).toFixed(0)}`);
  const u = Array.from(g.uvs).filter((_, i) => i % 2 === 0).map((x) => x * 1024); console.log(`  tag tops ${[...new Set([...g.tags!].map((t) => (t >>> 24).toString(16) + '..' + (t & 0xffff).toString(16)))]} texture cols ${Math.min(...u).toFixed(0)}–${Math.max(...u).toFixed(0)}`);
  const te = p.entries.find((e) => e.type === 0x3453cf95);
  if (te) { const t = decodeRLE2(await p.read(te)); let y0 = 1e9, y1 = -1, x0 = 1e9, x1 = -1; for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) if (t.rgba[(y * t.width + x) * 4 + 3] > 8) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); } console.log(`  texture ${t.width}x${t.height} opaque box x ${x0}–${x1} y ${y0}–${y1}`); }
  rows.push({ name, casp });
}
const J = (x: any) => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) ?? 'undefined';
const skip = new Set(['name', 'tags', 'colours', 'links', 'outfitId']);
for (const k of Object.keys(rows[0]?.casp ?? {})) { if (skip.has(k)) continue; const vals = rows.map((r) => J(r.casp[k])); if (new Set(vals).size > 1) console.log(k, rows.map((r, i) => `${r.name}=${vals[i].slice(0, 90)}`).join(' ; ')); }
