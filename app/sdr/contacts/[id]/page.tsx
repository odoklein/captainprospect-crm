"use client";

// ============================================
// FICHE CONTACT (SDR) — who the person is, how to reach them, and what was
// done with them lately. Calling goes through the calling screen (softphone,
// logging), never a bare tel: link.
// ============================================

import { useCallback, useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { Button, LoadError } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { ArrowLeft, Building2, ChevronRight, Linkedin, Mail, Phone, PhoneCall, User } from "@/components/icons";
import { requestOpenProspect } from "@/lib/search/open-prospect";
import { statusLabel } from "@/lib/statuses/catalog";
import { cn } from "@/lib/utils";

interface ContactDetail {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    title: string | null;
    linkedin: string | null;
    company: {
        id: string;
        name: string;
        industry: string | null;
        phone: string | null;
        list?: {
            id: string;
            name: string;
            mission: { id: string; name: string; client: { id: string; name: string } };
        } | null;
    };
    _count: { actions: number; opportunities: number };
}

interface RecentAction {
    id: string;
    result: string | null;
    note: string | null;
    createdAt: string;
    sdr: { id: string; name: string } | null;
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

/** Back to the previous screen; the calling screen when the fiche was opened directly. */
function useGoBack() {
    const router = useRouter();
    return useCallback(() => {
        if (window.history.length > 1) router.back();
        else router.push("/sdr/action");
    }, [router]);
}

export default function SDRContactFichePage() {
    const router = useRouter();
    const goBack = useGoBack();
    const params = useParams();
    const id = params?.id as string;
    const [contact, setContact] = useState<ContactDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<"notfound" | "failed" | null>(null);
    const [actions, setActions] = useState<RecentAction[] | null>(null);
    const [actionsFailed, setActionsFailed] = useState(false);

    const load = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/contacts/${id}`);
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) setContact(json.data);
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
            const res = await fetch(`/api/actions?contactId=${encodeURIComponent(id)}&limit=${HISTORY_SIZE}`);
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
            <div className="mx-auto w-full max-w-2xl space-y-4" role="status" aria-label="Chargement du contact">
                <div className={cn(CARD, "h-[220px] animate-pulse motion-reduce:animate-none")} />
                <div className={cn(CARD, "h-[160px] animate-pulse motion-reduce:animate-none")} />
            </div>
        );
    }

    if (error || !contact) {
        return (
            <div className="mx-auto w-full max-w-2xl space-y-4">
                {backButton}
                {error === "notfound" ? (
                    <div className={cn(CARD, "px-6 py-12 text-center")} role="alert">
                        <p className="text-[14px] font-semibold text-ink">Ce contact n&apos;existe plus</p>
                        <p className="mt-1 text-[13px] text-ink-3">Il a peut-être été supprimé ou fusionné. Revenez au poste d&apos;appel pour continuer.</p>
                        <Button variant="secondary" className="mt-4" onClick={() => router.push("/sdr/action")}>
                            Aller au poste d&apos;appel
                        </Button>
                    </div>
                ) : (
                    <LoadError what="ce contact" onRetry={() => void load()} retrying={loading} />
                )}
            </div>
        );
    }

    const fullName = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Sans nom";
    const mission = contact.company.list?.mission ?? null;

    const openOnCallScreen = () => {
        const list = contact.company.list;
        if (!list) return;
        requestOpenProspect({
            contactId: contact.id,
            companyId: contact.company.id,
            name: fullName,
            firstName: contact.firstName,
            lastName: contact.lastName,
            companyName: contact.company.name,
            title: contact.title,
            phone: contact.phone,
            email: contact.email,
            linkedin: contact.linkedin,
            company: {
                id: contact.company.id,
                name: contact.company.name,
                industry: contact.company.industry,
                website: null,
                country: null,
                phone: contact.company.phone,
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

            <section className={cn(CARD, "p-6")} aria-labelledby="contact-name">
                <div className="flex flex-wrap items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-panel bg-surface-2 text-ink-3" aria-hidden>
                        <User className="size-6" absoluteStrokeWidth />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h1 id="contact-name" className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">
                            {fullName}
                        </h1>
                        {contact.title && <p className="mt-0.5 text-[14px] text-ink-2">{contact.title}</p>}
                        {mission && (
                            <p className="mt-1 text-[13px] text-ink-3">
                                {mission.client.name}, mission {mission.name}
                            </p>
                        )}
                    </div>
                    <Button
                        variant="primary"
                        onClick={openOnCallScreen}
                        disabled={!contact.company.list}
                        title={contact.company.list ? undefined : "Ce contact n'est rattaché à aucune liste d'appel"}
                        className="active:scale-[0.96]"
                    >
                        <PhoneCall className="size-4" absoluteStrokeWidth aria-hidden />
                        Ouvrir sur le poste d&apos;appel
                    </Button>
                </div>

                <dl className="mt-5 space-y-3 border-t border-line-subtle pt-5 text-[14px]">
                    <div className="flex items-center gap-3">
                        <dt className="flex items-center text-ink-3">
                            <Building2 className="size-4" absoluteStrokeWidth aria-hidden />
                            <span className="sr-only">Société</span>
                        </dt>
                        <dd className="min-w-0">
                            <Link
                                href={`/sdr/companies/${contact.company.id}`}
                                className={cn("inline-flex items-center gap-1 rounded-[6px] font-medium text-link underline-offset-2 hover:underline", FOCUS_RING)}
                            >
                                Société {contact.company.name}
                                <ChevronRight className="size-4" absoluteStrokeWidth aria-hidden />
                            </Link>
                        </dd>
                    </div>
                    {contact.phone && (
                        <div className="flex items-center gap-3">
                            <dt className="flex items-center text-ink-3">
                                <Phone className="size-4" absoluteStrokeWidth aria-hidden />
                                <span className="sr-only">Téléphone</span>
                            </dt>
                            <dd className="tabular-nums text-ink">{contact.phone}</dd>
                        </div>
                    )}
                    {contact.email && (
                        <div className="flex items-center gap-3">
                            <dt className="flex items-center text-ink-3">
                                <Mail className="size-4" absoluteStrokeWidth aria-hidden />
                                <span className="sr-only">E-mail</span>
                            </dt>
                            <dd className="min-w-0 truncate">
                                <a href={`mailto:${contact.email}`} className={cn("rounded-[6px] text-ink hover:underline underline-offset-2", FOCUS_RING)}>
                                    {contact.email}
                                </a>
                            </dd>
                        </div>
                    )}
                    {contact.linkedin && (
                        <div className="flex items-center gap-3">
                            <dt className="flex items-center text-ink-3">
                                <Linkedin className="size-4" absoluteStrokeWidth aria-hidden />
                                <span className="sr-only">LinkedIn</span>
                            </dt>
                            <dd>
                                <a
                                    href={contact.linkedin.startsWith("http") ? contact.linkedin : `https://${contact.linkedin}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn("rounded-[6px] text-ink hover:underline underline-offset-2", FOCUS_RING)}
                                >
                                    Profil LinkedIn
                                </a>
                            </dd>
                        </div>
                    )}
                </dl>
                {!contact.email && !contact.phone && !contact.linkedin && (
                    <p className="mt-3 text-[13px] text-ink-3">Aucune coordonnée renseignée. Complétez-les depuis le poste d&apos;appel.</p>
                )}
            </section>

            <section className={cn(CARD, "p-6")} aria-labelledby="contact-history">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 id="contact-history" className="text-[16px] font-semibold text-ink">
                        Dernières actions
                    </h2>
                    <p className="text-[13px] text-ink-3 tabular-nums">
                        {contact._count.actions} au total, {contact._count.opportunities} {contact._count.opportunities > 1 ? "opportunités" : "opportunité"}
                    </p>
                </div>
                {actionsFailed ? (
                    <LoadError what="l'historique de ce contact" variant="inline" onRetry={() => void loadActions()} />
                ) : actions === null ? (
                    <div className="mt-4 h-24 animate-pulse rounded-panel bg-surface-2 motion-reduce:animate-none" aria-hidden />
                ) : actions.length === 0 ? (
                    <p className="mt-4 text-[13px] text-ink-3">Aucune action pour l&apos;instant. Ouvrez-le sur le poste d&apos;appel pour le joindre.</p>
                ) : (
                    <ol className="mt-4 space-y-2">
                        {actions.map((a) => (
                            <li key={a.id} className="rounded-panel bg-surface-2 px-4 py-3">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span className="text-[14px] font-medium text-ink">{a.result ? statusLabel(a.result) : "Sans résultat"}</span>
                                    <time dateTime={a.createdAt} className="text-[12px] text-ink-3 tabular-nums">
                                        {formatWhen(a.createdAt)}
                                    </time>
                                </div>
                                {a.note && <p className="mt-1 whitespace-pre-line text-[13px] text-ink-2">{a.note}</p>}
                                {a.sdr && <p className="mt-1 text-[12px] text-ink-3">Par {a.sdr.name}</p>}
                            </li>
                        ))}
                    </ol>
                )}
            </section>
        </div>
    );
}
