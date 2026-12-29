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
import data from './data/head.json';
import { TEX_H, TEX_W } from './config';

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

/** Meshes with this in `userData` keep their own material and can't be painted. */
export const OWN_LOOK = { ownLook: true };

export function buildDefaultHead(): THREE.Group {
  const group = new THREE.Group();
  const skin = new THREE.Mesh(skinGeometry());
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
  return group;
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

function skinGeometry(): THREE.BufferGeometry {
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
  return g;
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

/** Soft eyebrows, drawn hair by hair in the head's own layout. */
export function drawBrows(head: THREE.Object3D): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: TEX_W, height: TEX_H });
  const ctx = canvas.getContext('2d')!;
  const skin = head.children[0] as THREE.Mesh;
  const [ex, ey] = data.eye.centre;
  const r = data.eye.radius;
  const ray = new THREE.Raycaster();
  /** Where a spot on the front of the face sits on the canvas. */
  const at = (x: number, y: number): [number, number] | null => {
    ray.set(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1));
    const uv = ray.intersectObject(skin, false)[0]?.uv;
    return uv ? [uv.x * TEX_W, (1 - uv.y) * TEX_H] : null;
  };
  // Fixed "random" numbers, so the brows look the same on every visit.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  skin.updateMatrixWorld(true);
  ctx.lineCap = 'round';
  const HAIRS = 300;
  for (let i = 0; i < HAIRS; i++) {
    const t = (i + rand()) / HAIRS; // 0 = by the nose, 1 = tail
    const x = ex + r * (-1.02 + 2.35 * t);
    const arch = r * (1.36 + 0.42 * Math.sin(Math.min(1, t / 0.68) * Math.PI * 0.5) - (t > 0.68 ? ((t - 0.68) / 0.32) ** 1.5 * 0.42 : 0));
    const thick = r * 0.3 * (t < 0.12 ? 0.65 + 2.9 * t : t < 0.5 ? 1 : 1 - (t - 0.5) * 1.65);
    const y = ey + arch + (rand() - 0.5) * thick;
    const lean = 0.35 + t * 1.15; // upright by the nose, lying flat towards the tail
    const len = r * 0.26 * (1 - 0.35 * t);
    for (const side of [1, -1]) {
      const a = at(side * x, y);
      const b = at(side * (x + Math.sin(lean) * len), y + Math.cos(lean) * len * (t > 0.6 ? 0.1 : 0.7));
      if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 60) continue;
      ctx.strokeStyle = `rgba(58, 46, 42, ${0.16 + 0.2 * rand()})`;
      ctx.lineWidth = 1.1 + rand() * 0.9;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
      // A faint wide pass between the hairs, like the skin's shadow under them.
      ctx.strokeStyle = 'rgba(58, 46, 42, 0.04)';
      ctx.lineWidth = 7;
      ctx.stroke();
    }
  }
  return canvas;
}
