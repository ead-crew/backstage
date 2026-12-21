// // =========================================================================
// // 1. CONFIGURATION GLOBALE DU DISPATCH
// // =========================================================================
// const CONFIG_DISPATCH = {
//   ONGLET_RECAP: "_Recap Runs",       
//   ONGLET_DISPOS: "_Dispos_Runners",  
//   LIEU_CENTRAL: "EAD",              
//   TEMPS_TRAJET_STANDARD: 20,        // Trajet à vide (en minutes)
//   TAMPON_SECURITE: 15,              // Repos obligatoire entre 2 trajets
//   POIDS_ENCHAINEMENT: 10            
// };

// const COLONNES_RECAP = {
//   JOUR: 1,         // Colonne A : Jour du Run
//   STATUT_FLUX: 2,  // Colonne B : Doit être égal à "Run" pour être attribué
//   DEBUT: 3,        // Colonne C : Horaire Pick-up (Début)
//   PICKUP: 4,       // Colonne D : Lieu de départ
//   FIN: 5,          // Colonne E : Horaire Drop-off (Fin)
//   DROPOFF: 6,      // Colonne F : Lieu d'arrivée
//   RUNNER: 8        // Colonne H : Nom du Runner
// };


// // =========================================================================
// // 3. ALGORITHME PRINCIPAL
// // =========================================================================
// function optimiserEtAssignerRunners() {
//   const ss = SpreadsheetApp.getActiveSpreadsheet();
//   const sheetRecap = ss.getSheetByName(CONFIG_DISPATCH.ONGLET_RECAP);
//   const sheetDispos = ss.getSheetByName(CONFIG_DISPATCH.ONGLET_DISPOS);
  
//   if (!sheetRecap || !sheetDispos) {
//     SpreadsheetApp.getUi().alert("Erreur : Impossible de trouver l'onglet '" + CONFIG_DISPATCH.ONGLET_RECAP + "' ou '" + CONFIG_DISPATCH.ONGLET_DISPOS + "'.");
//     return;
//   }

//   // A. Charger les Runners
//   const dataDispos = sheetDispos.getDataRange().getValues();
//   let runnersRoster = [];
  
//   for (let i = 1; i < dataDispos.length; i++) {
//     if (!dataDispos[i][0]) continue; // Saute si pas de nom
    
//     let listePauses = [];
//     let textePauses = String(dataDispos[i][4] || "").trim(); // Col E
    
//     if (textePauses !== "") {
//       let segments = textePauses.split(/[,;]/);
//       segments.forEach(seg => {
//         let heures = seg.trim().split("-");
//         if (heures.length === 2) {
//           listePauses.push({
//             debut: convertirEnMinutesDeLaJournee(heures[0].trim()),
//             fin: convertirEnMinutesDeLaJournee(heures[1].trim())
//           });
//         }
//       });
//     }

//     let jourRunner = dataDispos[i][1] ? String(dataDispos[i][1]).trim().toUpperCase() : "TOUS";
//     let debutService = dataDispos[i][2] ? convertirEnMinutesDeLaJournee(dataDispos[i][2]) : null;
//     let finService = dataDispos[i][3] ? convertirEnMinutesDeLaJournee(dataDispos[i][3]) : null;

//     if (debutService !== null && finService !== null && finService < debutService) {
//       finService += 1440; // Gestion horaires de nuit (+24h)
//     }

//     runnersRoster.push({
//       nom: String(dataDispos[i][0]).trim().toUpperCase(),    
//       jour: jourRunner,                                      
//       debutService: debutService,                            
//       finService: finService,                                
//       pauses: listePauses,
//       preference: dataDispos[i][5] || "Aucune",              
//       historiqueRuns: [] 
//     });
//   }

//   // B. Charger le Récap des Runs
//   const dataRuns = sheetRecap.getDataRange().getValues();
//   let listeRunsAAssigner = [];
  
//   for (let i = 1; i < dataRuns.length; i++) {
//     // CONDITION IMPÉRATIVE : On ne traite QUE les lignes où la colonne B vaut "Run"
//     let typeFlux = String(dataRuns[i][COLONNES_RECAP.STATUT_FLUX - 1] || "").trim().toUpperCase();
//     if (typeFlux !== "RUN") continue; // Saute la ligne si c'est un repas, hôtel, loges, etc.

//     if (!dataRuns[i][COLONNES_RECAP.DEBUT - 1] || !dataRuns[i][COLONNES_RECAP.JOUR - 1]) continue;
    
//     let jourRun = String(dataRuns[i][COLONNES_RECAP.JOUR - 1]).trim().toUpperCase();
//     let rawRunner = dataRuns[i][COLONNES_RECAP.RUNNER - 1];
//     let runnerFixe = rawRunner ? String(rawRunner).trim().toUpperCase() : "";
    
//     let minDebut = convertirEnMinutesDeLaJournee(dataRuns[i][COLONNES_RECAP.DEBUT - 1]);
//     let minFin = convertirEnMinutesDeLaJournee(dataRuns[i][COLONNES_RECAP.FIN - 1]);
//     let pickup = String(dataRuns[i][COLONNES_RECAP.PICKUP - 1]).trim();
//     let dropoff = String(dataRuns[i][COLONNES_RECAP.DROPOFF - 1]).trim();
    
//     if (minFin < minDebut) {
//       minFin += 1440;
//     }

//     let debutBlocage = minDebut;
//     let finBlocage = minFin;
    
//     if (pickup === CONFIG_DISPATCH.LIEU_CENTRAL) {
//       finBlocage += CONFIG_DISPATCH.TEMPS_TRAJET_STANDARD;
//     } else if (dropoff === CONFIG_DISPATCH.LIEU_CENTRAL) {
//       debutBlocage -= CONFIG_DISPATCH.TEMPS_TRAJET_STANDARD;
//     } else {
//       debutBlocage -= CONFIG_DISPATCH.TEMPS_TRAJET_STANDARD;
//       finBlocage += CONFIG_DISPATCH.TEMPS_TRAJET_STANDARD;
//     }

