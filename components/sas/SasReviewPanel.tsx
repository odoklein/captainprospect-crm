"use client";

// The sas, for one meeting: listen, judge each mandatory criterion of the grille
// version in force on the call date, decide. Used in the RDV panel of
// /manager/rdv and in the drawer opened from the sas queue.

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Copy, Headphones, Lightbulb, ListChecks, MessageSquareQuote, XCircle } from "@/components/icons";
import { Button, Callout, Input, Select, Spinner, Textarea } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { CallPlayer } from "@/app/manager/rdv/_components/DetailPanel/audio/CallPlayer";
import {
    ADVICE_MAX,
    CHECK_LABELS,
    CRITERION_CHECKS,
    EXCERPT_MAX,
    FOLLOW_UP_LABELS,
    FOLLOW_UP_MESSAGE_MAX,
    FOLLOW_UPS,
    REASON_LABELS,
    SAS_REASONS,
    VERDICT_LABELS,
    validateReview,
    type CriterionCheck,
    type FollowUp as FollowUpChoice,
    type SasReasonValue,
    type SasVerdictValue,
} from "@/lib/sas/rules";
import type { SasMeetingReview } from "@/lib/sas/service";
import { useRecordSasFollowUp, useRecordSasReview, useSasMeetingReview } from "./hooks";
import { formatClock, formatDateTime, parseClock } from "./format";

const VERDICT_TONE: Record<SasVerdictValue, string> = {
    VALIDATED: "border-success-line bg-success-soft text-success-ink",
    TO_COMPLETE: "border-warning-line bg-warning-soft text-warning-ink",
    NOT_VALIDATED: "border-danger-line bg-danger-soft text-danger-ink",
};
const CHECK_TONE: Record<CriterionCheck, string> = {
    MET: "border-success-line bg-success-soft text-success-ink",
    MISSING: "border-warning-line bg-warning-soft text-warning-ink",
    CONTRADICTED: "border-danger-line bg-danger-soft text-danger-ink",
};
const CHIP = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium";
const SECTION = "rounded-panel border border-line bg-surface p-4";
const SECTION_TITLE = "mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink";

type Judgement = { check: CriterionCheck | null; note: string; at: string };

export function VerdictChip({ verdict }: { verdict: SasVerdictValue }) {
    return <span className={cn(CHIP, VERDICT_TONE[verdict])}>{VERDICT_LABELS[verdict]}</span>;
}

interface SasReviewPanelProps {
    actionId: string;
    /** Called after a decision is stored, with the meeting's new confirmation status. */
    onDecided?: (confirmationStatus: string) => void;
}

export function SasReviewPanel({ actionId, onDecided }: SasReviewPanelProps) {
    const { data, isLoading, error } = useSasMeetingReview(actionId);
    if (isLoading) {
        return (
            <div className="flex items-center gap-2 p-4 text-[13px] text-ink-3">
                <Spinner /> Chargement du sas…
            </div>
        );
    }
    if (error || !data) return <Callout tone="danger">{error instanceof Error ? error.message : "Le sas n'a pas pu être chargé."}</Callout>;
    // Keyed by the round, so a new round starts from an empty form.
    return <SasReviewBody key={`${actionId}-${data.round ?? "x"}-${data.reviews.length}`} data={data} onDecided={onDecided} />;
}

