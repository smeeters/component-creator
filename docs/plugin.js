penpot.ui.open("Composant creator", "index.html?theme=" + penpot.theme, {
  width: 300,
  height: 230,
});

function sendSelection() {
  penpot.ui.sendMessage({ type: "selection", count: penpot.selection.length });
}

penpot.on("selectionchange", sendSelection);
penpot.on("themechange", (theme) =>
  penpot.ui.sendMessage({ type: "theme", theme })
);

penpot.ui.onMessage((msg) => {
  if (msg.type === "ready") {
    sendSelection();
    return;
  }
  if (msg.type !== "create") return;

  // On mémorise les identifiants de la sélection (premier niveau uniquement)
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
  const topIds = selected
    .filter((s) => !hasSelectedAncestor(s))
    .map((s) => s.id);

  // On vide la sélection pour éviter qu'elle n'interfère pendant les créations
  penpot.selection = [];

  let created = 0;
  let skipped = 0;
  let failed = 0;

  for (const id of topIds) {
    try {
      // On récupère à chaque fois une référence à jour de l'élément
      const shape = penpot.currentPage && penpot.currentPage.getShapeById(id);
      if (!shape) {
        failed++;
        continue;
      }
      const alreadyComponent =
        (shape.isComponentMainInstance && shape.isComponentMainInstance()) ||
        (shape.isComponentCopyInstance && shape.isComponentCopyInstance());
      if (alreadyComponent) {
        skipped++;
        continue;
      }
      penpot.library.local.createComponent([shape]);
      created++;
    } catch (e) {
      failed++;
    }
  }

  penpot.ui.sendMessage({ type: "result", created, skipped, failed });
});
