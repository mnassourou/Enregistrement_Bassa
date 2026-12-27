// Parcours complet dans Chromium avec un micro simulé (bips), puis avec un micro muet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';

const racine = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let serveur, base, pilote, dossier;

before(async () => {
  dossier = await mkdtemp(join(tmpdir(), 'voix-'));
  serveur = createServer(async (req, res) => {
    // Servi sous un sous-dossier, comme sur GitHub Pages.
    const chemin = new URL(req.url, 'http://x').pathname.replace('/voix-bassa/', '') || 'index.html';
    try {
      const corps = await readFile(join(racine, chemin));
      res.writeHead(200, { 'content-type': TYPES[extname(chemin)] ?? 'application/octet-stream' }).end(corps);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => serveur.listen(0, r));
  base = `http://localhost:${serveur.address().port}/voix-bassa/`;
  pilote = base + '#pilote-1';
});
after(() => serveur.close());

async function lancer(t, args = [], micro = '--use-fake-ui-for-media-stream') {
  const nav = await chromium.launch({ args: ['--use-fake-device-for-media-stream', micro, ...args] });
  t.after(() => nav.close());
  const ctx = await nav.newContext({ viewport: { width: 360, height: 640 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.erreurs = [];
  page.on('pageerror', e => page.erreurs.push(String(e)));
  await page.goto(pilote);
  return { ctx, page };
}
async function enregistrer(page, ms = 1500) {
  await page.click('#micro');
  await page.waitForSelector('#studio.enregistre');
  await page.waitForTimeout(ms);
  await page.click('#micro');
  await page.waitForSelector('#studio:not(.enregistre) #micro:not([disabled])');
}
const attendre = (page, texte) => page.waitForFunction(t => document.querySelector('#position').textContent === t, texte);
const message = page => page.textContent('#msg-studio');

test('enregistrer, réécouter, refaire, passer, reprendre hors connexion, exporter', async t => {
  const { ctx, page } = await lancer(t);
  const photo = async n => { if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, n + '.png') }); };
  await photo('1-accueil');
  await page.click('#continuer');
  await photo('2-phrase');

  await page.click('#micro');
  await page.waitForSelector('#studio.enregistre');
  await page.waitForTimeout(1200);
  await photo('3-enregistre');
  await page.click('#micro');
  await page.waitForFunction(() => document.querySelector('#msg-studio').textContent === 'Enregistré.');
  await photo('4-termine');

  await page.click('#ecouter');
  assert.equal(await page.textContent('#ecouter'), 'Arrêter');
  await page.waitForFunction(() => document.querySelector('#ecouter').textContent === 'Réécouter');

  await enregistrer(page, 100);
  assert.match(await message(page), /trop court/);
  assert.equal(await page.textContent('#suivant'), 'Suivante', 'la première prise est conservée');

  await page.click('#suivant');
  await attendre(page, '2 sur 40');
  await page.click('#suivant'); // phrase 2 passée
  await attendre(page, '3 sur 40');
  await enregistrer(page);

  // Retour Android en pleine prise : la prise est abandonnée sans bloquer l'application.
  await page.click('#suivant');
  await attendre(page, '4 sur 40');
  await page.click('#micro');
  await page.waitForSelector('#studio.enregistre');
  await page.goBack();
  await attendre(page, '3 sur 40');
  assert.equal(await page.isEnabled('#suivant'), true);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await new Promise(r => { serveur.closeAllConnections(); r(); });
  await page.goto(pilote);
  await page.reload();
  assert.match(await page.textContent('#compte'), /^2 phrases enregistrées sur 40/);
  await photo('5-liste');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#envoyer')]);
  const zip = join(dossier, 'e.zip');
  await dl.saveAs(zip);
  await photo('6-export');
  execFileSync('unzip', ['-tq', zip]);
  execFileSync('unzip', ['-q', zip, '-d', join(dossier, 'e')]);
  const index = JSON.parse(await readFile(join(dossier, 'e/index.json'), 'utf8'));
  assert.equal(index.phrases.length, 40);
  assert.deepEqual(index.phrases.slice(0, 4).map(p => p.etat), ['enregistre', 'passe', 'enregistre', 'a_faire']);
  for (const p of index.phrases.filter(p => p.fichier)) {
    const audio = await readFile(join(dossier, 'e', p.fichier));
    assert.equal(audio.readUInt32BE(0), 0x1a45dfa3, 'en-tête WebM');
    assert.ok(audio.length > 2000 && p.pic > 0.02);
  }
  if (process.env.CAPTURES) execFileSync('cp', ['-r', join(dossier, 'e'), process.env.CAPTURES]);
  assert.deepEqual(page.erreurs, []);
});

test('un micro muet déclenche un avertissement', async t => {
  const wav = Buffer.alloc(44 + 96000);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 96000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(96000, 40);
  const f = join(dossier, 'muet.wav');
  await writeFile(f, wav);
  const { page } = await lancer(t, [`--use-file-for-fake-audio-capture=${f}`]);
  await page.click('#continuer');
  await enregistrer(page);
  assert.match(await message(page), /presque rien/);
});

test('un micro refusé affiche la marche à suivre', async t => {
  const { page } = await lancer(t, [], '--use-fake-ui-for-media-stream=deny');
  await page.click('#continuer');
  await page.click('#micro');
  await page.waitForFunction(() => /micro est bloqué/.test(document.querySelector('#msg-studio').textContent));
  assert.equal(await page.isEnabled('#micro'), true);
});

test('corriger le texte bassa, le retrouver après rechargement et dans l\'export', async t => {
  const { page } = await lancer(t);
  const photo = async n => { if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, n + '.png') }); };
  await page.click('#continuer');
  await attendre(page, '1 sur 40');
  assert.equal((await page.textContent('#bassa')).normalize('NFC'), 'Kɛ́kɛ̀là lám!'.normalize('NFC'));
  await enregistrer(page);
  await photo('7-bassa');

  // Annuler ne change rien.
  await page.click('#corriger');
  await page.fill('#saisie', 'xxx');
  await page.click('#abandonner');
  assert.equal((await page.textContent('#bassa')).normalize('NFC'), 'Kɛ́kɛ̀là lám!'.normalize('NFC'));

  // Lettres et tons au clavier de l'application ; un second ton remplace le premier.
  await page.click('#corriger');
  await page.fill('#saisie', '');
  await page.click('#lettres button:nth-child(1)');
  await page.keyboard.type('a');
  await page.click('#tons [aria-label="Ton haut"]');
  await page.click('#tons [aria-label="Ton bas"]');
  await page.click('#lettres button:nth-child(2)');
  await page.click('#tons [aria-label="Ton descendant"]');
  await photo('8-edition');
  assert.equal((await page.inputValue('#saisie')).normalize('NFC'), 'Ɓàɛ̂'.normalize('NFC'));
  await page.click('#edition [type=submit]');
  await page.waitForFunction(() => /refaites-le/.test(document.querySelector('#msg-studio').textContent));
  await photo('9-corrige');
  await enregistrer(page);

  await page.click('#suivant');
  await attendre(page, '2 sur 40');
  await page.click('#corriger');
  await page.fill('#saisie', 'autre');
  await page.click('#edition [type=submit]');
  await page.waitForSelector('#lecture:not([hidden])');
  await page.click('#corriger');
  await page.click('#retablir');
  await page.waitForSelector('#lecture:not([hidden])');
  assert.equal((await page.textContent('#bassa')).normalize('NFC'), 'Mɛ̀ ǹyégà à!'.normalize('NFC'));

  await page.goto(pilote);
  await page.reload();
  assert.ok((await page.textContent('#liste li')).includes('Ɓàɛ̂'.normalize('NFC')));
  await photo('10-liste');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#envoyer')]);
  const zip = join(dossier, 'c.zip');
  await dl.saveAs(zip);
  const index = JSON.parse(execFileSync('unzip', ['-p', zip, 'index.json'], { encoding: 'utf8' }));
  const [p1, p2] = index.phrases;
  assert.equal(p1.bassa.normalize('NFC'), 'Kɛ́kɛ̀là lám!'.normalize('NFC'));
  assert.equal(p1.bassaCorrige, 'Ɓàɛ̂'.normalize('NFC'));
  assert.equal(p1.bassaEnregistre, p1.bassaCorrige);
  assert.equal(p2.bassaCorrige, null);
  assert.deepEqual(page.erreurs, []);
});

