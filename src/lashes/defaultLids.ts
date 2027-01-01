/**
 * Lash lines for the built-in head, so lashes can be made and exported without
 * uploading a Sim.
 *
 * Two halves, matched by how far along the lid a point is (t: 0 = inner
 * corner, 1 = outer):
 *  - where the lid is on our own head, which is what you see (`p`);
 *  - where the same spot is on the game's default head, which is what gets
 *    exported (`rest`), plus the face-shape map spot and bones there, so the
 *    lashes blink and follow each Sim's sliders.
 *
 * The second half is the table below: positions measured at the 17-18 lash
 * roots of a default feminine and masculine head. It's measurements only, with
 * no mesh, texture or other game file. Both eyes mirror each other, so only
 * the Sim's left is listed.
 */
import * as THREE from 'three';
import { fnv32 } from '../ripper/bytes';
import { LID_STEP, lidFrame, type Anchor, type LashLine, type LashPoint, type LidLines, type SkinPoint } from '../ripper/lashLine';

type V3 = [number, number, number];
export type Frame = 'female' | 'male';

/** Letters in the table's bone weights (percent). Eye-side ones are `b__L_…` or `b__R_…`. */
const BONES: Record<string, string> = {
  E: 'b__CAS_*_EyeScale__', U: 'b__*_UpLid__', L: 'b__*_LoLid__', H: 'b__Head__', S: 'b__*_Squint__',
  I: 'b__*_InBrow__', M: 'b__*_MidBrow__', O: 'b__*_OutBrow__', N: 'b__CAS_NoseArea__',
};

/**
 * One root per line: t | x,y,z | map u,v | bones | sideways/forwards offset of
 * the skin 1-6 mm further from the eye | map u,v and bones at 3 mm | at 6 mm.
 * Lengths are in 1/100 mm, map spots in 1/100,000.
 */
