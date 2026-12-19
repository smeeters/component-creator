penpot.ui.open("Les Temps modernes", "index.html", {
  width: 380,
  height: 620,
});

function sendSelection() {
  penpot.ui.sendMessage({ type: "selection", count: penpot.selection.length });
}

function sendColors() {
  const colors = [];
  try {
    penpot.library.local.tokens.sets.forEach((set) => {
      set.tokens.forEach((t) => {
        if (t.type !== "color") return;
        const v = t.resolvedValue !== undefined && t.resolvedValue !== null ? t.resolvedValue : t.value;
        const hex = Array.isArray(v) ? v[0] : v;
        if (typeof hex === "string" && /^#[0-9a-fA-F]{6}/.test(hex)) {
          colors.push({ source: "token", name: t.name, hex: hex.slice(0, 7) });
        }
      });
    });
  } catch (e) {}
  try {
    penpot.library.local.colors.forEach((c) => {
      if (c.color) colors.push({ source: "style", name: c.path ? c.path + "/" + c.name : c.name, hex: c.color });
    });
  } catch (e) {}
  penpot.ui.sendMessage({ type: "colors", colors });
}

function findToken(name) {
  try {
    for (const set of penpot.library.local.tokens.sets) {
      const t = set.tokens.find((x) => x.name === name && x.type === "color");
      if (t) return t;
    }
  } catch (e) {}
  return null;
}

// Applique la couleur (fonds et contours existants), récursivement.
// Pour un token : on lie le token ; sinon (ou en cas d'échec) on pose la valeur hex.
function recolor(node, color, token) {
  const hex = color.hex;
  try {
    if (Array.isArray(node.fills) && node.fills.length) {
      node.fills = node.fills.map((f) => ({
        fillColor: hex,
        fillOpacity: f.fillOpacity === undefined ? 1 : f.fillOpacity,
      }));
      if (token) { try { token.applyToShapes([node], ["fill"]); } catch (e) {} }
    }
    if (Array.isArray(node.strokes) && node.strokes.length) {
      node.strokes = node.strokes.map((s) => ({
        strokeColor: hex,
        strokeOpacity: s.strokeOpacity === undefined ? 1 : s.strokeOpacity,
        strokeWidth: s.strokeWidth,
        strokeStyle: s.strokeStyle,
        strokeAlignment: s.strokeAlignment,
      }));
      if (token) { try { token.applyToShapes([node], ["strokeColor"]); } catch (e) {} }
    }
  } catch (e) {}
  if (node.children) node.children.forEach((c) => recolor(c, color, token));
}

// Plus grand côté = size, proportions conservées (le contenu d'un board suit)
function fitTo(shape, size) {
  const max = Math.max(shape.width, shape.height);
  if (!max || !size) return;
  const k = size / max;
  if (shape.type === "board" && shape.children && shape.children.length) {
    const bx = shape.x, by = shape.y;
    const kids = shape.children.map((c) => [c, c.x - bx, c.y - by]);
    kids.forEach(([c]) => { try { c.resize(c.width * k, c.height * k); } catch (e) {} });
    shape.resize(shape.width * k, shape.height * k);
    kids.forEach(([c, rx, ry]) => { c.x = shape.x + rx * k; c.y = shape.y + ry * k; });
  } else {
    shape.resize(shape.width * k, shape.height * k);
  }
}

function applyVariant(shape, v, baseName, multi, combine) {
  if (v.size) fitTo(shape, v.size);
  if (v.color) recolor(shape, v.color, v.color.source === "token" ? findToken(v.color.name) : null);
  if (multi && !combine) {
    const parts = [];
    if (v.size) parts.push(v.size + "px");
    if (v.color) parts.push(v.color.name);
    if (parts.length) shape.name = baseName + "/" + parts.join(" · ");
  }
}

// Les variantes Penpot exigent un board à la racine du composant
function ensureBoard(shape) {
  if (shape.type === "board") return shape;
  const b = penpot.createBoard();
  b.name = shape.name;
  b.resize(shape.width, shape.height);
  b.x = shape.x;
  b.y = shape.y;
  b.fills = [];
  b.appendChild(shape);
  shape.x = b.x;
  shape.y = b.y;
  return b;
}

