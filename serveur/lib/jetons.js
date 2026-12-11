/**
 * jetons.js — Hachage des NIP et jetons signés (HMAC-SHA256).
 * ⚠️ Ces fonctions reproduisent EXACTEMENT celles des scripts Google (Utilities.computeDigest,
 * computeHmacSha256Signature, base64EncodeWebSafe) : les NIP et les jetons existants restent valides.
 */
import crypto from 'node:crypto';

/** hacher_(texte) du script Google : SHA-256 de l'UTF-8, en base64 standard (avec « = »). */
export const hacher = (texte) => crypto.createHash('sha256').update(String(texte), 'utf8').digest('base64');

/** Comparaison à temps constant. */
export function egaux(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Jeton de session opaque (même forme que dans les scripts : 40 caractères). */
export const nouveauJeton = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().slice(0, 8);
/** Sel de NIP (même forme que Utilities.getUuid()). */
export const nouveauSel = () => crypto.randomUUID();
/** Secret partagé des applications : 64 caractères hexadécimaux. */
export const nouveauSecret = () => crypto.randomBytes(32).toString('hex');
/** Identifiant court : préfixe + n caractères hexadécimaux (ex. minitests « t… », pratiques « p… »). */
export const nouvelId = (prefixe, n) => prefixe + crypto.randomUUID().replace(/-/g, '').slice(0, n);

const b64url = (buf) => Buffer.from(buf).toString('base64url'); // sans « = », comme le portail

/** Signe une charge utile : base64url(JSON) + '.' + base64url(HMAC-SHA256(corps, secret)). */
export function signerJeton(charge, secret) {
  if (!secret) throw new Error('HUB_SECRET manquant');
  const corps = b64url(Buffer.from(JSON.stringify(charge), 'utf8'));
  return corps + '.' + b64url(crypto.createHmac('sha256', secret).update(corps).digest());
}

/**
 * Vérifie un jeton du portail. Renvoie la charge utile, ou null si la signature, l'application (aud)
 * ou la durée ne conviennent pas. graceMs : délai accepté après l'expiration (envois hors ligne).
 */
export function lireJeton(jeton, secret, { aud, graceMs = 0 } = {}) {
  if (!secret) return null;
  const m = String(jeton || '').split('.');
  if (m.length !== 2 || !m[0] || !m[1]) return null;
  const sig = b64url(crypto.createHmac('sha256', secret).update(m[0]).digest());
  if (!egaux(sig, m[1])) return null;
  let p;
  try { p = JSON.parse(Buffer.from(m[0], 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!p || (aud && p.aud !== aud)) return null;
  if (Date.now() > Number(p.exp || 0) + graceMs) return null;
  return p;
}
