/**
 * The head the app opens with: an original, Sims-style face built by
 * tools/buildHead.py from MakeHuman's CC0 base mesh. It holds no EA files, so
 * it can ship with the site.
 *
 * Its texture layout is its own, NOT the game's: it's for practising and
 * trying looks. Makeup only lines up in game when it's painted on a real head
 * (see HeadScene.isPlaceholder and the note in the Export dialog).
 */
import * as THREE from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import data from './data/head.json';
import { defaultLashLine, type Frame, type LidEdges } from './lashes/defaultLids';
import type { LashLine } from './ripper/lashLine';

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

/** Of the built-in head, before it's scaled to fit the view. */
export const EYE_RADIUS = data.eye.radius;

/** Meshes with this in `userData` keep their own material and can't be painted. */
export const OWN_LOOK = { ownLook: true };

/** Width of an eye between its corners on the game's default head, metres: sets our head's real size, so lashes are to scale. */
const EYE_WIDTH = 0.0351;

export interface DefaultHead {
  object: THREE.Object3D;
  /** Lash lines for a feminine or masculine Sim (the head looks the same). */
  lashLine: (frame: Frame) => LashLine;
}

export function buildDefaultHead(): DefaultHead {
  const { group, lids } = buildGroup();
  const xs = lids.upper.map((p) => p[0]);
  const size = EYE_WIDTH / (Math.max(...xs) - Math.min(...xs));
  group.scale.setScalar(size);
  const object = new THREE.Group();
  object.add(group);
  object.updateMatrixWorld(true);
  const scaled = (line: LidEdges['upper']) => line.map((p) => p.map((v) => v * size) as [number, number, number]);
  // Measured now, while the head is at its real size: the view rescales it later.
  const skin = group.children[0] as THREE.Mesh;
  const edges = frontEdges({ upper: scaled(lids.upper), lower: scaled(lids.lower) }, skin);
  const lines = { female: defaultLashLine('female', edges, skin), male: defaultLashLine('male', edges, skin) };
  return { object, lashLine: (frame) => lines[frame] };
}

/**
 * Move the lid edges from the rim of the eye opening, which sits back against
 * the eyeball, to the front of the lid, where lashes grow. Seen from the front,
 * that's the first skin you meet going from the eye towards the lid.
 */
function frontEdges(rim: LidEdges, skin: THREE.Mesh): LidEdges {
  type P = [number, number, number];
  const ray = new THREE.Raycaster();
  const STEP = 0.0001, LOOK = 0.0025;
  const heightAt = (line: P[], x: number) => line.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[1];
  const front = (line: P[], facing: P[], dir: 1 | -1): P[] => {
    const pts = line.map((p, i): P => {
      if (!i || i === line.length - 1) return p; // corners
      const gap = Math.abs(p[1] - heightAt(facing, p[0]));
      const back = Math.min(LOOK, gap / 2);
      let best: P | null = null;
      for (let d = -back; d <= LOOK; d += STEP) {
        ray.set(new THREE.Vector3(p[0], p[1] + dir * d, p[2] + 0.05), new THREE.Vector3(0, 0, -1));
        const hit = ray.intersectObject(skin, false)[0]?.point;
        // Skin well behind the rim is the inside of the head, seen through the opening.
        if (!hit || hit.z < p[2] - 0.001) continue;
        // Still coming forwards steeply: that's the lid's underside. Once it levels off, this is the front.
        if (best && hit.z - best[2] < STEP * 0.7) break;
        best = [hit.x, hit.y, hit.z];
      }
      if (best) return [best[0], best[1], best[2] + 0.0002];
      return p;
    });
    // Even out the scan's steps (ends kept).
    let out = pts;
    for (let k = 0; k < 2; k++) out = out.map((p, i) => (i && i < out.length - 1 ? (p.map((v, c) => (out[i - 1][c] + 2 * v + out[i + 1][c]) / 4) as P) : p));
    return out;
  };
  return { upper: front(rim.upper, rim.lower, 1), lower: front(rim.lower, rim.upper, -1) };
}

function buildGroup(): { group: THREE.Group; lids: LidEdges } {
  const group = new THREE.Group();
  const { geometry, lids } = skinGeometry();
  geometry.boundsTree = new MeshBVH(geometry, { indirect: true });
  const skin = new THREE.Mesh(geometry);
  skin.raycast = acceleratedRaycast;
  skin.name = 'Head';
  group.add(skin);
  const [x, y, z] = data.eye.centre;
  for (const side of [1, -1]) group.add(eyeball(side * x, y, z, side));
  // Something dark behind the parted lips, in place of a mouth.
  const inside = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12).deleteAttribute('uv'), new THREE.MeshBasicMaterial({ color: '#4a2622' }));
  inside.scale.set(0.34, 0.06, 0.27);
  inside.position.set(data.mouth[0], data.mouth[1], data.mouth[2] - 0.25);
  Object.assign(inside.userData, OWN_LOOK);
  group.add(inside);
  return { group, lids };
}

