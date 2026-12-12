// Relais des actualités du Cockpit : lit les flux RSS/Atom listés dans
// sources.json et publie actualites.json (actualités tech) et
// actualites-generales.json (sources dont "rubrique" vaut "generale" : grands
// quotidiens, politique, international, économie, Bourse) : titres, liens,
// dates et résumés des articles des 80 dernières heures. Exécuté toutes les
// 30 minutes par GitHub Actions ; aucune dépendance.
//
// Un flux ne montre que ses derniers articles (souvent 20 à 50) : le relais
// garde aussi ceux de la lecture précédente (precedent.json, s'il existe) tant
// qu'ils ont moins de 80 heures. Les sites très actifs gardent ainsi toute leur
// journée, et une source momentanément en panne garde ses articles récents.
//
// Si l'adresse d'un flux ne répond plus ou renvoie une page web, le relais
// cherche le flux annoncé par le site (<link rel="alternate">) et le lit à la
// place : le résultat reste rangé sous l'adresse d'origine (celle que l'app connaît).
//
// Si le site refuse malgré tout (pare-feu anti-robots qui bloque les serveurs
// de GitHub, flux muet…), ses titres des 3 derniers jours viennent du flux RSS
// public de la recherche Google News (« site:<domaine> », ou la requête
// « secours » de la source) ; les liens passent par Google News, qui renvoie
// vers l'article. Ce flux est réservé à un usage personnel dans un lecteur de
// flux : c'est l'usage du Cockpit.
import { readFile, writeFile } from "node:fs/promises";

const FENETRE_MS = 80 * 3_600_000; // la page Actualités remonte jusqu'à 3 jours
const MAX_PAR_FLUX = 200;
const DELAI_MS = Number(process.env.RELAIS_DELAI_MS) || 20_000;
const PAUSE_MS = Number(process.env.RELAIS_PAUSE_MS ?? 3_000);
const PARALLELE = 8;
const TAILLE_MAX = 8 * 1024 * 1024;
const RESUME_MAX = 320;
const DATE_MIN = Date.UTC(2000, 0, 1);
const GOOGLE_NEWS = process.env.RELAIS_GOOGLE_NEWS || "https://news.google.com/rss/search";
const DEPOT = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : "https://github.com";
const AGENT = `Mozilla/5.0 (compatible; CockpitActualites/2.0; +${DEPOT})`;

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

const ENTITES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  ndash: "–", mdash: "—", laquo: "«", raquo: "»", euro: "€", copy: "©", reg: "®", trade: "™", deg: "°", middot: "·", bull: "•",
  times: "×", shy: "", thinsp: " ", ensp: " ", emsp: " ", zwnj: "", zwj: "", lrm: "", rlm: "",
  eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", Ecirc: "Ê", euml: "ë", agrave: "à", Agrave: "À", acirc: "â",
  Acirc: "Â", auml: "ä", ccedil: "ç", Ccedil: "Ç", icirc: "î", Icirc: "Î", iuml: "ï", ocirc: "ô", Ocirc: "Ô", ouml: "ö",
  ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ", OElig: "Œ", aelig: "æ", szlig: "ß", ntilde: "ñ", oacute: "ó", aacute: "á",
  iacute: "í", uacute: "ú",
};

function decoder(texte) {
  return texte
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => caractere(parseInt(h, 16), m))
    .replace(/&#(\d+);/g, (m, d) => caractere(Number(d), m))
    .replace(/&([a-z]+);/gi, (m, nom) => ENTITES[nom] ?? ENTITES[nom.toLowerCase()] ?? m);
}

function caractere(code, defaut) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return defaut;
  }
}

