# Tester sur votre ordinateur

Il faut [Node.js 22](https://nodejs.org). Pour la version reliée au serveur, aussi [Python 3.12](https://www.python.org/downloads/).

## 1. L'interface seule, avec des données d'exemple

```bash
git clone https://github.com/aimaway/sada.git
cd sada
npm ci
npm run dev
```

Ouvrez http://localhost:3000. Client : `600000010`, mécanicien : `600000001`, code `123456`.
Les menus sont ceux de la vraie version, mais rien n'est enregistré sur un serveur.

Le dépôt est déjà sur votre ordinateur : `git checkout main`, `git pull`, puis `npm ci`.

## 2. L'interface reliée au vrai serveur

Terminal 1, le serveur :

```bash
cd backend
python -m venv venv
source venv/bin/activate          # Windows : venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env              # Windows : copy .env.example .env
python -m app.scripts.create_admin +212600000000 "Admin"
python -m uvicorn app.main:app --port 8000
```

Supprimez d'abord `backend/dev.db` si vous aviez déjà lancé une ancienne version : le schéma a changé.

Terminal 2, l'interface. Créez à la racine un fichier `.env.local` avec cette ligne :

```
VITE_DEMO_MODE=false
```

puis `npm run dev` et http://localhost:3000. Aucun SMS n'est envoyé : le code s'affiche à l'écran.

## 3. Ordre de test conseillé

Une fenêtre privée (ou un navigateur) par profil : un navigateur ne garde qu'une session.

1. Admin : `/admin/login`, numéro `+212600000000`. Dans « Modules et connecteurs », saisissez les consignes de paiement.
2. Mécanicien : `/mechanic/login`, un numéro en 6, inscription avec « Freins ». Admin : « Vérifications », approuver.
3. Client : `/customer/login`, autre numéro. Ajoutez une voiture, puis envoyez une demande « Freins ».
4. Mécanicien : faites une offre. Client : acceptez. Mécanicien : « Mes jobs », démarrer puis terminer. Client : donnez un avis.
5. Vendeur : `/seller/login`, inscription, approbation, « Ajouter un produit ». Client : « Boutique auto », commandez.
6. Préparateur : `/tuner/login`, inscription, approbation, « Mes services », ajoutez un stage. Client : « Préparation auto ».
7. Professionnel : « Portefeuille », rechargez. Admin : « Portefeuilles et pièces », confirmez.

Pour revenir aux données d'exemple, effacez `.env.local`.
