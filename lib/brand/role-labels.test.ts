/**
 * Role labels of an instance (BrandSettings.roleLabels):
 *     npx tsx --test lib/brand/role-labels.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    brandRoleLabelOf,
    brandRoleLabelPluralOf,
    defaultBrandSettings,
    mergeBrandSettings,
    resolveBrand,
    withBrandRoleLabels,
} from "./resolve";
import { BRAND_EDITABLE_FIELDS, cleanRoleLabels } from "./types";
import { validateBrandInput } from "./write";

test("stock instance: no label, every screen keeps its own", () => {
    const b = resolveBrand(null);
    assert.deepEqual(b.roleLabels, {});
    assert.equal(brandRoleLabelOf(b, "MANAGER", "Manager"), "Manager");
    assert.equal(brandRoleLabelPluralOf(b, "MANAGER", "Managers"), "Managers");
    const map = { MANAGER: "Manager", SDR: "SDR" };
    assert.equal(withBrandRoleLabels(b, map), map, "same object when nothing is renamed");
    assert.deepEqual(defaultBrandSettings().roleLabels, {});
    // The column default "{}" reads the same as a missing column.
    assert.deepEqual(resolveBrand({ roleLabels: {} }).roleLabels, {});
});

test("a renamed role shows its label, singular and plural", () => {
    const b = resolveBrand({ roleLabels: { MANAGER: "  Chef de mission " } });
    assert.equal(brandRoleLabelOf(b, "MANAGER", "Manager"), "Chef de mission");
    assert.equal(brandRoleLabelPluralOf(b, "MANAGER", "Managers"), "Chefs de mission");
    assert.equal(brandRoleLabelOf(b, "SDR", "SDR"), "SDR");
    assert.deepEqual(withBrandRoleLabels(b, { MANAGER: "Manager", SDR: "SDR" }), { MANAGER: "Chef de mission", SDR: "SDR" });
    // A map without the role (exclusion sources) gets no new key.
    assert.deepEqual(withBrandRoleLabels(resolveBrand({ roleLabels: { CLIENT: "Donneur d'ordre" } }), { MANAGER: "Manager" }), { MANAGER: "Manager" });
    assert.equal(brandRoleLabelPluralOf(resolveBrand({ roleLabels: { MANAGER: "Responsables" } }), "MANAGER", "Managers"), "Responsables");
});

test("stored junk is dropped, never shown", () => {
    assert.deepEqual(
        cleanRoleLabels({ MANAGER: "Chef de mission", ADMIN: "Admin", SDR: 4, CLIENT: "", BOOKER: "x".repeat(41), COMMERCIAL: "<b>" }),
        { MANAGER: "Chef de mission" },
    );
    assert.deepEqual(cleanRoleLabels("Chef"), {});
    assert.deepEqual(cleanRoleLabels(["MANAGER"]), {});
    assert.deepEqual(mergeBrandSettings({ roleLabels: null as never }).roleLabels, {});
});

test("writes: known roles, short single-line text; empty means stock", () => {
    assert.ok(BRAND_EDITABLE_FIELDS.includes("roleLabels"));

    const ok = validateBrandInput({ roleLabels: { MANAGER: " Chef de mission ", SDR: "", BOOKER: null } });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.ok && ok.value.roleLabels, { MANAGER: "Chef de mission" });

    const cleared = validateBrandInput({ roleLabels: {} });
    assert.deepEqual(cleared.ok && cleared.value.roleLabels, {});

    for (const bad of [
        { roleLabels: { ADMIN: "Admin" } },
        { roleLabels: { MANAGER: 3 } },
        { roleLabels: { MANAGER: "x".repeat(41) } },
        { roleLabels: { MANAGER: "Chef\nde mission" } },
        { roleLabels: "Chef de mission" },
        { roleLabels: ["MANAGER"] },
    ]) {
        const r = validateBrandInput(bad);
        assert.equal(r.ok, false, JSON.stringify(bad));
        assert.ok(!r.ok && r.errors.roleLabels);
    }
});
