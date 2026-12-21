/**
 * LOGISTIQUE.GS
 * Gestion exclusive de l'affichage du Dashboard Runs
 */

const CONFIG_LOG = {
  SHEET_RECAP: "_Recap Runs",
  SHEET_DASHBOARD: "_Dashboard Runs",
  START_ROW_DASH: 10,
  SHEET_RUNNERS: "_Runners",
  RUNNER_DEFAUT: { emoji: "⚪", color: "#000000" }
};

/**
 * Couleurs des runners lues dans _Runners (A = nom, D = couleur) : aucun prénom dans le code (dépôt public).
 * Le blanc (ligne « TODO ») est affiché en noir pour rester lisible.
 */
function couleursRunners_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG_LOG.SHEET_RUNNERS);
  const couleurs = {};
  if (!sheet || sheet.getLastRow() < 2) return couleurs;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getDisplayValues().forEach(r => {
    const nom = String(r[0]).trim();
    const couleur = String(r[3]).trim();
    if (!nom || !/^#[0-9a-f]{6}$/i.test(couleur)) return;
    couleurs[nom] = {
      emoji: typeof dashPastille_ === "function" ? dashPastille_(couleur) : CONFIG_LOG.RUNNER_DEFAUT.emoji,
      color: /^#ffffff$/i.test(couleur) ? CONFIG_LOG.RUNNER_DEFAUT.color : couleur
    };
  });
  return couleurs;
}

/**
 * Fonction utilitaire pour forcer le format HH:mm
 */
function fmtH(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), "HH:mm");
  }
  // Si c'est déjà une string (ex: "14:30:00"), on ne garde que HH:mm
  const match = val.toString().match(/(\d{1,2}:\d{2})/);
  return match ? match[1] : val;
}

function compilerGlobalRuns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const fRecap = ss.getSheetByName(CONFIG_LOG.SHEET_RECAP);
  const fDash = ss.getSheetByName(CONFIG_LOG.SHEET_DASHBOARD);
  
  if (!fRecap || !fDash) return;

  const lastRowDash = Math.max(fDash.getLastRow(), CONFIG_LOG.START_ROW_DASH);
  fDash.getRange(CONFIG_LOG.START_ROW_DASH, 1, lastRowDash, 13).clearContent();

  // On utilise getDisplayValues() pour respecter le formatage visuel du Recap
  const dataRecap = fRecap.getDataRange().getDisplayValues();
  if (dataRecap.length < 2) return;

  let artistMap = {};
  let nextRow = CONFIG_LOG.START_ROW_DASH;
  let cellBuffers = {};
  const runners = couleursRunners_();

  for (let i = 1; i < dataRecap.length; i++) {
    let row = dataRecap[i];
    let nomArtiste = row[0];
    if (!nomArtiste) continue;

    if (!artistMap[nomArtiste]) {
      artistMap[nomArtiste] = nextRow;
      fDash.getRange(nextRow, 1).setValue(nomArtiste);
      const sArt = ss.getSheetByName(nomArtiste);
      if (sArt) fDash.getRange(nextRow, 3).setValue(sArt.getRange("I4").getValue());
      nextRow++;
    }

    let rowIndex = artistMap[nomArtiste];
    let typeAction = row[1]; 
    let sousType   = row[4]; 
    let typeLieu   = (row[5] || "").toString().toLowerCase();
    let runner     = row[14];

    // Formatage propre des heures pour l'affichage
    let hPick = fmtH(row[8]);
    let hDrop = fmtH(row[11]);

    if (typeAction === "Show" || sousType === "Show") {
      fDash.getRange(rowIndex, 2).setValue(row[7]);
      fDash.getRange(rowIndex, 12).setValue(`${hPick} - ${hDrop}`);
      fDash.getRange(rowIndex, 11).setValue(row[17]);
    } 
    else if (typeAction === "Run") {
      let conf = runners[runner] || CONFIG_LOG.RUNNER_DEFAUT;
      let infoRunner = runner ? ` || Runner: ${conf.emoji} ${runner}` : "";
      
      // Construction du détail avec heures formatées
      let detail = `${hPick} ${row[9]} ➔ ${hDrop} ${row[12]}${row[6] ? " || "+row[6] : ""}${infoRunner}`;
      
      let targetCol = 0;
      if (sousType === "Arrivée") {
        fDash.getRange(rowIndex, 2).setValue(row[7]);
        targetCol = (typeLieu.includes("avion") || typeLieu.includes("aéro")) ? 4 : (typeLieu.includes("train") ? 5 : 6);
      } else if (sousType === "Départ") {
        fDash.getRange(rowIndex, 7).setValue(row[7]);
        targetCol = (typeLieu.includes("avion") || typeLieu.includes("aéro")) ? 9 : (typeLieu.includes("train") ? 10 : 8);
      }

      if (targetCol > 0) {
        let key = rowIndex + "_" + targetCol;
        if (!cellBuffers[key]) cellBuffers[key] = [];
        cellBuffers[key].push(detail);
      }
    }
  }

  for (let key in cellBuffers) {
    let [r, c] = key.split("_");
    applyRichTextLogistique(fDash.getRange(Number(r), Number(c)), cellBuffers[key].join("\n"), runners);
  }
}

function applyRichTextLogistique(cell, text, runners) {
  cell.setValue(text);
  let builder = SpreadsheetApp.newRichTextValue().setText(text);
  let lines = text.split("\n");
  let cursor = 0;
  let sortedNames = Object.keys(runners).sort((a, b) => b.length - a.length);

  lines.forEach(line => {
    let color = CONFIG_LOG.RUNNER_DEFAUT.color;
    for (let name of sortedNames) {
      if (line.indexOf(name) !== -1) {
        color = runners[name].color;
        break;
      }
    }
    let style = SpreadsheetApp.newTextStyle().setForegroundColor(color).build();
    builder.setTextStyle(cursor, cursor + line.length, style);
    cursor += line.length + 1;
  });
  cell.setRichTextValue(builder.build());
}