function SasReviewBody({ data, onDecided }: { data: SasMeetingReview; onDecided?: (s: string) => void }) {
    const { meeting, grille, reviews, appeal, deadlines, round, refusal } = data;
    const decisionLate = round === 1 && deadlines.decisionLate;

    return (
        <div className="space-y-4">
            <div className={SECTION}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{meeting.prospect}</p>
                        <p className="truncate text-[12px] text-ink-3">
                            {[meeting.prospectTitle, meeting.companyName].filter(Boolean).join(", ")}
                        </p>
                        <p className="mt-1 text-[12px] text-ink-3">
                            {meeting.mission.name}
                            {meeting.client ? ` · ${meeting.client.name}` : ""} · pris par {meeting.sdr.name}
                        </p>
                    </div>
                    {reviews.length > 0 && <VerdictChip verdict={reviews[reviews.length - 1].verdict as SasVerdictValue} />}
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-2">
                    <div className="flex gap-1"><dt className="text-ink-3">Pris le</dt><dd className="text-ink-2">{formatDateTime(meeting.bookedAt)}</dd></div>
                    <div className="flex gap-1"><dt className="text-ink-3">RDV le</dt><dd className="text-ink-2">{formatDateTime(meeting.meetingAt)}</dd></div>
                    {round === 1 && reviews.length === 0 && (
                        <div className="flex gap-1">
                            <dt className="text-ink-3">Décision avant le</dt>
                            <dd className={cn(decisionLate ? "font-semibold text-danger-ink" : "text-ink-2")}>
                                {formatDateTime(deadlines.decisionDue)}
                                {decisionLate ? " (en retard)" : ""}
                            </dd>
                        </div>
                    )}
                    {deadlines.toCompleteDue && (
                        <div className="flex gap-1"><dt className="text-ink-3">À compléter avant le</dt><dd className="text-ink-2">{formatDateTime(deadlines.toCompleteDue)}</dd></div>
                    )}
                </dl>
            </div>

            <RecordingSection data={data} />

            {grille ? (
                <p className="text-[12px] text-ink-3">
                    Jugé sur la grille v{grille.version}
                    {grille.acceptedAt ? `, acceptée le ${formatDateTime(grille.acceptedAt)}` : ""}
                    {grille.acceptedByName ? ` par ${grille.acceptedByName}` : ""}, en vigueur à la date de l&apos;appel.
                </p>
            ) : (
                <Callout tone="warning" title="Aucune grille en vigueur à la date de l'appel">
                    Ce RDV ne peut pas être validé : il n&apos;y a rien contre quoi le juger.
                </Callout>
            )}

            {reviews.map((r) => (
                <PastReview key={`${r.round}-${r.attempt}`} review={r} many={reviews.filter((x) => x.round === r.round).length > 1} />
            ))}

            {appeal && (
                <Callout tone={appeal.decidedAt ? "neutral" : "info"} title={appeal.decidedAt ? "Seconde écoute faite" : "Seconde écoute demandée par le SDR"}>
                    <p>
                        Demandée le {formatDateTime(appeal.requestedAt)}
                        {appeal.decidedAt ? `, faite le ${formatDateTime(appeal.decidedAt)}.` : `, à faire avant le ${formatDateTime(appeal.due)}.`}
                    </p>
                    {appeal.comment && <p className="mt-1 whitespace-pre-wrap">« {appeal.comment} »</p>}
                </Callout>
            )}

            {round !== null && !refusal ? (
                <DecisionForm data={data} onDecided={onDecided} />
            ) : refusal ? (
                <Callout tone="neutral">{refusal}</Callout>
            ) : null}

            {(data.finalNotValidated || data.followUp) && <FollowUp data={data} />}
        </div>
    );
}

function RecordingSection({ data }: { data: SasMeetingReview }) {
    const { meeting } = data;
    const [showTranscript, setShowTranscript] = useState(false);
    if (!meeting.hasRecording || !meeting.recordingSrc) {
        return (
            <Callout tone="warning" title="Aucun enregistrement joint">
                Sans enregistrement, ce RDV n&apos;entre pas au sas. Il ne peut être que non validé, motif « enregistrement manquant ».
            </Callout>
        );
    }
    return (
        <div className={SECTION}>
            <p className={SECTION_TITLE}>
                <Headphones className="size-4" aria-hidden /> Enregistrement
            </p>
            <CallPlayer key={meeting.recordingSrc} src={meeting.recordingSrc} downloadName={`rdv-${meeting.id}`} />
            {meeting.transcription?.trim() ? (
                <div className="mt-3">
                    <button
                        type="button"
                        className={cn("text-[12px] font-medium text-primary-700 hover:underline", FOCUS_RING)}
                        aria-expanded={showTranscript}
                        onClick={() => setShowTranscript((v) => !v)}
                    >
                        {showTranscript ? "Masquer la transcription" : "Lire la transcription"}
                    </button>
                    {showTranscript && (
                        <pre className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-control bg-surface-2 p-3 font-sans text-[12px] leading-relaxed text-ink-2">
                            {meeting.transcription}
                        </pre>
                    )}
                </div>
            ) : (
                <p className="mt-2 text-[12px] text-ink-3">Pas de transcription : jugez à l&apos;écoute.</p>
            )}
        </div>
    );
}

