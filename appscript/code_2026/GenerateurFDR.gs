// Identifiants Drive et contact runner : dans les Script Properties (dépôt public), saisis via le menu.
const FDR_PROP = { MODELE: "FDR_ID_MODELE", DOSSIER: "FDR_ID_DOSSIER", HOTELS: "FDR_ID_HOTELS", CONTACT_RUNS: "FDR_CONTACT_RUNS" };

function creerFeuilleDeRouteArtiste() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  
  const props = PropertiesService.getScriptProperties();
  const ID_TEMPLATE = props.getProperty(FDR_PROP.MODELE);
  const ID_DOSSIER  = props.getProperty(FDR_PROP.DOSSIER);
  const ID_FICHIER_HOTELS = props.getProperty(FDR_PROP.HOTELS) ||
    (typeof LOG_PROP_BDD !== "undefined" ? props.getProperty(LOG_PROP_BDD) : null);
  const CONTACT_RUNS = props.getProperty(FDR_PROP.CONTACT_RUNS) || "";
  if (!ID_TEMPLATE || !ID_DOSSIER || !ID_FICHIER_HOTELS) {
    SpreadsheetApp.getUi().alert("Feuille de route pas encore configurée : menu 🚀 ADMIN EAD > ⚙️ Configurer la feuille de route.");
    return;
  }
  
  const DATES_FESTIVAL = {
    "VENDREDI": "2026-07-24",
    "SAMEDI": "2026-07-25",
    "DIMANCHE": "2026-07-26"
  };

  try {
    const nomArtiste = sheet.getRange("B3").getDisplayValue();
    const nomStage = sheet.getRange("B6").getDisplayValue().trim(); 
    const jourShowTexte = sheet.getRange("B9").getDisplayValue().trim().toUpperCase(); 
    const titre = "FDR 2026 -- " + nomArtiste;
    
    const copie = DriveApp.getFileById(ID_TEMPLATE).makeCopy(titre, DriveApp.getFolderById(ID_DOSSIER));
    const doc = DocumentApp.openById(copie.getId());
    const body = doc.getBody();

    const ssExterne = SpreadsheetApp.openById(ID_FICHIER_HOTELS);
    const dataA17C67 = sheet.getRange("A17:C67").getDisplayValues();

    // --- 1. PREPARATION DES VARIABLES ---
    let vars = {
      "artiste": nomArtiste,
      "stage": nomStage,
      "show_debut": sheet.getRange("E8").getDisplayValue(),
      "show_fin": sheet.getRange("F8").getDisplayValue(),
      "soundcheck_debut": sheet.getRange("E9").getDisplayValue(),
      "soundcheck_fin": sheet.getRange("F9").getDisplayValue(),
      "nom_contact": sheet.getRange("E5").getDisplayValue(),
      "tel_contact": sheet.getRange("E4").getDisplayValue(),
      "cartering_hotel": "Non -- No",
      "cartering_ead": "Non -- No",
      "qte_apero": "0", "qte_plat1": "0", "qte_plat2": "0", "qte_dessert1": "0", "qte_dessert2": "0",
      "deadline_FR": "15 Juillet 2026",
      "deadline_EN": "July 15, 2026"
    };

    // --- 2. LOGIQUE CATERING ---
    dataA17C67.forEach(r => {
      const colA = r[0].toString().trim().toUpperCase();
      const colB = r[1].toString().trim().toUpperCase();
      const colC = r[2].toString().trim();
      if (colA === "REPAS") {
        if (colB === "REPAS A L'HOTEL") vars["cartering_hotel"] = "Oui -- Yes";
        else {
          vars["cartering_ead"] = "Oui -- Yes";
          if (colB === "ASSORTIMENT APÉRO") vars["qte_apero"] = colC || "0";
          else if (colB === "PLAT 1") vars["qte_plat1"] = colC || "0";
          else if (colB === "PLAT 2") vars["qte_plat2"] = colC || "0";
          else if (colB === "DESSERT 1") vars["qte_dessert1"] = colC || "0";
          else if (colB === "DESSERT 2") vars["qte_dessert2"] = colC || "0";
        }
      }
    });

    // --- 3. LOGIQUE HÉBERGEMENT ---
    const nomHotelRecherche = sheet.getRange("I4").getDisplayValue().trim();
    if (nomHotelRecherche) {
      const sheetHotels = ssExterne.getSheetByName("Infos Hotels");
      const dataHotels = sheetHotels.getDataRange().getDisplayValues();
      const l = dataHotels.find(row => row[0].trim() === nomHotelRecherche);
      if (l) {
        let estVen = jourShowTexte.includes("VENDREDI");
        vars["hotel"] = l[1]; vars["etoiles"] = l[2]; vars["hotel_adresse"] = l[3];
        vars["hotel_tel"] = l[4]; vars["hotel_website"] = l[5]; vars["hotel_credit"] = l[6];
        vars["hotel_wifi"] = l[7]; vars["hotel_petitdej_inclus"] = l[8]; vars["hotel_petitdej_horaire"] = l[9];
        vars["hotel_checkin"] = estVen ? l[10] : l[12];
        vars["hotel_checkout"] = estVen ? l[11] : l[13];
        vars["hotel_late_checkout"] = l[14];
      }
    }

    // --- 4. GESTION CHAMBRES ---
    let txtCh = "";
    dataA17C67.forEach(r => {
      if (r[0].toUpperCase() === "HOTEL" && (r[1] !== "" || r[2] !== "")) {
        txtCh += r[2] + " " + r[1] + "\n";
      }
    });
    vars["nombre_chambre"] = txtCh.trim() || " ";

    // --- 5. EXECUTION DES REMPLACEMENTS SIMPLE ---
    for (let key in vars) {
      body.replaceText("{{" + key + "}}", vars[key] || " ");
      body.replaceText("{{ " + key + " }}", vars[key] || " "); // Sécurité pour les espaces
    }

    // --- 6. PLANNING TRIÉ ---
    let planning = [];
    const dateBase = DATES_FESTIVAL[jourShowTexte.split(' ')[0]] || "2026-07-24";

    if (vars["soundcheck_debut"]) {
      planning.push({ t: new Date(dateBase+"T"+vars["soundcheck_debut"]), c1: vars["soundcheck_debut"]+" > "+vars["soundcheck_fin"], c2: "SOUNDCHECK", c3: "", c4: "" });
    }
    if (vars["show_debut"]) {
      planning.push({ t: new Date(dateBase+"T"+vars["show_debut"]), c1: vars["show_debut"]+" > "+vars["show_fin"], c2: "SHOW", c3: "", c4: "" });
    }

    const dataRun = sheet.getRange("K17:S67").getDisplayValues();
    const vehicule = sheet.getRange("E11").getDisplayValue() || "Standard";
    dataRun.forEach(r => {
      const type = r[0].toLowerCase().trim();
      if ((type === "arrivée" || type === "départ") && r[4] !== "") {
        const dRun = DATES_FESTIVAL[r[3].toString().toUpperCase().trim().split(' ')[0]] || dateBase;
        planning.push({
          t: new Date(dRun + "T" + extraireHHMM(r[4])),
          c1: extraireHHMM(r[4]) + " > " + extraireHHMM(r[7]),
          c2: r[5] + " > " + r[8],
          c3: CONTACT_RUNS,
          c4: "Véhicule : " + vehicule
        });
      }
    });

    planning.sort((a, b) => a.t - b.t);
    injecterTableauPlanning(body, "{{TABLEAU_PLANNING}}", planning);

    // --- 7. PLACES & CONTACTS ---
    const dataPlaces = sheet.getRange("F17:H67").getDisplayValues();
    injecterTableauInvites(body, "places_seche", dataPlaces.filter(r => (r[0].toLowerCase().trim() === "seche" || r[0].toLowerCase().trim() === "sèche") && (r[1] !== "" || r[2] !== "")));
    injecterTableauInvites(body, "places_AAA", dataPlaces.filter(r => r[0].toUpperCase().trim() === "AAA" && (r[1] !== "" || r[2] !== "")));

    let nomF = "";
    if (nomStage.toLowerCase().includes("sound")) nomF = "Contacts_Sound_Stage";
    else if (nomStage.toLowerCase().includes("electro")) nomF = "Contacts_Electro_Stage";
    if (nomF) injecterTableauContacts(body, "{{tableau_contact}}", ssExterne, nomF);
    else body.replaceText("{{tableau_contact}}", " ");

    doc.saveAndClose();
    sheet.getRange("Z1").setValue(copie.getUrl());
    SpreadsheetApp.getUi().alert("✅ FDR terminée avec succès !");

  } catch (e) { SpreadsheetApp.getUi().alert("Erreur : " + e.toString()); }
}

