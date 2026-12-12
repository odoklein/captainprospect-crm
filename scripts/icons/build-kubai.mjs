#!/usr/bin/env node
/**
 * Builds components/icons (index.tsx and one file per icon in set/) from the Kubai Line set
 * (@iconify-json/kubai-line, MIT). One file per icon lets a page download only the icons it
 * shows: next.config.ts (modularizeImports) points every import at its own file.
 *
 * Every icon the app imports (from "@/components/icons", or still from "lucide-react")
 * is exported under its Lucide name, so call sites never change. Resolution order:
 *   1. MAP below (hand-picked substitutes, and the "one icon per idea" choices)
 *   2. the Lucide name in kebab case (CalendarClock -> calendar-clock)
 *   3. the same without a trailing number (Building2 -> building)
 * The script stops if a name cannot be resolved: add it to MAP and run it again.
 *
 *   node scripts/icons/build-kubai.mjs
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = join(ROOT, "components/icons/index.tsx");
const SET = join(ROOT, "components/icons/set");
const require = createRequire(import.meta.url);
const KUBAI = require("@iconify-json/kubai-line/icons.json").icons;

/** Lucide name -> Kubai name (or a key of CUSTOM). */
const MAP = {
    // One edit icon
    Edit: "pencil", Edit2: "pencil", Edit3: "pencil", PenLine: "pencil", PenSquare: "pencil",
    SquarePen: "pencil", Pencil: "pencil",
    // One success icon
    CheckCircle: "circle-check", CheckCircle2: "circle-check", CircleCheck: "circle-check",
    // One warning icon
    AlertTriangle: "triangle-alert", TriangleAlert: "triangle-alert",
    // One error icon (octagon is kept for "critical / blocked")
    AlertCircle: "circle-alert", CircleAlert: "circle-alert",
    AlertOctagon: "octagon-alert", OctagonAlert: "octagon-alert",
    // Failure / closed
    XCircle: "circle-x", CircleX: "circle-x",
    // One help icon
    HelpCircle: "circle-help", CircleHelp: "circle-help",
    // Spinner (callers already pass animate-spin)
    Loader2: "loader-circle",
    // Charts
    BarChart2: "chart-bar", BarChart3: "chart-bar", PieChart: "chart-pie", FileBarChart2: "file-chart",
    // Refresh and swap
    RefreshCw: "rotate-cw", ArrowRightLeft: "arrow-left-right",
    // Sorting (direction kept with plain arrows)
    ArrowDownAZ: "arrow-down-a-z", SortAsc: "arrow-up", ArrowUpNarrowWide: "arrow-up",
    SortDesc: "arrow-down", ArrowDownWideNarrow: "arrow-down",
    // Circled controls
    CirclePlay: "play-circle", PauseCircle: "circle-pause", PlusCircle: "circle-plus", MinusCircle: "circle-minus",
    // Everything else without a same-named Kubai icon
    ArchiveRestore: "archive",
    BadgeCheck: "badge-verified",
    BrainCircuit: "brain",
    Brush: "paintbrush",
    Captions: "closed-caption",
    CheckSquare: "checkbox",
    CloudOff: "wifi-off",
    Combine: "merge",
    DollarSign: "currency-dollar",
    Euro: "currency-euro",
    Ellipsis: "more-horizontal",
    FilterX: "filter",
    ListFilter: "filter",
    Grid3x3: "grid-3x3",
    IdCard: "id-badge",
    LifeBuoy: "lifebuoy",
    Link2Off: "unlink",
    Milestone: "signpost",
    MousePointer: "cursor",
    PackageOpen: "package",
    PanelLeft: "panel-left-open",
    PanelsLeftRight: "columns-2",
    PowerOff: "power",
    ScrollText: "scroll",
    ShieldQuestion: "shield-question-mark",
    SlidersHorizontal: "sliders",
    SmilePlus: "smile",
    ToggleRight: "toggle",
    Unlock: "lock-open",
    UploadCloud: "cloud-upload",
    UserCircle2: "user-round",
    // Brand mark: Kubai has none, drawn in the same 2 px outline style
    Linkedin: "custom:linkedin",
};

const CUSTOM = {
    linkedin:
        '<rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor"/>' +
        '<path d="M8 11V16.5" stroke="currentColor"/>' +
        '<path d="M8 7.75V7.76" stroke="currentColor"/>' +
        '<path d="M12 16.5V11M12 13.75C12 12.231 13.231 11 14.75 11C16.269 11 17 12.231 17 13.75V16.5" stroke="currentColor"/>',
};

