import type { ReactNode } from "react";

import styles from "./WholeDesign.module.css";

/*
 * The apartment plan, drawn as vectors over the owner's reference (assets/references/
 * floorplan.jpg, 800 × 600 px): every coordinate below is in that image's pixels, so the
 * drawing can be checked against it directly. Four layers, which the section scores:
 *
 *   walls      solid wall pieces (each piece one connected run of wall, broken by the
 *              openings), drawn first as outlines that converge, then filled
 *   openings   windows, the balcony slider, doors and their swings, sliding closet fronts
 *   furniture  every fitting and piece of furniture, then the room names
 *   render     the same apartment rendered (scripts/whole-design/render_plan.py builds it from
 *              these coordinates and frames it on the view box, so the two register exactly),
 *              revealed by a soft-edged circle that widens from the front door
 *
 * Each piece carries its centre (data-at) so the section can explode the walls about the
 * plan's centre and furnish the rooms outward from the front door.
 */

type Rect = readonly [x: number, y: number, w: number, h: number];

/** The plan's centre (image px), about which the walls converge. */
export const PLAN_CENTRE = [420, 257] as const;
/** The front door (image px): rooms are furnished outward from it. */
export const PLAN_ENTRY = [140, 289] as const;
/** The drawing's view box (image px): x, y, width, height. */
export const PLAN_VIEW = [88, -6, 624, 610] as const;
/** The reveal's radius (image px) once the render covers the whole view, its soft edge included. */
export const FLOOD_FULL = 820;
/** Where the reveal's soft edge begins, as a fraction of its radius. */
const FLOOD_EDGE = 0.8;

const WALLS: Rect[] = [
  // Exterior: north (windows between), west (the front door between), east, south (windows, the slider).
  [136, 2, 69, 11], [248, 2, 169, 11], [468, 2, 44, 11], [563, 2, 141, 11],
  [136, 2, 11, 266], [136, 310, 11, 202],
  [693, 2, 11, 510],
  [136, 501, 53, 11], [230, 501, 83, 11], [354, 501, 27, 11], [466, 501, 55, 11], [562, 501, 60, 11], [664, 501, 40, 11],
  // West wing: bedroom 2 and its closet, the store, the bathroom, the wardrobe, bedroom 3 and its closet.
  [301, 2, 4, 17], [301, 104, 4, 150], [301, 305, 4, 207],
  [331, 2, 5, 111], [400, 2, 4, 63], [400, 101, 4, 12], [301, 108, 103, 5],
  [136, 158, 128, 4], [296, 157, 6, 5], [255, 158, 4, 8],
  [136, 245, 123, 5], [255, 200, 4, 50],
  [136, 319, 15, 4], [255, 319, 4, 37],
  [136, 352, 127, 4], [296, 352, 10, 4],
  [271, 411, 35, 5], [271, 499, 4, 13],
  // East wing: the laundry, the office, the primary closet and bathroom, the primary bedroom.
  [611, 2, 5, 127],
  [490, 171, 214, 4], [490, 171, 5, 67], [490, 270, 5, 168], [490, 475, 5, 37],
  [490, 281, 214, 5], [563, 281, 5, 69],
  [490, 345, 39, 5], [556, 345, 18, 5], [602, 345, 102, 5],
];

/** Groups the wall rectangles into pieces: runs of wall that touch or overlap. */
function wallPieces(rects: Rect[]) {
  const parent = rects.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touch = (a: Rect, b: Rect) =>
    a[0] <= b[0] + b[2] && b[0] <= a[0] + a[2] && a[1] <= b[1] + b[3] && b[1] <= a[1] + a[3];
  rects.forEach((a, i) => rects.forEach((b, j) => j > i && touch(a, b) && (parent[find(i)] = find(j))));
  const groups = new Map<number, Rect[]>();
  rects.forEach((r, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), r]));
  return [...groups.values()].map((rs) => {
    const x0 = Math.min(...rs.map((r) => r[0]));
    const y0 = Math.min(...rs.map((r) => r[1]));
    const x1 = Math.max(...rs.map((r) => r[0] + r[2]));
    const y1 = Math.max(...rs.map((r) => r[1] + r[3]));
    return { rects: rs, at: [(x0 + x1) / 2, (y0 + y1) / 2] as const };
  });
}

