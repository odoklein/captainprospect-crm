"use client";

/**
 * What the Discussion tab shows before the first question: the agency's four
 * entry points, or a client's (or folder's) suggested questions. The message box
 * below belongs to the thread; these only send it a question.
 */

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BarChart3, Receipt, TrendingUp, Users, type LucideIcon } from "@/components/icons";
import type { FolderDetail, FolderMission } from "@/lib/assistant/api-contract";
import { ALL_MISSIONS, starterQuestions } from "@/lib/assistant/client/folder-logic";
import { cn } from "@/lib/utils";
import { BOARD_CARD, BOARD_CARD_HOVER, IconTile } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/shadcn/select";

type Ask = (question: string) => void;

interface AgencyCard {
    icon: LucideIcon;
    tone: "blue" | "lime" | "amber" | "violet";
    title: string;
    hint: string;
    /** The question the card asks… */
    question?: string;
    /** …or the page it opens: Captain AI cannot read invoices. */
    href?: string;
}

const AGENCY_CARDS: AgencyCard[] = [
    {
        icon: BarChart3,
        tone: "blue",
        title: "Performance globale",
        hint: "Appels, RDV, taux de conversion",
        question: "Fais le point sur la performance de l’agence ce mois-ci : appels, RDV et taux de conversion, comparés au mois dernier.",
    },
    {
        icon: Users,
        tone: "lime",
        title: "Suivi des clients",
        hint: "Activité, objectifs, alertes",
        question: "Quels clients demandent mon attention : activité en baisse, retard sur les objectifs, alertes ?",
    },
    { icon: Receipt, tone: "amber", title: "Facturation", hint: "Ouvrir les échéances et les impayés", href: "/manager/billing" },
    {
        icon: TrendingUp,
        tone: "violet",
        title: "Tendances et recommandations",
        hint: "Analyse et plans d’action",
        question: "Quelles tendances ressortent sur les deux derniers mois, et quel plan d’action recommandes-tu ?",
    },
];

export function AgencyStart({ onAsk }: { onAsk: Ask }) {
    return (
        <div className="@container space-y-8 motion-safe:animate-ds-enter">
            <ul className="grid gap-3 @md:grid-cols-2">
                {AGENCY_CARDS.map(({ icon, tone, title, hint, question, href }) => {
                    const Arrow = href ? ArrowUpRight : ArrowRight;
                    const className = cn(BOARD_CARD, BOARD_CARD_HOVER, FOCUS_RING, "group flex size-full items-center gap-3 p-4 text-left");
                    const body = (
                        <>
                            <IconTile icon={icon} tone={tone} />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-ink">{title}</span>
                                <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{hint}</span>
                            </span>
                            <Arrow className="size-4 shrink-0 text-ink-4 transition-colors duration-150 group-hover:text-ink" aria-hidden />
                        </>
                    );
                    return (
                        <li key={title}>
                            {href ? (
                                <Link href={href} className={className}>
                                    {body}
                                </Link>
                            ) : (
                                <button type="button" className={className} onClick={() => onAsk(question as string)}>
                                    {body}
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
            <QuestionChips title="Exemples de questions" questions={starterQuestions("AGENCY", null, 3)} onAsk={onAsk} />
        </div>
    );
}

export function FolderStart({
    detail,
    name,
    mission,
    onMissionChange,
    onAsk,
}: {
    detail: FolderDetail | null;
    name: string;
    mission: string;
    onMissionChange(id: string): void;
    onAsk: Ask;
}) {
    const isClient = detail?.kind === "CLIENT";
    const missions: FolderMission[] = isClient ? detail.missions : [];
    return (
        <div className="mx-auto w-full max-w-xl space-y-6 pt-[6vh] motion-safe:animate-ds-enter">
            <div>
                <h2 className="text-balance text-xl font-semibold tracking-tight text-ink">{isClient ? `Que veux-tu savoir sur ${name} ?` : `Que veux-tu faire dans « ${name} » ?`}</h2>
                <p className="mt-1 text-pretty text-sm leading-relaxed text-ink-3">
                    {isClient ? "Captain AI s’appuie sur la mémoire de la mission, les documents et l’activité du client." : "Captain AI s’appuie sur les documents et la mémoire du dossier."}
                </p>
            </div>
            <QuestionChips title="Questions suggérées" questions={starterQuestions(detail?.kind ?? "GENERAL", detail?.starterQuestions)} onAsk={onAsk} />
            {missions.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="draft-mission" className="text-[13px] font-medium text-ink-2">
                        Mission concernée
                    </label>
                    <Select value={mission} onValueChange={onMissionChange}>
                        <SelectTrigger id="draft-mission" size="sm" className="min-w-0 max-w-full sm:w-64">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_MISSIONS}>Toutes les missions</SelectItem>
                            {missions.map((m) => (
                                <SelectItem key={m.id} value={m.id}>
                                    {m.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
        </div>
    );
}

function QuestionChips({ title, questions, onAsk }: { title: ReactNode; questions: string[]; onAsk: Ask }) {
    return (
        <section aria-labelledby="questions-title">
            <h3 id="questions-title" className="mb-2.5 text-[13px] font-medium text-ink-3">
                {title}
            </h3>
            <ul className="flex flex-wrap gap-2">
                {questions.map((q) => (
                    <li key={q} className="max-w-full">
                        <button
                            type="button"
                            onClick={() => onAsk(q)}
                            className={cn(
                                "min-h-9 rounded-[18px] border border-line bg-surface px-3.5 py-2 text-left text-[13px] leading-snug text-ink-2",
                                "transition-[border-color,background-color,color] duration-150 ease-snappy hover:border-line-strong hover:bg-surface-2 hover:text-ink",
                                FOCUS_RING,
                            )}
                        >
                            {q}
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}
