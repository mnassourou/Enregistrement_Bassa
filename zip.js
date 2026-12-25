// Archive ZIP sans compression (l'audio est déjà compressé). Noms en UTF-8.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(octets) {
  let c = 0xffffffff;
  for (const o of octets) c = TABLE[(c ^ o) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** @param {{nom:string, contenu:Blob}[]} fichiers */
export async function creerZip(fichiers, date = new Date()) {
  const heure = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
  const jour = date.getFullYear() - 1980 << 9 | date.getMonth() + 1 << 5 | date.getDate();
  const corps = [], index = [];
  let position = 0, tailleIndex = 0;
  for (const { nom, contenu } of fichiers) {
    const octets = new Uint8Array(await contenu.arrayBuffer());
    const n = new TextEncoder().encode(nom);
    // Champs communs à l'en-tête local et à l'entrée d'index.
    const commun = new DataView(new ArrayBuffer(26));
    commun.setUint16(0, 20, true);
    commun.setUint16(2, 0x0800, true);
    commun.setUint16(6, heure, true);
    commun.setUint16(8, jour, true);
    commun.setUint32(10, crc32(octets), true);
    commun.setUint32(14, octets.length, true);
    commun.setUint32(18, octets.length, true);
    commun.setUint16(22, n.length, true);
    const fin = new DataView(new ArrayBuffer(14));
    fin.setUint32(10, position, true);
    corps.push(new Uint8Array([0x50, 0x4b, 3, 4]), commun, n, octets);
    index.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), commun, fin, n);
    position += 30 + n.length + octets.length;
    tailleIndex += 46 + n.length;
  }
  const cloture = new DataView(new ArrayBuffer(22));
  cloture.setUint32(0, 0x06054b50, true);
  cloture.setUint16(8, fichiers.length, true);
  cloture.setUint16(10, fichiers.length, true);
  cloture.setUint32(12, tailleIndex, true);
  cloture.setUint32(16, position, true);
  return new Blob([...corps, ...index, cloture], { type: 'application/zip' });
}
