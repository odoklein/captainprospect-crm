"use client";

/**
 * ============================================================
 * CLIENT SESSIONS — create, edit and follow a client's sessions
 * ============================================================
 * Lives in the « Suivi » tab of the client drawer
 * (components/drawers/ClientDrawer.tsx).
 *
 *   - Leexi transcription (or pasted text) → AI compte rendu + summary e-mail
 *   - Session list with search, type filter and per-task follow-up
 *   - Session → project
 * ============================================================
 */

import { DateInput } from "@/components/ui/DateInput";
import { useState, useEffect } from "react";
import {
    Card,
    Button,
    Badge,
    ConfirmModal,
    Modal,
    ModalFooter,
    Skeleton,
    useToast,
} from "@/components/ui";
import {
    Trash2,
    Mail,
    Plus,
    Calendar,
    CheckCircle2,
    Copy,
    Briefcase,
    FileText,
    Loader2,
    ChevronDown,
    ChevronUp,
    Mic,
    AlertCircle,
    RefreshCw,
    Send,
    Eye,
    PenLine,
    Download,
} from "@/components/icons";
import { AiMark } from "@/components/ui/AiMark";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AITaskExtractor, { type ExtractedTask } from "@/components/sessions/AITaskExtractor";
import type { MissionStatusValue } from "@/lib/constants/missionStatus";
import { useBrand } from "@/lib/brand/client";
import { Drawer } from "@/components/ui/Drawer";
import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";

// ============================================================
// TYPES
// ============================================================

interface ListItem {
    id: string;
    name: string;
    type: string;
    _count: { companies: number };
}

interface CampaignItem {
    id: string;
    name: string;
    icp?: string;
}

interface Mission {
    id: string;
    name: string;
    channel: "CALL" | "EMAIL" | "LINKEDIN";
    channels?: ("CALL" | "EMAIL" | "LINKEDIN")[];
    objective?: string;
    status?: MissionStatusValue;
    isActive: boolean;
    startDate: string;
    endDate?: string;
    _count: { campaigns: number; lists: number };
    lists?: ListItem[];
    campaigns?: CampaignItem[];
}

interface PortalUser {
    id: string;
    name: string;
    email: string;
    role: string;
    createdAt: string;
    isActive?: boolean;
    lastSignInAt?: string | null;
    lastSignInIp?: string | null;
    lastSignInCountry?: string | null;
    lastConnectedAt?: string | null;
}

interface IntBookingLink {
    label: string;
    url: string;
    durationMinutes: number;
}

interface ContactEntry {
    value: string;
    label: string;
    isPrimary: boolean;
}

interface ClientInterlocuteur {
    id: string;
    firstName: string;
    lastName: string;
    title?: string;
    department?: string;
    territory?: string;
    emails: ContactEntry[];
    phones: ContactEntry[];
    bookingLinks: IntBookingLink[];
    notes?: string;
    isActive: boolean;
    createdAt: string;
    portalUser?: {
        id: string;
        email: string;
        name: string;
        isActive: boolean;
    } | null;
}

interface Client {
    id: string;
    name: string;
    industry?: string;
    email?: string;
    phone?: string;
    bookingUrl?: string;
    portalShowCallHistory?: boolean;
    portalShowDatabase?: boolean;
    createdAt: string;
    _count: { missions: number; users: number };
    missions?: Mission[];
    users?: PortalUser[];
    interlocuteurs?: ClientInterlocuteur[];
    onboarding?: { onboardingData?: { icp?: string; portalAllowExport?: boolean } | null } | null;
    insights?: {
        production: {
            month: string;
            firstCallAt?: string | null;
            plannedMonthDays: number | null;
            plannedWeekDays: number | null;
            plannedMonthDaysFromWeekly?: number | null;
            hasMonthlyPlan?: boolean;
            executedDays: number;
            workedCallDays?: number;
            totalWorkedCallDays?: number;
            totalActions: number;
            totalCalls: number;
            totalMeetings: number;
        };
        engagement?: {
            id: string;
            dureeMois: number;
            debut: string;
            fin: string;
            statut: string;
            offreTarif: { nom: string };
        } | null;
    };
}

interface Meeting {
    id: string;
    createdAt: string;
    callbackDate?: string | null;
    meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null;
    meetingAddress?: string | null;
    meetingJoinUrl?: string | null;
    meetingPhone?: string | null;
    contact: {
        id: string;
        firstName?: string;
        lastName?: string;
        title?: string;
        email?: string;
        phone?: string | null;
        company: { id: string; name: string; industry?: string };
    };
    campaign: {
        id: string;
        name: string;
        missionId: string;
        mission: { id: string; name: string };
    };
    sdr: { id: string; name: string; email: string };
}

// ---- Leexi types ----
interface LeexiTranscription {
    id: string;
    title: string;
    date: string;          // ISO
    duration: number;      // seconds
    participants: string[];
    transcript?: string;   // full text, loaded on demand
    recordingUrl?: string;
}

// ---- Session / CR types ----
type SessionType = "Kick-Off" | "Onboarding" | "Validation" | "Reporting" | "Suivi" | "Autre";

interface SessionTask {
    id: string;
    label: string;
    assignee?: string;
    assigneeRole?: "SDR" | "MANAGER" | "DEV" | "ALWAYS";
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    dueDate?: string | null;
    doneAt?: string | null;
    taskId?: string | null;
}

const ROLE_BADGE_COLORS: Record<string, { color: string; bg: string; label: string }> = {
    SDR: { color: "#10B981", bg: "rgba(16,185,129,0.1)", label: "SDR" },
    MANAGER: { color: "#F59E0B", bg: "rgba(245,158,11,0.1)", label: "Manager" },
    DEV: { color: "#3B82F6", bg: "rgba(59,130,246,0.1)", label: "Dev" },
    ALWAYS: { color: "#8B5CF6", bg: "rgba(139,92,246,0.1)", label: "Tous" },
};

const PRIORITY_INDICATOR: Record<string, { color: string; label: string }> = {
    URGENT: { color: "#EF4444", label: "↑↑" },
    HIGH: { color: "#F59E0B", label: "↑" },
    MEDIUM: { color: "#3B82F6", label: "→" },
    LOW: { color: "#6B7280", label: "↓" },
};

interface ClientSession {
    id: string;
    type: SessionType;
    customTypeLabel?: string;
    date: string;
    leexiId?: string;
    recordingUrl?: string;
    crMarkdown?: string;
    summaryEmail?: string;
    emailSentAt?: string | null;
    projectId?: string | null;
    tasks: SessionTask[];
    createdAt: string;
}

const SESSION_TYPE_COLORS: Record<SessionType, string> = {
    "Kick-Off":  "bg-primary-100 text-primary-700 border-primary-200",
    "Onboarding":"bg-emerald-100 text-emerald-700 border-emerald-200",
    "Validation":"bg-pink-100 text-pink-700 border-pink-200",
    "Reporting": "bg-amber-100 text-amber-700 border-amber-200",
    "Suivi":     "bg-slate-100 text-slate-600 border-slate-200",
    "Autre":     "bg-accent-100 text-accent-700 border-accent-200",
};

const SESSION_MARKDOWN_CLASS =
    "prose prose-sm prose-slate max-w-none text-slate-800 " +
    "[&_h1]:text-slate-900 [&_h2]:text-slate-900 [&_h3]:text-slate-900 [&_h4]:text-slate-900 " +
    "[&_p]:text-slate-700 [&_li]:text-slate-700 [&_strong]:text-slate-900 " +
    "[&_a]:text-primary-700 [&_a]:underline [&_code]:text-slate-900 [&_pre]:text-slate-900 [&_blockquote]:text-slate-700";

// ============================================================
// HELPER — ChatGPT prompt builder
// ============================================================

/**
 * Builds the full ChatGPT/Claude prompt used to generate:
 *   1. A structured compte-rendu (CR) in markdown
 *   2. A concise executive summary email
 *
 * @param clientName   – e.g. "UpikaJob"
 * @param sessionType  – e.g. "Kick-Off"
 * @param sessionDate  – e.g. "21/01/2026"
 * @param transcript   – full Leexi transcript text
 * @param crPublicUrl  – URL to the CR on the client portal (may be placeholder)
 * @param notifyByEmail– whether we will send the summary email automatically
 */
