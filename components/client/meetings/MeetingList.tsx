"use client";

// The list of « Rendez-vous »: rows under date headings, each with its own quick
// answers and a menu (button or right click), and the next meeting on its own card.

import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { CalendarClock, CalendarPlus, Eye, MapPin, MessageSquare, Minus, MoreHorizontal, Phone, ThumbsDown, ThumbsUp, UserX, Video, XCircle } from "@/components/icons";
import { Badge, Button, ButtonLink, ContextMenu, IconButton, useContextMenu } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { useBrand } from "@/lib/brand/client";
import {
    absenceBlockedReason, attendLink, companyLabel, downloadIcs, FORMAT_LABEL, isFeedbackOwed, meetingDay, meetingGroup, meetingStatus, meetingTime, meetingWhen, personLabel,
    type ClientMeeting,
} from "@/lib/client-portal/meetings";
import { cn } from "@/lib/utils";
import type { Outcome, PanelMode } from "./MeetingPanel";
import { MeetingStatusBadge } from "./MeetingStatusBadge";

export type OpenMeeting = (id: string, mode?: PanelMode, outcome?: Outcome) => void;

const FORMAT_ICON = { VISIO: Video, PHYSIQUE: MapPin, TELEPHONIQUE: Phone } as const;
const ANSWERS = [
    { outcome: "POSITIVE", label: "Positif", icon: ThumbsUp, hover: "hover:bg-success-soft hover:text-success-ink" },
    { outcome: "NEUTRAL", label: "Neutre", icon: Minus, hover: "" },
    { outcome: "NEGATIVE", label: "Négatif", icon: ThumbsDown, hover: "hover:bg-danger-soft hover:text-danger-ink" },
] as const;

const about = (m: ClientMeeting) => [m.contact?.title, personLabel(m) !== companyLabel(m) ? companyLabel(m) : null].filter(Boolean).join(", ");

export function MeetingList({ meetings, ahead, activeId, onOpen }: { meetings: ClientMeeting[]; ahead: boolean; activeId?: string; onOpen: OpenMeeting }) {
    const brand = useBrand();
    const menu = useContextMenu();
    const target = menu.contextData as ClientMeeting | null;

    const groups = useMemo(() => {
        const out: { label: string; rows: ClientMeeting[] }[] = [];
        for (const m of meetings) {
            const label = meetingGroup(m, ahead);
            const last = out[out.length - 1];
            if (last?.label === label) last.rows.push(m);
            else out.push({ label, rows: [m] });
        }
        return out;
    }, [meetings, ahead]);

    const items = (m: ClientMeeting) => {
        const status = meetingStatus(m);
        const attend = status === "upcoming" ? attendLink(m) : null;
        const icon = "size-4 shrink-0 text-ink-3";
        return [
            { label: "Voir la fiche", icon: <Eye className={icon} aria-hidden />, onClick: () => onOpen(m.id) },
            ...(attend ? [{ label: attend.label, icon: <Video className={icon} aria-hidden />, onClick: () => { if (attend.href.startsWith("tel:")) window.location.href = attend.href; else window.open(attend.href, "_blank", "noopener,noreferrer"); } }] : []),
            ...(status === "upcoming" && m.callbackDate ? [{ label: "Ajouter à mon agenda", icon: <CalendarPlus className={icon} aria-hidden />, onClick: () => downloadIcs(m, brand) }] : []),
            ...(status === "past" ? [{ label: m.meetingFeedback ? "Modifier mon avis" : "Donner mon avis", icon: <MessageSquare className={icon} aria-hidden />, onClick: () => onOpen(m.id, "feedback") }] : []),
            ...((status === "past" || status === "absent") && !absenceBlockedReason(m) ? [{ label: status === "absent" ? "Modifier le signalement" : "Contact absent", icon: <UserX className={icon} aria-hidden />, onClick: () => onOpen(m.id, "absence") }] : []),
            ...(status !== "cancelled" ? [{ label: "Changer la date", icon: <CalendarClock className={icon} aria-hidden />, onClick: () => onOpen(m.id, "reschedule") }] : []),
            ...(status === "upcoming" ? [{ label: "Annuler le rendez-vous", icon: <XCircle className="size-4 shrink-0" aria-hidden />, variant: "danger" as const, divider: true, onClick: () => onOpen(m.id, "cancel") }] : []),
        ];
    };

    return (
        <div className="space-y-5">
            {groups.map((g, i) => (
                // The first groups arrive one after the other, the rest is simply there.
                <section key={`${g.label}-${i}`} aria-label={g.label} className="animate-ds-enter" style={{ animationDelay: `${Math.min(i, 4) * 35}ms` }}>
                    <h2 className="mb-2 flex items-baseline gap-2 px-1 text-[13px] font-semibold text-ink">
                        {g.label}
                        <span className="font-normal tabular-nums text-ink-3">{g.rows.length}</span>
                    </h2>
                    <ul className={cn(BOARD_CARD, "divide-y divide-line-subtle overflow-hidden")}>
                        {g.rows.map((m) => <MeetingRow key={m.id} meeting={m} active={m.id === activeId || m.id === target?.id} onOpen={onOpen} onMenu={(e) => menu.handleContextMenu(e, m)} />)}
                    </ul>
                </section>
            ))}
            {target && <ContextMenu label={`Actions pour ${personLabel(target)}`} items={items(target)} position={menu.position} onClose={menu.close} />}
        </div>
    );
}

