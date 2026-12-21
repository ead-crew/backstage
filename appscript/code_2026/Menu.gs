/**
 * MENU UNIQUE ADMIN
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🚀 ADMIN EAD')
      .addItem('🔄 Reconstruction Totale Recaps', 'RECONSTRUIRE_TOUT')
      .addSeparator()
      .addItem('🪧​ Mettre à jour Global Runs', 'compilerGlobalRuns')
      .addSeparator()
      .addItem('⚙️ Configurer la feuille de route', 'configurerFeuilleDeRoute')
      .addToUi();
  ui.createMenu('🎪 LOGES')
    .addItem('👤 1. Générer/Mettre à jour les fichiers SOLOS', 'générerTousLesRidersSolo')
    .addItem('📚 2. Fusionner les Solos en un fichier GLOBAL', 'fusionnerRidersEnGlobal')
    .addSeparator()
    .addItem('🎯 Générer uniquement l\'Artiste Actuel (Solo)', 'générerRiderArtisteActuel')
    .addToUi();
  ui.createMenu('🚖 RUNS')
      .addItem('📆​​ Générer Planning Individuel Runners', 'genererPlanningRunners')
      .addItem('📚​ Générer Dashboard Général des Runners', 'reconstruireDashboardRuns2026')
    .addToUi();
  ui.createMenu('🤖 Dispatch Runner')
    .addItem('🚀 Mise à Jour Menus Déroulants après Ajout Indispo Manuel', 'rafraichirTousLesMenusRunner')
    .addToUi();
}