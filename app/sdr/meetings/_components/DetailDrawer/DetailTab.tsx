import { useId } from "react";
import {
    ArrowRight,
    Building2,
    CalendarClock,
    Linkedin,
    Mail,
    MapPin,
    Phone,
    Trash2,
    User,
    Video,
    XCircle,
} from "@/components/icons";
import { Button, Textarea } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { getMeetingCancellationLabel } from "@/lib/constants/meetingCancellationReasons";
import { cn } from "@/lib/utils";
import { formatScheduledDate, isCancelledRdv } from "../../_lib/formatters";
import type { Meeting } from "../../_types";
import type { SdrDetailDrawerState } from "../../_hooks/useSdrDetailDrawer";

interface DetailTabProps {
    meeting: Meeting;
    drawer: SdrDetailDrawerState;
    isCancelling: boolean;
    onOpenReschedule: (meeting: Meeting) => void;
    onOpenCancel: (meeting: Meeting) => void;
    onOpenDelete: (meeting: Meeting) => void;
}

export const MEETING_TYPE_LABELS = { VISIO: "Visio", PHYSIQUE: "Physique", TELEPHONIQUE: "Téléphonique" } as const;
export const MEETING_CATEGORY_LABELS = { EXPLORATOIRE: "Exploratoire", BESOIN: "Analyse de besoin" } as const;

const SECTION_TITLE = "text-[13px] font-semibold text-ink-2";
const CARD = "rounded-panel border border-transparent bg-surface p-5 shadow-edge";
const FIELD_LABEL = "mb-1.5 block text-[13px] font-medium text-ink-2";
const LINK_ROW = cn(
    "group flex items-center gap-3 rounded-control border border-transparent p-2.5 shadow-edge transition-colors duration-150 hover:bg-surface-2",
    FOCUS_RING,
);

