// Onglet Bibliothèque (04 décisions 12, 13, 14, 19, 22, 23) : liste, fiche recette et brouillon à relire.
import * as db from './db.js';
import { el, svg, ICONES, message, groupe, vide, barre, barreBas, vignette, mention } from './ui.js';
import {
  UNITES, MOIS, trierParNom, chercher, horsSaison, avertirMercredi,
  seCongele, formaterQuantite, aVerifier, nouvelId, categorie, infosCategorie, CATEGORIES_RECETTE, texteRecette,
  portionsDemandees, lignesPourPortions, boutonIngredientsVisible, fermerApresGlissement, vitesseFinale,
} from './recettes.js';
import { lireRecetteCollee } from './import.js';
import { rechercherImages, telechargerImage, requeteInitiale, MESSAGES } from './images.js';

let recherche = '';
let filtre = 'toutes'; // Toutes, Batch, Minute ou Dessert

// Depuis le widget de saison : la bibliothèque s'ouvre sur les recettes qui contiennent cet ingrédient (04 décision 23).
export function rechercherIngredient(nom) {
  recherche = nom;
  filtre = 'toutes';
  location.hash = '#bibliotheque';
}

const mentionCategorie = (recette) => mention(infosCategorie(recette).icone, infosCategorie(recette).mention);
const TOUTE_L_ANNEE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// --- Liste ---

export async function liste() {
  const recettes = trierParNom(await db.tout('recettes'));
  const resultats = el('div');
  const filtres = el('div', { class: 'segments large' },
    [{ id: 'toutes', libelle: 'Toutes' }, ...CATEGORIES_RECETTE].map((c) =>
      el('button', { class: 'segment', type: 'button', 'data-filtre': c.id, onclick: () => { filtre = c.id; remplir(); } }, c.libelle)));

  function remplir() {
    const trouvees = chercher(recettes, recherche).filter((r) => filtre === 'toutes' || categorie(r) === filtre);
    filtres.querySelectorAll('.segment').forEach((b) => b.classList.toggle('actif', b.dataset.filtre === filtre));
    resultats.replaceChildren(
      !recettes.length
        ? vide('Aucune recette', 'Ajoute ta première recette avec le bouton +.')
        : !trouvees.length
          ? vide('Aucun résultat', recherche
            ? `Aucune recette${filtre === 'toutes' ? '' : ' de cette catégorie'} ne correspond à « ${recherche} ».`
            : 'Aucune recette dans cette catégorie.')
          : groupe(trouvees.map((r) =>
            el('a', { class: 'ligne lien', href: `#recette/${r.id}` },
              vignette(r),
              el('span', { class: 'ligne-texte' }, r.nom, el('span', { class: 'mentions' }, mentionCategorie(r))),
              svg(ICONES.chevron, 'icone chevron')))),
    );
  }
  remplir();

  // Recherche et « + » en bas de l'écran, à portée du pouce (04 décision 24).
  return [
    el('h1', {}, 'Bibliothèque'),
    recettes.length ? filtres : null,
    resultats,
    barreBas(
      recettes.length ? el('label', { class: 'recherche' }, svg(ICONES.loupe),
        el('input', {
          type: 'search', placeholder: 'Recette ou ingrédient', value: recherche, 'aria-label': 'Rechercher',
          enterkeyhint: 'search',
          oninput: (e) => { recherche = e.target.value; remplir(); },
          onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        })) : el('span', { class: 'recherche-place' }),
      el('a', { class: 'bouton-rond', href: '#ajout', 'aria-label': 'Ajouter une recette' }, svg(ICONES.plus)),
    ),
  ];
}

// --- Choix d'ajout (04 décision 14) ---

