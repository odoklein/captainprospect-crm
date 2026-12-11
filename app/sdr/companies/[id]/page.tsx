"use client";

// ============================================
// FICHE SOCIÉTÉ (SDR) — the company, its contacts and what was done lately.
// Calling goes through the calling screen (softphone, logging).
// ============================================

import { useCallback, useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { Button, LoadError } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { ArrowLeft, Building2, ChevronRight, Globe, PhoneCall, User } from "@/components/icons";
import { requestOpenProspect } from "@/lib/search/open-prospect";
import { statusLabel } from "@/lib/statuses/catalog";
import { cn } from "@/lib/utils";

interface ContactInCompany {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    title: string | null;
}

interface CompanyDetail {
    id: string;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    phone: string | null;
    size: string | null;
    contacts: ContactInCompany[];
    list?: {
        id: string;
        name: string;
        mission: { id: string; name: string; client: { id: string; name: string } };
    } | null;
    _count: { contacts: number; opportunities: number };
}

interface RecentAction {
    id: string;
    result: string | null;
    note: string | null;
    createdAt: string;
    sdr: { id: string; name: string } | null;
    contact: { firstName: string | null; lastName: string | null } | null;
}

const CARD = "rounded-card border border-transparent bg-surface shadow-edge";
const HISTORY_SIZE = 5;

function formatWhen(iso: string): string {
    return new Date(iso).toLocaleString("fr-FR", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Paris",
    });
}

function plural(n: number, one: string, many: string): string {
    return `${n} ${n > 1 ? many : one}`;
}

