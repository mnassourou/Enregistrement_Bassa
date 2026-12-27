import { LOTS } from './phrases.js';
import { lireTout, ecrire, effacer } from './stockage.js';
import { installerTouches } from './saisie.js';
import { creerZip } from './zip.js';

const $ = id => document.getElementById(id);
const DUREE_MAX_MS = 20000, DUREE_MIN_MS = 400, NIVEAU_MIN = 0.02;

const prises = new Map();
const corrections = new Map(); // id de la phrase -> { texte bassa corrigé, date }
const francais = new Map();    // id de la phrase -> { texte français corrigé, date }
const exports = new Map();     // id du lot -> date du dernier fichier préparé
let lot = null;         // lot affiché, null sur l'accueil
let ajoutOuvert = false; // écran d'ajout affiché
let courante = -1;      // index de la phrase affichée dans le lot, -1 hors du studio
let etat = 'repos';     // repos | demarrage | enregistre | sauvegarde
let session = null;     // enregistrement en cours
let flux = null, contexteAudio = null;
const lecteur = new Audio();
let urlLecture = null;

/** Prise plus ancienne que la date à laquelle on a demandé de la refaire. */
const estPerimee = p => !!p.refaireAvant && prises.get(p.id)?.etat === 'enregistre' && prises.get(p.id).date < p.refaireAvant;
const estFaite = p => prises.get(p.id)?.etat === 'enregistre' && !estPerimee(p);
const texteBassa = p => corrections.get(p.id)?.texte ?? p.bassa;
const texteFrancais = p => francais.get(p.id)?.texte ?? p.fr;
const SANS_TEXTE = 'Texte bassa à écrire';
const nbFaites = l => l.phrases.filter(estFaite).length;
const phrase = () => lot?.phrases[courante];

function dire(zone, texte, alerte = false) {
  $(zone).textContent = texte;
  $(zone).classList.toggle('alerte', alerte);
}

/* ---------- Navigation : #lot, #lot/3, pour que le bouton retour d'Android fonctionne ---------- */
const adresse = (l, i = -1) => l ? (i < 0 ? l.id : `${l.id}/${i + 1}`) : '';
function allerA(l, i) { location.hash = adresse(l, i); }
function router() {
  annuler();
  arreterLecture();
  const [idLot, numero] = location.hash.slice(1).split('/');
  lot = LOTS.find(l => l.id === idLot) ?? null;
  const n = Number(numero);
  ajoutOuvert = !!lot && numero === 'ajouter';
  courante = lot && Number.isInteger(n) && n >= 1 && n <= lot.phrases.length ? n - 1 : -1;
  for (const zone of ['msg-studio', 'msg-lot', 'msg-accueil']) dire(zone, '');
  if (courante < 0) fermerMicro();
  afficher();
  scrollTo(0, 0);
}

/* ---------- Affichage ---------- */
function afficher() {
  $('accueil').hidden = !!lot;
  $('ajout').hidden = !ajoutOuvert;
  $('lot').hidden = !lot || courante >= 0 || ajoutOuvert;
  $('studio').hidden = courante < 0;
  if (!lot) afficherAccueil();
  else if (ajoutOuvert) afficherAjout();
  else if (courante < 0) afficherLot();
  else afficherPhrase();
}

function ligne(fr, detail, etatTexte, fait, action) {
  const li = document.createElement('li'), b = document.createElement('button');
  const texte = document.createElement('span'), statut = document.createElement('span');
  texte.textContent = fr;
  if (detail) texte.append(detail);
  statut.className = 'etat';
  statut.textContent = etatTexte;
  b.classList.toggle('fait', fait);
  b.append(texte, statut);
  b.onclick = action;
  li.append(b);
  return li;
}

/** Vrai si une prise ou une correction du lot est plus récente que son dernier export. */
function resteAEnvoyer(l) {
  const envoi = exports.get(l.id) ?? '';
  return l.phrases.some(p => (estFaite(p) && (prises.get(p.id).date > envoi || p.deplaceeLe > envoi)) 
    || [corrections.get(p.id), francais.get(p.id), p.ajout].some(x => (x?.date ?? '') > envoi));
}
function etatLot(l) {
  const faites = nbFaites(l), total = l.phrases.length;
  if (!total) return 'Vide';
  if (!faites) return `${total} phrase${total > 1 ? 's' : ''}`;
  if (faites < total) return `${faites} sur ${total}`;
  return resteAEnvoyer(l) ? 'À envoyer' : 'Fichier préparé';
}

