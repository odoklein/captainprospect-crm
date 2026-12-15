"use client";

import { DateTimePicker } from "@/components/ui/DateTimePicker";
import { useState, useEffect, useRef } from "react";
import { Drawer, Button, Input, Select, useToast } from "@/components/ui";
import { FIELD_BASE } from "@/components/ui/recipes";
import { CALL_STATUSES, callStatus } from "@/lib/statuses/catalog";
import { ACTION_RESULT_LABELS } from "@/lib/types";
import { displayPhone } from "@/lib/sdr-queue/display";
import { relativeDay } from "./ProspectFiche";
import {
    User,
    Mail,
    Phone,
    Linkedin,
    Briefcase,
    Building2,
    Edit,
    Check,
    Copy,
    ExternalLink,
    AlertCircle,
    Clock,
    CheckCircle,
    Send,
    PhoneCall,
    Loader2,
    Calendar,
    Plus,
    Trash2,
    Video,
    MapPin,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { BookingDrawer } from "@/components/sdr/BookingDrawer";
import { QuickEmailModal } from "@/components/email/QuickEmailModal";
import { EmailHistoryPanel } from "@/components/email/EmailHistoryPanel";
import { GooglePhoneSuggestion } from "@/components/enrichment/GooglePhoneSuggestion";
import { hasUsablePhone } from "@/lib/phone-utils";

// ============================================
// TYPES
// ============================================

interface Contact {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    additionalPhones?: string[] | null;
    additionalEmails?: string[] | null;
    title: string | null;
    linkedin: string | null;
    status: "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";
    companyId: string;
    companyName?: string;
    companyPhone?: string | null;
    missionId?: string;
}

interface ContactDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    contact: Contact | null;
    onUpdate?: (contact: Contact) => void;
    onCreate?: (contact: Contact & { companyName: string }) => void;
    isManager?: boolean;
    listId?: string;
    companies?: Array<{ id: string; name: string }>;
    isCreating?: boolean;
    enableGooglePhoneLookup?: boolean;
}

// ============================================
// STATUS CONFIG
// ============================================

const STATUS_CONFIG = {
    INCOMPLETE: { label: "Incomplet", color: "text-danger-ink", bg: "bg-danger-soft", borderColor: "border-danger-line", icon: AlertCircle },
    PARTIAL: { label: "Partiel", color: "text-warning-ink", bg: "bg-warning-soft", borderColor: "border-warning-line", icon: Clock },
    ACTIONABLE: { label: "Actionnable", color: "text-success-ink", bg: "bg-success-soft", borderColor: "border-success-line", icon: CheckCircle },
};

// ============================================
// SMALL BUILDING BLOCKS
// ============================================

/** Icon button living at the end of an info row. */
const ROW_ICON_BTN =
    "grid size-8 shrink-0 place-items-center rounded-md text-ink-4 transition-colors hover:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** Copies `text`; swaps to a check for a moment so the click is acknowledged. */
