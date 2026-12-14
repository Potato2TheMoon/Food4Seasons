# Food4Seasons

Page web personnelle de cuisine de saison et de batch cooking (voir `../06-plan-construction.md`).
Site statique : les données restent dans Safari sur chaque appareil, avec Sauvegarder / Restaurer vers un fichier,
et se synchronisent entre appareils par un petit serveur sur le Mac mini (voir « Synchro »).

## Contenu

- `public/` : le site publié tel quel (HTML, CSS, JavaScript, `catalogue.json`, icônes).
- `catalogue-a-relire.md` : le catalogue d'ingrédients en version lisible, à relire avant validation.
- `.github/workflows/pages.yml` : publication automatique sur GitHub Pages à chaque envoi sur la branche principale.
- `.github/workflows/tests.yml` : syntaxe, JSON et tests à chaque pull request et envoi sur la branche principale.
- `serveur/` : serveur de synchro du Mac mini (Node + SQLite, sans dépendance).
- `tests/` : tests du calcul (saison, portions, liste de courses, semaines, catalogue) et du serveur, à lancer avec `node --test tests/*.test.mjs`.

## Essayer en local

```
cd public && python3 -m http.server 8000
```
puis ouvrir http://localhost:8000.

## En ligne

Le site est publié sur GitHub Pages : https://potato2themoon.github.io/Food4Seasons/
(dépôt public : le code et le catalogue sont visibles, les données personnelles restent dans Safari).

Sur l'iPhone : ouvrir l'adresse dans Safari, puis Partager > « Sur l'écran d'accueil ».

## Synchro (Mac mini, depuis le 2026-12-14)

Remplace Supabase (2026-10-11 → 2026-12-14), dont l'offre gratuite mettait la base en pause.

- `serveur/serveur.mjs` : une table `elements` (table, clé, valeur JSON, supprimé, version) dans
  `~/Library/Application Support/Food4Seasons/elements.sqlite`. `GET /elements?depuis=<version>`, `POST /elements`, `GET /sante`.
  CORS pour https://potato2themoon.github.io seulement. Pas de compte : il n'écoute que sur 127.0.0.1.
- Publication : `tailscale serve --https=10000` → https://armands-mac-mini.tailcdab44.ts.net:10000, joignable
  seulement depuis le tailnet (Tailscale activé sur l'iPhone ou le Mac).
- `bash serveur/installer.sh` : service launchd `fr.potato.food4seasons` (relancé s'il s'arrête) et publication Tailscale.
  Journal : `~/Library/Application Support/Food4Seasons/serveur.log`. Surveillé par le gardien du Mac mini.
- Sauvegarde chaque jour : copie SQLite dans `…/Food4Seasons/sauvegardes` (30 jours), et fichier
  `food4seasons-sauvegarde-AAAA-MM-JJ.json` dans Proton Drive (`Sauvegardes-Food4Seasons`), restaurable depuis Réglages.
- `node serveur/importer-supabase.mjs <export.csv>` : import unique de l'ancienne table Supabase (n'écrase rien).
