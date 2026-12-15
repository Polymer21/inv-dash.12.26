/** True sqrt-area diameter in screen pixels, clamped to 8–64. */
export function bubbleDiameter(units, uMax) {
  if (!(units > 0) || !(uMax > 0)) return 0;
  const diameter = 64 * Math.sqrt(units / uMax);
  return Math.min(64, Math.max(8, diameter));
}

/**
 * Nice legend stops near uMax, uMax/2, and uMax/6.
 * Every stop is <= uMax so the outer circle never exceeds the largest bubble.
 */
export function legendValues(uMax) {
  if (!(uMax > 0)) return [];
  const picked = [];
  for (const target of [uMax, uMax / 2, uMax / 6]) {
    const value = niceNear(target, uMax);
    if (value > 0 && !picked.includes(value)) picked.push(value);
  }
  return picked;
}

function niceNear(target, uMax) {
  const exp = Math.floor(Math.log10(Math.max(target, 1)));
  const multipliers = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10];
  let best = 0;
  let bestDist = Infinity;
  for (const base of [10 ** exp, 10 ** (exp - 1)]) {
    if (!(base > 0)) continue;
    for (const multiplier of multipliers) {
      const value = Math.round(multiplier * base * 1000) / 1000;
      if (value <= 0 || value > uMax + 1e-9) continue;
      const dist = Math.abs(value - target);
      if (dist < bestDist - 1e-9) {
        bestDist = dist;
        best = value;
      }
    }
  }
  return best;
}