// Combine les composants d'un même élément en variantes Penpot (propriétés size / color)
function combineVariants(comps, baseName, variants, sizeLabels) {
  const useSize = variants.some((v) => v.size);
  const useColor = variants.some((v) => v.color);
  const props = [];
  if (useSize) props.push({ name: "size", value: (i) => sizeLabels[i] });
  if (useColor) props.push({ name: "color", value: (i) => (variants[i].color ? variants[i].color.name : "default") });
  if (!props.length) return false;

  const mains = comps.map((c) => c.mainInstance());
  const container = penpot.createVariantFromComponents(mains);
  container.name = baseName;
  const vs = container.variants;
  while (vs.properties.length < props.length) vs.addProperty();
  props.forEach((pr, i) => vs.renameProperty(i, pr.name));

  const list = vs.variantComponents();
  comps.forEach((c, idx) => {
    const target = list.find((x) => x.id === c.id) || list[idx];
    props.forEach((pr, i) => target.setVariantProperty(i, pr.value(idx)));
  });
  return true;
}

// Garantit les propriétés demandées (par nom) dans un groupe de variantes
function ensureProps(vs, names, fresh) {
  const pos = {};
  names.forEach((n, k) => {
    let i = vs.properties.indexOf(n);
    if (i < 0) {
      if (fresh && k === 0) i = 0;
      else { vs.addProperty(); i = vs.properties.length - 1; }
      vs.renameProperty(i, n);
    }
    pos[n] = i;
  });
  return pos;
}

// Retrouve le nom de la couleur d'origine d'un composant (token, style, ou valeur connue)
function originalColorName(node) {
  try {
    if (node.tokens) {
      if (node.tokens.fill) return node.tokens.fill;
      if (node.tokens.strokeColor) return node.tokens.strokeColor;
    }
    const f = Array.isArray(node.fills) && node.fills.length ? node.fills[0] : null;
    if (f) {
      if (f.fillColorRefId) {
        const st = penpot.library.local.colors.find((c) => c.id === f.fillColorRefId);
        if (st) return st.path ? st.path + "/" + st.name : st.name;
      }
      if (f.fillColor) {
        const hex = String(f.fillColor).toLowerCase();
        const found = knownColors().find((c) => c.hex.toLowerCase() === hex);
        if (found) return found.name;
      }
    }
  } catch (e) {}
  for (const c of node.children || []) {
    const n = originalColorName(c);
    if (n) return n;
  }
  return null;
}

function firstHex(node) {
  try {
    const f = Array.isArray(node.fills) && node.fills.length ? node.fills[0] : null;
    if (f && f.fillColor) return String(f.fillColor).toLowerCase();
    const st = Array.isArray(node.strokes) && node.strokes.length ? node.strokes[0] : null;
    if (st && st.strokeColor) return String(st.strokeColor).toLowerCase();
  } catch (e) {}
  for (const c of node.children || []) {
    const h = firstHex(c);
    if (h) return h;
  }
  return null;
}

