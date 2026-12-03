import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// ============================================
// Renders a mission brief written as plain text, with the little formatting a
// manager types naturally:
//   # Titre / ## Sous-titre      → headings
//   - point / * point / • point  → bullets
//   1. étape                     → numbered steps
//   **gras**                     → bold
//   blank line                   → new paragraph
// Rendered as React elements (never as HTML), so a brief can't inject markup.
// ============================================

type Block =
    | { kind: "h1"; text: string }
    | { kind: "h2"; text: string }
    | { kind: "p"; text: string }
    | { kind: "ul"; items: string[] }
    | { kind: "ol"; items: string[] };

export function parseBrief(text: string): Block[] {
    const blocks: Block[] = [];
    let para: string[] = [];
    const flush = () => {
        if (para.length) blocks.push({ kind: "p", text: para.join("\n") });
        para = [];
    };
    for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
        const line = raw.trimEnd();
        const trimmed = line.trim();
        if (!trimmed) {
            flush();
            continue;
        }
        const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
        if (heading) {
            flush();
            blocks.push(heading[1].length === 1 ? { kind: "h1", text: heading[2] } : { kind: "h2", text: heading[2] });
            continue;
        }
        const bullet = /^[-*•]\s+(.*)$/.exec(trimmed);
        const numbered = /^\d+[.)]\s+(.*)$/.exec(trimmed);
        if (bullet || numbered) {
            flush();
            const kind: "ul" | "ol" = bullet ? "ul" : "ol";
            const item = (bullet ?? numbered)![1];
            const last = blocks[blocks.length - 1];
            if (last && (last.kind === "ul" || last.kind === "ol") && last.kind === kind) last.items.push(item);
            else blocks.push({ kind, items: [item] });
            continue;
        }
        para.push(trimmed);
    }
    flush();
    return blocks;
}

function inline(text: string): ReactNode {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
            <strong key={i} className="font-semibold text-ink">
                {part.slice(2, -2)}
            </strong>
        ) : (
            <Fragment key={i}>{part}</Fragment>
        ),
    );
}

export function BriefText({ text, className }: { text: string; className?: string }) {
    const blocks = parseBrief(text);
    return (
        <div className={cn("space-y-3 text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]", className)}>
            {blocks.map((b, i) => {
                if (b.kind === "h1") {
                    return (
                        <h3 key={i} className={cn("text-[15px] font-semibold text-ink", i > 0 && "pt-3")}>
                            {inline(b.text)}
                        </h3>
                    );
                }
                if (b.kind === "h2") {
                    return (
                        <h4 key={i} className={cn("text-[13px] font-semibold uppercase tracking-wide text-ink-3", i > 0 && "pt-2")}>
                            {inline(b.text)}
                        </h4>
                    );
                }
                if (b.kind === "ul" || b.kind === "ol") {
                    const List = b.kind === "ul" ? "ul" : "ol";
                    return (
                        <List key={i} className={cn("space-y-1.5 pl-5", b.kind === "ul" ? "list-disc marker:text-ink-4" : "list-decimal marker:text-ink-3 marker:tabular-nums")}>
                            {b.items.map((item, j) => (
                                <li key={j} className="pl-1">
                                    {inline(item)}
                                </li>
                            ))}
                        </List>
                    );
                }
                return (
                    <p key={i} className="whitespace-pre-line">
                        {inline(b.text)}
                    </p>
                );
            })}
        </div>
    );
}

/** « 3 déc. à 14:05 · par Marie » */
export function briefUpdatedLabel(updatedAt: string | null, by: { name: string | null } | null): string | null {
    if (!updatedAt) return null;
    const d = new Date(updatedAt);
    const sameDay = d.toDateString() === new Date().toDateString();
    const when = sameDay
        ? `aujourd'hui à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
        : `le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
    return `Mis à jour ${when}${by?.name ? ` par ${by.name}` : ""}`;
}

export interface MissionBriefPayload {
    missionId: string;
    missionName: string;
    brief: string;
    updatedAt: string | null;
    updatedBy: { id: string; name: string | null } | null;
}

export const missionBriefKey = (missionId: string | null | undefined) => ["mission-sdr-brief", missionId ?? null] as const;
