"use client";

import { useState, useRef, useEffect, useCallback, memo } from "react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import {
    X,
    MoreVertical,
    CheckCircle,
    Archive,
    Users,
    Send,
    Paperclip,
    ChevronDown,
    Clock,
    Loader2,
    CheckCheck,
    Maximize2,
    Minimize2,
} from "@/components/icons";
import { FOCUS_RING } from "@/components/ui/recipes";
import { RichTextEditor } from "./RichTextEditor";
import { MessageContent } from "./MessageContent";
import { MessageAttachments } from "./MessageAttachments";
import { MessageReactions } from "./MessageReactions";
import { ThreadSummary } from "./ThreadSummary";
import { SuggestionChips } from "./SuggestionChips";
import { TemplatePicker } from "./TemplatePicker";
import type { CommsThreadView, CommsMessageView } from "@/lib/comms/types";

interface ThreadViewProps {
    thread: CommsThreadView;
    onClose: () => void;
    onStatusChange: (status: "RESOLVED" | "ARCHIVED") => void;
    onSendMessage: (
        content: string,
        opts?: { mentionIds?: string[]; files?: File[] }
    ) => Promise<void>;
    onReactionToggle?: (messageId: string, emoji: string) => Promise<void>;
    currentUserId: string;
    typingUserName?: string;
    /** When true, parent should hide page header/stats and collapse list for near full-screen chat */
    focusMode?: boolean;
    onFocusModeChange?: (active: boolean) => void;
    isRecipientOnline?: boolean;
    onTyping?: (isTyping: boolean) => void;
}

