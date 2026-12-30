/* Page FDR des artistes (fdr.html). Aucune donnée dans ce fichier : formulaire et contenu viennent de l'API.
 * Adresse : fdr.html#f=<jeton> (artiste, puis code) ou #s=<session> (équipe). Le fragment n'est jamais envoyé à un serveur
 * et il est retiré de l'adresse ; il est gardé le temps de l'onglet seulement (sessionStorage). */
"use strict";
(() => {
  const CFG = self.APP_CONFIG;
  const $ = s => document.querySelector(s);
  const esc = t => String(t === undefined || t === null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const T = {
    fr: { code: "Code à 6 chiffres reçu du festival", ouvrir: "Ouvrir ma feuille de route", sansLien: "Ouvrez la page avec le lien envoyé par le festival.",
      festival: "Informations du festival", navettes: "Navettes prévues", responsable: "Responsable runs", ajouter: "+ Ajouter une ligne", retirer: "Retirer",
      envoyer: "✅ Envoyer / valider ma FDR", envoyee: "FDR envoyée le ", modifiable: "Vous pouvez encore la modifier jusqu'au ", lecture: "Date limite dépassée : lecture seule. Contactez le festival.",
      enregistre: "Enregistré ✓", enCours: "Enregistrement…", echec: "Non enregistré : ", conflit: "Cette partie a été modifiée ailleurs. OK = garder ma version, Annuler = afficher l'autre.",
      fichiers: "Documents (rider technique, plan de scène...)", fichiersAide: "PDF, JPG, PNG ou DOCX, 10 Mo maximum, 5 fichiers.", ajouterFichier: "Ajouter un fichier", supprimer: "Supprimer ?",
      pdf: "📄 PDF à remplir", word: "📝 Word", vide: "Aucun plat proposé pour l'instant : écrivez vos souhaits dans le commentaire.", equipe: "Mode équipe : vous saisissez à la place de l'artiste.",
      rempli: "rempli", infoDonnees: "Ces informations (dont les allergies) servent uniquement à l'organisation de votre venue et ne sont visibles que par l'équipe du festival. Vous pouvez demander leur effacement à tout moment auprès du festival.",
      entree: "Entrées", plat: "Plats", dessert: "Desserts" },
    en: { code: "6-digit code sent by the festival", ouvrir: "Open my itinerary", sansLien: "Please open this page with the link sent by the festival.",
      festival: "Festival information", navettes: "Planned shuttles", responsable: "Transport coordinator", ajouter: "+ Add a line", retirer: "Remove",
      envoyer: "✅ Send / confirm my form", envoyee: "Form sent on ", modifiable: "You can still edit it until ", lecture: "Deadline passed: read only. Please contact the festival.",
      enregistre: "Saved ✓", enCours: "Saving…", echec: "Not saved: ", conflit: "This part was changed elsewhere. OK = keep my version, Cancel = show the other one.",
      fichiers: "Documents (tech rider, stage plot...)", fichiersAide: "PDF, JPG, PNG or DOCX, 10 MB max, 5 files.", ajouterFichier: "Add a file", supprimer: "Delete?",
      pdf: "📄 Fillable PDF", word: "📝 Word", vide: "No dish listed yet: write your wishes in the comment.", equipe: "Team mode: you are filling in for the artist.",
      rempli: "filled", infoDonnees: "This information (including allergies) is only used to organise your visit and is only visible to the festival team. You may ask the festival to erase it at any time.",
      entree: "Starters", plat: "Main courses", dessert: "Desserts" }
  };
  let langue = sessionStorage.getItem("fdr_langue") || (navigator.language.startsWith("fr") ? "fr" : "en");
  const t = k => T[langue][k];
  const L = o => o[langue] || o.fr;

  const frag = new URLSearchParams(location.hash.slice(1));
  if (frag.get("f")) { sessionStorage.setItem("fdr_lien", frag.get("f")); sessionStorage.removeItem("fdr_session"); }
  if (frag.get("s")) sessionStorage.setItem("fdr_session", frag.get("s"));
  if (location.hash) history.replaceState(null, "", location.pathname);

  let D = null; // réponse de fdrLire
  const minuteries = {}, sales = new Set(), envois = {};

  async function api(action, params) {
    const rep = await fetch(CFG.API_URL, { method: "POST", body: JSON.stringify({ app: "ead-runs", action, token: sessionStorage.getItem("fdr_session") || "", params: params || {} }) });
    if (!rep.ok) throw new Error("Serveur indisponible (" + rep.status + ")");
    return rep.json();
  }
  async function essayer(action, params) {
    try { return await api(action, params); } catch (err) { return { ok: false, message: err.message }; }
  }
  let toastFin = 0;
  function toast(texte, erreur) {
    const z = $("#toast");
    z.textContent = texte; z.className = erreur ? "erreur" : ""; z.hidden = false;
    clearTimeout(toastFin);
    toastFin = setTimeout(() => (z.hidden = true), erreur ? 8000 : 2000);
  }

  // ---------- Connexion ----------

  function ecranCode(message) {
    const lien = sessionStorage.getItem("fdr_lien");
    $("#fdr").innerHTML = `<div class="bloc"><h1>Feuille de route / Itinerary</h1>${lien
      ? `<form id="f-code"><label>${esc(T.fr.code)} / ${esc(T.en.code)}<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label>
         <button>${esc(T.fr.ouvrir)} / ${esc(T.en.ouvrir)}</button></form>`
      : `<p>${esc(T.fr.sansLien)}<br>${esc(T.en.sansLien)}</p>`}<p class="info">${esc(message || "")}</p></div>`;
  }

  async function charger() {
    if (!sessionStorage.getItem("fdr_session")) return ecranCode();
    const res = await essayer("fdrLire");
    if (!res.ok) {
      if (res.auth === false) sessionStorage.removeItem("fdr_session");
      return ecranCode(res.message);
    }
    D = res;
    dessiner();
  }

  // ---------- Affichage ----------

  const off = () => (D.lecture ? " disabled" : "");

  function controle(champ, valeur, attrs) {
    const a = attrs + off();
    if (champ.type === "zone") return `<textarea ${a} maxlength="2000">${esc(valeur)}</textarea>`;
    if (champ.type === "choix") return `<select ${a}><option value="">—</option>${champ.options.map(o => `<option value="${esc(o[0])}"${o[0] === valeur ? " selected" : ""}>${esc(langue === "en" ? o[2] : o[1])}</option>`).join("")}</select>`;
    const type = { nombre: "number", heure: "time", date: "date" }[champ.type] || "text";
    const plus = champ.type === "nombre" ? ` min="0" max="9999" inputmode="numeric"` : ` maxlength="200"`;
    const liste = champ.suggestions ? ` list="sugg-${champ.cle}"` : "";
    return `<input type="${type}" ${a}${plus}${liste} value="${esc(valeur)}">` +
      (champ.suggestions ? `<datalist id="sugg-${champ.cle}">${champ.suggestions.map(x => `<option value="${x}">`).join("")}</datalist>` : "");
  }

  function ligneListe(champ, l) {
    return `<div class="ligne">${champ.colonnes.map(c => `<label>${esc(L(c))}${controle(c, l[c.cle] || "", `data-col="${c.cle}"`)}</label>`).join("")}
      ${D.lecture ? "" : `<button type="button" class="gris" data-retirer>${t("retirer")}</button>`}</div>`;
  }

  function htmlChamp(champ, v) {
    if (champ.type === "liste") {
      const lignes = v && v.length ? v : [{}];
      return `<div data-liste="${champ.cle}"><label>${esc(L(champ))}</label><div class="lignes">${lignes.map(l => ligneListe(champ, l)).join("")}</div>
        ${D.lecture ? "" : `<button type="button" class="gris" data-ajouter="${champ.cle}">${t("ajouter")}</button>`}</div>`;
    }
    if (champ.type === "menu") {
      const qte = {};
      (v || []).forEach(x => (qte[x.nom] = x.qte));
      // Un plat retiré du menu après la saisie reste affiché.
      const plats = D.menu.concat((v || []).filter(x => !D.menu.some(m => m.nom === x.nom)));
      return `<div><label>${esc(L(champ))}</label>${plats.length ? ["entree", "plat", "dessert"].map(s => {
        const de = plats.filter(p => p.service === s);
        return de.length ? `<p><b>${t(s)}</b></p>` + de.map(p => `<label class="plat"><span>${esc(p.nom)}</span><input type="number" min="0" max="999" inputmode="numeric" data-menu="${esc(p.nom)}" data-service="${s}" value="${esc(qte[p.nom] || "")}"${off()}></label>`).join("") : "";
      }).join("") : `<p class="info">${t("vide")}</p>`}</div>`;
    }
    return `<label>${esc(L(champ))}${controle(champ, v === undefined ? "" : v, `data-champ="${champ.cle}"`)}</label>`;
  }

  function rempli(v) {
    return Object.values(v).some(x => (Array.isArray(x) ? x.length : x !== ""));
  }

  function htmlFestival() {
    const f = D.festival;
    const kv = (l, v) => (v ? `<div class="kv"><span>${esc(l)}</span><b>${esc(v)}</b></div>` : "");
    return [["Jour / Day", f.jourShow], ["Scène / Stage", f.stage], ["Show", f.show], ["Soundcheck", f.soundcheck], ["Get in", f.getIn],
      ["Installation / Setup", f.installation], ["Backstage", f.backstage], ["Loge / Dressing room", f.loge], ["Hôtel / Hotel", f.hotel]].concat(f.hotelInfos)
      .map(x => kv(x[0], x[1])).join("") +
      (f.runs.length ? `<p><b>${t("navettes")}</b></p>` + f.runs.map(r => kv([r.jour, r.pu].join(" "), r.de + " → " + r.vers)).join("") : "") +
      (f.responsable ? kv(t("responsable"), f.responsable.nom + " " + f.responsable.tel) : "");
  }

  function htmlSection(sec, ouvert) {
    const v = D.sections[sec.cle].valeurs;
    return `<details data-section="${sec.cle}"${ouvert ? " open" : ""}><summary>${esc(L(sec))}<span>${rempli(v) ? "✓ " + t("rempli") : ""}</span></summary>
      ${sec.champs.map(c => htmlChamp(c, v[c.cle])).join("")}</details>`;
  }

  function htmlFichiers() {
    return `<p class="info">${t("fichiersAide")}</p>` + D.fichiers.map(f => `<div class="kv"><span>${Math.ceil(f.taille / 1024)} ko</span><b>${esc(f.nom)}</b>
      <button type="button" class="gris" data-telecharger="${esc(f.id)}">⬇</button>${D.lecture ? "" : `<button type="button" class="gris" data-effacer="${esc(f.id)}">✕</button>`}</div>`).join("") +
      (D.lecture ? "" : `<label>${t("ajouterFichier")}<input type="file" id="f-fichier" accept=".pdf,.jpg,.jpeg,.png,.docx"></label>`);
  }

  function statutEnvoi() {
    const date = x => new Date(x).toLocaleDateString(langue);
    return (D.lecture ? t("lecture") : D.envoyeLe ? t("envoyee") + date(D.envoyeLe) + ". " : "") +
      (!D.lecture && D.limite ? t("modifiable") + date(D.limite + "T12:00:00") + "." : "");
  }

  function dessiner() {
    const ouvertes = [...document.querySelectorAll("details[data-section][open]")].map(x => x.dataset.section);
    document.documentElement.lang = langue;
    $("#fdr").innerHTML = `<button class="gris" data-langue>${langue === "fr" ? "English" : "Français"}</button>
      <h1>${esc(D.festival.festival)} · ${esc(D.festival.nom)}</h1>
      ${D.equipe ? `<div class="bandeau">${t("equipe")}</div>` : ""}
      <div class="bandeau" id="statut" ${statutEnvoi() ? "" : "hidden"}>${esc(statutEnvoi())}</div>
      <details open><summary>${t("festival")}</summary>${htmlFestival()}</details>
      ${D.schema.map((s, i) => htmlSection(s, ouvertes.length ? ouvertes.includes(s.cle) : i === 0)).join("")}
      <details open><summary>${t("fichiers")}</summary><div id="fichiers">${htmlFichiers()}</div></details>
      ${D.lecture || D.equipe ? "" : `<button data-envoyer>${t("envoyer")}</button>`}
      <button class="gris" data-pdf>${t("pdf")}</button><button class="gris" data-word>${t("word")}</button>
      <p class="info">${t("infoDonnees")}</p>`;
  }

  // ---------- Saisie et enregistrement ----------

  function lire(cle) {
    const z = document.querySelector(`details[data-section="${cle}"]`);
    const v = {};
    D.schema.find(s => s.cle === cle).champs.forEach(c => {
      if (c.type === "liste") {
        v[c.cle] = [...z.querySelectorAll(`[data-liste="${c.cle}"] .ligne`)].map(l => {
          const o = {};
          l.querySelectorAll("[data-col]").forEach(e => (o[e.dataset.col] = e.value));
          return o;
        }).filter(o => Object.values(o).some(x => x !== ""));
      } else if (c.type === "menu") {
        v[c.cle] = [...z.querySelectorAll("[data-menu]")].filter(e => Number(e.value) > 0).map(e => ({ nom: e.dataset.menu, service: e.dataset.service, qte: e.value }));
      } else v[c.cle] = z.querySelector(`[data-champ="${c.cle}"]`).value;
    });
    return v;
  }

  function modifie(cle) {
    sales.add(cle);
    clearTimeout(minuteries[cle]);
    minuteries[cle] = setTimeout(() => enregistrer(cle), 2500);
  }

  // Un seul envoi à la fois par section (sinon le deuxième se croit en conflit avec le premier).
  function enregistrer(cle, forcer) {
    clearTimeout(minuteries[cle]);
    envois[cle] = (envois[cle] || Promise.resolve()).then(() => envoyerSection(cle, forcer));
    return envois[cle];
  }

  async function envoyerSection(cle, forcer) {
    if (!sales.has(cle)) return true;
    sales.delete(cle);
    const sec = D.sections[cle];
    sec.valeurs = lire(cle);
    toast(t("enCours"));
    const res = await essayer("fdrEnregistrer", { section: cle, valeurs: sec.valeurs, rev: sec.rev, forcer: !!forcer });
    if (res.ok) { sec.rev = res.rev; toast(t("enregistre")); return true; }
    if (res.conflit) {
      sec.rev = res.rev;
      if (confirm(t("conflit"))) { sales.add(cle); return envoyerSection(cle, true); }
      sec.valeurs = res.valeurs; dessiner(); return true;
    }
    sales.add(cle);
    toast(t("echec") + res.message, true);
    if (res.auth === false) { sessionStorage.removeItem("fdr_session"); ecranCode(res.message); }
    return false;
  }

  async function toutEnregistrer() {
    const res = await Promise.all([...sales].map(c => enregistrer(c)).concat(Object.values(envois)));
    return res.every(x => x !== false) && !sales.size;
  }

  // ---------- Fichiers ----------

  function telecharger(nom, mime, octets) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([octets], { type: mime }));
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const depuisBase64 = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));

  function ajouterFichier(f) {
    if (f.size > 10 * 1024 * 1024) return toast("10 MB max", true);
    const lecteur = new FileReader();
    lecteur.onload = async () => {
      toast("…");
      const res = await essayer("fdrFichierAjouter", { nom: f.name, base64: String(lecteur.result).split(",")[1] });
      if (!res.ok) return toast(res.message, true);
      D.fichiers = res.fichiers; $("#fichiers").innerHTML = htmlFichiers(); toast(t("enregistre"));
    };
    lecteur.readAsDataURL(f);
  }

  // ---------- PDF à formulaire (pdf-lib, chargé à la demande) ----------

  function chargerPdfLib() {
    if (self.PDFLib) return Promise.resolve();
    return new Promise((ok, ko) => {
      const s = document.createElement("script");
      s.src = "vendor/pdf-lib/pdf-lib.min.js";
      s.onload = ok;
      s.onerror = () => ko(new Error("PDF indisponible"));
      document.head.appendChild(s);
    });
  }

  // Les polices standard du PDF ne couvrent que l'alphabet latin : le reste est remplacé par « ? ».
  const latin = x => String(x === undefined || x === null ? "" : x).replace(/→/g, "->").replace(/\t/g, " ").replace(/[^\n\x20-\x7e\xa0-\xff€’‘“”–—…œŒ•]/g, "?");

  async function genererPdf() {
    await chargerPdfLib();
    const { PDFDocument, StandardFonts } = self.PDFLib;
    const pdf = await PDFDocument.create();
    const normal = await pdf.embedFont(StandardFonts.Helvetica), gras = await pdf.embedFont(StandardFonts.HelveticaBold);
    const formulaire = pdf.getForm();
    const MARGE = 40, LARGE = 515;
    let page, y, n = 0;
    const nouvellePage = () => { page = pdf.addPage([595, 842]); y = 800; };
    const place = h => { if (y - h < MARGE) nouvellePage(); };
    const couper = (texte, font, taille) => {
      const lignes = [];
      latin(texte).split("\n").forEach(par => {
        let l = "";
        par.split(" ").forEach(mot => {
          if (font.widthOfTextAtSize((l ? l + " " : "") + mot, taille) > LARGE && l) { lignes.push(l); l = mot; } else l = (l ? l + " " : "") + mot;
        });
        lignes.push(l);
      });
      return lignes;
    };
    const ecrire = (texte, taille, font) => couper(texte, font || normal, taille || 10).forEach(l => {
      place((taille || 10) + 4);
      y -= (taille || 10) + 4;
      page.drawText(l, { x: MARGE, y: y, size: taille || 10, font: font || normal });
    });
    const champ = (valeur, x, bas, largeur, hauteur, multi) => {
      const f = formulaire.createTextField("c" + ++n);
      if (multi) f.enableMultiline();
      f.setText(latin(valeur));
      f.addToPage(page, { x: x, y: bas, width: largeur, height: hauteur, borderWidth: 0.5, font: normal });
      f.setFontSize(9);
    };
    const texteChoix = (c, v) => (c.type === "choix" ? L({ fr: ((c.options.find(o => o[0] === v) || [])[1]) || "", en: ((c.options.find(o => o[0] === v) || [])[2]) || "" }) : v);

    nouvellePage();
    const f = D.festival;
    ecrire(f.festival + " · " + f.nom, 16, gras);
    [["Jour / Day", f.jourShow], ["Scène / Stage", f.stage], ["Show", f.show], ["Soundcheck", f.soundcheck], ["Get in", f.getIn],
      ["Installation", f.installation], ["Backstage", f.backstage], ["Loge / Dressing room", f.loge], ["Hôtel / Hotel", f.hotel]].concat(f.hotelInfos)
      .filter(x => x[1]).forEach(x => ecrire(x[0] + " : " + x[1]));
    f.runs.forEach(r => ecrire([r.jour, r.pu, r.de + " → " + r.vers].join(" ")));
    if (f.responsable) ecrire(t("responsable") + " : " + f.responsable.nom + " " + f.responsable.tel);

    D.schema.forEach(sec => {
      const v = D.sections[sec.cle].valeurs;
      place(70);
      y -= 8;
      ecrire(L(sec), 13, gras);
      sec.champs.forEach(c => {
        place(45);
        ecrire(L(c), 10, gras);
        if (c.type === "liste") {
          const w = LARGE / c.colonnes.length;
          place(30);
          y -= 11;
          c.colonnes.forEach((k, i) => page.drawText(latin(L(k)).slice(0, 18), { x: MARGE + i * w, y: y, size: 8, font: normal }));
          (v[c.cle] || []).concat([{}, {}, {}]).forEach(l => {
            place(18);
            y -= 18;
            c.colonnes.forEach((k, i) => champ(texteChoix(k, l[k.cle] || ""), MARGE + i * w, y, w - 3, 16));
          });
        } else if (c.type === "menu") {
          const qte = {};
          (v[c.cle] || []).forEach(x => (qte[x.nom] = x.qte));
          D.menu.concat((v[c.cle] || []).filter(x => !D.menu.some(m => m.nom === x.nom))).forEach(p => {
            place(18);
            y -= 18;
            page.drawText(latin(t(p.service) + " · " + p.nom).slice(0, 80), { x: MARGE, y: y + 4, size: 9, font: normal });
            champ(qte[p.nom] || "", MARGE + LARGE - 50, y, 50, 16);
          });
        } else {
          const haut = c.type === "zone" ? Math.max(44, couper(v[c.cle] || "", normal, 9).length * 12 + 8) : 18;
          const h = Math.min(haut, 300);
          place(h + 2);
          y -= h + 2;
          champ(texteChoix(c, v[c.cle] || ""), MARGE, y, LARGE, h, c.type === "zone");
        }
      });
    });
    telecharger("FDR " + latin(f.nom).replace(/[\\\/:*?"<>|]/g, "-") + ".pdf", "application/pdf", await pdf.save());
  }

  // ---------- Événements ----------

  document.addEventListener("submit", async e => {
    e.preventDefault();
    const bouton = e.target.querySelector("button");
    bouton.disabled = true;
    const res = await essayer("fdrOuvrir", { lien: sessionStorage.getItem("fdr_lien"), code: e.target.code.value });
    if (!res.ok) { bouton.disabled = false; return toast(res.message, true); }
    sessionStorage.setItem("fdr_session", res.session);
    charger();
  });

  function surSaisie(e) {
    const el = e.target;
    if (el.id === "f-fichier") { if (e.type === "change" && el.files[0]) ajouterFichier(el.files[0]); return; }
    const sec = el.closest("details[data-section]");
    if (sec && D && !D.lecture) modifie(sec.dataset.section);
  }
  document.addEventListener("input", surSaisie);
  document.addEventListener("change", surSaisie);

  document.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b || !D || b.form) return;
    const d = b.dataset;
    if ("langue" in d) {
      D.schema.forEach(s => { D.sections[s.cle].valeurs = lire(s.cle); });
      langue = langue === "fr" ? "en" : "fr";
      sessionStorage.setItem("fdr_langue", langue);
      dessiner();
    } else if (d.ajouter) {
      const zone = b.closest("[data-liste]");
      const c = D.schema.find(s => s.cle === b.closest("details").dataset.section).champs.find(x => x.cle === d.ajouter);
      if (zone.querySelectorAll(".ligne").length < c.max) zone.querySelector(".lignes").insertAdjacentHTML("beforeend", ligneListe(c, {}));
    } else if ("retirer" in d) {
      const cle = b.closest("details").dataset.section;
      b.closest(".ligne").remove();
      modifie(cle);
    } else if ("envoyer" in d) {
      b.disabled = true;
      if (await toutEnregistrer()) {
        const res = await essayer("fdrEnvoyer");
        if (res.ok) { D.envoyeLe = res.envoyeLe; $("#statut").textContent = statutEnvoi(); $("#statut").hidden = false; toast(statutEnvoi()); }
        else toast(res.message, true);
      }
      b.disabled = false;
    } else if ("pdf" in d) {
      D.schema.forEach(s => { D.sections[s.cle].valeurs = lire(s.cle); });
      genererPdf().catch(err => toast(err.message, true));
    } else if ("word" in d) {
      if (!D.lecture && !(await toutEnregistrer())) return;
      b.disabled = true; toast("…");
      const res = await essayer("fdrWord", { langue });
      b.disabled = false;
      if (res.ok) telecharger(res.nom, res.mime, depuisBase64(res.base64)); else toast(res.message, true);
    } else if (d.telecharger) {
      toast("…");
      const res = await essayer("fdrFichierLire", { fichier: d.telecharger });
      if (res.ok) telecharger(res.nom, res.mime, depuisBase64(res.base64)); else toast(res.message, true);
    } else if (d.effacer && confirm(t("supprimer"))) {
      const res = await essayer("fdrFichierSupprimer", { fichier: d.effacer });
      if (!res.ok) return toast(res.message, true);
      D.fichiers = res.fichiers; $("#fichiers").innerHTML = htmlFichiers();
    }
  });

  // Saisie non envoyée : avertir avant de fermer, et envoyer dès que la page passe en arrière-plan.
  window.addEventListener("beforeunload", e => { if (sales.size) e.preventDefault(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) [...sales].forEach(c => enregistrer(c)); });
  window.addEventListener("hashchange", () => location.reload());

  charger();
})();
