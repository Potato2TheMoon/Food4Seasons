// Serveur de synchro de Food4Seasons sur le Mac mini (remplace Supabase, décision du 2026-12-14).
// Une seule table « elements » dans SQLite, la même que celle de Supabase sans propriétaire : il n'y a
// qu'un utilisateur, et le serveur n'est joignable que par le tailnet (tailscale serve → 127.0.0.1).
// Chaque écriture reçoit un numéro de version croissant, donné par le serveur : un appareil demande
// « tout ce qui a changé depuis la version N », sans dépendre de son horloge.
// Lancé par launchd (serveur/installer.sh), sans dépendance : Node suffit (node:sqlite).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const TABLES = ['ingredients', 'recettes', 'semaines', 'congelateur'];
const CORPS_MAX = 10 * 1024 * 1024;
const LIMITE_MAX = 1000;

// --- Base ---

export function ouvrirBase(fichier) {
  if (fichier !== ':memory:') fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const base = new DatabaseSync(fichier);
  base.exec(`
    pragma journal_mode = wal;
    pragma busy_timeout = 5000;
    create table if not exists elements (
      table_nom text not null,
      cle text not null,
      valeur text,                 -- JSON ; null quand l'élément est supprimé
      supprime integer not null default 0,
      version integer not null,
      modifie_le text not null,
      primary key (table_nom, cle)
    );
    create index if not exists elements_version on elements (version);
  `);
  return base;
}

function verifier(lignes) {
  if (!Array.isArray(lignes)) throw new ErreurRequete('Liste d’éléments attendue.');
  for (const l of lignes) {
    if (!TABLES.includes(l?.table_nom)) throw new ErreurRequete(`Table inconnue : ${l?.table_nom}`);
    if (typeof l.cle !== 'string' || !l.cle || l.cle.length > 500) throw new ErreurRequete('Clé invalide.');
  }
}

class ErreurRequete extends Error {}

// Écrit des éléments en une transaction. Rend la dernière version donnée.
// seulementNouveaux : n'écrit que les clés absentes (import, pour ne pas écraser ce que les appareils ont déjà envoyé).
export function enregistrer(base, lignes, { seulementNouveaux = false } = {}) {
  verifier(lignes);
  const maintenant = new Date().toISOString();
  const ecrire = base.prepare(`
    insert into elements (table_nom, cle, valeur, supprime, version, modifie_le) values (?, ?, ?, ?, ?, ?)
    on conflict (table_nom, cle) do ${seulementNouveaux ? 'nothing' : `update set
      valeur = excluded.valeur, supprime = excluded.supprime, version = excluded.version, modifie_le = excluded.modifie_le`}`);
  base.exec('begin immediate');
  try {
    let version = base.prepare('select coalesce(max(version), 0) as v from elements').get().v;
    for (const l of lignes) {
      const supprime = Boolean(l.supprime) || l.valeur == null;
      const resultat = ecrire.run(l.table_nom, l.cle, supprime ? null : JSON.stringify(l.valeur),
        supprime ? 1 : 0, version + 1, l.modifie_le ?? maintenant);
      if (resultat.changes) version += 1;
    }
    base.exec('commit');
    return version;
  } catch (erreur) {
    base.exec('rollback');
    throw erreur;
  }
}

export function lire(base, depuis = 0, limite = 200) {
  return base.prepare(`
    select table_nom, cle, valeur, supprime, version from elements
    where version > ? order by version limit ?`).all(depuis, limite)
    .map((l) => ({ ...l, valeur: l.valeur == null ? null : JSON.parse(l.valeur), supprime: Boolean(l.supprime) }));
}

function resume(base) {
  return base.prepare('select count(*) as elements, coalesce(max(version), 0) as version from elements').get();
}

// --- Sauvegarde ---
// Chaque jour : une copie SQLite dans le dossier local (les GARDER dernières), et, si un dossier de copie
// est donné (Proton Drive), un fichier au format de « Sauvegarder dans un fichier » du site, restaurable
// depuis Réglages. Dans Proton Drive on n'écrase ni ne supprime jamais rien (voir la sauvegarde de l'Arbre).

const GARDER = 30;
const jour = (date = new Date()) => date.toLocaleDateString('sv-SE');   // AAAA-MM-JJ, heure locale

export function exporter(base) {
  const donnees = Object.fromEntries(TABLES.map((t) => [t, []]));
  for (const l of base.prepare('select table_nom, valeur from elements where supprime = 0 order by table_nom, cle').all()) {
    donnees[l.table_nom].push(JSON.parse(l.valeur));
  }
  return { app: 'food4seasons', format: 1, date: new Date().toISOString(), donnees };
}

