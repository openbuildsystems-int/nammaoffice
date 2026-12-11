import test from "node:test";
import assert from "node:assert/strict";
import { types } from "pg";
import { studioPgTypes } from "../lib/studio/pg-types";

test("rate-limit timestamps support numeric retry-after arithmetic", () => {
  const parse = studioPgTypes.getTypeParser(types.builtins.INT8);
  const now = 1_791_000_000_000;
  const lastRequest = parse(String(now - 5_000));
  assert.equal(typeof lastRequest, "number");
  assert.equal(Math.ceil((lastRequest + 900_000 - now) / 1_000), 895);
});

test("int8 values retain precision at both safe-integer boundaries", () => {
  const parse = studioPgTypes.getTypeParser(types.builtins.INT8, "text");
  for (const number of [0, 1, -1, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]) {
    assert.equal(parse(String(number)), number);
  }
  for (const exact of ["9007199254740992", "9007199254740993", "-9007199254740992", "-9007199254740993", "9223372036854775807", "-9223372036854775808"]) {
    assert.equal(parse(exact), exact);
  }
});

test("other PostgreSQL formats and the global parser registry stay unchanged", () => {
  for (const oid of [types.builtins.JSONB, types.builtins.TIMESTAMPTZ, types.builtins.NUMERIC, types.builtins.INT4, types.builtins.BOOL]) {
    assert.equal(studioPgTypes.getTypeParser(oid), types.getTypeParser(oid));
    assert.equal(studioPgTypes.getTypeParser(oid, "binary"), types.getTypeParser(oid, "binary"));
  }
  assert.equal(studioPgTypes.getTypeParser(types.builtins.INT8, "binary"), types.getTypeParser(types.builtins.INT8, "binary"));
  assert.equal(types.getTypeParser(types.builtins.INT8)("1791000000000"), "1791000000000");
});