function PastReview({ review, many }: { review: SasMeetingReview["reviews"][number]; many: boolean }) {
    return (
        <div className={SECTION}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-ink">
                    {review.round === 2 ? "Seconde écoute" : "Première écoute"}
                    {many ? `, décision ${review.attempt}` : ""}
                    <span className="ml-1 font-normal text-ink-3">
                        · {review.reviewer?.name ?? "—"} · {formatDateTime(review.createdAt)}
                    </span>
                </p>
                <VerdictChip verdict={review.verdict as SasVerdictValue} />
            </div>
            {review.reasonLabel && <p className="mt-2 text-[13px] text-ink-2">Motif : {review.reasonLabel}</p>}
            {review.criteria.length > 0 && (
                <ul className="mt-2 space-y-1">
                    {review.criteria.map((c) => (
                        <li key={c.criterionId} className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                            <span className={cn(CHIP, CHECK_TONE[c.check])}>{CHECK_LABELS[c.check]}</span>
                            <span>{c.label}</span>
                            {typeof c.atSecond === "number" && <span className="text-ink-3">à {formatClock(c.atSecond)}</span>}
                            {c.note && <span className="text-ink-3">— {c.note}</span>}
                        </li>
                    ))}
                </ul>
            )}
            {review.excerpt && (
                <blockquote className="mt-2 border-l-2 border-line pl-3 text-[12px] italic text-ink-2">
                    {review.excerpt}
                    {typeof review.excerptAt === "number" && <span className="not-italic text-ink-3"> (à {formatClock(review.excerptAt)})</span>}
                </blockquote>
            )}
            {review.advice && <p className="mt-2 text-[12px] text-ink-2">Conseil : {review.advice}</p>}
            {review.verdict === "TO_COMPLETE" && (
                review.completedAt ? (
                    <p className="mt-2 rounded-control bg-surface-2 px-3 py-2 text-[12px] text-ink-2">
                        Complété par le SDR le {formatDateTime(review.completedAt)}
                        {review.completionNote ? ` : « ${review.completionNote} »` : ""}
                    </p>
                ) : (
                    <p className="mt-2 text-[12px] text-ink-3">Pas de retour du SDR.</p>
                )
            )}
        </div>
    );
}

