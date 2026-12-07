// Seitenskript der öffentlichen Fotoseite (packages/publish/assets/map.js) gegen eine kleine nachgebaute Seite:
// node:vm statt Browser, nur die Teile des DOM, die das Skript nutzt.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SRC = readFileSync(path.join(import.meta.dirname, '../packages/publish/assets/map.js'), 'utf8');
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Element mit Klassen, Popover-Zustand und frei belegbaren Abfragen. */
function el(classes = [], extra = {}) {
  const e = {
    classes: new Set(classes),
    open: false,
    dataset: {},
    attrs: {},
    queries: {},
    parentElement: null,
    classList: { contains: (c) => e.classes.has(c), add: (c) => e.classes.add(c) },
    matches: (sel) => sel === ':popover-open' && e.open,
    querySelector: (sel) => e.queries[sel] ?? null,
    getAttribute: (k) => e.attrs[k] ?? null,
    closest: (sel) => e.closestMap?.[sel] ?? null,
    replaceChildren: vi.fn(),
    hidePopover: vi.fn(() => (e.open = false)),
    showPopover: vi.fn(() => (e.open = true)),
    focus: vi.fn(),
    ...extra
  };
  return e;
}

/** Führt das Skript in einer nachgebauten Seite aus. */
function load({ elements = [], byId = {}, views = [] } = {}) {
  const listeners = {};
  const created = [];
  const all = () => [...elements, ...Object.values(byId)];
  const matchesSel = (e, sel) => {
    const m = /^\.(\w+):popover-open$/.exec(sel);
    if (m) return e.classes.has(m[1]) && e.open;
    if (sel === ':popover-open') return e.open;
    return false;
  };
  const document = {
    currentScript: { dataset: { leaflet: 'vendor/leaflet-1.9.4/' } },
    documentElement: { classList: { add() {} } },
    head: { append() {} },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    createElement: (tag) => {
      const e = { tag };
      created.push(e);
      return e;
    },
    querySelector: (sel) => all().find((e) => matchesSel(e, sel)) ?? null,
    querySelectorAll: (sel) => (sel === '.view' ? views : all().filter((e) => matchesSel(e, sel))),
    getElementById: (id) => byId[id] ?? null
  };
  const ctx = { document, getComputedStyle: (e) => ({ display: e.display ?? 'block' }), Number, JSON, Array, Promise, Error };
  ctx.window = ctx;
  vm.runInNewContext(SRC, ctx);
  const fire = (type, ev) => (listeners[type] ?? []).forEach((fn) => fn(ev));
  return { ctx, created, fire };
}

/** Leaflet-Ersatz: zählt angelegte Karten. */
function fakeLeaflet() {
  const maps = [];
  const layer = () => ({ addTo: () => layer() });
  return {
    maps,
    L: {
      map: vi.fn((node) => {
        const m = { node, setView: vi.fn(), fitBounds: vi.fn(), invalidateSize: vi.fn(), attributionControl: { setPrefix() {} } };
        maps.push(m);
        node._map = m;
        return m;
      }),
      tileLayer: () => layer(),
      circleMarker: () => layer()
    }
  };
}

describe('Seitenskript: Karte im Fenster', () => {
  it('legt keine Karte an, wenn das Fenster schließt, bevor Leaflet geladen ist; beim Wiederöffnen schon', async () => {
    const lmap = el(['lmap']);
    lmap.dataset.points = '[[49.5,11.3],[49.5001,11.3]]';
    lmap.queries['.lmap-msg'] = el();
    const pop = el(['mappop']);
    pop.queries['.lmap'] = lmap;
    const { ctx, created, fire } = load({ elements: [pop] });

    pop.open = true;
    fire('toggle', { newState: 'open', target: pop });
    const script = created.find((e) => e.tag === 'script');
    expect(script.src).toBe('vendor/leaflet-1.9.4/leaflet.js');

    // Fenster zu, dann kommt Leaflet an
    pop.open = false;
    const { L, maps } = fakeLeaflet();
    ctx.L = L;
    script.onload();
    await flush();
    expect(maps).toHaveLength(0);
    expect(lmap._map).toBeUndefined();

    // Wiederöffnen: jetzt mit Karte und beiden Punkten
    pop.open = true;
    fire('toggle', { newState: 'open', target: pop });
    await flush();
    expect(maps).toHaveLength(1);
    expect(maps[0].fitBounds).toHaveBeenCalledWith([[49.5, 11.3], [49.5001, 11.3]], expect.any(Object));
  });
});

describe('Seitenskript: Blättern mit Pfeiltasten', () => {
  function page() {
    const view = el(['view']);
    const photos = ['a', 'b'].map((id) => {
      const pop = el(['photopop']);
      const btn = el([], { disabled: false });
      pop.queries['.photonav [data-step="1"]'] = btn;
      const thumb = el(['thumb']);
      thumb.attrs.popovertarget = `ph-${id}`;
      const li = el(['p']);
      li.parentElement = view;
      li.queries['.thumb'] = thumb;
      thumb.closestMap = { '.thumb': thumb, 'li.p': li };
      return { id, pop, btn, thumb, li };
    });
    view.querySelectorAll = (sel) => (sel === 'li.p' ? photos.map((p) => p.li) : []);
    const map = el(['mappop']);
    const byId = Object.fromEntries(photos.map((p) => [`ph-${p.id}`, p.pop]));
    return { view, photos, map, byId };
  }
  const key = (k) => ({ key: k, preventDefault: vi.fn() });

  it('gehören der Karte, solange sie über dem Foto offen ist; danach blättern sie', () => {
    const { view, photos, map, byId } = page();
    // Kartenfenster steht im Dokument vor dem Fotofenster (wie in index.html)
    const { fire } = load({ elements: [map], byId, views: [view] });
    const [a, b] = photos;

    fire('click', { target: a.thumb });
    a.pop.open = true;
    map.open = true;

    const k1 = key('ArrowRight');
    fire('keydown', k1);
    expect(k1.preventDefault).not.toHaveBeenCalled();
    expect(a.pop.hidePopover).not.toHaveBeenCalled();
    expect(b.pop.showPopover).not.toHaveBeenCalled();

    map.open = false;
    const k2 = key('ArrowRight');
    fire('keydown', k2);
    expect(k2.preventDefault).toHaveBeenCalled();
    expect(a.pop.hidePopover).toHaveBeenCalled();
    expect(b.pop.showPopover).toHaveBeenCalled();
    expect(b.btn.focus).toHaveBeenCalled();
  });

  it('ohne offenes Foto oder mit Zusatztaste passiert nichts', () => {
    const { view, photos, map, byId } = page();
    const { fire } = load({ elements: [map], byId, views: [view] });
    const k1 = key('ArrowRight');
    fire('keydown', k1);
    expect(k1.preventDefault).not.toHaveBeenCalled();
    photos[0].pop.open = true;
    const k2 = { ...key('ArrowRight'), metaKey: true };
    fire('keydown', k2);
    expect(k2.preventDefault).not.toHaveBeenCalled();
  });
});