const TABLE: Record<Frame, { upper: string; lower: string }> = {
  female: {
    upper: `0|1950,174365,9146|22944,7573|E59U30H11|-44/107,-73/179,-86/210,-99/241,-126/306,-153/372|19575,6591,E43H30U17I8|16702,5686,E32I30H24U9
.135|2393,174719,9328|26287,7429|U58E42|-21/70,-41/140,-50/167,-51/172,-53/179,-66/223|22925,6569,E58U32M6I5|20581,5627,E45U18I18M14
.226|2738,174915,9380|27532,7382|U72E26|-3/38,-6/74,-8/106,-10/121,-11/135,-12/150|25823,6633,E45U45M7|23786,5780,E44U29M16I11
.312|3094,175052,9384|28656,7346|U85E10H5|0/19,1/37,1/56,2/72,2/89,3/106|27836,6612,U58E25H10M7|26238,5846,E41U33M17I8
.403|3483,175147,9361|29605,7347|U96E3|1/9,2/19,3/28,5/40,4/36,4/31|29056,6660,U66E24M7H3|28192,5892,E43U33M17I6
.496|3884,175189,9291|30701,7358|U100|1/6,3/12,4/19,5/23,1/6,-8/-33|30396,6705,U70E22M7|30262,5978,E44U35M17I4
.597|4314,175181,9166|32158,7393|U100|3/7,7/14,10/21,13/28,-1/-3,-29/-61|32091,6753,U75E20M6|32428,6138,E43U39M16
.729|4790,175038,8865|33972,7650|U91H5E4|-7/-10,-3/-3,-4/-5,-5/-6,-13/-17,-27/-35|34727,7098,U72E22M4|35223,6867,U52E36M11
.856|5175,174844,8508|36073,8177|U73E24H2|-24/-18,-28/-21,-41/-31,-55/-42,-79/-60,-81/-62|37070,7765,U63E33M3|37794,7448,U51E35M8H4
1|5462,174628,7983|37683,8935|E69U29H2|-4/-2,-8/-5,-13/-7,-22/-12,-49/-27,-77/-42|38881,8550,E56U37H4|39758,8139,U43H37E9O5`,
    lower: `0|1974,173728,9026|23117,9114|E45L30H25|-9/33,-17/66,-26/100,-34/131,-74/283,-103/393|21460,9170,E48L26H20S5|16641,8166,E44H40S9L6
.145|2530,173795,9171|25675,10253|E48L35H14S4|-3/17,-6/34,-10/51,-13/68,-15/80,-18/93|24832,10247,E47L40S7H6|23575,10286,E59L31S9
.352|3310,173537,9279|28598,11176|L50E36S12|1/-11,1/-22,2/-32,3/-43,3/-57,4/-69|28492,11475,L50E33S15|28144,11803,L48E34S17
.498|3891,173501,9253|31276,11506|L51E33S15|-7/-23,-13/-45,-20/-68,-26/-91,-33/-114,-37/-129|31067,11832,L51E30S18|30723,12166,L49E29S21
.648|4401,173638,8965|33995,11199|L51E32S13H4|-9/-14,-18/-28,-27/-42,-36/-56,-45/-70,-54/-85|33916,11654,L49E31S17H3|33837,12109,L47E31S21
.829|4947,173916,8578|37001,10763|E46L44S8|-15/-18,-31/-37,-46/-55,-62/-73,-77/-92,-92/-110|37031,11126,E43L42S13|37061,11489,E41L40S17
1|5331,174318,8182|37934,9896|E65L30S4|-16/-16,-33/-32,-49/-47,-65/-63,-81/-79,-98/-95|38305,10216,E59L30S8H2|38676,10535,E53L29S12H5`,
  },
  male: {
    upper: `0|2120,174410,8949|22944,7573|E59U30H11|-5/8,-10/16,-15/24,-13/22,-6/10,3/-5|22311,6960,E59U28H7I3|21485,6080,E54U25M10I10
.101|2422,174656,9134|26287,7429|U58E42|7/-12,16/-28,21/-37,28/-51,41/-73,53/-95|25007,6784,E50U44M5|23823,5950,E46U31M14I10
.181|2682,174846,9264|27532,7382|U72E26|7/-16,17/-40,34/-77,48/-110,62/-141,77/-177|26564,6649,U51E37M7H4|25511,5824,E42U31M17I9
.259|2952,175011,9366|28656,7346|U85E10H5|5/-30,15/-91,24/-151,32/-198,40/-248,38/-234|27797,6501,U52E29H9M9|26563,5661,E44U26M19I10
.358|3366,175112,9374|29605,7347|U96E3|-1/-38,-3/-104,-6/-168,-8/-234,-10/-299,-9/-263|29026,6511,U56E31M10H2|28526,5712,E45U25M20I8
.462|3808,175168,9337|30701,7358|U100|-8/-40,-19/-101,-31/-163,-44/-234,-58/-309,-53/-283|30509,6575,U59E31M10|30710,5829,E45U27M20I6
.587|4319,175117,9194|32158,7393|U100|-12/-29,-30/-70,-48/-111,-71/-165,-98/-228,-122/-284|32429,6692,U68E25M7|33381,6102,E47U35M17
.762|4944,174886,8849|33972,7650|U91H5E4|-17/-23,-28/-39,-41/-57,-75/-104,-112/-157,-141/-196|36098,7218,U62E33M5|37373,7049,E43U41M14
.881|5250,174630,8527|36073,8177|U73E24H2|-15/-9,-62/-37,-72/-43,-87/-52,-112/-67,-140/-84|38156,7997,U50E42H3M3|39211,7755,U43E28H15M10
1|5402,174431,8082|37683,8935|E69U29H2|4/1,4/1,0/0,6/2,22/8,38/13|40198,8580,H34U29E26O5|41037,8333,H34U27O14E12`,
    lower: `0|1606,173717,8917|19948,8733|E49H27L19S5|14/111,26/211,31/246,35/281,42/340,51/407|16983,8362,H44E40S10L4|16729,8538,H58E26S11N5
.103|2016,173870,8866|23117,9114|E45L30H25|-15/68,-29/136,-38/177,-55/257,-65/303,-73/339|21823,9560,E56L25H12S7|19593,9336,E45H35S11L8
.215|2427,173932,9094|25675,10253|E48L35H14S4|-8/17,-15/34,-23/52,-23/51,-27/62,-33/76|24863,10317,E46L42S9H3|23512,10564,E64L24S11
.384|3077,173720,9332|28598,11176|L50E36S12|5/-29,10/-58,15/-86,23/-129,22/-128,22/-126|28495,11597,L50E32S16|27475,12072,E44L37S18
.534|3711,173654,9320|31276,11506|L51E33S15|-7/-49,-14/-98,-21/-147,-28/-196,-30/-212,-32/-223|31089,11957,L51E29S19|30814,12520,E40L38S21
.692|4357,173730,9149|33995,11199|L51E32S13H4|-22/-39,-45/-77,-67/-116,-90/-155,-107/-184,-110/-189|33927,11798,L49E31S18H2|33940,12468,L39E38S21
.877|4916,173919,8621|37001,10763|E46L44S8|-6/-5,-11/-11,-17/-16,-22/-21,-14/-13,13/12|37122,11248,E42L41S15|37779,11815,E49L28S20H3
1|5206,174137,8244|37934,9896|E65L30S4|0/0,1/1,1/1,2/1,10/8,38/30|38410,10465,E55L32S11|39226,11042,E52L23S17H8`,
  },
};
/** Vertex tag on lashes comes from the exporter, so none is needed here. */
const NO_TAG = 0;

type Skin = Omit<SkinPoint, 'p'>;
interface Root extends Skin {
  t: number;
  up: Skin[];
}

const mix = (a: readonly number[], b: readonly number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);

function bonesOf(code: string): [number, number][] {
  return [...code.matchAll(/([A-Z])(\d+)/g)].map(([, b, w]) => [fnv32(BONES[b].replace('*', 'L')) >>> 0, +w / 100]);
}

