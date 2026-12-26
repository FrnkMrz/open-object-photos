/**
 * Welche Arten darf ein Herausgeber auf der Upload-Seite und auf „Meine Fotos“ verwenden? Reine Logik ohne DOM.
 *
 * Grundlage ist "kinds" in publisher.json (Quell-Repo) bzw. manifest.json (öffentliches Verzeichnis).
 * Fehlt das Feld, bietet die Seite genau das Bisherige an: die Feuerwehr-Arten, keine Objektposition. Das ist mehr als
 * Vorsicht: Viele Quell-Repos bauen mit einer festen, älteren Werkzeug-Version, die andere Arten und Objektpositionen
 * ablehnt. Dieselbe alte Version lehnt auch "kinds" ab; steht es da, ist die Version also neu genug.
 * "kinds": {} genügt, um nur die allgemeine Art „Foto“ und die Objektposition freizuschalten.
 */
import { GENERAL_KIND, KINDS, parseCustomKinds } from '../core/constants.js';
import { kindLabelDe } from './core.js';

/**
 * @param {object|null} json  publisher.json oder manifest.json (null: unbekannt)
 * @returns {{ open:boolean, custom:Record<string,{label:string,radiusM:number|null}>, offered:string[], known:string[] }}
 *   open: freigeschaltet; offered: zur Auswahl beim Einreichen, eigene Arten zuerst; known: Arten, deren Fotos im
 *   Quell-Repo liegen dürfen (die allgemeine Art braucht dort keinen Eintrag)
 */
export function publisherKinds(json) {
  const raw = json?.kinds;
  const open = Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);
  const custom = open ? parseCustomKinds(raw) : {};
  const own = Object.keys(custom).sort((a, b) => custom[a].label.localeCompare(custom[b].label, 'de'));
  return {
    open,
    custom,
    offered: !open ? [...KINDS] : own.length ? [...own, GENERAL_KIND, ...KINDS] : [...KINDS, GENERAL_KIND],
    known: [...KINDS, GENERAL_KIND, ...own]
  };
}

/** Vorgewählte Art für ein neues Foto: Hydrant wie bisher; wer eigene Arten hat, wählt immer selbst (null). */
export const startKind = (k) => (Object.keys(k.custom).length ? null : 'fire_hydrant');

/** Anzeigename einer Art bei diesem Herausgeber. */
export const labelFor = (k, kind) => kindLabelDe(kind, k?.custom);