function knownColors() {
  const list = [];
  try {
    penpot.library.local.tokens.sets.forEach((set) => set.tokens.forEach((t) => {
      if (t.type !== "color") return;
      const v = t.resolvedValue !== undefined && t.resolvedValue !== null ? t.resolvedValue : t.value;
      const hex = Array.isArray(v) ? v[0] : v;
      if (typeof hex === "string" && /^#[0-9a-fA-F]{6}/.test(hex)) list.push({ name: t.name, hex: hex.slice(0, 7) });
    }));
  } catch (e) {}
  try {
    penpot.library.local.colors.forEach((c) => {
      if (c.color) list.push({ name: c.path ? c.path + "/" + c.name : c.name, hex: c.color });
    });
  } catch (e) {}
  return list;
}

// Génère des variantes à partir d'un composant déjà existant (l'original est conservé)
function fromExisting(shape, variants, combine, cell) {
  const comp = shape.component();
  const main = comp.mainInstance();
  const baseName = comp.name;
  const origMax = Math.round(Math.max(main.width, main.height));
  const useSize = variants.some((v) => v.size);
  const useColor = variants.some((v) => v.color);
  const origColor = originalColorName(main) || firstHex(main) || "default";

  const dups = variants.map((v, i) => {
    const d = comp.duplicate();
    const m = d.mainInstance();
    applyVariant(m, v, baseName, true, combine);
    if (!combine) {
      try { d.name = m.name; } catch (e) {}
      m.x = main.x + (i + 1) * cell;
      m.y = main.y;
    }
    return d;
  });
  if (!combine || !(useSize || useColor)) return { added: dups.length, grouped: false };

  const names = [];
  if (useSize) names.push("size");
  if (useColor) names.push("color");
  const val = {
    size: (v) => String(v.size || origMax),
    color: (v) => (v.color ? v.color.name : origColor),
  };

  let vs, list, fresh = false;
  if (comp.isVariant && comp.isVariant()) {
    vs = comp.variants;
  } else {
    const container = penpot.createVariantFromComponents([main, ...dups.map((d) => d.mainInstance())]);
    container.name = baseName;
    vs = container.variants;
    fresh = true;
  }
  const pos = ensureProps(vs, names, fresh);
  list = vs.variantComponents();
  const find = (c) => list.find((x) => x.id === c.id);

  const base = find(comp);
  if (base) {
    if (fresh) {
      names.forEach((n) => base.setVariantProperty(pos[n], n === "size" ? String(origMax) : origColor));
    } else {
      // groupe existant : on ne touche la base que si sa valeur est vide ou générique
      let cur = {};
      try { cur = base.variantProps || {}; } catch (e) {}
      names.forEach((n) => {
        const v = cur[n];
        const generic = v === undefined || v === null || v === "" || v === "default" || /^Value \d+$/i.test(String(v));
        if (generic) base.setVariantProperty(pos[n], n === "size" ? String(origMax) : origColor);
      });
    }
  }
  dups.forEach((d, i) => {
    const t = find(d);
    if (t) names.forEach((n) => t.setVariantProperty(pos[n], val[n](variants[i])));
  });
  return { added: dups.length, grouped: true };
}

penpot.on("selectionchange", sendSelection);
penpot.on("themechange", (theme) => penpot.ui.sendMessage({ type: "theme", theme }));

penpot.ui.onMessage((msg) => {
  if (msg.type === "ready") {
    sendSelection();
    sendColors();
    return;
  }
  if (msg.type !== "create") return;

  const variants = Array.isArray(msg.variants) && msg.variants.length ? msg.variants : [{ size: null, color: null }];
  const multi = variants.length > 1;
  const combine = multi && msg.combine !== false;

  // Premier niveau uniquement
  const selected = [...penpot.selection];
  const ids = new Set(selected.map((s) => s.id));
  const hasSelectedAncestor = (shape) => {
    let p = shape.parent;
    while (p) {
      if (ids.has(p.id)) return true;
      p = p.parent;
    }
    return false;
  };
  const topIds = selected.filter((s) => !hasSelectedAncestor(s)).map((s) => s.id);

  let maxRight = -Infinity, minY = Infinity;
  selected.forEach((s) => {
    maxRight = Math.max(maxRight, s.x + s.width);
    minY = Math.min(minY, s.y);
  });

  penpot.selection = [];

  let created = 0, extra = 0, skipped = 0, failed = 0, groups = 0;
  const gap = 16;
  const biggest = Math.max(48, ...variants.map((v) => v.size || 0));
  const cell = biggest + gap;
  let board = null;

  // Mode « composants séparés » : copies rangées dans un board
  if (multi && !combine) {
    try {
      board = penpot.createBoard();
      board.name = "Variantes";
      board.x = maxRight + 80;
      board.y = minY;
      board.resize(cell * (variants.length - 1) + gap, cell * topIds.length + gap);
    } catch (e) { board = null; }
  }

  let row = 0;
  const doneComps = new Set();
  for (const id of topIds) {
    try {
      const shape = penpot.currentPage && penpot.currentPage.getShapeById(id);
      if (!shape) { failed++; continue; }
      const already =
        (shape.isComponentMainInstance && shape.isComponentMainInstance()) ||
        (shape.isComponentCopyInstance && shape.isComponentCopyInstance());
      if (already) {
        // Composant existant : l'original est conservé, chaque ligne ajoute une variante
        const comp = shape.component();
        if (!comp || doneComps.has(comp.id)) { skipped++; continue; }
        doneComps.add(comp.id);
        const r = fromExisting(shape, variants, combine, cell);
        extra += r.added;
        if (r.grouped) groups++;
        continue;
      }

      const baseName = shape.name;
      const origMax = Math.round(Math.max(shape.width, shape.height));
      const sizeLabels = variants.map((v) => String(v.size || origMax));

      // Copies de l'original (avant toute modification)
      const copies = variants.slice(1).map(() => {
        try { return shape.clone(); } catch (e) { return null; }
      });
      const targets = [shape, ...copies];

      const comps = [];
      targets.forEach((t, i) => {
        if (!t) { failed++; return; }
        try {
          applyVariant(t, variants[i], baseName, multi, combine);
          if (i > 0 && board) {
            board.appendChild(t);
            t.x = board.x + gap + (i - 1) * cell;
            t.y = board.y + gap + row * cell;
          }
          const root = combine ? ensureBoard(t) : t;
          const comp = penpot.library.local.createComponent([root]);
          comps.push(comp);
          if (i === 0) created++; else extra++;
        } catch (e) { failed++; }
      });
      row++;

      if (combine && comps.length > 1) {
        try {
          if (combineVariants(comps, baseName, variants, sizeLabels)) groups++;
        } catch (e) { failed++; }
      }
    } catch (e) {
      failed++;
    }
  }

  penpot.ui.sendMessage({ type: "result", created, extra, skipped, failed, groups });
});