export function texteBrut(html) {
  return decoder(decoder(html))
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Mentions automatiques en fin de résumé (WordPress, « lire la suite »…).
const PIEDS_DE_RESUME = [
  /The post .{0,300}? appeared first on .*$/i,
  /(?:L['’]article|Cet article) .{0,300}? est apparu en premier sur .*$/i,
  /\s*(?:Continue reading|Read more|Lire la suite|Lire l['’]article)\b.*$/i,
  /\s*\[(?:…|\.\.\.)\]\s*$/,
];

function resume(texte) {
  let brut = texteBrut(texte);
  for (const motif of PIEDS_DE_RESUME) brut = brut.replace(motif, "");
  brut = brut.trim();
  if (brut.length <= RESUME_MAX) return brut;
  return `${brut.slice(0, RESUME_MAX - 1).replace(/\s+\S*$/, "")}…`;
}

// ---------------------------------------------------------------------------
// Dates (RFC 822, ISO 8601, fuseaux en lettres, mois en français)
// ---------------------------------------------------------------------------

const MOIS = {
  janv: "Jan", janvier: "Jan", fevr: "Feb", "févr": "Feb", fevrier: "Feb", "février": "Feb", mars: "Mar", avr: "Apr", avril: "Apr",
  mai: "May", juin: "Jun", juil: "Jul", juillet: "Jul", aout: "Aug", "août": "Aug", sept: "Sep", septembre: "Sep", oct: "Oct",
  octobre: "Oct", nov: "Nov", novembre: "Nov", dec: "Dec", "déc": "Dec", decembre: "Dec", "décembre": "Dec",
};
const FUSEAUX = {
  UT: "+0000", UTC: "+0000", GMT: "+0000", Z: "+0000", WET: "+0000", WEST: "+0100", BST: "+0100", CET: "+0100", CEST: "+0200",
  MET: "+0100", MEST: "+0200", EET: "+0200", EEST: "+0300", EST: "-0500", EDT: "-0400", CST: "-0600", CDT: "-0500",
  MST: "-0700", MDT: "-0600", PST: "-0800", PDT: "-0700", IST: "+0530", JST: "+0900", KST: "+0900", AEST: "+1000", AEDT: "+1100",
};
const DATE_HEURE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/i;

export function dateIso(valeur) {
  const brut = texteBrut(valeur ?? "");
  if (!brut) return undefined;
  const essais = [];
  // « 2026-11-10 13:41:04 » : sans fuseau, c'est de l'UTC (comme dans l'app).
  const iso = DATE_HEURE.exec(brut);
  if (iso) essais.push(`${iso[1]}T${iso[2]}${iso[3] ?? "Z"}`);
  essais.push(brut);
  essais.push(
    brut
      .replace(/^(?:lun|mar|mer|jeu|ven|sam|dim)[a-z]*\.?,?\s*/i, "")
      .replace(/(^|\s)([a-zéû]{3,9})\.?(?=\s+\d{4})/gi, (m, debut, mois) => (MOIS[mois.toLowerCase()] ? `${debut}${MOIS[mois.toLowerCase()]}` : m))
      .replace(/\s([A-Z]{1,4})$/, (m, fuseau) => (FUSEAUX[fuseau] ? ` ${FUSEAUX[fuseau]}` : m)),
  );
  for (const essai of essais) {
    const temps = Date.parse(essai);
    if (Number.isFinite(temps) && temps >= DATE_MIN) return new Date(temps).toISOString();
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Lecture d'un flux RSS 2.0, RSS 1.0 (RDF) ou Atom
// ---------------------------------------------------------------------------

function balise(bloc, nom) {
  const m = bloc.match(new RegExp(`<${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</${nom}>`, "i"));
  return m ? decoder(m[1]).trim() : "";
}

function toutes(bloc, nom) {
  return [...bloc.matchAll(new RegExp(`<${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</${nom}>`, "gi"))].map((m) => texteBrut(m[1])).filter(Boolean);
}

function attribut(attrs, nom) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : "";
}

function lienAtom(bloc) {
  const liens = [...bloc.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]);
  const alternatif = liens.find((a) => !/\srel\s*=/i.test(a) || /\srel\s*=\s*["']alternate["']/i.test(a));
  return decoder(attribut(alternatif ?? liens[0] ?? "", "href"));
}

/** Le document est-il un flux (RSS, RDF ou Atom) ? */
export function estUnFlux(texte) {
  const debut = texte.slice(0, 4000).replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi, "").trimStart();
  return /^<(?:[\w-]+:)?(?:rss|feed|RDF)\b/i.test(debut);
}

/**
 * Articles d'un flux publiés depuis moins de 80 heures (du plus récent au plus
 * ancien), ou null si le document n'est pas un flux.
 */
export function analyser(xml, maintenant = Date.now()) {
  if (!estUnFlux(xml)) return null;
  const blocs = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const atom = blocs.length === 0;
  const source = atom ? [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]) : blocs;
  const items = [];
  for (const bloc of source) {
    const titre = texteBrut(balise(bloc, "title"));
    const lien = (atom ? lienAtom(bloc) : texteBrut(balise(bloc, "link")) || texteBrut(balise(bloc, "guid"))).trim();
    if (!titre || !/^https?:\/\//i.test(lien)) continue;
    const date = dateIso(
      balise(bloc, "pubDate") || balise(bloc, "published") || balise(bloc, "dc:date") || balise(bloc, "updated") || balise(bloc, "issued"),
    );
    // Sans date, l'article n'apparaîtrait dans aucune période de la page.
    if (!date || Date.parse(date) < maintenant - FENETRE_MS) continue;
    const corps =
      balise(bloc, "description") || balise(bloc, "summary") || balise(bloc, "content:encoded") || balise(bloc, "content");
    const item = { title: titre, primaryLink: lien, publishDate: date };
    const texte = resume(corps);
    if (texte && texte !== titre) item.summary = texte;
    const categories = [...new Set(toutes(bloc, "category").concat(toutes(bloc, "dc:subject")))].slice(0, 8);
    if (categories.length > 0) item.categories = categories;
    items.push(item);
  }
  return items.sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate)).slice(0, MAX_PAR_FLUX);
}

/** Flux annoncés par une page web (<link rel="alternate" type="application/rss+xml">), commentaires exclus. */
export function fluxAnnonces(html, base) {
  const liens = [];
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = m[1];
    if (!/\balternate\b/i.test(attribut(attrs, "rel"))) continue;
    if (!/application\/(?:rss|atom)\+xml/i.test(attribut(attrs, "type"))) continue;
    const href = decoder(attribut(attrs, "href")).trim();
    if (!href || /comment/i.test(`${attribut(attrs, "title")} ${href}`)) continue;
    try {
      const url = new URL(href, base);
      if (url.protocol === "https:" || url.protocol === "http:") liens.push(url.href);
    } catch {
      // Adresse invalide : ignorée.
    }
  }
  return [...new Set(liens)];
}

// ---------------------------------------------------------------------------
// Réseau
// ---------------------------------------------------------------------------

const pause = (ms) => new Promise((resoudre) => setTimeout(resoudre, ms));

/** Texte d'une réponse : UTF-8 si valide, sinon l'encodage déclaré (ISO-8859-1, Windows-1252…). */
export function decoderOctets(octets, typeContenu = "") {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    const debut = new TextDecoder("latin1").decode(octets.subarray(0, 400));
    const declare = /<\?xml[^>]*encoding\s*=\s*["']([\w.-]+)["']/i.exec(debut)?.[1] ?? /charset=["']?([\w.-]+)/i.exec(typeContenu)?.[1];
    for (const encodage of [declare, "windows-1252"]) {
      if (!encodage || /^utf-?8$/i.test(encodage)) continue;
      try {
        return new TextDecoder(encodage).decode(octets);
      } catch {
        // Encodage inconnu : on essaie le suivant.
      }
    }
    return new TextDecoder("utf-8").decode(octets);
  }
}

async function telecharger(url) {
  let derniere = "";
  for (let essai = 1; essai <= 2; essai += 1) {
    const controle = new AbortController();
    const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
    try {
      const reponse = await fetch(url, {
        signal: controle.signal,
        redirect: "follow",
        headers: {
          "User-Agent": AGENT,
          Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5",
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
        },
      });
      if (!reponse.ok) {
        derniere = `HTTP ${reponse.status}`;
        // Erreur passagère (serveur, limite de débit) : un second essai.
        if (essai === 1 && (reponse.status >= 500 || reponse.status === 429 || reponse.status === 408)) {
          await reponse.body?.cancel().catch(() => undefined);
          await pause(PAUSE_MS);
          continue;
        }
        return { ok: false, statut: reponse.status, erreur: derniere };
      }
      const longueur = Number(reponse.headers.get("content-length") ?? 0);
      if (longueur > TAILLE_MAX) return { ok: false, erreur: "réponse trop volumineuse" };
      const octets = new Uint8Array(await reponse.arrayBuffer());
      if (octets.length > TAILLE_MAX) return { ok: false, erreur: "réponse trop volumineuse" };
      return { ok: true, texte: decoderOctets(octets, reponse.headers.get("content-type") ?? ""), url: reponse.url || url };
    } catch (erreur) {
      derniere = erreur?.name === "AbortError" ? "délai dépassé" : String(erreur?.cause?.code || erreur?.message || erreur).slice(0, 120);
      if (essai === 1) {
        await pause(PAUSE_MS);
        continue;
      }
    } finally {
      clearTimeout(minuteur);
    }
  }
  return { ok: false, erreur: derniere || "lecture impossible" };
}

/**
 * Lit une source : son flux ; si l'adresse a disparu (404, 410) ou renvoie une
 * page web, le flux annoncé par cette page ou par l'accueil du site. Une panne
 * passagère (5xx, délai, limite de débit) ne déclenche pas cette recherche.
 */
export async function lireSource(url, maintenant = Date.now()) {
  const premier = await telecharger(url);
  if (premier.ok) {
    const items = analyser(premier.texte, maintenant);
    if (items) return { ok: true, items };
  } else if (premier.statut !== 404 && premier.statut !== 410) {
    return { ok: false, erreur: premier.erreur };
  }
  const pages = [];
  if (premier.ok) pages.push(premier);
  let accueil = "";
  try {
    accueil = `${new URL(url).origin}/`;
  } catch {
    return { ok: false, erreur: "adresse invalide" };
  }
  if (!pages.some((page) => page.url === accueil)) {
    const page = await telecharger(accueil);
    if (page.ok) pages.push(page);
  }
  const essayes = new Set([url]);
  for (const page of pages) {
    for (const candidat of fluxAnnonces(page.texte, page.url).slice(0, 3)) {
      if (essayes.has(candidat)) continue;
      essayes.add(candidat);
      const flux = await telecharger(candidat);
      const items = flux.ok ? analyser(flux.texte, maintenant) : null;
      if (items) return { ok: true, items, via: candidat };
    }
  }
  return { ok: false, erreur: premier.ok ? "pas un flux RSS/Atom (et aucun flux annoncé par le site)" : premier.erreur };
}

// ---------------------------------------------------------------------------
// Lecture précédente
// ---------------------------------------------------------------------------

/** Articles récents (80 h) de deux lectures, sans doublon de lien, les plus récents d'abord (les nouveaux priment). */
export function fusionner(nouveaux, anciens, maintenant = Date.now()) {
  const liens = new Set();
  const sortie = [];
  for (const item of [...nouveaux, ...anciens]) {
    if (!item || typeof item.title !== "string" || typeof item.primaryLink !== "string" || typeof item.publishDate !== "string") continue;
    const date = Date.parse(item.publishDate);
    if (!Number.isFinite(date) || date < maintenant - FENETRE_MS || liens.has(item.primaryLink)) continue;
    liens.add(item.primaryLink);
    sortie.push(item);
  }
  return sortie.sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate)).slice(0, MAX_PAR_FLUX);
}

