/**
 * EXPORTS - FEUILLE DE ROUTE (FDR) BILINGUE ET RIDERS PAPIER
 * Lot 3. Tout est généré par le code (aucun modèle Google Doc) à partir des mêmes données que l'appli
 * (expDonnees_ : fiches artistes, runs, hôtels, crew). Réutilise les outils de Exports_Serveur.gs.
 * - expRecapFdr_({ sheet })      : récap texte FR/EN d'un artiste (panneau du dispatch)
 * - expFdr_({ sheet | jour })    : Google Doc + PDF, une page par artiste
 * - expRiders_({ sheet | jour }) : riders papier par catégorie (matériel compris), une page par artiste
 * Vol ou train : numéro saisi dans le commentaire du run (« Vol AF1234 », « Train 6201 »), sans changer la fiche.
 */

// [français, anglais]
const FDR_T = {
  fdr: ["Feuille de route", "Itinerary"],
  planning: ["Planning", "Schedule"],
  jour: ["Jour", "Day"],
  heure: ["Heure", "Time"],
  evenement: ["Événement", "Event"],
  details: ["Détails", "Details"],
  soundcheck: ["Soundcheck", "Soundcheck"],
  show: ["Show", "Show"],
  getIn: ["Arrivée technique (get in)", "Get in"],
  installation: ["Installation", "Setup"],
  backstage: ["Accès backstage", "Backstage access"],
  runs: ["Transports (runs)", "Transfers (runs)"],
  aucunRun: ["Aucun run prévu pour l'instant.", "No transfer planned yet."],
  de: ["De", "From"],
  vers: ["Vers", "To"],
  arrivee: ["arrivée vers", "arrival around"],
  pers: ["pers.", "pax"],
  runner: ["Runner", "Driver"],
  aConfirmer: ["à confirmer", "to be confirmed"],
  hotel: ["Hébergement", "Accommodation"],
  repas: ["Repas", "Meals"],
  plat: ["Plat", "Dish"],
  qte: ["Qté", "Qty"],
  commentaire: ["Commentaire", "Comment"],
  invites: ["Invités", "Guests"],
  type: ["Type", "Type"],
  nom: ["Nom", "Last name"],
  prenom: ["Prénom", "First name"],
  contacts: ["Contacts", "Contacts"],
  contactArtiste: ["Contact artiste", "Artist contact"],
  responsableRuns: ["Responsable runs", "Transport coordinator"],
  infos: ["Informations", "Information"],
  loge: ["Loge", "Dressing room"],
  vehicules: ["Véhicules", "Vehicles"],
  prepare: ["Préparé", "Done"],
  produit: ["Produit", "Product"],
  rider: ["Rider", "Rider"]
};
const FDR_CATEGORIES_NOMS = {
  CATERING: ["Catering", "Catering"], DRINK: ["Boissons", "Drinks"], REPAS: ["Repas", "Meals"],
  "MATÉRIEL": ["Matériel", "Equipment"], FOURNITURE: ["Fournitures", "Supplies"], LOGE: ["Loge", "Dressing room"], HOTEL: ["Hôtel", "Hotel"]
};

function fdrBi_(cle) {
  const t = FDR_T[cle];
  return t[0] === t[1] ? t[0] : t[0] + " / " + t[1];
}