export function ajout() {
  return [
    barre({ retour: '#bibliotheque', titreRetour: 'Bibliothèque' }),
    el('h1', {}, 'Ajouter une recette'),
    // Les deux choix en bas de l'écran, à portée du pouce (04 décision 24).
    barreBas({ pied: true }, groupe(
      el('a', { class: 'ligne lien', href: '#edition/nouvelle' },
        el('span', { class: 'ligne-texte' }, 'Créer à la main'), svg(ICONES.chevron, 'icone chevron')),
      el('a', { class: 'ligne lien', href: '#coller' },
        el('span', { class: 'ligne-texte' }, 'Coller une recette du skill Claude'), svg(ICONES.chevron, 'icone chevron')),
    ),
    el('p', { class: 'pied-groupe' }, 'Pour importer un texte ou un lien, ou trouver une idée, passe par le skill Food4Seasons dans l’app Claude.')),
  ];
}

// --- Coller une recette préparée par le skill (06 étape F) ---

export function coller() {
  const zone = el('textarea', {
    class: 'champ zone-collage', rows: '10', 'aria-label': 'Recette à coller',
    placeholder: 'Colle ici le bloc rendu par le skill Food4Seasons',
  });

  async function lire() {
    try {
      const { recette, nouveaux } = lireRecetteCollee(zone.value, await db.tout('ingredients'));
      // Le brouillon à relire s'ouvre avec la recette lue (03 décision 8).
      document.querySelector('.message')?.remove();
      brouillon = { pour: 'nouvelle', recette, nouveaux };
      location.hash = '#edition/nouvelle';
    } catch (erreur) {
      message(erreur.message);
    }
  }

  async function collerPressePapiers() {
    try {
      zone.value = await navigator.clipboard.readText();
      lire();
    } catch {
      zone.focus();
      message('Touche longuement la zone puis « Coller ».');
    }
  }

  return [
    barre({ retour: '#ajout', titreRetour: 'Ajouter' }),
    el('h1', {}, 'Coller une recette'),
    el('p', { class: 'pied-groupe intro' }, 'Dans l’app Claude, demande au skill Food4Seasons la recette « pour le site », copie le bloc qu’il rend, puis colle-le ici.'),
    groupe(el('div', { class: 'ligne' }, zone)),
    el('p', { class: 'pied-groupe' }, 'Rien n’est enregistré avant ta relecture : la recette s’ouvre dans le brouillon, avec les champs vides et les ingrédients nouveaux signalés.'),
    // « Lire » et « Coller et lire » en bas de l'écran, à portée du pouce (04 décision 24).
    barreBas({ boutons: true },
      el('button', { class: 'bouton-secondaire', type: 'button', onclick: lire }, 'Lire la recette'),
      navigator.clipboard?.readText
        ? el('button', { class: 'bouton-principal', type: 'button', onclick: collerPressePapiers }, 'Coller et lire')
        : null),
  ];
}

// --- Fiche recette ---