function DecisionForm({ data, onDecided }: { data: SasMeetingReview; onDecided?: (s: string) => void }) {
    const { meeting, grille, round } = data;
    const mandatory = useMemo(() => grille?.criteria ?? [], [grille]);
    const [judgements, setJudgements] = useState<Record<string, Judgement>>(() =>
        Object.fromEntries(mandatory.map((c) => [c.id, { check: null, note: "", at: "" }])),
    );
    const [verdict, setVerdict] = useState<SasVerdictValue | null>(meeting.hasRecording ? null : "NOT_VALIDATED");
    const [reason, setReason] = useState<SasReasonValue | "">(meeting.hasRecording ? "" : "NO_RECORDING");
    const [excerpt, setExcerpt] = useState("");
    const [excerptAt, setExcerptAt] = useState("");
    const [advice, setAdvice] = useState("");
    const [tried, setTried] = useState(false);
    const record = useRecordSasReview(meeting.id);

    const allMet = mandatory.length > 0 && mandatory.every((c) => judgements[c.id]?.check === "MET");
    const validatedBlocked = !meeting.hasRecording || !grille || !allMet;

    const input = {
        verdict: verdict ?? "NOT_VALIDATED",
        reason: verdict === "VALIDATED" ? null : (reason || null),
        criteria: meeting.hasRecording
            ? mandatory
                .filter((c) => judgements[c.id]?.check)
                .map((c) => ({
                    criterionId: c.id,
                    check: judgements[c.id].check as CriterionCheck,
                    note: judgements[c.id].note.trim() || null,
                    atSecond: parseClock(judgements[c.id].at),
                }))
            : [],
        excerpt: excerpt.trim() || null,
        excerptAt: parseClock(excerptAt),
        advice: advice.trim() || null,
    };
    const local = verdict
        ? validateReview(input, {
            mandatory: grille ? mandatory.map((c) => ({ id: c.id, label: c.label })) : null,
            hasRecording: meeting.hasRecording,
            round: (round ?? 1) as 1 | 2,
        })
        : null;

    const submit = () => {
        setTried(true);
        if (!verdict || !local?.ok) return;
        record.mutate(input, { onSuccess: (res) => onDecided?.(res.meeting.confirmationStatus) });
    };

    const setJ = (id: string, patch: Partial<Judgement>) =>
        setJudgements((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

    const verdicts: SasVerdictValue[] = round === 2 ? ["VALIDATED", "NOT_VALIDATED"] : ["VALIDATED", "TO_COMPLETE", "NOT_VALIDATED"];
    const reasonOptions = SAS_REASONS.filter((r) => (meeting.hasRecording ? r !== "NO_RECORDING" : r === "NO_RECORDING")).map((r) => ({
        value: r,
        label: REASON_LABELS[r].charAt(0).toUpperCase() + REASON_LABELS[r].slice(1),
    }));

    return (
        <div className="space-y-4">
            {round === 2 && (
                <Callout tone="info" title="Seconde écoute">
                    Elle est définitive. Écoutez l&apos;appel à nouveau sans vous fier à la première décision.
                </Callout>
            )}

            {meeting.hasRecording && grille && (
                <div className={SECTION}>
                    <p className={SECTION_TITLE}>
                        <ListChecks className="size-4" aria-hidden /> Critères obligatoires
                    </p>
                    <ol className="space-y-3">
                        {mandatory.map((c, i) => {
                            const j = judgements[c.id];
                            return (
                                <li key={c.id} className="rounded-control border border-line p-3">
                                    <p className="text-[13px] font-medium text-ink">
                                        {i + 1}. {c.label}
                                    </p>
                                    {c.guidance && <p className="mt-0.5 text-[12px] text-ink-3">{c.guidance}</p>}
                                    <div role="radiogroup" aria-label={`Jugement : ${c.label}`} className="mt-2 flex flex-wrap gap-1.5">
                                        {CRITERION_CHECKS.map((check) => (
                                            <button
                                                key={check}
                                                type="button"
                                                role="radio"
                                                aria-checked={j?.check === check}
                                                onClick={() => setJ(c.id, { check })}
                                                className={cn(
                                                    CHIP,
                                                    "px-3 py-1",
                                                    j?.check === check ? CHECK_TONE[check] : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                                                    FOCUS_RING,
                                                )}
                                            >
                                                {CHECK_LABELS[check]}
                                            </button>
                                        ))}
                                    </div>
                                    {j?.check && j.check !== "MET" && (
                                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem]">
                                            <Input size="sm" placeholder="Ce qui manque ou contredit" maxLength={500} value={j.note} onChange={(e) => setJ(c.id, { note: e.target.value })} aria-label={`Note : ${c.label}`} />
                                            <Input size="sm" placeholder="à 3:12" value={j.at} onChange={(e) => setJ(c.id, { at: e.target.value })} aria-label={`Moment dans l'enregistrement : ${c.label}`} />
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                </div>
            )}

            <div className={SECTION}>
                <p className={SECTION_TITLE}>
                    <CheckCircle2 className="size-4" aria-hidden /> Décision
                </p>
                <div role="radiogroup" aria-label="Issue" className="flex flex-wrap gap-2">
                    {verdicts.map((v) => {
                        const disabled = (v === "VALIDATED" && validatedBlocked) || (v !== "NOT_VALIDATED" && !meeting.hasRecording) || (v === "TO_COMPLETE" && !grille);
                        return (
                            <button
                                key={v}
                                type="button"
                                role="radio"
                                aria-checked={verdict === v}
                                disabled={disabled}
                                onClick={() => {
                                    setVerdict(v);
                                    if (v === "VALIDATED") setReason("");
                                }}
                                className={cn(
                                    CHIP,
                                    "px-3 py-1.5 text-[13px]",
                                    verdict === v ? VERDICT_TONE[v] : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                                    "disabled:cursor-not-allowed disabled:opacity-50",
                                    FOCUS_RING,
                                )}
                            >
                                {VERDICT_LABELS[v]}
                            </button>
                        );
                    })}
                </div>
                {validatedBlocked && meeting.hasRecording && grille && (
                    <p className="mt-2 text-[12px] text-ink-3">« Validé » est possible quand chaque critère obligatoire est conforme.</p>
                )}

                {verdict && verdict !== "VALIDATED" && (
                    <div className="mt-3">
                        <Select label="Motif" options={reasonOptions} value={reason} onChange={(v) => setReason(v as SasReasonValue)} placeholder="Choisir un motif" />
                    </div>
                )}

                {verdict && meeting.hasRecording && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7rem]">
                        <Textarea
                            label={verdict === "NOT_VALIDATED" ? "Extrait de l'appel" : "Extrait de l'appel (facultatif)"}
                            rows={3}
                            maxLength={EXCERPT_MAX}
                            value={excerpt}
                            onChange={(e) => setExcerpt(e.target.value)}
                            placeholder="Ce qui a été dit, cité de l'enregistrement"
                        />
                        <Input label="À" placeholder="5:12" value={excerptAt} onChange={(e) => setExcerptAt(e.target.value)} hint="min:s" />
                    </div>
                )}

                {verdict && verdict !== "VALIDATED" && (
                    <div className="mt-3">
                        <Textarea
                            label="Conseil pour le SDR"
                            rows={3}
                            maxLength={ADVICE_MAX}
                            value={advice}
                            onChange={(e) => setAdvice(e.target.value)}
                            placeholder={verdict === "TO_COMPLETE" ? "Le point à confirmer par un court rappel, et comment le demander" : "Comment faire la prochaine fois"}
                        />
                    </div>
                )}

                {tried && local && !local.ok && (
                    <ul role="alert" className="mt-3 space-y-1 rounded-control bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                        {local.errors.map((e) => <li key={e}>{e}</li>)}
                    </ul>
                )}
                {record.error && (
                    <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                        {record.error instanceof Error ? record.error.message : "La décision n'a pas été enregistrée."}
                    </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[12px] text-ink-3">
                        {verdict === "VALIDATED"
                            ? "Validé : la fiche RDV part au client ; le RDV est facturable et payé au SDR."
                            : verdict === "TO_COMPLETE"
                                ? "À compléter : le SDR a un jour ouvré, puis le RDV revient au sas."
                                : verdict === "NOT_VALIDATED"
                                    ? "Non validé : le SDR reçoit le motif, l'extrait et le conseil. Ni facturé, ni payé."
                                    : "Choisissez une issue."}
                    </p>
                    <Button onClick={submit} isLoading={record.isPending} disabled={!verdict || record.isPending}>
                        Enregistrer la décision
                    </Button>
                </div>
            </div>
        </div>
    );
}

function FollowUp({ data }: { data: SasMeetingReview }) {
    const recorded = data.followUp;
    const draft = data.followUpDraft;
    const [choice, setChoice] = useState<FollowUpChoice | null>(null);
    const [message, setMessage] = useState(() => (draft ? `${draft.subject}\n\n${draft.body}` : ""));
    const [copied, setCopied] = useState(false);
    const save = useRecordSasFollowUp(data.meeting.id);

    if (recorded) {
        return (
            <div className={SECTION}>
                <p className={SECTION_TITLE}>
                    <Lightbulb className="size-4" aria-hidden /> Suite donnée au prospect
                </p>
                <p className="text-[13px] text-ink-2">{recorded.label}</p>
                <p className="mt-1 text-[12px] text-ink-3">
                    Choisie par {recorded.by?.name ?? "—"} le {formatDateTime(recorded.at)}.
                </p>
                {recorded.message && (
                    <pre className="mt-2 whitespace-pre-wrap rounded-control bg-surface-2 p-3 font-sans text-[12px] leading-relaxed text-ink-2">{recorded.message}</pre>
                )}
                {recorded.choice === "HAND_OVER" && (
                    <p className="mt-2 text-[12px] text-ink-3">Le choix est enregistré ; le client ne voit pas encore ce contact dans son espace.</p>
                )}
            </div>
        );
    }

    return (
        <div className={SECTION}>
            <p className={SECTION_TITLE}>
                <Lightbulb className="size-4" aria-hidden /> Suite à donner au prospect
            </p>
            <p className="text-[12px] text-ink-3">
                La décision est définitive. Choisissez l&apos;une des deux suites : rien ne part sans vous, et l&apos;outil n&apos;envoie rien lui-même.
            </p>
            <div role="radiogroup" aria-label="Suite à donner" className="mt-3 flex flex-col gap-2">
                {FOLLOW_UPS.map((f) => (
                    <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={choice === f}
                        onClick={() => setChoice(f)}
                        className={cn(
                            "flex items-center gap-2 rounded-control border px-3 py-2 text-left text-[13px]",
                            choice === f ? "border-primary bg-primary-50 text-ink" : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                            FOCUS_RING,
                        )}
                    >
                        {f === "COURTEOUS_MESSAGE" ? <MessageSquareQuote className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
                        {FOLLOW_UP_LABELS[f]}
                    </button>
                ))}
            </div>

            {choice === "COURTEOUS_MESSAGE" && (
                <div className="mt-3 space-y-2">
                    <Textarea
                        label="Message au prospect, au nom du client"
                        rows={10}
                        maxLength={FOLLOW_UP_MESSAGE_MAX}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        hint="Relisez-le et envoyez-le vous-même ; le texte enregistré est celui-ci."
                    />
                    <Button
                        variant="secondary"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => {
                            void navigator.clipboard.writeText(message).then(() => setCopied(true));
                        }}
                    >
                        <Copy className="size-3.5" aria-hidden /> {copied ? "Copié" : "Copier le message"}
                    </Button>
                </div>
            )}
            {choice === "HAND_OVER" && (
                <p className="mt-3 text-[12px] text-ink-3">Le choix est enregistré ; le client ne verra ce contact dans son espace que plus tard. Le RDV n&apos;est pas facturé.</p>
            )}

            {save.error && (
                <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[12px] text-danger-ink">
                    {save.error instanceof Error ? save.error.message : "La suite n'a pas été enregistrée."}
                </p>
            )}
            <div className="mt-3 flex justify-end">
                <Button
                    size="sm"
                    disabled={!choice || (choice === "COURTEOUS_MESSAGE" && !message.trim()) || save.isPending}
                    isLoading={save.isPending}
                    onClick={() => choice && save.mutate({ followUp: choice, message: choice === "COURTEOUS_MESSAGE" ? message : null })}
                >
                    Enregistrer la suite
                </Button>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-3">
                <AlertTriangle className="size-3.5" aria-hidden /> Une seule suite par RDV : elle ne se modifie pas.
            </p>
        </div>
    );
}

/** Small line for a queue row: when it is due, red once late. */
export function DueLine({ due, late, label = "Avant le" }: { due: string; late?: boolean; label?: string }) {
    return (
        <span className={cn("inline-flex items-center gap-1 text-[12px]", late ? "font-semibold text-danger-ink" : "text-ink-3")}>
            <Clock className="size-3" aria-hidden />
            {label} {formatDateTime(due)}
            {late ? " (en retard)" : ""}
        </span>
    );
}
