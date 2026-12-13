// FPL bonus rules from BPS, per match: the top three BPS scores get 3, 2 and 1.
// Ties share the higher award and push the next player down (competition ranking):
//   tie for 1st -> 3, 3, 1     tie for 2nd -> 3, 2, 2     tie for 3rd -> 3, 2, 1, 1
export function provisionalBonus(players) {
  const sorted = [...players].filter((p) => p.minutes > 0).sort((a, b) => b.bps - a.bps);
  const out = new Map();
  let rank = 0;
  sorted.forEach((p, i) => {
    if (i === 0 || p.bps !== sorted[i - 1].bps) rank = i + 1;
    const award = rank === 1 ? 3 : rank === 2 ? 2 : rank === 3 ? 1 : 0;
    if (award) out.set(p.id, award);
  });
  return out;
}
