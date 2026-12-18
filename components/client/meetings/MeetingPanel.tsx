"use client";

// One side panel for one meeting. It opens on the sheet (or straight on « Mon
// avis » from the reminder) and swaps its content for each thing the client can
// do about it: the panel itself never closes and reopens, only what it holds moves.

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, Globe, Linkedin, Mail, Minus, Phone, ThumbsDown, ThumbsUp, UserX } from "@/components/icons";
import { Badge, Button, ButtonLink, Callout, Chip, DateTimePicker, Drawer, Field, IconButton, RadioCardGroup, Select, Textarea, useToast } from "@/components/ui";
import { BOARD_TILE } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { useBrand } from "@/lib/brand/client";
import { getMeetingCancellationLabel, MEETING_CANCELLATION_REASONS } from "@/lib/constants/meetingCancellationReasons";
import {
    absenceBlockedReason, attendLink, commercialLabel, companyLabel, downloadIcs, FORMAT_LABEL, longDate, meetingCompany, meetingDay, meetingPhones,
    meetingStatus, meetingTime, OUTCOME_LABEL, personLabel, pickerValue, RECONTACT, rescheduleIdeas, type ClientMeeting, type MeetingFeedback,
} from "@/lib/client-portal/meetings";
import { MeetingStatusBadge } from "./MeetingStatusBadge";

export type PanelMode = "detail" | "feedback" | "absence" | "reschedule" | "cancel";
export type Outcome = "POSITIVE" | "NEUTRAL" | "NEGATIVE";

const TITLE: Record<PanelMode, string> = {
    detail: "Rendez-vous",
    feedback: "Mon avis",
    absence: "Contact absent",
    reschedule: "Changer la date",
    cancel: "Annuler le rendez-vous",
};

interface MeetingPanelProps {
    meeting: ClientMeeting;
    mode: PanelMode;
    /** Answer already chosen in the list. */
    outcome?: Outcome;
    onMode: (mode: PanelMode) => void;
    onClose: () => void;
    /** The meeting before or after this one in the list; absent at each end. */
    onPrevious?: () => void;
    onNext?: () => void;
    /** The server accepted this change. */
    onChange: (id: string, change: Partial<ClientMeeting>) => void;
}

/** Where the content of the panel puts its buttons. */
const FooterSlot = createContext<HTMLElement | null>(null);

function Footer({ children }: { children: ReactNode }) {
    const slot = useContext(FooterSlot);
    return slot ? createPortal(children, slot) : null;
}

