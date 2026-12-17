/**
 * Classes Tailwind partagées — détail ADMIN Quiz / sondages (phase ergonomie).
 * Ne modifie pas le design system global.
 */

/** Liste d’onglets : fond neutre, espacement confortable. */
export const sondageAdminTabsListClass =
  "mb-4 flex flex-wrap h-auto gap-2 w-full justify-start rounded-lg bg-slate-100/80 p-1.5 border border-slate-200";

/**
 * Déclencheur d’onglet : inactif gris clair / actif bleu contrasté (WCAG AA visé).
 */
export const sondageAdminTabsTriggerClass =
  "rounded-md px-4 py-2.5 text-base min-h-11 font-medium transition-colors " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 " +
  "data-[state=inactive]:bg-[#E5E7EB] data-[state=inactive]:text-[#1F2937] " +
  "hover:data-[state=inactive]:bg-slate-300 " +
  "data-[state=active]:bg-[#1D4ED8] data-[state=active]:text-white data-[state=active]:font-semibold " +
  "data-[state=active]:shadow-md border border-transparent data-[state=active]:border-blue-900/20";

export const sondageAdminStatBoxClass =
  "rounded-lg border border-blue-200 bg-blue-50/80 p-3 text-center shadow-sm";

export const sondageAdminStatLabelClass =
  "text-sm text-slate-700 font-medium";

export const sondageAdminStatValueClass =
  "text-xl font-bold text-blue-900 tabular-nums";