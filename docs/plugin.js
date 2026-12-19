penpot.ui.open("Les Temps modernes", "index.html?theme=" + penpot.theme, {
  width: 320,
  height: 560,
});

function sendSelection() {
  penpot.ui.sendMessage({ type: "selection", count: penpot.selection.length });
}
function sendColors() {
  const colors = [];
  // Styles de couleur de la bibliothèque
  try {
    penpot.library.local.colors.forEach((c) => {
      if (c.color) colors.push({ source: "style", name: c.path ? c.path + "/" + c.name : c.name, hex: c.color });
    });
  } catch (e) {}
  // Tokens de couleur (tous les jeux)
  try {
    const seen = new Set();
    penpot.library.local.tokens.sets.forEach((set) => {
      set.tokens.forEach((t) => {
        if (t.type !== "color" || seen.has(t.name)) return;
        const v = t.resolvedValue !== undefined && t.resolvedValue !== null ? t.resolvedValue : t.value;
        const hex = Array.isArray(v) ? v[0] : v;
        if (typeof hex === "string" && /^#[0-9a-fA-F]{6}/.test(hex)) {
          seen.add(t.name);
          colors.push({ source: "token", name: t.name, hex: hex.slice(0, 7) });
        }
      });
    });
  } catch (e) {}
  penpot.ui.sendMessage({ type: "colors", colors });
}

penpot.on("selectionchange", sendSelection);
penpot.on("themechange", (theme) => penpot.ui.sendMessage({ type: "theme", theme }));

// Applique une couleur aux fonds et contours existants (récursif)
function recolor(node, hex) {
  try {
    if (Array.isArray(node.fills) && node.fills.length) {
      node.fills = node.fills.map((f) => ({
        fillColor: hex,
        fillOpacity: f.fillOpacity === undefined ? 1 : f.fillOpacity,
      }));
    }
    if (Array.isArray(node.strokes) && node.strokes.length) {
      node.strokes = node.strokes.map((s) => ({
        strokeColor: hex,
        strokeOpacity: s.strokeOpacity === undefined ? 1 : s.strokeOpacity,
        strokeWidth: s.strokeWidth,
        strokeStyle: s.strokeStyle,
        strokeAlignment: s.strokeAlignment,
      }));
    }
  } catch (e) {}
  if (node.children) node.children.forEach((c) => recolor(c, hex));
}

// Redimensionne en gardant les proportions : le plus grand côté = size
function fitTo(shape, size) {
  const max = Math.max(shape.width, shape.height);
  if (!max || !size) return;
  const k = size / max;
  shape.resize(shape.width * k, shape.height * k);
}

penpot.ui.onMessage((msg) => {
  if (msg.type === "ready") {
    sendSelection();
    sendColors();
    return;
  }
  if (msg.type !== "create") return;

  const size = Number(msg.size) > 0 ? Number(msg.size) : null;
  const colors = Array.isArray(msg.colors) ? msg.colors : [];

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

  // Zone de dépôt des variantes : à droite de la sélection
  let maxRight = -Infinity;
  let minY = Infinity;
  selected.forEach((s) => {
    maxRight = Math.max(maxRight, s.x + s.width);
    minY = Math.min(minY, s.y);
  });

  penpot.selection = [];

  let created = 0, skipped = 0, failed = 0, variants = 0;
  let variantBoard = null;
  const gap = 16;
  const cell = (size || 48) + gap;
  let row = 0;

  if (colors.length) {
    try {
      variantBoard = penpot.createBoard();
      variantBoard.name = "Variantes";
      variantBoard.x = maxRight + 80;
      variantBoard.y = minY;
      variantBoard.resize(cell * (colors.length + 0) + gap, cell * topIds.length + gap);
    } catch (e) {
      variantBoard = null;
    }
  }

  for (const id of topIds) {
    try {
      const shape = penpot.currentPage && penpot.currentPage.getShapeById(id);
      if (!shape) { failed++; continue; }
      const already =
        (shape.isComponentMainInstance && shape.isComponentMainInstance()) ||
        (shape.isComponentCopyInstance && shape.isComponentCopyInstance());
      if (already) { skipped++; continue; }

      const baseName = shape.name;
      if (size) fitTo(shape, size);

      // Variantes de couleur : copies recolorées, rangées dans le board « Variantes »
      colors.forEach((c, i) => {
        try {
          const copy = shape.clone();
          copy.name = baseName + "/" + c.name;
          recolor(copy, c.hex);
          if (variantBoard) {
            variantBoard.appendChild(copy);
            copy.x = variantBoard.x + gap + i * cell;
            copy.y = variantBoard.y + gap + row * cell;
          }
          penpot.library.local.createComponent([copy]);
          variants++;
        } catch (e) {
          failed++;
        }
      });
      row++;

      penpot.library.local.createComponent([shape]);
      created++;
    } catch (e) {
      failed++;
    }
  }

  penpot.ui.sendMessage({ type: "result", created, skipped, failed, variants });
});