const SCAN_DIRS = ["app", "components", "lib", "hooks"];
const SCAN_FILES = ["docs/archive/prototypes/unified-dashboard-page.tsx"];
const IMPORT_RE = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](?:lucide-react|@\/components\/icons)["']/g;
const NOT_ICONS = new Set(["LucideIcon", "LucideProps", "IconType", "IconProps", "createIcon", "createLucideIcon"]);

function scan(file, names) {
    if (file.startsWith(join(ROOT, "components", "icons"))) return;
    if (file.endsWith(join("components", "ui", "AiMark.tsx"))) return;
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(IMPORT_RE)) {
        for (let n of m[1].split(",")) {
            n = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
            if (n && !NOT_ICONS.has(n)) names.add(n);
        }
    }
}

function walk(dir, names) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        const p = join(dir, entry.name);
        if (entry.isDirectory()) walk(p, names);
        else if (/\.(tsx?|mts)$/.test(entry.name)) scan(p, names);
    }
}

const kebab = (name) =>
    name
        .replace(/Icon$/, "")
        .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replace(/([A-Za-z])([0-9])/g, "$1-$2")
        .toLowerCase();

function resolve(name) {
    if (MAP[name]) return MAP[name];
    const k = kebab(name);
    if (KUBAI[k]) return k;
    const bare = k.replace(/-[0-9]+$/, "");
    if (KUBAI[bare]) return bare;
    return null;
}

/** Inner elements inherit stroke width and fill from the root, like Lucide. Masks stay untouched. */
function normalise(body) {
    const parts = body.split(/(<mask[\s\S]*?<\/mask>)/);
    const out = parts
        .map((part) => (part.startsWith("<mask") ? part : part.replace(/ stroke-width="2"/g, "").replace(/ fill="none"/g, "")))
        .join("");
    // Per-instance ids for masks/clip paths (replaced at render time).
    const ids = [...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    let tokenised = out;
    ids.forEach((id, i) => {
        tokenised = tokenised.split(`"${id}"`).join(`"{ID${i}}"`).split(`#${id})`).join(`#{ID${i}})`).split(`"#${id}"`).join(`"#{ID${i}}"`);
    });
    return tokenised;
}

const names = new Set();
for (const d of SCAN_DIRS) walk(join(ROOT, d), names);
for (const f of SCAN_FILES) scan(join(ROOT, f), names);

const missing = [];
const icons = [];
for (const name of [...names].sort()) {
    const slug = resolve(name);
    if (!slug) {
        missing.push(name);
        continue;
    }
    let body;
    if (slug.startsWith("custom:")) body = CUSTOM[slug.slice(7)];
    else if (KUBAI[slug]) body = normalise(KUBAI[slug].body);
    if (!body) {
        missing.push(`${name} -> ${slug}`);
        continue;
    }
    const cleanSlug = slug.replace(/^custom:/, "");
    icons.push([name, `export const ${name} = /*#__PURE__*/ createIcon(${JSON.stringify(name)}, ${JSON.stringify(cleanSlug)}, ${JSON.stringify(body)});`]);
}

if (missing.length) {
    console.error(`No Kubai icon for: ${missing.join(", ")}\nAdd them to MAP in ${relative(ROOT, fileURLToPath(import.meta.url))}.`);
    process.exit(1);
}

const header = `// Generated by scripts/icons/build-kubai.mjs from @iconify-json/kubai-line (MIT). Do not edit by hand:
// import the icon you need from "@/components/icons", then run \`node scripts/icons/build-kubai.mjs\`.

export { createIcon } from "./createIcon";
export type { IconProps, IconType, LucideIcon, LucideProps } from "./createIcon";

`;
writeFileSync(OUT, header + icons.map(([name]) => `export { ${name} } from "./set/${name}";`).join("\n") + "\n");

rmSync(SET, { recursive: true, force: true });
mkdirSync(SET, { recursive: true });
const note = "// Generated by scripts/icons/build-kubai.mjs. Do not edit by hand.\n";
for (const [name, code] of icons) {
    writeFileSync(join(SET, `${name}.tsx`), `${note}import { createIcon } from "../createIcon";\n\n${code}\n`);
}
// The factory is imported from the same place as the icons.
writeFileSync(join(SET, "createIcon.ts"), `${note}export { createIcon } from "../createIcon";\n`);
console.log(`components/icons: ${icons.length} icons`);