function CopyButton({ text, label }: { text: string; label: string }) {
    const [done, setDone] = useState(false);
    useEffect(() => {
        if (!done) return;
        const t = setTimeout(() => setDone(false), 1400);
        return () => clearTimeout(t);
    }, [done]);
    return (
        <button
            type="button"
            onClick={() => {
                void navigator.clipboard?.writeText(text);
                setDone(true);
            }}
            aria-label={done ? "Copié" : `Copier ${label}`}
            title={done ? "Copié" : `Copier ${label}`}
            className={cn(
                ROW_ICON_BTN,
                // Hidden until hover only where hover exists; always reachable on touch and by keyboard.
                "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                done && "opacity-100! text-success"
            )}
        >
            {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        </button>
    );
}

function InfoRow({
    icon,
    label,
    actions,
    children,
}: {
    icon: React.ReactNode;
    label: string;
    actions?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className="group flex items-center gap-3 px-3.5 py-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-3">{icon}</span>
            <div className="min-w-0 flex-1">
                <p className="text-[11.5px] leading-4 text-ink-4">{label}</p>
                <div className="truncate text-sm leading-5 text-ink">{children}</div>
            </div>
            {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
        </div>
    );
}

function Missing({ onAdd }: { onAdd?: () => void }) {
    return (
        <span className="inline-flex items-center gap-2 text-ink-4">
            Non renseigné
            {onAdd && (
                <button
                    type="button"
                    onClick={onAdd}
                    className="rounded-md px-1.5 py-0.5 text-[13px] font-medium text-ink-2 hover:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    Ajouter
                </button>
            )}
        </span>
    );
}

/** A list of extra phones / emails: one input per row, delete at the end, add below. */
function RepeaterField({
    label,
    addLabel,
    values,
    type,
    icon,
    onChange,
}: {
    label: string;
    addLabel: string;
    values: string[];
    type: "tel" | "email";
    icon: React.ReactNode;
    onChange: (next: string[]) => void;
}) {
    return (
        <div>
            {values.length > 0 && <p className="mb-1.5 text-[13px] font-medium text-ink-2">{label}</p>}
            <div className="space-y-2">
                {values.map((value, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                        <Input
                            type={type}
                            inputMode={type === "tel" ? "tel" : "email"}
                            autoComplete="off"
                            aria-label={`${label} ${idx + 1}`}
                            value={value}
                            onChange={(e) => onChange(values.map((v, i) => (i === idx ? e.target.value : v)))}
                            icon={icon}
                        />
                        <button
                            type="button"
                            onClick={() => onChange(values.filter((_, i) => i !== idx))}
                            className="grid size-10 shrink-0 place-items-center rounded-control text-ink-4 transition-colors hover:bg-danger-soft hover:text-danger-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                            aria-label={`Supprimer ${label.toLowerCase()} ${idx + 1}`}
                        >
                            <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                    </div>
                ))}
            </div>
            <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange([...values, ""])}
                className={cn("gap-1.5", values.length > 0 && "mt-1.5")}
            >
                <Plus className="h-4 w-4" aria-hidden />
                {addLabel}
            </Button>
        </div>
    );
}

// ============================================
// CONTACT DRAWER COMPONENT
// ============================================

export function ContactDrawer({
    isOpen,
    onClose,
    contact,
    onUpdate,
    onCreate,
    isManager = false,
    companies = [],
    isCreating = false,
    enableGooglePhoneLookup = false,
}: ContactDrawerProps) {
    const { success, error: showError } = useToast();
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [formData, setFormData] = useState({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        additionalPhones: [] as string[],
        additionalEmails: [] as string[],
        title: "",
        linkedin: "",
    });

    const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
    const [actions, setActions] = useState<Array<{
        id: string;
        result: string;
        note: string | null;
        createdAt: string;
        callbackDate?: string | null;
        campaign?: { name: string };
        sdr?: { id: string; name: string };
    }>>([]);
    const [actionsLoading, setActionsLoading] = useState(false);
    const lastContactIdRef = useRef<string | null>(null);
    const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string; mission?: { channel: string } }>>([]);
    const [campaignsLoading, setCampaignsLoading] = useState(false);
    const [resolvedMissionId, setResolvedMissionId] = useState<string | null>(null);
    const [missionIdLoading, setMissionIdLoading] = useState(false);
    const [newActionResult, setNewActionResult] = useState<string>("");
    /** « Envoi mail »: classify the call only, the email goes later (no template modal). */
    const [emailClassify, setEmailClassify] = useState(false);
    useEffect(() => setEmailClassify(false), [newActionResult]);
    const [newActionNote, setNewActionNote] = useState("");
    const [newActionSaving, setNewActionSaving] = useState(false);
    const [clientBookingUrl, setClientBookingUrl] = useState<string>("");
    // Commercial owning the list this contact sits in, mission default otherwise.
    // Same rule as the SDR queue: the booking drawer must open on that calendar.
    const [preferredInterlocuteurId, setPreferredInterlocuteurId] = useState<string | null>(null);
    const [preferredInterlocuteurIds, setPreferredInterlocuteurIds] = useState<string[]>([]);
    const [clientInterlocuteurs, setClientInterlocuteurs] = useState<Array<{
        id: string; firstName: string; lastName: string; title?: string;
        emails: Array<{ value: string; label: string; isPrimary: boolean }>;
        phones: Array<{ value: string; label: string; isPrimary: boolean }>;
        bookingLinks: Array<{ label: string; url: string; durationMinutes: number }>;
        isActive: boolean;
    }>>([]);
    const [showBookingDrawer, setShowBookingDrawer] = useState(false);
    const [rdvDate, setRdvDate] = useState("");
    const [meetingType, setMeetingType] = useState<"VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | "">("");
    const [meetingJoinUrl, setMeetingJoinUrl] = useState("");
    const [meetingAddress, setMeetingAddress] = useState("");
    const [meetingPhone, setMeetingPhone] = useState("");
    const [newCallbackDateValue, setNewCallbackDateValue] = useState("");
    const [showQuickEmailModal, setShowQuickEmailModal] = useState(false);
    const [missionName, setMissionName] = useState<string>("");
    const [statusConfig, setStatusConfig] = useState<{ statuses: Array<{ code: string; label: string; requiresNote: boolean; triggersCallback?: boolean }> } | null>(null);

    // Manager controls for booking / callback dates
    const [managerMeetingResult, setManagerMeetingResult] = useState<'MEETING_BOOKED' | 'MEETING_CANCELLED'>('MEETING_BOOKED');
    const [managerMeetingDate, setManagerMeetingDate] = useState('');
    const [managerCallbackDate, setManagerCallbackDate] = useState('');
    const [managerSaving, setManagerSaving] = useState(false);

    const [tab, setTab] = useState<"fiche" | "activite">("fiche");
    const [showAllHistory, setShowAllHistory] = useState(false);

    // A different contact always opens on the Fiche tab, history collapsed.
    useEffect(() => {
        setTab("fiche");
        setShowAllHistory(false);
    }, [contact?.id]);

    const effectiveMissionId = contact?.missionId ?? resolvedMissionId ?? undefined;

    // Resolve missionId when contact has no missionId (e.g. opened from list)
    useEffect(() => {
        if (!contact?.id || isCreating || contact.missionId) {
            setResolvedMissionId(null);
            return;
        }
        setMissionIdLoading(true);
        fetch(`/api/contacts/${contact.id}/mission`)
            .then((res) => res.json())
            .then((json) => {
                if (json.success && json.data?.missionId) {
                    setResolvedMissionId(json.data.missionId);
                } else {
                    setResolvedMissionId(null);
                }
            })
            .catch(() => setResolvedMissionId(null))
            .finally(() => setMissionIdLoading(false));
    }, [contact?.id, contact?.missionId, isCreating]);

    // Fetch campaigns when we have missionId (for "add action" form)
    useEffect(() => {
        if (!effectiveMissionId || isCreating) {
            setCampaigns([]);
            setCampaignsLoading(false);
            return;
        }
        setCampaignsLoading(true);
        fetch(`/api/campaigns?missionId=${effectiveMissionId}&isActive=true&limit=50`)
            .then((res) => res.json())
            .then((json) => {
                if (json.success && Array.isArray(json.data)) {
                    setCampaigns(json.data);
                } else {
                    setCampaigns([]);
                }
            })
            .catch(() => setCampaigns([]))
            .finally(() => setCampaignsLoading(false));
    }, [effectiveMissionId, isCreating]);

    // Fetch client booking URL, interlocuteurs, and mission name (for MEETING_BOOKED and QuickEmailModal)
    useEffect(() => {
        if (!effectiveMissionId || isCreating) {
            setClientBookingUrl("");
            setClientInterlocuteurs([]);
            setMissionName("");
            return;
        }
        fetch(`/api/missions/${effectiveMissionId}`)
            .then((res) => res.json())
            .then((json) => {
                if (json.success && json.data) {
                    setClientBookingUrl(json.data.client?.bookingUrl ?? "");
                    setClientInterlocuteurs(
                        Array.isArray(json.data.client?.interlocuteurs) ? json.data.client.interlocuteurs : []
                    );
                    setMissionName(json.data.name ?? "");
                } else {
                    setClientBookingUrl("");
                    setClientInterlocuteurs([]);
                    setMissionName("");
                }
            })
            .catch(() => {
                setClientBookingUrl("");
                setClientInterlocuteurs([]);
                setMissionName("");
            });
    }, [effectiveMissionId, isCreating]);

    // Commercials of the contact's own company list (mission default otherwise). The
    // page's selected list can be "all lists" or another list, so resolve by company.
    const contactCompanyId = contact?.companyId;
    useEffect(() => {
        setPreferredInterlocuteurId(null);
        setPreferredInterlocuteurIds([]);
        if (!effectiveMissionId || isCreating || !contactCompanyId) return;
        const controller = new AbortController();
        fetch(`/api/missions/${effectiveMissionId}/client-booking?companyId=${encodeURIComponent(contactCompanyId)}`, { signal: controller.signal })
            .then((res) => res.json())
            .then((json) => {
                if (!json.success) return;
                const ids: string[] = Array.isArray(json.data?.preferredInterlocuteurIds) ? json.data.preferredInterlocuteurIds : [];
                setPreferredInterlocuteurIds(ids);
                setPreferredInterlocuteurId(ids[0] ?? json.data?.preferredInterlocuteurId ?? null);
            })
            .catch(() => {});
        return () => controller.abort();
    }, [effectiveMissionId, isCreating, contactCompanyId]);

    // Fetch status config when mission is available
    useEffect(() => {
        if (!effectiveMissionId) {
            setStatusConfig(null);
            return;
        }
        fetch(`/api/config/action-statuses?missionId=${effectiveMissionId}`)
            .then((res) => res.json())
            .then((json) => {
                if (json.success && json.data?.statuses) {
                    setStatusConfig({ statuses: json.data.statuses });
                } else {
                    setStatusConfig(null);
                }
            })
            .catch(() => setStatusConfig(null));
    }, [effectiveMissionId]);

    const getRequiresNote = (code: string) =>
        statusConfig?.statuses?.find((s) => s.code === code)?.requiresNote ??
        ["INTERESTED", "CALLBACK_REQUESTED", "ENVOIE_MAIL"].includes(code);

    const statusOptions = statusConfig?.statuses?.length
        ? statusConfig.statuses.map((s) => ({ value: s.code, label: s.label, title: callStatus(s.code)?.when }))
        : CALL_STATUSES.map((s) => ({ value: s.code as string, label: s.label, title: s.when }));

    const statusLabels = ACTION_RESULT_LABELS;

    const isCallbackResult = (code: string | null | undefined) => callStatus(code)?.triggersCallback === true;

    // Fetch actions history when drawer opens with a contact
    useEffect(() => {
        if (!isOpen || isCreating || !contact?.id) {
            setActions([]);
            return;
        }
        setActionsLoading(true);
        fetch(`/api/actions?contactId=${contact.id}&limit=20`)
            .then((res) => res.json())
            .then((json) => {
                if (json.success && Array.isArray(json.data)) {
                    setActions(
                        (json.data as Array<{
                            id: string;
                            result: string;
                            note: string | null;
                            createdAt: string;
                            callbackDate?: string | null;
                            campaign?: { name: string };
                            sdr?: { id: string; name: string };
                        }>).map((a) => ({
                            id: a.id,
                            result: a.result,
                            note: a.note ?? null,
                            createdAt: a.createdAt,
                            callbackDate: a.callbackDate ?? null,
                            campaign: a.campaign,
                            sdr: a.sdr,
                        }))
                    );
                } else {
                    setActions([]);
                }
            })
            .catch(() => setActions([]))
            .finally(() => setActionsLoading(false));
    }, [isOpen, isCreating, contact?.id]);

    // Reset form only when contact *id* changes (not on every parent re-render with new object ref)
    useEffect(() => {
        if (isCreating) {
            lastContactIdRef.current = null;
            setFormData({
                firstName: "",
                lastName: "",
                email: "",
                phone: "",
                additionalPhones: [],
                additionalEmails: [],
                title: "",
                linkedin: "",
            });
            setSelectedCompanyId(companies.length > 0 ? companies[0].id : "");
            setIsEditing(true);
        } else if (contact) {
            const isNewContact = lastContactIdRef.current !== contact.id;
            lastContactIdRef.current = contact.id;
            if (isNewContact) {
                const extraPhones = contact.additionalPhones && Array.isArray(contact.additionalPhones) ? contact.additionalPhones : [];
                const extraEmails = contact.additionalEmails && Array.isArray(contact.additionalEmails) ? contact.additionalEmails : [];
                setFormData({
                    firstName: contact.firstName || "",
                    lastName: contact.lastName || "",
                    email: contact.email || "",
                    phone: contact.phone || "",
                    additionalPhones: extraPhones,
                    additionalEmails: extraEmails,
                    title: contact.title || "",
                    linkedin: contact.linkedin || "",
                });
                setSelectedCompanyId(contact.companyId);
                setIsEditing(false);
            }
        } else {
            lastContactIdRef.current = null;
        }
    }, [contact?.id, isCreating, companies.length]);

    // ============================================
    // SAVE HANDLER
    // ============================================

    const handleSave = async () => {
        if (isCreating) {
            // Create new contact
            if (!selectedCompanyId) {
                showError("Erreur", "Veuillez sélectionner une société");
                return;
            }

            setIsSaving(true);
            try {
                const res = await fetch(`/api/contacts`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        companyId: selectedCompanyId,
                        firstName: formData.firstName || undefined,
                        lastName: formData.lastName || undefined,
                        email: formData.email || undefined,
                        phone: formData.phone || undefined,
                        additionalPhones: formData.additionalPhones?.filter(Boolean).length ? formData.additionalPhones.filter(Boolean) : undefined,
                        additionalEmails: formData.additionalEmails?.filter(Boolean).length ? formData.additionalEmails.filter(Boolean) : undefined,
                        title: formData.title || undefined,
                        linkedin: formData.linkedin || undefined,
                    }),
                });

                const json = await res.json();

                if (json.success) {
                    const companyName = companies.find(c => c.id === selectedCompanyId)?.name || "";
                    const fullName = `${formData.firstName || ""} ${formData.lastName || ""}`.trim();
                    const displayName = fullName || "Contact créé";
                    success("Contact créé", displayName);
                    if (onCreate) {
                        onCreate({
                            ...json.data,
                            companyName,
                        });
                    }
                    onClose();
                } else {
                    showError("Erreur", json.error || "Impossible de créer le contact");
                }
            } catch (err) {
                showError("Erreur", "Impossible de créer le contact");
            } finally {
                setIsSaving(false);
            }
        } else {
            // Update existing contact
            if (!contact) return;

            setIsSaving(true);
            try {
                const payload = {
                    ...formData,
                    additionalPhones: formData.additionalPhones?.filter(Boolean) ?? [],
                    additionalEmails: formData.additionalEmails?.filter(Boolean) ?? [],
                };
                const res = await fetch(`/api/contacts/${contact.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });

                const json = await res.json();

                if (json.success) {
                    success("Contact mis à jour", `${formData.firstName} ${formData.lastName} a été mis à jour`);
                    setIsEditing(false);
                    if (onUpdate) {
                        onUpdate({
                            ...contact,
                            ...formData,
                            additionalPhones: formData.additionalPhones,
                            additionalEmails: formData.additionalEmails,
                        });
                    }
                } else {
                    showError("Erreur", json.error || "Impossible de mettre à jour");
                }
            } catch (err) {
                showError("Erreur", "Impossible de mettre à jour le contact");
            } finally {
                setIsSaving(false);
            }
        }
    };

    // ============================================
    // COPY TO CLIPBOARD
    // ============================================

    const recordAction = async (
        result: string,
        note?: string,
        callbackDate?: string,
        meeting?: { meetingType?: string; meetingAddress?: string; meetingJoinUrl?: string; meetingPhone?: string },
    ) => {
        const campaignId = campaigns[0]?.id;
        if (!contact || !campaignId) return false;
        const selectedCampaign = campaigns[0];
        const channel = (selectedCampaign?.mission?.channel ?? "CALL") as "CALL" | "EMAIL" | "LINKEDIN";
        const res = await fetch("/api/actions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contactId: contact.id,
                campaignId,
                channel: result === "ENVOIE_MAIL" && !emailClassify ? "EMAIL" : channel,
                result,
                note: note || undefined,
                callbackDate: callbackDate || undefined,
                ...(meeting ?? {}),
            }),
        });
        const json = await res.json();
        if (json.success) {
            success("Action enregistrée", "L'action a été ajoutée à l'historique");
            setNewActionNote("");
            setNewActionResult("");
            setNewCallbackDateValue("");
            setActions((prev) => [
                {
                    id: json.data.id,
                    result: json.data.result,
                    note: json.data.note ?? null,
                    createdAt: json.data.createdAt,
                    campaign: json.data.campaign,
                },
                ...prev,
            ]);
            return true;
        }
        showError("Erreur", json.error || "Impossible d'enregistrer l'action");
        return false;
    };

    const handleAddAction = async () => {
        const campaignId = campaigns[0]?.id;
        if (!contact || !campaignId) {
            showError("Erreur", "Aucune campagne disponible pour cette mission");
            return;
        }
        if (!newActionResult) {
            showError("Erreur", "Sélectionnez un résultat");
            return;
        }
        if (newActionResult === "ENVOIE_MAIL" && !emailClassify) {
            setShowQuickEmailModal(true);
            return;
        }
        const noteRequired = getRequiresNote(newActionResult);
        if (noteRequired && !newActionNote.trim()) {
            showError("Erreur", "Une note est requise pour ce résultat");
            return;
        }
        const isRdv = newActionResult === "MEETING_BOOKED";
        if (isRdv && (!rdvDate || !meetingType)) {
            showError("Erreur", "Indiquez la date, l'heure et le type du RDV");
            return;
        }
        if (isRdv && meetingType === "PHYSIQUE" && !meetingAddress.trim()) {
            showError("Erreur", "Indiquez l'adresse du RDV");
            return;
        }
        setNewActionSaving(true);
        try {
            await recordAction(
                newActionResult,
                newActionNote.trim() || undefined,
                isRdv
                    ? new Date(rdvDate).toISOString()
                    : isCallbackResult(newActionResult) && newCallbackDateValue
                        ? new Date(newCallbackDateValue).toISOString()
                        : undefined,
                isRdv
                    ? {
                        meetingType: meetingType || undefined,
                        meetingAddress: meetingType === "PHYSIQUE" ? meetingAddress.trim() : undefined,
                        meetingJoinUrl: meetingType === "VISIO" && meetingJoinUrl.trim() ? meetingJoinUrl.trim() : undefined,
                        meetingPhone: meetingType === "TELEPHONIQUE" ? (meetingPhone || contact.phone || undefined) : undefined,
                    }
                    : undefined
            );
        } catch {
            showError("Erreur", "Impossible d'enregistrer l'action");
        } finally {
            setNewActionSaving(false);
        }
    };

    const handleEmailSent = () => {
        recordAction("MAIL_ENVOYE", "Email envoyé via template");
        setShowQuickEmailModal(false);
    };

    if (!isCreating && !contact) return null;

    const contactStatusConfig = isCreating ? null : STATUS_CONFIG[contact!.status];
    const StatusIcon = contactStatusConfig?.icon;
    const fullName = isCreating ? "Nouveau contact" : `${contact!.firstName || ""} ${contact!.lastName || ""}`.trim() || "Sans nom";

    // Latest meeting / callback actions for manager controls
    const latestMeetingAction = actions.find(
        (a) => a.result === "MEETING_BOOKED" || a.result === "MEETING_CANCELLED"
    );
    const latestCallbackAction = actions.find((a) => isCallbackResult(a.result));

    const getDateTimeLocalValue = (iso?: string | null) => {
        if (!iso) return "";
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return "";
        return d.toISOString().slice(0, 16);
    };

    const defaultMeetingDateInput = latestMeetingAction
        ? getDateTimeLocalValue(latestMeetingAction.callbackDate || latestMeetingAction.createdAt)
        : "";
    const defaultCallbackDateInput = latestCallbackAction
        ? getDateTimeLocalValue(latestCallbackAction.callbackDate || latestCallbackAction.createdAt)
        : "";

    const effectiveMeetingInput = managerMeetingDate || defaultMeetingDateInput;
    const effectiveCallbackInput = managerCallbackDate || defaultCallbackDateInput;

    const handleManagerSave = async () => {
        if (!contact) return;
        const meetingAction = latestMeetingAction;
        const callbackAction = latestCallbackAction;
        if (!meetingAction && !callbackAction) {
            return;
        }

        setManagerSaving(true);
        try {
            if (meetingAction) {
                const payload: any = {};
                const inputValue = effectiveMeetingInput;
                if (inputValue) {
                    payload.callbackDate = new Date(inputValue).toISOString();
                }
                payload.result = managerMeetingResult || (meetingAction.result as 'MEETING_BOOKED' | 'MEETING_CANCELLED');

                const res = await fetch(`/api/actions/${meetingAction.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                const json = await res.json();
                if (!json.success) {
                    showError("Erreur", json.error || "Impossible de mettre à jour le rendez-vous");
                }
            } else if (callbackAction) {
                const payload: any = {};
                const inputValue = effectiveCallbackInput;
                if (inputValue) {
                    payload.callbackDate = new Date(inputValue).toISOString();
                }
                const res = await fetch(`/api/actions/${callbackAction.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                const json = await res.json();
                if (!json.success) {
                    showError("Erreur", json.error || "Impossible de mettre à jour le rappel");
                }
            }

            // Refresh actions after update
            if (contact.id) {
                setActionsLoading(true);
                fetch(`/api/actions?contactId=${contact.id}&limit=20`)
                    .then((res) => res.json())
                    .then((json) => {
                        if (json.success && Array.isArray(json.data)) {
                            setActions(
                                (json.data as Array<{
                                    id: string;
                                    result: string;
                                    note: string | null;
                                    createdAt: string;
                                    callbackDate?: string | null;
                                    campaign?: { name: string };
                                    sdr?: { id: string; name: string };
                                }>).map((a) => ({
                                    id: a.id,
                                    result: a.result,
                                    note: a.note ?? null,
                                    createdAt: a.createdAt,
                                    callbackDate: a.callbackDate ?? null,
                                    campaign: a.campaign,
                                    sdr: a.sdr,
                                }))
                            );
                        } else {
                            setActions([]);
                        }
                    })
                    .catch(() => setActions([]))
                    .finally(() => setActionsLoading(false));
            }

            success(
                "Mise à jour enregistrée",
                latestMeetingAction ? "Le statut et la date du rendez-vous ont été mis à jour" : "La date de rappel a été mise à jour"
            );
        } catch (err) {
            showError("Erreur", "Impossible de sauvegarder les modifications");
        } finally {
            setManagerSaving(false);
        }
    };

    const isViewing = !isEditing && !isCreating && !!contact;
    const initials =
        ((contact?.firstName?.[0] ?? "") + (contact?.lastName?.[0] ?? "")).toUpperCase() || "?";
    const phoneText = (raw: string) => displayPhone(raw)?.text ?? raw;
    const callNumber = contact ? contact.phone || contact.companyPhone || null : null;
    const extraPhones = (contact?.additionalPhones ?? []).filter(Boolean) as string[];
    const extraEmails = (contact?.additionalEmails ?? []).filter(Boolean) as string[];
    const linkedinHref = contact?.linkedin
        ? contact.linkedin.startsWith("http") ? contact.linkedin : `https://${contact.linkedin}`
        : null;
    const linkedinLabel = contact?.linkedin
        ? contact.linkedin.replace(/^https?:\/\/(www\.)?linkedin\.com\//i, "").replace(/\/$/, "")
        : "";
    const missing: string[] = [];
    if (contact && !contact.phone && !contact.companyPhone && extraPhones.length === 0) missing.push("téléphone");
    if (contact && !contact.email && extraEmails.length === 0) missing.push("email");
    const lastAction = actions[0];
    const openEdit = isManager ? () => setIsEditing(true) : undefined;

    const cancelEdit = () => {
        if (isCreating || !contact) {
            setIsEditing(false);
            onClose();
            return;
        }
        setFormData({
            firstName: contact.firstName || "",
            lastName: contact.lastName || "",
            email: contact.email || "",
            phone: contact.phone || "",
            additionalPhones: contact.additionalPhones ?? [],
            additionalEmails: contact.additionalEmails ?? [],
            title: contact.title || "",
            linkedin: contact.linkedin || "",
        });
        setIsEditing(false);
    };

    const resultDot = (code: string) =>
        code === "MEETING_BOOKED"
            ? "bg-success"
            : code === "MEETING_CANCELLED"
                ? "bg-danger"
                : isCallbackResult(code)
                    ? "bg-warning"
                    : "bg-line-strong";

    const noteRequired = !!newActionResult && getRequiresNote(newActionResult) && !newActionNote.trim();
    const visibleActions = showAllHistory ? actions : actions.slice(0, 6);

    const switchTab = (next: "fiche" | "activite") => {
        setTab(next);
        requestAnimationFrame(() => document.getElementById(`contact-tab-${next}`)?.focus());
    };

    return (
        <Drawer
            isOpen={isOpen}
            onClose={onClose}
            title={isCreating ? "Nouveau contact" : isEditing ? "Modifier le contact" : "Fiche contact"}
            description={isCreating ? "Ajoutez un nouveau contact à une société" : isEditing ? fullName : undefined}
            size="md"
            bodyClassName="overscroll-contain px-5 pb-8 pt-5"
            footer={
                isManager && (
                    <div className="flex items-center justify-end gap-2">
                        {isEditing || isCreating ? (
                            <>
                                <Button type="button" variant="ghost" onClick={cancelEdit} disabled={isSaving}>
                                    Annuler
                                </Button>
                                <Button
                                    type="button"
                                    variant="primary"
                                    onClick={handleSave}
                                    isLoading={isSaving}
                                    disabled={isSaving || (isCreating && !selectedCompanyId)}
                                >
                                    {isSaving ? (isCreating ? "Création…" : "Enregistrement…") : isCreating ? "Créer le contact" : "Enregistrer"}
                                </Button>
                            </>
                        ) : (
                            <Button type="button" variant="secondary" onClick={() => setIsEditing(true)}>
                                <Edit className="mr-2 h-4 w-4" aria-hidden />
                                Modifier
                            </Button>
                        )}
                    </div>
                )
            }
        >
            {/* ───────────── EDIT / CREATE FORM ───────────── */}
            {(isEditing || isCreating) && (
                <form
                    className="space-y-6"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void handleSave();
                    }}
                >
                    <fieldset className="space-y-4">
                        <legend className="mb-3 text-[13px] font-semibold text-ink">Identité</legend>
                        {isCreating && (
                            <Select
                                label="Société *"
                                placeholder="Sélectionner une société…"
                                options={companies.map((c) => ({ value: c.id, label: c.name }))}
                                value={selectedCompanyId}
                                onChange={setSelectedCompanyId}
                            />
                        )}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <Input
                                label="Prénom"
                                autoComplete="off"
                                value={formData.firstName}
                                onChange={(e) => setFormData((prev) => ({ ...prev, firstName: e.target.value }))}
                                icon={<User className="h-4 w-4" aria-hidden />}
                            />
                            <Input
                                label="Nom"
                                autoComplete="off"
                                value={formData.lastName}
                                onChange={(e) => setFormData((prev) => ({ ...prev, lastName: e.target.value }))}
                                icon={<User className="h-4 w-4" aria-hidden />}
                            />
                        </div>
                        <Input
                            label="Poste"
                            autoComplete="off"
                            value={formData.title}
                            onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                            icon={<Briefcase className="h-4 w-4" aria-hidden />}
                        />
                    </fieldset>

                    <fieldset className="space-y-4 border-t border-line-subtle pt-5">
                        <legend className="mb-3 text-[13px] font-semibold text-ink">Coordonnées</legend>
                        <Input
                            label="Téléphone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            value={formData.phone}
                            onChange={(e) => setFormData((prev) => ({ ...prev, phone: e.target.value }))}
                            icon={<Phone className="h-4 w-4" aria-hidden />}
                        />
                        <RepeaterField
                            label="Autres numéros"
                            addLabel="Ajouter un numéro"
                            values={formData.additionalPhones}
                            type="tel"
                            icon={<Phone className="h-4 w-4" aria-hidden />}
                            onChange={(next) => setFormData((prev) => ({ ...prev, additionalPhones: next }))}
                        />
                        <Input
                            label="Email"
                            type="email"
                            autoComplete="off"
                            value={formData.email}
                            onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
                            icon={<Mail className="h-4 w-4" aria-hidden />}
                        />
                        <RepeaterField
                            label="Autres emails"
                            addLabel="Ajouter un email"
                            values={formData.additionalEmails}
                            type="email"
                            icon={<Mail className="h-4 w-4" aria-hidden />}
                            onChange={(next) => setFormData((prev) => ({ ...prev, additionalEmails: next }))}
                        />
                        <Input
                            label="LinkedIn"
                            autoComplete="off"
                            value={formData.linkedin}
                            onChange={(e) => setFormData((prev) => ({ ...prev, linkedin: e.target.value }))}
                            icon={<Linkedin className="h-4 w-4" aria-hidden />}
                        />
                    </fieldset>
                    <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
                </form>
            )}

            {/* ───────────── VIEW MODE ───────────── */}
            {isViewing && contact && (
                <div className="space-y-5">
                    {/* Hero */}
                    <div className="flex items-start gap-4">
                        <div
                            aria-hidden
                            className="grid size-14 shrink-0 place-items-center rounded-full bg-primary-soft text-lg font-semibold text-primary-soft-ink"
                        >
                            {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                            <h3 className="break-words text-xl font-semibold leading-tight tracking-[-0.01em] text-ink">{fullName}</h3>
                            {(contact.title || contact.companyName) && (
                                <p className="mt-0.5 break-words text-sm text-ink-3">
                                    {contact.title}
                                    {contact.title && contact.companyName ? " · " : ""}
                                    {contact.companyName && <span className="text-ink-2">{contact.companyName}</span>}
                                </p>
                            )}
                            <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                                {contactStatusConfig && StatusIcon && (
                                    <span
                                        className={cn(
                                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                                            contactStatusConfig.bg,
                                            contactStatusConfig.borderColor,
                                            contactStatusConfig.color
                                        )}
                                    >
                                        <StatusIcon className="h-3.5 w-3.5" aria-hidden />
                                        {contactStatusConfig.label}
                                    </span>
                                )}
                                {missing.length > 0 && (
                                    <span className="text-xs text-ink-3">Manque : {missing.join(", ")}</span>
                                )}
                            </div>
                            {lastAction && (
                                <p className="mt-2 text-xs text-ink-3">
                                    Dernier échange · <span className="text-ink-2">{statusLabels[lastAction.result] ?? lastAction.result}</span>
                                    {" · "}
                                    {relativeDay(lastAction.createdAt)}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Primary actions */}
                    {(callNumber || contact.email || linkedinHref) && (
                        <div className="flex flex-wrap gap-2">
                            {callNumber && (
                                <a
                                    href={`tel:${callNumber}`}
                                    className="inline-flex h-11 min-w-0 flex-[2_1_14rem] items-center justify-center gap-2.5 rounded-control bg-primary px-4 text-sm font-semibold text-primary-fg shadow-primary transition-colors hover:bg-primary-hover active:bg-primary-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                                >
                                    <PhoneCall className="h-4 w-4 shrink-0" aria-hidden />
                                    <span className="truncate">
                                        {contact.phone ? "Appeler" : "Appeler la société"}
                                        <span className="ml-2 font-normal tabular-nums opacity-80">{phoneText(callNumber)}</span>
                                    </span>
                                </a>
                            )}
                            {contact.email && (
                                <button
                                    type="button"
                                    onClick={() => setShowQuickEmailModal(true)}
                                    title="Envoyer un email depuis la boîte de la mission, avec un modèle"
                                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-sm font-medium text-ink shadow-2xs transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                >
                                    <Send className="h-4 w-4 text-ink-3" aria-hidden />
                                    Email
                                </button>
                            )}
                            {linkedinHref && (
                                <a
                                    href={linkedinHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-sm font-medium text-ink shadow-2xs transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                >
                                    <Linkedin className="h-4 w-4 text-ink-3" aria-hidden />
                                    LinkedIn
                                </a>
                            )}
                        </div>
                    )}

                    {/* Tabs */}
                    <div
                        role="tablist"
                        aria-label="Sections de la fiche"
                        className="sticky top-0 z-10 -mx-5 flex gap-5 border-b border-line-subtle bg-surface px-5"
                        onKeyDown={(e) => {
                            if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
                                e.preventDefault();
                                switchTab(
                                    e.key === "Home" ? "fiche" : e.key === "End" ? "activite" : tab === "fiche" ? "activite" : "fiche"
                                );
                            }
                        }}
                    >
                        {(
                            [
                                { id: "fiche", label: "Fiche" },
                                { id: "activite", label: "Activité", count: actions.length },
                            ] as const
                        ).map((t) => (
                            <button
                                key={t.id}
                                id={`contact-tab-${t.id}`}
                                type="button"
                                role="tab"
                                aria-selected={tab === t.id}
                                aria-controls={`contact-panel-${t.id}`}
                                tabIndex={tab === t.id ? 0 : -1}
                                onClick={() => setTab(t.id)}
                                className={cn(
                                    "relative -mb-px inline-flex h-11 items-center gap-1.5 border-b-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
                                    tab === t.id ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink"
                                )}
                            >
                                {t.label}
                                {"count" in t && t.count > 0 && (
                                    <span className="rounded-full bg-surface-3 px-1.5 text-[11px] tabular-nums leading-5 text-ink-3">{t.count}</span>
                                )}
                            </button>
                        ))}
                    </div>

                    {/* ── Tab: Fiche ── */}
                    {tab === "fiche" && (
                        <div id="contact-panel-fiche" role="tabpanel" aria-labelledby="contact-tab-fiche" className="space-y-5">
                            <section aria-label="Coordonnées" className="divide-y divide-line-subtle rounded-panel border border-line bg-surface">
                                <InfoRow
                                    icon={<Phone className="h-4 w-4" aria-hidden />}
                                    label={contact.phone || !contact.companyPhone ? "Téléphone" : "Téléphone société"}
                                    actions={callNumber ? <CopyButton text={callNumber} label="le numéro" /> : undefined}
                                >
                                    {callNumber ? (
                                        <a href={`tel:${callNumber}`} className="font-medium tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                            {phoneText(callNumber)}
                                        </a>
                                    ) : (
                                        <Missing onAdd={openEdit} />
                                    )}
                                </InfoRow>
                                {extraPhones.map((num, idx) => (
                                    <InfoRow
                                        key={`p-${idx}`}
                                        icon={<Phone className="h-4 w-4" aria-hidden />}
                                        label="Autre numéro"
                                        actions={<CopyButton text={num} label="le numéro" />}
                                    >
                                        <a href={`tel:${num}`} className="tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                            {phoneText(num)}
                                        </a>
                                    </InfoRow>
                                ))}
                                <InfoRow
                                    icon={<Mail className="h-4 w-4" aria-hidden />}
                                    label="Email"
                                    actions={contact.email ? <CopyButton text={contact.email} label="l’email" /> : undefined}
                                >
                                    {contact.email ? (
                                        <a href={`mailto:${contact.email}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                            {contact.email}
                                        </a>
                                    ) : (
                                        <Missing onAdd={openEdit} />
                                    )}
                                </InfoRow>
                                {extraEmails.map((em, idx) => (
                                    <InfoRow
                                        key={`e-${idx}`}
                                        icon={<Mail className="h-4 w-4" aria-hidden />}
                                        label="Autre email"
                                        actions={<CopyButton text={em} label="l’email" />}
                                    >
                                        <a href={`mailto:${em}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                            {em}
                                        </a>
                                    </InfoRow>
                                ))}
                                <InfoRow
                                    icon={<Linkedin className="h-4 w-4" aria-hidden />}
                                    label="LinkedIn"
                                    actions={
                                        linkedinHref ? (
                                            <>
                                                <CopyButton text={contact.linkedin!} label="le lien LinkedIn" />
                                                <a
                                                    href={linkedinHref}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    aria-label="Ouvrir le profil LinkedIn"
                                                    title="Ouvrir le profil"
                                                    className={cn(ROW_ICON_BTN, "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}
                                                >
                                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                                </a>
                                            </>
                                        ) : undefined
                                    }
                                >
                                    {linkedinHref ? (
                                        <a href={linkedinHref} target="_blank" rel="noopener noreferrer" className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                                            {linkedinLabel}
                                        </a>
                                    ) : (
                                        <Missing onAdd={openEdit} />
                                    )}
                                </InfoRow>
                                <InfoRow icon={<Building2 className="h-4 w-4" aria-hidden />} label="Société">
                                    {contact.companyName ? contact.companyName : <Missing />}
                                </InfoRow>
                            </section>

                            {enableGooglePhoneLookup &&
                                !hasUsablePhone(contact.phone, contact.additionalPhones ?? []) &&
                                !hasUsablePhone(contact.companyPhone) && (
                                    <GooglePhoneSuggestion
                                        companyId={contact.companyId}
                                        companyName={contact.companyName || "cette société"}
                                        onApplied={(phone) =>
                                            onUpdate?.({
                                                ...contact,
                                                companyPhone: phone,
                                            })
                                        }
                                    />
                                )}

                            {/* Manager-only: manage booking status & date directly */}
                            {isManager && (latestMeetingAction || latestCallbackAction) && (
                                <section aria-label="Gestion RDV / rappel" className="rounded-panel border border-line bg-surface-2 p-4">
                                    <div className="mb-3 flex items-center gap-2">
                                        <h4 className="text-[13px] font-semibold text-ink">
                                            {latestMeetingAction ? "Rendez-vous" : "Rappel"}
                                        </h4>
                                        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-ink-3">Manager</span>
                                    </div>
                                    {latestMeetingAction ? (
                                        <div className="space-y-3">
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                <div>
                                                    <label htmlFor="contact-mgr-status" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                        Statut
                                                    </label>
                                                    <select
                                                        id="contact-mgr-status"
                                                        className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                                                        value={managerMeetingResult}
                                                        onChange={(e) =>
                                                            setManagerMeetingResult(e.target.value === "MEETING_CANCELLED" ? "MEETING_CANCELLED" : "MEETING_BOOKED")
                                                        }
                                                    >
                                                        <option value="MEETING_BOOKED">RDV confirmé</option>
                                                        <option value="MEETING_CANCELLED">RDV annulé</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label htmlFor="contact-mgr-date" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                        Date et heure
                                                    </label>
                                                    <DateTimePicker
                                                        id="contact-mgr-date"
                                                        allowPastDates
                                                        value={effectiveMeetingInput}
                                                        onChange={setManagerMeetingDate}
                                                    />
                                                </div>
                                            </div>
                                            <div className="flex justify-end">
                                                <Button
                                                    type="button"
                                                    variant="primary"
                                                    size="sm"
                                                    onClick={handleManagerSave}
                                                    isLoading={managerSaving}
                                                    disabled={managerSaving || !effectiveMeetingInput}
                                                >
                                                    Enregistrer
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            <div>
                                                <label htmlFor="contact-mgr-callback" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                    Date et heure du rappel
                                                </label>
                                                <DateTimePicker
                                                    id="contact-mgr-callback"
                                                    className="max-w-xs"
                                                    allowPastDates
                                                    value={effectiveCallbackInput}
                                                    onChange={setManagerCallbackDate}
                                                />
                                            </div>
                                            <div className="flex justify-end">
                                                <Button
                                                    type="button"
                                                    variant="primary"
                                                    size="sm"
                                                    onClick={handleManagerSave}
                                                    isLoading={managerSaving}
                                                    disabled={managerSaving || !effectiveCallbackInput}
                                                >
                                                    Enregistrer la date
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </section>
                            )}
                        </div>
                    )}

                    {/* ── Tab: Activité ── */}
                    {tab === "activite" && (
                        <div id="contact-panel-activite" role="tabpanel" aria-labelledby="contact-tab-activite" className="space-y-7">
                            {/* Composer */}
                            <section aria-label="Nouvelle action" className="rounded-panel border border-line bg-surface p-4">
                                <h4 className="mb-3 text-[13px] font-semibold text-ink">Nouvelle action ou note</h4>
                                {missionIdLoading || campaignsLoading ? (
                                    <div className="flex items-center gap-2 py-3 text-sm text-ink-3" role="status">
                                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                        Chargement…
                                    </div>
                                ) : !effectiveMissionId ? (
                                    <p className="py-2 text-sm text-ink-3">Impossible de charger la mission pour ce contact.</p>
                                ) : campaigns.length === 0 ? (
                                    <p className="py-2 text-sm text-ink-3">Aucune campagne disponible pour cette mission.</p>
                                ) : (
                                    <div className="space-y-4">
                                        <Select
                                            label="Résultat"
                                            placeholder="Sélectionner un résultat…"
                                            options={statusOptions}
                                            value={newActionResult}
                                            onChange={setNewActionResult}
                                        />

                                        {/* Meeting booked: client booking calendar */}
                                        {/* RDV pris: date and format always asked; the client calendar when there is one */}
                                        {newActionResult === "MEETING_BOOKED" && (
                                                <div className="space-y-3.5 rounded-panel bg-surface-2 p-3.5">
                                                    <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                                                        <Calendar className="h-4 w-4 text-ink-3" aria-hidden />
                                                        Rendez-vous
                                                    </div>
                                                    <div>
                                                        <label htmlFor="contact-rdv-date" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                            Date et heure du RDV <span className="text-accent" aria-hidden>*</span>
                                                        </label>
                                                        <DateTimePicker
                                                            id="contact-rdv-date"
                                                            required
                                                            value={rdvDate}
                                                            onChange={setRdvDate}
                                                            placeholder="Choisir date et heure du RDV…"
                                                        />
                                                    </div>
                                                    <div role="group" aria-labelledby="contact-rdv-type-label">
                                                        <p id="contact-rdv-type-label" className="mb-1.5 text-[13px] font-medium text-ink-2">
                                                            Type de RDV <span className="text-accent" aria-hidden>*</span>
                                                        </p>
                                                        <div className="grid grid-cols-3 gap-2">
                                                            {(["VISIO", "PHYSIQUE", "TELEPHONIQUE"] as const).map((type) => (
                                                                <button
                                                                    key={type}
                                                                    type="button"
                                                                    aria-pressed={meetingType === type}
                                                                    onClick={() => setMeetingType(type)}
                                                                    className={cn(
                                                                        "inline-flex h-10 items-center justify-center gap-1.5 rounded-control border text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                                                        meetingType === type
                                                                            ? "border-primary-500 bg-primary-soft text-primary-soft-ink"
                                                                            : "border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-surface-2"
                                                                    )}
                                                                >
                                                                    {type === "VISIO" && <Video className="h-4 w-4" aria-hidden />}
                                                                    {type === "PHYSIQUE" && <MapPin className="h-4 w-4" aria-hidden />}
                                                                    {type === "TELEPHONIQUE" && <Phone className="h-4 w-4" aria-hidden />}
                                                                    {type === "VISIO" && "Visio"}
                                                                    {type === "PHYSIQUE" && "Physique"}
                                                                    {type === "TELEPHONIQUE" && "Téléphone"}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                    {meetingType === "VISIO" && (
                                                        <div>
                                                            <label htmlFor="contact-meeting-join-url" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                                Lien pour rejoindre <span className="font-normal text-ink-4">(optionnel)</span>
                                                            </label>
                                                            <input
                                                                id="contact-meeting-join-url"
                                                                type="url"
                                                                value={meetingJoinUrl}
                                                                onChange={(e) => setMeetingJoinUrl(e.target.value)}
                                                                placeholder="https://…"
                                                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                                                            />
                                                            <p className="mt-1.5 text-xs text-ink-3">
                                                                Rempli automatiquement si le calendrier renvoie un lien après la réservation.
                                                            </p>
                                                        </div>
                                                    )}
                                                    {meetingType === "PHYSIQUE" && (
                                                        <div>
                                                            <label htmlFor="contact-meeting-address" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                                Adresse <span className="text-accent" aria-hidden>*</span>
                                                            </label>
                                                            <input
                                                                id="contact-meeting-address"
                                                                type="text"
                                                                value={meetingAddress}
                                                                onChange={(e) => setMeetingAddress(e.target.value)}
                                                                placeholder="Adresse du rendez-vous"
                                                                required
                                                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                                                            />
                                                        </div>
                                                    )}
                                                    {meetingType === "TELEPHONIQUE" && (
                                                        <div>
                                                            <label htmlFor="contact-meeting-phone" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                                                                Numéro à appeler
                                                            </label>
                                                            <input
                                                                id="contact-meeting-phone"
                                                                type="tel"
                                                                value={meetingPhone || (contact?.phone ?? "")}
                                                                onChange={(e) => setMeetingPhone(e.target.value)}
                                                                placeholder={contact?.phone ?? "Numéro du contact"}
                                                                className={cn(FIELD_BASE, "h-10 px-3 text-sm")}
                                                            />
                                                        </div>
                                                    )}
                                                    {(clientBookingUrl || clientInterlocuteurs.some((i) => (i.bookingLinks?.length ?? 0) > 0)) && (
                                                    <Button
                                                        type="button"
                                                        variant="secondary"
                                                        onClick={() => setShowBookingDrawer(true)}
                                                        disabled={!rdvDate || !meetingType || (meetingType === "PHYSIQUE" && !meetingAddress.trim())}
                                                        className="w-full gap-2"
                                                    >
                                                        <Calendar className="h-4 w-4" aria-hidden />
                                                        Ouvrir le calendrier client
                                                    </Button>
                                                    )}
                                                </div>
                                            )}

                                        {/* Send an email with a template */}
                                        {newActionResult === "ENVOIE_MAIL" && (
                                            <div className="space-y-3 rounded-panel bg-surface-2 p-3.5">
                                                <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                                                    <Send className="h-4 w-4 text-ink-3" aria-hidden />
                                                    Envoyer un email avec template
                                                </div>
                                                <p className="text-xs text-ink-3">
                                                    Choisissez un template et envoyez l’email directement depuis cette fiche.
                                                </p>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <Button
                                                        type="button"
                                                        variant={emailClassify ? "secondary" : "primary"}
                                                        onClick={() => {
                                                            setEmailClassify(false);
                                                            setShowQuickEmailModal(true);
                                                        }}
                                                        className="gap-2"
                                                    >
                                                        <Send className="h-4 w-4" aria-hidden />
                                                        Envoyer maintenant
                                                    </Button>
                                                    <Button type="button" variant={emailClassify ? "primary" : "secondary"} aria-pressed={emailClassify} onClick={() => setEmailClassify(true)}>
                                                        Classer seulement
                                                    </Button>
                                                </div>
                                                {emailClassify && (
                                                    <p className="text-xs text-ink-3">L’appel est classé « Envoi mail » avec votre note. L’email part plus tard.</p>
                                                )}
                                            </div>
                                        )}

                                        {/* Callback date */}
                                        {isCallbackResult(newActionResult) && (
                                            <div className="rounded-panel bg-surface-2 p-3.5">
                                                <label htmlFor="contact-callback-date" className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-ink">
                                                    <Clock className="h-4 w-4 text-ink-3" aria-hidden />
                                                    Date de rappel
                                                    <span className="font-normal text-ink-4">(optionnel)</span>
                                                </label>
                                                <DateTimePicker
                                                    id="contact-callback-date"
                                                    value={newCallbackDateValue}
                                                    onChange={setNewCallbackDateValue}
                                                    placeholder="Choisir la date de rappel…"
                                                />
                                                <p className="mt-1.5 text-xs text-ink-3">Vous pouvez aussi indiquer la date dans la note.</p>
                                            </div>
                                        )}

                                        {(newActionResult !== "ENVOIE_MAIL" || emailClassify) && (
                                            <>
                                                <div>
                                                    <div className="mb-1.5 flex items-baseline justify-between">
                                                        <label htmlFor="contact-action-note" className="text-[13px] font-medium text-ink-2">
                                                            Note
                                                            {newActionResult && getRequiresNote(newActionResult) && (
                                                                <span className="ml-1 text-accent" aria-hidden>*</span>
                                                            )}
                                                        </label>
                                                        {newActionNote.length > 0 && (
                                                            <span className="text-xs tabular-nums text-ink-4">{newActionNote.length}/500</span>
                                                        )}
                                                    </div>
                                                    <textarea
                                                        id="contact-action-note"
                                                        value={newActionNote}
                                                        onChange={(e) => setNewActionNote(e.target.value)}
                                                        placeholder="Ce qui s’est dit, la prochaine étape…"
                                                        rows={3}
                                                        maxLength={500}
                                                        aria-describedby={noteRequired ? "contact-action-note-hint" : undefined}
                                                        className={cn(FIELD_BASE, "resize-none px-3 py-2.5 text-sm")}
                                                    />
                                                    {noteRequired && (
                                                        <p id="contact-action-note-hint" className="mt-1.5 text-xs text-warning-ink">
                                                            Une note est requise pour ce résultat.
                                                        </p>
                                                    )}
                                                </div>
                                                <Button
                                                    type="button"
                                                    variant="primary"
                                                    onClick={handleAddAction}
                                                    disabled={Boolean(newActionSaving || !newActionResult || noteRequired)}
                                                    isLoading={newActionSaving}
                                                    className="w-full"
                                                >
                                                    Enregistrer l’action
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                )}
                            </section>

                            {/* Emails */}
                            <section aria-label="Emails">
                                <h4 className="mb-2.5 text-[13px] font-semibold text-ink">Emails</h4>
                                <EmailHistoryPanel contactId={contact.id} />
                            </section>

                            {/* History timeline */}
                            <section aria-label="Historique des actions">
                                <div className="mb-3 flex items-baseline gap-2">
                                    <h4 className="text-[13px] font-semibold text-ink">Historique</h4>
                                    {actions.length > 0 && <span className="text-xs tabular-nums text-ink-4">{actions.length}</span>}
                                </div>
                                {actionsLoading ? (
                                    <div className="space-y-4" role="status" aria-label="Chargement de l’historique">
                                        {[0, 1, 2].map((i) => (
                                            <div key={i} className="flex gap-3">
                                                <div className="mt-1 size-2.5 shrink-0 animate-pulse rounded-full bg-surface-3" />
                                                <div className="flex-1 space-y-2">
                                                    <div className="h-3.5 w-1/2 animate-pulse rounded bg-surface-3" />
                                                    <div className="h-3 w-3/4 animate-pulse rounded bg-surface-2" />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : actions.length === 0 ? (
                                    <div className="rounded-panel border border-dashed border-line px-4 py-6 text-center">
                                        <p className="text-sm font-medium text-ink-2">Aucune action pour l’instant</p>
                                        <p className="mt-0.5 text-xs text-ink-3">Le premier échange apparaîtra ici.</p>
                                    </div>
                                ) : (
                                    <>
                                        <ol>
                                            {visibleActions.map((a, i) => (
                                                <li key={a.id} className="relative pb-5 pl-6 last:pb-0">
                                                    {i < visibleActions.length - 1 && (
                                                        <span aria-hidden className="absolute bottom-0 left-[4.5px] top-3.5 w-px bg-line" />
                                                    )}
                                                    <span
                                                        aria-hidden
                                                        className={cn("absolute left-0 top-[5px] size-2.5 rounded-full ring-4 ring-surface", resultDot(a.result))}
                                                    />
                                                    <div className="flex items-baseline justify-between gap-3">
                                                        <span className="min-w-0 text-sm font-medium text-ink">{statusLabels[a.result] ?? a.result}</span>
                                                        <time
                                                            dateTime={a.createdAt}
                                                            title={new Date(a.createdAt).toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" })}
                                                            className="shrink-0 text-xs text-ink-3"
                                                        >
                                                            {relativeDay(a.createdAt)}
                                                        </time>
                                                    </div>
                                                    {(a.sdr?.name || a.campaign?.name) && (
                                                        <p className="mt-0.5 text-xs text-ink-3">
                                                            {[a.sdr?.name, a.campaign?.name].filter(Boolean).join(" · ")}
                                                        </p>
                                                    )}
                                                    {a.callbackDate && (
                                                        <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-ink">
                                                            <Clock className="h-3 w-3" aria-hidden />
                                                            {isCallbackResult(a.result) ? "Rappel" : "Prévu"} le{" "}
                                                            {new Date(a.callbackDate).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                                                        </p>
                                                    )}
                                                    {a.note && (
                                                        <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-surface-2 px-3 py-2 text-[13px] leading-5 text-ink-2">
                                                            {a.note}
                                                        </p>
                                                    )}
                                                </li>
                                            ))}
                                        </ol>
                                        {actions.length > 6 && (
                                            <button
                                                type="button"
                                                onClick={() => setShowAllHistory((v) => !v)}
                                                aria-expanded={showAllHistory}
                                                className="mt-4 rounded-md px-2 py-1 text-[13px] font-medium text-ink-2 hover:bg-surface-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                            >
                                                {showAllHistory ? "Réduire" : `Voir les ${actions.length - 6} autres`}
                                            </button>
                                        )}
                                    </>
                                )}
                            </section>
                        </div>
                    )}
                </div>
            )}

            {/* Quick Email Modal (ENVOIE_MAIL) */}
            {!isCreating && contact && (
                <QuickEmailModal
                    isOpen={showQuickEmailModal}
                    onClose={() => setShowQuickEmailModal(false)}
                    onSent={handleEmailSent}
                    contact={{
                        id: contact.id,
                        firstName: contact.firstName,
                        lastName: contact.lastName,
                        email: contact.email,
                        title: contact.title,
                        company: contact.companyId && contact.companyName ? { id: contact.companyId, name: contact.companyName } : undefined,
                    }}
                    missionId={effectiveMissionId ?? undefined}
                    missionName={missionName || undefined}
                />
            )}

            {/* Booking drawer (MEETING_BOOKED) */}
            {!isCreating && contact && (clientBookingUrl || clientInterlocuteurs.some((i) => (i.bookingLinks?.length ?? 0) > 0)) && (
                <BookingDrawer
                    isOpen={showBookingDrawer}
                    onClose={() => setShowBookingDrawer(false)}
                    bookingUrl={clientBookingUrl || ""}
                    contactId={contact.id}
                    contactName={`${contact.firstName || ""} ${contact.lastName || ""}`.trim() || "Contact"}
                    contactInfo={{
                        firstName: contact.firstName,
                        lastName: contact.lastName,
                        email: contact.email,
                        phone: contact.phone,
                        title: contact.title,
                        companyName: contact.companyName ?? undefined,
                    }}
                    rdvDate={rdvDate ? new Date(rdvDate).toISOString() : undefined}
                    meetingType={meetingType || undefined}
                    meetingAddress={meetingType === "PHYSIQUE" ? meetingAddress : undefined}
                    meetingJoinUrl={meetingType === "VISIO" ? meetingJoinUrl : undefined}
                    meetingPhone={meetingType === "TELEPHONIQUE" ? (meetingPhone || contact.phone || undefined) : undefined}
                    interlocuteurs={clientInterlocuteurs}
                    preferredInterlocuteurId={preferredInterlocuteurId}
                    preferredInterlocuteurIds={preferredInterlocuteurIds}
                    onBookingSuccess={() => {
                        setShowBookingDrawer(false);
                        setRdvDate("");
                        setMeetingType("");
                        setMeetingJoinUrl("");
                        setMeetingAddress("");
                        setMeetingPhone("");
                        fetch(`/api/actions?contactId=${contact.id}&limit=20`)
                            .then((res) => res.json())
                            .then((json) => {
                                if (json.success && Array.isArray(json.data)) {
                                    setActions(
                                        (json.data as Array<{ id: string; result: string; note: string | null; createdAt: string; callbackDate?: string | null; campaign?: { name: string }; sdr?: { id: string; name: string } }>).map(
                                            (a) => ({
                                                id: a.id,
                                                result: a.result,
                                                note: a.note ?? null,
                                                createdAt: a.createdAt,
                                                callbackDate: a.callbackDate ?? null,
                                                campaign: a.campaign,
                                                sdr: a.sdr,
                                            })
                                        )
                                    );
                                }
                            });
                    }}
                />
            )}
        </Drawer>
    );
}

export default ContactDrawer;