export async function fiche(id, portionsTexte) {
  const recette = (await db.tout('recettes')).find((r) => r.id === id);
  if (!recette) return [barre({ retour: '#bibliotheque', titreRetour: 'Bibliothèque' }), vide('Recette introuvable', '')];
  const catalogue = await db.tout('ingredients');
  const mois = new Date().getMonth() + 1;
  const hors = horsSaison(recette, catalogue, mois);
  const portions = portionsDemandees(portionsTexte, recette.portions);
  const titreIngredients = `Ingrédients pour ${portions} portion${portions > 1 ? 's' : ''}`;
  const listeIngredients = () => groupe(lignesPourPortions(recette, portions).map((l) =>
    el('div', { class: 'ligne' }, l.ingredient, el('span', { class: 'secondaire' }, l.quantite))));
  const blocIngredients = el('div', {},
    el('div', { class: 'entete-groupe' }, titreIngredients),
    recette.lignes.length ? listeIngredients() : vide('Aucun ingrédient', ''));

  // Commentaires de toutes les semaines où la recette a été cuisinée, le plus récent en premier (02).
  const commentaires = (await db.tout('semaines'))
    .flatMap((semaine) => semaine.recettes
      .filter((p) => p.recette === id && p.commentaire)
      .map((p) => ({ date: semaine.id, texte: p.commentaire })))
    .sort((a, b) => b.date.localeCompare(a.date));
  const dateCommentaire = (iso) => {
    const [a, m, j] = iso.split('-').map(Number);
    return new Date(a, m - 1, j).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  const mentions = [
    mentionCategorie(recette),
    hors.length
      ? mention('feuille', `Hors saison en ${MOIS[mois - 1]} : ${hors.join(', ')}`)
      : mention('feuille', `De saison en ${MOIS[mois - 1]}`),
    avertirMercredi(recette) ? mention('triangle', 'Ne tient pas jusqu’au mercredi') : null,
  ];

  return [
    barre({
      retour: '#bibliotheque', titreRetour: 'Bibliothèque', action: () => { location.hash = `#edition/${id}`; }, titreAction: 'Modifier',
      icone: { nom: 'partager', titre: 'Partager la recette', action: () => partager(recette) },
    }),
    recette.image ? el('img', { class: 'banniere', src: recette.image, alt: '' }) : null,
    el('h1', { class: 'titre-fiche' }, recette.nom),
    el('div', { class: 'mentions' }, mentions),

    categorie(recette) === 'minute' ? null : el('div', { class: 'entete-groupe' }, 'Conservation'),
    categorie(recette) === 'minute' ? null : groupe(
      el('div', { class: 'ligne' }, 'Frigo', el('span', { class: 'secondaire' }, recette.frigoJours == null ? 'non renseigné' : `${recette.frigoJours} jours`)),
      el('div', { class: 'ligne' }, 'Congélateur', el('span', { class: 'secondaire' },
        recette.congelMois === undefined ? 'non renseigné' : seCongele(recette) ? `${recette.congelMois} mois` : 'ne se congèle pas')),
    ),

    blocIngredients,

    commentaires.length ? [
      el('div', { class: 'entete-groupe' }, 'Commentaires'),
      groupe(commentaires.map((c) => el('div', { class: 'ligne commentaire-fiche' },
        el('span', { class: 'ligne-texte' }, el('span', { class: 'commentaire-date' }, dateCommentaire(c.date)), c.texte)))),
    ] : null,

    el('div', { class: 'entete-groupe' }, 'Étapes'),
    recette.etapes.length
      ? groupe(recette.etapes.map((etape, i) => el('div', { class: 'ligne etape' },
        el('span', { class: 'numero' }, i + 1), el('span', { class: 'ligne-texte' }, etape))))
      : vide('Aucune étape', ''),
    recette.lignes.length ? panneauIngredients(blocIngredients, titreIngredients, listeIngredients) : null,
  ];
}

// Bouton « Ingrédients » collé en bas pendant qu'on lit les étapes (#8) : il apparaît dès que la
// 1re ligne commence à passer sous la barre du haut (#10) et ouvre la liste par-dessus la page.
function panneauIngredients(bloc, titre, liste) {
  const contenu = el('div', { class: 'panneau-contenu' }, liste());
  const panneau = el('dialog', { class: 'panneau-ingredients', 'aria-label': titre },
    el('div', { class: 'panneau-poignee', 'aria-hidden': 'true' }),
    el('div', { class: 'panneau-entete' },
      el('strong', {}, titre),
      el('button', { class: 'barre-action principale', type: 'button', onclick: () => panneau.close() }, 'Fermer')),
    contenu);
  // Toucher à côté du panneau le ferme aussi.
  panneau.addEventListener('click', (e) => { if (e.target === panneau) panneau.close(); });
  glisserPourFermer(panneau, contenu);
  const bouton = el('button', { class: 'bouton-ingredients', type: 'button', hidden: true, onclick: () => panneau.showModal() },
    svg(ICONES.liste), 'Ingrédients');

  let enAttente = false;
  const verifier = () => {
    enAttente = false;
    // Écran quitté : la fiche a été remplacée, on arrête d'écouter le défilement.
    if (!bloc.isConnected) return arreter();
    const ligne = bloc.querySelector('.ligne');
    const barreNav = document.querySelector('.barre-nav');
    if (!ligne) return;
    const basBarre = barreNav ? barreNav.getBoundingClientRect().bottom : 0;
    bouton.hidden = !boutonIngredientsVisible(ligne.getBoundingClientRect().top, basBarre);
  };
  const planifier = () => { if (!enAttente) { enAttente = true; requestAnimationFrame(verifier); } };
  const arreter = () => {
    window.removeEventListener('scroll', planifier);
    window.removeEventListener('resize', planifier);
  };
  window.addEventListener('scroll', planifier, { passive: true });
  window.addEventListener('resize', planifier);
  planifier();
  return [bouton, panneau];
}

// Fermer le panneau en le faisant glisser vers le bas, comme une feuille iOS (#10). Le geste part de la
// poignée ou de l'en-tête, ou du contenu quand sa liste est tout en haut (sinon elle défile normalement).
function glisserPourFermer(panneau, contenu) {
  let depart = null; // { y, actif, dansContenu, points: [{ y, t }] }
  const remettre = () => { panneau.style.transition = ''; panneau.style.transform = ''; };
  panneau.addEventListener('close', remettre);
  panneau.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target === panneau) return (depart = null);
    const dansContenu = contenu.contains(e.target);
    if (dansContenu && contenu.scrollTop > 0) return (depart = null);
    const y = e.touches[0].clientY;
    depart = { y, actif: false, dansContenu, points: [{ y, t: e.timeStamp }] };
  }, { passive: true });
  panneau.addEventListener('touchmove', (e) => {
    if (!depart) return;
    const y = e.touches[0].clientY;
    const deplacement = y - depart.y;
    depart.points.push({ y, t: e.timeStamp });
    if (!depart.actif) {
      // Vers le haut depuis le contenu : c'est un défilement de la liste, pas une fermeture.
      if (deplacement < 0 && depart.dansContenu) return (depart = null);
      if (deplacement <= 0) return;
      depart.actif = true;
      panneau.style.transition = 'none';
    }
    e.preventDefault();
    panneau.style.transform = `translateY(${Math.max(0, deplacement)}px)`;
  }, { passive: false });
  const finir = (e) => {
    if (!depart || !depart.actif) return (depart = null);
    const { points } = depart;
    const deplacement = points[points.length - 1].y - depart.y;
    const vitesse = vitesseFinale(points);
    depart = null;
    panneau.style.transition = 'transform 0.2s ease-out';
    if (e.type === 'touchend' && fermerApresGlissement(deplacement, vitesse, panneau.offsetHeight)) {
      panneau.style.transform = 'translateY(100%)';
      setTimeout(() => panneau.close(), 200);
    } else {
      panneau.style.transform = '';
      setTimeout(() => { panneau.style.transition = ''; }, 200);
    }
  };
  panneau.addEventListener('touchend', finir);
  panneau.addEventListener('touchcancel', finir);
}