export function MeetingPanel({ meeting: m, mode, outcome, onMode, onClose, onPrevious, onNext, onChange }: MeetingPanelProps) {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    const content = useRef<HTMLDivElement>(null);
    const view = `${m.id}:${mode}`;
    const shown = useRef(view);
    const detail = mode === "detail";
    const person = personLabel(m);
    const company = companyLabel(m);
    const form = { m, back: () => onMode("detail") };
    const saved = (meetingFeedback: MeetingFeedback) => { onChange(m.id, { meetingFeedback }); onMode("detail"); };

    // The button that led here is gone: the keyboard and the scroll restart at the top of the new content.
    useEffect(() => {
        if (shown.current === view) return;
        shown.current = view;
        content.current?.focus({ preventScroll: true });
        content.current?.parentElement?.scrollTo({ top: 0 });
    }, [view]);

    // ← and → browse the list from the sheet.
    useEffect(() => {
        if (!detail) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [role=menu], [role=radiogroup]")) return;
            if (e.key === "ArrowLeft") onPrevious?.();
            if (e.key === "ArrowRight") onNext?.();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [detail, onPrevious, onNext]);

    return (
        <Drawer
            isOpen
            onClose={onClose}
            // A click beside a half-written form must not throw it away.
            closeOnOverlay={detail}
            size="lg"
            title={TITLE[mode]}
            description={detail ? undefined : person === company ? company : `${person}, ${company}`}
            headerLeft={detail ? undefined : <IconButton icon={ArrowLeft} label="Revenir au rendez-vous" size="sm" onClick={form.back} />}
            headerActions={detail && (
                <>
                    <MeetingStatusBadge meeting={m} />
                    {(onPrevious || onNext) && (
                        <span className="flex">
                            <IconButton icon={ChevronLeft} label="Rendez-vous précédent" size="sm" disabled={!onPrevious} onClick={onPrevious} />
                            <IconButton icon={ChevronRight} label="Rendez-vous suivant" size="sm" disabled={!onNext} onClick={onNext} />
                        </span>
                    )}
                </>
            )}
            footer={meetingStatus(m) === "cancelled" && detail ? undefined : <div ref={setSlot} className="flex flex-wrap items-center justify-end gap-2" />}
        >
            <FooterSlot.Provider value={slot}>
                <div key={view} ref={content} tabIndex={-1} className={cn("outline-none animate-in fade-in duration-200 ease-snappy", detail ? "slide-in-from-left-2" : "slide-in-from-right-4")}>
                    {mode === "detail" && <MeetingSheet m={m} onMode={onMode} />}
                    {mode === "feedback" && <FeedbackForm {...form} chosen={outcome} onAbsence={() => onMode("absence")} onSaved={saved} />}
                    {mode === "absence" && <AbsenceForm {...form} onSaved={saved} />}
                    {mode === "reschedule" && <RescheduleForm {...form} onSaved={(change) => { onChange(m.id, change); onMode("detail"); }} />}
                    {mode === "cancel" && <CancelForm {...form} onSaved={(cancellationReason) => { onChange(m.id, { result: "MEETING_CANCELLED", cancellationReason }); onMode("detail"); }} />}
                </div>
            </FooterSlot.Provider>
        </Drawer>
    );
}

// ── The sheet ─────────────────────────────────────────────────────────────

const FICHE = [
    ["contexte", "Contexte"],
    ["besoinsProblemes", "Besoins et problèmes"],
    ["solutionsEnPlace", "Solutions en place"],
    ["objectionsFreins", "Freins"],
    ["notesImportantes", "À retenir"],
] as const;

const keyLabel = (k: string) => {
    const words = k.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

function MeetingSheet({ m, onMode }: { m: ClientMeeting; onMode: (mode: PanelMode) => void }) {
    const brand = useBrand();
    const status = meetingStatus(m);
    const fb = m.meetingFeedback;
    const company = meetingCompany(m);
    const attend = attendLink(m);
    const phones = meetingPhones(m);
    const person = personLabel(m);
    const subtitle = [m.contact?.title, person !== companyLabel(m) ? companyLabel(m) : null].filter(Boolean).join(", ");
    const fiche = FICHE.map(([key, label]) => [label, String(m.rdvFiche?.[key] ?? "").trim()] as const).filter(([, text]) => text);
    const extra = Object.entries(m.contact?.customData ?? {}).filter(([, v]) => v !== null && v !== "" && typeof v !== "object");
    const facts = ([["Secteur", company?.industry], ["Pays", company?.country], ["Effectif", company?.size], ["Votre commercial", commercialLabel(m)]] as const).filter(([, v]) => v);
    const details: (readonly [string, string])[] = [...facts.map(([k, v]) => [k, String(v)] as const), ...extra.map(([k, v]) => [keyLabel(k), String(v)] as const)];
    const linkedin = m.contact?.linkedin && /^https?:/i.test(m.contact.linkedin) ? m.contact.linkedin : null;
    const hasContact = !!m.contact?.email || phones.length > 0 || !!linkedin || !!company?.website;

    return (
        <>
            {status !== "cancelled" && (
                <Footer>
                    {status === "upcoming" && <Button variant="ghost" size="sm" className="mr-auto text-danger-ink hover:text-danger-ink" onClick={() => onMode("cancel")}>Annuler le rendez-vous</Button>}
                    <Button variant="secondary" size="sm" onClick={() => onMode("reschedule")}>Changer la date</Button>
                    {status === "past" && <Button variant={fb ? "secondary" : "primary"} size="sm" onClick={() => onMode("feedback")}>{fb ? "Modifier mon avis" : "Donner mon avis"}</Button>}
                    {status === "absent" && !absenceBlockedReason(m) && <Button variant="secondary" size="sm" onClick={() => onMode("absence")}>Modifier le signalement</Button>}
                </Footer>
            )}
            <div className="space-y-6 pb-4">
                <div>
                    <h3 className="text-xl font-semibold tracking-tight text-ink">{person}</h3>
                    {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
                    <div className={cn(BOARD_TILE, "mt-4 p-4")}>
                        <p className="text-[15px] font-semibold text-ink first-letter:uppercase">
                            {m.callbackDate ? `${longDate(m.callbackDate)} à ${meetingTime(m.callbackDate)}` : "Date à confirmer"}
                        </p>
                        {m.meetingType && <p className="mt-0.5 text-[13px] text-ink-3">{FORMAT_LABEL[m.meetingType]}{m.meetingType === "PHYSIQUE" && m.meetingAddress ? `, ${m.meetingAddress}` : ""}</p>}
                        {status === "upcoming" && (attend || m.callbackDate) && (
                            <div className="mt-3 flex flex-wrap gap-2">
                                {attend && <ButtonLink href={attend.href} size="sm">{attend.label}</ButtonLink>}
                                {m.callbackDate && <Button variant="secondary" size="sm" leftIcon={<CalendarPlus className="size-4" aria-hidden />} onClick={() => downloadIcs(m, brand)}>Ajouter à mon agenda</Button>}
                            </div>
                        )}
                        {status === "cancelled" && m.cancellationReason && <p className="mt-1 text-[13px] text-ink-2">Annulé : {getMeetingCancellationLabel(m.cancellationReason)}</p>}
                    </div>
                </div>

                {fb && (
                    <Section title="Votre avis">
                        <div className={cn(BOARD_TILE, "space-y-1.5 p-4 text-[13px] text-ink-2")}>
                            <div className="flex flex-wrap gap-1.5">
                                <Badge variant={fb.outcome === "POSITIVE" ? "success" : fb.outcome === "NEGATIVE" ? "danger" : fb.outcome === "NO_SHOW" ? "warning" : "default"}>{OUTCOME_LABEL[fb.outcome] ?? fb.outcome}</Badge>
                                {fb.outcome === "NO_SHOW" && RECONTACT[fb.recontactRequested] && <Badge>{RECONTACT[fb.recontactRequested].label}</Badge>}
                            </div>
                            {fb.outcome === "NO_SHOW" && <p>{RECONTACT[fb.recontactRequested]?.next}</p>}
                            {fb.clientNote && <p className="whitespace-pre-wrap">« {fb.clientNote} »</p>}
                        </div>
                    </Section>
                )}

                {fiche.length > 0 && (
                    <Section title="Pour préparer l'échange" aside={m.rdvFicheUpdatedAt ? `Mis à jour le ${new Date(m.rdvFicheUpdatedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" })}` : undefined}>
                        <dl className="space-y-3.5">
                            {fiche.map(([label, text]) => (
                                <div key={label}>
                                    <dt className="text-[13px] font-semibold text-ink">{label}</dt>
                                    <dd className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{text}</dd>
                                </div>
                            ))}
                        </dl>
                    </Section>
                )}

                <Section title="Coordonnées">
                    {hasContact ? (
                        <ul className="space-y-0.5">
                            {m.contact?.email && <ContactLine icon={<Mail aria-hidden />} href={`mailto:${m.contact.email}`}>{m.contact.email}</ContactLine>}
                            {phones.map((p) => <ContactLine key={p} icon={<Phone aria-hidden />} href={`tel:${p.replace(/\s+/g, "")}`}>{p}</ContactLine>)}
                            {linkedin && <ContactLine icon={<Linkedin aria-hidden />} href={linkedin}>Profil LinkedIn</ContactLine>}
                            {company?.website && <ContactLine icon={<Globe aria-hidden />} href={/^https?:/i.test(company.website) ? company.website : `https://${company.website}`}>{company.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")}</ContactLine>}
                        </ul>
                    ) : <p className="text-[13px] text-ink-3">Aucune coordonnée enregistrée.</p>}
                    {details.length > 0 && (
                        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
                            {details.map(([label, value]) => (
                                <div key={label} className="min-w-0">
                                    <dt className="text-xs text-ink-3">{label}</dt>
                                    <dd className="break-words text-sm text-ink">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </Section>

                {!!m.absenceHistory?.length && (
                    <Section title="Dates précédentes">
                        <ul className="space-y-2">
                            {m.absenceHistory.map((h) => (
                                <li key={h.id} className={cn(BOARD_TILE, "p-3 text-[13px] text-ink-2")}>
                                    <p className="font-medium text-ink">{historyTitle(h)}</p>
                                    {h.newCallbackDate && <p>Nouvelle date : {longDate(h.newCallbackDate)}</p>}
                                    {h.clientNote && <p className="mt-1">« {h.clientNote} »</p>}
                                </li>
                            ))}
                        </ul>
                    </Section>
                )}
            </div>
        </>
    );
}

/** « Absent le 12 décembre », « Avis positif, RDV du 12 décembre », « RDV du 12 décembre ». */
function historyTitle(h: NonNullable<ClientMeeting["absenceHistory"]>[number]): string {
    const day = h.previousCallbackDate ? longDate(h.previousCallbackDate) : null;
    if (!h.outcome || h.outcome === "NO_SHOW") return day ? `Absent le ${day}` : "Absent";
    const avis = `Avis ${(OUTCOME_LABEL[h.outcome] ?? h.outcome).toLowerCase()}`;
    return day ? `${avis}, RDV du ${day}` : avis;
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
    return (
        <section>
            <div className="mb-2 flex items-baseline justify-between gap-3">
                <h4 className="text-sm font-semibold text-ink">{title}</h4>
                {aside && <span className="text-xs text-ink-3">{aside}</span>}
            </div>
            {children}
        </section>
    );
}

function ContactLine({ icon, href, children }: { icon: ReactNode; href: string; children: ReactNode }) {
    const web = /^https?:/i.test(href);
    return (
        <li>
            <a
                href={href}
                {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className={cn("-mx-2 flex min-h-8 items-center gap-2.5 rounded-lg px-2 py-1 text-sm text-ink hover:bg-surface-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3", FOCUS_RING)}
            >
                {icon}
                <span className="min-w-0 truncate">{children}</span>
            </a>
        </li>
    );
}

// ── The forms ─────────────────────────────────────────────────────────────

interface FormProps {
    m: ClientMeeting;
    back: () => void;
}

interface FormShellProps {
    back: () => void;
    submit: string;
    danger?: boolean;
    disabled: boolean;
    saving: boolean;
    onSubmit: () => void;
    children: ReactNode;
}

function FormShell({ back, submit, danger, disabled, saving, onSubmit, children }: FormShellProps) {
    return (
        <>
            <Footer>
                <Button variant="ghost" size="sm" onClick={back} disabled={saving}>Retour</Button>
                <Button variant={danger ? "danger" : "primary"} size="sm" onClick={onSubmit} disabled={disabled} isLoading={saving}>{submit}</Button>
            </Footer>
            <div className="space-y-5 pb-4 pt-2">{children}</div>
        </>
    );
}

/** POST one thing about the meeting. Says what failed and keeps the form as it is. */
function useMeetingPost(id: string) {
    const toast = useToast();
    const [saving, setSaving] = useState(false);
    const post = async <T,>(path: string, body: unknown, onDone: (data: T) => void) => {
        setSaving(true);
        try {
            const res = await fetch(`/api/client/meetings/${id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) toast.error("Non enregistré", json?.error ?? "Réessayez dans un instant.");
            else onDone(json.data as T);
        } catch {
            toast.error("Non enregistré", "Vérifiez votre connexion, puis réessayez.");
        } finally {
            setSaving(false);
        }
    };
    return { saving, post, toast };
}

/** Tells the « Mon avis » reminder that one is done. */
const feedbackSaved = () => window.dispatchEvent(new Event("cp:meeting-feedback-saved"));

function FeedbackForm({ m, back, chosen, onAbsence, onSaved }: FormProps & { chosen?: Outcome; onAbsence: () => void; onSaved: (f: MeetingFeedback) => void }) {
    const brand = useBrand();
    const current = m.meetingFeedback?.outcome;
    const [outcome, setOutcome] = useState<Outcome | null>(chosen ?? (current === "POSITIVE" || current === "NEUTRAL" || current === "NEGATIVE" ? current : null));
    const [note, setNote] = useState(m.meetingFeedback?.clientNote ?? "");
    const { saving, post, toast } = useMeetingPost(m.id);
    const blocked = absenceBlockedReason(m);
    return (
        <FormShell
            back={back}
            submit="Envoyer mon avis"
            disabled={!outcome}
            saving={saving}
            onSubmit={() => post<MeetingFeedback>("feedback", { outcome, clientNote: note.trim() || null }, (f) => {
                toast.success("Avis envoyé", "Merci, votre équipe l'a reçu.");
                feedbackSaved();
                onSaved(f);
            })}
        >
            <Field label="Comment s'est passé ce rendez-vous ?">
                <RadioCardGroup<Outcome>
                    name="Comment s'est passé ce rendez-vous"
                    columns={1}
                    value={outcome}
                    onChange={setOutcome}
                    options={[
                        { value: "POSITIVE", title: "Positif", description: "Le prospect est intéressé, il y a une suite.", icon: ThumbsUp },
                        { value: "NEUTRAL", title: "Neutre", description: "Échange correct, pas de suite claire pour l'instant.", icon: Minus },
                        { value: "NEGATIVE", title: "Négatif", description: "Pas intéressé ou hors de votre cible.", icon: ThumbsDown },
                    ]}
                />
            </Field>
            <Textarea label="Commentaire (facultatif)" hint={`Visible par votre équipe ${brand.name}.`} value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000} placeholder="Points abordés, prochaines étapes" />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-panel bg-surface-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-medium text-ink">Le contact n&apos;est pas venu ?</p>
                    <p className="text-[13px] text-ink-3">{blocked ?? "Signalez-le et dites si l'équipe doit le rappeler."}</p>
                </div>
                <Button variant="secondary" size="sm" leftIcon={<UserX className="size-4" aria-hidden />} disabled={!!blocked} onClick={onAbsence}>Contact absent</Button>
            </div>
        </FormShell>
    );
}

function AbsenceForm({ m, back, onSaved }: FormProps & { onSaved: (f: MeetingFeedback) => void }) {
    const fb = m.meetingFeedback?.outcome === "NO_SHOW" ? m.meetingFeedback : null;
    const [recontact, setRecontact] = useState<"YES" | "NO" | null>(fb ? (fb.recontactRequested === "NO" ? "NO" : "YES") : null);
    const [note, setNote] = useState(fb?.clientNote ?? "");
    const { saving, post, toast } = useMeetingPost(m.id);
    const blocked = absenceBlockedReason(m);
    return (
        <FormShell
            back={back}
            submit="Signaler l'absence"
            disabled={!recontact || !!blocked}
            saving={saving}
            onSubmit={() => post<MeetingFeedback>("feedback", { outcome: "NO_SHOW", recontactRequested: recontact, clientNote: note.trim() || null }, (f) => {
                toast.success("Absence signalée", recontact === "YES" ? "L'équipe va rappeler le prospect." : "Le rendez-vous est clôturé.");
                feedbackSaved();
                onSaved(f);
            })}
        >
            {blocked && <Callout tone="warning">{blocked}</Callout>}
            <Field label="Faut-il rappeler ce prospect ?">
                <RadioCardGroup<"YES" | "NO">
                    name="Faut-il rappeler ce prospect"
                    columns={1}
                    value={recontact}
                    onChange={setRecontact}
                    options={[
                        { value: "YES", title: "Oui, le rappeler", description: RECONTACT.YES.next },
                        { value: "NO", title: "Non, clôturer", description: RECONTACT.NO.next },
                    ]}
                />
            </Field>
            <Textarea label="Commentaire (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Ce qui s'est passé" />
        </FormShell>
    );
}

/** Tomorrow in Paris, as the picker reads it. */
const tomorrow = () => `${new Date(Date.now() + 86_400_000).toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" })}T00:00`;

function RescheduleForm({ m, back, onSaved }: FormProps & { onSaved: (change: Partial<ClientMeeting>) => void }) {
    const [date, setDate] = useState("");
    const [reason, setReason] = useState("");
    const [min] = useState(tomorrow);
    const [ideas] = useState(() => rescheduleIdeas(m));
    const { saving, post, toast } = useMeetingPost(m.id);
    return (
        <FormShell
            back={back}
            submit="Enregistrer la nouvelle date"
            disabled={!date}
            saving={saving}
            onSubmit={() => post("reschedule", { newDate: new Date(`${date}:00`).toISOString(), reason: reason.trim() || null }, () => {
                toast.success("Nouvelle date enregistrée", "Votre équipe est prévenue.");
                // The feedback of the old date is archived: the meeting is « À venir » again and a new avis will be asked.
                onSaved({ callbackDate: new Date(`${date}:00`).toISOString(), meetingFeedback: null });
            })}
        >
            <div className={cn(BOARD_TILE, "flex items-center gap-3 p-4")}>
                <CalendarClock className="size-5 shrink-0 text-ink-3" aria-hidden />
                <div>
                    <p className="text-xs text-ink-3">Date actuelle</p>
                    <p className="text-sm font-medium text-ink first-letter:uppercase">{m.callbackDate ? `${longDate(m.callbackDate)} à ${meetingTime(m.callbackDate)}` : "À confirmer"}</p>
                </div>
            </div>
            <Field label="Choisir vite">
                <div className="flex flex-wrap gap-2">
                    {ideas.map((d) => {
                        const value = pickerValue(d);
                        return <Chip key={value} selected={date === value} onClick={() => setDate(value)}>{meetingDay(d.toISOString())} à {meetingTime(d.toISOString())}</Chip>;
                    })}
                </div>
            </Field>
            <DateTimePicker label="Ou une autre date" value={date} onChange={setDate} min={min} placeholder="Choisir une date et une heure" />
            <Textarea label="Raison (facultatif)" hint="Pour votre équipe." value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />
        </FormShell>
    );
}

function CancelForm({ m, back, onSaved }: FormProps & { onSaved: (reason: string) => void }) {
    const [reason, setReason] = useState("");
    const [note, setNote] = useState("");
    const { saving, post, toast } = useMeetingPost(m.id);
    return (
        <FormShell
            back={back}
            submit="Confirmer l'annulation"
            danger
            disabled={!reason}
            saving={saving}
            onSubmit={() => post<{ cancellationReason?: string | null }>("cancel", { cancellationReason: reason, note: note.trim() || null }, (d) => {
                toast.success("Rendez-vous annulé");
                onSaved(d?.cancellationReason ?? reason);
            })}
        >
            <p className="text-sm text-ink-2">Vous voulez seulement un autre jour ? Revenez en arrière et choisissez « Changer la date ».</p>
            <Select label="Motif" value={reason} onChange={setReason} placeholder="Choisir un motif" options={MEETING_CANCELLATION_REASONS.map((r) => ({ value: r.code, label: r.code === "client_cancelled" ? "Nous annulons" : r.label }))} />
            <Textarea label="Commentaire (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} />
        </FormShell>
    );
}