function MeetingRow({ meeting: m, active, onOpen, onMenu }: { meeting: ClientMeeting; active: boolean; onOpen: OpenMeeting; onMenu: (e: MouseEvent) => void }) {
    const owed = isFeedbackOwed(m);
    const person = personLabel(m);
    const Format = m.meetingType ? FORMAT_ICON[m.meetingType] : null;
    return (
        <li
            onContextMenu={onMenu}
            // Rows off screen cost nothing to draw.
            className={cn("group relative flex items-center gap-3 px-4 py-3 transition-colors duration-150 [contain-intrinsic-size:auto_64px] [content-visibility:auto] sm:gap-4", active ? "bg-primary-50" : "hover:bg-surface-2")}
        >
            <div className="w-[5.5rem] shrink-0 sm:w-28">
                <p className={cn("text-[13px] font-semibold", meetingStatus(m) === "cancelled" ? "text-ink-3 line-through" : "text-ink")}>{m.callbackDate ? meetingDay(m.callbackDate) : "À confirmer"}</p>
                {m.callbackDate && <p className="text-xs tabular-nums text-ink-3">{meetingTime(m.callbackDate)}</p>}
            </div>
            <div className="min-w-0 flex-1">
                {/* The name opens the sheet; its hit area is the whole row. */}
                <button type="button" onClick={() => onOpen(m.id)} className="block max-w-full truncate text-left text-sm font-medium text-ink outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus">
                    {person}
                </button>
                {about(m) && <p className="truncate text-[13px] text-ink-3">{about(m)}</p>}
                <div className={cn("mt-1 sm:hidden", owed && "hidden")}><MeetingStatusBadge meeting={m} /></div>
            </div>
            {Format && m.meetingType && (
                <p className="hidden w-28 shrink-0 items-center gap-1.5 text-[13px] text-ink-2 md:flex"><Format className="size-4 shrink-0 text-ink-3" aria-hidden />{FORMAT_LABEL[m.meetingType]}</p>
            )}
            {owed ? (
                <div role="group" aria-label={`Votre avis sur le rendez-vous avec ${person}`} className="relative z-10 flex shrink-0 items-center gap-0.5 rounded-[10px] bg-surface-3 p-0.5">
                    <span className="hidden px-2 text-xs font-medium text-ink-2 lg:block">Votre avis</span>
                    {ANSWERS.map((a) => <IconButton key={a.outcome} icon={a.icon} label={a.label} size="sm" className={a.hover} onClick={() => onOpen(m.id, "feedback", a.outcome)} />)}
                </div>
            ) : <div className="hidden shrink-0 sm:block"><MeetingStatusBadge meeting={m} /></div>}
            <IconButton
                icon={MoreHorizontal}
                label={`Actions pour ${person}`}
                size="sm"
                aria-haspopup="menu"
                onClick={onMenu}
                className={cn("relative z-10", owed && "max-sm:hidden")}
            />
        </li>
    );
}

/** The current time, refreshed while the page is open: « Dans 25 min » stays true. */
function useNow(everyMs: number): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), everyMs);
        return () => window.clearInterval(timer);
    }, [everyMs]);
    return now;
}

export function NextMeeting({ meeting: m, onOpen }: { meeting: ClientMeeting; onOpen: OpenMeeting }) {
    const now = useNow(30_000);
    const attend = attendLink(m);
    const soon = Date.parse(m.callbackDate as string) - now.getTime() < 60 * 60_000;
    return (
        <section aria-label="Prochain rendez-vous" className={cn(BOARD_CARD, "flex animate-ds-enter flex-wrap items-center justify-between gap-x-6 gap-y-4 p-5")}>
            <div className="min-w-0 flex-1 basis-72">
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink-3">
                    Prochain rendez-vous
                    {m.meetingType && <Badge>{FORMAT_LABEL[m.meetingType]}</Badge>}
                </p>
                <p className={cn("mt-1 text-xl font-semibold tracking-tight tabular-nums", soon ? "text-accent-soft-ink" : "text-ink")}>{meetingWhen(m.callbackDate as string, now)}</p>
                <p className="mt-0.5 truncate text-sm text-ink-2">{[personLabel(m), about(m)].filter(Boolean).join(", ")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => onOpen(m.id, "reschedule")}>Changer la date</Button>
                <Button variant={attend ? "secondary" : "primary"} size="sm" onClick={() => onOpen(m.id)}>{m.rdvFiche ? "Préparer l'échange" : "Voir la fiche"}</Button>
                {attend && <ButtonLink href={attend.href} size="sm">{attend.label}</ButtonLink>}
            </div>
        </section>
    );
}
