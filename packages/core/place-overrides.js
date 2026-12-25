/**
 * Von Hand gewählte Orte (orte.json im Quell-Repo).
 *
 * Ortsnamen kommen sonst von Nominatim, je Zelle (z18, rund 100 m). Nominatim nimmt den nächstgelegenen Ortspunkt; am
 * Ortsrand ist das manchmal ein Weiler, zu dem das Foto nicht gehört. orte.json legt für einzelne Zellen den Ort fest
 * und geht vor. Je Zelle statt je Foto: So gilt der Ort auch nach einer Positions- oder Artkorrektur (neue Datei) und
 * für neue Fotos an derselben Stelle.
 * Reine Logik, läuft im Browser („Meine Fotos“) und im Veröffentlichen-Job.
 */
import { parseCellKey } from './geo.js';

export const OVERRIDES_FILE = 'orte.json';
export const OVERRIDES_FORMAT = 'open-object-photos-place-overrides/1';
const FIELDS = ['cc', 'country', 'region', 'municipality', 'locality'];
const MAX_TEXT = 120;

const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_TEXT) : '');

/** Nur bekannte Felder, bereinigt; null ohne Gemeinde. */
export function cleanPlace(v) {
  const out = Object.fromEntries(FIELDS.map((k) => [k, text(v?.[k])]).filter(([, x]) => x));
  return out.municipality ? out : null;
}

/** Inhalt von orte.json → { "x/y": Ort }. Wirft bei kaputter Datei; einzelne ungültige Einträge fallen weg. */
export function parseOverrides(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(`${OVERRIDES_FILE} ist kein gültiges JSON`);
  }
  if (data?.format !== OVERRIDES_FORMAT || !data.cells || typeof data.cells !== 'object' || Array.isArray(data.cells)) {
    throw new Error(`${OVERRIDES_FILE} hat ein unbekanntes Format`);
  }
  return Object.fromEntries(
    Object.entries(data.cells)
      .map(([k, v]) => [k, parseCellKey(k) && cleanPlace(v)])
      .filter(([, v]) => v)
  );
}

/** { "x/y": Ort } → Inhalt von orte.json, sortiert und eine Zelle je Zeile (gut lesbar im Pull Request). */
export function formatOverrides(cells) {
  const lines = Object.entries(cells)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return `{\n  "format": ${JSON.stringify(OVERRIDES_FORMAT)},\n  "cells": {\n${lines.join(',\n')}\n  }\n}\n`;
}
