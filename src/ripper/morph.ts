/**
 * Applies a Sim's face shape to the base head mesh.
 *
 * Sims 4 faces are the base head plus two kinds of edits:
 *
 *  - Blend shapes (BGEO): per-vertex offsets, matched to mesh vertices by
 *    "vertex id". pos += delta × slider amount. Sculpts and most sliders.
 *  - Bone poses (BOND): move/scale/rotate a bone of the skeleton (RIG); every
 *    vertex skinned to that bone or its children follows, in proportion to its
 *    bone weight. Sliders like "eye spacing" or "jaw width".
 *
 * Order matches the game's: all blend shapes first, then bone poses.
 */
import type { Bgeo, Bone, BoneAdjust, DMap, Geom } from './formats';

type V3 = [number, number, number];
type Q = [number, number, number, number]; // x, y, z, w

/**
 * Apply a displacement map. Each vertex finds its pixel through its second UV
 * set (or its seam stitch), reads the offset there and moves *against* it,
 * scaled by the slider amount and by how much that vertex may be displaced
 * (tag bits 8–15). The maps store the right half of the face only; vertices on
 * the left (x < 0 at rest) use the mirrored pixel with X flipped.
 * Returns how many vertices moved.
 */
export function applyDmap(mesh: Geom, map: DMap, weight: number, rest: Float32Array): number {
  if (!mesh.uv1 || !mesh.tags || map.normals || weight === 0) return 0;
  const cols = map.maxCol - map.minCol + 1;
  const rows = map.maxRow - map.minRow + 1;
  const n = mesh.positions.length / 3;
  let moved = 0;
  for (let v = 0; v < n; v++) {
    const st = mesh.stitchUv1.get(v);
    const u = st ? st[0] : mesh.uv1[v * 2];
    const t = st ? st[1] : mesh.uv1[v * 2 + 1];
    const x = Math.trunc(Math.abs(map.width * u) - map.minCol - 0.5);
    let y = Math.trunc(map.height * t - map.minRow - 0.5);
    if (y > rows - 1) y = rows - 1;
    if (x < 0 || x >= cols || y < 0) continue;
    const tag = mesh.tags[v];
    const vertWeight = Math.min(((tag >> 8) & 0xff) / 64, 1);
    if (vertWeight === 0) continue;
    const robe = (tag & 0x3f) / 63;
    const o = (y * cols + x) * 3;
    let dx = map.skin[o] * (1 - robe) + map.robe[o] * robe;
    const dy = map.skin[o + 1] * (1 - robe) + map.robe[o + 1] * robe;
    const dz = map.skin[o + 2] * (1 - robe) + map.robe[o + 2] * robe;
    if (dx === 0 && dy === 0 && dz === 0) continue;
    if (rest[v * 3] < 0) dx = -dx;
    const k = weight * vertWeight;
    mesh.positions[v * 3] -= dx * k;
    mesh.positions[v * 3 + 1] -= dy * k;
    mesh.positions[v * 3 + 2] -= dz * k;
    moved++;
  }
  return moved;
}

export function applyBgeo(mesh: Geom, b: Bgeo, weight: number): number {
  if (!mesh.vertexIds || weight === 0) return 0;
  let touched = 0;
  const { positions: P, normals: N } = mesh;
  for (let v = 0; v < mesh.vertexIds.length; v++) {
    const i = mesh.vertexIds[v] - b.indexBase;
    if (i < 0 || i >= b.count) continue;
    const pi = b.posIndex[i];
    if (pi >= 0) {
      P[v * 3] += b.vectors[pi * 3] * weight;
      P[v * 3 + 1] += b.vectors[pi * 3 + 1] * weight;
      P[v * 3 + 2] += b.vectors[pi * 3 + 2] * weight;
      touched++;
    }
    const ni = b.normIndex[i];
    if (ni >= 0) {
      N[v * 3] += b.vectors[ni * 3] * weight;
      N[v * 3 + 1] += b.vectors[ni * 3 + 1] * weight;
      N[v * 3 + 2] += b.vectors[ni * 3 + 2] * weight;
    }
  }
  return touched;
}

// ---- Skeleton ------------------------------------------------------------------------------
const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qconj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const qnorm = (q: Q): Q => {
  const m = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / m, q[1] / m, q[2] / m, q[3] / m];
};
const qrot = (q: Q, v: V3): V3 => {
  const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qconj(q));
  return [r[0], r[1], r[2]];
};
/** Row-major 3×3 rotation of a unit quaternion. */
const qmat = (q: Q): number[] => {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
};
/**
 * Rest-pose rotations in the RIG are ordinary unit quaternions; just tidy them.
 */
const fixQuat = (q: Q): Q => {
  if (q[0] === 0 && q[1] === 0 && q[2] === 0) return [0, 0, 0, 1];
  return qnorm(q);
};

/**
 * Slider rotations (BOND) come in two forms:
 *  - a unit quaternion: the rotation itself (most CC);
 *  - a *difference from no rotation*, like BOND scales are stored as
 *    (scale − 1): x, y, z as usual but w stored as (w − 1). EA's eye tilt
 *    slider stores (0, −0.1106, 0, −0.0061): 1 − 0.0061 = 0.9939, and
 *    0.9939² + 0.1106² = 1, a 12.7° turn. Normalising it as stored gave a
 *    near-180° spin, which is what twisted the eyes. CC made in Sims 4 Studio
 *    that leaves w = 0 is the same form.
 * Both become a unit rotation here.
 */