test('mise à jour : prises du pilote gardées, « Un homme » à refaire, un fichier par thème', async t => {
  const { page } = await lancer(t);
  const photo = async n => { if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, n + '.png') }); };
  // Données telles que la version 2 les a laissées sur le téléphone : 40 prises du 25 décembre.
  await page.evaluate(async () => {
    const { LOTS } = await import('./phrases.js');
    const db = await new Promise(ok => { const r = indexedDB.open('voix-bassa', 1); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('prises', 'readwrite'), s = tx.objectStore('prises');
    for (const p of LOTS[0].phrases) s.put({ id: p.id, etat: 'enregistre', texte: p.bassa, dureeMs: 1000, pic: 0.5, date: '2026-12-25T21:00:00.000Z', audio: new Blob(['ancien'], { type: 'audio/webm;codecs=opus' }) });
    s.put({ id: 'texte:p001', texte: 'Ngan', date: '2026-12-25T21:00:00.000Z' });
    await new Promise(ok => { tx.oncomplete = ok; });
  });
  await page.goto(base);
  await page.reload();
  assert.equal(await page.textContent('#total'), '39 phrases enregistrées sur 486');
  await photo('11-themes');
  await page.click('#lots li:nth-child(1) button');
  await page.waitForSelector('#lot:not([hidden])');
  assert.equal(await page.locator('#liste .etat', { hasText: 'À refaire' }).count(), 1);
  assert.match(await page.textContent('#liste'), /Ngan/);
  await page.click('#continuer');
  await page.waitForSelector('#studio:not([hidden])');
  assert.equal(await page.textContent('#francais'), 'Un homme');
  await photo('12-refaire');
  await enregistrer(page);
  await page.click('#retour');
  await page.waitForSelector('#lot:not([hidden])');
  assert.match(await page.textContent('#compte'), /Il reste à envoyer/);
  const exporter = async nom => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#envoyer')]);
    await dl.saveAs(join(dossier, nom));
    return [dl.suggestedFilename(), JSON.parse(execFileSync('unzip', ['-p', join(dossier, nom), 'index.json'], { encoding: 'utf8' }))];
  };
  const [, un] = await exporter('u.zip');
  assert.ok(un.phrases.every(p => p.etat === 'enregistre' && !('refaireAvant' in p)));
  assert.equal(un.phrases.find(p => p.id === 'p001').bassaCorrige, 'Ngan');
  await page.waitForFunction(() => /a été préparé/.test(document.querySelector('#compte').textContent));
  await page.click('#retour-themes');
  await page.waitForSelector('#accueil:not([hidden])');
  assert.equal(await page.textContent('#lots li:nth-child(1) .etat'), 'Fichier préparé');

  await page.click('#lots li:nth-child(3) button');
  await page.click('#continuer');
  await attendre(page, '1 sur 40');
  await enregistrer(page);
  await page.click('#retour');
  await page.waitForSelector('#lot:not([hidden])');
  await photo('13-theme');
  const [nom, deux] = await exporter('d.zip');
  assert.match(nom, /^voix-bassa-corps-/);
  assert.equal(deux.lot, 'corps');
  assert.equal(deux.phrases[0].etat, 'enregistre');
  assert.deepEqual(page.erreurs, []);
});

