import { test } from "node:test";
import assert from "node:assert/strict";
import { provisionalBonus } from "../lib/bonus.js";

const ps = (...bps) => bps.map((b, i) => ({ id: i + 1, bps: b, minutes: 90 }));
const awards = (list) => list.map((p) => provisionalBonus(list).get(p.id) || 0);

test("bonus follows FPL tie rules", () => {
  assert.deepEqual(awards(ps(40, 30, 20, 10)), [3, 2, 1, 0]);
  assert.deepEqual(awards(ps(40, 40, 20, 10)), [3, 3, 1, 0]);
  assert.deepEqual(awards(ps(40, 30, 30, 10)), [3, 2, 2, 0]);
  assert.deepEqual(awards(ps(40, 30, 20, 20)), [3, 2, 1, 1]);
  assert.deepEqual(awards([{ id: 1, bps: 50, minutes: 0 }, ...ps(10).map((p) => ({ ...p, id: 2 }))]), [0, 3]);
});
