/**
 * Menus without the pages a switched-off license feature closes:
 *     npx tsx --test lib/navigation/features.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { blockedPageRedirect, blockingFeature } from "@/lib/license/gates";
import { getPublicRuntimeConfig } from "@/lib/runtime-config/server";
import { MANAGER_NAV, SDR_NAV, type NavSection } from "./config";
import { filterNavByFeatures, isHrefOpen } from "./features";

const off = { staffing: false } as const;

function hrefs(sections: NavSection[]): string[] {
    return sections.flatMap((s) => s.items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]));
}

const STAFFING_PAGES = ["/manager/planning", "/manager/rh", "/sdr/planning", "/sdr/calendar", "/manager/dashboard-projet"];

test("stock instance: the very same navigation objects", () => {
    assert.equal(filterNavByFeatures(MANAGER_NAV, {}), MANAGER_NAV);
    assert.equal(filterNavByFeatures(SDR_NAV, { staffing: true, agent: true }), SDR_NAV);
});

test("staffing off: no planning, payroll, calendar or staffing entry is left", () => {
    const all = [...hrefs(filterNavByFeatures(MANAGER_NAV, off)), ...hrefs(filterNavByFeatures(SDR_NAV, off))];
    for (const page of STAFFING_PAGES) assert.ok(!all.includes(page), `${page} still listed`);
    // Their neighbours stay.
    for (const page of ["/manager/utilisateurs", "/manager/sdr-feedback", "/manager/clients", "/sdr/callbacks", "/sdr/meetings"]) {
        assert.ok(all.includes(page), `${page} missing`);
    }
});

test("staffing off: the « RH » hub opens on what is left and reads « Équipe »", () => {
    const gestion = filterNavByFeatures(MANAGER_NAV, off).find((s) => s.title === "Gestion")!;
    const hub = gestion.items.find((i) => i.children?.some((c) => c.href === "/manager/utilisateurs"))!;
    assert.equal(hub.label, "Équipe");
    assert.equal(hub.href, "/manager/utilisateurs");
    assert.deepEqual(hub.children!.map((c) => c.href), ["/manager/utilisateurs", "/manager/sdr-feedback"]);
    // The source is untouched.
    assert.equal(MANAGER_NAV.find((s) => s.title === "Gestion")!.items[0].label, "RH");
});

test("a hub left with no page disappears, and an empty section with it", () => {
    const nav: NavSection[] = [
        { title: "Planning", items: [{ href: "/manager/planning", icon: (() => null) as never, label: "P", children: [{ href: "/manager/planning", icon: (() => null) as never, label: "Planning" }, { href: "/manager/rh", icon: (() => null) as never, label: "Paie" }] }] },
        { title: "Reste", items: [{ href: "/manager/clients", icon: (() => null) as never, label: "Clients" }] },
    ];
    assert.deepEqual(filterNavByFeatures(nav, off).map((s) => s.title), ["Reste"]);
});

test("isHrefOpen ignores the query string and matches whole path segments", () => {
    assert.equal(isHrefOpen("/manager/planning?missionId=m1", off), false);
    assert.equal(isHrefOpen("/manager/planning-other", off), true);
    assert.equal(isHrefOpen("/manager/planning", {}), true, "missing key = enabled");
});

test("the staffing dashboard is gated like the other staffing screens", () => {
    assert.equal(blockedPageRedirect("/manager/dashboard-projet", off), "/manager/clients");
    assert.equal(blockingFeature("/api/manager/dashboard-projet", "GET", off), "staffing");
    assert.equal(blockingFeature("/api/manager/dashboard-projet/export", "GET", off), "staffing");
    assert.equal(blockingFeature("/api/manager/dashboard-projet", "GET", {}), null);
    assert.equal(blockingFeature("/api/manager/dashboard", "GET", off), null);
});

test("the runtime config carries the license features to the browser", () => {
    assert.deepEqual(getPublicRuntimeConfig("https://app.example.test").licenseFeatures, {});
    const features = { staffing: false, agent: true };
    const cfg = getPublicRuntimeConfig("https://app.example.test", features);
    assert.deepEqual(cfg.licenseFeatures, features);
    assert.notEqual(cfg.licenseFeatures, features, "a copy, not the license's own object");
});
