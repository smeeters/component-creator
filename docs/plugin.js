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

  // On copie la sélection : elle change à chaque création de composant
  const shapes = [...penpot.selection];
  let created = 0;
  let skipped = 0;
  let failed = 0;

  for (const shape of shapes) {
    try {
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