//     if (runnerFixe !== "" && runnerFixe !== "UNDEFINED") {
//       let rObjet = runnersRoster.find(r => r.nom === runnerFixe && (r.jour === jourRun || r.jour === "TOUS"));
//       if (rObjet) {
//         rObjet.historiqueRuns.push({ debutBlocage: debutBlocage, finBlocage: finBlocage });
//       }
//     } 
//     else {
//       listeRunsAAssigner.push({
//         ligneSheet: i + 1,
//         jour: jourRun,
//         pickup: pickup,
//         dropoff: dropoff,
//         debutBlocage: debutBlocage,
//         finBlocage: finBlocage
//       });
//     }
//   }

//   // Tri chronologique des runs filtrés
//   listeRunsAAssigner.sort((a, b) => a.debutBlocage - b.debutBlocage);

//   // C. MATCHING
//   let assignationsEffectuees = 0;

//   for (let run of listeRunsAAssigner) {
//     let meilleurRunner = null;
//     let meilleurScore = -1000;

//     for (let runner of runnersRoster) {
//       if (runner.jour !== "TOUS" && runner.jour !== run.jour) continue;
//       if (runner.debutService !== null && run.debutBlocage < runner.debutService) continue;
//       if (runner.finService !== null && run.finBlocage > runner.finService) continue;
      
//       let enPause = false;
//       for (let pause of runner.pauses) {
//         if (!(run.finBlocage <= pause.debut || run.debutBlocage >= pause.fin)) {
//           enPause = true;
//           break;
//         }
//       }
//       if (enPause) continue; 
      
//       let enConflit = false;
//       for (let creneau of runner.historiqueRuns) {
//         let finAvecTampon = creneau.finBlocage + CONFIG_DISPATCH.TAMPON_SECURITE;
//         let debutAvecTampon = creneau.debutBlocage - CONFIG_DISPATCH.TAMPON_SECURITE;

//         if (!(run.finBlocage <= debutAvecTampon || run.debutBlocage >= finAvecTampon)) {
//           enConflit = true;
//           break;
//         }
//       }
//       if (enConflit) continue;

//       let score = 0;
//       if (runner.historiqueRuns.length > 0) {
//         let derniersRuns = runner.historiqueRuns.filter(r => r.finBlocage <= run.debutBlocage);
//         if (derniersRuns.length > 0) {
//           derniersRuns.sort((a, b) => b.finBlocage - a.finBlocage);
//           let tempsAttenteMin = run.debutBlocage - derniersRuns[0].finBlocage;
          
//           if (tempsAttenteMin < 180) { 
//             score += (180 - tempsAttenteMin) / CONFIG_DISPATCH.POIDS_ENCHAINEMENT;
//           }
//         }
//       } else {
//         score += 5; 
//       }

//       if (runner.debutService !== null) {
//         let heureH = Math.floor(run.debutBlocage / 60) % 24;
//         if (runner.preference === "Debut" && heureH < 12) score += 15;
//         if (runner.preference === "Fin" && heureH >= 18) score += 15;
//       }

//       if (score > meilleurScore) {
//         meilleurScore = score;
//         meilleurRunner = runner;
//       }
//     }

//     if (meilleurRunner) {
//       sheetRecap.getRange(run.ligneSheet, COLONNES_RECAP.RUNNER).setValue(meilleurRunner.nom);
//       meilleurRunner.historiqueRuns.push({
//         debutBlocage: run.debutBlocage,
//         finBlocage: run.finBlocage
//       });
//       assignationsEffectuees++;
//     }
//   }

//   SpreadsheetApp.getUi().alert("🤖 Optimisation terminée !\n\n" + assignationsEffectuees + " trajets de type 'Run' ont été attribués avec succès.");
// }

// // =========================================================================
// // 4. NETTOYAGE ET CONVERTISSEURS
// // =========================================================================
// function viderTousLesRunners() {
//   const ui = SpreadsheetApp.getUi();
//   const reponse = ui.alert('🗑️ Reset', 'Vider TOUS les runners non fixés obligatoirement sur les lignes de type "Run" ?', ui.ButtonSet.YES_NO);
//   if (reponse !== ui.Button.YES) return;
  
//   const sheetRecap = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG_DISPATCH.ONGLET_RECAP);
//   const derniereLigne = sheetRecap.getLastRow();
//   if (derniereLigne < 2) return;
  
//   const dataRuns = sheetRecap.getDataRange().getValues();
  
//   // Nettoyage intelligent : On ne vide que les lignes qui correspondent à un "Run"
//   for (let i = 1; i < derniereLigne; i++) {
//     let typeFlux = String(dataRuns[i][COLONNES_RECAP.STATUT_FLUX - 1] || "").trim().toUpperCase();
//     if (typeFlux === "RUN") {
//       sheetRecap.getRange(i + 1, COLONNES_RECAP.RUNNER).clearContent();
//     }
//   }
//   ui.alert("✨ Terminé !");
// }

// function convertirEnMinutesDeLaJournee(valeur) {
//   if (valeur instanceof Date) {
//     return (valeur.getHours() * 60) + valeur.getMinutes();
//   }
  
//   let texte = String(valeur).trim();
//   let parties = texte.split(":");
//   if (parties.length >= 2) {
//     let h = parseInt(parties[0], 10);
//     let m = parseInt(parties[1], 10);
//     if (!isNaN(h) && !isNaN(m)) {
//       return (h * 60) + m;
//     }
//   }
//   return 0;
// }