"use client";

// ============================================
// Raccourcis clavier — the switch for single-key shortcuts of the SDR space
// (lib/sdr/shortcuts, WCAG 2.1.4). Stored on this browser, applied at once.
// ============================================

import { Keyboard } from "@/components/icons";
import { Switch } from "@/components/ui";
import { setSingleKeyShortcuts, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
import { SettingsCard } from "./SettingsUI";

export function ShortcutsPanel() {
    const on = useSingleKeyShortcuts();
    return (
        <SettingsCard icon={Keyboard} title="Raccourcis clavier" subtitle="Réglage propre à ce navigateur, appliqué tout de suite.">
            <Switch
                checked={on}
                onChange={setSingleKeyShortcuts}
                label="Raccourcis à une touche"
                description="Une seule touche, sans Ctrl ni Alt, agit directement : J et K pour passer d'un prospect à l'autre, 1 à 9 pour le résultat, R, V et S pour Rappels, Mes RDV et Mes stats, / pour rechercher. Désactivez-les s'ils se déclenchent par erreur, par exemple avec la dictée vocale. Les raccourcis avec Ctrl ou Alt (Ctrl+K, Ctrl+Entrée, Alt+1 à 5) restent actifs."
            />
        </SettingsCard>
    );
}

export default ShortcutsPanel;
