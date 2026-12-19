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
      if (token) { try { token.applyToShapes([node], ["stroke-color"]); } catch (e) {} }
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

function applyVariant(shape, v, baseName, multi) {
  if (v.size) fitTo(shape, v.size);
  if (v.color) recolor(shape, v.color, v.color.source === "token" ? findToken(v.color.name) : null);
  if (multi) {
    const parts = [];
    if (v.size) parts.push(v.size + "px");
    if (v.color) parts.push(v.color.name);
    if (parts.length) shape.name = baseName + "/" + parts.join(" · ");
  }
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

  let created = 0, skipped = 0, failed = 0, extra = 0;
  const gap = 16;
  const biggest = Math.max(48, ...variants.map((v) => v.size || 0));
  const cell = biggest + gap;
  let board = null;

  if (multi) {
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

      // 1) copies de l'original pour les variantes suivantes (avant toute modification)
      const copies = variants.slice(1).map(() => {
        try { return shape.clone(); } catch (e) { return null; }
      });

      // 2) première variante : l'élément lui-même
      applyVariant(shape, variants[0], baseName, multi);
      penpot.library.local.createComponent([shape]);
      created++;

      // 3) variantes suivantes
      copies.forEach((copy, i) => {
        if (!copy) { failed++; return; }
        try {
          applyVariant(copy, variants[i + 1], baseName, multi);
          if (board) {
            board.appendChild(copy);
            copy.x = board.x + gap + i * cell;
            copy.y = board.y + gap + row * cell;
          }
          penpot.library.local.createComponent([copy]);
          extra++;
        } catch (e) { failed++; }
      });
      row++;
    } catch (e) {
      failed++;
    }
  }

  penpot.ui.sendMessage({ type: "result", created, extra, skipped, failed });
});
