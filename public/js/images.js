// Recherche d'une photo de recette sur Wikimedia Commons (#12) : API publique, sans clé, CORS ouvert
// avec origin=*. Ce module ne touche pas au DOM : la requête, la lecture des résultats et les messages
// d'erreur sont testés dans tests/images.test.mjs.

export const API_COMMONS = 'https://commons.wikimedia.org/w/api.php';
export const PAR_PAGE = 8;
// Largeur demandée à Commons pour la photo choisie : une taille standard de ses miniatures (les tailles
// libres sont limitées), réduite ensuite à 1200 px comme une photo ajoutée à la main.
export const LARGEUR_PHOTO = 1280;
export const LARGEUR_VIGNETTE = 330;

// Requête de départ : le nom de la recette, tel quel (modifiable avant de lancer).
export function requeteInitiale(nom) {
  return (nom ?? '').replace(/\s+/g, ' ').trim();
}

// URL de recherche : fichiers (espace de noms 6) qui sont des images matricielles, avec l'URL d'une miniature.
export function urlRecherche(requete, decalage = 0) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrsearch: `${requeteInitiale(requete)} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: String(PAR_PAGE),
    prop: 'imageinfo',
    iiprop: 'url|mime',
    iiurlwidth: String(LARGEUR_PHOTO),
  });
  if (decalage) params.set('gsroffset', String(decalage));
  return `${API_COMMONS}?${params}`;
}

// Miniature plus petite pour la grille : Commons nomme ses miniatures « …/<largeur>px-<fichier> ».
export function urlVignette(urlPhoto, largeur = LARGEUR_VIGNETTE) {
  return urlPhoto.replace(new RegExp(`/${LARGEUR_PHOTO}px-([^/]+)$`), `/${largeur}px-$1`);
}

const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

// Lit la réponse de l'API : images dans l'ordre de pertinence, et le décalage de la page suivante (ou null).
export function lireResultats(reponse) {
  if (reponse?.error) throw new Error(MESSAGES.service);
  const pages = Object.values(reponse?.query?.pages ?? {});
  const images = pages
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((page) => ({ page, info: page.imageinfo?.[0] }))
    .filter(({ info }) => info && MIMES.has(info.mime) && /^https:\/\//.test(info.thumburl ?? info.url ?? ''))
    .map(({ page, info }) => {
      const photo = info.thumburl ?? info.url;
      return {
        titre: page.title.replace(/^[^:]+:/, '').replace(/\.[a-z0-9]+$/i, ''),
        photo,
        vignette: info.thumburl ? urlVignette(info.thumburl) : photo,
      };
    });
  const suite = reponse?.continue?.gsroffset;
  return { images, suite: Number.isInteger(suite) ? suite : null };
}

export const MESSAGES = {
  vide: 'Écris ce que tu cherches, par exemple le nom de la recette.',
  reseau: 'Pas de réseau : impossible de chercher une image pour le moment.',
  service: 'La recherche d’images ne répond pas. Réessaie plus tard.',
  aucun: (requete) => `Aucune image trouvée pour « ${requete} ». Essaie un autre mot.`,
  telechargement: 'Impossible de récupérer cette image. Choisis-en une autre.',
};

// Lance la recherche. `chercherSurLeWeb` est fetch (remplacé dans les tests).
export async function rechercherImages(requete, decalage = 0, chercherSurLeWeb = fetch) {
  const texte = requeteInitiale(requete);
  if (!texte) throw new Error(MESSAGES.vide);
  let reponse;
  try {
    reponse = await chercherSurLeWeb(urlRecherche(texte, decalage));
  } catch {
    throw new Error(MESSAGES.reseau);
  }
  if (!reponse.ok) throw new Error(MESSAGES.service);
  let donnees;
  try {
    donnees = await reponse.json();
  } catch {
    throw new Error(MESSAGES.service);
  }
  const resultat = lireResultats(donnees);
  if (!resultat.images.length && !decalage) throw new Error(MESSAGES.aucun(texte));
  return resultat;
}

// Télécharge l'image choisie ; elle est ensuite réduite comme une photo ajoutée à la main.
export async function telechargerImage(url, chercherSurLeWeb = fetch) {
  let reponse;
  try {
    reponse = await chercherSurLeWeb(url);
  } catch {
    throw new Error(MESSAGES.telechargement);
  }
  if (!reponse.ok) throw new Error(MESSAGES.telechargement);
  const blob = await reponse.blob();
  if (!blob.type.startsWith('image/')) throw new Error(MESSAGES.telechargement);
  return blob;
}