export function ThreadView({
    thread,
    onClose,
    onStatusChange,
    onSendMessage,
    onReactionToggle,
    currentUserId,
    typingUserName,
    focusMode,
    onFocusModeChange,
    isRecipientOnline,
    onTyping,
}: ThreadViewProps) {
    const [messageContent, setMessageContent] = useState("");
    const [mentionIds, setMentionIds] = useState<string[]>([]);
    const [files, setFiles] = useState<File[]>([]);
    const [isSending, setIsSending] = useState(false);
    const [showMenu, setShowMenu] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const typingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const mentionOptions = thread.participants.map((p) => ({
        id: p.userId,
        name: p.userName,
    }));

    const notifyTyping = useCallback(
        (isTyping: boolean) => {
            if (!onTyping) return;

            if (typingDebounceRef.current) {
                clearTimeout(typingDebounceRef.current);
                typingDebounceRef.current = null;
            }
            if (typingStopRef.current) {
                clearTimeout(typingStopRef.current);
                typingStopRef.current = null;
            }
            if (isTyping) {
                typingDebounceRef.current = setTimeout(() => {
                    typingDebounceRef.current = null;
                    onTyping(true);
                    typingStopRef.current = setTimeout(() => {
                        typingStopRef.current = null;
                        onTyping(false);
                    }, 2500);
                }, 300);
            } else {
                onTyping(false);
            }
        },
        [onTyping]
    );

    useEffect(() => {
        return () => {
            if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
            if (typingStopRef.current) clearTimeout(typingStopRef.current);
            if (onTyping) onTyping(false);
        };
    }, [thread.id, onTyping]);

    useEffect(() => {
        const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        messagesEndRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    }, [thread.messages]);

    // The actions menu closes on a click outside or Escape (focus back on its button).
    useEffect(() => {
        if (!showMenu) return;
        const onDown = (e: MouseEvent) => {
            if (!menuRef.current?.contains(e.target as Node) && !menuButtonRef.current?.contains(e.target as Node)) setShowMenu(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            setShowMenu(false);
            menuButtonRef.current?.focus();
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [showMenu]);

    const handleSend = async () => {
        const trimmed = messageContent.trim();
        if ((!trimmed && files.length === 0) || isSending) return;

        notifyTyping(false);
        setIsSending(true);
        try {
            await onSendMessage(trimmed, {
                mentionIds: mentionIds.length > 0 ? mentionIds : undefined,
                files: files.length > 0 ? files : undefined,
            });
            setMessageContent("");
            setMentionIds([]);
            setFiles([]);
        } finally {
            setIsSending(false);
        }
    };

    // Helper to get display title for thread
    const getThreadTitle = () => {
        if (thread.channelType === "DIRECT") {
            const otherParticipant = thread.participants.find(p => p.userId !== currentUserId);
            if (otherParticipant) {
                return otherParticipant.userName;
            }
            if (thread.subject.startsWith("Message avec ")) {
                return thread.subject.replace("Message avec ", "");
            }
        }
        return thread.subject;
    };

    const threadTitle = getThreadTitle();
    const hasStatusActions = thread.status === "OPEN" || thread.status === "RESOLVED";
    const ICON_BUTTON = cn("rounded-control p-2 transition-colors active:scale-[0.96]", FOCUS_RING);

    return (
        <div className="flex flex-col h-full bg-white dark:bg-[#151c2a]">
            <header className="h-12 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-4 bg-white/80 dark:bg-[#151c2a]/90 backdrop-blur-sm z-10 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="size-8 rounded-full bg-primary-100 dark:bg-indigo-900/50 flex items-center justify-center text-xs font-semibold text-primary-600 dark:text-indigo-400 shrink-0">
                        {threadTitle.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-slate-900 dark:text-white truncate text-sm">{threadTitle}</h3>
                            {isRecipientOnline && (
                                <span className="flex items-center gap-1.5 shrink-0 text-[12px] text-success-ink">
                                    <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden>
                                        <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                                        <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
                                    </span>
                                    En ligne
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                    {onFocusModeChange && (
                        <button
                            type="button"
                            onClick={() => onFocusModeChange(!focusMode)}
                            aria-pressed={!!focusMode}
                            aria-label={focusMode ? "Quitter le plein écran" : "Afficher la discussion en plein écran"}
                            className={cn(ICON_BUTTON, focusMode ? "text-primary-700 bg-primary-50" : "text-ink-3 hover:text-ink hover:bg-surface-3")}
                        >
                            {focusMode ? <Minimize2 className="w-4 h-4" absoluteStrokeWidth aria-hidden /> : <Maximize2 className="w-4 h-4" absoluteStrokeWidth aria-hidden />}
                        </button>
                    )}
                    {hasStatusActions && (
                        <div className="relative">
                            <button
                                ref={menuButtonRef}
                                type="button"
                                onClick={() => setShowMenu(!showMenu)}
                                aria-label="Actions de la discussion"
                                aria-haspopup="menu"
                                aria-expanded={showMenu}
                                className={cn(ICON_BUTTON, showMenu ? "bg-surface-3 text-ink" : "text-ink-3 hover:text-ink hover:bg-surface-3")}
                            >
                                <MoreVertical className="w-4 h-4" absoluteStrokeWidth aria-hidden />
                            </button>
                            {showMenu && (
                                <div
                                    ref={menuRef}
                                    role="menu"
                                    aria-label="Actions de la discussion"
                                    className="absolute right-0 top-full mt-1 w-56 rounded-panel border border-transparent bg-surface py-1.5 shadow-overlay z-20"
                                >
                                    {thread.status === "OPEN" && (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => { onStatusChange("RESOLVED"); setShowMenu(false); }}
                                            className={cn("w-full flex items-center gap-3 px-4 py-2 text-[14px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink", FOCUS_RING)}
                                        >
                                            <CheckCircle className="w-4 h-4 text-success" absoluteStrokeWidth aria-hidden />
                                            <span>Marquer comme résolue</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => { onStatusChange("ARCHIVED"); setShowMenu(false); }}
                                        className={cn("w-full flex items-center gap-3 px-4 py-2 text-[14px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink", FOCUS_RING)}
                                    >
                                        <Archive className="w-4 h-4 text-ink-3" absoluteStrokeWidth aria-hidden />
                                        <span>Archiver</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                    <button type="button" onClick={onClose} aria-label="Fermer la discussion" className={cn(ICON_BUTTON, "text-ink-3 hover:text-ink hover:bg-surface-3")}>
                        <X className="w-4 h-4" absoluteStrokeWidth aria-hidden />
                    </button>
                </div>
            </header>

            {typingUserName && (
                <div className="flex items-center gap-2 px-4 py-1.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex gap-0.5">
                        <span className="w-1.5 h-1.5 bg-primary-500 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                        <span className="w-1.5 h-1.5 bg-primary-500 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                        <span className="w-1.5 h-1.5 bg-primary-500 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                    </div>
                    <p className="text-xs text-primary-600 dark:text-indigo-400 font-medium">{typingUserName} écrit…</p>
                </div>
            )}

            {thread.messages.length >= 5 && <ThreadSummary threadId={thread.id} />}

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-1 bg-slate-50 dark:bg-slate-900/50">
                {thread.messages.length > 0 && (
                    <div className="flex justify-center py-2">
                        <span className="text-xs font-medium text-slate-400 bg-slate-200 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
                            {format(new Date(thread.messages[0].createdAt), "EEEE d MMMM", { locale: fr })}
                        </span>
                    </div>
                )}
                {thread.messages.map((message, index) => {
                    const isOwn = message.author.id === currentUserId;
                    const prevMessage = index > 0 ? thread.messages[index - 1] : null;
                    const sameAuthor = !!(prevMessage && prevMessage.author.id === message.author.id);
                    const showAvatar = !sameAuthor;
                    const currentDate = new Date(message.createdAt).toDateString();
                    const prevDate = prevMessage ? new Date(prevMessage.createdAt).toDateString() : null;
                    const showDateSeparator = prevDate && currentDate !== prevDate;

                    return (
                        <div key={message.id}>
                            {showDateSeparator && (
                                <div className="flex justify-center py-3">
                                    <span className="text-xs font-medium text-slate-400 bg-slate-200 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
                                        {format(new Date(message.createdAt), "EEEE d MMMM", { locale: fr })}
                                    </span>
                                </div>
                            )}
                            <MessageBubble
                                message={message}
                                isOwn={isOwn}
                                showAvatar={showAvatar}
                                sameAuthor={sameAuthor}
                                currentUserId={currentUserId}
                                onReactionToggle={onReactionToggle}
                            />
                        </div>
                    );
                })}
                <div ref={messagesEndRef} />
            </div>

            {thread.status === "OPEN" && !thread.isBroadcast && (
                <div className="p-4 bg-white dark:bg-[#151c2a] border-t border-slate-200 dark:border-slate-800 shrink-0">
                    <div className="max-w-4xl mx-auto flex flex-col gap-2">
                        {!messageContent && thread.messages.length > 0 && (
                            <div className="flex gap-2 mb-1">
                                <SuggestionChips threadId={thread.id} onSelect={setMessageContent} />
                                <TemplatePicker onSelect={setMessageContent} />
                            </div>
                        )}
                        <MessageAttachments files={files} onChange={setFiles} disabled={isSending} />
                        <div className="relative bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-sm focus-within:ring-2 focus-within:ring-primary-500/20 focus-within:border-primary-500 transition-[box-shadow,border-color]">
                            <RichTextEditor
                                value={messageContent}
                                onChange={(v, ids) => {
                                    setMessageContent(v);
                                    setMentionIds(ids);
                                    if (thread.status === "OPEN" && !thread.isBroadcast) notifyTyping(true);
                                }}
                                onBlur={() => notifyTyping(false)}
                                onSubmit={handleSend}
                                placeholder="Écrire un message... @mention pour notifier"
                                disabled={isSending}
                                mentionOptions={mentionOptions}
                                minRows={2}
                                maxRows={6}
                            />
                            <div className="flex justify-between items-center px-3 pb-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                <div className="flex items-center gap-2 text-[12px] text-ink-3">
                                    <span>Visible par : Tous les participants</span>
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={handleSend}
                                        disabled={(!messageContent.trim() && files.length === 0) || isSending}
                                        className={cn(
                                            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm",
                                            (messageContent.trim() || files.length > 0)
                                                ? "bg-primary-500 hover:bg-primary-600 text-white"
                                                : "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
                                        )}
                                    >
                                        Envoyer <Send className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {thread.status !== "OPEN" && (
                <div className="px-6 py-4 bg-slate-50 border-t border-slate-200">
                    <div className="flex items-center justify-center gap-3">
                        {thread.status === "RESOLVED" ? <CheckCircle className="w-5 h-5 text-emerald-500" /> : <Archive className="w-5 h-5 text-slate-400" />}
                        <span className="text-sm font-medium text-slate-600">
                            Cette discussion est {thread.status === "RESOLVED" ? "résolue" : "archivée"}
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
}

function MessageBubble({
    message,
    isOwn,
    showAvatar,
    sameAuthor,
    currentUserId,
    onReactionToggle,
}: {
    message: CommsMessageView;
    isOwn: boolean;
    showAvatar: boolean;
    sameAuthor: boolean;
    currentUserId: string;
    onReactionToggle?: (messageId: string, emoji: string) => Promise<void>;
}) {
    if (message.type === "SYSTEM") {
        return (
            <div className="flex justify-center py-2">
                <span className="text-xs text-slate-500 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full font-medium">
                    {message.content}
                </span>
            </div>
        );
    }

    const hasReadReceipt = isOwn && message.readBy && message.readBy.length > 0;

    return (
        <div className={cn("flex gap-2.5 group", sameAuthor && "mt-0.5", isOwn ? "flex-row-reverse" : "flex-row")}>
            {showAvatar ? (
                <div aria-hidden className={cn("size-7 rounded-full flex items-center justify-center text-[12px] font-semibold flex-shrink-0 mt-0.5", isOwn ? "bg-primary-600 text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300")}>
                    {message.author.initials}
                </div>
            ) : <div className="size-7 flex-shrink-0 w-[26px]" />}

            <div className={cn("flex flex-col gap-0.5 max-w-[75%]", isOwn && "items-end")}>
                {showAvatar && (
                    <div className={cn("flex items-baseline gap-1.5 px-0.5", isOwn && "flex-row-reverse")}>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">{isOwn ? "Vous" : message.author.name}</span>
                        <span className="text-[12px] text-ink-3 flex items-center gap-0.5">
                            {format(new Date(message.createdAt), "HH:mm", { locale: fr })}
                            {(message as { isOptimistic?: boolean }).isOptimistic && (
                                <span className="flex items-center gap-0.5 text-primary-500"><Loader2 className="w-2.5 h-2.5 animate-spin" /> Envoi…</span>
                            )}
                        </span>
                    </div>
                )}
                <div className={cn("px-3 py-2 text-sm leading-snug shadow-sm", (message as { isOptimistic?: boolean }).isOptimistic && "opacity-90", isOwn ? "bg-primary-500 text-white rounded-xl rounded-tr-sm" : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl rounded-tl-sm")}>
                    <MessageContent content={message.content} isOwn={isOwn} className={isOwn ? "text-white" : ""} />
                    {message.isEdited && <span className={cn("text-[12px] ml-2", isOwn ? "text-primary-100" : "text-ink-3")}>(modifié)</span>}
                </div>
                {hasReadReceipt && (
                    <span className="text-xs font-medium text-slate-400 flex items-center gap-1">Lu <CheckCheck className="w-3.5 h-3.5" /></span>
                )}
                {message.type === "TEXT" && !(message as { isOptimistic?: boolean }).isOptimistic && (
                    <MessageReactions
                        messageId={message.id}
                        reactions={message.reactions ?? []}
                        currentUserId={currentUserId}
                        onToggle={(msgId, emoji) => onReactionToggle?.(msgId, emoji) ?? Promise.resolve()}
                        isOwn={isOwn}
                    />
                )}
                {message.attachments.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                        {message.attachments.map((att) => (
                            <a key={att.id} href={att.url} target="_blank" rel="noopener noreferrer" className={cn("flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg transition-colors", isOwn ? "bg-primary-400/30 text-primary-100 hover:bg-primary-400/50" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
                                <Paperclip className="w-3.5 h-3.5" /> {att.filename}
                            </a>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

const MemoizedThreadView = memo(ThreadView);
export default MemoizedThreadView;
