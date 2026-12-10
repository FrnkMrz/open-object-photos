import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { formatPrComment, REPORT_MARKER, splitBuilderProblems } from '../packages/scan/pr-report.js';

const plate = { type: 'plate', level: 'block', score: 0.84, text: 'Kennzeichen (84 %, bei x=282 y=198, 61×22 px)' };
const cap = { type: 'face', level: 'hint', score: 0.6, text: 'Gesicht (60 %, bei x=1 y=2, 11×13 px, zu klein zum Erkennen)' };
const A = 'photos/fire_hydrant/a.jpg';
const B = 'photos/fire_hydrant/b.jpg';
const C = 'photos/fire_hydrant/c.jpg';
const OLD = 'photos/fire_hydrant/old.jpg';

describe('Kommentar im Pull Request', () => {
  it('nennt je Foto Ergebnis und Grund, gesperrte zuerst gezählt', () => {
    const { body, failed } = formatPrComment({
      changed: [A, B, C],
      builder: { ok: true, problems: [] },
      scan: {
        results: [
          { file: A, blocked: true, findings: [plate, cap] },
          { file: B, blocked: false, findings: [cap] },
          { file: C, blocked: false, findings: [] },
          { file: OLD, blocked: false, findings: [cap] }
        ]
      },
      link: (rel) => `https://x/${rel}`
    });
    expect(failed).toBe(true);
    expect(body.startsWith(REPORT_MARKER)).toBe(true);
    expect(body).toContain('❌ **1 von 3 Fotos gesperrt.**');
    expect(body).toContain('| [a.jpg](https://x/photos/fire_hydrant/a.jpg) | ❌ gesperrt | Sperre: Kennzeichen (84 %');
    expect(body).toContain('| [b.jpg](https://x/photos/fire_hydrant/b.jpg) | ⚠️ Hinweis | Hinweis: Gesicht');
    expect(body).toContain('| [c.jpg](https://x/photos/fire_hydrant/c.jpg) | ✅ in Ordnung | – |');
    expect(body).not.toContain('old.jpg'); // Hinweise an älteren Fotos sind kein Thema dieses Pull Requests
    expect(body).toContain('Erkennung geprüft');
  });

  it('alles gut: grüne Zeile, Hinweise gezählt', () => {
    const { body, failed } = formatPrComment({
      changed: [B, C],
      builder: { ok: true, problems: [] },
      scan: { results: [{ file: B, blocked: false, findings: [cap] }, { file: C, blocked: false, findings: [] }] }
    });
    expect(failed).toBe(false);
    expect(body).toContain('✅ **Alle 2 Fotos sind in Ordnung.** 1 mit Hinweis');
  });

  it('Builder-Probleme landen beim Foto, allgemeine darunter', () => {
    const problems = [`${A}: keine GPS-Position`, 'publisher.json: "contact" fehlt oder ist ungültig'];
    expect(splitBuilderProblems(problems).general).toEqual(['publisher.json: "contact" fehlt oder ist ungültig']);
    const { body, failed } = formatPrComment({
      changed: [A, C],
      builder: { ok: false, message: '2 Problem(e)', problems },
      scan: { results: [{ file: A, blocked: false, findings: [] }, { file: C, blocked: false, findings: [] }] }
    });
    expect(failed).toBe(true);
    expect(body).toContain('| `a.jpg` | ❌ gesperrt | Datei: keine GPS-Position |');
    expect(body).toContain('- publisher.json: "contact" fehlt');
  });

  it('Prüfung lief nicht (z. B. Installation gescheitert): sagt das, statt Fotos zu beschuldigen', () => {
    const { body, failed } = formatPrComment({ changed: [A], builder: null, scan: null });
    expect(failed).toBe(true);
    expect(body).toContain('Die Prüfung lief nicht vollständig');
    expect(body).toContain('| `a.jpg` | ⏸ nicht geprüft | – |');
  });

  it('gesperrtes Foto, das schon im Repo liegt, wird extra genannt', () => {
    const { body, failed } = formatPrComment({
      changed: [C],
      builder: { ok: true, problems: [] },
      scan: { results: [{ file: C, blocked: false, findings: [] }, { file: OLD, blocked: true, findings: [plate] }] }
    });
    expect(failed).toBe(true);
    expect(body).toContain('**Schon im Repo und gesperrt**');
    expect(body).toContain('`photos/fire_hydrant/old.jpg`: Kennzeichen (84 %');
  });

  it('Builder gescheitert ohne Foto-Bezug (z. B. publisher.json fehlt): nicht grün', () => {
    const { body, failed } = formatPrComment({
      changed: [C],
      builder: { ok: false, message: 'publisher.json fehlt oder ist kein gültiges JSON', problems: [] },
      scan: { results: [{ file: C, blocked: false, findings: [] }] }
    });
    expect(failed).toBe(true);
    expect(body).not.toContain('in Ordnung.**');
    expect(body).toContain('**Builder:** publisher.json fehlt');
  });

  it('Datei-Problem an einem älteren Foto wird genannt', () => {
    const { body, failed } = formatPrComment({
      changed: [C],
      builder: { ok: false, message: '1 Problem(e)', problems: [`${OLD}: Bild zu klein (360×480, mindestens 640 px)`] },
      scan: { results: [{ file: C, blocked: false, findings: [] }] }
    });
    expect(failed).toBe(true);
    expect(body).toContain('**Probleme an Fotos, die schon im Repo liegen**');
    expect(body).toContain('`photos/fire_hydrant/old.jpg`: Bild zu klein');
  });

  it('Pipe im Grund zerbricht die Tabelle nicht', () => {
    const { body } = formatPrComment({
      changed: [A],
      builder: { ok: true, problems: [] },
      scan: { results: [{ file: A, blocked: true, findings: [{ ...plate, text: 'a | b' }] }] }
    });
    expect(body).toContain('a \\| b');
  });
});

describe('Vorlage check.yml: Kommentar', () => {
  it('darf kommentieren und schreibt den Kommentar auch nach einem Fehler', async () => {
    const text = await readFile(new URL('../template/.github/workflows/check.yml', import.meta.url), 'utf8');
    expect(text).toMatch(/pull-requests: write/);
    expect(text).toMatch(/--report-json "\$RUNNER_TEMP\/builder.json"/);
    expect(text).toMatch(/--report-json "\$RUNNER_TEMP\/scan.json"/);
    const step = text.slice(text.indexOf('- name: Ergebnis in den Pull Request'));
    expect(step).toMatch(/!cancelled\(\)/);
    expect(step).toMatch(/pr-comment\.js/);
  });
});
