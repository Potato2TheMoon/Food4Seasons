// Tests de la recherche d'image d'après le nom de la recette (#12) : node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  requeteInitiale, urlRecherche, urlVignette, lireResultats, rechercherImages, telechargerImage, MESSAGES, PAR_PAGE,
} from '../public/js/images.js';

const miniature = (fichier) => `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${fichier}/1280px-${fichier}`;
const page = (index, fichier, mime = 'image/jpeg') => ({
  pageid: 100 + index, ns: 6, title: `File:${fichier}`, index,
  imageinfo: [{ url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${fichier}`, thumburl: miniature(fichier), mime }],
});
const reponseCommons = (pages, suite) => ({
  ...(suite == null ? {} : { continue: { gsroffset: suite, continue: 'gsroffset||' } }),
  query: { pages: Object.fromEntries(pages.map((p) => [p.pageid, p])) },
});
const fausseReponse = (donnees, ok = true) => async () => ({ ok, json: async () => donnees });

test('la requête part du nom de la recette, espaces nettoyés', () => {
  assert.equal(requeteInitiale('  Soupe   de potiron '), 'Soupe de potiron');
  assert.equal(requeteInitiale(''), '');
  assert.equal(requeteInitiale(undefined), '');
});

test('l’URL interroge Wikimedia Commons sans clé, 8 images, avec la page suivante', () => {
  const url = new URL(urlRecherche('Soupe de potiron'));
  assert.equal(url.origin + url.pathname, 'https://commons.wikimedia.org/w/api.php');
  const p = url.searchParams;
  assert.equal(p.get('origin'), '*');
  assert.equal(p.get('generator'), 'search');
  assert.equal(p.get('gsrsearch'), 'Soupe de potiron filetype:bitmap');
  assert.equal(p.get('gsrnamespace'), '6');
  assert.equal(p.get('gsrlimit'), String(PAR_PAGE));
  assert.equal(PAR_PAGE, 8);
  assert.equal(p.get('prop'), 'imageinfo');
  assert.equal(p.get('gsroffset'), null);
  assert.equal(new URL(urlRecherche('Soupe', 8)).searchParams.get('gsroffset'), '8');
});

test('la vignette est une miniature plus petite de la même image', () => {
  assert.equal(urlVignette(miniature('Soupe.jpg')), 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Soupe.jpg/330px-Soupe.jpg');
  // Adresse d'un autre format : on garde l'image telle quelle.
  assert.equal(urlVignette('https://exemple.org/image.jpg'), 'https://exemple.org/image.jpg');
});

test('les résultats sont rangés par pertinence, sans vidéos ni documents', () => {
  const { images, suite } = lireResultats(reponseCommons([
    page(2, 'Deux.jpg'), page(1, 'Un.png', 'image/png'), page(3, 'Film.webm', 'video/webm'), page(4, 'Livre.pdf', 'application/pdf'),
  ], 8));
  assert.deepEqual(images.map((i) => i.titre), ['Un', 'Deux']);
  assert.equal(images[0].photo, miniature('Un.png'));
  assert.equal(images[0].vignette, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Un.png/330px-Un.png');
  assert.equal(suite, 8);
});

test('sans page suivante ni résultat, la lecture reste sûre', () => {
  assert.deepEqual(lireResultats(reponseCommons([page(1, 'Un.jpg')])).suite, null);
  assert.deepEqual(lireResultats({}), { images: [], suite: null });
  assert.deepEqual(lireResultats({ batchcomplete: '' }), { images: [], suite: null });
  assert.throws(() => lireResultats({ error: { code: 'x' } }), { message: MESSAGES.service });
});

test('la recherche renvoie les images et le décalage pour « Plus de résultats »', async () => {
  let demandee;
  const appel = async (url) => { demandee = url; return { ok: true, json: async () => reponseCommons([page(1, 'Un.jpg')], 16) }; };
  const resultat = await rechercherImages(' Gratin ', 8, appel);
  assert.equal(new URL(demandee).searchParams.get('gsroffset'), '8');
  assert.equal(new URL(demandee).searchParams.get('gsrsearch'), 'Gratin filetype:bitmap');
  assert.equal(resultat.images.length, 1);
  assert.equal(resultat.suite, 16);
});

test('messages clairs : requête vide, sans réseau, service en panne, aucun résultat', async () => {
  await assert.rejects(rechercherImages('  ', 0, fausseReponse({})), { message: MESSAGES.vide });
  await assert.rejects(rechercherImages('Gratin', 0, async () => { throw new TypeError('Failed to fetch'); }), { message: MESSAGES.reseau });
  await assert.rejects(rechercherImages('Gratin', 0, fausseReponse({}, false)), { message: MESSAGES.service });
  await assert.rejects(rechercherImages('Gratin', 0, async () => ({ ok: true, json: async () => { throw new SyntaxError(); } })), { message: MESSAGES.service });
  await assert.rejects(rechercherImages('Gratin', 0, fausseReponse({ batchcomplete: '' })), { message: MESSAGES.aucun('Gratin') });
  // Plus de résultats qui ne ramène rien : pas une erreur, simplement la fin de la liste.
  assert.deepEqual(await rechercherImages('Gratin', 8, fausseReponse({ batchcomplete: '' })), { images: [], suite: null });
});

test('le téléchargement rend l’image, ou un message si elle n’est pas récupérable', async () => {
  const image = new Blob(['x'], { type: 'image/jpeg' });
  assert.equal(await telechargerImage('https://upload.wikimedia.org/a.jpg', async () => ({ ok: true, blob: async () => image })), image);
  await assert.rejects(telechargerImage('u', async () => { throw new TypeError('Failed to fetch'); }), { message: MESSAGES.telechargement });
  await assert.rejects(telechargerImage('u', async () => ({ ok: false })), { message: MESSAGES.telechargement });
  await assert.rejects(telechargerImage('u', async () => ({ ok: true, blob: async () => new Blob(['<html>'], { type: 'text/html' }) })), { message: MESSAGES.telechargement });
});