// « Vol AF1234 », « train 6201 » dans le commentaire d'un run -> { type, num, url } (même règle que dispatch.js)
const FDR_RE_TRANSPORT = /\b(vol|flight|train)\s*[:#]?\s*((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{1,4}|\d{3,5})\b/i;
function expTransport_(commentaire) {
  const m = String(commentaire || "").match(FDR_RE_TRANSPORT);
  if (!m) return null;
  const vol = /^(vol|flight)$/i.test(m[1]);
  const num = m[2].replace(/\s+/g, "").toUpperCase();
  return {
    type: vol ? "Vol / Flight" : "Train", num,
    url: vol ? "https://www.flightaware.com/live/flight/" + num : "https://www.google.com/search?q=" + encodeURIComponent("train " + num + " SNCF retard")
  };
}

// Artistes concernés : un artiste (sheet), un jour, sinon tous.
function expSelection_(d, req) {
  let liste = d.artistes;
  if (req && req.sheet) liste = liste.filter(a => a.sheet === req.sheet);
  else if (req && req.jour) liste = liste.filter(a => expCleJour_(a.jourShow) === req.jour);
  return liste.slice().sort((x, y) => expOrdreJour_(x.jourShow) - expOrdreJour_(y.jourShow) || x.nom.localeCompare(y.nom));
}

function expOrdreJour_(texte) {
  const i = Object.keys(DISP_CFG.JOURS_FESTIVAL).indexOf(expCleJour_(texte));
  return i === -1 ? 99 : i;
}

function expPortee_(d, req, liste) {
  if (req && req.sheet) return liste.length ? liste[0].nom : "";
  return req && req.jour ? req.jour : "tous les artistes";
}

// Hors de la ligne de l'heure : « 22:45 - 00:00 » -> « 22:45 »
function expDebut_(plage) {
  const m = String(plage || "").match(/\d{1,2}:\d{2}/);
  return m ? m[0] : "";
}

// ==========================================
// CONTENU D'UNE FDR
// ==========================================

function expFdrContenu_(d, a) {
  const cleShow = expCleJour_(a.jourShow);
  const evenements = [];
  const ajout = (cle, plage, libelle) => {
    if (expDebut_(plage)) evenements.push({ jour: cleShow, heure: plage, tri: expMinutes_(plage), libelle, gras: true });
  };
  ajout("soundcheck", a.soundcheck, fdrBi_("soundcheck"));
  ajout("show", a.show, fdrBi_("show"));
  ajout("getIn", a.getIn, fdrBi_("getIn"));
  ajout("installation", a.installation, fdrBi_("installation"));
  ajout("backstage", a.backstage, fdrBi_("backstage"));

  const runs = d.runs.filter(r => r.statut !== DISP_CFG.STATUT_ANNULE && r.artistes.some(x => x.sheet === a.sheet))
    .sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15) || String(x.pu).localeCompare(String(y.pu)));
  const lignesRuns = runs.map(r => {
    const runner = d.runners.find(x => x.nom === r.runner);
    const vide = !r.runner || r.runner === DISP_CFG.RUNNER_A_ATTRIBUER;
    const t = expTransport_(r.commentaire);
    return {
      jour: r.jour, pu: r.pu || "", do: r.do || "", de: expLieu_(r.lieuPu), vers: expLieu_(r.lieuDo), pax: r.pax || "",
      sens: r.sens, transport: t,
      runner: vide ? FDR_T.aConfirmer[0] + " / " + FDR_T.aConfirmer[1] : r.runner,
      tel: !vide && runner && runner.tel ? expTelWhatsapp_(runner.tel) : ""
    };
  });
  lignesRuns.forEach(r => evenements.push({
    jour: r.jour, heure: r.pu, tri: expMinutes_(r.pu),
    libelle: (r.sens === "Départ" ? "Départ / Departure" : "Arrivée / Arrival") + " : " + r.de + " → " + r.vers,
    gras: false
  }));
  evenements.sort((x, y) => expOrdreJour_(x.jour) - expOrdreJour_(y.jour) || x.tri - y.tri);

  const infosHotel = (d.loges && d.loges.hotels && d.loges.hotels[a.hotel]) || [];
  const repas = (a.rider || []).filter(p => p.cat === "REPAS").sort((x, y) => expMinutes_(x.heure) - expMinutes_(y.heure));
  const resp = expResponsableRuns_(d);
  const remarques = [a.comRuns, a.comLoges, a.autres].filter(Boolean);
  return { a, evenements, runs: lignesRuns, hotel: a.hotel, infosHotel, repas, invites: a.invitations || [], resp, remarques };
}

function expJourCourt_(cle) {
  if (!cle) return "";
  const iso = DISP_CFG.JOURS_FESTIVAL[cle];
  if (!iso) return cle;
  const p = iso.split("-");
  return cle.slice(0, 3) + " " + p[2] + "/" + p[1];
}

// ==========================================
// RÉCAP TEXTE (dispatch)
// ==========================================