export function buildCRPrompt({
    clientName,
    sessionType,
    sessionDate,
    transcript,
    crPublicUrl = "[URL_ESPACE_CLIENT]",
    notifyByEmail = false,
    brandName,
}: {
    clientName: string;
    sessionType: string;
    sessionDate: string;
    transcript: string;
    crPublicUrl?: string;
    notifyByEmail?: boolean;
    /** Agency name as the AI should present it (runtime brand). */
    brandName: string;
}): string {
    return `Tu es un assistant expert en relation client B2B pour une agence de prospection commerciale (${brandName}).
À partir de la transcription intégrale ci-dessous d'une session de type "${sessionType}" avec le client "${clientName}" (${sessionDate}), produis EXACTEMENT deux blocs séparés par le séparateur "---EMAIL_START---".

════════════════════════════════════════
BLOC 1 — COMPTE RENDU COMPLET (markdown)
════════════════════════════════════════
Rédige un compte rendu structuré, détaillé et fidèle au déroulé de la réunion.
- Commence par un titre H1 : "CR du ${sessionDate} — ${clientName} (${sessionType})"
- Utilise des titres H2/H3 pour chaque grande section
- Mets en avant : contexte, points clés, décisions prises, questions ouvertes, prochaines étapes
- Style : fluide, professionnel, précis mais humain
- À la fin, ajoute une section "## Prochaines étapes" avec une liste numérotée claire
- Langue : français

════════════════════════════════════════
BLOC 2 — MAIL DE SYNTHÈSE DIRIGEANTS
════════════════════════════════════════
Rédige un mail extrêmement concis, humain et professionnel dans l'esprit ${brandName}.
Règles impératives :
- Commence UNIQUEMENT par le prénom du contact principal suivi d'une virgule
- Phrase d'intro naturelle type "Merci pour notre échange, voici l'essentiel à retenir" (varier la tournure à chaque fois)
- Aucun emoji, icône ou smiley
- Points numérotés (max 5), chacun en une phrase directe et actionnable couvrant : sujets clés, prochaines étapes, actions de chaque partie
- Termine par une phrase du type "Retrouve le compte rendu complet ici : ${crPublicUrl}" (varier la tournure)
- Lisible en moins de 30 secondes
- Langue : français
${notifyByEmail
    ? "\n⚠️ NOTE SYSTÈME : Ce mail sera envoyé automatiquement au client après validation. Assure-toi qu'il est prêt à l'envoi."
    : "\n⚠️ NOTE SYSTÈME : Ce mail ne sera PAS envoyé automatiquement. Il sera copié manuellement par l'équipe."}

════════════════════════════════════════
TRANSCRIPTION
════════════════════════════════════════
${transcript}

════════════════════════════════════════
FORMAT DE RÉPONSE OBLIGATOIRE
════════════════════════════════════════
[compte rendu markdown complet ici]

---EMAIL_START---

[mail de synthèse ici]
`;
}

// ============================================================
// MAIN PAGE
// ============================================================