// Un fichier publié par rubrique, et sa lecture précédente (copiée par le workflow).
export const FICHIERS = {
  tech: { sortie: "actualites.json", precedent: "precedent.json", libelle: "" },
  generale: { sortie: "actualites-generales.json", precedent: "precedent-generales.json", libelle: "Actualités générales : " },
  mode: { sortie: "actualites-mode.json", precedent: "precedent-mode.json", libelle: "Actualités mode : " },
  droit: { sortie: "actualites-droit.json", precedent: "precedent-droit.json", libelle: "Actualité juridique : " },
};

export function rubriqueDe(source) {
  const rubrique = source && typeof source.rubrique === "string" ? source.rubrique : "";
  return rubrique && rubrique !== "tech" && Object.hasOwn(FICHIERS, rubrique) ? rubrique : "tech";
}

async function lirePrecedent(fichier) {
  try {
    const brut = JSON.parse(await readFile(new URL(`./${fichier}`, import.meta.url), "utf8"));
    return brut && brut.version === 1 && brut.flux && typeof brut.flux === "object" ? brut.flux : {};
  } catch {
    return {};
  }
}

/** Résultat publié pour une source : lecture du jour complétée par la précédente. */
export function avecPrecedent(resultat, precedent, maintenant = Date.now()) {
  const anciens = precedent && precedent.ok === true && Array.isArray(precedent.items) ? precedent.items : [];
  if (resultat.ok) {
    const items = fusionner(resultat.items, anciens, maintenant);
    return resultat.via ? { ok: true, items, via: resultat.via } : { ok: true, items };
  }
  const gardes = fusionner([], anciens, maintenant);
  // Panne passagère : les articles récents de la lecture précédente restent affichés.
  if (gardes.length > 0) return { ok: true, items: gardes, erreur: `${resultat.erreur} (articles de la lecture précédente)` };
  return resultat;
}