function expRecapFdr_(req) {
  const d = expDonnees_();
  const a = d.artistes.find(x => x.sheet === req.sheet);
  if (!a) return { ok: false, message: "Fiche introuvable : " + req.sheet };
  const c = expFdrContenu_(d, a);
  const L = [];
  L.push(fdrBi_("fdr").toUpperCase() + " – " + a.nom + " (" + DISP_CFG.NOM_FESTIVAL + ")");
  L.push([a.stage, a.jourShow, a.loge && fdrBi_("loge") + " " + a.loge].filter(Boolean).join(" · "));
  L.push("", fdrBi_("planning").toUpperCase());
  c.evenements.forEach(e => L.push("• " + [expJourCourt_(e.jour), e.heure].filter(Boolean).join(" ") + " – " + e.libelle));
  if (!c.evenements.length) L.push("–");
  L.push("", fdrBi_("runs").toUpperCase());
  c.runs.forEach(r => {
    L.push("• " + expJourCourt_(r.jour) + " " + (r.pu || "?") + " – " + r.de + " → " + r.vers + (r.do ? " (" + FDR_T.arrivee[0] + " " + r.do + " / " + FDR_T.arrivee[1] + " " + r.do + ")" : ""));
    L.push("   " + [r.pax && r.pax + " " + fdrBi_("pers"), FDR_T.runner[0] + "/" + FDR_T.runner[1] + " : " + r.runner + (r.tel ? " – " + r.tel : ""),
      r.transport && r.transport.type + " " + r.transport.num].filter(Boolean).join(" · "));
  });
  if (!c.runs.length) L.push(FDR_T.aucunRun[0] + " / " + FDR_T.aucunRun[1]);
  if (c.hotel) {
    L.push("", fdrBi_("hotel").toUpperCase(), c.hotel);
    c.infosHotel.forEach(p => L.push("   " + p[0] + " : " + p[1]));
  }
  if (c.repas.length) {
    L.push("", fdrBi_("repas").toUpperCase());
    c.repas.forEach(p => L.push("• " + [p.heure, p.produit, p.qte && "x" + p.qte, p.com && "(" + p.com + ")"].filter(Boolean).join(" ")));
  }
  if (c.invites.length) {
    L.push("", fdrBi_("invites").toUpperCase());
    c.invites.forEach(i => L.push("• " + [i.type, i.prenom, i.nom, i.com && "(" + i.com + ")"].filter(Boolean).join(" ")));
  }
  const contacts = [];
  if (a.tel || a.infosContact) contacts.push(fdrBi_("contactArtiste") + " : " + [a.infosContact, a.tel].filter(Boolean).join(" – "));
  if (c.resp) contacts.push(fdrBi_("responsableRuns") + " : " + c.resp.nom + (c.resp.tel ? " – " + expTelWhatsapp_(c.resp.tel) : ""));
  if (contacts.length) L.push("", fdrBi_("contacts").toUpperCase());
  contacts.forEach(x => L.push(x));
  return { ok: true, texte: L.join("\n"), artiste: a.nom };
}

// ==========================================
// DOCUMENT FDR
// ==========================================

