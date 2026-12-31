// Parcours complet dans un navigateur, front et API réels (voir la CI, job "parcours").
// L'API tourne en DEMO_MODE pour renvoyer les codes SMS ; ADMIN_PHONE et ADMIN_PASSWORD
// désignent un administrateur existant.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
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
  await client.waitForURL('**/customer/offers');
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
