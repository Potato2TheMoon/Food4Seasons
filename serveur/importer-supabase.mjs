// Import unique des données de Supabase dans la base du Mac mini (migration du 2026-12-14).
// Usage : node serveur/importer-supabase.mjs <export.csv|export.json> [fichier de la base]
// L'export vient de Supabase > Table Editor > elements > Export (CSV), ou du SQL Editor (JSON).
// Les éléments sont repris dans l'ordre de leur date de modification, suppressions comprises.
// Une clé déjà présente sur le Mac mini (envoyée par un appareil) n'est pas écrasée.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase, enregistrer } from './serveur.mjs';

// CSV standard : champs entre guillemets possibles, "" pour un guillemet, retours à la ligne dans les champs.
export function lireCsv(texte) {
  const lignes = [];
  let ligne = [], champ = '', guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ',') { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(champ); champ = '';
      if (ligne.length > 1 || ligne[0] !== '') lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  const [entete, ...reste] = lignes;
  return reste.map((l) => Object.fromEntries(entete.map((nom, i) => [nom.trim(), l[i] ?? ''])));
}

// Ramène les lignes de l'export (CSV ou JSON) au format du serveur.
export function normaliser(brutes) {
  const proprietaires = new Set(brutes.map((b) => b.proprietaire).filter(Boolean));
  if (proprietaires.size > 1) throw new Error(`Plusieurs comptes dans l'export (${[...proprietaires].join(', ')}) : un seul attendu.`);
  return brutes
    .map((b) => {
      const supprime = b.supprime === true || b.supprime === 'true' || b.supprime === 't';
      let valeur = b.valeur;
      if (typeof valeur === 'string') valeur = valeur === '' ? null : JSON.parse(valeur);
      return { table_nom: b.table_nom, cle: String(b.cle), valeur: supprime ? null : valeur ?? null, supprime, modifie_le: b.modifie_le };
    })
    .sort((a, b) => new Date(a.modifie_le) - new Date(b.modifie_le));
}

export function lireExport(fichier) {
  const texte = fs.readFileSync(fichier, 'utf8').replace(/^﻿/, '');
  const brutes = texte.trimStart().startsWith('[') ? JSON.parse(texte) : lireCsv(texte);
  return normaliser(brutes);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [source, cible] = process.argv.slice(2);
  if (!source) {
    console.error('Usage : node serveur/importer-supabase.mjs <export.csv|export.json> [fichier de la base]');
    process.exit(1);
  }
  const fichier = cible || path.join(os.homedir(), 'Library/Application Support/Food4Seasons/elements.sqlite');
  const lignes = lireExport(source);
  const base = ouvrirBase(fichier);
  const avant = base.prepare('select count(*) as n from elements').get().n;
  enregistrer(base, lignes, { seulementNouveaux: true });
  const apres = base.prepare('select count(*) as n from elements').get().n;
  const parTable = Object.groupBy(lignes, (l) => l.table_nom);
  console.log(`${lignes.length} lignes lues (${Object.entries(parTable).map(([t, l]) => `${t} ${l.length}`).join(', ')}), `
    + `${lignes.filter((l) => l.supprime).length} suppressions ; ${apres - avant} ajoutées, ${lignes.length - (apres - avant)} déjà présentes.`);
}
