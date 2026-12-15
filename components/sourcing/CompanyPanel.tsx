"use client";

import { ExternalLink, Globe, Linkedin, Loader2, Mail, MapPin, Phone, Smartphone, Star, Users } from "@/components/icons";
import { AiMark, Button, Drawer, DrawerSection } from "@/components/ui";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { SOURCE_BY_ID } from "@/lib/sourcing/catalog";
import { SIGNAL_BY_ID } from "@/lib/sourcing/intel";
import type { AiColumn, CrmMatch, LeadIntel, LeadSignal, SourcedLead } from "@/lib/sourcing/types";
import { CONTACT_SOURCE_LABEL, EMAIL_STATUS_LABEL, EMAIL_STATUS_TONE, SOURCE_DOT, formatPhone, initials, isMobile, personName, tintFor } from "./format";
import { Cell, FIT_TONE } from "./ResultsGrid";

// ============================================
// One company, everything found on it: the AI's verdict, the people and
// lines (with where each came from), the signals and the AI answers with
// their sources. Docked beside the table so the list stays usable.
// ============================================

interface Props {
    lead: SourcedLead | null;
    match?: CrmMatch;
    intel?: LeadIntel;
    signals: LeadSignal[];
    columns: AiColumn[];
    onClose: () => void;
    onFindContacts: (id: string) => void;
    onFindSignals: (id: string) => void;
    onAsk: (c: AiColumn, id: string) => void;
    pendingFor: (key: string, id: string) => boolean;
    budgetLeft: number;
}

