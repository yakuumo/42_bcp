# 42e Bataillon de Chasseurs à Pied (1914–1917)

Site web historique et documentaire consacré au **42e Bataillon de Chasseurs à Pied (42e BCP)** d'après son Journal de Marche et des Opérations (registre *8 bis*, 2 août 1914 – 31 décembre 1917).

## Contenu du site

- **Cartographie interactive** (Leaflet) : itinéraire global 1914–1917 synchronisé avec la chronologie + **8 cartes tactiques détaillées** par campagne / bataille.
- **Parcours chronologique** : les 8 grandes campagnes (Lorraine / Grand-Couronné, Artois, Verdun, Woëvre, Somme, Oise / Aisne, Chemin des Dames, Haute-Alsace).
- **Composition & unités** : formation à Troyes, rattachements (70e DI / 139e Brigade), succession des chefs de bataillon, évolutions organiques (dont la réorganisation à 3 compagnies du 23 juin 1916) et présentation équilibrée de chaque compagnie (7e, 8e, 9e, 10e, C.M., S.H.R., Pionniers, Service de Santé).
- **Index nominatif complet** : recherche instantanée (insensible aux accents), filtres par statut, compagnie, grade et année, liens vers *Mémoire des Hommes* et *Geneanet*, export CSV.
- **Statistiques** : évolution des pertes nominatives et flux des renforts reçus (Chart.js).
- **Citations, décorations & vie au front** : ordres du jour, médailles et dossiers thématiques.
- **Glossaire 14–18 & Sources** : abréviations militaires et accès direct au portail officiel *Mémoire des Hommes*.

---

## Déployer gratuitement sur GitHub Pages

Le site est **100 % statique** (HTML / CSS / JavaScript + fichiers JSON) : aucune étape de compilation ni serveur n'est nécessaire.

1. Poussez la branche `main` vers le dépôt [`https://github.com/yakuumo/42_bcp.git`](https://github.com/yakuumo/42_bcp) :
   ```bash
   git push -u origin main
   ```
2. Dans le dépôt GitHub, ouvrez **Settings → Pages**.
3. Dans **Build and deployment**, choisissez **Source : Deploy from a branch**, branche **`main`**, dossier **`/ (root)`**, puis cliquez sur **Save**.
4. Après quelques secondes, le site est en ligne à l'adresse `https://yakuumo.github.io/42_bcp/`.

---

## Ajouter un lien Geneanet (ou Mémoire des Hommes) pour un soldat

Vous pouvez enrichir la base à tout moment **directement depuis l'interface web de GitHub**, sans aucun logiciel :

1. Sur le site, repérez le soldat dans l'**Index nominatif** et cliquez sur le bouton **`+ Lien`** de sa ligne : son identifiant unique (`id`) et le bloc JSON prêt à coller s'affichent (copiable en un clic).
2. Ouvrez le fichier `data/liens_genealogie.json` sur GitHub, cliquez sur l'icône crayon (*Edit*), puis ajoutez l'entrée dans `"liens"` :

```json
{
  "liens": {
    "1915-05-12-maillard-7e": {
      "geneanet_url": "https://gw.geneanet.org/...",
      "mdh_url": "https://www.memoiredeshommes.defense.gouv.fr/...",
      "fiche_matricule_url": "",
      "notes": "Né à ... classe ..."
    }
  }
}
```

3. Cliquez sur **Commit changes** : GitHub Pages met automatiquement le site à jour, et un badge direct **`Geneanet ↗`** (ou **`Fiche MDH ↗`**) apparaît immédiatement sur la ligne du soldat.

> Vous pouvez également renseigner directement le champ `"geneanet_url"` dans `data/index_noms.json` si vous préférez tout centraliser dans un seul fichier.

## Mettre à jour le lien direct vers la visionneuse du JMO

Le fichier `data/config.json` centralise les URL officielles (`mdh_jmo`, `mdh_mpf`, `shd_42bcp`). Si vous souhaitez remplacer le lien du portail *Mémoire des Hommes* par le permalien direct (`ark:`) de la visionneuse du registre *8 bis*, il suffit de modifier `liens_officiels.mdh_jmo` dans `data/config.json`.