/** A mesh of four-sided faces. `weld` maps points split along the texture cut back to one point on the skin. */
interface Cage {
  quads: ArrayLike<number>;
  weld: number[];
  /** Per point: x y z u v r g b. */
  data: number[][];
}

/**
 * One round of Catmull-Clark smoothing: every face becomes four, on a rounder
 * surface. WHY at load time: the file stays a quarter of the size.
 */
function subdivide({ quads, weld, data }: Cage): Cage {
  const mean = (...pts: number[][]) => pts[0].map((_, c) => pts.reduce((s, p) => s + p[c], 0) / pts.length);
  const faces = quads.length / 4;
  const face = (f: number) => [0, 1, 2, 3].map((k) => quads[f * 4 + k]);
  const facePt = Array.from({ length: faces }, (_, f) => mean(...face(f).map((v) => data[v])));

  // Shape comes from the welded surface, so the texture cut never opens up.
  const key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  const edges = new Map<number, { a: number; b: number; f: number[] }>();
  const around = new Map<number, number[]>();
  for (let f = 0; f < faces; f++) {
    const q = face(f);
    q.forEach((v, k) => {
      const a = weld[v], b = weld[q[(k + 1) % 4]];
      const e = edges.get(key(a, b)) ?? { a, b, f: [] };
      e.f.push(f);
      edges.set(key(a, b), e);
      around.set(a, [...(around.get(a) ?? []), f]);
    });
  }
  const spokes = new Map<number, { a: number; b: number; f: number[] }[]>();
  for (const e of edges.values()) for (const v of [e.a, e.b]) spokes.set(v, [...(spokes.get(v) ?? []), e]);
  const xyz = (p: number[]) => p.slice(0, 3);
  const edgeXyz = (e: { a: number; b: number; f: number[] }) =>
    e.f.length === 2 ? mean(xyz(data[e.a]), xyz(data[e.b]), ...e.f.map((f) => xyz(facePt[f]))) : mean(xyz(data[e.a]), xyz(data[e.b]));
  const moved = new Map<number, number[]>();
  for (const [v, es] of spokes) {
    const p = xyz(data[v]);
    const rim = es.filter((e) => e.f.length === 1);
    if (rim.length) {
      const ends = mean(...rim.map((e) => xyz(data[e.a === v ? e.b : e.a])));
      moved.set(v, p.map((x, c) => x * 0.75 + ends[c] * 0.25));
      continue;
    }
    const n = es.length;
    const F = mean(...around.get(v)!.map((f) => xyz(facePt[f])));
    const R = mean(...es.map((e) => mean(xyz(data[e.a]), xyz(data[e.b]))));
    moved.set(v, p.map((x, c) => (F[c] + 2 * R[c] + (n - 3) * x) / n));
  }

  const out: Cage = { quads: [], weld: [], data: [] };
  const push = (p: number[], w: number) => (out.data.push(p), out.weld.push(w), out.data.length - 1);
  data.forEach((p, v) => push([...(moved.get(weld[v]) ?? xyz(p)), ...p.slice(3)], weld[v]));
  const firstOf = new Map<number, number>();
  const mids = new Map<number, number>();
  const midOf = (a: number, b: number): number => {
    const k = key(a, b);
    const known = mids.get(k);
    if (known !== undefined) return known;
    const wk = key(weld[a], weld[b]);
    const id = push([...edgeXyz(edges.get(wk)!), ...mean(data[a], data[b]).slice(3)], 0);
    if (!firstOf.has(wk)) firstOf.set(wk, id);
    out.weld[id] = firstOf.get(wk)!;
    mids.set(k, id);
    return id;
  };
  const q2 = out.quads as number[];
  for (let f = 0; f < faces; f++) {
    const q = face(f);
    const m = q.map((v, k) => midOf(v, q[(k + 1) % 4]));
    const c = push(facePt[f], out.data.length);
    q.forEach((v, k) => q2.push(v, m[k], c, m[(k + 3) % 4]));
  }
  return out;
}

/**
 * The edges of the left eyelids: the rim of the eye opening, split at its
 * innermost and outermost points.
 */
