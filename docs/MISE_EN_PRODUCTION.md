# Mise en production

## Avant de lancer

- [ ] La CI GitHub est verte (tests, puis migration et parcours complet sur PostgreSQL).
- [ ] Fournisseur de SMS (Twilio, ou un autre avec une API HTTP et un jeton), avec un plafond de dépense.
- [ ] Domaine, et serveur avec les ports 80 et 443 ouverts.
- [ ] Clés Cloudflare Turnstile.
- [ ] Copie de `deploy/backups/` hors du serveur chaque jour, et une restauration testée.
- [ ] Déclaration CNDP, conditions générales et politique de confidentialité relues par un juriste.
- [ ] Au moins 5 mécaniciens inscrits et validés à Casablanca.

## Installation

Sur un serveur avec Docker, le domaine pointant déjà vers son adresse IP :

```bash
echo "VITE_TURNSTILE_SITE_KEY=<clé publique>" > .env.local
npm ci && npm run build
cd deploy && cp prod.env.example prod.env   # puis remplir chaque valeur
docker compose --env-file prod.env up -d --build
docker compose --env-file prod.env exec api python -m app.scripts.create_admin +2126XXXXXXXX "Votre nom"
```

Caddy obtient le certificat HTTPS et redirige HTTP vers HTTPS. Les migrations sont
appliquées au démarrage. L'API refuse de démarrer si un secret manque ou est faible.
Une base de développement existante est à recréer : son schéma a changé.

`VITE_DEMO_MODE=true` publie un site de démonstration : jamais sur le domaine de production.

## Modules et connecteurs

Après l'installation, tout est fermé sauf les réparations. Dans la console admin,
**Modules et connecteurs** :

1. SMS : saisissez les champs, puis « M'envoyer un SMS d'essai ». Sans SMS, seul l'admin peut se connecter.
2. Paiement des packs : des consignes (virement, agence) suffisent. Vous confirmez chaque paiement dans
   **Packs**. CMI ajoute la carte : faites d'abord un paiement d'essai sur leur plateforme de test.
3. IA : facultative. Sans clé, IFIX répond avec ses guides intégrés (`app/services/car_guides.py`).
4. Commissions, puis ouverture des modules un par un.

Une valeur saisie remplace celle de `prod.env`, sans redémarrage (15 secondes, 5 minutes pour le worker).

Restaurer : `docker compose --env-file prod.env exec -T db pg_restore -U tomobily -d tomobily --clean < backups/DATE.dump`

## Sécurité

- **Clés :** dans `deploy/prod.env` ou chiffrées en base par la console admin, jamais dans Git ni dans une variable `VITE_*`
  (celles-ci sont publiques). Sauvegardez `DATA_ENCRYPTION_KEY` à part de la base : sans
  elle, les adresses et coordonnées bancaires sont illisibles.
- **Numéros de téléphone :** non chiffrés en base, car ils servent à la connexion. Activez
  le chiffrement du disque et des sauvegardes chez l'hébergeur.
- **Turnstile :** créez un widget gratuit chez Cloudflare. Clé publique dans le front, clé
  secrète dans l'API.
- **SMS :** `SMS_DAILY_LIMIT` (500 par défaut) borne la facture en cas d'abus. Fixez aussi un plafond chez Twilio.
- **Un seul worker :** les limites de tentatives sont en mémoire et repartent à zéro au redémarrage.
- **Déconnexion :** elle ferme la session sur tous les appareils.
- **Nouvelle table :** sa migration doit activer Row Level Security, sinon la CI échoue.

## Au quotidien

1. Un mécanicien s'inscrit, vous l'appelez, puis vous le validez dans Admin > Vérifications.
2. Une demande sans mécanicien disponible reste visible dans Admin > Demandes : traitez-la à la main.
3. Le paiement se fait en direct entre le client et le mécanicien. La commission (10 %) est
   déduite du portefeuille du professionnel, qui le recharge en suivant vos consignes de paiement.
4. Les vendeurs et les préparateurs encaissent eux-mêmes. Leur commission s'ajoute à leur solde.
5. Chaque jour, ouvrez Admin > Portefeuilles et pièces : confirmez un rechargement quand l'argent est arrivé,
   un retrait quand vous l'avez envoyé, et vérifiez les pièces d'identité.
6. Le crédit d'un client ne paie que les packs TomoBily. Encaisser pour le compte des mécaniciens demande un agrément.
7. Un mécanicien expert reçoit un crédit par conversation terminée, déduit de ses commissions.

## Pas encore fait

- Paiement en ligne des réparations et des commandes ; renouvellement automatique des packs.
- Notifications push des applications ; achats intégrés Apple et Google.
- Carte : les images viennent des serveurs publics d'OpenStreetMap, prévus pour un usage modéré. Prenez un fournisseur
  payant (MapTiler, par exemple) avant une grosse campagne : une adresse à changer dans `src/shared/MapPicker.tsx` et dans `deploy/Caddyfile`.
- Notifications par email et WhatsApp ; argent des clients conservé dans l'application (il faut un agrément).
- Anglais ; traduction arabe partielle. Carte avec position en direct ; vidéos du portfolio ; parrainage.
- Jours et horaires du mécanicien affichés aux clients, mais sans filtrer les demandes. Seul « En ligne » les coupe.
- Tri des mécaniciens par ville : lancez une ville à la fois.
- Photos dans les demandes de réparation, rapport d'inspection PDF, flottes.
- Alerte en cas de panne ; double authentification obligatoire pour l'admin.

Applications : [APPLICATIONS_MOBILES.md](APPLICATIONS_MOBILES.md)
