# Applications Android et iOS

Les applications ouvrent le site publié : une mise à jour du site met à jour les applications.
Elles ajoutent l'icône, l'écran hors connexion, le micro et l'appareil photo.

## Construire une version d'essai

GitHub > Actions > **Applications mobiles** > *Run workflow*, avec l'adresse du site et l'identifiant
définitif (par exemple `ma.tomobily.app` : il ne change plus après publication).
Le fichier `android-essai` s'installe sur un téléphone Android. iOS est seulement compilé : l'installer
sur un iPhone demande un compte Apple.

## Publier

| | Google Play | App Store |
|---|---|---|
| Compte | 25 $ une fois | 99 $ par an |
| À prévoir | Compte personnel récent : test fermé, 12 testeurs pendant 14 jours | Un Mac avec Xcode, ou un service de compilation |
| Fichier | `SITE=… APP_ID=… mobile/prepare.sh android`, puis bundle signé depuis Android Studio | `SITE=… APP_ID=… mobile/prepare.sh ios`, puis Archive depuis Xcode |

À fournir aux deux : captures d'écran, politique de confidentialité, compte d'essai pour l'examinateur.
La connexion se fait par SMS marocain : expliquez-le à l'examinateur et donnez-lui un accès qui fonctionne.

## Points à connaître

- **Packs :** ils ne se vendent pas dans les applications, car les stores imposent leur propre paiement
  pour le contenu numérique. Ils s'achètent sur le site. Apple peut demander un achat intégré pour les
  packs IFIX : il faudra alors l'ajouter. Réparations, pièces et préparation se paient en direct.
- **Apple, règle 4.2 :** Apple refuse parfois une application qui ressemble à un site. Les notifications
  natives et les achats intégrés sont les deux ajouts qui aident le plus. Commencez par Android et le web.
- **Suppression de compte :** dans le menu, exigée par les stores.