// ---------------------------------------------------------------------------
// Secours : Google News
// ---------------------------------------------------------------------------

/**
 * Flux Google News d'une source (3 derniers jours, édition de sa langue) : sa
 * requête « secours » si elle en a une, sinon « site:<domaine du flux> »
 * (sans www., services., feeds. ni rss.). null si l'adresse est invalide.
 */
export function adresseGoogleNews(source, base = GOOGLE_NEWS) {
  let requete = typeof source?.secours === "string" ? source.secours.trim() : "";
  if (!requete) {
    try {
      requete = `site:${new URL(source.url).hostname.replace(/^(www|services|feeds?|rss)\./i, "")}`;
    } catch {
      return null;
    }
  }
  const fr = source.langue === "fr";
  const parametres = new URLSearchParams({
    q: `${requete} when:3d`,
    hl: fr ? "fr" : "en-US",
    gl: fr ? "FR" : "US",
    ceid: fr ? "FR:fr" : "US:en",
  });
  return `${base}?${parametres}`;
}

/** Titre Google News sans l'éditeur que Google ajoute à la fin (« Titre - Éditeur »). */
export function sansEditeur(titre) {
  const coupure = titre.lastIndexOf(" - ");
  return coupure > 0 ? titre.slice(0, coupure).trim() : titre;
}

