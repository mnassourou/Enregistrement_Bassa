// Enregistrements conservés dans IndexedDB. Clé : id de la phrase.
// Prise : { id, etat:'enregistre'|'passe', audio?:Blob, texte?, dureeMs?, date }
// Repère d'envoi : { id:'export:<id du lot>', date }
// Correction du texte bassa : { id:'texte:<id de la phrase>', texte, date }
// Correction du français : { id:'fr:<id de la phrase>', texte, date }
// Mot ou phrase ajouté : { id:'ajout:<id de la phrase>', lot, fr, bassa, date }
let ouverture;
function ouvrir() {
  ouverture ??= new Promise((ok, ko) => {
    const r = indexedDB.open('voix-bassa', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('prises', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { ouverture = undefined; ko(r.error); };
  });
  return ouverture;
}
async function operation(mode, action) {
  const db = await ouvrir();
  return new Promise((ok, ko) => {
    const tx = db.transaction('prises', mode);
    const r = action(tx.objectStore('prises'));
    tx.oncomplete = () => ok(r.result);
    tx.onabort = tx.onerror = () => ko(tx.error);
  });
}
export const lireTout = () => operation('readonly', s => s.getAll());
export const ecrire = prise => operation('readwrite', s => s.put(prise));
export const effacer = id => operation('readwrite', s => s.delete(id));