function afficherAccueil() {
  const faites = LOTS.reduce((n, l) => n + nbFaites(l), 0), total = LOTS.reduce((n, l) => n + l.phrases.length, 0);
  $('total').textContent = `${accorder(faites)} sur ${total}`;
  $('lots').replaceChildren(...LOTS.map(l =>
    ligne(l.titre, null, etatLot(l), l.phrases.length > 0 && nbFaites(l) === l.phrases.length, () => allerA(l))));
}
const accorder = n => `${n} phrase${n > 1 ? 's' : ''} enregistrée${n > 1 ? 's' : ''}`;

function afficherLot() {
  const faites = nbFaites(lot), total = lot.phrases.length, corrige = lot.phrases.some(p => corrections.has(p.id) || francais.has(p.id) || p.ajout);
  $('titre-lot').textContent = lot.titre;
  $('compte').textContent = !total ? 'Ajoutez ici les mots et les phrases de votre choix.' : faites < total ? `${accorder(faites)} sur ${total}`
    : (total > 1 ? `Les ${total} phrases sont enregistrées.` : 'La phrase est enregistrée.') + (resteAEnvoyer(lot) ? ' Il reste à envoyer le fichier.' : ' Le fichier a été préparé.');
  $('barre').hidden = !total;
  $('barre').value = total ? faites / total : 0;
  $('continuer').hidden = faites === total;
  $('continuer').textContent = lot.phrases.some(p => prises.has(p.id)) ? 'Continuer' : 'Commencer';
  $('envoyer').hidden = !faites && !corrige;
  $('envoyer').className = total && faites === total ? 'principal' : 'secondaire';

  const liste = $('liste');
  liste.replaceChildren();
  let theme = lot.titre, ul = null;
  lot.phrases.forEach((p, i) => {
    if (p.theme !== theme || !ul) {
      if (p.theme !== theme) {
        const h = document.createElement('h2');
        h.textContent = theme = p.theme;
        liste.append(h);
      }
      ul = document.createElement('ul');
      liste.append(ul);
    }
    const bassa = document.createElement('span');
    bassa.className = 'bassa';
    bassa.lang = 'bas';
    bassa.textContent = texteBassa(p) || SANS_TEXTE;
    const etatTexte = estPerimee(p) ? 'À refaire' : { enregistre: 'Enregistrée', passe: 'Passée' }[prises.get(p.id)?.etat] ?? 'À faire';
    ul.append(ligne(texteFrancais(p), bassa, etatTexte, estFaite(p), () => allerA(lot, i)));
  });
}

function afficherPhrase() {
  const p = phrase();
  $('position').textContent = `${courante + 1} sur ${lot.phrases.length}`;
  $('theme').textContent = p.theme;
  $('francais').textContent = texteFrancais(p);
  $('contexte').textContent = p.contexte;
  montrerBassa(p);
  $('a-verifier').hidden = !p.aVerifier;
  montrerEdition(false);
  afficherCommandes();
}

function afficherCommandes() {
  if (courante < 0) return;
  const faite = estFaite(phrase()), occupe = etat !== 'repos';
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
  $('suivant').textContent = !faite ? 'Passer' : courante === lot.phrases.length - 1 ? 'Terminer' : 'Suivante';
  $('suivant').className = faite ? 'principal' : 'secondaire';
}
function montrerBassa(p) {
  $('bassa').textContent = texteBassa(p) || SANS_TEXTE;
  $('bassa').classList.toggle('vide', !texteBassa(p));
}
/* ---------- Correction des textes ---------- */
const propre = t => t.normalize('NFC').replace(/\s+/g, ' ').trim();
function montrerEdition(ouverte) {
  $('lecture').hidden = ouverte;
  $('edition').hidden = !ouverte;
  $('commandes').hidden = ouverte;
}
function corriger() {
  if (etat !== 'repos') return;
  arreterLecture();
  dire('msg-studio', '');
  const p = phrase();
  $('saisie').value = texteBassa(p);
  $('saisie-fr').value = texteFrancais(p);
  $('retablir').hidden = !corrections.has(p.id) && !francais.has(p.id);
  $('supprimer').hidden = !p.ajout;
  $('supprimer').textContent = 'Supprimer cet ajout';
  montrerEdition(true);
  $('saisie').focus();
  $('saisie').setSelectionRange($('saisie').value.length, $('saisie').value.length);
}
/** Garde un texte corrigé ; vide ou identique à l'original, la correction est retirée. */
async function garderTexte(table, prefixe, p, texte, origine) {
  if (!texte || texte === propre(origine)) {
    await effacer(prefixe + p.id);
    table.delete(p.id);
  } else if (texte !== table.get(p.id)?.texte) {
    const correction = { id: prefixe + p.id, texte, date: new Date().toISOString() };
    await ecrire(correction);
    table.set(p.id, correction);
  }
}
async function validerTexte(saisie, saisieFr) {
  const p = phrase(), texte = propre(saisie), fr = propre(saisieFr);
  const avant = propre(texteBassa(p)), avantFr = propre(texteFrancais(p));
  let message = '', alerte = false;
  try {
    if (p.ajout) {
      // Un ajout n'a pas d'original à garder : on le modifie directement.
      const ajout = { ...p.ajout, fr: fr || avantFr, bassa: texte, date: new Date().toISOString() };
      if (ajout.fr !== avantFr || texte !== avant) {
        await ecrire(ajout);
        Object.assign(p, { fr: ajout.fr, bassa: ajout.bassa, ajout });
      }
    } else {
      await garderTexte(corrections, 'texte:', p, texte, p.bassa);
      await garderTexte(francais, 'fr:', p, fr, p.fr);
    }
    if (propre(texteBassa(p)) !== avant) {
      message = estFaite(p) ? "Texte modifié. Si votre enregistrement dit autre chose, refaites-le." : 'Texte modifié. Vous pouvez enregistrer.';
    } else if (propre(texteFrancais(p)) !== avantFr) message = 'Français modifié.';
  } catch (e) { message = messageErreur(e, "Le texte n'a pas pu être gardé. Réessayez."); alerte = true; }
  if (phrase() !== p) return;
  if (!alerte) { montrerBassa(p); $('francais').textContent = texteFrancais(p); montrerEdition(false); }
  else $('commandes').hidden = false; // le message s'affiche dans cette zone
  dire('msg-studio', message, alerte);
}