export default function SDRCompanyFichePage() {
    const router = useRouter();
    const params = useParams();
    const id = params?.id as string;
    const [company, setCompany] = useState<CompanyDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<"notfound" | "failed" | null>(null);
    const [actions, setActions] = useState<RecentAction[] | null>(null);
    const [actionsFailed, setActionsFailed] = useState(false);

    // Back to the previous screen; the calling screen when the fiche was opened directly.
    const goBack = useCallback(() => {
        if (window.history.length > 1) router.back();
        else router.push("/sdr/action");
    }, [router]);

    const load = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/companies/${id}`);
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) setCompany(json.data);
            else setError(res.status === 404 ? "notfound" : "failed");
        } catch {
            setError("failed");
        } finally {
            setLoading(false);
        }
    }, [id]);

    const loadActions = useCallback(async () => {
        if (!id) return;
        setActionsFailed(false);
        try {
            const res = await fetch(`/api/actions?companyId=${encodeURIComponent(id)}&limit=${HISTORY_SIZE}`);
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error("actions");
            setActions(json.data as RecentAction[]);
        } catch {
            setActionsFailed(true);
        }
    }, [id]);

    useEffect(() => {
        void load();
        void loadActions();
    }, [load, loadActions]);

    const backButton = (
        <Button variant="ghost" size="sm" onClick={goBack} className="active:scale-[0.96]">
            <ArrowLeft className="size-4" absoluteStrokeWidth aria-hidden />
            Retour
        </Button>
    );

    if (loading) {
        return (
            <div className="mx-auto w-full max-w-2xl space-y-4" role="status" aria-label="Chargement de la société">
                <div className={cn(CARD, "h-[200px] animate-pulse motion-reduce:animate-none")} />
                <div className={cn(CARD, "h-[180px] animate-pulse motion-reduce:animate-none")} />
            </div>
        );
    }

    if (error || !company) {
        return (
            <div className="mx-auto w-full max-w-2xl space-y-4">
                {backButton}
                {error === "notfound" ? (
                    <div className={cn(CARD, "px-6 py-12 text-center")} role="alert">
                        <p className="text-[14px] font-semibold text-ink">Cette société n&apos;existe plus</p>
                        <p className="mt-1 text-[13px] text-ink-3">Elle a peut-être été supprimée ou fusionnée. Revenez au poste d&apos;appel pour continuer.</p>
                        <Button variant="secondary" className="mt-4" onClick={() => router.push("/sdr/action")}>
                            Aller au poste d&apos;appel
                        </Button>
                    </div>
                ) : (
                    <LoadError what="cette société" onRetry={() => void load()} retrying={loading} />
                )}
            </div>
        );
    }

    const mission = company.list?.mission ?? null;

    const openOnCallScreen = () => {
        const list = company.list;
        if (!list) return;
        requestOpenProspect({
            contactId: null,
            companyId: company.id,
            name: company.name,
            firstName: null,
            lastName: null,
            companyName: company.name,
            title: null,
            phone: company.phone,
            email: null,
            linkedin: null,
            company: {
                id: company.id,
                name: company.name,
                industry: company.industry,
                website: company.website,
                country: company.country,
                phone: company.phone,
            },
            listId: list.id,
            listName: list.name,
            missionId: list.mission.id,
            missionName: list.mission.name,
            matchedOn: "name",
        });
        router.push("/sdr/action");
    };

    return (
        <div className="mx-auto w-full max-w-2xl space-y-4 pb-10">
            {backButton}

            <section className={cn(CARD, "p-6")} aria-labelledby="company-name">
                <div className="flex flex-wrap items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-panel bg-surface-2 text-ink-3" aria-hidden>
                        <Building2 className="size-6" absoluteStrokeWidth />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h1 id="company-name" className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">
                            {company.name}
                        </h1>
                        {company.industry && <p className="mt-0.5 text-[14px] text-ink-2">{company.industry}</p>}
                        {mission && (
                            <p className="mt-1 text-[13px] text-ink-3">
                                {mission.client.name}, mission {mission.name}
                            </p>
                        )}
                    </div>
                    <Button
                        variant="primary"
                        onClick={openOnCallScreen}
                        disabled={!company.list}
                        title={company.list ? undefined : "Cette société n'est rattachée à aucune liste d'appel"}
                        className="active:scale-[0.96]"
                    >
                        <PhoneCall className="size-4" absoluteStrokeWidth aria-hidden />
                        Ouvrir sur le poste d&apos;appel
                    </Button>
                </div>

                <dl className="mt-5 grid gap-3 border-t border-line-subtle pt-5 text-[14px] sm:grid-cols-2">
                    {company.website && (
                        <div className="flex items-center gap-3 sm:col-span-2">
                            <dt className="flex items-center text-ink-3">
                                <Globe className="size-4" absoluteStrokeWidth aria-hidden />
                                <span className="sr-only">Site web</span>
                            </dt>
                            <dd className="min-w-0 truncate">
                                <a
                                    href={company.website.startsWith("http") ? company.website : `https://${company.website}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn("rounded-[6px] text-ink hover:underline underline-offset-2", FOCUS_RING)}
                                >
                                    {company.website}
                                </a>
                            </dd>
                        </div>
                    )}
                    {company.phone && (
                        <div className="flex gap-2">
                            <dt className="text-ink-3">Standard</dt>
                            <dd className="tabular-nums text-ink">{company.phone}</dd>
                        </div>
                    )}
                    {company.country && (
                        <div className="flex gap-2">
                            <dt className="text-ink-3">Pays</dt>
                            <dd className="text-ink">{company.country}</dd>
                        </div>
                    )}
                    {company.size && (
                        <div className="flex gap-2">
                            <dt className="text-ink-3">Effectif</dt>
                            <dd className="text-ink">{company.size}</dd>
                        </div>
                    )}
                    <div className="flex gap-2">
                        <dt className="text-ink-3">Opportunités</dt>
                        <dd className="tabular-nums text-ink">{company._count.opportunities}</dd>
                    </div>
                </dl>
            </section>

            <section className={cn(CARD, "p-6")} aria-labelledby="company-contacts">
                <h2 id="company-contacts" className="flex items-baseline gap-2 text-[16px] font-semibold text-ink">
                    Contacts
                    <span className="text-[13px] font-normal text-ink-3 tabular-nums">{plural(company._count.contacts, "contact", "contacts")}</span>
                </h2>
                {company.contacts && company.contacts.length > 0 ? (
                    <ul className="mt-3 space-y-1">
                        {company.contacts.map((contact) => {
                            const fullName = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Sans nom";
                            return (
                                <li key={contact.id}>
                                    <Link
                                        href={`/sdr/contacts/${contact.id}`}
                                        className={cn("flex items-center gap-3 rounded-control p-3 transition-colors hover:bg-surface-2", FOCUS_RING)}
                                    >
                                        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-2 text-ink-3" aria-hidden>
                                            <User className="size-4" absoluteStrokeWidth />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-[14px] font-medium text-ink">{fullName}</span>
                                            {contact.title && <span className="block truncate text-[13px] text-ink-3">{contact.title}</span>}
                                        </span>
                                        <ChevronRight className="size-4 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className="mt-3 text-[13px] text-ink-3">Aucun contact pour cette société. Ajoutez-en un depuis le poste d&apos;appel.</p>
                )}
            </section>

            <section className={cn(CARD, "p-6")} aria-labelledby="company-history">
                <h2 id="company-history" className="text-[16px] font-semibold text-ink">
                    Dernières actions
                </h2>
                {actionsFailed ? (
                    <LoadError what="l'historique de cette société" variant="inline" onRetry={() => void loadActions()} />
                ) : actions === null ? (
                    <div className="mt-4 h-24 animate-pulse rounded-panel bg-surface-2 motion-reduce:animate-none" aria-hidden />
                ) : actions.length === 0 ? (
                    <p className="mt-4 text-[13px] text-ink-3">Aucune action pour l&apos;instant. Ouvrez-la sur le poste d&apos;appel pour la joindre.</p>
                ) : (
                    <ol className="mt-4 space-y-2">
                        {actions.map((a) => {
                            const who = a.contact ? [a.contact.firstName, a.contact.lastName].filter(Boolean).join(" ") : "";
                            return (
                                <li key={a.id} className="rounded-panel bg-surface-2 px-4 py-3">
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                        <span className="text-[14px] font-medium text-ink">
                                            {a.result ? statusLabel(a.result) : "Sans résultat"}
                                            {who && <span className="font-normal text-ink-3">, avec {who}</span>}
                                        </span>
                                        <time dateTime={a.createdAt} className="text-[12px] text-ink-3 tabular-nums">
                                            {formatWhen(a.createdAt)}
                                        </time>
                                    </div>
                                    {a.note && <p className="mt-1 whitespace-pre-line text-[13px] text-ink-2">{a.note}</p>}
                                    {a.sdr && <p className="mt-1 text-[12px] text-ink-3">Par {a.sdr.name}</p>}
                                </li>
                            );
                        })}
                    </ol>
                )}
            </section>
        </div>
    );
}