// Menu 🚀 ADMIN EAD : saisie des identifiants (lien complet ou ID) et du contact runner. Vide = garder la valeur actuelle.
function configurerFeuilleDeRoute() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const champs = [
    [FDR_PROP.MODELE, "Lien du Google Doc modèle de feuille de route", true],
    [FDR_PROP.DOSSIER, "Lien du dossier Drive où ranger les feuilles de route", true],
    [FDR_PROP.HOTELS, "Lien du classeur BASE DE DONNÉES (Infos Hotels, Contacts_…_Stage)", true],
    [FDR_PROP.CONTACT_RUNS, "Contact runner affiché dans le planning (ex : Prénom NOM | +33 6 …, « | » = retour à la ligne)", false]
  ];
  for (const [cle, question, estId] of champs) {
    const actuel = props.getProperty(cle) ? "déjà renseigné" : "vide";
    const rep = ui.prompt("Feuille de route", question + "\nActuellement : " + actuel, ui.ButtonSet.OK_CANCEL);
    if (rep.getSelectedButton() !== ui.Button.OK) return;
    const texte = rep.getResponseText().trim();
    if (!texte) continue;
    if (estId) {
      const id = (texte.match(/[-\w]{25,}/) || [])[0];
      if (!id) { ui.alert("Lien ou ID non reconnu, valeur inchangée."); continue; }
      props.setProperty(cle, id);
    } else {
      props.setProperty(cle, texte.split("|").map(s => s.trim()).join("\n"));
    }
  }
  ui.alert("Feuille de route configurée.");
}