/* ---------- Mots et phrases ajoutés ---------- */
const placer = a => LOTS.find(l => l.id === a.lot)?.phrases.push(
  { id: a.id.slice(6), theme: 'Mes ajouts', fr: a.fr, contexte: '', bassa: a.bassa, ajout: a });
function afficherAjout() {
  $('form-ajout').reset();
  $('ajout-lot').textContent = lot.id === 'ajouts' ? '' : `Dans le thème « ${lot.titre} »`;
  dire('msg-ajout', '');
}
async function ajouter() {
  const l = lot, fr = propre($('ajout-fr').value), bouton = $('form-ajout').querySelector('[type=submit]');
  if (!fr) { $('ajout-fr').value = ''; $('ajout-fr').reportValidity(); return; }
  // Identifiant de la même forme que les autres, unique d'un téléphone à l'autre.
  const a = { id: `ajout:p9${Date.now()}`, lot: l.id, fr, bassa: propre($('ajout-bassa').value), date: new Date().toISOString() };
  bouton.disabled = true;
  try {
    await ecrire(a);
    navigator.storage?.persist?.();
    placer(a);
    // L'écran d'ajout est remplacé dans l'historique : « Retour » n'y ramène pas.
    if (ajoutOuvert && lot === l) location.replace('#' + adresse(l, l.phrases.length - 1));
  } catch (e) { dire('msg-ajout', messageErreur(e, "L'ajout n'a pas pu être gardé. Réessayez."), true); }
  finally { bouton.disabled = false; }
}
async function supprimer() {
  const p = phrase(), l = lot;
  if ($('supprimer').textContent !== 'Toucher encore pour supprimer') { $('supprimer').textContent = 'Toucher encore pour supprimer'; return; }
  try {
    await effacer('ajout:' + p.id);
    await effacer(p.id);
    prises.delete(p.id);
    l.phrases.splice(l.phrases.indexOf(p), 1);
    location.replace('#' + adresse(l));
  } catch (e) { $('commandes').hidden = false; dire('msg-studio', messageErreur(e, "L'ajout n'a pas pu être supprimé. Réessayez."), true); }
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
  const s = session = { phrase: phrase(), texte: texteBassa(phrase()), morceaux: [], pic: 0, abandon: false };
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
  if (courante < 0) afficher();
  else if (phrase() === s.phrase) dire('msg-studio', texte, alerte);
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
  urlLecture = URL.createObjectURL(prises.get(phrase().id).audio);
  lecteur.src = urlLecture;
  $('ecouter').textContent = 'Arrêter';
  try { await lecteur.play(); } catch (e) {
    if (e.name === 'AbortError') return;
    arreterLecture();
    dire('msg-studio', 'La lecture a échoué. Refaites cet enregistrement.', true);
  }
}

async function suivante() {
  const p = phrase();
  if (!prises.has(p.id)) {
    const prise = { id: p.id, etat: 'passe', date: new Date().toISOString() };
    try { await ecrire(prise); prises.set(p.id, prise); }
    catch (e) { return dire('msg-studio', messageErreur(e), true); }
  }
  allerA(lot, courante === lot.phrases.length - 1 ? -1 : courante + 1);
}

