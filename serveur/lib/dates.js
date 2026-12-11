/** dates.js — Conversions de dates selon le fuseau de l'école (America/Toronto = heure du Québec). */
export const FUSEAU = process.env.FUSEAU || 'America/Toronto';

/** « 2026-12-11 14:05 » (ou avec secondes) dans le fuseau donné. */
export function formaterDate(d, { secondes = false, fuseau = FUSEAU } = {}) {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x)) return '';
  const s = x.toLocaleString('sv-SE', { timeZone: fuseau, hour12: false });
  return secondes ? s : s.slice(0, 16);
}

/** Décalage (ms) du fuseau à l'instant donné : heure locale − UTC. */
function decalage(instant, fuseau) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(instant).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Une « heure murale » (lue dans un fichier Excel exporté de Google Sheets, où les dates n'ont pas de fuseau)
 * devient un vrai instant. murale : Date dont les champs UTC portent l'heure locale de la feuille.
 */
export function muraleVersInstant(murale, fuseau = FUSEAU) {
  const t = murale.getTime();
  let instant = new Date(t - decalage(new Date(t), fuseau));
  instant = new Date(t - decalage(instant, fuseau)); // 2e passe : changements d'heure
  return instant;
}

/** Inverse de muraleVersInstant : pour écrire une date dans un fichier Excel destiné à Google Sheets. */
export function instantVersMurale(instant, fuseau = FUSEAU) {
  const x = instant instanceof Date ? instant : new Date(instant);
  return new Date(x.getTime() + decalage(x, fuseau));
}