/** The table's rows as full lash roots on the Sim's left eye. `dir`: 1 = upper lid, -1 = lower. */
function roots(table: string, dir: 1 | -1): Root[] {
  return table.split('\n').map((line) => {
    const f = line.split('|');
    const nums = (s: string) => s.split(',').map((x) => +x / 1e5);
    const rest = nums(f[1]) as V3;
    const at = (s: string) => {
      const [u, v, bones] = s.split(',');
      return { uv1: [+u / 1e5, +v / 1e5] as [number, number], bones: bonesOf(bones) };
    };
    const rings = [at(`${f[2]},${f[3]}`), at(f[5]), at(f[6])]; // at 0, 3 and 6 mm
    const up = f[4].split(',').map((s, i): Skin => {
      const [dx, dz] = s.split('/').map((x) => +x / 1e5);
      const k = (i + 1) / 3, r = Math.min(1, Math.floor(k));
      return {
        rest: [rest[0] + dx, rest[1] + dir * LID_STEP * (i + 1), rest[2] + dz],
        uv1: mix(rings[r].uv1, rings[r + 1].uv1, k - r) as [number, number],
        bones: rings[Math.round(k)].bones,
        tag: NO_TAG,
      };
    });
    return { t: +f[0], rest, ...rings[0], tag: NO_TAG, up };
  });
}

const swap = new Map(Object.values(BONES).map((n) => [fnv32(n.replace('*', 'L')) >>> 0, fnv32(n.replace('*', 'R')) >>> 0]));
const flip = (s: SkinPoint): SkinPoint => ({
  p: [-s.p[0], s.p[1], s.p[2]],
  rest: [-s.rest[0], s.rest[1], s.rest[2]],
  uv1: [-s.uv1[0], s.uv1[1]],
  bones: s.bones.map(([h, w]) => [swap.get(h)!, w]),
  tag: s.tag,
});
const mirrored = <T extends LashPoint>(a: T): T => ({ ...a, ...flip(a), n: [-a.n[0], a.n[1], a.n[2]], up: a.up!.map(flip) });

/** The edges of the built-in head's left eyelids, inner corner first, in metres (see defaultHead.ts). */
export interface LidEdges {
  upper: V3[];
  lower: V3[];
}

/** A spot `t` of the way along a curve. */
function along(curve: V3[], t: number): V3 {
  const len = [0];
  for (let i = 1; i < curve.length; i++) len.push(len[i - 1] + Math.hypot(...curve[i].map((x, c) => x - curve[i - 1][c])));
  const d = t * len[len.length - 1];
  let i = 1;
  while (i < len.length - 1 && len[i] < d) i++;
  return mix(curve[i - 1], curve[i], (d - len[i - 1]) / (len[i] - len[i - 1] || 1)) as V3;
}

/** Lash lines joining the built-in head (`edges`, `skin`) to the game's default head of one frame. */
export function defaultLashLine(frame: Frame, edges: LidEdges, skin: THREE.Mesh): LashLine {
  const ray = new THREE.Raycaster();
  const lid = (curve: V3[], table: string, dir: 1 | -1): LidLines => {
    const known = roots(table, dir);
    /** Skin 1-6 mm beyond the edge on our head: looked up by firing rays back at the face. */
    const climb = (t: number, p: V3): V3[] => {
      const a = along(curve, Math.max(0, t - 0.03)), b = along(curve, Math.min(1, t + 0.03));
      const F = new THREE.Vector3(...lidFrame([b[0] - a[0], b[1] - a[1], b[2] - a[2]]).F);
      let last = new THREE.Vector3(...p);
      return known[0].up.map(() => {
        const next = last.clone().add(new THREE.Vector3(0, dir * LID_STEP, 0));
        ray.set(next.clone().addScaledVector(F, 0.012), F.clone().negate());
        const hit = ray.intersectObject(skin, false)[0];
        last = hit && Math.abs(hit.distance - 0.012) < 0.003 ? hit.point.clone() : next;
        return last.toArray() as V3;
      });
    };
    const at = (t: number): Anchor => {
      let i = 0;
      while (i < known.length - 2 && known[i + 1].t < t) i++;
      const a = known[i], b = known[i + 1], k = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
      const near = k < 0.5 ? a : b;
      const blend = (x: Skin, y: Skin, p: V3): SkinPoint => ({ p, rest: mix(x.rest, y.rest, k) as V3, uv1: mix(x.uv1, y.uv1, k) as [number, number], bones: (k < 0.5 ? x : y).bones, tag: NO_TAG });
      const p = along(curve, t);
      return { ...blend(a, b, p), t, n: [0, 0, 1], up: climb(t, p).map((q, j) => blend(a.up[j], b.up[j], q)), bones: near.bones };
    };
    const SAMPLES = 48;
    const left = Array.from({ length: SAMPLES }, (_, i) => at(i / (SAMPLES - 1)));
    const anchors = known.map((r) => at(r.t));
    return { left, right: left.map(mirrored), anchors: { left: anchors, right: anchors.map(mirrored) } };
  };
  const table = TABLE[frame];
  return { ...lid(edges.upper, table.upper, 1), lower: lid(edges.lower, table.lower, -1), gender: frame };
}
