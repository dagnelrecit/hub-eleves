/**
 * feuilles.js — Outil GÉNÉRIQUE de migration Google Sheets ⇄ PostgreSQL (le même pour toutes les applications).
 * Ce qui change d'une application à l'autre est décrit dans serveur/migration/correspondance.js.
 *
 *   node lib/migrer-feuilles.js verifier  --fichier export.xlsx                 lit le fichier et affiche ce qui serait importé
 *   node lib/migrer-feuilles.js importer  --fichier export.xlsx --essai         importe, vérifie les totaux, puis ANNULE tout (répétition)
 *   node lib/migrer-feuilles.js importer  --fichier export.xlsx [--remplacer]   importe pour vrai (--remplacer : vide d'abord les tables)
 *   node lib/migrer-feuilles.js exporter  --fichier retour.xlsx                 PostgreSQL → fichier Excel à réimporter dans Google Sheets
 *
 * Le fichier .xlsx vient de Google Sheets : Fichier › Télécharger › Microsoft Excel (.xlsx). Tous les onglets d'un coup,
 * avec les vraies dates (un CSV perdrait le type des cellules et ne contient qu'un onglet).
 * La feuille Google n'est JAMAIS modifiée par cet outil.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { muraleVersInstant, instantVersMurale, FUSEAU } from './dates.js';

/* ---------------- Conversions (cellule de la feuille → valeur SQL, et retour) ---------------- */
const vide = (v) => v === null || v === undefined || v === '';
const texte = (v) => (vide(v) ? '' : v instanceof Date ? v.toISOString() : String(v));
const vrai = (v) => v === true || String(v).toUpperCase() === 'TRUE' || String(v).toLowerCase() === 'oui';
const faux = (v) => v === false || String(v).toUpperCase() === 'FALSE' || String(v).toLowerCase() === 'non';
const liste = (v) => texte(v).split(',').map((x) => x.trim()).filter(Boolean);

function date(v, fuseau) {
  if (vide(v)) return null;
  if (v instanceof Date) return muraleVersInstant(v, fuseau);
  const s = String(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s); // heure locale de la feuille
  if (m) return muraleVersInstant(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))), fuseau);
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

/** Types de colonnes. lire : feuille → SQL; ecrire : SQL → feuille (export de retour). */
export const T = {
  texte:      { lire: (v) => texte(v), ecrire: (v) => (v == null ? '' : String(v)) },
  texteMaj:   { lire: (v) => texte(v).trim().toUpperCase(), ecrire: (v) => (v == null ? '' : String(v)) },
  texteMin:   { lire: (v) => texte(v).trim().toLowerCase(), ecrire: (v) => (v == null ? '' : String(v)) },
  entier:     { lire: (v) => (vide(v) || !isFinite(Number(v)) ? null : Math.round(Number(v))), ecrire: (v) => (v == null ? '' : Number(v)) },
  nombre:     { lire: (v) => (vide(v) || !isFinite(Number(v)) ? null : Number(v)), ecrire: (v) => (v == null ? '' : Number(v)) },
  vrai:       { lire: (v) => vrai(v), ecrire: (v) => !!v },          // vide = FAUX
  pasFaux:    { lire: (v) => !faux(v), ecrire: (v) => !!v },         // vide = VRAI
  date:       { lire: (v, o) => date(v, o.fuseau), ecrire: (v, o) => (v ? instantVersMurale(v, o.fuseau) : '') },
  liste:      { lire: (v) => liste(v), ecrire: (v) => (v || []).join(',') },
  json:       { json: true, lire: (v) => { if (vide(v)) return null; try { return JSON.parse(texte(v)); } catch (e) { return undefined; } },
                ecrire: (v) => (v == null ? '' : JSON.stringify(v)) },
  /** « * » (ou vide) = tout; sinon une liste. */
  listeOuTout:{ lire: (v) => { const s = texte(v).trim(); return !s || s === '*' ? null : liste(s); }, ecrire: (v) => (v == null ? '*' : v.join(',')) },
};

/* ---------------- Lecture du fichier Excel ---------------- */
// exceljs n'est installé que pour la migration (serveur/migration/node_modules) : npm --prefix migration ci
export const DOSSIER_SERVEUR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function chargerExcel() {
  try { return createRequire(path.join(DOSSIER_SERVEUR, 'migration', 'package.json'))('exceljs'); }
  catch (e) { throw new Error("Outil de migration non installé : lance d'abord « npm --prefix migration ci » dans le dossier serveur."); }
}
function valeurCellule(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date || typeof v !== 'object') return v;
  if ('result' in v) return valeurCellule(v.result);            // formule : on garde le résultat
  if (Array.isArray(v.richText)) return v.richText.map((x) => x.text).join('');
  if ('text' in v) return String(v.text);                         // lien
  if ('error' in v) return '';
  return String(v);
}

export async function lireClasseur(fichier) {
  const ExcelJS = chargerExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(fichier);
  const onglets = {};
  wb.eachSheet((ws) => {
    const lignes = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals = [];
      for (let c = 1; c <= Math.max(ws.columnCount, row.cellCount); c++) vals.push(valeurCellule(row.getCell(c).value));
      lignes[n - 1] = vals;
    });
    onglets[ws.name] = Array.from(lignes, (l) => l || []);
  });
  return onglets;
}

