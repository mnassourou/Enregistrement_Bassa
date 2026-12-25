import { LOT, PHRASES } from './phrases.js';
import { lireTout, ecrire, effacer } from './stockage.js';
import { installerTouches } from './saisie.js';
import { creerZip } from './zip.js';

const $ = id => document.getElementById(id);
const DUREE_MAX_MS = 20000, DUREE_MIN_MS = 400, NIVEAU_MIN = 0.02;

const prises = new Map();
const corrections = new Map(); // id de la phrase -> texte bassa corrigé
let courante = -1;      // index de la phrase affichée, -1 sur l'accueil
let etat = 'repos';     // repos | demarrage | enregistre | sauvegarde
let session = null;     // enregistrement en cours
let flux = null, contexteAudio = null;
const lecteur = new Audio();
let urlLecture = null;

const estFaite = p => prises.get(p.id)?.etat === 'enregistre';
const texteBassa = p => corrections.get(p.id) ?? p.bassa;
const nbFaites = () => PHRASES.filter(estFaite).length;

function dire(zone, texte, alerte = false) {
  $(zone).textContent = texte;
  $(zone).classList.toggle('alerte', alerte);
}

/* ---------- Navigation : #1 à #40, pour que le bouton retour d'Android fonctionne ---------- */
function allerA(i) { location.hash = i < 0 ? '' : String(i + 1); }
function router() {
  annuler();
  arreterLecture();
  const n = Number(location.hash.slice(1));
  courante = Number.isInteger(n) && n >= 1 && n <= PHRASES.length ? n - 1 : -1;
  $('accueil').hidden = courante >= 0;
  $('studio').hidden = courante < 0;
  dire('msg-studio', '');
  dire('msg-accueil', '');
  if (courante < 0) { fermerMicro(); afficherAccueil(); } else afficherPhrase();
  scrollTo(0, 0);
}

/* ---------- Affichage ---------- */
function afficherAccueil() {
  const faites = nbFaites(), total = PHRASES.length;
  $('compte').textContent = faites === total
    ? `Les ${total} phrases sont enregistrées. Il reste à envoyer le fichier.`
    : `${faites} phrase${faites > 1 ? 's' : ''} enregistrée${faites > 1 ? 's' : ''} sur ${total}`;
  $('barre').value = faites / total;
  $('continuer').hidden = faites === total;
  $('continuer').textContent = prises.size ? 'Continuer' : 'Commencer';
  $('envoyer').hidden = faites === 0 && corrections.size === 0;
  $('envoyer').className = faites === total ? 'principal' : 'secondaire';

  const liste = $('liste');
  liste.replaceChildren();
  let theme, ul;
  PHRASES.forEach((p, i) => {
    if (p.theme !== theme) {
      theme = p.theme;
      const h = document.createElement('h2');
      h.textContent = theme;
      ul = document.createElement('ul');
      liste.append(h, ul);
    }
    const b = document.createElement('button');
    const texte = document.createElement('span'), statut = document.createElement('span');
    texte.textContent = p.fr;
    const bassa = document.createElement('span');
    bassa.className = 'bassa';
    bassa.lang = 'bas';
    bassa.textContent = texteBassa(p);
    texte.append(bassa);
    statut.className = 'etat';
    statut.textContent = { enregistre: 'Enregistrée', passe: 'Passée' }[prises.get(p.id)?.etat] ?? 'À faire';
    b.classList.toggle('fait', estFaite(p));
    b.append(texte, statut);
    b.onclick = () => allerA(i);
    const li = document.createElement('li');
    li.append(b);
    ul.append(li);
  });
}

function afficherPhrase() {
  const p = PHRASES[courante];
  $('position').textContent = `${courante + 1} sur ${PHRASES.length}`;
  $('theme').textContent = p.theme;
  $('francais').textContent = p.fr;
  $('contexte').textContent = p.contexte;
  $('bassa').textContent = texteBassa(p);
  montrerEdition(false);
  afficherCommandes();
}

