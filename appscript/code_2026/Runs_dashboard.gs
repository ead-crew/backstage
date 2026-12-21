// Ancienne version (lecture de _Recap Runs). Ne pas renommer en reconstruireDashboardRuns : ce nom est défini
// dans Dispatch_Dashboard.gs, et Apps Script ne garde qu'une des deux déclarations sans prévenir.
function reconstruireDashboardRuns2026() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const couleursParNom = couleursRunners_();
  const couleurs = {};
  Object.keys(couleursParNom).forEach(nom => (couleurs[nom.toUpperCase()] = couleursParNom[nom]));
  const dashSheet = ss.getSheetByName(CONFIG.SHEET_DASHBOARD_RUNS);
  const sourceSheet = ss.getSheetByName("_Recap Runs");
  
  if (!dashSheet || !sourceSheet) return;
  
  const START_ROW = 10; 
  const TOTAL_COLS = 18;
  const artistsMap = {}; 
  
  const formaterHeure = (h) => { 
    if (!h) return ""; 
    const match = String(h).match(/(\d{2}:\d{2})/); 
    return match ? match[1] : String(h); 
  };

  // 1. LECTURE DES RUNS ET SHOWS DEPUIS _RECAP RUNS (Lecture jusqu'à la colonne S pour capter le commentaire run de l'index 18)
  const runsData = sourceSheet.getRange("A2:S10000").getDisplayValues();

  for (let i = 0; i < runsData.length; i++) {
    const row = runsData[i];
    const nomArtiste = String(row[0]).trim(); 
    const typeLigne = String(row[1]).trim().toLowerCase(); 

    if (!nomArtiste && !row[1] && !row[2] && i > 150) {
      break;
    }

    if ((typeLigne !== "run" && typeLigne !== "show") || !nomArtiste) continue;

    if (!artistsMap[nomArtiste]) {
      artistsMap[nomArtiste] = {
        nom: nomArtiste,
        buckets: { ARR_AVION: [], ARR_TRAIN: [], ARR_SITE: [], DEP_SITE: [], DEP_AVION: [], DEP_TRAIN: [] }
      };
    }

    if (typeLigne === "show") continue;

    const sens = String(row[4]).trim().toLowerCase();      
    const typeRun = String(row[5]).trim().toLowerCase();   
    const horPickup = formaterHeure(row[8]).trim();        
    const lieuPickup = String(row[9]).trim();              
    const horDrop = formaterHeure(row[11]).trim();         
    const lieuDrop = String(row[12]).trim();               
    const nbPers = String(row[13]).trim();                 
    const runnerName = String(row[14]).trim();             
    const comment = String(row[16]).trim();                
    
    // Récupération de la colonne S (index 18)
    const commentRunS = String(row[18]).trim(); 

    const rConfig = couleurs[runnerName.toUpperCase()] || CONFIG_LOG.RUNNER_DEFAUT;
    
    // --- CONSTITUTION DE LA CHAINE DE CARACTÈRES AVEC [J-1] TOUT AU DEBUT ---
    let runStr = "";
    if (comment.toLowerCase().includes("[j-1]")) {
      runStr += "[J-1] ";
    }
    
    // Ajout des horaires, trajets et nombre de personnes
    runStr += `${horPickup} ${lieuPickup} ➔ ${horDrop} ${lieuDrop} || Nb : ${nbPers}`;
    
    // Ajout du commentaire de la colonne Q (index 16) s'il existe
    if (comment) {
      runStr += ` || ${comment}`;
    }
    
    // Ajout des informations du runner à la toute fin
    runStr += ` || Runner : ${rConfig.emoji} ${runnerName}`;
    // -----------------------------------------------------------------------

    let targetBucket = null;
    if (sens.startsWith("arriv") || sens.includes("in")) {
      if (typeRun === "avion") targetBucket = "ARR_AVION"; 
      else if (typeRun === "train") targetBucket = "ARR_TRAIN"; 
      else targetBucket = "ARR_SITE";
    } else if (sens.startsWith("départ") || sens.startsWith("depart") || sens.includes("out")) {
      if (typeRun === "site") targetBucket = "DEP_SITE"; 
      else if (typeRun === "avion") targetBucket = "DEP_AVION"; 
      else targetBucket = "DEP_TRAIN";
    }

    if (targetBucket) {
      artistsMap[nomArtiste].buckets[targetBucket].push({ text: runStr, color: rConfig.color });
    }
  }

  const uniqueArtists = Object.keys(artistsMap);
  if (uniqueArtists.length === 0) return;

  // 2. RECUPERATION DES EN-TÊTES SI L'ONGLET EXISTE
  const rawData = [];

  uniqueArtists.forEach(artKey => {
    const artData = artistsMap[artKey];
    const artSheet = ss.getSheetByName(artKey); 
    
    let stage = "", jourB9 = "", hotelI4 = "", contactFinal = "", showFinal = "", soundFinal = "", getInI10 = "", commRunsFinal = "", commLogesL5 = "", commAutresL7 = "";
    
    if (artSheet) {
      try {
        const bValues = artSheet.getRange("B3:B9").getValues(); 
        stage = String(bValues[3][0]).trim();  
        jourB9 = String(bValues[6][0]).trim(); 
        
        hotelI4 = String(artSheet.getRange("I4").getDisplayValue()).trim(); 
        
        const blocE = artSheet.getRange("E4:F9").getDisplayValues();
        const telE4 = String(blocE[0][0]).trim();     
        const contactE5 = String(blocE[1][0]).trim(); 
        contactFinal = (telE4 + "\n" + contactE5).trim(); 
        
        const showStart = formaterHeure(blocE[4][0]); 
        const showEnd = formaterHeure(blocE[4][1]);   
        showFinal = (showStart && showEnd) ? `${showStart} - ${showEnd}` : (showStart || showEnd); 
        
        const soundStart = formaterHeure(blocE[5][0]); 
        const soundEnd = formaterHeure(blocE[5][1]);   
        soundFinal = (soundStart && soundEnd) ? `${soundStart} - ${soundEnd}` : (soundStart || soundEnd); 

        const blocI = artSheet.getRange("I10:I12").getDisplayValues();
        getInI10 = formaterHeure(blocI[0][0]).trim();       
        const installI11 = formaterHeure(blocI[1][0]).trim();     

        const blocL = artSheet.getRange("L5:L7").getDisplayValues();
        commLogesL5 = String(blocL[0][0]).trim();  
        const commRunsL6 = String(blocL[1][0]).trim();   
        const baseCommAutresL7 = String(blocL[2][0]).trim();

        const langueL9 = String(artSheet.getRange("L9").getDisplayValue()).trim();
        if (langueL9) {
          commAutresL7 = `Langue : ${langueL9}` + (baseCommAutresL7 ? "\n" + baseCommAutresL7 : "");
        } else {
          commAutresL7 = baseCommAutresL7;
        }

        commRunsFinal = (commRunsL6 ? "\n" + commRunsL6 : "");
      } catch (err) {
        // En cas de cellule vide ou d'erreur sur l'onglet existant
      }
    }

    let jourPlusUn = "";
    if (jourB9.toLowerCase().includes("ven")) jourPlusUn = "Samedi";
    else if (jourB9.toLowerCase().includes("sam")) jourPlusUn = "Dimanche";
    else if (jourB9.toLowerCase().includes("dim")) jourPlusUn = "Lundi";

    rawData.push({
      jourTri: jourB9,
      rowValues: [
        artData.nom, stage, jourB9, hotelI4,                                     
        artData.buckets.ARR_AVION.map(r => r.text).join("\n"),   
        artData.buckets.ARR_TRAIN.map(r => r.text).join("\n"),   
        artData.buckets.ARR_SITE.map(r => r.text).join("\n"),    
        jourPlusUn,                                                              
        artData.buckets.DEP_SITE.map(r => r.text).join("\n"),    
        artData.buckets.DEP_AVION.map(r => r.text).join("\n"),   
        artData.buckets.DEP_TRAIN.map(r => r.text).join("\n"),   
        contactFinal, showFinal, soundFinal, getInI10, commRunsFinal, commLogesL5, commAutresL7
      ],
      bucketObjects: artData.buckets
    });
  });

  // 3. TRI ET INTERGATION AU DASHBOARD
  rawData.sort((a, b) => { 
    const getJ = (j) => {
      const txt = String(j).toLowerCase();
      if (txt.includes("ven")) return 1;
      if (txt.includes("sam")) return 2;
      if (txt.includes("dim")) return 3;
      return 4;
    }; 
    return getJ(a.jourTri) - getJ(b.jourTri); 
  });
  
  const lastRow = dashSheet.getLastRow(); 
  if (lastRow >= START_ROW) {
    dashSheet.getRange(START_ROW, 1, lastRow - (START_ROW - 1), TOTAL_COLS).clearContent().setFontColor("#000000");
  }
  
  const valuesToOutput = rawData.map(item => item.rowValues); 
  dashSheet.getRange(START_ROW, 1, valuesToOutput.length, TOTAL_COLS).setValues(valuesToOutput);

  // 4. COULEURS RICH TEXT
  rawData.forEach((item, index) => {
    const targetRow = START_ROW + index; 
    const cols = { ARR_AVION: 5, ARR_TRAIN: 6, ARR_SITE: 7, DEP_SITE: 9, DEP_AVION: 10, DEP_TRAIN: 11 };

    Object.keys(cols).forEach(key => {
      const runsInBucket = item.bucketObjects[key];
      if (runsInBucket && runsInBucket.length > 0) {
        const cellRange = dashSheet.getRange(targetRow, cols[key]);
        const fullText = item.rowValues[cols[key] - 1];
        
        let richTextBuilder = SpreadsheetApp.newRichTextValue().setText(fullText);
        let currentPos = 0;

        runsInBucket.forEach((runObj) => {
          let startIdx = currentPos;
          let endIdx = startIdx + runObj.text.length;
          let textStyle = SpreadsheetApp.newTextStyle().setForegroundColor(runObj.color).build();
          richTextBuilder.setTextStyle(startIdx, endIdx, textStyle);
          currentPos = endIdx + 1; 
        });

        cellRange.setRichTextValue(richTextBuilder.build());
      }
    });
  });

  dashSheet.getRange(START_ROW, 1, valuesToOutput.length, TOTAL_COLS).setWrap(true);
}