export function DetailTab({ meeting, drawer, isCancelling, onOpenReschedule, onOpenCancel, onOpenDelete }: DetailTabProps) {
    const {
        editNote, setEditNote,
        editMeetingType, setEditMeetingType,
        editMeetingCategory, setEditMeetingCategory,
        editMeetingAddress, setEditMeetingAddress,
        editMeetingJoinUrl, setEditMeetingJoinUrl,
        editMeetingPhone, setEditMeetingPhone,
    } = drawer;
    const ids = useId();
    const cancelled = isCancelledRdv(meeting);

    return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px]">
            <div className="space-y-6">
                {/* Contact */}
                <section className="space-y-3" aria-labelledby={`${ids}-contact`}>
                    <h3 id={`${ids}-contact`} className={SECTION_TITLE}>Contact</h3>
                    <div className={CARD}>
                        <p className="text-[16px] font-semibold text-ink">
                            {[meeting.contact.firstName, meeting.contact.lastName].filter(Boolean).join(" ") || "Société (sans contact)"}
                        </p>
                        {meeting.contact.title && <p className="mb-4 text-[14px] text-ink-2">{meeting.contact.title}</p>}
                        <div className="space-y-2">
                            {meeting.contact.email && (
                                <a href={`mailto:${meeting.contact.email}`} className={LINK_ROW}>
                                    <Mail className="size-4 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    <span className="text-[14px] text-ink-2">{meeting.contact.email}</span>
                                </a>
                            )}
                            {meeting.contact.phone && (
                                <a href={`tel:${meeting.contact.phone}`} className={LINK_ROW}>
                                    <Phone className="size-4 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    <span className="text-[14px] text-ink-2 tabular-nums">{meeting.contact.phone}</span>
                                </a>
                            )}
                            {meeting.contact.linkedin ? (
                                <a href={meeting.contact.linkedin} target="_blank" rel="noopener noreferrer" className={LINK_ROW}>
                                    <Linkedin className="size-4 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    <span className="text-[14px] text-ink-2">Voir le profil LinkedIn</span>
                                </a>
                            ) : (
                                <p className="flex items-center gap-3 p-2.5 text-[14px] text-ink-3">
                                    <Linkedin className="size-4" absoluteStrokeWidth aria-hidden />
                                    LinkedIn non renseigné
                                </p>
                            )}
                        </div>
                    </div>
                </section>

                {/* Société */}
                <section className="space-y-3" aria-labelledby={`${ids}-company`}>
                    <h3 id={`${ids}-company`} className={SECTION_TITLE}>Société</h3>
                    <div className={CARD}>
                        <div className="mb-4 flex items-center gap-4">
                            <div className="flex size-12 shrink-0 items-center justify-center rounded-control bg-surface-2" aria-hidden>
                                <Building2 className="size-6 text-ink-3" absoluteStrokeWidth />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[16px] font-semibold text-ink">{meeting.contact.company.name}</p>
                                {meeting.contact.company.website && (
                                    <a
                                        href={meeting.contact.company.website}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn("flex items-center gap-1 rounded-control text-[14px] text-primary-700 hover:underline", FOCUS_RING)}
                                    >
                                        {meeting.contact.company.website.replace(/^https?:\/\//, "")}
                                        <ArrowRight className="size-3" absoluteStrokeWidth aria-hidden />
                                    </a>
                                )}
                            </div>
                        </div>
                        <dl className="grid grid-cols-2 gap-3">
                            {[
                                ["Secteur", meeting.contact.company.industry],
                                ["Pays", meeting.contact.company.country],
                                ["Effectif", meeting.contact.company.size],
                            ]
                                .filter(([, v]) => v)
                                .map(([label, value]) => (
                                    <div key={label} className="rounded-control bg-surface-2 p-3">
                                        <dt className="text-[12px] font-medium text-ink-3">{label}</dt>
                                        <dd className="mt-0.5 text-[14px] font-medium text-ink">{value}</dd>
                                    </div>
                                ))}
                        </dl>
                    </div>
                </section>

                {/* Infos du RDV: the place and the note. The date moves through « Reprogrammer le RDV ». */}
                <section className="space-y-3" aria-labelledby={`${ids}-rdv`}>
                    <h3 id={`${ids}-rdv`} className={SECTION_TITLE}>Informations du RDV</h3>
                    <div className={cn(CARD, "space-y-3")}>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div>
                                <label htmlFor={`${ids}-type`} className={FIELD_LABEL}>Format</label>
                                <select
                                    id={`${ids}-type`}
                                    value={editMeetingType}
                                    onChange={(e) => setEditMeetingType(e.target.value as "" | "VISIO" | "PHYSIQUE" | "TELEPHONIQUE")}
                                    className={cn(FIELD_BASE, "h-10 px-3 text-[14px]")}
                                >
                                    <option value="">Non renseigné</option>
                                    <option value="VISIO">Visio</option>
                                    <option value="PHYSIQUE">Physique</option>
                                    <option value="TELEPHONIQUE">Téléphonique</option>
                                </select>
                            </div>
                            <div>
                                <label htmlFor={`${ids}-category`} className={FIELD_LABEL}>Catégorie</label>
                                <select
                                    id={`${ids}-category`}
                                    value={editMeetingCategory}
                                    onChange={(e) => setEditMeetingCategory(e.target.value as "" | "EXPLORATOIRE" | "BESOIN")}
                                    className={cn(FIELD_BASE, "h-10 px-3 text-[14px]")}
                                >
                                    <option value="">Non renseignée</option>
                                    <option value="EXPLORATOIRE">Exploratoire</option>
                                    <option value="BESOIN">Analyse de besoin</option>
                                </select>
                            </div>
                        </div>
                        {(editMeetingType === "PHYSIQUE" || (!editMeetingType && meeting.meetingAddress)) && (
                            <div>
                                <label htmlFor={`${ids}-address`} className={FIELD_LABEL}>Adresse</label>
                                <input
                                    id={`${ids}-address`}
                                    value={editMeetingAddress}
                                    onChange={(e) => setEditMeetingAddress(e.target.value)}
                                    placeholder="Adresse du RDV"
                                    autoComplete="street-address"
                                    className={cn(FIELD_BASE, "h-10 px-3 text-[14px]")}
                                />
                            </div>
                        )}
                        {(editMeetingType === "VISIO" || (!editMeetingType && meeting.meetingJoinUrl)) && (
                            <div>
                                <label htmlFor={`${ids}-url`} className={FIELD_LABEL}>Lien visio</label>
                                <input
                                    id={`${ids}-url`}
                                    type="url"
                                    value={editMeetingJoinUrl}
                                    onChange={(e) => setEditMeetingJoinUrl(e.target.value)}
                                    placeholder="https://"
                                    className={cn(FIELD_BASE, "h-10 px-3 text-[14px]")}
                                />
                            </div>
                        )}
                        {(editMeetingType === "TELEPHONIQUE" || (!editMeetingType && (meeting.meetingPhone || meeting.contact.phone))) && (
                            <div>
                                <label htmlFor={`${ids}-phone`} className={FIELD_LABEL}>Téléphone du RDV</label>
                                <input
                                    id={`${ids}-phone`}
                                    type="tel"
                                    value={editMeetingPhone}
                                    onChange={(e) => setEditMeetingPhone(e.target.value)}
                                    placeholder={meeting.contact.phone ?? "+33"}
                                    className={cn(FIELD_BASE, "h-10 px-3 text-[14px] tabular-nums")}
                                />
                            </div>
                        )}
                        {/* One note per RDV: the one written when it was booked. Clearing it and saving clears it. */}
                        <Textarea
                            label="Note de prise de RDV"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="Contexte, besoin, interlocuteurs présents"
                            rows={4}
                            maxLength={2000}
                            showCount
                        />
                    </div>
                </section>
            </div>

            {/* Right column: summary and the actions on the RDV itself */}
            <div className="space-y-5">
                <section className="space-y-3" aria-labelledby={`${ids}-summary`}>
                    <h3 id={`${ids}-summary`} className={SECTION_TITLE}>Récapitulatif</h3>
                    <dl className={cn(CARD, "space-y-4")}>
                        <div>
                            <dt className="mb-0.5 text-[12px] font-medium text-ink-3">Date et heure</dt>
                            <dd className="font-semibold text-ink tabular-nums">{formatScheduledDate(meeting)}</dd>
                        </div>
                        <div>
                            <dt className="mb-0.5 text-[12px] font-medium text-ink-3">Statut</dt>
                            <dd className="font-semibold text-ink">
                                {cancelled ? "Annulé" : "Pris"}
                                {!cancelled && meeting.confirmationStatus === "CONFIRMED" && (
                                    <span className="ml-1 font-normal text-ink-2">, confirmé par le client</span>
                                )}
                            </dd>
                            {cancelled && meeting.cancellationReason && (
                                <dd className="mt-1 text-[12px] text-ink-2">Raison : {getMeetingCancellationLabel(meeting.cancellationReason)}</dd>
                            )}
                        </div>
                        <div className="space-y-2 border-t border-line pt-3">
                            <dt className="text-[12px] font-medium text-ink-3">Lieu</dt>
                            <dd className="flex items-center gap-2 text-[14px] text-ink-2">
                                {editMeetingType === "VISIO" && <><Video className="size-4 shrink-0 text-primary-600" absoluteStrokeWidth aria-hidden /><span>Visio</span></>}
                                {editMeetingType === "PHYSIQUE" && <><User className="size-4 shrink-0 text-primary-600" absoluteStrokeWidth aria-hidden /><span>Physique{editMeetingAddress ? ` (${editMeetingAddress})` : ""}</span></>}
                                {editMeetingType === "TELEPHONIQUE" && <><Phone className="size-4 shrink-0 text-primary-600" absoluteStrokeWidth aria-hidden /><span>Téléphonique</span></>}
                                {!editMeetingType && <span className="text-ink-3">Type non renseigné</span>}
                            </dd>
                            {editMeetingType === "VISIO" && editMeetingJoinUrl && (
                                <dd>
                                    <a href={editMeetingJoinUrl} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-2 rounded-control bg-primary px-3 py-2 text-[14px] font-medium text-primary-fg hover:bg-primary-hover", FOCUS_RING)}>
                                        <Video className="size-4" absoluteStrokeWidth aria-hidden /> Rejoindre
                                    </a>
                                </dd>
                            )}
                            {editMeetingType === "PHYSIQUE" && editMeetingAddress && (
                                <dd>
                                    <a href={`https://maps.google.com/?q=${encodeURIComponent(editMeetingAddress)}`} target="_blank" rel="noopener noreferrer" className={LINK_ROW}>
                                        <MapPin className="size-4" absoluteStrokeWidth aria-hidden /> <span className="text-[14px]">Itinéraire</span>
                                    </a>
                                </dd>
                            )}
                            {editMeetingType === "TELEPHONIQUE" && (editMeetingPhone || meeting.contact.phone) && (
                                <dd>
                                    <a href={`tel:${editMeetingPhone || meeting.contact.phone}`} className={LINK_ROW}>
                                        <Phone className="size-4" absoluteStrokeWidth aria-hidden /> <span className="text-[14px]">Appeler</span>
                                    </a>
                                </dd>
                            )}
                        </div>
                    </dl>
                </section>

                {meeting.mission && (
                    <section className="space-y-3" aria-labelledby={`${ids}-mission`}>
                        <h3 id={`${ids}-mission`} className={SECTION_TITLE}>Mission</h3>
                        <div className={cn(CARD, "space-y-1 p-4")}>
                            <p className="text-[14px] font-medium text-ink">{meeting.mission.name}</p>
                            {meeting.mission.client && <p className="text-[13px] text-ink-3">Client {meeting.mission.client.name}</p>}
                        </div>
                    </section>
                )}

                <section className="space-y-2" aria-label="Actions sur le RDV">
                    {!cancelled && (
                        <>
                            <Button type="button" variant="secondary" onClick={() => onOpenReschedule(meeting)} className="w-full justify-center gap-2">
                                <CalendarClock className="size-4" absoluteStrokeWidth aria-hidden />
                                Reprogrammer le RDV
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => onOpenCancel(meeting)}
                                isLoading={isCancelling}
                                disabled={isCancelling}
                                className="w-full justify-center gap-2 text-danger-ink hover:bg-danger-soft"
                            >
                                <XCircle className="size-4" absoluteStrokeWidth aria-hidden />
                                Annuler le RDV
                            </Button>
                        </>
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => onOpenDelete(meeting)}
                        className="w-full justify-center gap-2 text-ink-3 hover:bg-danger-soft hover:text-danger-ink"
                    >
                        <Trash2 className="size-4" absoluteStrokeWidth aria-hidden />
                        Supprimer le RDV
                    </Button>
                </section>
            </div>
        </div>
    );
}