function afficherCommandes() {
  if (courante < 0) return;
  const faite = estFaite(PHRASES[courante]), occupe = etat !== 'repos';
  const actif = etat === 'enregistre';
  $('studio').classList.toggle('enregistre', actif);
  $('corriger').style.visibility = occupe ? 'hidden' : 'visible';
  $('micro').disabled = etat === 'demarrage' || etat === 'sauvegarde';
  const texte = actif ? 'Parlez, puis touchez pour arrêter'
    : etat === 'demarrage' ? 'Attendez…'
    : faite ? 'Toucher pour refaire' : 'Toucher pour enregistrer';
  $('micro-texte').textContent = texte;
  $('micro').setAttribute('aria-label', texte);
  $('ecouter').style.visibility = faite ? 'visible' : 'hidden';
  $('ecouter').disabled = occupe;
  $('precedent').disabled = occupe || courante === 0;
  $('suivant').disabled = occupe;
  $('suivant').textContent = !faite ? 'Passer' : courante === PHRASES.length - 1 ? 'Terminer' : 'Suivante';
  $('suivant').className = faite ? 'principal' : 'secondaire';
}
/* ---------- Correction du texte bassa ---------- */
function montrerEdition(ouverte) {
  $('lecture').hidden = ouverte;
  $('edition').hidden = !ouverte;
  $('commandes').hidden = ouverte;
}
function corriger() {
  if (etat !== 'repos') return;
  arreterLecture();
  dire('msg-studio', '');
  const p = PHRASES[courante];
  $('saisie').value = texteBassa(p);
  $('retablir').hidden = !corrections.has(p.id);
  montrerEdition(true);
  $('saisie').focus();
  $('saisie').setSelectionRange($('saisie').value.length, $('saisie').value.length);
}
async function validerTexte(saisie) {
  const p = PHRASES[courante];
  const texte = saisie.normalize('NFC').replace(/\s+/g, ' ').trim();
  const avant = texteBassa(p).normalize('NFC');
  let message = '', alerte = false;
  try {
    if (!texte || texte === p.bassa.normalize('NFC')) {
      await effacer('texte:' + p.id);
      corrections.delete(p.id);
    } else if (texte !== avant) {
      await ecrire({ id: 'texte:' + p.id, texte, date: new Date().toISOString() });
      corrections.set(p.id, texte);
    }
    if (texteBassa(p).normalize('NFC') !== avant) {
      message = estFaite(p) ? "Texte modifié. Si votre enregistrement dit autre chose, refaites-le." : 'Texte modifié. Vous pouvez enregistrer.';
    }
  } catch (e) { message = messageErreur(e, "Le texte n'a pas pu être gardé. Réessayez."); alerte = true; }
  if (PHRASES[courante] !== p) return;
  if (!alerte) { $('bassa').textContent = texteBassa(p); montrerEdition(false); }
  else $('commandes').hidden = false; // le message s'affiche dans cette zone
  dire('msg-studio', message, alerte);
}

function changerEtat(e) { etat = e; afficherCommandes(); }

/* ---------- Microphone ---------- */
async function ouvrirMicro() {
  if (flux?.getAudioTracks().some(t => t.readyState === 'live')) return flux;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new DOMException('', 'NotSupportedError');
  // Pas d'annulation d'écho : elle déforme la voix, et rien n'est joué pendant la prise.
  flux = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
  });
  return flux;
}
function fermerMicro() {
  flux?.getTracks().forEach(t => t.stop());
  flux = null;
}
function messageErreur(e, defaut = "L'enregistrement a échoué. Réessayez.") {
  switch (e.name) {
    case 'NotAllowedError': return "Le micro est bloqué. Dans Chrome, touchez l'icône à gauche de l'adresse, puis Autorisations, et autorisez le micro.";
    case 'NotFoundError': return 'Aucun micro trouvé sur cet appareil.';
    case 'NotReadableError': return 'Le micro est utilisé par une autre application. Fermez-la, puis réessayez.';
    case 'QuotaExceededError': return "Le téléphone n'a plus assez de place. Libérez de l'espace, puis réessayez.";
    case 'NotSupportedError': return "Ce navigateur ne sait pas enregistrer. Ouvrez l'application dans Chrome.";
    default: return defaut;
  }
}

