penpot.ui.open("Les Temps modernes", "index.html?theme=" + penpot.theme, {
  width: 340,
  height: 560,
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

// Plus grand côté = size, proportions conservées
function fitTo(shape, size) {
  const max = Math.max(shape.width, shape.height);
  if (!max || !size) return;
  const k = size / max;
  shape.resize(shape.width * k, shape.height * k);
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
  for (const id of topIds) {
    try {
      const shape = penpot.currentPage && penpot.currentPage.getShapeById(id);
      if (!shape) { failed++; continue; }
      const already =
        (shape.isComponentMainInstance && shape.isComponentMainInstance()) ||
        (shape.isComponentCopyInstance && shape.isComponentCopyInstance());
      if (already) { skipped++; continue; }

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