test('les identifiants sont uniques et acceptés par l\'import', async () => {
  const { LOTS } = await import('../phrases.js');
  const ids = LOTS.flatMap(l => l.phrases.map(p => p.id));
  assert.equal(new Set(ids).size, 486);
  assert.ok(ids.every(i => /^p\d{3,}$/.test(i)));
});

test('conjugaison : la mention « à vérifier » suit les phrases construites, jusque dans l\'export', async t => {
  const { page } = await lancer(t);
  assert.equal(await page.isVisible('#a-verifier'), false);
  await page.goto(base + '#pilote-1/1');
  await page.waitForSelector('#studio:not([hidden])');
  assert.equal(await page.isVisible('#a-verifier'), false, 'pas de mention sur une phrase du fichier source');
  // Prises faites dans les anciens thèmes, avant un premier export du thème de conjugaison.
  await page.evaluate(async () => {
    const db = await new Promise(ok => { const r = indexedDB.open('voix-bassa', 1); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('prises', 'readwrite'), s = tx.objectStore('prises');
    for (const id of ['p154', 'p155']) s.put({ id, etat: 'enregistre', texte: 'x', dureeMs: 1000, pic: 0.5, date: '2026-12-27T10:00:00.000Z', audio: new Blob(['ancien'], { type: 'audio/webm;codecs=opus' }) });
    s.put({ id: 'export:conjugaison-1', date: '2026-12-27T15:30:22.135Z' });
    await new Promise(ok => { tx.oncomplete = ok; });
  });
  await page.goto(base + '#conjugaison-1');
  await page.reload();
  await page.waitForSelector('#lot:not([hidden])');
  if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, '14-conjugaison.png'), fullPage: true });
  await page.click('#continuer');
  await attendre(page, '3 sur 35'); // les deux premières ont été enregistrées dans un autre thème
  assert.equal(await page.isVisible('#a-verifier'), true);
  await enregistrer(page);
  await page.goto(base + '#conjugaison-1/19');
  await attendre(page, '19 sur 35');
  assert.equal(await page.isVisible('#a-verifier'), true);
  if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, '15-a-verifier.png') });
  // Le bouton du bas doit rester accessible sur un petit téléphone, au besoin en faisant défiler.
  await page.locator('#suivant').scrollIntoViewIfNeeded();
  assert.equal(await page.isVisible('#suivant'), true);
  await page.goto(base + '#conjugaison-1');
  await page.waitForSelector('#lot:not([hidden])');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#envoyer')]);
  await dl.saveAs(join(dossier, 'j.zip'));
  const index = JSON.parse(execFileSync('unzip', ['-p', join(dossier, 'j.zip'), 'index.json'], { encoding: 'utf8' }));
  assert.equal(index.lot, 'conjugaison-1');
  assert.deepEqual(index.phrases.slice(0, 3).map(p => p.fichier), ['audio/p154.webm', 'audio/p155.webm', 'audio/p2014.webm']);
  assert.equal(index.phrases.filter(p => p.aVerifier).length, 26);
  assert.ok(index.phrases.every(p => !('deplaceeLe' in p)));
  assert.deepEqual(page.erreurs, []);
});

