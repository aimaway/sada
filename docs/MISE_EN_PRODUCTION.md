# Mise en production

## Avant de lancer

- [ ] La CI GitHub est verte (tests, puis migration et parcours complet sur PostgreSQL).
- [ ] Compte Twilio actif, avec l'envoi de SMS vers le Maroc autorisé et un plafond de dépense.
- [ ] Domaine, et serveur avec les ports 80 et 443 ouverts.
- [ ] Clés Cloudflare Turnstile.
- [ ] Sauvegarde quotidienne de PostgreSQL, et une restauration testée.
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

## Sécurité

- **Clés :** toutes dans `deploy/prod.env`, jamais dans Git ni dans une variable `VITE_*`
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
   enregistrée dans `wallet_balance` : elle est à facturer manuellement.

## Pas encore fait

- Paiement en ligne, abonnements, crédits prépayés.
- Photos dans les demandes, rapport d'inspection PDF.
- Boutique de pièces, tuning, IFIX AI, flottes.
- Suppression de compte en libre-service.
