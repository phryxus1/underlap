import { test } from "node:test";
import assert from "node:assert/strict";
import { band, BANDS, difficultyRater, modeForPosition } from "../lib/difficulty.js";

const pr = {
  ratings: [{ team: 1, attack: 1.4, defence: 0.7 }, { team: 2, attack: 0.7, defence: 1.4 }],
  leagueAvgGoals: 1.4, homeFactor: 1.1, csCalibration: 1.1,
  teamFixtures: [{ event: 16, team: 1, opponent: 2, home: true, goals_for: 2.5, clean_sheet: 0.5 }],
};

test("bands run 1 (best) to 5 (worst)", () => {
  assert.equal(band(2.5, BANDS.attack), 1);
  assert.equal(band(0.5, BANDS.attack), 5);
  assert.equal(band(0.3, BANDS.defence), 3);
});

test("defenders use clean sheets, attackers use goals", () => {
  assert.equal(modeForPosition(1), "defence");
  assert.equal(modeForPosition(2), "defence");
  assert.equal(modeForPosition(3), "attack");
  assert.equal(modeForPosition(4), "attack");
});

test("rater uses projected fixtures, and ratings for pairings it has not seen (moved or far fixtures)", () => {
  const rate = difficultyRater(pr);
  assert.deepEqual(rate(1, 2, true, "attack"), { value: 2.5, band: 1 });
  const away = rate(2, 1, false, "attack");
  assert.ok(away.value < 0.95 && away.band === 5);
  assert.equal(difficultyRater(null)(1, 2, true, "attack"), null);
});
