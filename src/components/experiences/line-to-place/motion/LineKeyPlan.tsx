import styles from "./LineToPlaceMotion.module.css";

/*
 * The key plan of Line House, in metres as the model has it (x east, y south =
 * the model's z), after concept_two_storey.py: the line of stone in poché (the
 * garden wall, the spine, the garden wall), the hearth and the west wall cut
 * through, the ground floor's glass, the way in (the door drawn open on its
 * pivot), the five columns, the deck and its steps, the stepping stones on the
 * door's axis; dashed above the cut, the roof and the timber volume. The
 * viewpoint (station and field of view) is set by the page from the camera, so
 * it matches the photograph on every screen.
 */
const COLUMNS_X = [16.8, 21.6, 26.4, 36.0, 40.8];
const COLUMN_Z = 10.2;
const STONES = Array.from({ length: 12 }, (_, k) => 16.3 + 0.85 * k);
const HAIR = 0.16;
// The door: a pivot near the stone, the leaf turned in 34°.
const PIVOT = 29.02;
const LEAF = PIVOT - 27.6;
const OPEN = (34 * Math.PI) / 180;
const LEAF_END = [PIVOT - LEAF * Math.cos(OPEN), 9.0 - LEAF * Math.sin(OPEN)].map((v) => v.toFixed(2));

export function LineKeyPlan({ label, scale }: { label: string; scale: string }) {
  return (
    <svg className={styles.planDrawing} viewBox="1.5 -2.5 59 29.5" role="img" aria-label={label}>
      <rect className={styles.planRoof} data-plan-fade x="15.6" y="0.6" width="26.4" height="10.8" strokeWidth={HAIR} strokeDasharray="0.9 0.6" />
      <rect className={styles.planRoof} data-plan-fade x="21.6" y="0.3" width="9.15" height="9.3" strokeWidth={HAIR} strokeDasharray="0.5 0.4" />
      <path className={styles.planHair} data-plan-line pathLength={1} d="M15.6 9V14.8H42.6V0.3" strokeWidth={HAIR} />
      <path className={styles.planHair} data-plan-line pathLength={1} d="M27 15.3H43.1V4M27 15.8H43.6V4" strokeWidth={HAIR} />
      <path className={styles.planGlass} data-plan-line pathLength={1} d="M17.4 9H27M31.65 9H40.2V0.3" strokeWidth={HAIR * 1.6} />
      <path className={styles.planWall} data-plan-wall pathLength={1} d="M4 0H58" strokeWidth="0.6" />
      <g className={styles.planInk} data-plan-fade strokeWidth={0}>
        <rect x="30.75" y="3.6" width="0.9" height="6.6" />
        <rect x="17.1" y="0.3" width="0.3" height="9.3" />
        <rect x="27" y="8.94" width="0.6" height="0.16" />
        <rect x="29.4" y="8.94" width="1.35" height="0.16" />
        {COLUMNS_X.map((x) => (
          <circle key={x} cx={x} cy={COLUMN_Z} r="0.24" />
        ))}
      </g>
      <g className={styles.planHair} data-plan-fade strokeWidth={HAIR}>
        <path d={`M${PIVOT} 9L${LEAF_END[0]} ${LEAF_END[1]}`} />
        <path d={`M27.6 9A${LEAF.toFixed(2)} ${LEAF.toFixed(2)} 0 0 1 ${LEAF_END[0]} ${LEAF_END[1]}`} strokeDasharray="0.2 0.2" />
        {STONES.map((z) => (
          <rect key={z} x="27.75" y={(z - 0.28).toFixed(2)} width="1.5" height="0.56" />
        ))}
      </g>
      {/* North, and a scale of ten metres. */}
      <g className={styles.planInk} data-plan-fade>
        <path d="M3.6 24.8V18.8L4.5 20.8H3.6Z" strokeWidth={HAIR} />
        <text className={styles.planText} x="3.6" y="17.6" textAnchor="middle">
          N
        </text>
        <path d="M7 24.8h10" strokeWidth={HAIR} fill="none" />
        <path d="M7 24.8h5v0.5h-5Z" />
        <path d="M7 24.1v1.4M12 24.5v0.6M17 24.1v1.4" strokeWidth={HAIR} fill="none" />
        <text className={styles.planText} x="17.8" y="25.35">
          {scale}
        </text>
      </g>
      <g data-plan-view>
        <path className={styles.planCone} data-plan-cone strokeWidth={HAIR} />
        <circle className={styles.planStation} data-plan-station r="0.6" />
      </g>
    </svg>
  );
}

/** The viewpoint in plan: the field of view as a wedge `length` metres deep from the station. */
export function coneGeometry(view: { x: number; z: number; az: number; l: number; r: number }, length: number) {
  const a = (view.az * Math.PI) / 180;
  const f = [Math.sin(a), -Math.cos(a)];
  const right = [Math.cos(a), Math.sin(a)];
  const ray = (t: number) => {
    const dx = f[0] + right[0] * t;
    const dz = f[1] + right[1] * t;
    const n = Math.hypot(dx, dz) || 1;
    return [view.x + (dx / n) * length, view.z + (dz / n) * length];
  };
  const [lx, lz] = ray(view.l);
  const [rx, rz] = ray(view.r);
  const n = (v: number) => v.toFixed(2);
  return `M${n(view.x)} ${n(view.z)}L${n(lx)} ${n(lz)}A${n(length)} ${n(length)} 0 0 1 ${n(rx)} ${n(rz)}Z`;
}
