// Touches pour les lettres et les tons du bassa, absents des claviers de téléphone.
const LETTRES = ['ɓ', 'ɛ', 'ɔ', 'ŋ'];
const TONS = [['\u0300', 'Ton bas'], ['\u0301', 'Ton haut'], ['\u0302', 'Ton descendant'], ['\u030c', 'Ton montant'], ['\u0304', 'Ton moyen'], ['', 'Sans ton']];
const MARQUES = /[\u0300\u0301\u0302\u030c\u0304]/g;

/** Remplace le ton de la dernière lettre de `avant`. Sans lettre, ne change rien. */
export function poserTon(avant, ton) {
  const m = avant.normalize('NFD').match(/^([^]*)(\p{L}\p{M}*)$/u);
  if (!m) return avant;
  return (m[1] + m[2].replace(MARQUES, '') + ton).normalize('NFC');
}

export function installerTouches(champ, zoneLettres, zoneTons) {
  const touche = (zone, texte, nom, action) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texte;
    b.setAttribute('aria-label', nom);
    b.onpointerdown = e => e.preventDefault(); // garde le curseur et le clavier ouverts
    b.onclick = () => {
      const avant = champ.value.slice(0, champ.selectionStart), apres = champ.value.slice(champ.selectionEnd);
      const nouveau = action(avant);
      champ.value = nouveau + apres;
      champ.focus();
      champ.setSelectionRange(nouveau.length, nouveau.length);
    };
    zone.append(b);
  };
  for (const l of LETTRES) touche(zoneLettres, l, l, avant => avant + (avant.trim() ? l : l.toUpperCase()));
  for (const [ton, nom] of TONS) touche(zoneTons, ('a' + ton).normalize('NFC'), nom, avant => poserTon(avant, ton));
}