// --- FONCTIONS SUPPORTS ---

function injecterTableauPlanning(body, balise, planning) {
  const element = body.findText(balise);
  if (!element) return;
  const index = body.getChildIndex(element.getElement().getParent());
  body.replaceText(balise, "");
  if (planning.length > 0) {
    const table = body.insertTable(index + 1);
    planning.forEach(item => {
      const row = table.appendTableRow();
      const isBold = (item.c2 === "SHOW" || item.c2 === "SOUNDCHECK");
      row.appendTableCell(item.c1).getChild(0).asParagraph().setFontSize(9).setBold(isBold);
      row.appendTableCell(item.c2).getChild(0).asParagraph().setFontSize(9).setBold(isBold);
      row.appendTableCell(item.c3).getChild(0).asParagraph().setFontSize(8);
      row.appendTableCell(item.c4).getChild(0).asParagraph().setFontSize(8);
    });
    table.setBorderColor("#000000");
  }
}

function injecterTableauInvites(body, motCle, lignes) {
  const regex = "{{\\s*" + motCle + "\\s*}}";
  const element = body.findText(regex);
  if (!element) return;
  const index = body.getChildIndex(element.getElement().getParent());
  body.replaceText(regex, "");
  const table = body.insertTable(index + 1);
  const h = table.appendTableRow();
  h.appendTableCell("Nom (Last Name)").getChild(0).asParagraph().setBold(true).setFontSize(9);
  h.appendTableCell("Prénom (First Name)").getChild(0).asParagraph().setBold(true).setFontSize(9);
  for (let i = 0; i < 10; i++) {
    const r = table.appendTableRow();
    r.appendTableCell(i < lignes.length ? lignes[i][1] : "").getChild(0).asParagraph().setFontSize(8);
    r.appendTableCell(i < lignes.length ? lignes[i][2] : "").getChild(0).asParagraph().setFontSize(8);
  }
  table.setBorderColor("#000000").setColumnWidth(0, 220).setColumnWidth(1, 220);
}

function injecterTableauContacts(body, balise, ssExterne, nomFeuille) {
  const element = body.findText(balise);
  if (!element) return;
  const index = body.getChildIndex(element.getElement().getParent());
  body.replaceText(balise, "");
  const sheet = ssExterne.getSheetByName(nomFeuille);
  if (!sheet) return;
  const data = sheet.getDataRange().getDisplayValues();
  const table = body.insertTable(index + 1);
  data.forEach((l, i) => {
    const row = table.appendTableRow();
    l.forEach(cell => { row.appendTableCell(cell).getChild(0).asParagraph().setFontSize(9).setBold(i === 0); });
  });
  table.setBorderColor("#000000");
}

function extraireHHMM(v) {
  if (!v) return "00:00";
  const m = v.toString().match(/(\d{1,2}:\d{2})/);
  return m ? m[1] : v;
}