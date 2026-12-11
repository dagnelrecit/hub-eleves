/**
 * courriel.js — Remplace MailApp. Envoi par SMTP (ex. la boîte courriel OVH du domaine) si SMTP_HOTE est défini;
 * sinon le courriel est seulement noté dans le journal (rien ne bloque).
 */
export function creerCourriel(env = process.env) {
  const envoyes = []; // pour les tests
  let transport = null;
  async function obtenirTransport() {
    if (transport || !env.SMTP_HOTE) return transport;
    const nodemailer = (await import('nodemailer')).default;
    transport = nodemailer.createTransport({
      host: env.SMTP_HOTE, port: Number(env.SMTP_PORT || 465), secure: String(env.SMTP_PORT || 465) === '465',
      auth: env.SMTP_UTILISATEUR ? { user: env.SMTP_UTILISATEUR, pass: env.SMTP_MOT_DE_PASSE } : undefined,
    });
    return transport;
  }
  return {
    envoyes,
    /** Ne lance jamais d'erreur (comme envoyerCourriel_ du script) : renvoie true si envoyé. */
    async envoyer({ to, subject, body, name }) {
      envoyes.push({ to, subject, body, name });
      try {
        const t = await obtenirTransport();
        if (!t) { console.log(`[courriel] (SMTP non configuré) à ${to} : ${subject}`); return false; }
        const de = env.SMTP_EXPEDITEUR || env.SMTP_UTILISATEUR;
        await t.sendMail({ from: name ? `"${name}" <${de}>` : de, to, subject, text: body });
        return true;
      } catch (e) { console.warn('[courriel] non envoyé :', e.message); return false; }
    },
  };
}