// Feuille de partage du téléphone ; sans elle (Chrome ou Firefox sur le Mac), la recette est copiée.
async function partager(recette) {
  const texte = texteRecette(recette);
  if (navigator.share) {
    try {
      await navigator.share({ title: recette.nom, text: texte });
      return;
    } catch (erreur) {
      if (erreur.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(texte);
    message('Recette copiée');
  } catch {
    message('Impossible de partager la recette sur ce navigateur.');
  }
}

// --- Brouillon à relire, aussi utilisé pour modifier (04 décision 13) ---

let brouillon = null;

function recetteVide() {
  return { id: null, categorie: 'batch', nom: '', portions: 4, image: null, frigoJours: null, congelMois: undefined, lignes: [], etapes: [''] };
}

export async function edition(id, rafraichir) {
  if (!brouillon || brouillon.pour !== id) {
    const existante = id === 'nouvelle' ? null : (await db.tout('recettes')).find((r) => r.id === id);
    brouillon = {
      pour: id,
      recette: structuredClone(existante ?? recetteVide()),
      nouveaux: {}, // ingrédients absents du catalogue : nom -> { lieu, mois }
    };
  }
  const { recette, nouveaux } = brouillon;
  const catalogue = await db.tout('ingredients');
  const connus = new Set(catalogue.map((i) => i.nom));
  const { manques, nouveaux: nomsNouveaux } = aVerifier(recette, catalogue);
  const retour = id === 'nouvelle' ? '#bibliotheque' : `#recette/${id}`;

  // Champs simples : on met à jour le brouillon sans tout redessiner, pour garder le clavier ouvert.
  const champ = (attributs) => el('input', { class: 'champ', ...attributs });
  const aCompleter = (vide) => (vide ? el('span', { class: 'a-completer' }, 'à compléter') : null);

  async function enregistrer() {
    if (!recette.nom.trim()) return message('Donne un nom à la recette.');
    if (!recette.portions || recette.portions < 1) return message("Indique le nombre de portions d'origine.");
    recette.nom = recette.nom.trim();
    recette.lignes = recette.lignes.filter((l) => l.ingredient.trim());
    recette.etapes = recette.etapes.map((e) => e.trim()).filter(Boolean);
    const ajouts = recette.lignes
      .map((l) => l.ingredient)
      .filter((n, i, t) => !connus.has(n) && t.indexOf(n) === i)
      .map((nom) => ({
        nom,
        categorie: nouveaux[nom]?.lieu === 'supermarche' ? 'epicerie' : 'legume',
        lieu: nouveaux[nom]?.lieu ?? 'marche',
        // Sur le marché sans mois choisi : disponible toute l'année.
        mois: nouveaux[nom]?.lieu === 'supermarche' ? [] : (nouveaux[nom]?.mois?.length ? nouveaux[nom].mois : TOUTE_L_ANNEE),
      }));
    if (ajouts.length) await db.enregistrer('ingredients', ajouts);
    recette.id ??= nouvelId();
    recette.modifieLe = new Date().toISOString();
    recette.creeLe ??= recette.modifieLe;
    await db.enregistrer('recettes', recette);
    brouillon = null;
    message('Recette enregistrée.');
    location.hash = `#recette/${recette.id}`;
  }

  async function supprimerRecette() {
    if (!confirm(`Supprimer « ${recette.nom || 'cette recette'} » ? Elle disparaîtra de la bibliothèque.`)) return;
    await db.supprimer('recettes', id);
    brouillon = null;
    message('Recette supprimée.');
    location.hash = '#bibliotheque';
  }

  function annuler() {
    brouillon = null;
    location.hash = retour;
  }

  async function choisirImage(e) {
    const fichier = e.target.files[0];
    if (!fichier) return;
    recette.image = await reduireImage(fichier);
    rafraichir();
  }

  // Recherche d'une image d'après le nom de la recette (#12) : la photo choisie remplace l'actuelle.
  const recherchePhoto = feuilleImages(() => recette.nom, (image) => { recette.image = image; rafraichir(); });

  const ligneIngredient = (ligne, index) => {
    const estNouveau = ligne.ingredient.trim() && !connus.has(ligne.ingredient.trim());
    const infos = estNouveau ? (nouveaux[ligne.ingredient.trim()] ??= { lieu: 'marche', mois: [] }) : null;
    return el('div', { class: 'ligne ingredient' },
      el('div', { class: 'ingredient-champs' },
        champ({
          list: 'catalogue', placeholder: 'Ingrédient', value: ligne.ingredient, 'aria-label': 'Ingrédient',
          onchange: (e) => { ligne.ingredient = e.target.value.trim(); rafraichir(); },
        }),
        champ({
          type: 'number', inputmode: 'decimal', min: '0', step: 'any', class: 'champ quantite', placeholder: 'Qté',
          value: ligne.quantite ?? '', disabled: !ligne.unite, 'aria-label': 'Quantité',
          oninput: (e) => { ligne.quantite = e.target.value === '' ? null : Number(e.target.value); },
        }),
        el('select', {
          class: 'champ unite', 'aria-label': 'Unité',
          onchange: (e) => { ligne.unite = e.target.value || null; if (!ligne.unite) ligne.quantite = null; rafraichir(); },
        },
        UNITES.map((u) => el('option', { value: u, selected: ligne.unite === u }, u)),
        el('option', { value: '', selected: !ligne.unite }, 'sans quantité')),
        el('button', {
          class: 'bouton-icone', type: 'button', 'aria-label': 'Retirer cet ingrédient',
          onclick: () => { recette.lignes.splice(index, 1); rafraichir(); },
        }, svg(ICONES.croix)),
      ),
      estNouveau ? el('div', { class: 'nouvel-ingredient' },
        el('span', { class: 'a-completer' }, 'Nouvel ingrédient, à vérifier'),
        el('div', { class: 'segments' },
          ['marche', 'supermarche'].map((lieu) => el('button', {
            type: 'button', class: infos.lieu === lieu ? 'segment actif' : 'segment',
            onclick: () => { infos.lieu = lieu; rafraichir(); },
          }, lieu === 'marche' ? 'Marché' : 'Supermarché'))),
        infos.lieu === 'marche' ? el('div', { class: 'mois' },
          MOIS.map((nom, i) => el('button', {
            type: 'button', class: infos.mois.includes(i + 1) ? 'puce active' : 'puce', 'aria-label': nom,
            onclick: () => {
              infos.mois = infos.mois.includes(i + 1) ? infos.mois.filter((m) => m !== i + 1) : [...infos.mois, i + 1].sort((a, b) => a - b);
              rafraichir();
            },
          }, nom.slice(0, 1).toUpperCase()))) : null,
        infos.lieu === 'marche' ? el('span', { class: 'aide' }, 'Mois de saison (aucun = toute l’année).') : null,
      ) : null,
    );
  };

  return [
    el('div', { class: 'barre-nav' },
      el('button', { class: 'barre-action', type: 'button', onclick: annuler }, 'Annuler'),
      el('button', { class: 'barre-action principale', type: 'button', onclick: enregistrer }, 'Enregistrer')),
    el('h1', {}, id === 'nouvelle' ? 'Nouvelle recette' : 'Modifier'),

    manques.length || nomsNouveaux.length
      ? el('p', { class: 'avertissement' }, svg(ICONES.triangle),
        [manques.length ? `À compléter : ${manques.join(', ')}.` : '', nomsNouveaux.length ? ` Nouveaux ingrédients à vérifier : ${nomsNouveaux.join(', ')}.` : ''].join(''))
      : null,

    el('div', { class: 'entete-groupe' }, 'Photo'),
    groupe(el('div', { class: 'ligne photo' },
      vignette(recette, 'vignette grande'),
      el('label', { class: 'action' }, recette.image ? 'Changer la photo' : 'Ajouter une photo',
        el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: choisirImage })),
      el('button', { class: 'action', type: 'button', onclick: recherchePhoto.ouvrir }, 'Chercher une image'),
      recette.image ? el('button', { class: 'action discret', type: 'button', onclick: () => { recette.image = null; rafraichir(); } }, 'Retirer') : null,
    )),
    recherchePhoto.panneau,

    el('div', { class: 'entete-groupe' }, 'Recette'),
    groupe(
      el('label', { class: 'ligne' }, 'Nom', aCompleter(!recette.nom.trim()),
        champ({ class: 'champ droite', value: recette.nom, placeholder: 'Nom de la recette', oninput: (e) => { recette.nom = e.target.value; } })),
      el('div', { class: 'ligne' }, 'Catégorie',
        el('div', { class: 'segments droite' }, CATEGORIES_RECETTE.map((c) =>
          el('button', { type: 'button', class: categorie(recette) === c.id ? 'segment actif' : 'segment',
            onclick: () => { recette.categorie = c.id; rafraichir(); } }, c.libelle)))),
      el('label', { class: 'ligne' }, "Portions d'origine",
        champ({ type: 'number', inputmode: 'numeric', min: '1', class: 'champ droite court', value: recette.portions ?? '',
          oninput: (e) => { recette.portions = e.target.value === '' ? null : Number(e.target.value); } })),
    ),

    // Une recette minute se mange le jour même : pas de conservation à saisir.
    categorie(recette) === 'minute' ? null : el('div', { class: 'entete-groupe' }, 'Conservation'),
    categorie(recette) === 'minute' ? null : groupe(
      el('label', { class: 'ligne' }, 'Jours au frigo', aCompleter(recette.frigoJours == null),
        champ({ type: 'number', inputmode: 'numeric', min: '0', class: 'champ droite court', value: recette.frigoJours ?? '',
          onchange: (e) => { recette.frigoJours = e.target.value === '' ? null : Number(e.target.value); rafraichir(); } })),
      el('div', { class: 'ligne' }, 'Se congèle', aCompleter(recette.congelMois === undefined),
        el('div', { class: 'segments droite' },
          [['Oui', recette.congelMois != null && recette.congelMois !== undefined, 3], ['Non', recette.congelMois === null, null]].map(([texte, actif, valeur]) =>
            el('button', { type: 'button', class: actif ? 'segment actif' : 'segment',
              onclick: () => { recette.congelMois = valeur === null ? null : (recette.congelMois || valeur); rafraichir(); } }, texte)))),
      seCongele(recette) ? el('label', { class: 'ligne' }, 'Mois au congélateur',
        champ({ type: 'number', inputmode: 'numeric', min: '1', class: 'champ droite court', value: recette.congelMois,
          oninput: (e) => { recette.congelMois = Math.max(1, Number(e.target.value) || 1); } })) : null,
    ),
    recette.frigoJours != null && avertirMercredi(recette)
      ? el('p', { class: 'pied-groupe' }, mention('triangle', 'Ne tient pas jusqu’au mercredi')) : null,

    el('div', { class: 'entete-groupe' }, 'Ingrédients'),
    groupe(
      recette.lignes.map(ligneIngredient),
      el('div', { class: 'ligne' }, el('button', {
        class: 'action', type: 'button',
        onclick: () => { recette.lignes.push({ ingredient: '', quantite: null, unite: 'g' }); rafraichir(); },
      }, 'Ajouter un ingrédient')),
    ),
    el('datalist', { id: 'catalogue' }, catalogue.map((i) => el('option', { value: i.nom }))),

    el('div', { class: 'entete-groupe' }, 'Étapes'),
    groupe(
      recette.etapes.map((etape, i) => el('div', { class: 'ligne etape' },
        el('span', { class: 'numero' }, i + 1),
        el('textarea', { class: 'champ', rows: '2', placeholder: `Étape ${i + 1}`, 'aria-label': `Étape ${i + 1}`,
          oninput: (e) => { recette.etapes[i] = e.target.value; } }, etape),
        el('button', { class: 'bouton-icone', type: 'button', 'aria-label': `Retirer l’étape ${i + 1}`,
          onclick: () => { recette.etapes.splice(i, 1); rafraichir(); } }, svg(ICONES.croix)))),
      el('div', { class: 'ligne' }, el('button', {
        class: 'action', type: 'button', onclick: () => { recette.etapes.push(''); rafraichir(); },
      }, 'Ajouter une étape')),
    ),
    el('button', { class: 'bouton-principal', type: 'button', onclick: enregistrer }, 'Enregistrer la recette'),
    id === 'nouvelle' ? null : groupe(el('div', { class: 'ligne' },
      el('button', { class: 'action danger', type: 'button', onclick: supprimerRecette }, 'Supprimer la recette'))),
  ];
}