export function sauvegarder(base, dossier, copie, date = new Date()) {
  fs.mkdirSync(dossier, { recursive: true });
  const fichier = path.join(dossier, `food4seasons-${jour(date)}.sqlite`);
  const faites = [];
  if (!fs.existsSync(fichier)) {
    base.exec(`vacuum into '${fichier.replaceAll("'", "''")}'`);
    faites.push(fichier);
    const anciennes = fs.readdirSync(dossier).filter((f) => /^food4seasons-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort();
    for (const f of anciennes.slice(0, -GARDER)) fs.rmSync(path.join(dossier, f));
  }
  if (copie && fs.existsSync(path.dirname(copie))) {
    fs.mkdirSync(copie, { recursive: true });
    const json = path.join(copie, `food4seasons-sauvegarde-${jour(date)}.json`);
    if (!fs.existsSync(json)) {
      fs.writeFileSync(json, JSON.stringify(exporter(base)));
      faites.push(json);
    }
  }
  return faites;
}

// --- HTTP ---

function repondre(res, statut, corps) {
  res.writeHead(statut, corps === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(corps === undefined ? undefined : JSON.stringify(corps));
}

function lireCorps(req) {
  return new Promise((resoudre, rejeter) => {
    const morceaux = [];
    let taille = 0;
    req.on('data', (m) => {
      taille += m.length;
      if (taille > CORPS_MAX) { rejeter(new ErreurRequete('Envoi trop gros.')); req.destroy(); return; }
      morceaux.push(m);
    });
    req.on('end', () => {
      try { resoudre(JSON.parse(Buffer.concat(morceaux).toString('utf8'))); }
      catch { rejeter(new ErreurRequete('JSON illisible.')); }
    });
    req.on('error', rejeter);
  });
}

// origines : sites autorisés à appeler le serveur depuis un navigateur (CORS). Sans en-tête Origin
// (curl, gardien), la requête passe : seul le tailnet atteint le serveur.
export function creerServeur(base, { origines = [] } = {}) {
  return http.createServer(async (req, res) => {
    const origine = req.headers.origin;
    if (origine) {
      if (!origines.includes(origine)) return repondre(res, 403, { erreur: 'Origine non autorisée.' });
      res.setHeader('Access-Control-Allow-Origin', origine);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Max-Age', '86400');
      return repondre(res, 204);
    }
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/sante') {
        return repondre(res, 200, { ok: true, ...resume(base) });
      }
      if (req.method === 'GET' && url.pathname === '/elements') {
        const depuis = Number(url.searchParams.get('depuis') ?? 0) || 0;
        const limite = Math.min(Number(url.searchParams.get('limite') ?? 200) || 200, LIMITE_MAX);
        return repondre(res, 200, lire(base, depuis, limite));
      }
      if (req.method === 'POST' && url.pathname === '/elements') {
        return repondre(res, 200, { version: enregistrer(base, await lireCorps(req)) });
      }
      return repondre(res, 404, { erreur: 'Inconnu.' });
    } catch (erreur) {
      if (erreur instanceof ErreurRequete) return repondre(res, 400, { erreur: erreur.message });
      console.error(new Date().toISOString(), erreur);
      return repondre(res, 500, { erreur: 'Erreur du serveur.' });
    }
  });
}

// --- Lancement (launchd) ---
// F4S_PORT (4318), F4S_DONNEES (dossier de la base et des sauvegardes locales),
// F4S_ORIGINES (sites autorisés, séparés par des virgules), F4S_COPIE (dossier Proton Drive, facultatif).

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const donnees = process.env.F4S_DONNEES || path.join(os.homedir(), 'Library/Application Support/Food4Seasons');
  const port = Number(process.env.F4S_PORT || 4318);
  const origines = (process.env.F4S_ORIGINES || 'https://potato2themoon.github.io').split(',').map((o) => o.trim()).filter(Boolean);
  const base = ouvrirBase(path.join(donnees, 'elements.sqlite'));
  const sauvegarde = () => {
    try {
      for (const f of sauvegarder(base, path.join(donnees, 'sauvegardes'), process.env.F4S_COPIE)) {
        console.log(new Date().toISOString(), 'sauvegarde', f);
      }
    } catch (erreur) {
      console.error(new Date().toISOString(), 'sauvegarde impossible', erreur);
    }
  };
  creerServeur(base, { origines }).listen(port, '127.0.0.1', () => {
    console.log(new Date().toISOString(), `Food4Seasons synchro sur 127.0.0.1:${port}`, resume(base));
  });
  sauvegarde();
  setInterval(sauvegarde, 60 * 60 * 1000);
}
