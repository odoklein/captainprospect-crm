/**
 * fetch + the API's { success, data, error } envelope. The thrown message says
 * what failed and what to do; the server's own message wins when it sends one.
 */
export async function fetchJson<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
        response = await fetch(input, init);
    } catch {
        throw new Error("Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.");
    }
    const json = await response.json().catch(() => null);
    if (!response.ok || !json?.success) {
        const fallback =
            response.status === 403
                ? "Vous n'avez pas accès à ce RDV. Rechargez la page ; si cela continue, prévenez votre manager."
                : response.status === 404
                    ? "Ce RDV n'existe plus. Rechargez la page pour mettre la liste à jour."
                    : "La demande n'a pas abouti. Réessayez ; si cela continue, prévenez votre manager.";
        throw new Error(json?.error || fallback);
    }
    return json.data as T;
}