// Feuille « Chercher une image » (#12) : requête préremplie avec le nom de la recette, modifiable, 8 vignettes
// de Wikimedia Commons et « Plus de résultats ». L'image choisie est téléchargée puis réduite comme une
// photo ajoutée à la main ; en cas d'échec, un message s'affiche et la recette ne change pas.
function feuilleImages(nomRecette, choisir) {
  const champRequete = el('input', {
    class: 'champ', type: 'search', placeholder: 'Nom de la recette', 'aria-label': 'Image à chercher', enterkeyhint: 'search',
  });
  const etat = el('p', { class: 'pied-groupe etat-images', role: 'status' });
  const grille = el('div', { class: 'grille-images' });
  const plus = el('button', { class: 'bouton-secondaire', type: 'button', hidden: true, onclick: () => lancer(true) }, 'Plus de résultats');
  const contenu = el('div', { class: 'panneau-contenu' },
    el('form', { class: 'recherche-images', onsubmit: (e) => { e.preventDefault(); champRequete.blur(); lancer(false); } },
      champRequete,
      el('button', { class: 'bouton-principal', type: 'submit' }, 'Chercher')),
    etat, grille, plus);
  const panneau = el('dialog', { class: 'panneau-ingredients panneau-images', 'aria-label': 'Chercher une image' },
    el('div', { class: 'panneau-poignee', 'aria-hidden': 'true' }),
    el('div', { class: 'panneau-entete' },
      el('strong', {}, 'Chercher une image'),
      el('button', { class: 'barre-action principale', type: 'button', onclick: () => panneau.close() }, 'Fermer')),
    contenu);
  panneau.addEventListener('click', (e) => { if (e.target === panneau) panneau.close(); });
  glisserPourFermer(panneau, contenu);

  let requete = '';
  let suite = null;
  let occupe = false;

  async function lancer(encore) {
    if (occupe) return;
    if (!encore) {
      requete = champRequete.value;
      suite = null;
      grille.replaceChildren();
    }
    occupe = true;
    plus.hidden = true;
    etat.textContent = 'Recherche…';
    try {
      const resultat = await rechercherImages(requete, encore ? suite : 0);
      suite = resultat.suite;
      grille.append(...resultat.images.map(vignetteImage));
      etat.textContent = grille.childElementCount ? '' : MESSAGES.aucun(requeteInitiale(requete));
      plus.hidden = suite == null;
    } catch (erreur) {
      etat.textContent = erreur.message;
      plus.hidden = !encore || suite == null;
    } finally {
      occupe = false;
    }
  }

  const vignetteImage = (image) => el('button', {
    class: 'choix-image', type: 'button', 'aria-label': `Choisir « ${image.titre} »`, onclick: () => prendre(image),
  }, el('img', { src: image.vignette, alt: '', loading: 'lazy' }));

  async function prendre(image) {
    if (occupe) return;
    occupe = true;
    etat.textContent = 'Téléchargement de l’image…';
    try {
      const photo = await reduireImage(await telechargerImage(image.photo));
      panneau.close();
      choisir(photo);
    } catch {
      // Téléchargement ou lecture de l'image impossible : la photo actuelle reste en place.
      etat.textContent = MESSAGES.telechargement;
    } finally {
      occupe = false;
    }
  }

  function ouvrir() {
    // Sans résultats affichés, la requête repart du nom actuel de la recette (il a pu changer).
    if (!grille.childElementCount) {
      const nom = requeteInitiale(nomRecette());
      champRequete.value = nom;
      etat.textContent = nom ? 'Modifie la recherche si besoin, puis touche « Chercher ».' : MESSAGES.vide;
    }
    panneau.showModal();
  }

  return { panneau, ouvrir };
}

// Réduit la photo (1200 px de large au plus, JPEG) pour ne pas alourdir la sauvegarde.
// Accepte un fichier choisi à la main ou une image téléchargée (Blob).
async function reduireImage(fichier) {
  const image = await createImageBitmap(fichier);
  const echelle = Math.min(1, 1200 / Math.max(image.width, image.height));
  const toile = document.createElement('canvas');
  toile.width = Math.round(image.width * echelle);
  toile.height = Math.round(image.height * echelle);
  toile.getContext('2d').drawImage(image, 0, 0, toile.width, toile.height);
  return toile.toDataURL('image/jpeg', 0.8);
}

export function quitterEdition() {
  brouillon = null;
}
