import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Shown the moment a menu entry is clicked, while the page arrives (loading.tsx of each portal).
 * Fades in after a short delay: a page that is already there never flashes a skeleton.
 */
export function PageLoading() {
    return (
        <div className="w-full p-2 animate-in fade-in duration-200 delay-150 fill-mode-both" role="status">
            <span className="sr-only">Chargement de la page</span>
            <div aria-hidden>
                <div className="mb-5 flex items-center justify-between gap-4">
                    <Skeleton className="h-7 w-56" />
                    <Skeleton className="h-8 w-32" />
                </div>
                <Skeleton className="mb-3 h-9 w-full" />
                <div className="space-y-2">
                    {Array.from({ length: 8 }, (_, i) => (
                        <Skeleton key={i} className="h-11 w-full" />
                    ))}
                </div>
            </div>
        </div>
    );
}