function lidEdges(head: Cage): LidEdges {
  const [cx, cy, cz] = data.eye.centre;
  const at = (v: number) => head.data[v].slice(0, 3) as [number, number, number];
  // Rim = edges that belong to one face only.
  const count = new Map<string, [number, number]>();
  for (let i = 0; i < head.quads.length; i += 4)
    for (let k = 0; k < 4; k++) {
      const a = head.weld[head.quads[i + k]], b = head.weld[head.quads[i + ((k + 1) % 4)]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (count.has(key)) count.delete(key);
      else count.set(key, [a, b]);
    }
  const next = new Map<number, number[]>();
  for (const [a, b] of count.values()) {
    const p = at(a);
    if (Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) > data.eye.radius * 1.9) continue;
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const loop = [[...next.keys()][0]];
  for (let prev = -1; ; ) {
    const here = loop[loop.length - 1];
    const on = next.get(here)!.find((v) => v !== prev);
    if (on === undefined || on === loop[0]) break;
    prev = here;
    loop.push(on);
  }
  const pts = loop.map(at);
  const pick = (better: (a: number, b: number) => boolean) => pts.reduce((best, p, i) => (better(p[0], pts[best][0]) ? i : best), 0);
  const inner = pick((a, b) => a < b), outer = pick((a, b) => a > b);
  const walk = (from: number, to: number) => {
    const out = [pts[from]];
    for (let i = from; i !== to; ) out.push(pts[(i = (i + 1) % pts.length)]);
    return out;
  };
  const one = walk(inner, outer), two = walk(outer, inner).reverse();
  const height = (l: number[][]) => l.reduce((t, p) => t + p[1], 0) / l.length;
  return height(one) > height(two) ? { upper: one, lower: two } : { upper: two, lower: one };
}

function skinGeometry(): { geometry: THREE.BufferGeometry; lids: LidEdges } {
  const pos = new Uint16Array(bytes(data.pos));
  const uv = new Uint16Array(bytes(data.uv));
  const weld = [...new Uint16Array(bytes(data.weld))];
  const lips = new Uint8Array(bytes(data.lips));
  const rim = new Uint8Array(bytes(data.rim));
  const cage: Cage = {
    quads: new Uint16Array(bytes(data.quad)),
    weld,
    data: weld.map((_, v) => {
      const lip = lips[v] / 255;
      const shade = rim[v] === 1 ? 0.45 : rim[v] === 2 ? 0.6 : 1;
      return [
        ...[0, 1, 2].map((c) => data.min[c] + (pos[v * 3 + c] / 65535) * (data.max[c] - data.min[c])),
        uv[v * 2] / 65535,
        uv[v * 2 + 1] / 65535,
        // Under the makeup only (see skinMaterial.ts), so lipstick colours stay true.
        (1 - 0.04 * lip) * shade, (1 - 0.17 * lip) * shade, (1 - 0.13 * lip) * shade,
      ];
    }),
  };
  const fine = subdivide(cage);
  const attribute = (from: number, size: number) => new THREE.Float32BufferAttribute(fine.data.flatMap((p) => p.slice(from, from + size)), size);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', attribute(0, 3));
  g.setAttribute('uv', attribute(3, 2));
  g.setAttribute('color', attribute(5, 3));
  const index: number[] = [];
  for (let i = 0; i < fine.quads.length; i += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => fine.quads[i + k]);
    index.push(a, b, c, a, c, d);
  }
  g.setIndex(index);
  g.computeVertexNormals();
  // Share normals across the texture cut down the back of the head, so it doesn't show.
  const N = g.attributes.normal;
  const sum = new Float32Array(N.count * 3);
  fine.weld.forEach((w, v) => [0, 1, 2].forEach((c) => (sum[w * 3 + c] += N.getComponent(v, c))));
  fine.weld.forEach((w, v) => N.setXYZ(v, sum[w * 3], sum[w * 3 + 1], sum[w * 3 + 2]));
  g.normalizeNormals();
  return { geometry: g, lids: lidEdges(fine) };
}

/** An eye with its iris drawn in vertex colours. It has no UVs, so the brush skips it. */
function eyeball(x: number, y: number, z: number, side: number): THREE.Mesh {
  const r = data.eye.radius;
  const g = new THREE.SphereGeometry(r, 64, 160);
  g.rotateX(Math.PI / 2); // pole forwards: the rings of the sphere become the rings of the iris
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const [white, ring, iris, light, pupil] = ['#eef0f2', '#39434d', '#6d8190', '#a3b3bd', '#101418'].map((h) => new THREE.Color(h));
  for (let v = 0; v < p.count; v++) {
    const a = Math.acos(THREE.MathUtils.clamp(p.getZ(v) / r, -1, 1));
    const turn = Math.atan2(p.getY(v), p.getX(v));
    const k = (from: number, to: number) => THREE.MathUtils.smoothstep(a, from, to);
    c.copy(pupil);
    c.lerp(light, k(0.23, 0.26));
    c.lerp(iris, k(0.28, 0.5) * (0.8 + 0.2 * Math.sin(turn * 16)));
    c.lerp(ring, k(0.51, 0.57));
    c.lerp(white, k(0.58, 0.63));
    c.multiplyScalar(1 - 0.35 * THREE.MathUtils.smoothstep(p.getY(v) / r, 0.1, 0.6)); // the lid's shadow
    col.set([c.r, c.g, c.b], v * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const eye = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12 }));
  eye.position.set(x, y, z);
  eye.rotation.y = side * 0.04;
  eye.name = side > 0 ? 'Left eye' : 'Right eye';
  Object.assign(eye.userData, OWN_LOOK);
  return eye;
}