/**
 * Articles d'une source via Google News, ou null (aucun article, flux illisible).
 * Google ne donne ni résumé ni catégorie : titre, lien et date seulement.
 */
export async function lireGoogleNews(source, maintenant = Date.now()) {
  const adresse = adresseGoogleNews(source);
  if (!adresse) return null;
  const reponse = await telecharger(adresse);
  const items = reponse.ok ? analyser(reponse.texte, maintenant) : null;
  if (!items || items.length === 0) return null;
  return items.map((item) => ({ title: sansEditeur(item.title), primaryLink: item.primaryLink, publishDate: item.publishDate }));
}

/**
 * Lecture d'une source : son flux, sinon Google News ; en cas d'échec des deux,
 * l'erreur du flux. Source « secoursSiVide » (n°33, ELLE) : un flux lu mais
 * sans aucun article des 80 dernières heures (flux figé) passe aussi par Google News.
 */
export async function lireAvecSecours(source, maintenant = Date.now()) {
  const resultat = await lireSource(source.url, maintenant);
  if (resultat.ok && !(source?.secoursSiVide === true && resultat.items.length === 0)) return resultat;
  const items = await lireGoogleNews(source, maintenant);
  if (items) return { ok: true, items, via: resultat.ok ? "Google News (son flux n'avait aucun article récent)" : "Google News" };
  return resultat;
}

// ---------------------------------------------------------------------------
// Programme
// ---------------------------------------------------------------------------

async function principal() {
  const sources = JSON.parse(await readFile(new URL("./sources.json", import.meta.url), "utf8"));
  const urls = [...new Set(sources.map((s) => s.url))];
  const noms = new Map(sources.map((s) => [s.url, s.nom]));
  const parUrl = new Map(sources.map((s) => [s.url, s]));
  const maintenant = Date.now();
  const precedent = {};
  for (const fichier of Object.values(FICHIERS)) Object.assign(precedent, await lirePrecedent(fichier.precedent));
  const resultats = new Map();
  let suivant = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLELE, urls.length) }, async () => {
      while (suivant < urls.length) {
        const url = urls[suivant];
        suivant += 1;
        resultats.set(url, avecPrecedent(await lireAvecSecours(parUrl.get(url), maintenant), precedent[url], maintenant));
      }
    }),
  );
  // Un fichier par rubrique, toujours écrit (vide si la rubrique n'a pas de source), même ordre que sources.json.
  const genereLe = new Date().toISOString();
  for (const [rubrique, fichier] of Object.entries(FICHIERS)) {
    const urlsRubrique = urls.filter((url) => rubriqueDe(parUrl.get(url)) === rubrique);
    const flux = Object.fromEntries(urlsRubrique.map((url) => [url, resultats.get(url)]));
    const lues = Object.values(flux).filter((f) => f.ok && !f.erreur);
    const articles = Object.values(flux).reduce((total, f) => total + (f.ok ? f.items.length : 0), 0);
    const sortie = { version: 1, genereLe, bilan: { sources: urlsRubrique.length, lues: lues.length, articles }, flux };
    await writeFile(new URL(`./${fichier.sortie}`, import.meta.url), JSON.stringify(sortie) + "\n");
    if (urlsRubrique.length === 0 && rubrique !== "tech") continue;
    console.log(`${fichier.libelle}${lues.length}/${urlsRubrique.length} flux lus · ${articles} articles des 80 dernières heures`);
    for (const [url, f] of Object.entries(flux)) {
      if (!f.ok || f.erreur) console.log(`  ✗ ${noms.get(url) ?? url} — ${f.erreur} (${url})`);
      else if (f.via) console.log(`  ↪ ${noms.get(url) ?? url} lu via ${f.via}`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await principal();
