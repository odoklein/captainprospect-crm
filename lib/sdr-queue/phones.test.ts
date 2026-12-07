/**
 * Secondary phone numbers of a queue row:
 *     npx tsx --test lib/sdr-queue/phones.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { otherPhones } from "./phones";

test("otherPhones keeps only non-empty strings, trimmed", () => {
    assert.deepEqual(otherPhones([" 06 11 22 33 44 ", "", null, 5, "07 55 66 77 88"]), ["06 11 22 33 44", "07 55 66 77 88"]);
});

test("otherPhones drops the main number, whatever its format, and repeats", () => {
    assert.deepEqual(otherPhones(["+33 6 11 22 33 44", "07 55 66 77 88", "07 55 66 77 88"], "+33 6 11 22 33 44"), ["07 55 66 77 88"]);
});

test("otherPhones ignores what holds no number, and reads the legacy comma-joined string", () => {
    assert.deepEqual(otherPhones(null), []);
    assert.deepEqual(otherPhones({ a: 1 }), []);
    assert.deepEqual(otherPhones("06 11 22 33 44, 07 55 66 77 88"), ["06 11 22 33 44", "07 55 66 77 88"]);
});