function expFdr_(req) {
  const d = expDonnees_();
  const liste = expSelection_(d, req);
  if (!liste.length) return { ok: false, message: "Aucun artiste pour cette sélection." };
  return expCreerDoc_("FDR " + DISP_CFG.NOM_FESTIVAL + " " + expPortee_(d, req, liste), corps => {
    liste.forEach((a, i) => {
      const c = expFdrContenu_(d, a);
      if (i) corps.appendPageBreak();
      expTitre_(corps, i, fdrBi_("fdr") + " · " + a.nom);
      expSousTitre_(corps, [DISP_CFG.NOM_FESTIVAL, a.stage, a.jourShow, a.loge && fdrBi_("loge") + " " + a.loge].filter(Boolean).join(" · ") + " · " + expMaintenant_());

      expSection_(corps, "planning");
      if (c.evenements.length) {
        const t = expTable_(corps, [fdrBi_("jour"), fdrBi_("heure"), fdrBi_("evenement")],
          c.evenements.map(e => [expJourCourt_(e.jour), e.heure, e.libelle]), [70, 90, 340]);
        c.evenements.forEach((e, k) => { if (e.gras) t.getRow(k + 1).editAsText().setBold(true); });
      } else corps.appendParagraph("–");

      expSection_(corps, "runs");
      if (c.runs.length) {
        expTable_(corps, [fdrBi_("jour"), fdrBi_("heure"), fdrBi_("de") + " → " + fdrBi_("vers"), "Runner / Driver"],
          c.runs.map(r => [expJourCourt_(r.jour), r.pu + (r.do ? "\n→ " + r.do : ""),
            r.de + " → " + r.vers + (r.pax ? "\n" + r.pax + " " + fdrBi_("pers") : "") + (r.transport ? "\n" + r.transport.type + " " + r.transport.num : ""),
            r.runner + (r.tel ? "\n" + r.tel : "")]), [65, 70, 220, 145]);
      } else corps.appendParagraph(FDR_T.aucunRun[0] + " / " + FDR_T.aucunRun[1]);

      if (c.hotel) {
        expSection_(corps, "hotel");
        expTable_(corps, [c.hotel, ""], c.infosHotel.map(p => [p[0], p[1]]), [150, 350]);
      }
      if (c.repas.length) {
        expSection_(corps, "repas");
        const avecHeure = c.repas.some(p => p.heure);
        expTable_(corps, (avecHeure ? [fdrBi_("heure")] : []).concat([fdrBi_("plat"), fdrBi_("qte"), fdrBi_("commentaire")]),
          c.repas.map(p => (avecHeure ? [p.heure] : []).concat([p.produit, p.qte, p.com])), (avecHeure ? [60] : []).concat([200, 50, 190]));
      }
      if (c.invites.length) {
        expSection_(corps, "invites");
        expTable_(corps, [fdrBi_("type"), fdrBi_("nom"), fdrBi_("prenom"), fdrBi_("commentaire")],
          c.invites.map(i => [i.type, i.nom, i.prenom, i.com]), [90, 140, 140, 130]);
      }
      const contacts = [];
      if (a.tel || a.infosContact) contacts.push([fdrBi_("contactArtiste"), [a.infosContact, a.tel].filter(Boolean).join(" – ")]);
      if (c.resp) contacts.push([fdrBi_("responsableRuns"), c.resp.nom + (c.resp.tel ? " – " + expTelWhatsapp_(c.resp.tel) : "")]);
      const vehicules = (a.vehicules || []).map(v => v.plaque + (v.modele ? " (" + v.modele + ")" : "")).join(", ");
      if (vehicules) contacts.push([fdrBi_("vehicules"), vehicules]);
      if (contacts.length) {
        expSection_(corps, "contacts");
        expTable_(corps, ["", ""], contacts, [170, 330]);
      }
      if (c.remarques.length) {
        expSection_(corps, "infos");
        c.remarques.forEach(r => corps.appendParagraph(r).editAsText().setFontSize(10));
      }
    });
  });
}

function expSection_(corps, cle) {
  corps.appendParagraph(fdrBi_(cle)).setHeading(DocumentApp.ParagraphHeading.HEADING2);
}

// ==========================================
// RIDERS PAPIER
// ==========================================

function expRiders_(req) {
  const d = expDonnees_();
  const liste = expSelection_(d, req).filter(a => (a.rider || []).length);
  if (!liste.length) return { ok: false, message: "Aucun rider rempli pour cette sélection." };
  return expCreerDoc_("Riders " + DISP_CFG.NOM_FESTIVAL + " " + expPortee_(d, req, liste), corps => {
    liste.forEach((a, i) => {
      if (i) corps.appendPageBreak();
      expTitre_(corps, i, "Rider · " + a.nom);
      expSousTitre_(corps, [a.stage, a.jourShow, a.loge && "Loge " + a.loge, a.show && "Show " + a.show].filter(Boolean).join(" · ") + " · " + expMaintenant_());
      if (a.comLoges) corps.appendParagraph("⚠️ " + a.comLoges).editAsText().setBold(true).setForegroundColor("#b3261e");
      const categories = DISP_CFG.CATEGORIES_RIDER.concat(
        a.rider.map(p => p.cat).filter((c, k, t) => DISP_CFG.CATEGORIES_RIDER.indexOf(c) === -1 && t.indexOf(c) === k));
      categories.forEach(cat => {
        const lignes = a.rider.filter(p => p.cat === cat);
        if (!lignes.length) return;
        const nom = FDR_CATEGORIES_NOMS[cat] ? FDR_CATEGORIES_NOMS[cat][0] : cat;
        corps.appendParagraph(nom).setHeading(DocumentApp.ParagraphHeading.HEADING2);
        const repas = cat === "REPAS" && DISP_CFG.RIDER.REPAS_HEURE;
        expTable_(corps, [""].concat(repas ? ["Heure"] : []).concat(["Produit", "Qté", "Commentaire"]),
          lignes.map(p => [p.fait ? "☑" : "☐"].concat(repas ? [p.heure] : []).concat([p.produit, p.qte, p.com])),
          [25].concat(repas ? [55] : []).concat([repas ? 175 : 230, 45, 200]));
      });
    });
  });
}
