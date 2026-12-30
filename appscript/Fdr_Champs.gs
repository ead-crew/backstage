/**
 * FDR ARTISTE - DÉFINITION DU FORMULAIRE (source unique : page fdr.html, validation serveur, PDF, Word).
 * Types : texte | zone | nombre | heure | date | choix (options) | liste (colonnes) | menu (repas de l'inventaire).
 * Chaque section reçoit en plus un champ « commentaire ».
 */

function fdrC_(cle, fr, en, type, plus) {
  return Object.assign({ cle: cle, fr: fr, en: en, type: type || "texte" }, plus || {});
}

const FDR_OUI_NON = [["oui", "Oui", "Yes"], ["non", "Non", "No"]];

function fdrSchema_() {
  const C = fdrC_;
  const choix = (cle, fr, en, options) => C(cle, fr, en, "choix", { options: options });
  const liste = (cle, fr, en, colonnes, max) => C(cle, fr, en, "liste", { colonnes: colonnes, max: max || 30 });
  const sections = [
    { cle: "equipe", fr: "Équipe", en: "Team", champs: [
      C("contact_nom", "Contact principal sur place", "Main contact on site"),
      C("contact_tel", "Son téléphone (WhatsApp)", "Phone (WhatsApp)"),
      C("contact_email", "Son email", "Email"),
      C("nb_personnes", "Nombre de personnes", "Number of people", "nombre"),
      liste("membres", "Membres de l'équipe", "Team members", [C("nom", "Nom et prénom", "Full name"), C("role", "Rôle", "Role"), C("tel", "Téléphone", "Phone")])
    ] },
    { cle: "transport", fr: "Transports", en: "Transport", champs: [
      liste("trajets", "Arrivées et départs", "Arrivals and departures", [
        choix("sens", "Sens", "Direction", [["arrivee", "Arrivée", "Arrival"], ["depart", "Départ", "Departure"]]),
        choix("mode", "Mode", "By", [["avion", "Avion", "Plane"], ["train", "Train", "Train"], ["voiture", "Voiture", "Car"], ["autre", "Autre", "Other"]]),
        C("numero", "N° vol / train", "Flight / train no."), C("date", "Date", "Date", "date"), C("heure", "Heure", "Time", "heure"),
        C("lieu", "Gare / aéroport / adresse", "Station / airport / address"), C("pax", "Personnes", "People", "nombre")], 20),
      choix("besoin_runs", "Avez-vous besoin de navettes ?", "Do you need shuttles?", FDR_OUI_NON),
      C("runs_demandes", "Navettes souhaitées (quand, d'où, vers où)", "Requested shuttles (when, from, to)", "zone"),
      C("bagages", "Bagages et matériel volumineux", "Luggage and bulky gear", "zone")
    ] },
    { cle: "repas", fr: "Repas", en: "Meals", champs: [
      C("menu", "Choix des repas (quantités)", "Meal choices (quantities)", "menu"),
      C("heure", "Heure souhaitée", "Preferred time", "heure"),
      C("allergies", "Allergies (précisez qui)", "Allergies (say who)", "zone"),
      C("regimes", "Régimes (végétarien, vegan, halal...)", "Diets (vegetarian, vegan, halal...)", "zone")
    ] },
    { cle: "catering", fr: "Catering et boissons", en: "Catering and drinks", champs: [
      C("boissons", "Boissons souhaitées (avec quantités)", "Drinks (with quantities)", "zone"),
      C("snacks", "Catering en loge", "Dressing room catering", "zone")
    ] },
    { cle: "technique", fr: "Technique et scène", en: "Stage and technical", champs: [
      C("soundcheck_min", "Temps nécessaire pour le soundcheck (minutes)", "Time needed for soundcheck (minutes)", "nombre", { suggestions: [15, 30, 45, 60, 90], siSansSoundcheck: true }),
      liste("apporte", "Matériel que vous apportez", "Gear you bring", [C("objet", "Matériel", "Item"), C("qte", "Qté", "Qty", "nombre")]),
      liste("demande", "Matériel demandé sur scène", "Gear requested on stage", [C("objet", "Matériel", "Item"), C("qte", "Qté", "Qty", "nombre"), C("note", "Précision", "Note")]),
      C("patch", "Patch / liste des entrées", "Patch / input list", "zone"),
      C("son", "Son et retours", "Sound and monitoring", "zone"),
      C("lumiere_video", "Lumière et vidéo", "Lights and video", "zone"),
      C("electricite", "Électricité (prises, puissance)", "Power needs", "zone")
    ] },
    { cle: "loge", fr: "Loge", en: "Dressing room", champs: [
      C("serviettes", "Serviettes (scène et loge)", "Towels (stage and room)", "nombre"),
      choix("miroir", "Miroir", "Mirror", FDR_OUI_NON),
      choix("portant", "Portant à vêtements", "Clothes rack", FDR_OUI_NON),
      C("besoins", "Besoins particuliers (accessibilité, enfants, animaux...)", "Special needs (access, children, pets...)", "zone")
    ] },
    { cle: "hotel", fr: "Hôtel", en: "Hotel", champs: [
      choix("besoin", "Avez-vous besoin d'un hébergement ?", "Do you need accommodation?", FDR_OUI_NON),
      liste("chambres", "Chambres", "Rooms", [
        choix("type", "Type", "Type", [["simple", "Simple", "Single"], ["double", "Double", "Double"], ["twin", "Twin", "Twin"]]),
        C("occupants", "Occupants", "Guests"), C("arrivee", "Arrivée", "Check-in", "date"), C("depart", "Départ", "Check-out", "date")], 10),
      C("tardif", "Arrivée tardive (heure)", "Late check-in (time)", "heure")
    ] },
    { cle: "invites", fr: "Invités", en: "Guests", champs: [
      liste("personnes", "Invités", "Guest list", [C("nom", "Nom", "Last name"), C("prenom", "Prénom", "First name"),
        choix("acces", "Accès", "Access", [["entree", "Entrée", "Entry"], ["backstage", "Backstage", "Backstage"]])])
    ] },
    { cle: "vehicules", fr: "Véhicules", en: "Vehicles", champs: [
      liste("liste", "Véhicules et parking", "Vehicles and parking", [C("plaque", "Immatriculation", "Plate"), C("type", "Type / gabarit", "Type / size")], 10),
      choix("parking", "Parking nécessaire ?", "Parking needed?", FDR_OUI_NON)
    ] },
    { cle: "medias", fr: "Médias et merchandising", en: "Media and merchandising", champs: [
      choix("photo", "Photos autorisées", "Photos allowed", FDR_OUI_NON),
      choix("captation", "Captation vidéo autorisée", "Video recording allowed", FDR_OUI_NON),
      choix("interviews", "Disponible pour des interviews", "Available for interviews", FDR_OUI_NON),
      C("conditions", "Conditions (médias)", "Conditions (media)", "zone"),
      C("merch", "Merchandising (stand, personne sur place...)", "Merchandising (booth, seller...)", "zone")
    ] }
  ];
  sections.forEach(s => s.champs.push(C("commentaire", "Commentaire", "Comment", "zone")));
  return sections;
}

