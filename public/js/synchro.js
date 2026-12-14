// Synchro entre appareils par le serveur du Mac mini (décision du 2026-12-14 ; Supabase du 2026-10-11 au 2026-12-14).
// Le site garde ses données dans Safari pour marcher sans réseau, envoie les modifications locales
// et récupère celles des autres appareils. En cas de conflit, la dernière modification envoyée l'emporte.
// Pas de compte : le serveur n'est joignable que depuis le tailnet (Tailscale activé sur l'appareil).
import * as db from './db.js';
import { SYNCHRO_URL } from './config.js';

const SERVEUR = 'food4seasons-serveur';                  // serveur avec lequel cet appareil s'est synchronisé
const DERNIERE = 'food4seasons-derniere-synchro';       // dernière version reçue du serveur
const ANCIENNE_SESSION = 'food4seasons-session';        // connexion Supabase, plus utilisée
const PAQUET = 200;
const DELAI = 20000;

let enCours = null;
let minuterie = null;
let surReception = () => {};
let surEtat = () => {};
export const etat = { derniere: null, erreur: null };

export const configuree = () => Boolean(SYNCHRO_URL);

function lireStockage(nom) {
  try { return JSON.parse(localStorage.getItem(nom)); } catch { return null; }
}
function ecrireStockage(nom, valeur) {
  try {
    if (valeur == null) localStorage.removeItem(nom);
    else localStorage.setItem(nom, JSON.stringify(valeur));
  } catch { /* stockage indisponible : tout sera reçu à nouveau au prochain chargement */ }
}

async function appel(methode, chemin, corps) {
  let reponse;
  try {
    reponse = await fetch(`${SYNCHRO_URL}${chemin}`, {
      method: methode,
      headers: corps ? { 'Content-Type': 'application/json' } : {},
      body: corps ? JSON.stringify(corps) : undefined,
      signal: AbortSignal.timeout(DELAI),
    });
  } catch {
    throw new Error(navigator.onLine
      ? 'Mac mini injoignable : active Tailscale sur cet appareil.'
      : 'Hors ligne : synchro dès le retour du réseau.');
  }
  if (!reponse.ok) throw new Error(`Le Mac mini a répondu ${reponse.status}.`);
  return reponse.json();
}

// Premier contact avec ce serveur (nouvel appareil, ou passage de Supabase au Mac mini) : tout est reçu
// à nouveau. Si le serveur est encore vide, cet appareil l'alimente avec tout ce qu'il contient ;
// sinon il n'envoie que ses modifications en attente, pour ne pas écraser les données des autres.
async function premierContact() {
  if (lireStockage(SERVEUR) === SYNCHRO_URL) return;
  const { elements } = await appel('GET', '/sante');
  if (!elements) await db.toutMettreEnAttente();
  ecrireStockage(DERNIERE, null);
  ecrireStockage(ANCIENNE_SESSION, null);
  ecrireStockage(SERVEUR, SYNCHRO_URL);
}

// --- Envoi puis réception ---

async function envoyer() {
  const attente = await db.enAttente();
  for (let i = 0; i < attente.length; i += PAQUET) {
    const paquet = attente.slice(i, i + PAQUET);
    const lignes = await Promise.all(paquet.map(async (a) => {
      const valeur = await db.lire(a.table, a.cle);
      return { table_nom: a.table, cle: String(a.cle), valeur: valeur ?? null, supprime: valeur == null };
    }));
    await appel('POST', '/elements', lignes);
    await db.retirerAttente(paquet);
  }
}

async function recevoir() {
  let depuis = Number(lireStockage(DERNIERE)) || 0;
  let recues = 0;
  for (;;) {
    const lignes = await appel('GET', `/elements?depuis=${depuis}&limite=${PAQUET}`);
    if (!lignes.length) break;
    recues += await db.appliquerDistant(lignes);
    depuis = lignes[lignes.length - 1].version;
    ecrireStockage(DERNIERE, depuis);
    if (lignes.length < PAQUET) break;
  }
  return recues;
}

export function synchroniser() {
  if (!configuree()) return Promise.resolve(0);
  enCours ??= (async () => {
    try {
      await premierContact();
      await envoyer();
      const recues = await recevoir();
      etat.derniere = new Date();
      etat.erreur = null;
      if (recues) surReception();
      return recues;
    } catch (erreur) {
      etat.erreur = erreur.message;
      return 0;
    } finally {
      enCours = null;
      surEtat();
    }
  })();
  return enCours;
}

// Après une modification locale, on attend un peu pour regrouper les envois.
function bientot() {
  clearTimeout(minuterie);
  minuterie = setTimeout(synchroniser, 1500);
}

export function demarrer({ apresReception, apresEtat }) {
  surReception = apresReception;
  surEtat = apresEtat;
  if (!configuree()) return;
  db.surEcriture(bientot);
  synchroniser();
  addEventListener('online', synchroniser);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') synchroniser(); });
  setInterval(() => { if (document.visibilityState === 'visible') synchroniser(); }, 60000);
}
