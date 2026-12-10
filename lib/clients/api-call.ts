/** A fetch to our API from the browser: `success: false` becomes a thrown error carrying the server's sentence. */
export async function apiCall<T>(url: string, method = "GET", body?: unknown): Promise<T> {
    const res = await fetch(url, {
        method,
        ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = await res.json();
    if (!json.success) {
        // Zod messages arrive as "bookingLinks.0.url: Lien invalide…": keep the sentence.
        throw new Error(String(json.error || "Enregistrement impossible").replace(/^[\w.]+: /, ""));
    }
    return json.data as T;
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Enregistrement impossible");