export const slidesRotation = (q: Q): Q => {
  const [x, y, z, w] = q;
  if (x === 0 && y === 0 && z === 0) return [0, 0, 0, 1];
  const unit = Math.abs(x * x + y * y + z * z + w * w - 1) < 2e-3;
  return qnorm(unit ? q : [x, y, z, w + 1]);
};

/** The same rotation axis, turned by `a` times the angle (a = slider amount × bone weight). */
const qpow = (q: Q, a: number): Q => {
  const s = q[3] < 0 ? -1 : 1; // shortest way round
  const [x, y, z, w] = [q[0] * s, q[1] * s, q[2] * s, q[3] * s];
  const sinHalf = Math.hypot(x, y, z);
  if (sinHalf < 1e-9) return [0, 0, 0, 1];
  const half = Math.atan2(sinHalf, w) * a;
  const k = Math.sin(half) / sinHalf;
  return [x * k, y * k, z * k, Math.cos(half)];
};

export class Skeleton {
  readonly bones: Bone[];
  readonly byHash = new Map<number, number>();
  readonly children: number[][];
  readonly worldPos: V3[] = [];
  readonly worldRot: Q[] = [];

  constructor(bones: Bone[]) {
    this.bones = bones;
    this.children = bones.map(() => []);
    bones.forEach((b, i) => {
      this.byHash.set(b.hash >>> 0, i);
      if (b.parent >= 0) this.children[b.parent].push(i);
    });
    // Rest pose world transforms (parents come before children in EA rigs).
    const worldMat: { r: Q; t: V3; s: V3 }[] = [];
    bones.forEach((b, i) => {
      const lr = fixQuat(b.rotation);
      if (b.parent >= 0 && worldMat[b.parent]) {
        const p = worldMat[b.parent];
        const t = qrot(p.r, [b.position[0] * p.s[0], b.position[1] * p.s[1], b.position[2] * p.s[2]]);
        worldMat[i] = { r: qmul(p.r, lr), t: [p.t[0] + t[0], p.t[1] + t[1], p.t[2] + t[2]], s: [p.s[0] * b.scale[0], p.s[1] * b.scale[1], p.s[2] * b.scale[2]] };
      } else worldMat[i] = { r: lr, t: [...b.position] as V3, s: [...b.scale] as V3 };
      this.worldPos[i] = worldMat[i].t;
      this.worldRot[i] = worldMat[i].r;
    });
  }

  descendants(i: number, out = new Set<number>()): Set<number> {
    out.add(this.bones[i].hash >>> 0);
    for (const c of this.children[i]) this.descendants(c, out);
    return out;
  }
}

/**
 * Apply one bone pose. Every vertex weighted to the bone (or its children)
 * is transformed about the bone's position, scaled by its total weight on
 * those bones times the slider amount.
 */
export function applyBond(mesh: Geom, sk: Skeleton, adjusts: BoneAdjust[], weight: number): { moved: number; missingBones: number } {
  if (!mesh.boneIdx || !mesh.boneWeight || weight === 0) return { moved: 0, missingBones: 0 };
  const n = mesh.positions.length / 3;
  const delta = new Float32Array(n * 3);
  let moved = 0;
  let missingBones = 0;
  for (const adj of adjusts) {
    const bi = sk.byHash.get(adj.bone >>> 0);
    if (bi === undefined) {
      missingBones++;
      continue;
    }
    const bone = sk.bones[bi];
    // Bone-local edit → world space, using the parent's orientation.
    const morphRot = bone.parent >= 0 ? sk.worldRot[bone.parent] : sk.worldRot[bi];
    const R = qmat(morphRot);
    const s1: V3 = [adj.scale[0] + 1, adj.scale[1] + 1, adj.scale[2] + 1];
    const worldScale: V3 = [0, 1, 2].map((r) => Math.hypot(R[r * 3] * s1[0], R[r * 3 + 1] * s1[1], R[r * 3 + 2] * s1[2]) - 1) as V3;
    const worldOffset = qrot(morphRot, adj.offset);
    const localRot = slidesRotation(adj.rotation);
    const worldRot = qmul(qmul(morphRot, localRot), qconj(morphRot));
    const pivot = sk.worldPos[bi];
    const affected = sk.descendants(bi);

    for (let v = 0; v < n; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const bw = mesh.boneWeight[v * 4 + k];
        if (bw > 0 && affected.has(mesh.boneHashes[mesh.boneIdx[v * 4 + k]] >>> 0)) w += bw;
      }
      if (w === 0) continue;
      const a = w * weight;
      const M = qmat(qpow(worldRot, a));
      M[0] += worldScale[0] * a;
      M[4] += worldScale[1] * a;
      M[8] += worldScale[2] * a;
      const px = mesh.positions[v * 3] - pivot[0];
      const py = mesh.positions[v * 3 + 1] - pivot[1];
      const pz = mesh.positions[v * 3 + 2] - pivot[2];
      delta[v * 3] += M[0] * px + M[1] * py + M[2] * pz + worldOffset[0] * a - px;
      delta[v * 3 + 1] += M[3] * px + M[4] * py + M[5] * pz + worldOffset[1] * a - py;
      delta[v * 3 + 2] += M[6] * px + M[7] * py + M[8] * pz + worldOffset[2] * a - pz;
      moved++;
    }
  }
  for (let i = 0; i < delta.length; i++) mesh.positions[i] += delta[i];
  return { moved, missingBones };
}
