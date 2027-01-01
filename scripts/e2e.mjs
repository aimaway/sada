// Parcours complet dans un navigateur, front et API réels (voir la CI, job "parcours").
// L'API tourne en DEMO_MODE pour renvoyer les codes SMS ; ADMIN_PHONE et ADMIN_PASSWORD
// désignent un administrateur existant.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], // micro simulé
});
const errors = [];

async function open() {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(String(e)));
  return page;
}

async function login(page, role, phone) {
  await page.goto(`${BASE}/${role}/login`);
  await page.fill('input[type=tel]', phone);
  const sent = page.waitForResponse((r) => r.url().includes('/otp/request'));
  await page.getByRole('button', { name: 'Recevoir le code' }).click();
  const { dev_code } = await (await sent).json();
  await page.fill('input[autocomplete=one-time-code]', dev_code);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

try {
  const pro = await open();
  await login(pro, 'mechanic', '613000001');
  await pro.waitForURL('**/mechanic/profile-setup');
  await pro.getByLabel('Nom').fill('Garage Atlas');
  await pro.getByRole('button', { name: 'Suivant' }).click();
  await pro.getByRole('button', { name: 'Freins' }).click();
  await pro.getByRole('button', { name: 'Suivant' }).click();
  await pro.getByRole('button', { name: 'Envoyer mon inscription' }).click();
  await pro.waitForURL('**/mechanic/inbox');
  await pro.getByText('Profil en cours de vérification').waitFor();

  // Validation depuis la console admin
  const admin = await open();
  await admin.goto(`${BASE}/admin/login`);
  await admin.fill('input:not([type=password])', process.env.ADMIN_PHONE);
  await admin.fill('input[type=password]', process.env.ADMIN_PASSWORD);
  await admin.getByRole('button', { name: 'Se connecter' }).click();
  await admin.waitForURL('**/admin/dashboard');
  await admin.goto(`${BASE}/admin/verification`);
  await admin.getByText('Garage Atlas').waitFor();
  await admin.getByRole('button', { name: /approuver|valider|vérifier/i }).first().click();
  await admin.waitForTimeout(800);

  const client = await open();
  await login(client, 'customer', '613000002');
  await client.waitForURL('**/customer/profile-setup');
  await client.fill('input', 'Salma');
  await client.getByRole('button', { name: 'Commencer' }).click();
  await client.waitForURL('**/customer/home');
  await client.goto(`${BASE}/customer/new-request`);
  await client.getByRole('button', { name: /services/ }).nth(1).click();
  await client.getByRole('button', { name: /frein/i }).first().click();
  await client.getByRole('button', { name: 'Suivant' }).click();
  await client.getByLabel('Marque, modèle et année').fill('Dacia Logan 2019');
  await client.getByLabel(/Quartier et adresse/).fill('12 rue Secrète, Maârif');
  await client.getByPlaceholder('Votre prix').fill('400');
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await client.waitForURL('**/customer/offers');
  await client.getByText('Dacia Logan 2019').waitFor();

  await pro.reload();
  await pro.getByRole('button', { name: 'Faire une offre' }).click();
  assert(!(await pro.innerText('body')).includes('Secrète'), 'adresse visible avant acceptation');
  await pro.getByPlaceholder('ex : 350').fill('350');
  await pro.locator('textarea').fill('Plaquettes avant');
  await pro.getByRole('button', { name: 'Envoyer mon offre' }).click();
  await pro.waitForURL('**/mechanic/inbox');

  await client.reload();
  await client.getByText('Dacia Logan 2019').click();
  await client.getByRole('button', { name: 'Accepter cette offre' }).click();
  await client.getByRole('button', { name: 'Confirmer', exact: true }).click();
  await client.getByText('Appeler Garage Atlas').waitFor();

  await pro.reload();
  await pro.getByRole('button', { name: /Mes interventions/ }).click();
  await pro.getByText('Secrète').waitFor();
  await pro.getByRole('button', { name: /Démarrer/ }).click();
  await pro.getByRole('button', { name: 'Terminer' }).click();
  await pro.getByText('Terminé', { exact: true }).waitFor();

  await client.reload();
  await client.getByText('Dacia Logan 2019').click();
  await client.getByLabel('5 sur 5').click();
  await client.getByRole('button', { name: 'Envoyer mon avis' }).click();
  await client.getByText('Merci pour votre avis').waitFor();

  // ---- Modules : tout part de la console admin ----
  for (const p of [admin, client, pro]) p.on('dialog', (d) => d.accept());
  await admin.goto(`${BASE}/admin/platform`);
  const consignes = admin.locator('form', { hasText: 'Consignes de paiement manuel' });
  await consignes.locator('textarea').fill('Virement au compte de la CI');
  await consignes.getByRole('button', { name: 'Enregistrer' }).click();
  await consignes.getByRole('button', { name: 'Retirer' }).waitFor();
  await admin.getByRole('switch', { name: 'Préparation auto' }).click();
  await admin.locator('[role=switch][aria-label="Préparation auto"][aria-checked=false]').waitFor();
  await client.goto(`${BASE}/tuning`);
  await client.getByText(/bientôt/i).first().waitFor(); // module fermé par l'admin
  await admin.getByRole('switch', { name: 'Préparation auto' }).click();
  await admin.locator('[role=switch][aria-label="Préparation auto"][aria-checked=true]').waitFor();
  const approve = async (name) => {
    await admin.goto(`${BASE}/admin/verification`);
    await admin.getByText(name).waitFor();
    await admin.getByRole('button', { name: 'Approuver' }).first().click();
    await admin.getByText(name).waitFor({ state: 'detached' });
  };

  // Vendeur, puis commande du client
  const seller = await open();
  seller.on('dialog', (d) => d.accept());
  await login(seller, 'seller', '613000003');
  await seller.waitForURL('**/seller/profile-setup');
  await seller.getByLabel('Nom').fill('Pièces Atlas');
  await seller.getByLabel('Adresse').fill('5 rue du Garage');
  await seller.getByRole('button', { name: 'Envoyer mon inscription' }).click();
  await seller.getByText('Profil en cours de vérification').waitFor();
  await approve('Pièces Atlas');
  await seller.goto(`${BASE}/seller/products/new`);
  await seller.getByLabel('Nom du produit').fill('Plaquettes Logan');
  await seller.getByLabel('SKU').fill('PL-1');
  await seller.getByLabel('Prix (MAD)').fill('250');
  await seller.getByLabel('Stock initial').fill('4');
  await seller.getByRole('button', { name: 'Enregistrer le produit' }).click();
  await seller.getByText('Plaquettes Logan').waitFor();

  await client.goto(`${BASE}/customer/shop`);
  await client.getByRole('button', { name: 'Ajouter' }).click();
  await client.getByRole('button', { name: /Panier/ }).click();
  await client.getByRole('button', { name: 'Passer à la commande' }).click();
  await client.getByText('Retrait chez le vendeur').click();
  await client.getByRole('button', { name: /confirmer|commander/i }).last().click();
  await client.getByText('Commande créée').waitFor();
  await seller.goto(`${BASE}/seller/orders`);
  for (const step of ['Confirmer', 'Préparer', 'Expédier']) await seller.getByRole('button', { name: step, exact: true }).click();
  await seller.getByRole('link', { name: 'Détails' }).click();
  await seller.getByRole('button', { name: 'Marquer comme livrée et payée' }).click();
  await seller.getByText('Livrée', { exact: true }).waitFor();
  await seller.goto(`${BASE}/seller/wallet`);
  await seller.getByText(/Commission, commande|Commission/).first().waitFor();

  // Préparateur : prestation, devis accepté, projet terminé
  const tuner = await open();
  tuner.on('dialog', (d) => d.accept());
  await login(tuner, 'tuner', '613000004');
  await tuner.waitForURL('**/tuner/profile-setup');
  await tuner.getByLabel('Nom').fill('Atlas Racing');
  await tuner.getByLabel('Adresse').fill('9 rue du Circuit');
  await tuner.getByRole('button', { name: 'Envoyer mon inscription' }).click();
  await tuner.getByText('Profil en cours de vérification').waitFor();
  await approve('Atlas Racing');
  await tuner.goto(`${BASE}/tuner/services`);
  await tuner.getByRole('button', { name: /Ajouter un nouveau stage/ }).click();
  await tuner.locator('select').first().selectOption('1');
  await tuner.getByPlaceholder(/Ex: Stage 1/).fill('Stage 1 Atlas');
  await tuner.getByPlaceholder(/Décrivez ce que/).fill('Optimisation de base');
  await tuner.getByPlaceholder(/Ex: 2000/).fill('2000-4000 MAD');
  await tuner.locator('select').last().selectOption({ index: 1 });
  await tuner.getByRole('button', { name: 'Ajouter le stage' }).click();
  await tuner.getByText('Stage 1 Atlas').waitFor();
  await client.goto(`${BASE}/tuning`);
  await client.getByRole('button', { name: 'Demander un devis' }).click();
  await client.getByLabel('Marque').fill('Golf');
  await client.getByLabel('Modèle').fill('7');
  await client.getByLabel('Année').fill('2018');
  await client.getByLabel(/Ce que vous voulez/).fill('Une ligne plus discrète');
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await client.getByText('Golf 7 2018').waitFor();
  await tuner.goto(`${BASE}/tuner/requests`);
  await tuner.getByRole('button', { name: 'Envoyer un devis' }).click();
  await tuner.getByLabel('Titre').fill('Ligne inox complète');
  await tuner.getByLabel('Travaux prévus').fill('Pose et réglage complets');
  await tuner.getByLabel('Prix total (MAD)').fill('3500');
  await tuner.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await tuner.getByRole('button', { name: 'Proposer un rendez-vous' }).waitFor();
  await client.goto(`${BASE}/tuning`);
  await client.getByRole('tab', { name: 'Mes projets' }).click();
  await client.getByRole('button', { name: 'Accepter le devis' }).click();
  await client.getByText('En cours').waitFor();
  await tuner.goto(`${BASE}/tuner/projects`);
  await tuner.getByRole('button', { name: /Progression/ }).click();
  await tuner.getByText('25%').or(tuner.getByText(/En cours|Travaux/)).first().waitFor();

  // IFIX, pack payé par virement, puis conversation vocale avec le mécanicien
  await client.goto(`${BASE}/customer/ifix`);
  await client.getByLabel('Votre voiture').fill('Dacia Logan 2019');
  await client.getByLabel('Votre message').fill("Ma voiture ne démarre pas, j'entends un clic");
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await client.getByText(/Câble rouge/).waitFor();
  await client.getByRole('button', { name: 'Parler à un mécanicien expert' }).click();
  await client.getByRole('button', { name: 'Voir les packs' }).click();
  await client.getByRole('button', { name: 'Choisir IFIX Solo' }).click();
  await client.getByRole('button', { name: 'Virement ou espèces' }).click();
  await client.getByText('Virement au compte de la CI').waitFor();
  await admin.goto(`${BASE}/admin/packs`);
  await admin.getByRole('button', { name: 'Paiement reçu' }).click();
  await admin.getByText('Aucun paiement à confirmer').waitFor();
  await client.goto(`${BASE}/experts`);
  await client.getByLabel('Votre voiture').fill('Dacia Logan 2019');
  await client.getByLabel(/Que se passe-t-il/).fill('Toujours ce clic au démarrage');
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await client.waitForURL(/experts\/\d+/);
  await pro.goto(`${BASE}/experts`);
  await pro.getByRole('button', { name: 'Répondre' }).click();
  await pro.waitForURL(/experts\/\d+/);
  await pro.getByRole('button', { name: 'Note vocale' }).click();
  await pro.waitForTimeout(1500);
  await pro.getByRole('button', { name: "Terminer l'enregistrement" }).click();
  await client.getByRole('button', { name: 'Écouter la note vocale' }).click();
  await client.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.1); // le son est vraiment lu
  await client.getByRole('button', { name: '5 sur 5' }).click();
  await client.getByRole('button', { name: 'Terminer' }).click();
  await client.getByText('Cette conversation est terminée').waitFor();

  // Réglages : ce qui est enregistré est relu après rechargement.
  await pro.goto(`${BASE}/mechanic/profile/pricing`);
  await pro.waitForResponse((r) => r.url().includes('/me/sections/pricing'));
  await pro.locator('input[type=number]').first().fill('200');
  await pro.getByRole('button', { name: 'Sauvegarder' }).click();
  await pro.waitForURL('**/mechanic/profile');
  await pro.goto(`${BASE}/mechanic/profile/pricing`);
  await pro.waitForFunction(() => document.querySelector('input[type=number]')?.value === '200');
  await pro.goto(`${BASE}/mechanic/wallet`);
  await pro.getByRole('button', { name: 'Recharger' }).click();
  await pro.getByText('à régler').waitFor();
  await admin.goto(`${BASE}/admin/workspace`);
  await admin.getByRole('button', { name: 'Argent reçu' }).click();
  await admin.getByText('Aucune demande en attente').waitFor();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await client.goto(`${BASE}/customer/documents-manage`);
  await client.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await client.getByLabel('Expire le').fill('2099-01-15');
  await client.locator('input[type=file]').setInputFiles({ name: 'assurance.png', mimeType: 'image/png', buffer: png });
  await client.getByRole('button', { name: 'Enregistrer' }).click();
  await client.getByRole('button', { name: 'Voir', exact: true }).click();
  await client.waitForFunction(() => document.querySelector('[role=dialog] img')?.naturalWidth > 0);
  await client.goto(`${BASE}/discover`);
  await client.getByText('Dès 200 MAD').waitFor();

  await client.goto(`${BASE}/customer/profile/info`);
  await client.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value.includes('613000002')));
  await tuner.goto(`${BASE}/tuner/profile-edit`);
  await tuner.waitForResponse((r) => r.url().includes('/users/me'));
  await tuner.locator('input[type=email]').fill('atelier@example.com');
  await tuner.getByRole('button', { name: 'Sauvegarder les modifications' }).click();
  await tuner.waitForURL('**/tuner/portal');
  await tuner.goto(`${BASE}/tuner/profile-edit`);
  await tuner.waitForFunction(() => document.querySelector('input[type=email]')?.value === 'atelier@example.com');

  // Urgence, position, photo de la voiture et crédit du client
  await client.context().grantPermissions(['geolocation'], { origin: BASE });
  await client.context().setGeolocation({ latitude: 34.0331, longitude: -5.0003 });
  await client.goto(`${BASE}/customer/home`);
  await client.getByText('Mes packs').waitFor();
  await client.getByRole('button', { name: /^Urgence/ }).click();
  await client.getByText('Crevaison').first().waitFor();
  await client.goto(`${BASE}/customer/new-request`);
  await client.getByRole('button', { name: /^Urgence/ }).click();
  await client.getByRole('button', { name: /batterie/i }).first().click();
  await client.getByRole('button', { name: 'Suivant' }).click();
  await client.getByRole('button', { name: 'Ma position actuelle' }).click();
  await client.getByText('Point enregistré : 34.0331, -5.0003').waitFor();
  await client.getByPlaceholder('Votre prix').fill('150');
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await client.waitForURL('**/customer/offers');
  await client.goto(`${BASE}/customer/profile/vehicles`);
  await client.getByRole('button', { name: 'Ajouter', exact: true }).click();
  for (const [ph, v] of [['Ex: Dacia', 'Dacia'], ['Ex: Logan', 'Logan'], ['2020', '2019'], ['12345-A-1', '12345-A-6']]) await client.getByPlaceholder(ph).fill(v);
  await client.locator('input[type=file]').setInputFiles({ name: 'auto.png', mimeType: 'image/png', buffer: png });
  await client.getByRole('button', { name: 'Ajouter', exact: true }).last().click();
  await client.getByText('Plaque : 12345-A-6').waitFor();
  await client.reload();
  await client.waitForFunction(() => document.querySelector('img[alt="Photo du véhicule"]')?.naturalWidth > 0);
  await client.goto(`${BASE}/customer/wallet`);
  await client.getByRole('button', { name: "+ Ajouter de l'argent" }).click();
  await client.getByRole('button', { name: 'Recharger' }).click();
  await client.getByText('à régler').first().waitFor();
  await admin.goto(`${BASE}/admin/workspace`);
  await admin.getByRole('button', { name: 'Argent reçu' }).click();
  await admin.getByText('Aucune demande en attente').waitFor();
  await client.goto(`${BASE}/packs?choisir=ifix-plus`);
  await client.getByRole('button', { name: /Payer avec mon crédit/ }).click();
  await client.getByText('Pack IFIX Plus actif').waitFor();

  // Chaque entrée du menu des quatre profils : vraie page, sans erreur ni débordement.
  const walk = async (p, from) => {
    await p.goto(BASE + from, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Ouvrir le menu' }).click();
    const names = await p.locator('.fixed nav button').allInnerTexts();
    await p.getByRole('button', { name: 'Fermer le menu' }).last().click();
    for (const name of names) {
      await p.getByRole('button', { name: 'Ouvrir le menu' }).click();
      await p.locator('.fixed nav').getByRole('button', { name, exact: true }).click();
      await p.waitForLoadState('networkidle');
      await p.waitForTimeout(150);
      const text = await p.innerText('body');
      assert(!/Bientôt disponible|Page introuvable|NaN|undefined|Invalid Date/.test(text), `${name} : ${text.slice(0, 300)}`);
      assert.deepEqual(await p.locator('main [role=alert]').allInnerTexts(), [], name);
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `débordement horizontal : ${name}`);
    }
    return names.length;
  };
  assert.deepEqual([await walk(client, '/customer/home'), await walk(pro, '/mechanic/home'), await walk(seller, '/seller/portal'), await walk(tuner, '/tuner/portal')], [24, 22, 13, 15]);
  for (const path of ['/customer/profile', '/customer/profile/reviews', '/customer/profile/favorites']) await client.goto(BASE + path, { waitUntil: 'networkidle' });
  for (const path of ['/mechanic/profile', '/mechanic/profile/security', '/mechanic/profile/help']) await pro.goto(BASE + path, { waitUntil: 'networkidle' });
  for (const path of ['/admin/platform', '/admin/packs', '/admin/workspace']) {
    await admin.goto(BASE + path, { waitUntil: 'networkidle' });
    assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `débordement horizontal sur ${path}`);
  }

  await client.goto(`${BASE}/customer/offers`);
  const visible = await client.evaluate(() => document.cookie + JSON.stringify(localStorage));
  assert(!/eyJ/.test(visible), 'jeton de session lisible par JavaScript');
  const [cookie] = await client.context().cookies();
  assert(cookie.httpOnly && cookie.sameSite === 'Strict');
  await client.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await client.getByRole('button', { name: 'Déconnexion' }).last().click();
  await client.goto(`${BASE}/customer/offers`);
  await client.waitForURL(`${BASE}/`);

  assert.deepEqual(errors, []);
  console.log('Parcours complet réussi.');
} catch (e) {
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) {
    console.log(`--- page ${i} ${p.url()}\n${(await p.innerText('body').catch(() => '')).slice(0, 700)}`);
  }
  console.log('erreurs JS', errors);
  throw e;
} finally {
  await browser.close();
}
