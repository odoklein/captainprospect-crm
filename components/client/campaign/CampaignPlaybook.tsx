"use client";

// « Ce que l'équipe dit en votre nom »: the target, the pitch and the call script of a mission.

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Check, ChevronDown, Copy } from "@/components/icons";
import { Badge, Button, EmptyState, Select, Skeleton } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { parseStrategySections } from "@/components/strategy/StrategyArtifactViewer";
import type { ClientStrategy } from "@/lib/client-portal/playbook";
import { cn } from "@/lib/utils";

const TEXT = "max-w-[70ch] whitespace-pre-wrap text-sm leading-relaxed text-ink-2";

async function fetchPlaybook(missionId: string, signal: AbortSignal): Promise<ClientStrategy[]> {
    const res = await fetch(`/api/client/missions/${encodeURIComponent(missionId)}/playbook`, { signal, cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Discours indisponible");
    return json.data.strategies;
}

export function CampaignPlaybook({ missionId }: { missionId: string }) {
    const query = useQuery({ queryKey: ["client", "playbook", missionId], queryFn: ({ signal }) => fetchPlaybook(missionId, signal), retry: 1 });
    return (
        <section aria-label="Ce que l'équipe dit en votre nom" className={cn(BOARD_CARD, "p-5")}>
            {query.isPending ? (
                <div aria-busy="true" aria-label="Chargement du discours de l'équipe" className="space-y-3">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-20 w-full" />
                </div>
            ) : query.isError ? (
                <EmptyState variant="inline" icon={BookOpen} title="Le discours de l'équipe n'a pas pu être chargé" action={<Button variant="secondary" size="sm" onClick={() => void query.refetch()}>Réessayer</Button>} />
            ) : (
                <PlaybookView strategies={query.data} />
            )}
        </section>
    );
}

export function PlaybookView({ strategies }: { strategies: ClientStrategy[] }) {
    const [pickedId, setPickedId] = useState<string | null>(null);
    const strategy: ClientStrategy | undefined = strategies.find((s) => s.id === pickedId) ?? strategies[0];
    const filled = !!strategy && [strategy.icp, strategy.pitch, strategy.script, strategy.additional].some((t) => t?.trim());
    const pitch = strategy ? parseStrategySections(strategy.pitch, "pitch") : [];
    const script = strategy ? parseStrategySections(strategy.script ?? "", "script") : [];

    return (
        <>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-ink">Ce que l&apos;équipe dit en votre nom</h2>
                    <p className="mt-0.5 text-[13px] text-ink-3">Qui elle appelle, votre pitch et le script d&apos;appel.</p>
                </div>
                {strategies.length > 1 && (
                    <Select className="w-full sm:w-60" value={strategy?.id} onChange={setPickedId} options={strategies.map((s) => ({ value: s.id, label: s.name }))} />
                )}
            </div>

            {!strategy || !filled ? (
                <EmptyState variant="inline" icon={BookOpen} title="L'équipe prépare votre discours" description="La cible, le pitch et le script s'afficheront ici dès qu'ils seront prêts." />
            ) : (
                <div key={strategy.id} className="mt-5 animate-ds-enter space-y-6">
                    {(strategy.icp.trim() || strategy.lists.length > 0) && (
                        <Block title="Votre cible">
                            {strategy.icp.trim() && <p className={TEXT}>{strategy.icp.trim()}</p>}
                            {strategy.lists.length > 0 && (
                                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Listes appelées">
                                    {strategy.lists.map((l) => <li key={l.id}><Badge>{l.name} : {l.companies.toLocaleString("fr-FR")} {l.companies > 1 ? "entreprises" : "entreprise"}</Badge></li>)}
                                </ul>
                            )}
                        </Block>
                    )}
                    {pitch.length > 0 && (
                        <Block title="Votre pitch" copy={strategy.pitch}>
                            <div className="space-y-3.5">
                                {pitch.map((s) => (
                                    <div key={s.id}>
                                        {pitch.length > 1 && <h4 className="text-[13px] font-semibold text-ink">{s.title}</h4>}
                                        <p className={TEXT}>{s.content}</p>
                                    </div>
                                ))}
                            </div>
                        </Block>
                    )}
                    {(script.length > 0 || strategy.additional.trim()) && (
                        <Block title="Le script d'appel">
                            <div className="divide-y divide-line-subtle overflow-hidden rounded-[10px] border border-line-subtle">
                                {script.map((s) => <Fold key={s.id} title={s.title.replace(/^\d+\.\s*/, "")} text={s.content} />)}
                                {strategy.additional.trim() && <Fold title="Script complémentaire" text={strategy.additional.trim()} />}
                            </div>
                        </Block>
                    )}
                </div>
            )}
        </>
    );
}

function Block({ title, copy, children }: { title: string; copy?: string; children: ReactNode }) {
    return (
        <section>
            <div className="mb-1.5 flex min-h-7 items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-ink">{title}</h3>
                {copy && <CopyButton text={copy} />}
            </div>
            {children}
        </section>
    );
}

function Fold({ title, text }: { title: string; text: string }) {
    return (
        <details className="group">
            <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                {title}
                <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180" aria-hidden />
            </summary>
            <div className="animate-ds-enter px-4 pb-4 pt-1">
                <p className={TEXT}>{text}</p>
                <div className="-ml-2.5 mt-2"><CopyButton text={text} /></div>
            </div>
        </details>
    );
}

function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch { /* clipboard refused: the text stays selectable */ }
    };
    return (
        <Button variant="ghost" size="xs" onClick={copy} leftIcon={copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}>
            <span aria-live="polite">{copied ? "Copié" : "Copier"}</span>
        </Button>
    );
}