/* ---------- Enregistrement ---------- */
async function demarrer() {
  arreterLecture();
  dire('msg-studio', '');
  const s = session = { phrase: PHRASES[courante], texte: texteBassa(PHRASES[courante]), morceaux: [], pic: 0, abandon: false };
  changerEtat('demarrage');
  try {
    contexteAudio ??= new AudioContext();
    contexteAudio.resume();
    const f = await ouvrirMicro();
    if (s.abandon) { if (courante < 0) fermerMicro(); return; }
    const format = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
    s.rec = new MediaRecorder(f, { mimeType: format, audioBitsPerSecond: 64000 });
    s.rec.ondataavailable = e => { if (e.data.size) s.morceaux.push(e.data); };
    s.rec.onstart = () => {
      if (s.abandon) return;
      s.debut = performance.now();
      s.minuteur = setTimeout(arreter, DUREE_MAX_MS);
      changerEtat('enregistre');
      mesurer(s, f);
    };
    s.rec.onerror = () => { annuler(); dire('msg-studio', messageErreur({}), true); };
    s.rec.onstop = () => terminer(s);
    s.rec.start();
  } catch (e) {
    if (s.abandon) return;
    session = null;
    changerEtat('repos');
    dire('msg-studio', messageErreur(e), true);
  }
}

function mesurer(s, f) {
  s.source = contexteAudio.createMediaStreamSource(f);
  const analyse = contexteAudio.createAnalyser();
  analyse.fftSize = 2048;
  s.source.connect(analyse);
  const ondes = new Float32Array(analyse.fftSize), barre = $('niveau').firstElementChild;
  (function boucle() {
    if (session !== s || etat !== 'enregistre') { s.source.disconnect(); return; }
    analyse.getFloatTimeDomainData(ondes);
    let max = 0;
    for (const v of ondes) max = Math.max(max, Math.abs(v));
    s.pic = Math.max(s.pic, max);
    barre.style.transform = `scaleX(${Math.min(1, max * 2)})`;
    requestAnimationFrame(boucle);
  })();
}

function arreter() {
  if (etat !== 'enregistre') return;
  clearTimeout(session.minuteur);
  session.dureeMs = Math.round(performance.now() - session.debut);
  changerEtat('sauvegarde');
  if (session.rec.state !== 'inactive') session.rec.stop();
}

/** Abandonne la prise en cours ; une prise précédente de la même phrase est conservée. */
function annuler() {
  if (!session || etat === 'sauvegarde') return false;
  const s = session;
  s.abandon = true;
  clearTimeout(s.minuteur);
  session = null;
  if (s.rec && s.rec.state !== 'inactive') s.rec.stop();
  changerEtat('repos');
  return true;
}

async function terminer(s) {
  if (s.abandon) return;
  clearTimeout(s.minuteur);
  // Le système peut couper le micro sans passer par arreter().
  s.dureeMs ??= Math.round(performance.now() - s.debut);
  let texte = '', alerte = false;
  if (s.dureeMs < DUREE_MIN_MS || !s.morceaux.length) {
    texte = "C'était trop court. Touchez, parlez, puis touchez à nouveau.";
    alerte = true;
  } else {
    const prise = {
      id: s.phrase.id, etat: 'enregistre', texte: s.texte, dureeMs: s.dureeMs, pic: Number(s.pic.toFixed(3)),
      date: new Date().toISOString(), audio: new Blob(s.morceaux, { type: s.rec.mimeType }),
    };
    try {
      await ecrire(prise);
      prises.set(prise.id, prise);
      navigator.storage?.persist?.();
      if (s.pic < NIVEAU_MIN) {
        texte = "On n'entend presque rien. Rapprochez le téléphone et refaites.";
        alerte = true;
      } else texte = 'Enregistré.';
    } catch (e) {
      texte = messageErreur(e);
      alerte = true;
    }
  }
  if (session === s) session = null;
  changerEtat('repos');
  if (courante < 0) afficherAccueil();
  else if (PHRASES[courante] === s.phrase) dire('msg-studio', texte, alerte);
}

/* ---------- Réécoute ---------- */
function arreterLecture() {
  lecteur.pause();
  if (urlLecture) URL.revokeObjectURL(urlLecture);
  urlLecture = null;
  $('ecouter').textContent = 'Réécouter';
}
async function ecouter() {
  if (urlLecture) return arreterLecture();
  urlLecture = URL.createObjectURL(prises.get(PHRASES[courante].id).audio);
  lecteur.src = urlLecture;
  $('ecouter').textContent = 'Arrêter';
  try { await lecteur.play(); } catch (e) {
    if (e.name === 'AbortError') return;
    arreterLecture();
    dire('msg-studio', 'La lecture a échoué. Refaites cet enregistrement.', true);
  }
}

