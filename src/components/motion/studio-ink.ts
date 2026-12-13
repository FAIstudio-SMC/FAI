const FULL_PLATE = "M0 0H1V1H0Z";

function noise(x: number, y: number) {
  const hash = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return hash - Math.floor(hash);
}

function texture(x: number, y: number) {
  const col = Math.floor(x);
  const row = Math.floor(y);
  const smooth = (v: number) => v * v * (3 - 2 * v);
  const u = smooth(x - col);
  const v = smooth(y - row);
  const a = noise(col, row) * (1 - u) + noise(col + 1, row) * u;
  const b = noise(col, row + 1) * (1 - u) + noise(col + 1, row + 1) * u;
  return a * (1 - v) + b * v - .5;
}

/** The ink travels through a two-dimensional field, so each height has its own edge. */
export function studioInkPath(progress: number) {
  if (progress <= 0) return "";
  if (progress >= 1) return FULL_PLATE;

  const height = -.08 + progress * 1.16;
  const edge = (x: number) =>
    height + .10 * texture(x * 11, height * 16)
      + .048 * texture(x * 34, height * 39)
      + .019 * texture(x * 87, height * 82)
      + .005 * texture(x * 160, height * 142);

  const coordinates = Array.from({ length: 193 }, (_, i) => {
    const x = 1 - i / 192;
    return [x, edge(x)].map(n => n.toFixed(4)).join(" ");
  });
  let path = "M0 -.25H1L" + coordinates.join("L") + "Z";

  // Nearby pockets and specks grow and shrink as the front passes them.
  const row = Math.floor(height * 38);
  for (let j = row - 2; j <= row + 2; j++) {
    for (let i = 0; i < 44; i++) {
      if (noise(i, j) > .33) continue;
      const x = (i + .2 + .6 * noise(j, i)) / 44;
      const y = (j + noise(j + 5, i)) / 38;
      const distance = y - edge(x);
      const radius = .008 * Math.max(0, 1 - Math.abs(Math.abs(distance) - .022) / .014);
      if (radius < .001) continue;
      const rx = radius * (1 + noise(i + 7, j));
      path += `M${(x-rx).toFixed(4)} ${y.toFixed(4)}q${rx.toFixed(4)} ${(-radius*1.8).toFixed(4)} ${(rx*2).toFixed(4)} 0t${(-rx*2).toFixed(4)} 0Z`;
    }
  }
  return path;
}
