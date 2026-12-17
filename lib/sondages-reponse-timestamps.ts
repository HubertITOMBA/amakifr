/**
 * Affichage des horodatages de réponse (ADMIN).
 */

/**
 * True si une dernière modification distincte de la première soumission doit être affichée.
 * Tolère une seconde d'écart (écritures quasi simultanées).
 */
export function hasDistinctLastModification(
  soumiseLe: string | Date,
  modifieLe: string | Date
): boolean {
  const s = new Date(soumiseLe).getTime();
  const m = new Date(modifieLe).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(m)) return false;
  return m - s > 1000;
}

/**
 * Formate une date/heure pour l'admin (fr-FR, Europe/Paris).
 */
export function formatAdminDateTimeFr(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}