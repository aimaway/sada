# Mise en production

## Avant de lancer

- [ ] La CI GitHub est verte (tests, puis migration et parcours complet sur PostgreSQL).
- [ ] Compte Twilio actif, avec l'envoi de SMS vers le Maroc autorisé et un plafond de dépense.
- [ ] Domaine en HTTPS. Le plus simple : front et API sur le même domaine, `/api` redirigé vers l'API.
- [ ] Sauvegarde quotidienne de PostgreSQL, et une restauration testée.
- [ ] Déclaration CNDP, conditions générales et politique de confidentialité relues par un juriste.
- [ ] Au moins 5 mécaniciens inscrits et validés à Casablanca.

## API

Variables obligatoires. L'API refuse de démarrer si l'une d'elles est faible :

```
ENVIRONMENT=production
DATABASE_URL=postgresql://...
SECRET_KEY=            # python -c "import secrets; print(secrets.token_hex(32))"
CORS_ORIGINS=["https://votre-domaine"]
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_PHONE_NUMBER=
FORWARDED_ALLOW_IPS=   # adresse IP du reverse proxy
```

```bash
docker build -t tomobily-api backend
docker run -d --env-file prod.env -p 127.0.0.1:8000:8000 tomobily-api   # applique aussi les migrations
docker exec -it <conteneur> python -m app.scripts.create_admin +2126XXXXXXXX "Votre nom"
```

La clôture automatique des interventions est un processus séparé :
`python -m app.workers.auto_close` (même image, même configuration).

Une base créée avant cette version ne passe pas par Alembic : repartez d'une base vide.

## Front

```bash
npm ci && npm run build      # dist/ : toute route inconnue doit renvoyer index.html
```

`VITE_API_URL` est inutile si `/api` est sur le même domaine.
`VITE_DEMO_MODE=true` publie un site de démonstration avec des données fictives : jamais sur le domaine de production.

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