/** Transforme les lignes d'un onglet en objets { champ: valeur } selon la correspondance. */
export function convertirOnglet(def, lignes, options) {
  const avertissements = [];
  const [entetes = [], ...donnees] = lignes;
  def.colonnes.forEach((c, i) => {
    if (c.entete && String(entetes[i] || '').trim() !== c.entete)
      avertissements.push(`colonne ${String.fromCharCode(65 + i)} : en-tête « ${entetes[i] || ''} » au lieu de « ${c.entete} »`);
  });
  const objets = [];
  const contexte = {}; // propre à cette lecture (ex. identifiants déjà vus)
  let ignorees = 0;
  donnees.forEach((r, n) => {
    if (!r || r.every(vide)) return;               // ligne vide
    const o = {};
    def.colonnes.forEach((c, i) => {
      let v = (c.type || T.texte).lire(r[i] ?? '', options);
      if (v === undefined) { avertissements.push(`ligne ${n + 2}, ${c.champ} : valeur illisible, laissée vide`); v = null; }
      o[c.champ] = c.transformer ? c.transformer(v, o) : v;
    });
    if (def.garder && !def.garder(o)) { ignorees++; return; }
    if (def.apresLecture) def.apresLecture(o, n + 2, contexte); // ex. compléter un identifiant manquant (n + 2 = numéro de ligne)
    objets.push(o);
  });
  return { objets, ignorees, avertissements };
}

/* ---------------- Import ---------------- */
async function insererLot(t, table, colonnes, objets) {
  const champs = colonnes.map((c) => c.champ);
  const enJson = colonnes.map((c) => !!(c.type && c.type.json));
  let inseres = 0;
  const parLot = Math.max(1, Math.floor(30000 / champs.length));
  for (let i = 0; i < objets.length; i += parLot) {
    const lot = objets.slice(i, i + parLot);
    const params = [];
    const valeurs = lot.map((o) => '(' + champs.map((c, i) => { const v = o[c]; params.push(enJson[i] && v !== null ? JSON.stringify(v) : v); return '$' + params.length; }).join(',') + ')');
    const r = await t.q(`insert into ${table} (${champs.join(',')}) values ${valeurs.join(',')} on conflict do nothing returning 1`, params);
    inseres += r.length;
  }
  return inseres;
}

export async function importer(bd, correspondance, classeur, { essai = false, remplacer = false } = {}) {
  const options = { fuseau: correspondance.fuseau || FUSEAU };
  const rapport = { date: new Date().toISOString(), essai, onglets: [], controles: [], ok: true };
  const ANNULER = Symbol('annuler');
  try {
    await bd.transaction(async (t) => {
      await t.verrou();
      const tables = correspondance.onglets.map((d) => d.table);
      const occupees = [];
      for (const table of tables) { const r = await t.un(`select count(*)::int n from ${table}`); if (r.n) occupees.push(`${table} (${r.n})`); }
      if (occupees.length && !remplacer) throw new Error(`Ces tables contiennent déjà des données : ${occupees.join(', ')}. Ajoute --remplacer pour les vider avant l'import.`);
      if (remplacer) await t.q(`truncate ${[...tables].reverse().join(', ')} restart identity cascade`);
      const donneesFeuille = {};
      for (const def of correspondance.onglets) {
        const lignes = classeur[def.onglet];
        if (!lignes) {
          if (def.facultatif) { rapport.onglets.push({ onglet: def.onglet, table: def.table, lues: 0, inserees: 0, note: 'onglet absent (facultatif)' }); donneesFeuille[def.onglet] = []; continue; }
          throw new Error(`Onglet « ${def.onglet} » introuvable dans le fichier.`);
        }
        const { objets, ignorees, avertissements } = convertirOnglet(def, lignes, options);
        donneesFeuille[def.onglet] = objets;
        const inserees = await insererLot(t, def.table, def.colonnes.filter((c) => !c.ignorer), objets);
        const enBase = (await t.un(`select count(*)::int n from ${def.table}`)).n;
        const ligne = { onglet: def.onglet, table: def.table, lues: objets.length, ignorees, inserees, doublons: objets.length - inserees, enBase, avertissements };
        ligne.ok = enBase === inserees;
        if (!ligne.ok) rapport.ok = false;
        rapport.onglets.push(ligne);
      }
      if (correspondance.apres) rapport.apres = await correspondance.apres(t, { essai, donneesFeuille });
      for (const c of correspondance.controles || []) {
        const attendu = c.feuille(donneesFeuille);
        const obtenu = Object.values((await t.un(c.sql)) || {})[0];
        const ok = String(attendu ?? '') === String(obtenu ?? '');
        if (!ok) rapport.ok = false;
        rapport.controles.push({ nom: c.nom, feuille: attendu, base: obtenu, ok });
      }
      if (essai || !rapport.ok) throw ANNULER;
    });
  } catch (e) {
    if (e !== ANNULER) throw e;
    rapport.annule = true;
  }
  return rapport;
}

/* ---------------- Export de retour (PostgreSQL → Excel pour Google Sheets) ---------------- */
export async function exporter(bd, correspondance, fichier) {
  const ExcelJS = chargerExcel();
  const options = { fuseau: correspondance.fuseau || FUSEAU };
  const wb = new ExcelJS.Workbook();
  const totaux = [];
  for (const def of correspondance.onglets) {
    const ws = wb.addWorksheet(def.onglet);
    ws.addRow(def.colonnes.map((c) => c.entete || c.champ));
    const champs = def.colonnes.map((c) => (c.ignorer ? 'null' : c.champ) + ' as "' + c.champ + '"');
    const lignes = await bd.q(`select ${champs.join(',')} from ${def.table} order by ${def.ordre || 'rang'}`);
    lignes.forEach((o) => ws.addRow(def.colonnes.map((c) => (c.versFeuille ? c.versFeuille(o) : (c.type || T.texte).ecrire(o[c.champ], options)))));
    ws.getRow(1).font = { bold: true };
    totaux.push({ onglet: def.onglet, lignes: lignes.length });
  }
  await wb.xlsx.writeFile(fichier);
  return totaux;
}
