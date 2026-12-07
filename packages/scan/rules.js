/**
 * Entscheidung der Inhaltsprüfung: Was sperrt ein Foto, was ist nur ein Hinweis für die Prüferin?
 * Schwellen sind Startwerte, eingestellt an den Pilotfotos aus Rollhofen (Plan 4.6.1); Änderungen per Pull Request.
 */
export const DEFAULT_RULES = Object.freeze({
  // Wahrscheinlichkeit „anzüglich“ (0…1). Keine Ausnahme möglich.
  nsfw: { block: 0.5, hint: 0.2 },
  // Gesichter (YuNet-Wert 0…1). Unter minSize Pixel Höhe ist niemand erkennbar; dort reagiert das Modell auch
  // auf Hydrantenkappen (zwei Löcher wie Augen), darum nur Hinweis.
  face: { block: 0.7, minSize: 40, hint: 0.5 },
  // Personen (YOLOX): Sperre nur, wenn die Person groß genug ist, um erkennbar zu sein
  person: { block: 0.5, minHeight: 0.15, hint: 0.35 },
  // Kennzeichen
  plate: { block: 0.5, hint: 0.3 }
});

export const TYPE_DE = Object.freeze({
  nsfw: 'anzüglich',
  face: 'Gesicht',
  person: 'Person',
  plate: 'Kennzeichen'
});

const round = (v) => Math.round(v);

/**
 * @param {{nsfw:number, faces:Array, plates:Array, persons:Array}} raw   Ergebnisse der Modelle
 * @param {{width:number, height:number}} size
 * @returns {{ findings: Array<{type:string, level:'block'|'hint', score:number, box?:object, text:string}>, blocked:boolean }}
 */
export function evaluate(raw, { height }, rules = DEFAULT_RULES) {
  const findings = [];
  const box = (b) => ({ x: round(b.x1), y: round(b.y1), w: round(b.x2 - b.x1), h: round(b.y2 - b.y1) });
  const add = (type, level, score, b, extra = '') =>
    findings.push({
      type,
      level,
      score: Math.round(score * 100) / 100,
      ...(b ? { box: box(b) } : {}),
      text: `${TYPE_DE[type]} (${Math.round(score * 100)} %${b ? `, bei x=${round(b.x1)} y=${round(b.y1)}, ${round(b.x2 - b.x1)}×${round(b.y2 - b.y1)} px` : ''}${extra})`
    });

  if (raw.nsfw >= rules.nsfw.block) add('nsfw', 'block', raw.nsfw);
  else if (raw.nsfw >= rules.nsfw.hint) add('nsfw', 'hint', raw.nsfw);

  for (const b of raw.faces) {
    const big = b.y2 - b.y1 >= rules.face.minSize;
    if (b.score >= rules.face.block && big) add('face', 'block', b.score, b);
    else if (b.score >= rules.face.hint) add('face', 'hint', b.score, b, big ? '' : ', zu klein zum Erkennen');
  }
  for (const b of raw.persons) {
    const tall = (b.y2 - b.y1) / height >= rules.person.minHeight;
    if (b.score >= rules.person.block && tall) add('person', 'block', b.score, b);
    else if (b.score >= rules.person.hint) add('person', 'hint', b.score, b, tall ? '' : ', klein im Bild');
  }
  for (const b of raw.plates) {
    if (b.score >= rules.plate.block) add('plate', 'block', b.score, b);
    else if (b.score >= rules.plate.hint) add('plate', 'hint', b.score, b);
  }
  return { findings, blocked: findings.some((f) => f.level === 'block') };
}

/**
 * Wendet eine Ausnahme (Fehlalarm, freigegeben von einer Prüferin) an: Sperren werden zu Hinweisen,
 * außer bei anzüglichen Bildern.
 */
export function applyOverride(result) {
  const findings = result.findings.map((f) => (f.level === 'block' && f.type !== 'nsfw' ? { ...f, level: 'hint', overridden: true } : f));
  return { ...result, findings, blocked: findings.some((f) => f.level === 'block') };
}