const PIECES = wallPieces(WALLS);

/** Windows in the walls (image px): [x0, x1, y0, y1]. */
const WINDOWS: (readonly [number, number, number, number])[] = [
  [205, 248, 2, 13], [417, 468, 2, 13], [512, 563, 2, 13],
  [189, 230, 501, 512], [313, 354, 501, 512], [521, 562, 501, 512], [622, 664, 501, 512],
];

/** Doors: hinge, the open leaf's tip, and the swing from the tip back to the closed position. */
const DOORS: { hinge: readonly [number, number]; tip: readonly [number, number]; shut: readonly [number, number]; sweep: 0 | 1 }[] = [
  { hinge: [137, 268], tip: [97, 268], shut: [137, 308], sweep: 0 }, // the front door, opening out
  { hinge: [297, 158], tip: [297, 127], shut: [266, 158], sweep: 0 }, // bedroom 2
  { hinge: [255, 166], tip: [222, 166], shut: [255, 199], sweep: 0 }, // bathroom
  { hinge: [296, 356], tip: [296, 389], shut: [263, 356], sweep: 1 }, // bedroom 3
  { hinge: [400, 101], tip: [366, 101], shut: [400, 67], sweep: 1 }, // store
  { hinge: [494, 270], tip: [512, 244], shut: [494, 238], sweep: 0 }, // office
  { hinge: [494, 475], tip: [515, 445], shut: [494, 438], sweep: 0 }, // primary bedroom
  { hinge: [614, 171], tip: [635, 135], shut: [614, 129], sweep: 0 }, // laundry
];

function Door({ hinge, tip, shut, sweep }: (typeof DOORS)[number]) {
  const r = Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1]);
  return (
    <g data-door>
      <path className={styles.leaf} d={`M${hinge[0]} ${hinge[1]}L${tip[0]} ${tip[1]}`} />
      <path className={styles.swing} pathLength={1} d={`M${tip[0]} ${tip[1]}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ${shut[0]} ${shut[1]}`} />
    </g>
  );
}

/** A potted plant, seen from above: a ring of leaves around a smaller one. */
function Plant({ x, y, r }: { x: number; y: number; r: number }) {
  // Rounded, so the server's and the browser's trigonometry agree to the digit (hydration).
  const leaf = (k: number, n: number, rr: number, size: number, turn = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 360 + turn;
      const lx = (x + rr * Math.cos((a * Math.PI) / 180)).toFixed(2);
      const ly = (y + rr * Math.sin((a * Math.PI) / 180)).toFixed(2);
      return <ellipse key={`${k}-${i}`} cx={lx} cy={ly} rx={size.toFixed(2)} ry={(size * 0.46).toFixed(2)} transform={`rotate(${a.toFixed(1)} ${lx} ${ly})`} />;
    });
  return (
    <g data-furn data-at={`${x} ${y}`} className={styles.plant}>
      {leaf(0, 9, r * 0.66, r * 0.34)}
      {leaf(1, 6, r * 0.28, r * 0.28, 25)}
    </g>
  );
}

function Furn({ at, children }: { at: readonly [number, number]; children: ReactNode }) {
  return (
    <g data-furn data-at={`${at[0]} ${at[1]}`}>
      {children}
    </g>
  );
}

const R = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} />;
const L = (d: string) => <path d={d} />;

/** Room names (image px, their centres). */
const ROOMS: { name: string; at: readonly [number, number]; turn?: boolean; small?: boolean }[] = [
  { name: "Bedroom 2", at: [222, 147] },
  { name: "Closet", at: [318, 60], turn: true, small: true },
  { name: "Storage", at: [376, 57], small: true },
  { name: "Kitchen", at: [540, 106] },
  { name: "Laundry", at: [643, 113], small: true },
  { name: "Bathroom", at: [200, 199], small: true },
  { name: "Office", at: [601, 238] },
  { name: "Living / Dining", at: [399, 263] },
  { name: "Entry", at: [240, 284] },
  { name: "Wardrobe", at: [200, 336], small: true },
  { name: "Closet", at: [528, 315], small: true },
  { name: "Bathroom", at: [630, 316], small: true },
  // Clear of the wall to its west and the bed to its east.
  { name: "Bedroom 1", at: [549, 405] },
  { name: "Bedroom 3", at: [222, 449] },
  { name: "Closet", at: [287, 458], turn: true, small: true },
  { name: "Balcony", at: [494, 565] },
];

