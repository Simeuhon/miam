# Miam

Planning des repas et liste de courses du foyer (Sim & Man).
Application web installable (PWA), partagée entre les deux téléphones via Supabase.

## Fichiers

- `index.html`, `style.css`, `app.js` : l'application
- `data.js` : données de départ (profils, recettes de démo, produits fréquents)
- `sync.js` : partage en direct avec Supabase
- `config.js` : adresse et clé publique du projet Supabase
- `supabase/schema.sql` : table et règles de sécurité, à exécuter une fois
- `sw.js`, `manifest.webmanifest`, `icons/` : installation sur téléphone et hors ligne

## Lancer en local

```bash
python3 -m http.server 5179
```

Puis ouvrir http://localhost:5179. Sans `supabaseUrl` dans `config.js`, l'appli fonctionne en mode local (sans partage).

## Données

Réglages (onglet Profils) : exporter / importer une sauvegarde, remettre la démo, ou tout effacer pour repartir de zéro.