// ---------- Validation (fonctions pures, testées : firebase/tests/fdr.test.mjs) ----------

function fdrValeur_(champ, v) {
  const texte = (x, max) => String(x === null || x === undefined ? "" : x).replace(/\r/g, "").trim().slice(0, max);
  switch (champ.type) {
    case "zone": return texte(v, 2000);
    case "nombre": { const t = texte(v, 6); return /^\d{1,4}$/.test(t) ? t : ""; }
    case "heure": { const t = texte(v, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : ""; }
    case "date": { const t = texte(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : ""; }
    case "choix": return champ.options.some(o => o[0] === v) ? v : "";
    case "liste":
      return (Array.isArray(v) ? v : []).slice(0, champ.max).map(ligne => {
        const l = {};
        champ.colonnes.forEach(c => (l[c.cle] = fdrValeur_(c, ligne && ligne[c.cle])));
        return l;
      }).filter(l => Object.keys(l).some(k => l[k] !== ""));
    case "menu":
      return (Array.isArray(v) ? v : []).slice(0, 100)
        .map(x => ({ nom: texte(x && x.nom, 150), service: texte(x && x.service, 10), qte: fdrValeur_({ type: "nombre" }, x && x.qte) }))
        .filter(x => x.nom && Number(x.qte) > 0);
    default: return texte(v, 200);
  }
}

// Ne garde que les champs connus de la section.
function fdrValider_(section, valeurs) {
  const res = {};
  section.champs.forEach(c => (res[c.cle] = fdrValeur_(c, (valeurs || {})[c.cle])));
  return res;
}

function fdrAUnSoundcheck_(texte) {
  return /\d{1,2}\s*[:h]\s*\d{2}/.test(String(texte || ""));
}

// Le champ « temps de soundcheck » n'est proposé que si la fiche n'a aucun horaire.
function fdrSchemaPour_(soundcheck) {
  const avec = fdrAUnSoundcheck_(soundcheck);
  return fdrSchema_().map(s => Object.assign({}, s, { champs: s.champs.filter(c => !(avec && c.siSansSoundcheck)) }));
}

// Durée en minutes d'un créneau « 16:00 - 16:45 » (0 si incomplet).
function fdrDureeCreneau_(texte) {
  const h = String(texte || "").match(/\d{1,2}\s*[:h]\s*\d{2}/g);
  if (!h || h.length < 2) return 0;
  const min = t => { const p = t.split(/[:h]/); return Number(p[0]) * 60 + Number(p[1]); };
  return (min(h[1]) - min(h[0]) + 1440) % 1440;
}

// Date limite « AAAA-MM-JJ » incluse ; « aujourdhui » au même format (heure de Paris).
function fdrLimiteDepassee_(limite, aujourdhui) {
  return !!limite && aujourdhui > limite;
}
