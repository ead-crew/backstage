/**
 * FDR ARTISTE - EXPORT WORD (.docx). Un Google Doc temporaire est créé, exporté puis mis à la corbeille ;
 * le fichier est renvoyé au navigateur, rien ne reste dans Drive. Le PDF est fait par la page (fdr.js).
 */

function fdrTexteValeur_(champ, v) {
  if (champ.type === "choix") {
    const o = champ.options.find(x => x[0] === v);
    return o ? (o[1] === o[2] ? o[1] : o[1] + " / " + o[2]) : "";
  }
  return String(v === undefined || v === null ? "" : v);
}

function fdrWord_(s, p) {
  const data = fdrContenuPage_(s);
  if (!data.ok) return data;
  const f = data.festival;
  const en = p.langue === "en";
  const L = x => (en ? x.en : x.fr);
  const doc = DocumentApp.create("FDR " + f.nom);
  try {
    const corps = doc.getBody();
    expTitre_(corps, 0, (en ? "Itinerary" : "Feuille de route") + " · " + f.nom);
    expSousTitre_(corps, [f.festival, f.jourShow, f.stage].filter(Boolean).join(" · "));
    const infos = [["Show", f.show], ["Soundcheck", f.soundcheck], ["Get in", f.getIn], [en ? "Setup" : "Installation", f.installation],
      ["Backstage", f.backstage], [en ? "Dressing room" : "Loge", f.loge], [en ? "Hotel" : "Hôtel", f.hotel]]
      .concat(f.hotelInfos).filter(x => x[1]);
    if (f.responsable) infos.push([en ? "Transport coordinator" : "Responsable runs", f.responsable.nom + " " + f.responsable.tel]);
    if (infos.length) expTable_(corps, ["", ""], infos, [170, 330]);
    if (f.runs.length) {
      corps.appendParagraph(en ? "Shuttles" : "Navettes").setHeading(DocumentApp.ParagraphHeading.HEADING2);
      expTable_(corps, en ? ["Day", "Time", "Route"] : ["Jour", "Heure", "Trajet"],
        f.runs.map(r => [r.jour, r.pu, r.de + " → " + r.vers]), [80, 60, 360]);
    }
    data.schema.forEach(sec => {
      const v = data.sections[sec.cle].valeurs;
      corps.appendParagraph(L(sec)).setHeading(DocumentApp.ParagraphHeading.HEADING2);
      sec.champs.forEach(c => {
        corps.appendParagraph(L(c)).setHeading(DocumentApp.ParagraphHeading.NORMAL).editAsText().setBold(true);
        if (c.type === "liste") {
          const lignes = (v[c.cle] || []).concat([{}, {}]);
          expTable_(corps, c.colonnes.map(L), lignes.map(l => c.colonnes.map(k => fdrTexteValeur_(k, l[k.cle]))), []);
        } else if (c.type === "menu") {
          const qte = {};
          (v[c.cle] || []).forEach(x => (qte[x.nom] = x.qte));
          const plats = data.menu.map(m => [m.service, m.nom, qte[m.nom] || ""]);
          if (plats.length) expTable_(corps, en ? ["Course", "Dish", "Qty"] : ["Service", "Plat", "Qté"], plats, [80, 340, 80]);
        } else {
          corps.appendParagraph(fdrTexteValeur_(c, v[c.cle]) || " ").editAsText().setBold(false);
        }
      });
    });
    doc.saveAndClose();
    const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const rep = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + doc.getId() + "/export?mimeType=" + encodeURIComponent(mime),
      { headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (rep.getResponseCode() !== 200) return { ok: false, message: "Export Word refusé par Drive (" + rep.getResponseCode() + ")." };
    return { ok: true, nom: "FDR " + f.nom + ".docx", mime: mime, base64: Utilities.base64Encode(rep.getContent()) };
  } finally {
    DriveApp.getFileById(doc.getId()).setTrashed(true);
  }
}