/** The plan; `render`, once given, is the illustrative render's URL (it loads as the section nears). */
export function FloorPlan({ label, render }: { label: string; render?: string | null }) {
  const [vx, vy, vw, vh] = PLAN_VIEW;
  return (
    <svg className={styles.drawing} viewBox={PLAN_VIEW.join(" ")} role="img" aria-label={label} data-rendered={render ? "" : undefined}>
      <defs>
        {/* The reveal: opaque to FLOOD_EDGE of its radius, then fading out (the section scores `r`). */}
        <radialGradient id="wd-flood" data-flood gradientUnits="userSpaceOnUse" cx={PLAN_ENTRY[0]} cy={PLAN_ENTRY[1]} r={FLOOD_FULL}>
          <stop offset={FLOOD_EDGE} stopColor="#fff" />
          <stop offset={1} stopColor="#fff" stopOpacity={0} />
        </radialGradient>
        <mask id="wd-reveal" maskUnits="userSpaceOnUse" x={vx} y={vy} width={vw} height={vh}>
          <rect x={vx} y={vy} width={vw} height={vh} fill="url(#wd-flood)" />
        </mask>
      </defs>

      {/* Openings and the balcony sit under the walls; the walls cover their ends. */}
      <g className={styles.openings} data-layer="openings">
        {/* The balcony: its railing, doubled. */}
        <g data-open>
          <path className={styles.rail} d="M301 512V597H700V512M304 512V594H697V512" />
        </g>
        {WINDOWS.map(([x0, x1, y0, y1]) => (
          <g key={`${x0}-${y0}`} data-open className={styles.window}>
            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
            <path d={`M${x0} ${(y0 + y1) / 2 - 1.6}H${x1}M${x0} ${(y0 + y1) / 2 + 1.6}H${x1}`} />
          </g>
        ))}
        {/* The balcony slider: two glazed panels, passing. */}
        <g data-open className={styles.window}>
          <rect x={381} y={501} width={85} height={11} />
          <rect x={381} y={504} width={45} height={2.4} />
          <rect x={421} y={506.6} width={45} height={2.4} />
        </g>
        {DOORS.map((d) => (
          <Door key={`${d.hinge[0]}-${d.hinge[1]}`} {...d} />
        ))}
        {/* Sliding fronts: the wardrobe, the two closets. Folding pairs: the primary closet and bathroom. */}
        <g data-open className={styles.slider}>
          {R(151, 318.6, 55, 2.4)}
          {R(201, 321, 54, 2.4)}
          {R(301.6, 19, 2.2, 45)}
          {R(303.4, 59, 2.2, 45)}
          {R(271.4, 416, 2.2, 44)}
          {R(273.2, 455, 2.2, 45)}
        </g>
        <g data-open className={styles.leafs}>
          {L("M530 347L536 335L542.5 343M555 347L549 335L542.5 343")}
          {L("M575 347L581 335L588 343M601 347L595 335L588 343")}
        </g>
      </g>

      <g className={styles.walls} data-layer="walls">
        {PIECES.map((p) => (
          <g key={`${p.at[0]}-${p.at[1]}`} data-piece data-at={`${p.at[0]} ${p.at[1]}`}>
            {/* An outline of the piece (the fills below cover its inner half and the joints), then its fill. */}
            <g className={styles.wallLine}>
              {p.rects.map((r) => (
                <rect key={r.join()} x={r[0]} y={r[1]} width={r[2]} height={r[3]} />
              ))}
            </g>
            <g className={styles.wallFill} data-wall-fill>
              {p.rects.map((r) => (
                <rect key={r.join()} x={r[0]} y={r[1]} width={r[2]} height={r[3]} />
              ))}
            </g>
          </g>
        ))}
      </g>

      <g className={styles.furniture} data-layer="furniture">
        {/* Bedroom 2: the bed (pillows, the turned-down cover), its bench, two bedside tables. */}
        <Furn at={[195, 84]}>
          {R(148, 50, 92, 68)}
          {L("M170 50V118")}
          {R(152, 54, 14, 27)}
          {R(152, 86, 14, 26)}
          {L("M170 61L181 50M170 61L180 60L181 50")}
          {R(240, 53, 22, 58)}
          {R(148, 23, 19, 27)}
          {R(148, 118, 19, 27)}
        </Furn>
        {/* The store: shelving. */}
        <Furn at={[366, 40]}>
          {R(336, 13, 61, 17)}
          {R(336, 30, 16, 78)}
          {L("M336 61H352")}
        </Furn>
        <Plant x={418} y={33} r={15} />
        <Plant x={319} y={128} r={15} />
        {/* The kitchen: the peninsula and its three stools, the run of counters with the sink and the hob, wall units above (dashed), the bench. */}
        <Furn at={[478, 52]}>
          {L("M467 13V80A12 12 0 0 0 479 92H493V13M467 77H493")}
          <circle cx={456} cy={33} r={8.5} />
          <circle cx={456} cy={62} r={8.5} />
          <circle cx={470} cy={99} r={8.5} />
        </Furn>
        <Furn at={[545, 40]}>
          {L("M493 40H585V128H611M585 103H611")}
          {R(519, 19, 13, 16)}
          {R(535, 19, 10, 16)}
          <circle cx={525.5} cy={30} r={1.3} />
          <circle cx={540} cy={30} r={1.3} />
          {R(587, 52, 22, 25)}
          <circle cx={593} cy={58.5} r={3.6} />
          <circle cx={603} cy={58.5} r={3.6} />
          <circle cx={593} cy={70} r={3.6} />
          <circle cx={603} cy={70} r={3.6} />
          <path className={styles.dashed} d="M597 13V125" />
        </Furn>
        <Furn at={[533, 158]}>{R(513, 145, 40, 26)}</Furn>
        {/* The laundry: washer and dryer, the water heater, cupboards and a sink. */}
        <Furn at={[655, 80]}>
          {R(619, 17, 19, 20)}
          {R(621.5, 19.5, 14, 15)}
          {R(641, 17, 19, 20)}
          {R(643.5, 19.5, 14, 15)}
          <circle cx={680} cy={30} r={13} />
          {L("M680 24V36")}
          {R(668, 50, 24, 75)}
          {L("M668 75H692M668 100H692")}
          {R(670, 125, 21, 23)}
          <circle cx={683} cy={136} r={2} />
        </Furn>
        {/* Dining: the table and six chairs. */}
        <Furn at={[365, 194]}>
          {R(345, 153, 41, 83)}
          {[159, 185, 211].map((y) => (
            <g key={y}>
              {R(331, y, 14, 19)}
              {L(`M335 ${y}V${y + 19}`)}
              {R(386, y, 14, 19)}
              {L(`M396 ${y}V${y + 19}`)}
            </g>
          ))}
        </Furn>
        {/* The bathroom: the WC, the shower and its curtain, a basket, the basin. */}
        <Furn at={[200, 210]}>
          {L("M151 172H160A12 12 0 0 1 160 196H151Z")}
          {L("M147 207H172Q184 210 185 244")}
          {L("M172 236L168 244M172 236L172 244M172 236L176 244")}
          {R(190, 237, 15, 8)}
          {R(213, 228, 41, 17)}
          {R(216, 231, 35, 12)}
          <ellipse cx={235.5} cy={238} rx={2.4} ry={1.6} />
        </Furn>
        {/* The entry: the mat. */}
        <Furn at={[181, 258]}>
          {R(161, 251, 40, 14)}
          {L("M166 252.5V263.5M171 252.5V263.5M176 252.5V263.5M181 252.5V263.5M186 252.5V263.5M191 252.5V263.5M196 252.5V263.5")}
        </Furn>
        {/* The office: the corner desk and its chair, a cabinet, the daybed, a low cupboard. */}
        <Furn at={[530, 200]}>
          {L("M495 175V230H519V199H549V175")}
          {R(549, 175, 21, 23)}
          <g transform="rotate(35 529 213)">
            {R(519, 203, 20, 20)}
            {L("M519 207H539")}
          </g>
        </Furn>
        <Furn at={[649, 196]}>
          {R(608, 179, 82, 34)}
          {L("M608 185H690")}
        </Furn>
        <Furn at={[657, 274]}>{R(624, 266, 66, 15)}</Furn>
        {/* The primary closet: hanging rail and shelf. The primary bathroom: basin, WC, shower, mat. */}
        <Furn at={[528, 295]}>{R(497, 287, 61, 15)}</Furn>
        <Furn at={[630, 305]}>
          {R(569, 288, 29, 27)}
          {R(574, 294, 19, 15)}
          {L("M606 290V298M602 294H610")}
          {R(624, 286, 16, 5)}
          <ellipse cx={632} cy={300} rx={8} ry={10} />
          {L("M657 286C657 306 668 322 692 324")}
          {L("M676 288L672 297M676 288L676 297M676 288L680 297")}
          {L("M646 339Q650 336 655 339T664 339T673 339T681 339V345H646Z")}
        </Furn>
        {/* The living room: the corner sofa, the round rug and the arc lamp, an armchair, two low cabinets. */}
        <Furn at={[350, 380]}>
          {L("M305 325H404V358H397V332H313V447H339V455H305Z")}
          {R(313, 332, 29, 29)}
          {R(342, 332, 27, 29)}
          {R(369, 332, 28, 29)}
          {R(313, 361, 29, 29)}
          {R(313, 390, 29, 28)}
          {R(313, 418, 29, 29)}
        </Furn>
        <Furn at={[371, 420]}>
          <circle cx={371} cy={397} r={23} />
          <circle cx={369} cy={408} r={8} />
          {L("M369 408L345 457")}
          <g transform="rotate(26 343 461)">{R(340, 455, 6, 12)}</g>
        </Furn>
        <Furn at={[377, 456]}>
          <g transform="rotate(22 377 456)">
            {R(359, 438, 36, 36)}
            {R(364, 445, 26, 24)}
          </g>
        </Furn>
        <Furn at={[481, 360]}>
          {R(473, 284, 17, 67)}
          {R(478, 369, 12, 63)}
        </Furn>
        {/* Bedroom 3: the bed and its table, the desk and its chair. */}
        <Furn at={[190, 380]}>
          {R(149, 353, 89, 42)}
          {L("M169 353V395")}
          {R(152, 361, 14, 30)}
          {L("M169 362L182 353M169 362L181 361L182 353")}
          {R(148, 395, 18, 22)}
        </Furn>
        <Furn at={[164, 477]}>
          {R(148, 453, 24, 47)}
          {R(172, 468, 14, 17)}
          {L("M182 468V485")}
        </Furn>
        {/* The primary bedroom: the bed against the east wall, pillows, bedside tables. */}
        <Furn at={[646, 428]}>
          {R(603, 383, 88, 91)}
          {L("M670 383V474")}
          {R(673, 389, 15, 36)}
          {R(673, 432, 15, 35)}
          {L("M658 474L670 462M658 474L661 465L670 462")}
          {R(670, 363, 22, 20)}
          {R(670, 474, 22, 21)}
        </Furn>
        {/* The balcony: a table for two, a plant, the corner lounge and its round table. */}
        <Furn at={[350, 545]}>
          <circle cx={350} cy={547} r={11.5} />
          <g transform="rotate(-28 329 540)">
            {R(318, 530, 22, 22)}
            {L("M318 535H340")}
          </g>
          <g transform="rotate(28 373 540)">
            {R(362, 530, 22, 22)}
            {L("M362 535H384")}
          </g>
        </Furn>
        <Plant x={493} y={531} r={15} />
        <Furn at={[640, 545]}>
          {L("M568 512H698V580H660V550H568Z")}
          {L("M568 520H690V580M600 520V550M630 520V550M660 520V550M660 550H690")}
          <circle cx={625} cy={567} r={15} />
        </Furn>
      </g>

      {/* Over the drawing (its own walls register with the drawn ones); clear outside the apartment. */}
      <g className={styles.render} data-layer="render" mask="url(#wd-reveal)">
        {render && <image href={render} x={vx} y={vy} width={vw} height={vh} preserveAspectRatio="none" />}
      </g>

      <g className={styles.rooms} data-layer="rooms">
        {ROOMS.map((r) => (
          <text
            key={`${r.name}-${r.at[0]}`}
            data-room
            x={r.at[0]}
            y={r.at[1]}
            className={r.small ? styles.roomSmall : undefined}
            transform={r.turn ? `rotate(90 ${r.at[0]} ${r.at[1]})` : undefined}
          >
            {r.name}
          </text>
        ))}
      </g>
    </svg>
  );
}
