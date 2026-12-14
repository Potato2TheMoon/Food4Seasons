// Serveur de synchro du Mac mini (remplace Supabase, 2026-12-14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ouvrirBase, enregistrer, lire, creerServeur, sauvegarder } from '../serveur/serveur.mjs';
import { lireCsv, normaliser } from '../serveur/importer-supabase.mjs';

const SITE = 'https://potato2themoon.github.io';

async function demarrer() {
  const base = ouvrirBase(':memory:');
  const serveur = creerServeur(base, { origines: [SITE] });
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${serveur.address().port}`;
  return { base, url, fermer: () => new Promise((r) => serveur.close(r)) };
}

test('les écritures reçoivent des versions croissantes, la dernière l’emporte', () => {
  const base = ouvrirBase(':memory:');
  assert.equal(enregistrer(base, [
    { table_nom: 'recettes', cle: 'r1', valeur: { id: 'r1', nom: 'Soupe' } },
    { table_nom: 'semaines', cle: '2026-12-13', valeur: { id: '2026-12-13' } },
  ]), 2);
  assert.equal(enregistrer(base, [{ table_nom: 'recettes', cle: 'r1', valeur: { id: 'r1', nom: 'Velouté' } }]), 3);
  assert.deepEqual(lire(base, 0), [
    { table_nom: 'semaines', cle: '2026-12-13', valeur: { id: '2026-12-13' }, supprime: false, version: 2 },
    { table_nom: 'recettes', cle: 'r1', valeur: { id: 'r1', nom: 'Velouté' }, supprime: false, version: 3 },
  ]);
  assert.deepEqual(lire(base, 2).map((l) => l.cle), ['r1']);
});

test('une suppression reste comme trace pour les autres appareils', () => {
  const base = ouvrirBase(':memory:');
  enregistrer(base, [{ table_nom: 'congelateur', cle: 'c1', valeur: { id: 'c1' } }]);
  enregistrer(base, [{ table_nom: 'congelateur', cle: 'c1', valeur: null, supprime: true }]);
  assert.deepEqual(lire(base, 1), [{ table_nom: 'congelateur', cle: 'c1', valeur: null, supprime: true, version: 2 }]);
});

test('une table inconnue est refusée sans rien écrire', () => {
  const base = ouvrirBase(':memory:');
  assert.throws(() => enregistrer(base, [
    { table_nom: 'recettes', cle: 'r1', valeur: {} },
    { table_nom: 'pirate', cle: 'x', valeur: {} },
  ]), /Table inconnue/);
  assert.deepEqual(lire(base, 0), []);
});

test('HTTP : envoi, réception, CORS pour le site seulement', async () => {
  const { url, fermer } = await demarrer();
  try {
    const preflight = await fetch(`${url}/elements`, { method: 'OPTIONS', headers: { Origin: SITE } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), SITE);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Content-Type/);

    const envoi = await fetch(`${url}/elements`, {
      method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' },
      body: JSON.stringify([{ table_nom: 'ingredients', cle: 'Poireau', valeur: { nom: 'Poireau' } }]),
    });
    assert.equal(envoi.status, 200);
    assert.deepEqual(await envoi.json(), { version: 1 });

    const reception = await fetch(`${url}/elements?depuis=0&limite=10`, { headers: { Origin: SITE } });
    assert.equal(reception.headers.get('access-control-allow-origin'), SITE);
    assert.deepEqual((await reception.json()).map((l) => l.cle), ['Poireau']);

    assert.equal((await fetch(`${url}/elements`, { headers: { Origin: 'https://ailleurs.example' } })).status, 403);
    assert.equal((await fetch(`${url}/elements`, { method: 'POST', body: '[{"table_nom":"x","cle":"y"}]' })).status, 400);
    assert.equal((await fetch(`${url}/elements`, { method: 'POST', body: 'pas du json' })).status, 400);
    assert.deepEqual(await (await fetch(`${url}/sante`)).json(), { ok: true, elements: 1, version: 1 });
  } finally {
    await fermer();
  }
});

test('import Supabase : CSV avec JSON entre guillemets, ordre des dates, sans écraser l’existant', () => {
  const csv = 'proprietaire,table_nom,cle,valeur,supprime,modifie_le\n'
    + 'u1,recettes,r1,"{""id"": ""r1"", ""nom"": ""Pot-au-feu, maison""}",false,2026-11-02 10:00:00+00\n'
    + 'u1,recettes,r2,,true,2026-11-01 10:00:00+00\n'
    + 'u1,recettes,r3,"{""id"": ""r3"", ""etapes"": ""ligne 1\\nligne 2""}",false,2026-11-03 10:00:00+00\n';
  const lignes = normaliser(lireCsv(csv));
  assert.deepEqual(lignes.map((l) => l.cle), ['r2', 'r1', 'r3']);
  assert.equal(lignes[1].valeur.nom, 'Pot-au-feu, maison');
  assert.equal(lignes[2].valeur.etapes, 'ligne 1\nligne 2');
  assert.equal(lignes[0].supprime, true);

  const base = ouvrirBase(':memory:');
  enregistrer(base, [{ table_nom: 'recettes', cle: 'r1', valeur: { id: 'r1', nom: 'envoyé par l’iPhone' } }]);
  enregistrer(base, lignes, { seulementNouveaux: true });
  const tout = Object.fromEntries(lire(base, 0).map((l) => [l.cle, l]));
  assert.equal(tout.r1.valeur.nom, 'envoyé par l’iPhone');
  assert.equal(tout.r2.supprime, true);
  assert.equal(Object.keys(tout).length, 3);
});

test('import Supabase : plusieurs comptes refusés', () => {
  assert.throws(() => normaliser([
    { proprietaire: 'a', table_nom: 'recettes', cle: '1', valeur: {} },
    { proprietaire: 'b', table_nom: 'recettes', cle: '2', valeur: {} },
  ]), /Plusieurs comptes/);
});

test('sauvegarde quotidienne : copie SQLite et fichier restaurable depuis le site', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'f4s-'));
  try {
    const base = ouvrirBase(path.join(dossier, 'elements.sqlite'));
    enregistrer(base, [
      { table_nom: 'recettes', cle: 'r1', valeur: { id: 'r1' } },
      { table_nom: 'recettes', cle: 'r2', valeur: null, supprime: true },
    ]);
    const date = new Date(2026, 11, 14, 12);
    const faites = sauvegarder(base, path.join(dossier, 'sauvegardes'), path.join(dossier, 'copie'), date);
    assert.equal(faites.length, 2);
    assert.ok(fs.existsSync(path.join(dossier, 'sauvegardes', 'food4seasons-2026-12-14.sqlite')));
    const json = JSON.parse(fs.readFileSync(path.join(dossier, 'copie', 'food4seasons-sauvegarde-2026-12-14.json'), 'utf8'));
    assert.equal(json.app, 'food4seasons');
    assert.deepEqual(json.donnees.recettes, [{ id: 'r1' }]);
    assert.deepEqual(sauvegarder(base, path.join(dossier, 'sauvegardes'), path.join(dossier, 'copie'), date), []);
    base.close();
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});