test('une phrase déplacée, déjà enregistrée, reste à envoyer après un ancien export', async t => {
  const { page } = await lancer(t);
  await page.evaluate(async () => {
    const { LOTS } = await import('./phrases.js');
    const db = await new Promise(ok => { const r = indexedDB.open('voix-bassa', 1); r.onsuccess = () => ok(r.result); });
    const tx = db.transaction('prises', 'readwrite'), s = tx.objectStore('prises');
    for (const p of LOTS.find(l => l.id === 'conjugaison-1').phrases) s.put({ id: p.id, etat: 'enregistre', texte: p.bassa, dureeMs: 1000, pic: 0.5, date: '2026-12-27T10:00:00.000Z', audio: new Blob(['ancien'], { type: 'audio/webm;codecs=opus' }) });
    s.put({ id: 'export:conjugaison-1', date: '2026-12-27T15:30:22.135Z' });
    await new Promise(ok => { tx.oncomplete = ok; });
  });
  await page.goto(base);
  await page.reload();
  assert.equal(await page.textContent('#lots li:nth-child(2) .etat'), 'À envoyer');
});

test('modifier le français, ajouter une phrase dans un thème et depuis l\'accueil, supprimer', async t => {
  const { page } = await lancer(t);
  const photo = async n => { if (process.env.CAPTURES) await page.screenshot({ path: join(process.env.CAPTURES, n + '.png') }); };
  await page.goto(base + '#pilote-1/4');
  await attendre(page, '4 sur 40');
  await page.click('#corriger');
  await photo('20-modifier');
  assert.equal(await page.isVisible('#supprimer'), false, 'une phrase de départ ne se supprime pas');
  await page.fill('#saisie-fr', 'Je vais bien');
  await page.click('#edition [type=submit]');
  await page.waitForFunction(() => document.querySelector('#francais').textContent === 'Je vais bien');
  assert.equal(await message(page), 'Français modifié.');

  await page.goto(base + '#pilote-1');
  await page.click('#ajouter');
  await page.waitForSelector('#ajout:not([hidden])');
  await photo('21-ajouter');
  await page.fill('#ajout-fr', 'Bonsoir');
  await page.click('#ajout-lettres button:nth-child(1)');
  await page.click('#form-ajout [type=submit]');
  await attendre(page, '41 sur 41');
  assert.equal(await page.textContent('#bassa'), 'Ɓ');
  await enregistrer(page);
  await page.click('#corriger');
  await page.fill('#saisie', 'essai');
  await page.click('#edition [type=submit]');
  await page.waitForFunction(() => document.querySelector('#bassa').textContent === 'essai');

  // Depuis l'accueil, sans texte bassa ; tout se retrouve après rechargement.
  await page.goto(base + '#');
  await page.click('#ajouter-accueil');
  await page.fill('#ajout-fr', 'Un mot');
  await page.click('#form-ajout [type=submit]');
  await attendre(page, '1 sur 1');
  assert.equal(await page.textContent('#bassa'), 'Texte bassa à écrire');
  await page.reload();
  await attendre(page, '1 sur 1');
  await page.click('#corriger');
  await page.click('#supprimer');
  await page.click('#supprimer');
  await page.waitForSelector('#lot:not([hidden])');
  assert.match(await page.textContent('#compte'), /Ajoutez ici/);
  await photo('22-vide');

  await page.goto(base + '#pilote-1');
  await page.reload();
  assert.match(await page.textContent('#liste'), /Je vais bien/);
  await photo('23-liste');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#envoyer')]);
  await dl.saveAs(join(dossier, 'k.zip'));
  const { phrases } = JSON.parse(execFileSync('unzip', ['-p', join(dossier, 'k.zip'), 'index.json'], { encoding: 'utf8' }));
  assert.deepEqual([phrases[3].fr, phrases[3].frCorrige, phrases[3].bassaCorrige, phrases[3].ajout], ['Ça va bien', 'Je vais bien', null, false]);
  const p = phrases.at(-1);
  assert.deepEqual([p.fr, p.bassa, p.ajout, p.etat], ['Bonsoir', 'essai', true, 'enregistre']);
  assert.match(p.id, /^p\d{3,}$/);
  await page.setViewportSize({ width: 320, height: 568 });
  for (const r of ['#', '#pilote-1/ajouter', '#pilote-1/41']) {
    await page.goto(base + r);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), r);
  }
  assert.deepEqual(page.erreurs, []);
});