async function suivante() {
  const p = PHRASES[courante];
  if (!prises.has(p.id)) {
    const prise = { id: p.id, etat: 'passe', date: new Date().toISOString() };
    try { await ecrire(prise); prises.set(p.id, prise); }
    catch (e) { return dire('msg-studio', messageErreur(e), true); }
  }
  allerA(courante === PHRASES.length - 1 ? -1 : courante + 1);
}

/* ---------- Export ---------- */
function extension(type) {
  return type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
}
async function envoyer() {
  $('envoyer').disabled = true;
  dire('msg-accueil', 'Préparation du fichier…');
  try {
    const fichiers = [];
    const phrases = PHRASES.map(p => {
      const prise = prises.get(p.id);
      const ligne = { ...p, bassaCorrige: corrections.get(p.id) ?? null, etat: prise?.etat ?? 'a_faire' };
      if (ligne.etat === 'enregistre') {
        ligne.fichier = `audio/${p.id}.${extension(prise.audio.type)}`;
        Object.assign(ligne, { bassaEnregistre: prise.texte ?? null, type: prise.audio.type, dureeMs: prise.dureeMs, pic: prise.pic, date: prise.date });
        fichiers.push({ nom: ligne.fichier, contenu: prise.audio });
      }
      return ligne;
    });
    const maintenant = new Date();
    const index = { format: 2, lot: LOT, exporteLe: maintenant.toISOString(), phrases };
    fichiers.unshift({ nom: 'index.json', contenu: new Blob([JSON.stringify(index, null, 2)]) });
    const zip = await creerZip(fichiers, maintenant);
    const horodatage = maintenant.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const nom = `voix-bassa-${LOT}-${horodatage}.zip`;
    const url = URL.createObjectURL(zip);
    const a = Object.assign(document.createElement('a'), { href: url, download: nom });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    dire('msg-accueil', `Le fichier ${nom} est dans vos Téléchargements. Dans WhatsApp, touchez le trombone, puis Document, et choisissez-le.`);
  } catch {
    dire('msg-accueil', "Le fichier n'a pas pu être créé. Vos enregistrements sont intacts, réessayez.", true);
  } finally { $('envoyer').disabled = false; }
}

/* ---------- Branchements ---------- */
$('micro').onclick = () => etat === 'enregistre' ? arreter() : etat === 'repos' && demarrer();
$('ecouter').onclick = ecouter;
installerTouches($('saisie'), $('lettres'), $('tons'));
$('corriger').onclick = corriger;
$('abandonner').onclick = () => { montrerEdition(false); dire('msg-studio', ''); };
$('retablir').onclick = () => validerTexte('');
$('edition').onsubmit = e => { e.preventDefault(); validerTexte($('saisie').value); };
lecteur.onended = arreterLecture;
$('suivant').onclick = suivante;
$('precedent').onclick = () => allerA(courante - 1);
$('retour').onclick = () => allerA(-1);
$('envoyer').onclick = envoyer;
$('continuer').onclick = () => {
  const jamaisVue = PHRASES.findIndex(p => !prises.has(p.id));
  allerA(jamaisVue >= 0 ? jamaisVue : PHRASES.findIndex(p => !estFaite(p)));
};
addEventListener('hashchange', router);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  // La demande d'autorisation du micro peut masquer la page : on ne coupe que pendant une prise.
  if (etat === 'enregistre') { annuler(); dire('msg-studio', "L'enregistrement a été interrompu. Refaites-le.", true); }
  if (etat === 'repos') fermerMicro();
  arreterLecture();
});

let invitation = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); invitation = e; $('installer').hidden = false; });
addEventListener('appinstalled', () => { $('installer').hidden = true; });
$('installer').onclick = async () => { $('installer').hidden = true; await invitation?.prompt(); };

try {
  for (const p of await lireTout()) {
    if (p.id.startsWith('texte:')) corrections.set(p.id.slice(6), p.texte);
    else prises.set(p.id, p);
  }
}
catch { setTimeout(() => dire('msg-accueil', "Impossible d'ouvrir l'espace de stockage. Quittez la navigation privée et rechargez.", true)); }
router();
navigator.serviceWorker?.register('sw.js').catch(e => console.warn('Hors connexion indisponible', e));
