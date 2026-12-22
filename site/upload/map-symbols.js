/**
 * Kartensymbole von OpenFireMap für die kleine Karte der Bearbeiten-Seite.
 *
 * Die Zeichnungen sind aus OpenFireMap übernommen (FrnkMrz/OpenFireMapV2, src/js/marker-symbols-core.js, MIT),
 * damit ein Objekt hier genauso aussieht wie auf der großen Karte. Änderungen dort bitte hier nachziehen.
 * OSM-Werte wählen nur das Symbol aus und landen nie selbst im SVG.
 */
const RED = '#dc2626'; // Hydranten, Feuerwachen
const BLUE = '#2563eb'; // Wasserstellen
const GREEN = '#15803d'; // Defibrillatoren

const svg = (size, inner) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;
const disc = (color) => `<circle cx="50" cy="50" r="45" fill="${color}" stroke="white" stroke-width="5"/>`;
const letter = (char) =>
  `<text x="50" y="72" font-family="Arial" font-weight="bold" font-size="50" text-anchor="middle" fill="white">${char}</text>`;

const WATER = {
  closed_water_tank:
    '<rect x="27" y="31" width="46" height="39" rx="4" fill="none" stroke="white" stroke-width="7"/><path d="M31 53 Q40 47 50 53 T69 53 M34 25 H66" fill="none" stroke="white" stroke-width="6" stroke-linecap="round"/>',
  water_tank:
    '<rect x="27" y="34" width="46" height="38" rx="4" fill="none" stroke="white" stroke-width="7"/><path d="M31 54 Q40 48 50 54 T69 54" fill="none" stroke="white" stroke-width="6" stroke-linecap="round"/>',
  open_water:
    '<path d="M25 43 Q37 33 50 43 T75 43 M25 57 Q37 47 50 57 T75 57 M25 71 Q37 61 50 71 T75 71" fill="none" stroke="white" stroke-width="7" stroke-linecap="round"/>',
  suction_point:
    '<path d="M72 24 L48 58" fill="none" stroke="white" stroke-width="8" stroke-linecap="round"/><circle cx="45" cy="62" r="7" fill="none" stroke="white" stroke-width="5"/><path d="M25 70 Q37 62 50 70 T75 70" fill="none" stroke="white" stroke-width="6" stroke-linecap="round"/>'
};

function tankKind(tags) {
  if (['storage_tank', 'reservoir_covered'].includes(tags.man_made)) return 'closed_water_tank';
  if (tags.natural === 'water' || tags.landuse === 'reservoir' || ['basin', 'pond', 'reservoir'].includes(tags.water)) return 'open_water';
  return 'water_tank';
}

function hydrant(tags) {
  switch (tags['fire_hydrant:type']) {
    case 'underground':
      return tags['fire_hydrant:style']?.toLowerCase() === 'wsh'
        ? disc(RED) + '<circle cx="50" cy="50" r="36" fill="none" stroke="white" stroke-dasharray="6 4" stroke-width="4"/>' + letter('W')
        : disc(RED) + letter('U');
    case 'pillar':
      return disc(RED) + letter(tags['pillar:type'] === 'dry_barrel' ? 'Ø' : 'O');
    case 'pipe':
      return disc(tags.water_source === 'groundwater' ? BLUE : RED) + letter('I');
    case 'wall':
      return (
        disc(RED) +
        '<circle cx="42" cy="52" r="18" fill="none" stroke="white" stroke-width="6"/><line x1="64" y1="34" x2="64" y2="70" stroke="white" stroke-width="6" stroke-linecap="round"/>'
      );
    case 'fire_water_pond':
    case 'pond':
      return disc(BLUE) + WATER.open_water;
    default:
      return disc(RED); // Bauart unbekannt: roter Kreis ohne Buchstaben, wie auf der Karte
  }
}

/**
 * @param {string} kind  Objektart der Fotos, z. B. 'fire_hydrant'
 * @param {Record<string, unknown>} [tags]  OSM-Merkmale, bestimmen z. B. U (Unterflur) oder O (Überflur)
 * @param {number} [size]  Kantenlänge in Pixeln
 * @returns {string} SVG, leer bei unbekannter Art
 */
export function objectSymbol(kind, tags = {}, size = 28) {
  switch (kind) {
    case 'fire_hydrant':
      return svg(size, hydrant(tags));
    case 'suction_point':
      return svg(size, disc(BLUE) + WATER.suction_point);
    case 'water_tank':
      return svg(size, disc(BLUE) + WATER[tankKind(tags)]);
    case 'defibrillator':
      return svg(
        size,
        disc(GREEN) +
          `<path d="M50 80 C10 40 10 10 50 35 C90 10 90 40 50 80 Z" fill="white"/><path d="M55 45 L45 55 L55 55 L45 65" stroke="${GREEN}" stroke-width="3" fill="none"/>`
      );
    case 'fire_station':
      return svg(
        size,
        `<path d="M10 40 L50 5 L90 40 L90 90 L10 90 Z" fill="${RED}" stroke="white" stroke-width="4"/><rect x="30" y="55" width="40" height="35" rx="2" fill="white" opacity="0.9"/>`
      );
    default:
      return '';
  }
}
