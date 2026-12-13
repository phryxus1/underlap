import test from "node:test";
import assert from "node:assert/strict";
import { mergePlans } from "../lib/plans-store.js";

test("plan sync: newer copy wins, deletions spread, undated plans lose", () => {
  const local = { A: { name: "A", savedAt: "2026-12-10T00:00:00Z" }, B: { deleted: true, savedAt: "2026-12-12T00:00:00Z" }, C: { name: "C" } };
  const remote = { A: { name: "A", v: 2, savedAt: "2026-12-11T00:00:00Z" }, B: { name: "B", savedAt: "2026-12-01T00:00:00Z" },
    C: { name: "C", savedAt: "2026-12-01T00:00:00Z" }, D: { name: "D", savedAt: "2026-12-02T00:00:00Z" } };
  const m = mergePlans(local, remote);
  assert.equal(m.A.v, 2);
  assert.equal(m.B.deleted, true);
  assert.equal(m.C.savedAt, "2026-12-01T00:00:00Z");
  assert.equal(m.D.name, "D");
});
