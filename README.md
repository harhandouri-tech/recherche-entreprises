# Recherche d'entreprises

Page de recherche d'entreprises françaises, affichée dans Flexio via un widget Iframe.

- Page en ligne : https://harhandouri-tech.github.io/recherche-entreprises/
- Données : API Recherche d'entreprises (https://recherche-entreprises.api.gouv.fr), sans clé. Seules les entreprises actives sont affichées.
- Clic sur une ligne : popup de détail (identité, activité, siège, dirigeants, finances).
- Paramètres d'URL facultatifs : `?nom=...&cp=...&ville=...&adresse=...` pré-remplissent le formulaire et lancent la recherche.

## Fichiers

- `index.html` : la page (HTML, CSS et JavaScript, sans dépendance).
- `natures-juridiques.json`, `codes-naf.json` : libellés des formes juridiques et des codes NAF, repris du projet [annuaire-entreprises-data-gouv-fr/search-api](https://github.com/annuaire-entreprises-data-gouv-fr/search-api) sous licence MIT (voir `LICENSE-libelles.txt`).