export function CompanyPanel(p: Props) {
    const l = p.lead;
    const i = p.intel;
    return (
        <Drawer
            isOpen={!!l}
            onClose={p.onClose}
            docked
            size="lg"
            ariaLabel={l ? `Fiche de ${l.name}` : "Fiche société"}
            headerLeft={l ? <span className={cn("inline-flex size-10 items-center justify-center rounded-control text-sm font-bold", tintFor(l.id))}>{initials(l.name)}</span> : null}
            title={l?.name}
            description={l ? [l.industry, l.naf, l.city].filter(Boolean).join(", ") : undefined}
        >
            {l && (
                <div className="space-y-7">
                    <div className="flex flex-wrap items-center gap-2">
                        {l.sources.map((s) => (
                            <span key={s} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-2">
                                <span className={cn("size-1.5 rounded-full", SOURCE_DOT[s])} /> {SOURCE_BY_ID[s].label}
                            </span>
                        ))}
                        {p.match && (
                            <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning-ink">
                                Déjà au CRM{p.match.listName ? `, liste « ${p.match.listName} »` : ""}
                            </span>
                        )}
                        {l.closed && <span className="rounded-full bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger">Fermée</span>}
                    </div>

                    {/* Verdict */}
                    <section className="rounded-panel bg-surface-2 p-4">
                        <p className={cn(EYEBROW, "flex items-center gap-1.5")}>
                            <AiMark className="size-3.5 text-accent" /> Pourquoi appeler
                        </p>
                        {i?.fit ? (
                            <div className="mt-3 flex items-start gap-3">
                                <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-control text-lg font-bold", FIT_TONE[i.fit.grade])}>{i.fit.grade}</span>
                                <div className="min-w-0">
                                    <p className="text-xs font-medium text-ink-3 tabular-nums">Score {i.fit.score} sur 100</p>
                                    <ul className="mt-1 space-y-1">
                                        {i.fit.reasons.map((r) => (
                                            <li key={r} className="text-sm text-ink-2">
                                                {r}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        ) : (
                            <p className="mt-2 text-sm text-ink-3">Pas encore noté. Le fit se calcule dès que la recherche a une cible (phrase ou mission).</p>
                        )}
                        {i?.angle && (
                            <p className="mt-3 border-t border-line pt-3 text-sm text-ink">
                                <span className="font-semibold">Accroche : </span>
                                {i.angle}
                            </p>
                        )}
                    </section>

                    {/* Reach */}
                    <DrawerSection title="Joindre">
                        <div className="space-y-2">
                            {l.phone && (
                                <a href={`tel:${l.phone}`} className={cn("flex items-center gap-3 rounded-panel bg-surface-2 px-3 py-2.5 hover:bg-surface-3", FOCUS_RING)}>
                                    {isMobile(l.phone) ? <Smartphone className="size-4 text-ink-3" /> : <Phone className="size-4 text-ink-3" />}
                                    <span className="font-semibold tabular-nums text-ink">{formatPhone(l.phone)}</span>
                                    <span className="ml-auto text-xs text-ink-4">
                                        {isMobile(l.phone) ? "Mobile" : "Standard"}
                                        {l.phoneSource === "lookup" ? ", trouvé par recherche" : ""}
                                    </span>
                                </a>
                            )}
                            {i?.companyEmail && (
                                <a href={`mailto:${i.companyEmail}`} className={cn("flex items-center gap-3 rounded-panel bg-surface-2 px-3 py-2.5 hover:bg-surface-3", FOCUS_RING)}>
                                    <Mail className="size-4 text-ink-3" />
                                    <span className="truncate text-sm text-ink">{i.companyEmail}</span>
                                    <span className="ml-auto text-xs text-ink-4">Email générique</span>
                                </a>
                            )}
                            <div className="flex flex-wrap gap-2 pt-1">
                                {l.website && <LinkChip href={`https://${l.website}`} icon={Globe} label={l.website} />}
                                {l.linkedin && <LinkChip href={l.linkedin} icon={Linkedin} label="LinkedIn" />}
                                {l.mapsUrl && <LinkChip href={l.mapsUrl} icon={MapPin} label="Fiche Google Maps" />}
                            </div>
                            {l.address && <p className="text-xs text-ink-3">{[l.address, l.postalCode, l.city].filter(Boolean).join(", ")}</p>}
                        </div>
                    </DrawerSection>

                    {/* People */}
                    <DrawerSection title={`Personnes (${l.contacts.length})`}>
                        {l.contacts.length > 0 ? (
                            <ul className="divide-y divide-line-subtle overflow-hidden rounded-panel border border-line">
                                {l.contacts.map((c, k) => (
                                    <li key={k} className="px-3 py-2.5">
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className="truncate text-sm font-semibold text-ink">{personName(c) || "Sans nom"}</span>
                                            {c.source && <span className="shrink-0 text-3xs font-medium text-ink-4">{CONTACT_SOURCE_LABEL[c.source]}</span>}
                                        </div>
                                        {c.title && <p className="text-xs text-ink-3">{c.title}</p>}
                                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                                            {c.email && (
                                                <span className="inline-flex items-center gap-1">
                                                    <Mail className="size-3 text-ink-4" /> {c.email}
                                                    {c.emailStatus && (
                                                        <span className={cn("rounded-full px-1.5 text-3xs font-semibold", EMAIL_STATUS_TONE[c.emailStatus])}>{EMAIL_STATUS_LABEL[c.emailStatus]}</span>
                                                    )}
                                                </span>
                                            )}
                                            {c.phone && (
                                                <span className="inline-flex items-center gap-1 tabular-nums">
                                                    <Phone className="size-3 text-ink-4" /> {formatPhone(c.phone)}
                                                </span>
                                            )}
                                            {c.linkedin && (
                                                <a href={c.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary-700 hover:underline">
                                                    <Linkedin className="size-3" /> LinkedIn
                                                </a>
                                            )}
                                            {c.url && (
                                                <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink-3 hover:text-primary-700">
                                                    <ExternalLink className="size-3" /> Page lue
                                                </a>
                                            )}
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-ink-3">Aucune personne trouvée par les sources.</p>
                        )}
                        {i?.contactsNote && <p className="text-xs text-ink-3">{i.contactsNote}</p>}
                        {!i?.contactsAt && (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => p.onFindContacts(l.id)}
                                disabled={p.pendingFor("contacts", l.id) || p.budgetLeft <= 0}
                            >
                                {p.pendingFor("contacts", l.id) ? <Loader2 className="size-4 animate-spin" /> : <Users className="size-4" />}
                                Chercher sur le site et le web
                            </Button>
                        )}
                    </DrawerSection>

                    {/* Signals */}
                    <DrawerSection title="Signaux">
                        {p.signals.length ? (
                            <ul className="space-y-2">
                                {p.signals.map((s, k) => (
                                    <li key={k} className="flex items-start gap-2 text-sm">
                                        <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", SIGNAL_BY_ID[s.id]?.web ? "bg-accent" : "bg-primary-500")} />
                                        <span className="min-w-0">
                                            <span className="font-medium text-ink">{s.label}</span>
                                            {s.detail && <span className="text-ink-3"> : {s.detail}</span>}
                                            {s.source && (
                                                <a href={s.source.url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center text-ink-4 hover:text-primary-700" aria-label="Source">
                                                    <ExternalLink className="size-3" />
                                                </a>
                                            )}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-ink-3">Aucun signal pour l&apos;instant.</p>
                        )}
                        {!i?.webSignalsAt && (
                            <Button variant="secondary" size="sm" onClick={() => p.onFindSignals(l.id)} disabled={p.pendingFor("signals", l.id) || p.budgetLeft <= 0}>
                                {p.pendingFor("signals", l.id) ? <Loader2 className="size-4 animate-spin" /> : <AiMark className="size-4" />}
                                Chercher recrutements et actualités
                            </Button>
                        )}
                    </DrawerSection>

                    {/* AI answers */}
                    {p.columns.length > 0 && (
                        <DrawerSection title="Réponses de l'IA">
                            <dl className="space-y-3">
                                {p.columns.map((c) => (
                                    <div key={c.id} className="rounded-panel border border-line px-3 py-2.5">
                                        <dt className="flex items-center justify-between gap-2 text-xs font-semibold text-ink-3">
                                            {c.label}
                                            {!i?.cells[c.id] && !p.pendingFor(`col:${c.id}`, l.id) && (
                                                <button type="button" onClick={() => p.onAsk(c, l.id)} className={cn("text-xs font-semibold text-primary-700 hover:underline", FOCUS_RING)}>
                                                    Demander
                                                </button>
                                            )}
                                        </dt>
                                        <dd className="mt-1">
                                            <Cell cell={i?.cells[c.id]} busy={p.pendingFor(`col:${c.id}`, l.id)} />
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </DrawerSection>
                    )}

                    {/* Registry facts */}
                    <DrawerSection title="Fiche">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                            <Fact label="SIREN" value={l.siren} />
                            <Fact label="Effectif" value={l.headcount ? `${l.headcount} salariés` : undefined} />
                            <Fact label="Création" value={l.founded ? new Date(l.founded).toLocaleDateString("fr-FR") : undefined} />
                            <Fact label="Établissements" value={l.sites?.toString()} />
                            <Fact
                                label="Note Google"
                                value={
                                    l.rating != null ? (
                                        <span className="inline-flex items-center gap-1 tabular-nums">
                                            <Star className="size-3.5 fill-current text-warning" /> {l.rating.toFixed(1).replace(".", ",")} ({l.reviews ?? 0} avis)
                                        </span>
                                    ) : undefined
                                }
                            />
                            <Fact label="Code NAF" value={l.naf} />
                        </dl>
                    </DrawerSection>
                </div>
            )}
        </Drawer>
    );
}

function Fact({ label, value }: { label: string; value?: React.ReactNode }) {
    return (
        <div>
            <dt className="text-xs text-ink-4">{label}</dt>
            <dd className="mt-0.5 text-ink-2">{value ?? <span className="text-ink-4">Inconnu</span>}</dd>
        </div>
    );
}

function LinkChip({ href, icon: Icon, label }: { href: string; icon: typeof Globe; label: string }) {
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
        >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate">{label}</span>
        </a>
    );
}