/* ---------- Export ---------- */
function extension(type) {
  return type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
}
async function envoyer() {
  const l = lot;
  $('envoyer').disabled = true;
  dire('msg-lot', 'Préparation du fichier…');
  try {
    const fichiers = [];
    const phrases = l.phrases.map(({ refaireAvant, deplaceeLe, ajout, ...p }) => {
      const prise = estPerimee({ ...p, refaireAvant }) ? undefined : prises.get(p.id);
      const ligne = { ...p, ajout: !!ajout, frCorrige: francais.get(p.id)?.texte ?? null, bassaCorrige: corrections.get(p.id)?.texte ?? null, etat: prise?.etat ?? 'a_faire' };
      if (ligne.etat === 'enregistre') {
        ligne.fichier = `audio/${p.id}.${extension(prise.audio.type)}`;
        Object.assign(ligne, { bassaEnregistre: prise.texte ?? null, type: prise.audio.type, dureeMs: prise.dureeMs, pic: prise.pic, date: prise.date });
        fichiers.push({ nom: ligne.fichier, contenu: prise.audio });
      }
      return ligne;
    });
    const maintenant = new Date();
    const index = { format: 2, lot: l.id, exporteLe: maintenant.toISOString(), phrases };
    fichiers.unshift({ nom: 'index.json', contenu: new Blob([JSON.stringify(index, null, 2)]) });
    const zip = await creerZip(fichiers, maintenant);
    const horodatage = maintenant.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const nom = `voix-bassa-${l.id}-${horodatage}.zip`;
    const url = URL.createObjectURL(zip);
    const a = Object.assign(document.createElement('a'), { href: url, download: nom });
    a.click();
    const envoi = { id: 'export:' + l.id, date: maintenant.toISOString() };
    await ecrire(envoi).then(() => exports.set(l.id, envoi.date), () => {}); // simple repère : son échec ne gêne pas l'envoi
    if (lot === l && courante < 0) afficherLot();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    dire('msg-lot', `Le fichier ${nom} est dans vos Téléchargements. Dans WhatsApp, touchez le trombone, puis Document, et choisissez-le.`);
  } catch {
    dire('msg-lot', "Le fichier n'a pas pu être créé. Vos enregistrements sont intacts, réessayez.", true);
  } finally { $('envoyer').disabled = false; }
}

/* ---------- Branchements ---------- */
$('micro').onclick = () => etat === 'enregistre' ? arreter() : etat === 'repos' && demarrer();
$('ecouter').onclick = ecouter;
installerTouches($('saisie'), $('lettres'), $('tons'));
$('corriger').onclick = corriger;
$('abandonner').onclick = () => { montrerEdition(false); dire('msg-studio', ''); };
$('retablir').onclick = () => validerTexte('', '');
$('supprimer').onclick = supprimer;
$('edition').onsubmit = e => { e.preventDefault(); validerTexte($('saisie').value, $('saisie-fr').value); };
installerTouches($('ajout-bassa'), $('ajout-lettres'), $('ajout-tons'));
$('form-ajout').onsubmit = e => { e.preventDefault(); ajouter(); };
$('ajouter').onclick = () => { location.hash = lot.id + '/ajouter'; };
$('ajouter-accueil').onclick = () => { location.hash = 'ajouts/ajouter'; };
$('retour-ajout').onclick = () => allerA(lot);
lecteur.onended = arreterLecture;
$('suivant').onclick = suivante;
$('precedent').onclick = () => allerA(lot, courante - 1);
$('retour').onclick = () => allerA(lot);
$('retour-themes').onclick = () => allerA(null);
$('envoyer').onclick = envoyer;
$('continuer').onclick = () => {
  const jamaisVue = lot.phrases.findIndex(p => !prises.has(p.id));
  allerA(lot, jamaisVue >= 0 ? jamaisVue : lot.phrases.findIndex(p => !estFaite(p)));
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
    if (p.id.startsWith('texte:')) corrections.set(p.id.slice(6), p);
    else if (p.id.startsWith('fr:')) francais.set(p.id.slice(3), p);
    else if (p.id.startsWith('ajout:')) placer(p);
    else if (p.id.startsWith('export:')) exports.set(p.id.slice(7), p.date);
    else prises.set(p.id, p);
  }
}
catch { setTimeout(() => dire('msg-accueil', "Impossible d'ouvrir l'espace de stockage. Quittez la navigation privée et rechargez.", true)); }
router();
navigator.serviceWorker?.register('sw.js').catch(e => console.warn('Hors connexion indisponible', e));