export function ClientSessionsWorkspace({ clientId }: { clientId: string }) {
    const brand = useBrand();
    const resolvedParams = { id: clientId };
    const { success, error: showError } = useToast();

    const [client, setClient] = useState<Client | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    // Meetings

    // Portal users

    // Manage Access Dialog

    // Interlocuteurs
    // Destructive-action confirmations (commerciaux)

    // Sessions & CRs
    const [openedProjectId, setOpenedProjectId] = useState<string | null>(null);
    const [sessions, setSessions] = useState<ClientSession[]>([]);
    const [isLoadingSessions, setIsLoadingSessions] = useState(false);
    const [sessionsError, setSessionsError] = useState<string | null>(null);
    const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
    const [showCRTab, setShowCRTab] = useState<"cr" | "email">("cr");
    const [reportDialogSession, setReportDialogSession] = useState<ClientSession | null>(null);
    const [reportDialogTab, setReportDialogTab] = useState<"cr" | "email">("cr");
    const [editingSession, setEditingSession] = useState<ClientSession | null>(null);
    const [editPreviewMode, setEditPreviewMode] = useState(false);
    const [isSavingEdit, setIsSavingEdit] = useState(false);
    const [isDeletingSession, setIsDeletingSession] = useState<string | null>(null);
    const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);
    const [sessionSearch, setSessionSearch] = useState("");
    const [sessionTypeFilter, setSessionTypeFilter] = useState<SessionType | "all">("all");
    const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);

    // Leexi
    const [leexiTranscriptions, setLeexiTranscriptions] = useState<LeexiTranscription[]>([]);
    const [isLoadingLeexi, setIsLoadingLeexi] = useState(false);
    const [showNewSessionModal, setShowNewSessionModal] = useState(false);
    const [newSessionForm, setNewSessionForm] = useState({
        type: "Kick-Off" as SessionType,
        leexiId: "",
        notifyByEmail: false,
        customTypeLabel: "",
    });
    const [sessionDateInput, setSessionDateInput] = useState("");
    const [transcriptMode, setTranscriptMode] = useState<"leexi" | "text" | "cr">("leexi");
    const [manualTranscript, setManualTranscript] = useState("");
    const [manualCR, setManualCR] = useState("");
    const [manualSummaryEmail, setManualSummaryEmail] = useState("");
    const [isGeneratingCR, setIsGeneratingCR] = useState(false);
    const [generatedCR, setGeneratedCR] = useState<{ cr: string; email: string } | null>(null);
    const [isSavingSession, setIsSavingSession] = useState(false);
    const [extractedTasks, setExtractedTasks] = useState<ExtractedTask[]>([]);

    const getSessionTypeLabel = (session: ClientSession) =>
        session.type === "Autre" && session.customTypeLabel?.trim()
            ? session.customTypeLabel.trim()
            : session.type;

    const openSessionReportDialog = (session: ClientSession, tab: "cr" | "email" = "cr") => {
        setReportDialogSession(session);
        setReportDialogTab(tab);
    };

    const downloadSessionReportCsv = (session: ClientSession) => {
        if (!client) return;

        const BOM = "\uFEFF";
        const delimiter = ";";
        const headers = [
            "Client",
            "Date session",
            "Type session",
            "Compte rendu complet",
            "Mail de synthese",
            "Statut email",
            "Lien enregistrement",
            "Projet",
            "Tache",
            "Statut tache",
            "Priorite",
            "Role",
            "Assignee",
            "Echeance",
        ];

        const taskRows = session.tasks.length > 0 ? session.tasks : [null];
        const rows = taskRows.map((task) => [
            client.name,
            new Date(session.date).toLocaleDateString("fr-FR"),
            getSessionTypeLabel(session),
            session.crMarkdown || "",
            session.summaryEmail || "",
            session.emailSentAt
                ? `Envoye le ${new Date(session.emailSentAt).toLocaleDateString("fr-FR")}`
                : "Non envoye automatiquement",
            session.recordingUrl || "",
            session.projectId ? `/manager/projects/${session.projectId}` : "",
            task?.label || "",
            task?.doneAt ? "Terminee" : task ? "A faire" : "",
            task?.priority || "",
            task?.assigneeRole || "",
            task?.assignee || "",
            task?.dueDate ? new Date(task.dueDate).toLocaleDateString("fr-FR") : "",
        ]);

        const escapeCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
        const csv = BOM + [headers, ...rows].map((row) => row.map(escapeCell).join(delimiter)).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const safeClientName = client.name.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").toLowerCase();

        link.href = url;
        link.download = `${safeClientName || "client"}_rapport_session_${session.date.slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        success("Export CSV", "Le rapport a ete telecharge.");
    };

    // ============================================================
    // FETCH CLIENT
    // ============================================================

    // ============================================================
    // FETCH CLIENT
    // ============================================================

    const fetchClient = async () => {
        setIsLoading(true);
        try {
            const res = await fetch(`/api/clients/${resolvedParams.id}`);
            const json = await res.json();
            if (json.success) {
                setClient(json.data);
            } else {
                showError("Erreur", json.error);
            }
        } catch {
            showError("Erreur", "Impossible de charger le client");
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => { fetchClient(); }, [resolvedParams.id]);

    // ============================================================
    // FETCH SESSIONS (from your DB)
    // ============================================================

    const fetchSessions = async () => {
        setIsLoadingSessions(true);
        setSessionsError(null);
        try {
            const res = await fetch(`/api/clients/${resolvedParams.id}/sessions`);
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error(json.error || "Chargement impossible");
            setSessions(json.data);
        } catch (error) {
            setSessionsError(error instanceof Error ? error.message : "Impossible de charger les sessions");
        }
        finally { setIsLoadingSessions(false); }
    };

    useEffect(() => {
        if (client) fetchSessions();
    }, [client]);

    // ============================================================
    // FETCH LEEXI TRANSCRIPTIONS
    // ============================================================

    /**
     * Calls your backend proxy: GET /api/leexi/transcriptions?clientId=xxx
     *
     * Your backend should:
     *   1. Call Leexi API  GET https://api.leexi.ai/v1/recordings
     *      with header  Authorization: Bearer {LEEXI_API_KEY}
     *      and filter by clientId / contact email if the Leexi API supports it.
     *   2. Return { success: true, data: LeexiTranscription[] }
     *
     * Leexi API docs: https://docs.leexi.ai
     * Required env var: LEEXI_API_KEY
     */
    const fetchLeexiTranscriptions = async () => {
        setIsLoadingLeexi(true);
        try {
            const res = await fetch(`/api/leexi/transcriptions?clientId=${resolvedParams.id}`);
            const json = await res.json();
            if (json.success) setLeexiTranscriptions(json.data);
            else showError("Leexi", json.error || "Impossible de charger les transcriptions");
        } catch {
            showError("Leexi", "Erreur de connexion à Leexi");
        } finally {
            setIsLoadingLeexi(false);
        }
    };

    useEffect(() => {
        if (showNewSessionModal) fetchLeexiTranscriptions();
    }, [showNewSessionModal]);

    // ============================================================
    // GENERATE CR VIA CLAUDE / ANTHROPIC API
    // ============================================================

    /**
     * Flow:
     *  1. Fetch full transcript from Leexi via /api/leexi/transcript/:id
     *  2. Build the prompt using buildCRPrompt()
     *  3. POST to /api/ai/generate-cr  (your backend calls Anthropic claude-opus-4-6)
     *  4. Parse the response — split on "---EMAIL_START---"
     *  5. Store in generatedCR state
     *
     * Backend route /api/ai/generate-cr should:
     *   - Accept { prompt: string }
     *   - Call Anthropic API with model: "claude-opus-4-6", max_tokens: 4096
     *   - Return { success: true, data: { text: string } }
     */
    const handleGenerateCR = async () => {
        if (!client) {
            showError("Erreur", "Client introuvable");
            return;
        }

        // Determine transcript source (Leexi vs manual text / imported CR)
        const isLeexiMode = transcriptMode === "leexi";
        const isTextMode = transcriptMode === "text";

        if (isLeexiMode && !newSessionForm.leexiId) {
            showError("Erreur", "Sélectionnez une transcription Leexi");
            return;
        }

        // Only enforce the 20‑character minimum when user pastes a raw transcription
        if (isTextMode && (!manualTranscript.trim() || manualTranscript.trim().length < 20)) {
            showError("Erreur", "La transcription doit contenir au moins 20 caractères");
            return;
        }

        setIsGeneratingCR(true);
        setGeneratedCR(null);

        try {
            // If user chose to import an already prepared CR, we skip AI generation
            if (transcriptMode === "cr") {
                const cr = manualCR.trim();
                const email = manualSummaryEmail.trim();
                if (!cr) {
                    showError("Erreur", "Merci de coller au minimum le compte rendu.");
                    return;
                }
                setGeneratedCR({ cr, email });
                return;
            }

            let transcriptText: string;
            const selectedLeexi = leexiTranscriptions.find((t) => t.id === newSessionForm.leexiId);

            // Effective date for the session (used both in prompt and for saving)
            const effectiveDateIso = sessionDateInput
                ? new Date(sessionDateInput).toISOString()
                : (selectedLeexi?.date || new Date().toISOString());
            const sessionDate = new Date(effectiveDateIso).toLocaleDateString("fr-FR");

            if (isLeexiMode) {
                // 1. Fetch full transcript from Leexi
                const transcriptRes = await fetch(`/api/leexi/transcript/${newSessionForm.leexiId}`);
                const transcriptJson = await transcriptRes.json();
                if (!transcriptJson.success) throw new Error(transcriptJson.error || "Transcript fetch failed");
                transcriptText = transcriptJson.data.transcript;
            } else {
                // Use manually pasted transcript
                transcriptText = manualTranscript.trim();
            }

            // 2. Build prompt
            const sessionTypeLabel =
                newSessionForm.type === "Autre" && newSessionForm.customTypeLabel.trim().length > 0
                    ? newSessionForm.customTypeLabel.trim()
                    : newSessionForm.type;
            const prompt = buildCRPrompt({
                clientName: client.name,
                sessionType: sessionTypeLabel,
                sessionDate,
                transcript: transcriptText,
                crPublicUrl: `${brand.appUrl}/client/sessions/[SESSION_ID]`,
                notifyByEmail: newSessionForm.notifyByEmail,
                brandName: brand.name,
            });

            // 3. Call AI endpoint
            const aiRes = await fetch("/api/ai/generate-cr", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt }),
            });
            const aiJson = await aiRes.json();
            if (!aiJson.success) throw new Error(aiJson.error || "AI generation failed");

            // 4. Parse response
            const fullText: string = aiJson.data.text;
            const splitIndex = fullText.indexOf("---EMAIL_START---");
            if (splitIndex === -1) {
                setGeneratedCR({ cr: fullText, email: "" });
            } else {
                setGeneratedCR({
                    cr: fullText.slice(0, splitIndex).trim(),
                    email: fullText.slice(splitIndex + "---EMAIL_START---".length).trim(),
                });
            }
        } catch (err: any) {
            showError("Erreur", err.message || "Impossible de générer le CR");
        } finally {
            setIsGeneratingCR(false);
        }
    };

    // ============================================================
    // SAVE SESSION
    // ============================================================

    /**
     * POST /api/clients/:id/sessions
     * Body: { type, leexiId, crMarkdown, summaryEmail, notifyByEmail, recordingUrl }
     *
     * If notifyByEmail is true, your backend should:
     *   - Save the session
     *   - Send the summaryEmail to client.email via your email provider (Resend, SendGrid, etc.)
     *   - Return { success: true, data: ClientSession, emailSent: boolean }
     *
     * If notifyByEmail is false:
     *   - Just save and return { success: true, data: ClientSession, emailSent: false }
     */
    const handleSaveSession = async () => {
        if (!client || !generatedCR) return;
        setIsSavingSession(true);
        try {
            const selectedLeexi = leexiTranscriptions.find((t) => t.id === newSessionForm.leexiId);
            const effectiveDateIso = sessionDateInput
                ? new Date(sessionDateInput).toISOString()
                : (selectedLeexi?.date || new Date().toISOString());
            const res = await fetch(`/api/clients/${client.id}/sessions`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: newSessionForm.type,
                    leexiId: newSessionForm.leexiId,
                    crMarkdown: generatedCR.cr,
                    summaryEmail: generatedCR.email,
                    notifyByEmail: newSessionForm.notifyByEmail,
                    recordingUrl: selectedLeexi?.recordingUrl,
                    date: effectiveDateIso,
                    // Optional label when type === "Autre"
                    customTypeLabel:
                        newSessionForm.type === "Autre" && newSessionForm.customTypeLabel.trim().length > 0
                            ? newSessionForm.customTypeLabel.trim()
                            : undefined,
                    tasks: extractedTasks.filter(t => t.label.trim().length > 0).map(t => ({
                        label: t.label.trim(),
                        assignee: t.assignee || undefined,
                        assigneeId: t.assigneeId || undefined,
                        assigneeRole: t.assigneeRole,
                        priority: t.priority,
                        dueDate: t.dueDate || undefined,
                    })),
                }),
            });
            const json = await res.json();
            if (json.success) {
                const taskCount = extractedTasks.filter(t => t.label.trim().length > 0).length;
                let msg = json.emailSent
                    ? `CR sauvegardé et mail envoyé à ${client.email}`
                    : "CR sauvegardé. Le mail n'a pas été envoyé automatiquement.";
                if (taskCount > 0 && json.projectId) {
                    msg += ` — ${taskCount} tâche${taskCount > 1 ? "s" : ""} ajoutée${taskCount > 1 ? "s" : ""} au projet.`;
                }
                success("Session enregistrée", msg);
                setShowNewSessionModal(false);
                setGeneratedCR(null);
                setNewSessionForm({ type: "Kick-Off", leexiId: "", notifyByEmail: false, customTypeLabel: "" });
                setSessionDateInput("");
                setManualTranscript("");
                setManualCR("");
                setManualSummaryEmail("");
                setExtractedTasks([]);
                await fetchSessions();
            } else {
                showError("Erreur", json.error);
            }
        } catch {
            showError("Erreur", "Impossible d'enregistrer la session");
        } finally {
            setIsSavingSession(false);
        }
    };

    // ============================================================
    // EDIT / DELETE SESSION
    // ============================================================

    const handleUpdateSession = async () => {
        if (!client || !editingSession) return;
        setIsSavingEdit(true);
        try {
            const newTasks = extractedTasks.filter(t => t.label.trim().length > 0);
            const res = await fetch(`/api/clients/${client.id}/sessions/${editingSession.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: editingSession.type,
                    date: editingSession.date,
                    crMarkdown: editingSession.crMarkdown,
                    summaryEmail: editingSession.summaryEmail,
                    ...(newTasks.length > 0 ? {
                        tasks: newTasks.map(t => ({
                            label: t.label.trim(),
                            assignee: t.assignee || undefined,
                            assigneeId: t.assigneeId || undefined,
                            assigneeRole: t.assigneeRole,
                            priority: t.priority,
                            dueDate: t.dueDate || undefined,
                        })),
                    } : {}),
                }),
            });
            const json = await res.json();
            if (!json.success) {
                showError("Erreur", json.error || "Impossible de mettre à jour la session");
                return;
            }
            const taskCount = newTasks.length;
            success(
                "Session mise à jour",
                taskCount > 0 && json.data?.projectId
                    ? `${taskCount} tâche${taskCount > 1 ? "s" : ""} ajoutée${taskCount > 1 ? "s" : ""} au projet.`
                    : ""
            );
            setEditingSession(null);
            setExtractedTasks([]);
            setEditPreviewMode(false);
            await fetchSessions();
        } catch {
            showError("Erreur", "Impossible de mettre à jour la session");
        } finally {
            setIsSavingEdit(false);
        }
    };

    const handleDeleteSession = async (sessionId: string) => {
        if (!client) return;
        setIsDeletingSession(sessionId);
        try {
            const res = await fetch(`/api/clients/${client.id}/sessions/${sessionId}`, {
                method: "DELETE",
            });
            const json = await res.json();
            if (!json.success) {
                showError("Erreur", json.error || "Impossible de supprimer la session");
                return;
            }
            success("Session supprimée", "");
            setExpandedSessionId((prev) => (prev === sessionId ? null : prev));
            await fetchSessions();
        } catch {
            showError("Erreur", "Impossible de supprimer la session");
        } finally {
            setIsDeletingSession(null);
        }
    };

    // ============================================================
    // TOGGLE SESSION TASK DONE/UNDONE
    // ============================================================

    const handleToggleTask = async (sessionId: string, taskId: string) => {
        if (!client) return;
        setTogglingTaskId(taskId);
        try {
            const res = await fetch(`/api/clients/${client.id}/sessions/${sessionId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ toggleTaskId: taskId }),
            });
            const json = await res.json();
            if (json.success) {
                setSessions(prev => prev.map(s => {
                    if (s.id !== sessionId) return s;
                    return {
                        ...s,
                        tasks: s.tasks.map(t =>
                            t.id === taskId ? { ...t, doneAt: json.data.doneAt } : t
                        ),
                    };
                }));
            }
        } catch { /* silent */ } finally {
            setTogglingTaskId(null);
        }
    };

    if (isLoading) {
        return (
            <div className="space-y-4" aria-busy="true">
                <Skeleton className="h-10 w-64" />
                <Skeleton className="h-40 rounded-2xl" />
                <Skeleton className="h-40 rounded-2xl" />
            </div>
        );
    }

    if (!client) {
        return (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
                Impossible de charger les sessions de ce client.
                <button className="ml-2 underline" onClick={() => void fetchClient()}>Réessayer</button>
            </div>
        );
    }

    return (
        <div className="pb-4">
            {openedProjectId && <Drawer isOpen onClose={() => { setOpenedProjectId(null); void fetchSessions(); }} title="Projet de la session" description={client.name} size="full" closeOnOverlay={false} bodyClassName="p-0"><ProjectWorkspace projectId={openedProjectId} onExit={() => { setOpenedProjectId(null); void fetchSessions(); }} /></Drawer>}

                <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">Sessions & Comptes Rendus</h2>
                            <p className="text-sm text-slate-500 mt-0.5">Enregistrements, comptes rendus, emails de synthèse et suivi des tâches.</p>
                        </div>
                        <Button variant="primary" className="gap-2 shadow-sm" onClick={() => setShowNewSessionModal(true)}>
                            <Plus className="w-4 h-4" />
                            Nouvelle session
                        </Button>
                    </div>

                    {sessionsError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p>{sessionsError}</p><button type="button" onClick={() => void fetchSessions()} className="rounded-lg border border-red-200 bg-white px-3 py-1.5 font-medium">Réessayer</button></div>}

                    {/* Session timeline mini-view */}
                    {sessions.length > 1 && (
                        <div className="relative px-2">
                            <div className="absolute top-4 left-6 right-6 h-0.5 bg-slate-200" />
                            <div className="flex justify-between relative">
                                {sessions.slice().reverse().slice(0, 8).map((s, i) => (
                                    <button
                                        key={s.id}
                                        onClick={() => setExpandedSessionId(expandedSessionId === s.id ? null : s.id)}
                                        className={cn(
                                            "flex flex-col items-center gap-1.5 group",
                                            expandedSessionId === s.id && "z-10"
                                        )}
                                    >
                                        <div className={cn(
                                            "w-8 h-8 rounded-full border-2 flex items-center justify-center text-[10px] font-bold transition-all",
                                            expandedSessionId === s.id
                                                ? "border-primary-600 bg-primary-600 text-white shadow-sm"
                                                : "border-slate-300 bg-white text-slate-500 hover:border-primary-400"
                                        )}>
                                            {s.type.charAt(0)}
                                        </div>
                                        <span className={cn(
                                            "text-[10px] font-medium whitespace-nowrap",
                                            expandedSessionId === s.id ? "text-primary-600" : "text-slate-400 group-hover:text-slate-600"
                                        )}>
                                            {new Date(s.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Search bar + type filter chips */}
                    {sessions.length > 0 && (
                        <div className="flex items-center gap-3 flex-wrap">
                            <div className="relative flex-1 min-w-[200px]">
                                <input
                                    type="text"
                                    value={sessionSearch}
                                    onChange={e => setSessionSearch(e.target.value)}
                                    placeholder="Rechercher dans les sessions..."
                                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                                <FileText className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                    onClick={() => setSessionTypeFilter("all")}
                                    className={cn("px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                                        sessionTypeFilter === "all" ? "bg-primary-100 text-primary-700 border-primary-200" : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                                    )}
                                >
                                    Tous
                                </button>
                                {(["Kick-Off", "Onboarding", "Validation", "Reporting", "Suivi", "Autre"] as SessionType[]).map(t => (
                                    <button
                                        key={t}
                                        onClick={() => setSessionTypeFilter(sessionTypeFilter === t ? "all" : t)}
                                        className={cn("px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                                            sessionTypeFilter === t ? SESSION_TYPE_COLORS[t] + " shadow-sm" : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                                        )}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {isLoadingSessions ? (
                        <div className="flex items-center justify-center py-20">
                            <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
                        </div>
                    ) : sessionsError && sessions.length === 0 ? null : sessions.length === 0 ? (
                        <Card className="border-slate-200">
                            <div className="text-center py-20">
                                <Mic className="w-14 h-14 text-slate-200 mx-auto mb-4" />
                                <h3 className="font-semibold text-slate-900 mb-1">Aucune session enregistrée</h3>
                                <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
                                    Connectez une transcription Leexi pour générer automatiquement le compte rendu et le mail de synthèse.
                                </p>
                                <Button variant="primary" className="gap-2" onClick={() => setShowNewSessionModal(true)}>
                                    <Plus className="w-4 h-4" />
                                    Créer la première session
                                </Button>
                            </div>
                        </Card>
                    ) : (() => {
                        const filteredSessions = sessions.filter(s => {
                            if (sessionTypeFilter !== "all" && s.type !== sessionTypeFilter) return false;
                            if (sessionSearch.trim()) {
                                const q = sessionSearch.toLowerCase();
                                return (
                                    s.type.toLowerCase().includes(q) ||
                                    s.crMarkdown?.toLowerCase().includes(q) ||
                                    s.summaryEmail?.toLowerCase().includes(q) ||
                                    s.tasks.some(t => t.label.toLowerCase().includes(q))
                                );
                            }
                            return true;
                        });
                        return filteredSessions.length === 0 ? (
                            <Card className="border-slate-200">
                                <p className="text-sm text-slate-500 text-center py-12">Aucune session ne correspond à votre recherche.</p>
                            </Card>
                        ) : (
                        <div className="space-y-4">
                            {filteredSessions.map((session) => {
                                const isExpanded = expandedSessionId === session.id;
                                const openTasks = session.tasks.filter(t => !t.doneAt);
                                return (
                                    <Card key={session.id} className="border-slate-200 overflow-hidden hover:shadow-md transition-all duration-200">
                                        {/* Session row: title and actions remain separate keyboard targets. */}
                                        <div className="w-full px-4 py-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors text-left">
                                            <div className="flex items-center gap-4">
                                                <Badge className={cn("text-xs border shrink-0", SESSION_TYPE_COLORS[session.type])}>
                                                    {("customTypeLabel" in session && (session as any).customTypeLabel) ? (session as any).customTypeLabel : session.type}
                                                </Badge>
                                                <div>
                                                    <button type="button" aria-expanded={isExpanded} onClick={() => setExpandedSessionId(isExpanded ? null : session.id)} className="rounded text-left font-semibold text-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                                                        Session du {new Date(session.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
                                                    </button>
                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                        {(session.crMarkdown || session.summaryEmail)
                                                            ? "Compte rendu et synthèse disponibles"
                                                            : "Aucun rapport disponible"}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {session.recordingUrl && (
                                                    <a href={session.recordingUrl} target="_blank" rel="noopener noreferrer"
                                                        onClick={e => e.stopPropagation()}
                                                        className="flex items-center gap-1 text-xs text-primary-600 hover:underline font-medium">
                                                        <Mic className="w-3.5 h-3.5" /> Enregistrement
                                                    </a>
                                                )}
                                                {session.projectId && session.tasks.length > 0 && (
                                                    <button type="button"
                                                        onClick={e => { e.stopPropagation(); setOpenedProjectId(session.projectId!); }}
                                                        className="flex items-center gap-1 text-xs text-primary-600 hover:underline font-medium"
                                                    >
                                                        <Briefcase className="w-3 h-3" />
                                                        Voir le projet
                                                    </button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="text-xs text-slate-500 hover:text-primary-600 px-2 py-1"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setExtractedTasks([]);
                                                        setEditPreviewMode(false);
                                                        setEditingSession({
                                                            ...session,
                                                            date: session.date.slice(0, 10),
                                                        } as any);
                                                    }}
                                                >
                                                    <PenLine className="w-3.5 h-3.5 mr-1" />
                                                    Éditer
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="text-xs text-red-500 hover:text-red-600 px-2 py-1"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSessionToDelete(session.id);
                                                    }}
                                                    isLoading={isDeletingSession === session.id}
                                                >
                                                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                                                    Supprimer
                                                </Button>
                                                {openTasks.length > 0 && (
                                                    <Badge className="text-xs bg-amber-100 text-amber-700 border-amber-200">
                                                        {openTasks.length} tâche{openTasks.length > 1 ? "s" : ""}
                                                    </Badge>
                                                )}
                                                {session.summaryEmail && (
                                                    <button
                                                        onClick={async (e) => {
                                                            e.stopPropagation();
                                                            try { await navigator.clipboard.writeText(session.summaryEmail!); success("Copié", "Email de synthèse copié"); }
                                                            catch { showError("Copie indisponible", "Ouvrez le rapport pour sélectionner le texte."); }
                                                        }}
                                                        className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-primary-600 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white hover:border-primary-300 transition-colors"
                                                    >
                                                        <Copy className="w-3.5 h-3.5" />
                                                        Copier le mail
                                                    </button>
                                                )}
                                                {(session.crMarkdown || session.summaryEmail) && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            openSessionReportDialog(session, session.crMarkdown ? "cr" : "email");
                                                        }}
                                                        className="flex items-center gap-1.5 text-xs font-medium text-primary-600 hover:text-primary-700 border border-primary-200 rounded-lg px-2.5 py-1.5 bg-primary-50 hover:bg-primary-100 transition-colors"
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                        Voir le rapport
                                                    </button>
                                                )}
                                                <button type="button" aria-label={isExpanded ? "Réduire les détails de la session" : "Afficher les détails de la session"} aria-expanded={isExpanded} onClick={() => setExpandedSessionId(isExpanded ? null : session.id)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">{isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</button>
                                            </div>
                                        </div>

                                        {/* Expanded content */}
                                        {isExpanded && (
                                            <div className="border-t border-slate-100 p-5">
                                                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 mb-5">
                                                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                                                        <div>
                                                            <p className="text-sm font-semibold text-slate-900">Rapport complet</p>
                                                            <p className="text-sm text-slate-500 mt-1">
                                                                Le compte rendu complet s&apos;ouvre maintenant dans une fenetre dediee.
                                                            </p>
                                                        </div>
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            {session.crMarkdown && (
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="gap-2"
                                                                    onClick={() => openSessionReportDialog(session, "cr")}
                                                                >
                                                                    <Eye className="w-3.5 h-3.5" />
                                                                    Ouvrir le rapport
                                                                </Button>
                                                            )}
                                                            {session.summaryEmail && (
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="gap-2"
                                                                    onClick={() => openSessionReportDialog(session, "email")}
                                                                >
                                                                    <Mail className="w-3.5 h-3.5" />
                                                                    Voir le mail
                                                                </Button>
                                                            )}
                                                            {(session.crMarkdown || session.summaryEmail) && (
                                                                <Button
                                                                    variant="primary"
                                                                    size="sm"
                                                                    className="gap-2"
                                                                    onClick={() => downloadSessionReportCsv(session)}
                                                                >
                                                                    <Download className="w-3.5 h-3.5" />
                                                                    Export CSV
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Tasks — Enhanced with role badges + toggle */}
                                                <div>
                                                    {session.tasks.length > 0 && (
                                                        <div className="pt-1">
                                                            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Tâches d'équipe</h4>
                                                            <div className="space-y-2">
                                                                {session.tasks.map((task) => {
                                                                    const roleBadge = ROLE_BADGE_COLORS[task.assigneeRole || "ALWAYS"];
                                                                    const priorityInfo = PRIORITY_INDICATOR[task.priority || "MEDIUM"];
                                                                    return (
                                                                        <div key={task.id} className="flex items-center gap-3 group">
                                                                            <button
                                                                                onClick={() => handleToggleTask(session.id, task.id)}
                                                                                disabled={togglingTaskId === task.id}
                                                                                className={cn("w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors",
                                                                                    task.doneAt
                                                                                        ? "bg-emerald-500 border-emerald-500 text-white"
                                                                                        : "border-slate-300 hover:border-primary-400"
                                                                                )}
                                                                            >
                                                                                {task.doneAt && <CheckCircle2 className="w-3 h-3" />}
                                                                                {togglingTaskId === task.id && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
                                                                            </button>
                                                                            <span className={cn("text-sm flex-1", task.doneAt ? "line-through text-slate-400" : "text-slate-700")}>
                                                                                {task.label}
                                                                            </span>
                                                                            <span
                                                                                className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                                                                                style={{ color: roleBadge.color, background: roleBadge.bg }}
                                                                            >
                                                                                {roleBadge.label}
                                                                            </span>
                                                                            <span
                                                                                className="text-[10px] font-medium"
                                                                                style={{ color: priorityInfo.color }}
                                                                            >
                                                                                {priorityInfo.label}
                                                                            </span>
                                                                            {task.dueDate && (
                                                                                <span className="text-[10px] text-slate-400">
                                                                                    <Calendar className="w-3 h-3 inline mr-0.5" />
                                                                                    {new Date(task.dueDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                                                                                </span>
                                                                            )}
                                                                            {task.assignee && <span className="text-xs text-slate-400">— {task.assignee}</span>}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </Card>
                                );
                            })}
                        </div>
                        );
                    })()}
                </div>
            {/* Delete session ConfirmModal */}
            <ConfirmModal
                isOpen={!!sessionToDelete}
                onClose={() => setSessionToDelete(null)}
                onConfirm={async () => {
                    if (sessionToDelete) {
                        await handleDeleteSession(sessionToDelete);
                        setSessionToDelete(null);
                    }
                }}
                title="Supprimer cette session ?"
                message="La session et toutes ses tâches seront définitivement supprimées. Cette action est irréversible."
                confirmText="Supprimer"
                variant="danger"
                isLoading={!!isDeletingSession}
            />

            <Modal
                isOpen={!!reportDialogSession}
                onClose={() => setReportDialogSession(null)}
                title={reportDialogSession ? `Rapport complet — ${getSessionTypeLabel(reportDialogSession)}` : "Rapport complet"}
                description={reportDialogSession ? `Session du ${new Date(reportDialogSession.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}` : undefined}
                size="xl"
            >
                {reportDialogSession && (
                    <div className="space-y-4">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <Badge className={cn("text-xs border", SESSION_TYPE_COLORS[reportDialogSession.type])}>
                                        {getSessionTypeLabel(reportDialogSession)}
                                    </Badge>
                                    <span className="text-xs text-slate-500">
                                        {reportDialogSession.tasks.length} tache{reportDialogSession.tasks.length > 1 ? "s" : ""}
                                    </span>
                                    <span className="text-xs text-slate-500">
                                        {reportDialogSession.emailSentAt
                                            ? `Mail envoye le ${new Date(reportDialogSession.emailSentAt).toLocaleDateString("fr-FR")}`
                                            : "Mail non envoye automatiquement"}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="gap-2"
                                        onClick={() => downloadSessionReportCsv(reportDialogSession)}
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        Export CSV
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="gap-2"
                                        onClick={() => {
                                            const content = reportDialogTab === "cr"
                                                ? (reportDialogSession.crMarkdown || "")
                                                : (reportDialogSession.summaryEmail || "");
                                            navigator.clipboard.writeText(content);
                                            success("Copie", reportDialogTab === "cr" ? "Rapport copie" : "Mail copie");
                                        }}
                                    >
                                        <Copy className="w-3.5 h-3.5" />
                                        Copier
                                    </Button>
                                    {reportDialogTab === "email" && reportDialogSession.summaryEmail && client?.email && (
                                        <a
                                            href={`mailto:${client.email}?subject=Synthèse de notre session ${reportDialogSession.type}&body=${encodeURIComponent(reportDialogSession.summaryEmail)}`}
                                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-primary-200 bg-primary-50 text-primary-700 text-sm font-medium hover:bg-primary-100 transition-colors"
                                        >
                                            <Send className="w-3.5 h-3.5" />
                                            Ouvrir dans le mail
                                        </a>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
                            <button
                                onClick={() => setReportDialogTab("cr")}
                                className={cn(
                                    "px-4 py-2 text-sm font-medium rounded-lg transition-colors",
                                    reportDialogTab === "cr" ? "bg-white text-primary-600 shadow-sm" : "text-slate-600"
                                )}
                            >
                                Compte rendu
                            </button>
                            <button
                                onClick={() => setReportDialogTab("email")}
                                className={cn(
                                    "px-4 py-2 text-sm font-medium rounded-lg transition-colors",
                                    reportDialogTab === "email" ? "bg-white text-primary-600 shadow-sm" : "text-slate-600"
                                )}
                            >
                                Mail de synthese
                            </button>
                        </div>

                        <div className="border border-slate-200 rounded-2xl bg-white max-h-[65vh] overflow-y-auto">
                            {reportDialogTab === "cr" ? (
                                reportDialogSession.crMarkdown ? (
                                    <div className="p-6">
                                        <div className={SESSION_MARKDOWN_CLASS}>
                                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                                {reportDialogSession.crMarkdown}
                                            </ReactMarkdown>
                                        </div>
                                    </div>
                                ) : (
                                    <p className="text-sm text-slate-400 italic p-6">Pas de rapport disponible.</p>
                                )
                            ) : reportDialogSession.summaryEmail ? (
                                <div className="p-6">
                                    <div className={SESSION_MARKDOWN_CLASS}>
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                            {reportDialogSession.summaryEmail}
                                        </ReactMarkdown>
                                    </div>
                                </div>
                            ) : (
                                <p className="text-sm text-slate-400 italic p-6">Pas de mail de synthese disponible.</p>
                            )}
                        </div>
                    </div>
                )}
                <ModalFooter>
                    <Button variant="ghost" onClick={() => setReportDialogSession(null)}>
                        Fermer
                    </Button>
                </ModalFooter>
            </Modal>

            {/* ════════════════════════════════════════════
                MODAL — EDIT SESSION
            ════════════════════════════════════════════ */}
            <Modal
                isOpen={!!editingSession}
                onClose={() => { if (!isSavingEdit) setEditingSession(null); }}
                title="Modifier la session"
                description="Ajustez le type, la date, le compte rendu et le mail de synthèse."
                size="xl"
            >
                {editingSession && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="text-sm font-semibold text-slate-700 block mb-1">Type</label>
                                <select
                                    value={editingSession.type}
                                    onChange={(e) =>
                                        setEditingSession((prev) =>
                                            prev ? { ...prev, type: e.target.value as SessionType } : prev
                                        )
                                    }
                                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                                >
                                    {(["Kick-Off", "Onboarding", "Validation", "Reporting", "Suivi", "Autre"] as SessionType[]).map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="text-sm font-semibold text-slate-700 block mb-1">Date</label>
                                <DateInput
                                    value={editingSession.date.slice(0, 10)}
                                    onChange={(e) =>
                                        setEditingSession((prev) =>
                                            prev ? { ...prev, date: e.target.value } : prev
                                        )
                                    }
                                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className="text-sm font-semibold text-slate-700">Compte rendu (markdown)</label>
                                <button
                                    onClick={() => setEditPreviewMode(!editPreviewMode)}
                                    className={cn(
                                        "flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                                        editPreviewMode
                                            ? "bg-primary-50 text-primary-600 border-primary-200"
                                            : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                                    )}
                                >
                                    <Eye className="w-3 h-3" />
                                    {editPreviewMode ? "Éditer" : "Aperçu"}
                                </button>
                            </div>
                            {editPreviewMode ? (
                                <div className={cn(
                                    "border border-slate-200 rounded-xl p-4 bg-slate-50 min-h-[200px] max-h-80 overflow-y-auto",
                                    SESSION_MARKDOWN_CLASS
                                )}>
                                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                        {editingSession.crMarkdown || ""}
                                    </ReactMarkdown>
                                </div>
                            ) : (
                                <textarea
                                    rows={8}
                                    value={editingSession.crMarkdown || ""}
                                    onChange={(e) =>
                                        setEditingSession((prev) =>
                                            prev ? { ...prev, crMarkdown: e.target.value } : prev
                                        )
                                    }
                                    className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                                    placeholder="Modifiez ici le compte rendu..."
                                />
                            )}
                        </div>

                        <div>
                            <label className="text-sm font-semibold text-slate-700 block mb-1">Mail de synthèse</label>
                            <textarea
                                rows={5}
                                value={editingSession.summaryEmail || ""}
                                onChange={(e) =>
                                    setEditingSession((prev) =>
                                        prev ? { ...prev, summaryEmail: e.target.value } : prev
                                    )
                                }
                                className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                                placeholder="Modifiez ici le mail de synthèse..."
                            />
                        </div>

                        {/* ── AI Task Extraction for Editing ── */}
                        {editingSession.crMarkdown && (
                            <div className="border border-slate-200 rounded-xl p-4 bg-white">
                                <AITaskExtractor
                                    content={editingSession.crMarkdown}
                                    clientName={client.name}
                                    sessionType={editingSession.type}
                                    tasks={extractedTasks}
                                    onTasksChange={setExtractedTasks}
                                    compact
                                />
                            </div>
                        )}

                        <ModalFooter>
                            <Button variant="ghost" onClick={() => setEditingSession(null)} disabled={isSavingEdit}>
                                Annuler
                            </Button>
                            <Button
                                variant="primary"
                                onClick={handleUpdateSession}
                                isLoading={isSavingEdit}
                                className="gap-2"
                            >
                                <CheckCircle2 className="w-4 h-4" />
                                Enregistrer les modifications
                            </Button>
                        </ModalFooter>
                    </div>
                )}
            </Modal>

            {/* ════════════════════════════════════════════
                MODAL — NOUVELLE SESSION (Leexi → AI CR)
            ════════════════════════════════════════════ */}
            <Modal
                isOpen={showNewSessionModal}
                onClose={() => {
                    if (!isGeneratingCR && !isSavingSession) {
                        setShowNewSessionModal(false);
                        setGeneratedCR(null);
                        setTranscriptMode("leexi");
                        setManualTranscript("");
                        setManualCR("");
                        setManualSummaryEmail("");
                        setSessionDateInput("");
                        setNewSessionForm({ type: "Kick-Off", leexiId: "", notifyByEmail: false, customTypeLabel: "" });
                    }
                }}
                title="Nouvelle session"
                description="Générez un CR et un mail de synthèse à partir d'une transcription Leexi ou d'un texte collé."
                size="xl"
            >
                {!generatedCR ? (
                    <div className="space-y-5">
                        {/* Session type */}
                        <div className="space-y-3">
                            <div>
                                <label className="text-sm font-semibold text-slate-700 block mb-2">Type de session</label>
                                <div className="flex flex-wrap gap-2">
                                    {(["Kick-Off", "Onboarding", "Validation", "Reporting", "Suivi", "Autre"] as SessionType[]).map((t) => (
                                        <button
                                            key={t}
                                            onClick={() =>
                                                setNewSessionForm((p) => ({
                                                    ...p,
                                                    type: t,
                                                    // Clear custom label when leaving "Autre"
                                                    customTypeLabel: t === "Autre" ? p.customTypeLabel : "",
                                                }))
                                            }
                                            className={cn(
                                                "px-3 py-1.5 rounded-lg text-sm font-semibold border transition-all",
                                                newSessionForm.type === t
                                                    ? SESSION_TYPE_COLORS[t] + " shadow-sm"
                                                    : "border-slate-200 text-slate-600 bg-white hover:bg-slate-50"
                                            )}
                                        >
                                            {t}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {newSessionForm.type === "Autre" && (
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs font-medium text-slate-600">
                                        Nom de la session (obligatoire pour "Autre")
                                    </label>
                                    <input
                                        type="text"
                                        value={newSessionForm.customTypeLabel}
                                        onChange={(e) =>
                                            setNewSessionForm((p) => ({ ...p, customTypeLabel: e.target.value }))
                                        }
                                        placeholder='Ex. "Atelier produit", "Point hebdo"...'
                                        className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                            )}
                        </div>

                        {/* Session date */}
                        <div className="space-y-1">
                            <label className="text-sm font-semibold text-slate-700 block">Date de la session</label>
                            <p className="text-xs text-slate-500 mb-1">
                                Par défaut, on utilise la date de l&apos;enregistrement Leexi (ou la date du jour), mais vous
                                pouvez la modifier ici.
                            </p>
                            <DateInput
                                value={sessionDateInput}
                                onChange={(e) => setSessionDateInput(e.target.value)}
                                className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                            />
                        </div>

                        {/* Transcript / CR source selector + content */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <label className="text-sm font-semibold text-slate-700">Source du contenu</label>
                            </div>
                            <div className="inline-flex rounded-full bg-slate-100 p-1 gap-1">
                                <button
                                    onClick={() => setTranscriptMode("leexi")}
                                    className={cn(
                                        "px-3 py-1.5 text-xs font-medium rounded-full flex items-center gap-1",
                                        transcriptMode === "leexi"
                                            ? "bg-white text-primary-600 shadow-sm"
                                            : "text-slate-600"
                                    )}
                                >
                                    <Mic className="w-3 h-3" />
                                    Depuis Leexi
                                </button>
                                <button
                                    onClick={() => setTranscriptMode("text")}
                                    className={cn(
                                        "px-3 py-1.5 text-xs font-medium rounded-full flex items-center gap-1",
                                        transcriptMode === "text"
                                            ? "bg-white text-primary-600 shadow-sm"
                                            : "text-slate-600"
                                    )}
                                >
                                    <FileText className="w-3 h-3" />
                                    Coller une transcription
                                </button>
                                <button
                                    onClick={() => setTranscriptMode("cr")}
                                    className={cn(
                                        "px-3 py-1.5 text-xs font-medium rounded-full flex items-center gap-1",
                                        transcriptMode === "cr"
                                            ? "bg-white text-primary-600 shadow-sm"
                                            : "text-slate-600"
                                    )}
                                >
                                    <FileText className="w-3 h-3" />
                                    CR déjà rédigé
                                </button>
                            </div>

                            {transcriptMode === "leexi" ? (
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-sm font-semibold text-slate-700">Transcription Leexi</label>
                                        <button onClick={fetchLeexiTranscriptions} className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1">
                                            <RefreshCw className={cn("w-3 h-3", isLoadingLeexi && "animate-spin")} />
                                            Actualiser
                                        </button>
                                    </div>
                                    {isLoadingLeexi ? (
                                        <div className="flex items-center justify-center py-8 border border-slate-200 rounded-xl">
                                            <Loader2 className="w-6 h-6 animate-spin text-primary-500" />
                                        </div>
                                    ) : leexiTranscriptions.length === 0 ? (
                                        <div className="text-center py-8 border border-dashed border-slate-200 rounded-xl">
                                            <Mic className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                            <p className="text-sm text-slate-500">Aucune transcription trouvée dans Leexi</p>
                                            <p className="text-xs text-slate-400 mt-1">Vérifiez que les enregistrements sont liés à ce client ou utilisez le mode "Coller une transcription".</p>
                                        </div>
                                    ) : (
                                        <div className="space-y-2 max-h-60 overflow-y-auto">
                                            {leexiTranscriptions.map((t) => (
                                                <button
                                                    key={t.id}
                                                    onClick={() => {
                                                        setNewSessionForm((p) => ({
                                                            ...p,
                                                            leexiId: t.id,
                                                        }));
                                                        setSessionDateInput(
                                                            t.date ? t.date.slice(0, 10) : ""
                                                        );
                                                    }}
                                                    className={cn(
                                                        "w-full text-left p-3 rounded-xl border transition-all",
                                                        newSessionForm.leexiId === t.id
                                                            ? "border-primary-400 bg-primary-50 shadow-sm"
                                                            : "border-slate-200 bg-white hover:border-primary-200 hover:bg-slate-50"
                                                    )}
                                                >
                                                    <div className="flex items-center justify-between gap-3">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <Mic className={cn("w-4 h-4 shrink-0", newSessionForm.leexiId === t.id ? "text-primary-600" : "text-slate-400")} />
                                                            <div className="min-w-0">
                                                                <p className={cn("text-sm font-semibold truncate", newSessionForm.leexiId === t.id ? "text-primary-900" : "text-slate-900")}>
                                                                    {t.title}
                                                                </p>
                                                                {t.participants.length > 0 && (
                                                                    <p className="text-xs text-slate-500 truncate">{t.participants.join(", ")}</p>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="text-right shrink-0">
                                                            <p className="text-xs font-medium text-slate-700">
                                                                {new Date(t.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                                                            </p>
                                                            <p className="text-xs text-slate-400">
                                                                {Math.round(t.duration / 60)} min
                                                            </p>
                                                        </div>
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ) : transcriptMode === "text" ? (
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-slate-700">Transcription (texte)</label>
                                    <textarea
                                        value={manualTranscript}
                                        onChange={(e) => setManualTranscript(e.target.value)}
                                        rows={8}
                                        placeholder="Collez ici la transcription de la session (ou un récap très détaillé)..."
                                        className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                                    />
                                    <p className="text-[11px] text-slate-400">
                                        {manualTranscript.length} caractères{" "}
                                        {manualTranscript.length > 0 && manualTranscript.length < 20 && "(minimum 20)"}
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <div>
                                        <label className="text-sm font-semibold text-slate-700 block mb-1">
                                            Compte rendu déjà préparé (markdown)
                                        </label>
                                        <textarea
                                            value={manualCR}
                                            onChange={(e) => setManualCR(e.target.value)}
                                            rows={6}
                                            placeholder="Collez ici le compte rendu final (titre, sections, prochaines étapes, etc.)..."
                                            className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-sm font-semibold text-slate-700 block mb-1">
                                            Mail de synthèse déjà préparé (optionnel)
                                        </label>
                                        <textarea
                                            value={manualSummaryEmail}
                                            onChange={(e) => setManualSummaryEmail(e.target.value)}
                                            rows={4}
                                            placeholder="Collez ici le mail de synthèse si vous l'avez déjà rédigé..."
                                            className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                                        />
                                    </div>
                                    <p className="text-[11px] text-slate-400">
                                        Le CR et le mail seront enregistrés tels quels, sans génération automatique.
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Email notification toggle */}
                        <div className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50">
                            <button
                                onClick={() => {
                                    if (!client?.email) return;
                                    setNewSessionForm(p => ({ ...p, notifyByEmail: !p.notifyByEmail }));
                                }}
                                disabled={!client?.email}
                                className={cn(
                                    "w-10 h-6 rounded-full relative transition-colors shrink-0 mt-0.5",
                                    !client?.email
                                        ? "bg-slate-200 cursor-not-allowed opacity-60"
                                        : newSessionForm.notifyByEmail
                                            ? "bg-primary-600"
                                            : "bg-slate-300"
                                )}
                            >
                                <span
                                    className={cn(
                                        "absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform",
                                        newSessionForm.notifyByEmail ? "translate-x-5" : "translate-x-1"
                                    )}
                                />
                            </button>
                            <div>
                                <p className="text-sm font-semibold text-slate-900">
                                    Envoyer le mail de synthèse automatiquement
                                </p>
                                {client.email ? (
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {newSessionForm.notifyByEmail
                                            ? <>Le mail sera envoyé à <span className="font-medium text-slate-700">{client.email}</span> lors de la sauvegarde.</>
                                            : <>Le mail ne sera pas envoyé. Vous pourrez le copier manuellement depuis la fiche session.</>
                                        }
                                    </p>
                                ) : (
                                    <p className="text-xs text-amber-600 mt-0.5 flex items-center gap-1">
                                        <AlertCircle className="w-3 h-3" />
                                        Aucun email configuré pour ce client : ajoutez-le dans l’onglet Fiche.
                                    </p>
                                )}
                            </div>
                        </div>

                        <ModalFooter>
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    if (!isGeneratingCR) {
                                        setShowNewSessionModal(false);
                                    }
                                }}
                                disabled={isGeneratingCR}
                            >
                                Annuler
                            </Button>
                            <Button
                                variant="primary"
                                onClick={handleGenerateCR}
                                isLoading={isGeneratingCR}
                                disabled={
                                    isGeneratingCR ||
                                    (transcriptMode === "leexi"
                                        ? !newSessionForm.leexiId
                                        : transcriptMode === "text"
                                            ? manualTranscript.trim().length < 20
                                            : manualCR.trim().length === 0)
                                }
                                className="gap-2"
                            >
                                <AiMark className="w-4 h-4" />
                                {transcriptMode === "cr" ? "Utiliser ce CR" : "Générer le CR"}
                            </Button>
                        </ModalFooter>
                    </div>
                ) : (
                    /* ── Generated CR preview ── */
                    <div className="space-y-4">
                        <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
                            <button
                                onClick={() => setShowCRTab("cr")}
                                className={cn("flex-1 py-2 text-sm font-semibold rounded-md transition-all",
                                    showCRTab === "cr" ? "bg-white text-primary-600 shadow-sm" : "text-slate-600"
                                )}
                            >
                                Compte rendu
                            </button>
                            <button
                                onClick={() => setShowCRTab("email")}
                                className={cn("flex-1 py-2 text-sm font-semibold rounded-md transition-all",
                                    showCRTab === "email" ? "bg-white text-primary-600 shadow-sm" : "text-slate-600"
                                )}
                            >
                                Mail de synthèse
                            </button>
                        </div>

                        <div className="border border-slate-200 rounded-xl p-4 max-h-80 overflow-y-auto bg-slate-50 prose prose-sm prose-slate max-w-none">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {showCRTab === "cr" ? generatedCR.cr : generatedCR.email}
                            </ReactMarkdown>
                        </div>

                        {/* Notify email info */}
                        <div className={cn(
                            "flex items-center gap-2 p-3 rounded-lg text-sm",
                            newSessionForm.notifyByEmail
                                ? "bg-primary-50 border border-primary-200 text-primary-700"
                                : "bg-slate-50 border border-slate-200 text-slate-600"
                        )}>
                            <Send className="w-4 h-4 shrink-0" />
                            {newSessionForm.notifyByEmail && client.email
                                ? <>Le mail de synthèse sera envoyé automatiquement à <span className="font-semibold">{client.email}</span> lors de la sauvegarde.</>
                                : "Le mail de synthèse ne sera pas envoyé automatiquement — vous pourrez le copier depuis la fiche session."
                            }
                        </div>

                        {/* ── AI Task Extraction ── */}
                        <div className="border border-slate-200 rounded-xl p-4 bg-white">
                            <AITaskExtractor
                                content={generatedCR.cr}
                                clientName={client.name}
                                sessionType={newSessionForm.type}
                                tasks={extractedTasks}
                                onTasksChange={setExtractedTasks}
                            />
                        </div>

                        <ModalFooter>
                            <Button variant="ghost" onClick={() => setGeneratedCR(null)} disabled={isSavingSession}>
                                ← Retour
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(showCRTab === "cr" ? generatedCR.cr : generatedCR.email); success("Copié", ""); }}>
                                <Copy className="w-3.5 h-3.5 mr-1.5" /> Copier
                            </Button>
                            <Button variant="primary" onClick={handleSaveSession} isLoading={isSavingSession} className="gap-2">
                                <CheckCircle2 className="w-4 h-4" />
                                Enregistrer la session
                            </Button>
                        </ModalFooter>
                    </div>
                )}
            </Modal>

        </div>
    );
}
