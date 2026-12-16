// Offres d'emploi du Cockpit (« Mon futur job ») : recherche continue.
//
// Lancé par le workflow à chaque passage du relais (toutes les 30 minutes),
// mais ne cherche vraiment que toutes les 6 heures (ou quand l'appli le
// demande : bouton « Chercher maintenant », critères modifiés).
//
// Lit dans Firestore, avec le compte de service du relais (celui des rappels),
// les critères déposés par l'appli : espaces/{uid}/emplois/criteres (pays,
// familles de postes, mots en plus ou à exclure, entreprises ajoutées). Lit
// ensuite les pages carrières publiques des entreprises de
// emplois-sources.json (et de celles ajoutées dans l'appli) par les accès
// publics prévus pour afficher leurs offres (Greenhouse, Lever, Ashby,
// SmartRecruiters, Workable, Recruitee, Workday, Eightfold, Jibe,
// SuccessFactors, Oracle, Avature, Apple, Amazon, Google, TikTok, IBM,
// Atlassian, The Muse). Une entreprise sans plateforme connue est cherchée sur
// chacune (découverte gardée dans l'état ; un tableau vide ne compte que faute
// de mieux, n°44). Sites sans API publique (n°45 : Klarna, Shopify,
// Disney) : les liens de leur page d'offres ou de leur plan du
// site, puis la fiche de chaque offre utile (lecteur « fiches »).
//
// Pannes (n°45) : une requête en panne passagère est réessayée une fois ; une
// lecture coupée en route garde ce qu'elle a lu (« lue en partie ») ; Workday
// et Eightfold ralentissent d'eux-mêmes quand le site refuse (HTTP 429).
//
// Règles des sites (n°44) : le robots.txt de chaque site carrières est lu et
// respecté (voir verifierRobots) ; Meta, qui interdit toute collecte
// automatique, n'est plus lue (alerte à créer dans l'appli).
// n°46 : une page de vérification anti-robot (Cloudflare « Just a moment… »,
// « verify that you're not a robot »…) n'est jamais contournée : la source
// est signalée « bloque les robots » (voir pageAntiRobot). ServiceNow (tout
// son site) n'est donc plus lue, et IBM ne passe plus par careers.ibm.com.
// n°47 : IBM — « match_all » refusé (HTTP 400) : toutes les offres = « bool »
// vide ; chaque manière d'interroger qui échoue passe à la suivante et l'essai
// dit ce qu'IBM a répondu à chacune. File Eightfold dans l'ordre de la plus
// ancienne lecture (Autodesk n'est plus toujours remise). Pages de liste :
// lieu écrit sans classe ni étiquette (carte de l'offre, Shopify) et titre
// tel qu'écrit dans le lien plutôt que tiré de l'adresse.
// n°48 : expérience demandée (« a » : années minimum, 0 = débutants bienvenus,
// « e » = sans durée, « n » = rien de dit ; « ap » : la phrase), d'après les
// qualifications minimales du texte entier de l'annonce (`texte` des
// lecteurs qui l'ont ; jamais les qualifications « préférées »), et pour
// Apple d'après sa fiche détaillée (completerExperience : reprise des
// recherches précédentes, 150 fiches au plus par recherche). Sans texte :
// pas de « a » (annonce non lue).
//
// « node emplois.mjs --essai [noms…] » (Cloud Shell) : essai des grandes
// entreprises, pour le seul mot « marketing », sans rien écrire (titre et lieu
// d'un exemple, fiches décrites), puis ce que chaque robots.txt permet.
//
// Workday (n°42) : requêtes faites par curl (son pare-feu refuse le moteur
// réseau de Node), une à la fois, avec le nom honnête du relais.
// Oracle Recruiting Cloud (n°43) : Dell, parti de Workday ; Uber (n°44).
//
// Garde toutes les offres marketing, ventes et proches (aucun tri caché :
// seules les offres hors des pays choisis sont écartées, et comptées ; plus
// de limite de 6 000 depuis la n°43, voir ranger()), puis
// les range dans espaces/{uid}/emplois/offres-{n} (lots d'environ 850 Ko) et
// écrit le bilan dans espaces/{uid}/emplois/etat : sources lues ou en échec,
// nouvelles offres (pour la notification du matin, composée par rappels.mjs).
//
// Le dépôt est public : le journal n'affiche QUE des nombres (jamais un nom
// d'entreprise, un critère ou une offre).

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { jetonAcces, versFirestore, versJs } from "./rappels.mjs";

const URL_FIRESTORE = process.env.RAPPELS_URL_FIRESTORE || "https://firestore.googleapis.com/v1";
export const INTERVALLE_MS = 6 * 3600_000;
const DELAI_REQUETE_MS = 15_000;
// n°43 : 18 minutes (14 avant) pour que la file Workday, une requête à la
// fois, passe toutes ses entreprises. n°44 : 24 minutes (5 entreprises Workday
// encore remises le 16/12, en 19 min 52 s) ; le job GitHub a 40 minutes.
// n°45 : 38 minutes (la recherche du 16/12 a pris ses 24 minutes : Microsoft,
// Netflix, Qualcomm et 7 entreprises Workday lues en partie) ; le job a 55 minutes,
// et la recherche n'a lieu que toutes les 6 heures.
const BUDGET_MS = Number(process.env.EMPLOIS_BUDGET_MS) || 38 * 60_000;
const CONCURRENCE = 8;
// n°43 : plus de limite de 6 000 offres. Ce plafond n'est qu'un garde-fou ;
// la vraie limite est la place (20 lots de 850 Ko, environ 17 Mo), voir ranger().
export const MAX_OFFRES = 30000;
const TAILLE_LOT = 850_000;
export const MAX_LOTS = 20;
const GARDER_SI_ECHEC_MS = 21 * 24 * 3600_000;
const REDECOUVRIR_MS = 7 * 24 * 3600_000;
const REVERIFIER_VIDE_MS = 24 * 3600_000;
const RECENTS_MAX = 300;
const NAVIGATEUR = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const UA_RELAIS = "cockpit-relais/1.0 (lecture des offres publiques)";
const PAUSE = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Classement des postes
// ---------------------------------------------------------------------------

const RE_MARKETING =
  /\b(marketing|marketeur|marketer|brand|branding|growth|demand gen(eration)?|go[- ]to[- ]market|gtm|campaigns?|content (strategist|strategy|manager|marketing|lead|creator|producer)|social media|community (manager|lead|specialist)|communications?|comms|public relations|pr (manager|specialist|lead|director)|events? (manager|marketing|lead|specialist|producer)|[ée]?v[ée]nementiel|influencer|influence|crm|lifecycle|user acquisition|seo|sem|paid (media|social|search)|performance marketing|media (planner|buyer|manager)|advertising|copywriter|creative strateg\w*|market research|consumer insights?|insights (manager|analyst|lead)|product marketing|pmm|field marketing|channel marketing|partner marketing|evangelist|developer relations|devrel|e-?commerce|merchandis\w*|chef de produit|chef de projet marketing|charg[ée]e? de (communication|marketing)|responsable (marketing|communication)|storytelling|launch)\b/i;
const RE_VENTES =
  /\b(sales|account executive|account manager|account director|key account|business development|business developer|bdr|sdr|partnerships?|partner (manager|development|success|lead)|alliances?|channel (manager|sales|partner|account)|customer success|client (partner|director|executive|manager)|commercial|commerciale|ing[ée]nieure? commerciale?|presales|pre-sales|solutions? (consultant|specialist|executive)|territory|inside sales|revenue|business (pro|expert)|retail (specialist|expert|business)|charg[ée]e? d'affaires|grands comptes|vente|ventes)\b/i;
const RE_PROCHE =
  /\b(strategy (&|and) operations|strategy and ops|business operations|bizops|go-to-market operations|gtm (operations|programs?|strategy)|programme? manager,? (marketing|business|sales|partner)|business (analyst|strategy)|chef de projet|product launch)\b/i;
// Postes sans rapport, même si un mot plus haut y figure (« Talent Acquisition », « Communications Engineer »…).
const RE_HORS_SUJET =
  /\b(talent acquisition|recruit(er|ing|ment)|software|engineer(ing)?|developer(?! relations)|d[ée]veloppeur|data scientist|machine learning|accountant|comptable|legal|counsel|attorney|lawyer|juriste|nurse|driver|warehouse|technician|mechanic|payroll|tax)\b/i;
const RE_GARDE_MALGRE_TOUT = /\b(marketing|sales|business development|partner|account (executive|manager)|evangelist|developer relations|presales|pre-sales|solutions? consultant|go-to-market|gtm)\b/i;

/** Famille du poste : « m » marketing et communication, « v » ventes et partenariats, « p » proche (stratégie, GTM), sinon null. */
export function familleDuPoste(titre, { motsPlus = [], motsExclus = [] } = {}) {
  const t = String(titre ?? "");
  if (!t) return null;
  const bas = t.toLowerCase();
  if (motsExclus.some((m) => m && bas.includes(m))) return null;
  const plus = motsPlus.some((m) => m && bas.includes(m));
  const m = RE_MARKETING.test(t);
  const v = RE_VENTES.test(t);
  const p = RE_PROCHE.test(t);
  if (!m && !v && !p && !plus) return null;
  if (RE_HORS_SUJET.test(t) && !RE_GARDE_MALGRE_TOUT.test(t) && !plus) return null;
  if (m) return "m";
  if (v) return "v";
  return "p";
}

/** Niveau : « stage » (stage, alternance), « debut » (jeune diplômé, junior), « » (intermédiaire), « senior », « direction ». */
export function niveauDuPoste(titre) {
  const t = String(titre ?? "");
  if (/\b(intern|internship|stage|stagiaire|apprenti|apprentice|alternan\w*|working student|werkstudent|co-?op|placement year|summer analyst)\b/i.test(t)) return "stage";
  if (/\b(director|head of|vp|vice[- ]president|chief|cmo|cro|directeur|directrice|general manager|associate director|managing director)\b/i.test(t)) return "direction";
  if (/\b(senior|sr\.?|lead|principal|staff|expert|confirm[ée]e?|iii|iv)\b/i.test(t) && !/\b(business expert|retail expert)\b/i.test(t)) return "senior";
  if (/\b(graduate|new grad|entry[- ]level|junior|jr\.?|early career|early in career|university|campus|rotational|trainee|d[ée]butant|jeune dipl[ôo]m[ée]|associate|coordinator|assistant|i)\b/i.test(t)) return "debut";
  return "";
}

/** Type de contrat lisible dans le titre : « cdd » (temporaire, freelance), « stage », sinon « » (poste permanent supposé). */
export function contratDuPoste(titre, indice = "") {
  const t = `${titre ?? ""} ${indice ?? ""}`;
  if (/\b(intern|internship|stage|apprenti|alternan\w*|working student)\b/i.test(t)) return "stage";
  if (/\b(contract|contractor|temporary|temp|fixed[- ]term|cdd|freelance|interim|int[ée]rim|maternity cover|parental leave cover|seasonal)\b/i.test(t)) return "cdd";
  return "";
}

// ---------------------------------------------------------------------------
// Lieux → pays (ISO à deux lettres)
// ---------------------------------------------------------------------------

const PAYS_NOMS = {
  FR: ["france", "paris", "lyon", "marseille", "toulouse", "bordeaux", "lille", "nantes", "nice", "sophia antipolis", "montpellier", "rennes", "strasbourg", "grenoble", "issy-les-moulineaux", "issy les moulineaux", "neuilly", "boulogne-billancourt", "la défense", "la defense", "levallois", "ile-de-france", "île-de-france"],
  GB: ["united kingdom", "uk", "u.k.", "england", "scotland", "wales", "great britain", "royaume-uni", "london", "londres", "manchester", "edinburgh", "glasgow", "cambridge, uk", "oxford", "bristol", "birmingham", "leeds", "belfast", "reading, uk", "slough"],
  IE: ["ireland", "irlande", "dublin", "cork", "galway"],
  US: ["united states", "usa", "u.s.", "us", "états-unis", "etats-unis", "new york", "nyc", "san francisco", "seattle", "cupertino", "sunnyvale", "mountain view", "palo alto", "menlo park", "san jose", "los angeles", "culver city", "santa monica", "austin", "boston", "chicago", "denver", "atlanta", "miami", "dallas", "houston", "washington, dc", "washington dc", "redmond", "bellevue", "portland", "san diego", "nashville", "raleigh", "salt lake city", "pittsburgh", "philadelphia", "phoenix", "minneapolis", "detroit", "irvine", "oakland", "brooklyn", "burbank", "glendale", "anaheim", "orlando", "lake buena vista", "kissimmee", "hollywood", "beverly hills", "playa vista", "redwood city", "santa clara", "san mateo", "san bruno", "los gatos", "jersey city", "hoboken", "arlington", "reston", "herndon", "charlotte", "scottsdale", "boulder", "columbus", "indianapolis", "remote - us", "remote, us", "us remote", "remote us"],
  CA: ["canada", "toronto", "vancouver", "montreal", "montréal", "ottawa", "calgary", "waterloo"],
  CH: ["switzerland", "suisse", "zurich", "zürich", "geneva", "genève", "geneve", "lausanne", "basel", "bern"],
  NL: ["netherlands", "pays-bas", "amsterdam", "rotterdam", "utrecht", "the hague", "eindhoven"],
  BE: ["belgium", "belgique", "brussels", "bruxelles", "antwerp", "anvers"],
  LU: ["luxembourg"],
  DE: ["germany", "allemagne", "deutschland", "berlin", "munich", "münchen", "hamburg", "frankfurt", "cologne", "köln", "düsseldorf", "dusseldorf", "stuttgart"],
  ES: ["spain", "espagne", "españa", "madrid", "barcelona", "barcelone", "valencia", "malaga", "málaga"],
  IT: ["italy", "italie", "italia", "milan", "milano", "rome", "roma", "turin", "torino"],
  PT: ["portugal", "lisbon", "lisbonne", "lisboa", "porto"],
  SE: ["sweden", "suède", "suede", "stockholm", "gothenburg", "malmö", "malmo"],
  DK: ["denmark", "danemark", "copenhagen", "copenhague"],
  NO: ["norway", "norvège", "norvege", "oslo"],
  FI: ["finland", "finlande", "helsinki", "espoo"],
  AT: ["austria", "autriche", "vienna", "vienne", "wien"],
  PL: ["poland", "pologne", "warsaw", "varsovie", "krakow", "kraków"],
  CZ: ["czech", "czechia", "tchéquie", "prague", "praha"],
  SG: ["singapore", "singapour"],
  HK: ["hong kong"],
  JP: ["japan", "japon", "tokyo", "osaka"],
  CN: ["china", "chine", "shanghai", "beijing", "pékin", "shenzhen", "guangzhou"],
  TW: ["taiwan", "taïwan", "taipei"],
  KR: ["korea", "corée", "seoul", "séoul"],
  AU: ["australia", "australie", "sydney", "melbourne", "brisbane", "perth"],
  NZ: ["new zealand", "nouvelle-zélande", "auckland"],
  AE: ["united arab emirates", "uae", "émirats", "emirats", "dubai", "dubaï", "abu dhabi"],
  SA: ["saudi arabia", "arabie saoudite", "riyadh"],
  IL: ["israel", "israël", "tel aviv", "tel-aviv"],
  IN: ["india", "inde", "bangalore", "bengaluru", "hyderabad", "mumbai", "pune", "new delhi", "delhi", "gurgaon", "gurugram", "chennai", "noida"],
  BR: ["brazil", "brésil", "bresil", "brasil", "são paulo", "sao paulo", "rio de janeiro"],
  MX: ["mexico", "mexique", "méxico", "mexico city", "ciudad de méxico"],
  AR: ["argentina", "argentine", "buenos aires"],
  CO: ["colombia", "colombie", "bogota", "bogotá"],
  CL: ["chile", "chili", "santiago"],
  ZA: ["south africa", "afrique du sud", "johannesburg", "cape town"],
  MA: ["morocco", "maroc", "casablanca"],
  TR: ["turkey", "turquie", "türkiye", "istanbul"],
  GR: ["greece", "grèce", "athens", "athènes"],
  RO: ["romania", "roumanie", "bucharest", "bucarest"],
  HU: ["hungary", "hongrie", "budapest"],
  EE: ["estonia", "estonie", "tallinn"],
  MY: ["malaysia", "malaisie", "kuala lumpur"],
  TH: ["thailand", "thaïlande", "bangkok"],
  ID: ["indonesia", "indonésie", "jakarta"],
  PH: ["philippines", "manila"],
  VN: ["vietnam", "viêt nam", "ho chi minh", "hanoi"],
  EG: ["egypt", "égypte", "cairo"],
  NG: ["nigeria", "lagos"],
  KE: ["kenya", "nairobi"],
};
const ETATS_US = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
const ETATS_US_NOMS = ["california", "texas", "washington state", "new jersey", "massachusetts", "illinois", "colorado", "georgia", "florida", "north carolina", "virginia", "oregon", "utah", "arizona", "minnesota", "michigan", "pennsylvania", "ohio", "tennessee"];
const ISO3 = { FRA: "FR", GBR: "GB", IRL: "IE", USA: "US", CAN: "CA", CHE: "CH", NLD: "NL", BEL: "BE", LUX: "LU", DEU: "DE", ESP: "ES", ITA: "IT", PRT: "PT", SWE: "SE", DNK: "DK", NOR: "NO", FIN: "FI", AUT: "AT", POL: "PL", CZE: "CZ", SGP: "SG", HKG: "HK", JPN: "JP", CHN: "CN", TWN: "TW", KOR: "KR", AUS: "AU", NZL: "NZ", ARE: "AE", SAU: "SA", ISR: "IL", IND: "IN", BRA: "BR", MEX: "MX", ARG: "AR", COL: "CO", CHL: "CL", ZAF: "ZA", MAR: "MA", TUR: "TR", GRC: "GR", ROU: "RO", HUN: "HU", EST: "EE", MYS: "MY", THA: "TH", IDN: "ID", PHL: "PH", VNM: "VN", EGY: "EG", NGA: "NG", KEN: "KE" };
const ISO2 = new Set(Object.keys(PAYS_NOMS));
const ENTREES_PAYS = Object.entries(PAYS_NOMS)
  .flatMap(([code, noms]) => noms.map((nom) => [nom, code]))
  .sort((a, b) => b[0].length - a[0].length);
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RE_PAYS = ENTREES_PAYS.map(([nom, code]) => [new RegExp(`(^|[^a-zà-ÿ])${echapper(nom)}($|[^a-zà-ÿ])`, "i"), code]);

/** Pays d'un lieu écrit librement (« London, England, United Kingdom », « Austin, TX », « Remote - US »…) ; « » si inconnu. */
export function paysDuLieu(lieu, indice = "") {
  const brut = String(indice ?? "").trim().toUpperCase();
  if (ISO2.has(brut)) return brut;
  if (brut === "UK") return "GB";
  if (ISO3[brut]) return ISO3[brut];
  const texte = String(lieu ?? "").trim();
  if (!texte) return "";
  for (const [re, code] of RE_PAYS) if (re.test(texte)) return code;
  // « Austin, TX » / « Remote, CA » : un État américain en fin de lieu.
  const fin = texte.match(/,\s*([A-Z]{2})\b(?!.*,)/);
  if (fin && ETATS_US.has(fin[1])) return "US";
  if (ETATS_US_NOMS.some((nom) => texte.toLowerCase().includes(nom))) return "US";
  return "";
}

/**
 * Lieu d'une offre Workday. Une offre sur deux dit seulement « 2 Locations » :
 * le premier lieu est alors dans son adresse (/job/London/…).
 */
export function lieuWorkday(locationsText, externalPath) {
  const texte = String(locationsText ?? "").trim();
  const plusieurs = texte.match(/^(\d+)\s+locations?$/i);
  if (texte && !plusieurs) return texte;
  const segment = /^\/job\/([^/]+)\//.exec(String(externalPath ?? ""))?.[1];
  if (!segment) return texte;
  let lisible = segment;
  try {
    lisible = decodeURIComponent(segment);
  } catch {
    // Adresse mal encodée : le segment tel quel.
  }
  lisible = lisible.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!plusieurs) return lisible;
  const autres = Number(plusieurs[1]) - 1;
  return autres > 0 ? `${lisible} (+${autres} autre${autres > 1 ? "s" : ""} lieu${autres > 1 ? "x" : ""})` : lisible;
}

export function estTeletravail(...textes) {
  return textes.some((t) => /\b(remote|télétravail|teletravail|anywhere|home[- ]based|work from home|distributed)\b/i.test(String(t ?? "")));
}

// ---------------------------------------------------------------------------
// Textes
// ---------------------------------------------------------------------------

const ENTITES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", hellip: "…", mdash: "—", ndash: "–", bull: "•" };
export function decoderEntites(texte) {
  return String(texte ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, code) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : tout;
    }
    return ENTITES[code.toLowerCase()] ?? tout;
  });
}

/** Texte brut d'un extrait HTML (entités décodées deux fois : Greenhouse les double), coupé à `max`. */
export function texteBrut(html, max = 700) {
  let t = decoderEntites(decoderEntites(String(html ?? "")));
  t = t
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|li|h\d|div|br)>|<br\s*\/?>/gi, " · ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s*·\s*(·\s*)+/g, " · ")
    .replace(/\s+/g, " ")
    .replace(/^[\s·]+/, "")
    .trim();
  if (t.length <= max) return t;
  const coupe = t.slice(0, max - 1);
  const espace = coupe.lastIndexOf(" ");
  return `${espace > max * 0.7 ? coupe.slice(0, espace) : coupe}…`;
}

const couper = (t, max) => {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Date « AAAA-MM-JJ » depuis un instant, un nombre (ms ou s), un texte (« Dec 22, 2025 », « Posted 3 Days Ago »). */
export function dateDe(valeur, maintenant = Date.now()) {
  if (valeur === null || valeur === undefined || valeur === "") return "";
  if (typeof valeur === "number" && Number.isFinite(valeur)) {
    const ms = valeur < 1e12 ? valeur * 1000 : valeur;
    return new Date(ms).toISOString().slice(0, 10);
  }
  const t = String(valeur).trim();
  const ilYa = t.match(/(\d+)\+?\s*(day|jour)s?/i);
  if (/today|aujourd/i.test(t)) return new Date(maintenant).toISOString().slice(0, 10);
  if (/yesterday|hier/i.test(t)) return new Date(maintenant - 86_400_000).toISOString().slice(0, 10);
  if (ilYa && /ago|il y a|posted|publi/i.test(t)) return new Date(maintenant - Number(ilYa[1]) * 86_400_000).toISOString().slice(0, 10);
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString().slice(0, 10);
}

export function idOffre(source, natif) {
  return crypto.createHash("sha1").update(`${source}|${natif}`).digest("hex").slice(0, 12);
}

// ---------------------------------------------------------------------------
// Expérience demandée (n°48)
// ---------------------------------------------------------------------------

/** Texte entier d'une annonce, en blocs « · » (un retour à la ligne compte comme une fin de bloc), pour l'analyse. */
export function texteComplet(...parties) {
  return parties
    .filter((p) => typeof p === "string" && p.trim())
    .map((p) => texteBrut(p.replace(/\r?\n+/g, " · "), 12_000))
    .filter(Boolean)
    .join(" · ")
    .replace(/(?:\s*·\s*)+/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "");
}

const NOMBRES_MOTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, dix: 10, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, "fünf": 5, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const NOMBRE = `(\\d{1,2}|${Object.keys(NOMBRES_MOTS).join("|")})`;
const ANNEES = "(?:years?|yrs?|ans?|ann[ée]es?|jahren?|jahre|años?)";
const MOIS = "(?:months?|mois|monaten?|meses)";
const valeurNombre = (t) => (/^\d+$/.test(t) ? Number(t) : (NOMBRES_MOTS[t.toLowerCase()] ?? NaN));

// Titres de section (blocs courts, ou début de bloc suivi de « : »).
const TITRE_PREFERE = /^(?:(?:preferred|desired|desirable|bonus)(?: (?:points|qualifications?|requirements?|skills?|experience))?|nice[- ]to[- ]haves?|pluses|plus points|extra credit|additional (?:qualifications|skills|experience)|what (?:would|will|could) (?:make you stand out|set you apart)|it'?s a plus|qualifications? (?:souhait|appr[ée]ci)\w*|les plus|un plus|atouts?|ce qui (?:ferait|fera) la diff[ée]rence|w[üu]nschenswert|von vorteil|deseabl\w*)\b/i;
const TITRE_MINIMUM = /^(?:(?:minimum|basic|required|essential|must[- ]have|key|core|job|position|role)\s+)?(?:qualifications?|requirements?|skills?(?:\s*(?:&|and)\s*(?:experience|qualifications))?|experience(?:\s*(?:&|and)\s*skills)?)\b|^must[- ]haves?\b|^(?:what you(?:'ll| will)? (?:need|bring)|what we(?:'re| are)? looking for|who you are|about you|your profile|you (?:have|bring|are|might be)|profil recherch[ée]|votre profil|vos comp[ée]tences|le profil|pr[ée]requis|comp[ée]tences (?:requises|attendues)|qualifications requises|ihr profil|dein profil|das bringst du mit|requisitos)\b/i;
const TITRE_AUTRE = /^(?:responsibilit(?:y|ies)|what you(?:'ll| will) do|about (?:the |this )?(?:role|job|team|position|company|us)|the role|job description|role description|description|overview|summary|benefits|perks|compensation|salary|pay (?:range|transparency)|our (?:offer|benefits|values|team)|why (?:join|work)|missions?|vos missions|le poste|vos responsabilit[ée]s|avantages|r[ée]mun[ée]ration|[àa] propos|qui sommes-nous|deine aufgaben|ihre aufgaben|wir bieten)\b/i;

/**
 * Titre de section d'un bloc : { type, enLigne } ; enLigne : « Must have: 2+
 * years… », le reste du bloc fait partie de la section. Un titre seul est court,
 * sans chiffre ni phrase (« You have 2+ years of experience. » n'en est pas un).
 */
function titreDeSection(bloc) {
  const b = bloc.replace(/^[#*•●▪\-–—\s]+/, "").trim();
  const enLigne = /^[^:\d]{2,60}:\s*\S/.test(b);
  const seul = !enLigne && b.length <= 70 && !/\d/.test(b) && (b.endsWith(":") || b.split(/\s+/).length <= 6);
  if (!enLigne && !seul) return null;
  const tete = (enLigne ? b.slice(0, b.indexOf(":")) : b.replace(/[:.]\s*$/, "")).trim();
  // Le titre entier (« Minimum qualifications and experience » : un petit complément est permis), pas une phrase qui commence pareil.
  const entier = (re) => {
    const m = tete.match(re);
    return Boolean(m) && /^(?:(?:&|and|et|und|y|\/)\s+[\w'’-]+(?:\s+[\w'’-]+)?)?$/i.test(tete.slice(m[0].length).trim());
  };
  if (entier(TITRE_PREFERE)) return { type: "pref", enLigne };
  if (entier(TITRE_MINIMUM)) return { type: "min", enLigne };
  if (entier(TITRE_AUTRE)) return { type: "autre", enLigne };
  return null;
}

// Une phrase « souhaitée » (jamais une exigence), ou qui parle de l'entreprise (« with 20+ years of experience, we… »).
const PHRASE_PREFEREE = /\b(?:preferred|nice[- ]to[- ]have|ideally|is a plus|a plus|bonus|desir(?:ed|able)|advantageous|id[ée]alement|un plus|appr[ée]ci[ée]e?s?|serait un atout|w[üu]nschenswert|von vorteil|deseable)\b/i;
const PHRASE_ENTREPRISE = /\b(?:our|we have|we've|we have been|join (?:a|the|our) team|nous avons|notre|nos|rejoignez|rejoindre|founded|since (?:19|20)\d\d|depuis plus de|unser\w*)\b/i;
const PHRASE_CANDIDAT = /\b(?:you|your|candidate|someone|applicant|ideal|vous|votre|tu|ton|du hast|sie haben)\b/i;
// Débutants bienvenus (dans l'annonce, ou dans le titre).
const JUNIOR_TEXTE = /\b(?:entry[- ]level|new grad(?:uate)?s?|recent grad(?:uate)?s?|graduate (?:program(?:me)?|scheme|role|position|opportunit\w*|hire)|early[- ]career|early in (?:your|their) career|no (?:prior |previous )?(?:professional |work )?experience (?:is )?(?:required|necessary|needed)|less than (?:1|2|one|two) years?|jeunes? dipl[ôo]m[ée]e?s?|d[ée]butant(?:e|s|es)? (?:accept|bienvenu)\w*|premi[èe]re exp[ée]rience|sans exp[ée]rience|aucune exp[ée]rience (?:requise|n[ée]cessaire|exig[ée]e)|berufseinsteiger\w*|erste (?:berufs)?erfahrung|absolvent\w*|reci[ée]n titulad\w*)\b/i;
const JUNIOR_TITRE = /\b(?:junior|jr\.?|graduate|new grad|entry[- ]level|intern(?:ship)?|trainee|apprenti\w*|alternan\w*|stagiaire|stage|early career|campus|d[ée]butant|werkstudent|working student|praktik\w*|becario)\b/i;
// Expérience demandée sans durée chiffrée.
const SANS_DUREE = /\b(?:(?:extensive|significant|substantial|considerable|proven|solid|seasoned)\s+(?:[a-z-]+\s+){0,3}?(?:experience|track record)|(?:several|many|multiple|numerous) years|years of (?:relevant |professional |progressive |hands-on |industry )?experience|seasoned|solide exp[ée]rience|exp[ée]rience (?:significative|confirm[ée]e|solide|av[ée]r[ée]e|probante)|plusieurs ann[ée]es|mehrj[äa]hrige|langj[äa]hrige)\b/i;

/** Années demandées dans une phrase : [{ min, index }] (plages : le bas ; mois : 0). */
function anneesDansPhrase(phrase) {
  const t = phrase.toLowerCase();
  const trouvees = [];
  const plages = [];
  // `fort` : plage (« 3-5 years ») ou « + » (« 5+ years ») : la suite « in/of/working… » suffit alors.
  const accepter = (debut, fin, min, fort) => {
    if (!Number.isFinite(min) || min > 15) return;
    const apres = t.slice(fin, fin + 70);
    const avant = t.slice(Math.max(0, debut - 40), debut);
    if (/^\s*[-–]?\s*(?:old|ago|of age|d['’][âa]ge|alt|contract|contrat|warranty|garantie|degree|dipl[ôo]me|program|programme|course|cursus|guarantee)\b/.test(apres)) return;
    if (/(?:past|next|last|prochaines?|derni[èe]res?|over the|in the|within the|during the|pendant|depuis)\s*$/.test(avant)) return;
    const contexte =
      /exp[ée]rien|erfahrung|experiencia/.test(apres.slice(0, 60)) ||
      (fort && /^\s*(?:['’]s?\s*)?(?:of|in|working|as|managing|leading|building|running|driving|within|across|at|on|with|selling|owning|delivering|dans|en|chez|im)\b/.test(apres)) ||
      /(?:at least|minimum(?: of)?|min\.?|au moins|au minimum|minimum de|mindestens|al menos)\s*$/.test(avant) ||
      /exp[ée]rien\w*\s*(?:[:\-–]|of|de|d['’]au moins|d['’]environ|d['’]un minimum de|minimum|requise?)?\s*(?:at least|minimum|au moins)?\s*$/.test(avant);
    if (contexte) trouvees.push({ min, index: debut });
  };
  for (const m of t.matchAll(new RegExp(`(?<![\\w-])${NOMBRE}\\s*\\+?\\s*(?:-|–|—|to|à|a|bis)\\s*${NOMBRE}\\s*\\+?\\s*${ANNEES}(?![a-zà-ÿ])`, "giu"))) {
    plages.push([m.index, m.index + m[0].length]);
    accepter(m.index, m.index + m[0].length, valeurNombre(m[1]), true);
  }
  const dansUnePlage = (i) => plages.some(([d, f]) => i >= d && i < f);
  for (const m of t.matchAll(new RegExp(`(?<![\\w-])${NOMBRE}\\s*\\)?\\s*(\\+|plus)?\\s*${ANNEES}(?![a-zà-ÿ-])`, "giu"))) {
    if (dansUnePlage(m.index)) continue;
    accepter(m.index, m.index + m[0].length, valeurNombre(m[1]), Boolean(m[2]));
  }
  for (const m of t.matchAll(new RegExp(`(?<![\\w-])${NOMBRE}\\s*(\\+)?\\s*${MOIS}(?![a-zà-ÿ-])`, "giu"))) {
    if (dansUnePlage(m.index)) continue;
    const mois = valeurNombre(m[1]);
    accepter(m.index, m.index + m[0].length, Number.isFinite(mois) ? Math.floor(mois / 12) : NaN, Boolean(m[2]));
  }
  return trouvees;
}

/** Morceau d'une phrase autour d'un passage (90 caractères au plus). */
function morceauDePhrase(phrase, index = 0) {
  const p = phrase.replace(/^[#*•●▪\-–—\s]+/, "").replace(/\s+/g, " ").trim();
  if (p.length <= 90) return p;
  const debut = Math.max(0, Math.min(index - 25, p.length - 89));
  const morceau = p.slice(debut, debut + 88).trim();
  return `${debut > 0 ? "…" : ""}${morceau}…`;
}

/**
 * n°48 : expérience demandée par une annonce, d'après ses qualifications
 * minimales (jamais les « préférées »), ou null sans texte (annonce non lue).
 * { a, ap } : a = années minimum (0 : débutants bienvenus ; plusieurs
 * exigences : la plus haute), « e » : expérience demandée sans durée, « n » :
 * rien de dit ; ap = la phrase de l'annonce (90 caractères au plus).
 */
export function experienceDemandee(texte, titre = "") {
  const brut = String(texte ?? "").trim();
  if (!brut) return null;
  const blocs = brut.split(/\s*·\s*/).map((b) => b.trim()).filter(Boolean);
  let mode = "debut";
  let vuMinimum = false;
  const parMode = { debut: [], min: [], autre: [] };
  for (const bloc of blocs) {
    const tete = titreDeSection(bloc);
    if (tete) {
      mode = tete.type;
      if (mode === "min") vuMinimum = true;
      if (!tete.enLigne) continue;
    }
    if (mode !== "pref") parMode[mode].push(bloc);
  }
  const enPhrases = (liste) => liste.flatMap((b) => b.split(/(?<=[.;!?])\s+(?=[A-ZÀ-Ý0-9•\-–])/)).map((p) => p.trim()).filter(Boolean);
  const exigences = enPhrases(vuMinimum ? parMode.min : [...parMode.debut, ...parMode.autre]);
  const ailleurs = vuMinimum ? enPhrases([...parMode.debut, ...parMode.autre]) : [];
  const toutes = [...exigences, ...ailleurs];
  // Années : d'abord dans les qualifications minimales, sinon dans le reste (hors « préférées »).
  for (const phrases of [exigences, ailleurs]) {
    let meilleure = null;
    for (const phrase of phrases) {
      if (PHRASE_PREFEREE.test(phrase)) continue;
      if (PHRASE_ENTREPRISE.test(phrase) && !PHRASE_CANDIDAT.test(phrase)) continue;
      for (const a of anneesDansPhrase(phrase)) if (!meilleure || a.min > meilleure.min) meilleure = { ...a, phrase };
    }
    if (meilleure) return { a: meilleure.min, ap: morceauDePhrase(meilleure.phrase, meilleure.index) };
  }
  const debutant = toutes.find((p) => JUNIOR_TEXTE.test(p) && !PHRASE_PREFEREE.test(p));
  if (debutant) return { a: 0, ap: morceauDePhrase(debutant, debutant.search(JUNIOR_TEXTE)) };
  if (JUNIOR_TITRE.test(String(titre ?? ""))) return { a: 0, ap: "" };
  const solide = toutes.find((p) => SANS_DUREE.test(p) && !PHRASE_PREFEREE.test(p) && !(PHRASE_ENTREPRISE.test(p) && !PHRASE_CANDIDAT.test(p)));
  if (solide) return { a: "e", ap: morceauDePhrase(solide, solide.search(SANS_DUREE)) };
  return { a: "n", ap: "" };
}

// ---------------------------------------------------------------------------
// Accès réseau
// ---------------------------------------------------------------------------

/** Début d'une réponse JSON inattendue (pour l'essai dans Cloud Shell). */
const extraitDe = (valeur) => {
  try {
    return couper(JSON.stringify(valeur ?? null) ?? "", 160);
  } catch {
    return "";
  }
};

class ErreurSource extends Error {
  /** `extrait` : début de la réponse refusée (pour l'essai dans Cloud Shell, jamais dans le journal public). */
  constructor(message, statut = 0, extrait = "") {
    super(message);
    this.statut = statut;
    this.extrait = extrait;
  }
}

/**
 * n°46 : page de vérification anti-robot (Cloudflare « Just a moment… »,
 * « verify that you're not a robot » d'IBM, captcha…). Le Cockpit ne la
 * contourne jamais : la source est signalée « bloque les robots », avec un
 * lien vers ses offres. Une page ordinaire (HTTP 200) n'est regardée qu'avec
 * les formules d'une vraie vérification (beaucoup de pages normales chargent
 * un script de Cloudflare ou le captcha d'un formulaire) ; une réponse de
 * refus (`refus` : HTTP 401, 403, 503) l'est aussi avec les traces de ces outils.
 */
const ANTI_ROBOT_PAGE = /<title>\s*(just a moment|un instant|attention required|verifying you are human)|verify (that )?you(?:'|’)?re not a robot|verify (that )?you are (a )?human|are you a robot|enable javascript and cookies to continue|px-captcha|captcha-delivery\.com/i;
const ANTI_ROBOT_REFUS = /cf-chl|cf_chl_opt|challenge-platform|captcha|datadome|perimeterx|incapsula|access denied/i;
export function pageAntiRobot(texte, { refus = false } = {}) {
  const t = String(texte ?? "");
  return ANTI_ROBOT_PAGE.test(t) || (refus && ANTI_ROBOT_REFUS.test(t));
}
export const MESSAGE_ANTI_ROBOT = "son site demande une vérification anti-robot (non contournée)";
const erreurAntiRobot = (statut, extrait) => Object.assign(new ErreurSource(MESSAGE_ANTI_ROBOT, statut, extrait), { antiRobot: true });

/**
 * Requête d'un site carrières. `corps` : JSON ; `formulaire` : champs envoyés
 * comme un formulaire ; `garderMethode` : suit les redirections en gardant la
 * méthode (une redirection ordinaire change un POST en GET, et la page répond 404).
 */
async function demander(url, options = {}) {
  await verifierRobots(url, async (adresse) => (await demander(adresse, { brut: true, navigateur: options.navigateur === true })).texte);
  // n°45 : une panne passagère (délai dépassé, réseau, HTTP 500/502/503/504) est
  // réessayée une fois après une courte pause (Apple, le 16/12 : toute la
  // lecture perdue pour une seule page trop lente). Jamais pour un refus
  // (HTTP 429) : chaque plateforme a sa propre façon d'attendre.
  const reprises = options.reprises ?? 1;
  for (let essai = 0; ; essai += 1) {
    try {
      return await demanderUneFois(url, options);
    } catch (e) {
      if (essai >= reprises || !panneePassagere(e)) throw e;
      await PAUSE(nombreEnv("EMPLOIS_PAUSE_REPRISE_MS", 3000) * (essai + 1));
    }
  }
}

/** Panne qui vaut une seconde tentative (n°45). */
export const panneePassagere = (e) => e instanceof ErreurSource && !e.robots && !e.antiRobot && (e.message === "délai dépassé" || e.message === "réseau injoignable" || [500, 502, 503, 504].includes(e.statut));

async function demanderUneFois(url, { methode = "GET", corps, formulaire, entetes = {}, brut = false, navigateur = false, garderMethode = false, delaiMs = DELAI_REQUETE_MS } = {}) {
  let reponse;
  let adresse = url;
  for (let saut = 0; ; saut += 1) {
    try {
      reponse = await fetch(adresse, {
        method: methode,
        headers: {
          "User-Agent": navigateur ? NAVIGATEUR : UA_RELAIS,
          Accept: brut ? "text/html,application/json;q=0.9,*/*;q=0.8" : "application/json",
          ...(corps ? { "Content-Type": "application/json" } : {}),
          ...(formulaire ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          ...entetes,
        },
        body: corps ? JSON.stringify(corps) : formulaire ? new URLSearchParams(formulaire).toString() : undefined,
        redirect: garderMethode ? "manual" : "follow",
        signal: AbortSignal.timeout(delaiMs),
      });
    } catch (e) {
      throw new ErreurSource(e?.name === "TimeoutError" ? "délai dépassé" : "réseau injoignable");
    }
    const suite = garderMethode && [301, 302, 303, 307, 308].includes(reponse.status) ? reponse.headers.get("location") : null;
    if (!suite || saut >= 3) break;
    adresse = new URL(suite, adresse).toString();
  }
  if (!reponse.ok) {
    const texte = (await Promise.resolve(reponse.text?.()).catch(() => "")) ?? "";
    const extrait = couper(texte, 160);
    // n°46 : vérification anti-robot (jamais contournée) ; HTTP 429 garde son sens (attendre), 404 le sien.
    if (![404, 429].includes(reponse.status) && pageAntiRobot(texte, { refus: [401, 403, 503].includes(reponse.status) })) throw erreurAntiRobot(reponse.status, extrait);
    throw new ErreurSource(`HTTP ${reponse.status}`, reponse.status, extrait);
  }
  // n°44 : le délai court aussi pendant la lecture de la réponse (page de Google
  // trop lente) : même message que pour une requête trop longue.
  const tropLong = (e) => e?.name === "TimeoutError" || e?.name === "AbortError";
  if (brut) {
    try {
      return { texte: await reponse.text(), reponse };
    } catch (e) {
      throw new ErreurSource(tropLong(e) ? "délai dépassé" : "réponse illisible");
    }
  }
  try {
    return await reponse.json();
  } catch (e) {
    throw new ErreurSource(tropLong(e) ? "délai dépassé" : "réponse illisible");
  }
}

/** n°44 : liste lue en partie (temps écoulé, refus en cours de route) : les offres déjà trouvées de cette source restent. */
const enPartie = (liste) => Object.assign(liste, { partielle: true });

/**
 * Même requête JSON, faite par curl (Workday, n°42) : le pare-feu de Workday
 * refuse (HTTP 429) les requêtes du moteur réseau de Node quel que soit le
 * rythme, et répond aux mêmes faites par curl depuis la même machine.
 * curl absent : erreur marquée `sansCurl` (on repasse alors par fetch).
 */
function demanderCurl(url, { methode = "GET", corps, entetes = {}, navigateur = false, brut = false } = {}) {
  const args = ["-sS", "--compressed", "--max-time", String(Math.ceil(DELAI_REQUETE_MS / 1000)), "-X", methode, "-w", "\n%{http_code}", "-A", navigateur ? NAVIGATEUR : UA_RELAIS, "-H", "Accept: application/json"];
  if (corps) args.push("-H", "Content-Type: application/json", "--data-raw", JSON.stringify(corps));
  for (const [cle, valeur] of Object.entries(entetes)) args.push("-H", `${cle}: ${valeur}`);
  args.push(url);
  return new Promise((resoudre, rejeter) => {
    execFile(process.env.EMPLOIS_CURL || "curl", args, { maxBuffer: 32 * 1024 * 1024, timeout: DELAI_REQUETE_MS + 5000, encoding: "utf8" }, (err, sortie) => {
      if (err) {
        if (err.code === "ENOENT" || err.code === "EACCES") return rejeter(Object.assign(new ErreurSource("curl absent"), { sansCurl: true }));
        if (err.code === 28 || err.killed) return rejeter(new ErreurSource("délai dépassé"));
        if (err.code === 6 || err.code === 7) return rejeter(new ErreurSource("réseau injoignable"));
        return rejeter(new ErreurSource(`curl : erreur ${err.code ?? "inconnue"}`));
      }
      const fin = sortie.lastIndexOf("\n");
      const statut = Number(sortie.slice(fin + 1).trim());
      const texte = fin >= 0 ? sortie.slice(0, fin) : "";
      if (!Number.isInteger(statut) || statut < 200 || statut >= 300) return rejeter(new ErreurSource(`HTTP ${statut || "?"}`, statut || 0, couper(texte, 160)));
      if (brut) return resoudre(texte);
      try {
        resoudre(JSON.parse(texte));
      } catch {
        rejeter(new ErreurSource("réponse illisible", 0, couper(texte, 160)));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// robots.txt (n°44)
// ---------------------------------------------------------------------------
// Les pages et adresses internes des sites carrières ne sont lues que si le
// robots.txt du site le permet (RFC 9309 ; nom du relais « cockpit-relais »,
// sinon le groupe « * »). Pas de contrôle pour les API publiques documentées
// des plateformes d'offres, faites pour être lues par des programmes.
// Le 16/12 : Meta interdit toute collecte automatique sans permission écrite
// (avis en tête de son robots.txt), Google interdit les pages de résultats
// numérotées (« page= »).
const API_DOCUMENTEES = /(^|\.)(boards-api\.greenhouse\.io|api\.lever\.co|api\.eu\.lever\.co|api\.ashbyhq\.com|api\.smartrecruiters\.com|apply\.workable\.com|recruitee\.com|themuse\.com)$/i;
const NOM_ROBOT = "cockpit-relais";
const GARDER_ROBOTS_MS = 6 * 3600_000;

/** Règles du robots.txt qui s'appliquent au relais (son groupe, sinon « * »). */
export function reglesRobots(texte, nom = NOM_ROBOT) {
  const groupes = [];
  let courant = null;
  let suiteDAgents = false;
  for (const brute of String(texte ?? "").split(/\r?\n/)) {
    const ligne = brute.replace(/#.*$/, "").trim();
    const m = ligne.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const cle = m[1].toLowerCase();
    const valeur = m[2].trim();
    if (cle === "user-agent") {
      if (!courant || !suiteDAgents) {
        courant = { agents: [], regles: [] };
        groupes.push(courant);
      }
      courant.agents.push(valeur.toLowerCase());
      suiteDAgents = true;
      continue;
    }
    suiteDAgents = false;
    if ((cle === "allow" || cle === "disallow") && courant) courant.regles.push({ permis: cle === "allow", chemin: valeur });
  }
  const nommes = groupes.filter((g) => g.agents.includes(nom.toLowerCase()));
  return (nommes.length ? nommes : groupes.filter((g) => g.agents.includes("*"))).flatMap((g) => g.regles);
}

/** La règle qui décide pour `chemin` (chemin + paramètres de l'adresse) ; null = rien ne l'interdit. */
export function regleRobots(regles, chemin) {
  let meilleure = null;
  for (const r of regles) {
    if (!r.chemin) continue;
    const fin = r.chemin.endsWith("$");
    const motif = new RegExp(`^${(fin ? r.chemin.slice(0, -1) : r.chemin).split("*").map(echapper).join(".*")}${fin ? "$" : ""}`);
    if (!motif.test(chemin)) continue;
    if (!meilleure || r.chemin.length > meilleure.chemin.length || (r.chemin.length === meilleure.chemin.length && r.permis)) meilleure = r;
  }
  return meilleure;
}

const robotsParSite = new Map();
/** Ce que chaque robots.txt a répondu pendant ce passage (affiché par l'essai). */
export const bilanRobots = new Map();
export function oublierRobots() {
  robotsParSite.clear();
  bilanRobots.clear();
}

async function robotsDuSite(origine, lire) {
  const connu = robotsParSite.get(origine);
  if (connu && Date.now() - connu.le < GARDER_ROBOTS_MS) return connu.promesse;
  const promesse = (async () => {
    try {
      return { regles: reglesRobots(await lire(`${origine}/robots.txt`)) };
    } catch (e) {
      // RFC 9309 : pas de robots.txt (4xx) = tout est permis ; serveur en panne ou injoignable = rien, pour cette fois.
      if (e?.statut >= 400 && e?.statut < 500) return { regles: [], absent: true };
      return { injoignable: true };
    }
  })();
  robotsParSite.set(origine, { le: Date.now(), promesse });
  return promesse;
}

/** Lève une erreur si le robots.txt du site interdit l'adresse (rien pour les API documentées). */
async function verifierRobots(url, lire) {
  const u = new URL(url);
  if (API_DOCUMENTEES.test(u.hostname) || u.pathname === "/robots.txt") return;
  const r = await robotsDuSite(u.origin, lire);
  const chemin = `${u.pathname}${u.search}`;
  if (r.injoignable) {
    bilanRobots.set(u.host, "robots.txt injoignable : rien lu cette fois");
    throw new ErreurSource("robots.txt du site injoignable", 0);
  }
  const regle = regleRobots(r.regles, chemin);
  if (regle && !regle.permis) {
    bilanRobots.set(u.host, `interdit (${regle.permis ? "Allow" : "Disallow"}: ${regle.chemin})`);
    throw Object.assign(new ErreurSource("le site refuse les robots sur cette page (robots.txt)", 0), { robots: true });
  }
  if (!bilanRobots.has(u.host)) bilanRobots.set(u.host, r.absent ? "pas de robots.txt : permis" : "permis");
}

/** Plus grand tableau d'objets portant `cles` dans une réponse JSON (forme qui change d'une version à l'autre). */
export function trouverListe(valeur, cles, profondeur = 0) {
  if (!valeur || typeof valeur !== "object" || profondeur > 12) return null;
  let meilleur = null;
  if (Array.isArray(valeur)) {
    if (valeur.length && valeur.every((v) => v && typeof v === "object" && cles.every((c) => c in v))) meilleur = valeur;
    for (const v of valeur.slice(0, 50)) {
      const t = trouverListe(v, cles, profondeur + 1);
      if (t && (!meilleur || t.length > meilleur.length)) meilleur = t;
    }
    return meilleur;
  }
  for (const v of Object.values(valeur)) {
    const t = trouverListe(v, cles, profondeur + 1);
    if (t && (!meilleur || t.length > meilleur.length)) meilleur = t;
  }
  return meilleur;
}

/** Objet JSON qui commence à `debut` dans `texte` (accolades équilibrées, chaînes comprises). */
export function objetJsonA(texte, debut) {
  if (texte[debut] !== "{") return null;
  let niveau = 0;
  let chaine = false;
  for (let i = debut; i < texte.length && i < debut + 200_000; i += 1) {
    const c = texte[i];
    if (chaine) {
      if (c === "\\") i += 1;
      else if (c === '"') chaine = false;
    } else if (c === '"') chaine = true;
    else if (c === "{") niveau += 1;
    else if (c === "}" && --niveau === 0) {
      try {
        return JSON.parse(texte.slice(debut, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Plateformes : chacune rend [{ natif, titre, lieu, url, date, extrait, pays?, teletravail?, contrat? }]
// ---------------------------------------------------------------------------

const PLATEFORMES_AUTO = ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "recruitee"];

// Workday (n°41) : ses serveurs refusent les rafales (HTTP 429), même entre
// entreprises différentes. Une requête Workday à la fois, au moins 0,8 s
// d'écart, et après un refus une pause (15 s, 30 s, 60 s) avant de réessayer.
// n°42 : ces refus visaient surtout le moteur réseau de Node (voir
// demanderCurl) ; les requêtes Workday passent donc par curl.
const nombreEnv = (nom, defaut) => (process.env[nom] !== undefined && Number.isFinite(Number(process.env[nom])) ? Number(process.env[nom]) : defaut);

/**
 * Rythme d'une plateforme qui limite les requêtes (n°45) : chaque refus
 * (HTTP 429) double l'écart entre deux requêtes, jusqu'à `max` ; il revient
 * de moitié après 20 réponses de suite. On ralentit quand le site le
 * demande : on ne cherche jamais à passer outre.
 */
export function rythme(nomEnv, defaut, max) {
  let ecart = null;
  let suite = 0;
  return {
    ecart: () => ecart ?? nombreEnv(nomEnv, defaut),
    refus() {
      ecart = Math.min(max, Math.max(1, (ecart ?? nombreEnv(nomEnv, defaut)) * 2));
      suite = 0;
    },
    reponse() {
      if (ecart === null) return;
      suite += 1;
      if (suite < 20) return;
      suite = 0;
      ecart /= 2;
      if (ecart <= nombreEnv(nomEnv, defaut)) ecart = null;
    },
    oublier() {
      ecart = null;
      suite = 0;
    },
  };
}
const rythmeWorkday = rythme("EMPLOIS_ECART_WORKDAY_MS", 800, 8000);
const rythmeEightfold = rythme("EMPLOIS_ECART_EIGHTFOLD_MS", 2000, 16_000);
/** Pour les essais : chaque recherche repart au rythme normal. */
export function oublierRythmes() {
  rythmeWorkday.oublier();
  rythmeEightfold.oublier();
}
let curlAbsent = false;
async function transportWorkday(url, options) {
  if (!curlAbsent && process.env.EMPLOIS_WORKDAY_TRANSPORT !== "fetch") {
    try {
      // robots.txt du site lu par le même chemin (curl), dans la même file ; curl absent : par fetch.
      await verifierRobots(url, (adresse) =>
        demanderCurl(adresse, { brut: true }).catch(async (e) => {
          if (!e?.sansCurl) throw e;
          return (await demander(adresse, { brut: true })).texte;
        }),
      );
      return await demanderCurl(url, options);
    } catch (e) {
      if (!e?.sansCurl) throw e;
      curlAbsent = true;
    }
  }
  return demander(url, options);
}
let fileWorkday = Promise.resolve();
let dernierWorkday = 0;
function tourWorkday(appel) {
  const tour = fileWorkday.then(async () => {
    const attente = dernierWorkday + rythmeWorkday.ecart() - Date.now();
    if (attente > 0) await PAUSE(attente);
    try {
      return await appel();
    } finally {
      dernierWorkday = Date.now();
    }
  });
  fileWorkday = tour.catch(() => undefined);
  return tour;
}

/** Pauses après un refus de Workday (HTTP 429) avant de réessayer. */
function pausesWorkday() {
  return (process.env.EMPLOIS_PAUSES_429_MS ?? "15000,30000,60000").split(",").map(Number).filter((n) => Number.isFinite(n) && n >= 0);
}

async function demanderWorkday(url, options, pausesImposees = null) {
  const pauses = pausesImposees ?? pausesWorkday();
  for (let essai = 0; ; essai += 1) {
    try {
      const json = await tourWorkday(() => transportWorkday(url, options));
      rythmeWorkday.reponse();
      return json;
    } catch (e) {
      if (e?.statut === 429) rythmeWorkday.refus();
      if (e?.statut !== 429 || essai >= pauses.length) throw e;
      await PAUSE(pauses[essai]);
    }
  }
}

// Eightfold (Microsoft, Netflix, Qualcomm) : une limite de requêtes commune à
// tous ses sites (n°44 : HTTP 429 chez les trois, lus en même temps le 16/12) :
// une entreprise à la fois (voir lireParVoies) et 2 s entre deux requêtes.
let dernierEightfold = 0;
async function demanderEightfold(url, options) {
  const attente = dernierEightfold + rythmeEightfold.ecart() - Date.now();
  if (attente > 0) await PAUSE(attente);
  try {
    const json = await demander(url, options);
    rythmeEightfold.reponse();
    return json;
  } catch (e) {
    // n°45 : Microsoft, Netflix et Qualcomm « lues en partie » le 16/12 (refus
    // en cours de route) : après un refus, les requêtes suivantes s'espacent.
    if (e?.statut === 429) rythmeEightfold.refus();
    throw e;
  } finally {
    dernierEightfold = Date.now();
  }
}
/** Pause après le n-ième refus d'Eightfold pour un même mot (n°45 : 20 s, 40 s, 60 s ; avant : 20 s, deux fois). */
const pause429Eightfold = (n = 1) => nombreEnv("EMPLOIS_PAUSE_429_EIGHTFOLD_MS", 20_000) * n;
const REFUS_EIGHTFOLD_MAX = 3;

/** Ancienne recherche publique d'Eightfold (Netflix) : 10 offres par page. */
async function eightfoldV2({ hote, domaine }, recherches, limite = 0, pagesMax = 30) {
  const vus = new Map();
  let coupee = false;
  for (const texte of recherches) {
    let refus = 0;
    for (let start = 0; start < 300; start += 10) {
      if (start / 10 >= pagesMax) break;
      if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
      let json;
      try {
        json = await demanderEightfold(`https://${hote}/api/apply/v2/jobs?domain=${encodeURIComponent(domaine)}&query=${encodeURIComponent(texte)}&start=${start}&num=10&sort_by=relevance`, { navigateur: true });
      } catch (e) {
        // Trop de demandes (HTTP 429) : des pauses de plus en plus longues (n°45 : trois), puis on garde ce qui est lu.
        if (e.statut === 429 && refus < REFUS_EIGHTFOLD_MAX) {
          refus += 1;
          await PAUSE(pause429Eightfold(refus));
          start -= 10;
          continue;
        }
        if (vus.size) {
          coupee = true;
          break;
        }
        throw e;
      }
      const postes = Array.isArray(json?.positions) ? json.positions : null;
      if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
      for (const j of postes) {
        const id = String(j.id ?? "");
        if (!id || vus.has(id)) continue;
        const url = String(j.canonicalPositionUrl ?? "");
        const lieux = Array.isArray(j.locations) && j.locations.length ? j.locations : [j.location].filter(Boolean);
        vus.set(id, {
          natif: id,
          titre: j.name,
          lieu: lieux.join(" · "),
          url: url.startsWith("https://") ? url : `https://${hote}/careers/job/${id}`,
          date: dateDe(j.t_create ?? j.t_update),
          extrait: texteBrut(j.job_description ?? ""),
          texte: texteComplet(j.job_description),
          equipe: typeof j.department === "string" ? j.department : "",
          teletravail: /remote/i.test(`${j.work_location_option ?? ""} ${j.location ?? ""}`),
        });
      }
      if (postes.length < 10 || start + 10 >= (json.count ?? 0)) break;
    }
  }
  return coupee ? enPartie([...vus.values()]) : [...vus.values()];
}

// ---------------------------------------------------------------------------
// Pages HTML (n°45) : Avature (Electronic Arts) et fiches d'offres
// (Klarna sur Deel, Shopify, Disney), pour les sites sans API publique.
// ---------------------------------------------------------------------------

/** Titre lisible tiré d'un bout d'adresse (« partner-field-marketing-manager » → « Partner Field Marketing Manager »). */
export function titreDeSlug(slug) {
  let t = String(slug ?? "");
  try {
    t = decodeURIComponent(t);
  } catch {
    // Laissé tel quel.
  }
  return t
    .replace(/[-_+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|\s)(\p{Ll})/gu, (_, a, c) => a + c.toUpperCase());
}

/** Textes de liens qui ne sont pas un titre (« Apply », « Learn more »…). */
const TEXTE_DE_BOUTON = /^(apply( now)?|postuler|learn more|en savoir plus|read more|see more|more|view( job| details| role| position)?|voir( l'offre| le poste)?|details|job details|share|save)$/i;

/** Lieu écrit près d'un lien d'offre (classe « …location… », ou étiquette « Location : »). */
export function lieuDansHtml(segment) {
  const s = String(segment ?? "");
  // n°47 : d'abord le texte de l'élément lui-même (jusqu'à sa balise fermante) : « <span class="location">London</span><span>Full-time</span> » = « London ».
  const element = s.match(/<([a-z][\w-]*)\b[^>]*\bclass\s*=\s*["'][^"']*\blocations?\b[^"']*["'][^>]*>([\s\S]{0,400}?)<\/\1\s*>/i);
  const dansElement = element ? texteBrut(element[2], 300).split("·").map((x) => x.trim()).filter(Boolean)[0] ?? "" : "";
  const nettoye = dansElement.replace(/^(locations?|lieu)\s*:?\s*/i, "").trim();
  if (nettoye) return couper(nettoye, 120);
  const parClasse = s.match(/class\s*=\s*["'][^"']*\blocations?\b[^"']*["'][^>]*>([\s\S]{0,400})/i);
  if (parClasse) {
    const premier = texteBrut(parClasse[1], 300)
      .split("·")
      .map((x) => x.trim())
      .filter(Boolean)[0];
    const t = (premier ?? "").replace(/^(locations?|lieu)\s*:?\s*/i, "").trim();
    if (t) return couper(t, 120);
  }
  const parEtiquette = texteBrut(s, 600).match(/\b(?:Locations?|Work Location|Lieu)\s*[:·]?\s*·?\s*([^·|]{2,100})/i);
  return parEtiquette ? couper(parEtiquette[1].trim(), 120) : "";
}

/**
 * n°47 : un bloc de texte court qui ressemble à un lieu (« London », « China »,
 * « Remote - United Kingdom, Ireland ») : pays reconnu ou télétravail, sans
 * phrase. « us » en minuscules (« Join us ») n'est pas un pays.
 */
export function ressembleAUnLieu(bloc) {
  const b = String(bloc ?? "").trim();
  if (b.length < 2 || b.length > 80 || b.split(/\s+/).length > 8) return false;
  if (/[.!?…:]$|[.!?]\s/.test(b) || /\b(us|we|our|you|your)\b/.test(b)) return false;
  return /^(remote|télétravail|teletravail|anywhere)\b/i.test(b) || paysDuLieu(b) !== "";
}

/**
 * n°47 : lieu écrit sans classe ni étiquette (Shopify : carte « titre ·
 * description · Remote - Americas ») : le dernier bloc de la carte qui
 * ressemble à un lieu (après le titre), sinon l'un des trois premiers blocs
 * écrits juste après le lien.
 */
function lieuSansEtiquette(interieur, suite) {
  const blocs = (html) => texteBrut(html, 1500).split("·").map((x) => x.trim()).filter(Boolean);
  const dedans = blocs(interieur).slice(1).reverse().find(ressembleAUnLieu);
  if (dedans) return couper(dedans, 120);
  const apres = blocs(suite).slice(0, 3).find(ressembleAUnLieu);
  return apres ? couper(apres, 120) : "";
}

/** Lieu d'une offre près de son lien : classe ou étiquette (dans la carte, puis après), sinon (n°47) sans étiquette. */
function lieuPresDuLien(interieur, suite) {
  return lieuDansHtml(interieur) || lieuDansHtml(suite) || lieuSansEtiquette(interieur, suite);
}

const lettresDe = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * n°47 : titre tel qu'écrit dans la page (« Data Science Manager - Marketing
 * Foundations ») quand le texte du lien commence par les mêmes lettres que le
 * titre tiré de l'adresse (« Data Science Manager Marketing Foundations ») ;
 * sinon le titre tiré de l'adresse.
 */
export function titreFidele(texte, titreAdresse) {
  const cible = lettresDe(titreAdresse);
  const t = String(texte ?? "");
  if (!cible || !t) return titreAdresse || t;
  let vu = "";
  for (let i = 0; i < t.length; i += 1) {
    vu += lettresDe(t[i]);
    if (vu.length < cible.length) continue;
    if (vu !== cible) return titreAdresse;
    let fin = i + 1;
    while (fin < t.length && /[)\]»”"'’]/.test(t[fin])) fin += 1;
    const ecrit = t.slice(0, fin).trim();
    // Texte du lien = l'adresse elle-même (« brand-manager ») : le titre tiré de l'adresse est plus lisible.
    if (!/\s/.test(ecrit) && /\s/.test(titreAdresse)) return titreAdresse;
    return couper(ecrit, 160);
  }
  return titreAdresse;
}

/**
 * Liens d'offres d'une page HTML : ceux dont l'adresse (complète) répond à
 * `motif` (expression régulière ; groupes nommés « id », et facultatifs
 * « titre » et « lieu » tirés de l'adresse). Un seul par offre, dans l'ordre :
 * texte du premier lien qui n'est pas un bouton, lieu écrit juste après.
 * n°46 : un « > » entre guillemets dans un attribut (classes Tailwind comme
 * « has-[>svg]:px-3 ») ne coupe plus la balise : Klarna sur Deel, 0 lien le 16/12.
 */
export function liensDeLaPage(html, motif, base) {
  const re = new RegExp(motif, "i");
  const page = String(html ?? "");
  const ancres = [];
  for (const m of page.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const brut = decoderEntites(href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim();
    if (!brut) continue;
    let url;
    try {
      url = new URL(brut, base).toString();
    } catch {
      continue;
    }
    const r = url.match(re);
    if (!r) continue;
    // Lien qui couvre toute la carte de l'offre (Deel, Shopify) : le titre en est le premier bloc.
    const premier = texteBrut(m[2], 300).split("·").map((x) => x.trim()).filter(Boolean)[0] ?? "";
    ancres.push({ url, groupes: r.groups ?? {}, texte: couper(premier, 160), interieur: m[2], fin: m.index + m[0].length, debut: m.index });
  }
  const parId = new Map();
  ancres.forEach((a, k) => {
    const id = a.groupes.id ?? a.url;
    const suite = page.slice(a.fin, Math.min(ancres[k + 1]?.debut ?? page.length, a.fin + 2000));
    const texte = TEXTE_DE_BOUTON.test(a.texte) ? "" : a.texte;
    const deja = parId.get(id);
    if (deja) {
      if (!deja.texte && texte) deja.texte = texte;
      if (!deja.lieu) deja.lieu = lieuPresDuLien(a.interieur, suite);
      return;
    }
    parId.set(id, { id, url: a.url, groupes: a.groupes, texte, lieu: lieuPresDuLien(a.interieur, suite) });
  });
  return [...parId.values()];
}

/**
 * n°46 : adresses d'offres écrites ailleurs que dans un lien <a href> (données
 * de la page : Next.js, JSON, attributs data-href…), pour une page qui n'en a
 * aucune en lien ordinaire. Sans titre : la fiche de l'offre le donne.
 */
export function adressesDansLaPage(html, motif, base) {
  const page = String(html ?? "")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/");
  const parId = new Map();
  for (const m of page.matchAll(new RegExp(motif, "gi"))) {
    if (!m[0]) continue;
    // Suite du chemin (« /overview »), et l'hôte écrit juste avant le chemin s'il y en a un.
    const suite = page.slice(m.index + m[0].length).match(/^[\w\-./%]*/)[0];
    const hote = page.slice(Math.max(0, m.index - 200), m.index).match(/https?:\/\/[^\s"'<>()\\]+$/)?.[0] ?? "";
    let url;
    try {
      url = new URL(hote + m[0] + suite, base).toString();
    } catch {
      continue;
    }
    const id = m.groups?.id ?? url;
    if (!parId.has(id)) parId.set(id, { id, url, groupes: { ...m.groups }, texte: "", lieu: "" });
  }
  return [...parId.values()];
}

/** Description schema.org « JobPosting » d'une page d'offre (celle que lit Google pour ses offres d'emploi), ou null. */
export function offreJsonLd(html) {
  // n°46 : attribut type sans guillemets, bloc entouré de <!-- --> ou de CDATA, JSON
  // invalide (description HTML mal échappée) : titre, lieu et date lus champ par champ.
  for (const m of String(html ?? "").matchAll(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    let donnees = null;
    const nu = m[1].trim().replace(/^(?:<!--|\/\*\s*<!\[CDATA\[\s*\*\/)|(?:-->|\/\*\s*\]\]>\s*\*\/)$/g, "");
    for (const brut of [nu, nu.replace(/[\u0000-\u001f]+/g, " ")]) {
      try {
        donnees = JSON.parse(brut.trim());
        break;
      } catch {
        // Essai suivant.
      }
    }
    if (donnees === null && /JobPosting/.test(nu)) {
      const souple = jobPostingSouple(nu);
      if (souple) return souple;
    }
    const pile = [donnees];
    while (pile.length) {
      const x = pile.shift();
      if (!x || typeof x !== "object") continue;
      if (Array.isArray(x)) {
        pile.push(...x);
        continue;
      }
      if ([].concat(x["@type"] ?? []).includes("JobPosting")) return x;
      if (x["@graph"]) pile.push(x["@graph"]);
    }
  }
  return null;
}

/** n°46 : JobPosting au JSON invalide : ses champs simples, lus un à un (null sans titre). */
function jobPostingSouple(texte) {
  const valeur = (brut) => {
    try {
      return JSON.parse(`"${brut}"`);
    } catch {
      return brut;
    }
  };
  const champ = (nom) => {
    const m = texte.match(new RegExp(`"${nom}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    return m ? valeur(m[1]) : "";
  };
  const titre = champ("title");
  if (!titre) return null;
  const pays = texte.match(/"addressCountry"\s*:\s*(?:"((?:[^"\\]|\\.)*)"|\{[^{}]*?"name"\s*:\s*"((?:[^"\\]|\\.)*)")/);
  return {
    "@type": "JobPosting",
    title: titre,
    datePosted: champ("datePosted"),
    employmentType: champ("employmentType"),
    jobLocationType: champ("jobLocationType"),
    jobLocation: { address: { addressLocality: champ("addressLocality"), addressRegion: champ("addressRegion"), addressCountry: pays ? valeur(pays[1] ?? pays[2]) : "" } },
  };
}

/** n°46 : pourquoi une fiche n'a pas donné de description (affiché par l'essai, pour corriger le lecteur). */
export function pourquoiSansDescription(html) {
  const t = String(html ?? "");
  if (pageAntiRobot(t)) return "vérification anti-robot";
  const blocs = (t.match(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json/gi) ?? []).length;
  if (!blocs) return `aucune description schema.org (page de ${t.length} caractères)`;
  const s = blocs > 1 ? "s" : "";
  return /JobPosting/.test(t) ? `description schema.org sans titre lisible (${blocs} bloc${s})` : `${blocs} bloc${s} schema.org, sans JobPosting`;
}

/** n°48 : « experienceRequirements » d'un JobPosting en texte (« 36 months of experience » pour un nombre de mois). */
function experienceSchema(v) {
  if (typeof v === "string") return v;
  const mois = Number(v?.monthsOfExperience);
  if (Number.isFinite(mois) && mois >= 0) return `Experience requirements: ${mois} months of experience`;
  return typeof v?.description === "string" ? v.description : "";
}

/** Champs d'une offre tirés d'un JobPosting. */
export function depuisJsonLd(jp) {
  const nomDe = (v) => (typeof v === "string" ? v : typeof v?.name === "string" ? v.name : "");
  const adresses = [].concat(jp?.jobLocation ?? []).map((l) => l?.address ?? l ?? {});
  const lieux = adresses.map((a) => [a.addressLocality, a.addressRegion, nomDe(a.addressCountry)].filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()).join(", ")).filter(Boolean);
  const exigences = [].concat(jp?.applicantLocationRequirements ?? []).map(nomDe).filter(Boolean);
  const teletravail = /TELECOMMUTE/i.test(String(jp?.jobLocationType ?? ""));
  const premier = nomDe(adresses[0]?.addressCountry).trim().toUpperCase();
  return {
    titre: decoderEntites(String(jp?.title ?? "")).trim(),
    lieu: [...new Set([...lieux, ...exigences])].join(" · ") || (teletravail ? "Remote" : ""),
    pays: /^[A-Z]{2}$/.test(premier) ? premier : ISO3[premier] ?? "",
    date: dateDe(jp?.datePosted),
    extrait: texteBrut(jp?.description),
    texte: texteComplet(jp?.description, ...[].concat(jp?.experienceRequirements ?? [], jp?.qualifications ?? []).map(experienceSchema)),
    teletravail,
    contrat: contratDuPoste("", [].concat(jp?.employmentType ?? []).join(" ")),
  };
}

/**
 * Recherche d'IBM (www-api.ibm.com, celle de sa page ibm.com/careers/search),
 * offres par identifiant. Trois manières de la questionner (`mode`) :
 * « champs » (par mot, dans le titre et la description), « libre » (par mot,
 * partout), « tout » (toutes les offres, sans mot : le tri se fait ici).
 * n°47 : « tout » = requête « bool » vide (forme acceptée par la validation
 * d'IBM pour les recherches par mot ; « match_all » : HTTP 400 « Invalid value »
 * le 16/12). `source` : liste des champs voulus,
 * demandée seulement quand les résultats arrivent sans titre lisible.
 */
const REQUETES_IBM = {
  champs: (texte) => ({ bool: { must: [{ simple_query_string: { query: texte, fields: ["title^3", "description^2", "keywords", "body"] } }] } }),
  libre: (texte) => ({ bool: { must: [{ simple_query_string: { query: texte } }] } }),
  tout: () => ({ bool: { must: [] } }),
};
const NOMS_IBM = { champs: "par mot (titre et description)", libre: "par mot (partout)", tout: "toutes les offres" };
const CHAMPS_IBM = ["_id", "title", "url", "description", "field_text_01", "field_keyword_05", "field_keyword_08", "field_keyword_17", "field_keyword_18", "field_keyword_19"];

/** n°47 : une offre d'un résultat d'IBM (null sans titre lisible). */
function offreIbm(h) {
  const s = h?._source && typeof h._source === "object" ? h._source : {};
  const titre = [s.title, Array.isArray(h?.fields?.title) ? h.fields.title[0] : undefined].find((v) => typeof v === "string" && v.trim());
  if (!titre) return null;
  const idPoste = String(s.field_text_01 ?? "").trim();
  const id = idPoste || String(h?._id ?? "");
  if (!id) return null;
  return {
    natif: id,
    titre: decoderEntites(titre),
    lieu: [s.field_keyword_19, s.field_keyword_05].filter(Boolean).join(", "),
    pays: String(s.field_keyword_05 ?? "").length <= 3 ? String(s.field_keyword_05 ?? "") : "",
    url: idPoste ? `https://careers.ibm.com/careers/JobDetail?jobId=${encodeURIComponent(idPoste)}` : String(s.url ?? ""),
    date: "",
    extrait: texteBrut(s.description),
    equipe: s.field_keyword_08 ?? "",
    niveauIndice: s.field_keyword_18 ?? "",
  };
}

/** n°47 : ce qu'IBM a répondu, en peu de mots (pour l'essai) : total, résultats, champs du premier. */
function resumeIbm(json) {
  const hits = Array.isArray(json?.hits?.hits) ? json.hits.hits : null;
  if (!hits) return `réponse sans liste : ${extraitDe(json)}`;
  const total = Number(json.hits.total?.value ?? json.hits.total ?? 0) || 0;
  const premier = hits[0];
  const champs = !premier ? "" : premier._source && typeof premier._source === "object" ? Object.keys(premier._source).slice(0, 12).join(",") || "(vide)" : `pas de _source (${Object.keys(premier).slice(0, 8).join(",")})`;
  return `total ${total}, ${hits.length} résultat${hits.length > 1 ? "s" : ""}${premier ? `, champs du 1er : ${champs}` : ""}`;
}

async function rechercheIbm(recherches, mode = "champs", { pagesMax = 0, source = false, limite = 0 } = {}) {
  const vus = new Map();
  let resume = "";
  let coupee = false;
  // Pages de 100 : 10 par mot, 60 sans mot (IBM a environ 6 000 offres) ; l'essai n'en lit qu'une.
  const pages = pagesMax || (mode === "tout" ? 60 : 10);
  for (const texte of mode === "tout" ? [""] : recherches) {
    for (let from = 0; from < pages * 100; from += 100) {
      if (limite && vus.size && Date.now() > limite) {
        coupee = true;
        break;
      }
      const json = await demander("https://www-api.ibm.com/search/api/v2", {
        methode: "POST",
        navigateur: true,
        entetes: { Origin: "https://www.ibm.com", Referer: "https://www.ibm.com/careers/search" },
        corps: {
          appId: "careers",
          scopes: ["careers2"],
          query: REQUETES_IBM[mode](texte),
          size: 100,
          from,
          sort: [{ _score: "desc" }],
          lang: "zz",
          localeSelector: {},
          ...(texte ? { sm: { query: texte, lang: "zz" } } : {}),
          ...(source ? { _source: CHAMPS_IBM } : {}),
        },
      });
      resume ||= resumeIbm(json);
      const resultats = Array.isArray(json?.hits?.hits) ? json.hits.hits : null;
      if (!resultats) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
      let lisibles = 0;
      for (const h of resultats) {
        const o = offreIbm(h);
        if (!o) continue;
        lisibles += 1;
        if (!vus.has(o.natif)) vus.set(o.natif, o);
      }
      // Des résultats, mais aucun titre lisible dès la 1re page : inutile d'aller plus loin ainsi.
      if (from === 0 && resultats.length && !lisibles && !vus.size) return { vus, resume, sansTitre: true };
      const total = Number(json.hits.total?.value ?? json.hits.total ?? 0);
      if (resultats.length < 100 || (total && from + 100 >= total)) break;
      await PAUSE(300);
    }
    if (coupee) break;
  }
  return { vus, resume, coupee };
}

/** Numéro (« CX_… ») d'un site Oracle Recruiting Cloud, lu dans sa page publique. */
async function numeroSiteOracle(hote, chemin) {
  const { texte } = await demander(`https://${hote}/hcmUI/CandidateExperience/en/sites/${encodeURIComponent(chemin)}/jobs`, { brut: true, navigateur: true });
  const m = texte.match(/siteNumber["'\s]*[:=]\s*["']?(CX_\d+)/i) ?? texte.match(/data-site-?number=["'](CX_\d+)/i) ?? texte.match(/\b(CX_\d+)\b/);
  if (!m) throw new ErreurSource("numéro du site Oracle introuvable dans sa page", 0, couper(texteBrut(texte, 400), 160));
  return m[1];
}

export const LECTEURS = {
  async greenhouse({ slug }) {
    const json = await demander(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`);
    if (!Array.isArray(json?.jobs)) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return json.jobs.map((j) => ({
      natif: j.id,
      titre: j.title,
      lieu: j.location?.name ?? "",
      // n°45 : adresse de l'entreprise (http:// accepté, voir adresseWeb), sinon la page de l'offre chez Greenhouse.
      url: adresseWeb(j.absolute_url) || `https://job-boards.greenhouse.io/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(j.id)}`,
      date: dateDe(j.first_published ?? j.updated_at),
      extrait: texteBrut(j.content),
      texte: texteComplet(j.content),
    }));
  },
  async lever({ slug }) {
    let json;
    try {
      json = await demander(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`);
    } catch (e) {
      if (e.statut !== 404) throw e;
      json = await demander(`https://api.eu.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`);
    }
    if (!Array.isArray(json)) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return json.map((j) => ({
      natif: j.id,
      titre: j.text,
      lieu: [j.categories?.location, ...(j.categories?.allLocations ?? [])].filter(Boolean).filter((v, i, t) => t.indexOf(v) === i).join(" · "),
      url: j.hostedUrl,
      date: dateDe(j.createdAt),
      extrait: texteBrut(j.descriptionPlain || j.description),
      texte: texteComplet(j.descriptionPlain || j.description, ...(Array.isArray(j.lists) ? j.lists.flatMap((l) => [l?.text, l?.content]) : []), j.additionalPlain || j.additional),
      teletravail: j.workplaceType === "remote",
      contrat: contratDuPoste("", j.categories?.commitment),
    }));
  },
  async ashby({ slug }) {
    const json = await demander(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=false`);
    if (!Array.isArray(json?.jobs)) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return json.jobs
      .filter((j) => j.isListed !== false)
      .map((j) => ({
        natif: j.id,
        titre: j.title,
        lieu: [j.location, ...(j.secondaryLocations ?? []).map((l) => l?.location)].filter(Boolean).join(" · "),
        url: j.jobUrl,
        date: dateDe(j.publishedAt),
        extrait: texteBrut(j.descriptionPlain || j.descriptionHtml),
        texte: texteComplet(j.descriptionHtml || j.descriptionPlain),
        teletravail: j.isRemote === true,
        contrat: contratDuPoste("", j.employmentType),
      }));
  },
  async smartrecruiters({ slug }, { recherches = [] } = {}) {
    // Toutes les offres (1 000 au plus) ; au-delà (grandes entreprises : SAP…), en plus une recherche par mot.
    const vus = new Map();
    const lire = async (mot) => {
      for (let offset = 0; offset < 1000; offset += 100) {
        const json = await demander(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100&offset=${offset}${mot ? `&q=${encodeURIComponent(mot)}` : ""}`);
        const contenu = Array.isArray(json?.content) ? json.content : null;
        if (!contenu) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        if (offset === 0 && !mot && !json.totalFound) throw new ErreurSource("aucune offre", 404);
        for (const j of contenu) {
          if (!j?.id || vus.has(j.id)) continue;
          vus.set(j.id, {
            natif: j.id,
            titre: j.name,
            lieu: [j.location?.city, j.location?.region, j.location?.country?.toUpperCase?.()].filter(Boolean).join(", "),
            pays: j.location?.country ?? "",
            url: `https://jobs.smartrecruiters.com/${encodeURIComponent(slug)}/${encodeURIComponent(j.id)}`,
            date: dateDe(j.releasedDate),
            extrait: "",
            teletravail: j.location?.remote === true,
          });
        }
        if (contenu.length < 100 || offset + 100 >= (json.totalFound ?? 0)) return json.totalFound ?? 0;
      }
      return Infinity;
    };
    const total = await lire("");
    if (total > 1000) for (const mot of recherches) await lire(mot);
    return [...vus.values()];
  },
  async workable({ slug }) {
    const json = await demander(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`);
    if (!Array.isArray(json?.jobs)) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return json.jobs.map((j) => ({
      natif: j.shortcode ?? j.id ?? j.url,
      titre: j.title,
      lieu: [j.city, j.state, j.country].filter(Boolean).join(", "),
      pays: j.country_code ?? "",
      url: j.url || j.application_url || `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
      date: dateDe(j.published_on ?? j.created_at),
      extrait: texteBrut(j.description),
      texte: texteComplet(j.description, j.requirements),
      teletravail: j.telecommuting === true,
      contrat: contratDuPoste("", j.employment_type),
    }));
  },
  async recruitee({ slug }) {
    const json = await demander(`https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`);
    if (!Array.isArray(json?.offers)) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return json.offers.map((j) => ({
      natif: j.id,
      titre: j.title,
      lieu: j.location || [j.city, j.country].filter(Boolean).join(", "),
      pays: j.country_code ?? "",
      url: j.careers_url,
      date: dateDe(j.published_at ?? j.created_at),
      extrait: texteBrut(j.description),
      texte: texteComplet(j.description, j.requirements),
      teletravail: j.remote === true,
      contrat: contratDuPoste("", j.employment_type_code),
    }));
  },
  async workday({ hote, tenant, site }, { recherches, utile, limite = 0, pagesMax = 10, pauses429 = null }) {
    // Toutes les entreprises Workday partagent les mêmes serveurs, qui refusent
    // les rafales (HTTP 429) : une requête à la fois (demanderWorkday), et on
    // arrête un mot dès qu'une page n'apporte plus aucun titre utile.
    // Le nombre total d'offres n'est juste que sur la première page (les
    // suivantes disent 0) : on le lit une fois par mot.
    const vus = new Map();
    let arret = false;
    for (const texte of recherches) {
      let total = 0;
      for (let page = 0; page < Math.min(pagesMax, 10); page += 1) {
        const offset = page * 20;
        // Temps de la recherche écoulé : on garde ce qui est lu.
        if (limite && vus.size && Date.now() > limite) {
          arret = true;
          break;
        }
        let json;
        try {
          json = await demanderWorkday(
            `https://${hote}/wday/cxs/${tenant}/${site}/jobs`,
            { methode: "POST", corps: { appliedFacets: {}, limit: 20, offset, searchText: texte } },
            pauses429,
          );
        } catch (e) {
          // Toujours refusé après les pauses : on garde ce qui est déjà lu.
          if (e?.statut === 429 && vus.size) {
            arret = true;
            break;
          }
          throw e;
        }
        const postes = Array.isArray(json?.jobPostings) ? json.jobPostings : null;
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        if (page === 0) total = Number(json.total) || 0;
        let utiles = 0;
        for (const j of postes) {
          if (!j.externalPath || vus.has(j.externalPath)) continue;
          if (!utile || utile(j.title)) utiles += 1;
          const lieu = lieuWorkday(j.locationsText, j.externalPath);
          vus.set(j.externalPath, {
            natif: j.externalPath,
            titre: j.title,
            lieu,
            url: `https://${hote}/${site}${j.externalPath}`,
            date: dateDe(j.postedOn),
            extrait: "",
            teletravail: estTeletravail(j.remoteType, lieu),
          });
        }
        if (postes.length < 20 || (total && offset + 20 >= total)) break;
        if (utile && page >= 1 && utiles === 0) break;
      }
      if (arret) break;
    }
    return arret ? enPartie([...vus.values()]) : [...vus.values()];
  },
  async eightfold({ hote, domaine }, { recherches, limite = 0, pagesMax = 30 }) {
    const vus = new Map();
    let premiere = true;
    let coupee = false;
    for (const texte of recherches) {
      let refus = 0;
      for (let start = 0; start < 300; start += 10) {
        // L'essai (n°45) : une page par site, pour vérifier l'accès.
        if (start / 10 >= pagesMax) break;
        // n°45 : temps de la recherche écoulé : on garde ce qui est lu.
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        let json;
        try {
          json = await demanderEightfold(`https://${hote}/api/pcsx/search?domain=${encodeURIComponent(domaine)}&query=${encodeURIComponent(texte)}&location=&start=${start}&sort_by=timestamp`);
        } catch (e) {
          // Netflix et d'autres n'ouvrent pas la recherche récente (« pcsx ») : HTTP 403 ou 404.
          // Leur ancienne recherche publique (/api/apply/v2/jobs) rend les mêmes offres.
          if (premiere && (e.statut === 403 || e.statut === 404)) return eightfoldV2({ hote, domaine }, recherches, limite, pagesMax);
          // Microsoft limite fort (HTTP 429) : des pauses de plus en plus longues
          // (et des requêtes plus espacées, voir demanderEightfold), puis on garde ce qui est lu.
          if (e.statut === 429 && refus < REFUS_EIGHTFOLD_MAX) {
            refus += 1;
            await PAUSE(pause429Eightfold(refus));
            start -= 10;
            continue;
          }
          if (vus.size) {
            coupee = true;
            break;
          }
          throw e;
        }
        premiere = false;
        const postes = Array.isArray(json?.data?.positions) ? json.data.positions : null;
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        for (const j of postes) {
          const id = String(j.id ?? j.positionUrl ?? "");
          if (!id || vus.has(id)) continue;
          const url = String(j.positionUrl ?? "");
          vus.set(id, {
            natif: id,
            titre: j.name,
            lieu: (j.locations ?? []).join(" · "),
            url: url.startsWith("http") ? url : `https://${hote}${url.startsWith("/") ? "" : "/"}${url || `careers/job/${id}`}`,
            date: dateDe(j.postedTs),
            extrait: "",
            teletravail: /remote/i.test(String(j.workLocationOption ?? "")),
          });
        }
        if (postes.length < 10 || start + 10 >= (json.data.count ?? 0)) break;
      }
    }
    return coupee ? enPartie([...vus.values()]) : [...vus.values()];
  },
  async amazon(_entree, { recherches, limite = 0 }) {
    // n°45 : une page qui échoue encore après la reprise fait passer au mot
    // suivant (deux échecs : arrêt) ; ce qui est lu est gardé.
    const vus = new Map();
    let echecs = 0;
    let coupee = false;
    for (const texte of recherches) {
      for (let offset = 0; offset < 600; offset += 100) {
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        let json;
        try {
          json = await demander(`https://www.amazon.jobs/en/search.json?base_query=${encodeURIComponent(texte)}&offset=${offset}&result_limit=100&sort=recent`);
        } catch (e) {
          if (!vus.size || e?.robots) throw e;
          coupee = true;
          echecs += 1;
          break;
        }
        const postes = Array.isArray(json?.jobs) ? json.jobs : null;
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        for (const j of postes) {
          const id = String(j.id_icims ?? j.id ?? j.job_path ?? "");
          if (!id || vus.has(id)) continue;
          vus.set(id, {
            natif: id,
            titre: j.title,
            lieu: j.normalized_location || j.location || [j.city, j.country_code].filter(Boolean).join(", "),
            pays: j.country_code ?? "",
            url: `https://www.amazon.jobs${j.job_path ?? `/en/jobs/${id}`}`,
            date: dateDe(j.posted_date),
            extrait: texteBrut(`${j.description_short ?? ""} ${j.basic_qualifications ?? ""}`),
            texte: texteComplet(j.description_short, j.basic_qualifications ? "Basic qualifications" : "", j.basic_qualifications, j.preferred_qualifications ? "Preferred qualifications" : "", j.preferred_qualifications),
            entreprise: j.company_name && !/^amazon/i.test(j.company_name) ? `Amazon · ${j.company_name}` : undefined,
          });
        }
        if (postes.length < 100 || offset + 100 >= (json.hits ?? 0)) break;
      }
      if (echecs >= 2) break;
    }
    return coupee ? enPartie([...vus.values()]) : [...vus.values()];
  },
  async apple(_entree, { recherches, limite = 0 }) {
    // Poignée de main : jeton CSRF + cookies de session, puis recherche (20 offres par page).
    // n°45 : 25 s par page (une seule page trop lente faisait tout perdre le
    // 16/12 : « délai dépassé ») ; une page qui échoue encore après la reprise de
    // demander() fait passer au mot suivant, et deux échecs arrêtent la lecture :
    // ce qui est lu est gardé (« lue en partie »).
    const { reponse } = await demander("https://jobs.apple.com/api/v1/CSRFToken", { brut: true, navigateur: true, delaiMs: 25_000 });
    const jeton = reponse.headers.get("x-apple-csrf-token");
    const cookies = (reponse.headers.getSetCookie?.() ?? [])
      .map((c) => c.split(";")[0])
      .filter(Boolean)
      .join("; ");
    if (!jeton) throw new ErreurSource("jeton Apple absent");
    const vus = new Map();
    let echecs = 0;
    let coupee = false;
    for (const texte of recherches) {
      for (let page = 1; page <= 60; page += 1) {
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        let json;
        try {
          json = await demander("https://jobs.apple.com/api/v1/search", {
            methode: "POST",
            navigateur: true,
            delaiMs: 25_000,
            entetes: { "x-apple-csrf-token": jeton, Cookie: cookies, browserlocale: "en-us", locale: "EN_US", Origin: "https://jobs.apple.com", Referer: "https://jobs.apple.com/en-us/search" },
            corps: { query: texte, filters: {}, page, locale: "en-us", sort: "newest", format: { longDate: "MMMM D, YYYY", mediumDate: "MMM D, YYYY" } },
          });
        } catch (e) {
          if (!vus.size || e?.robots) throw e;
          coupee = true;
          echecs += 1;
          break;
        }
        const postes = Array.isArray(json?.res?.searchResults) ? json.res.searchResults : null;
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        for (const j of postes) {
          const id = String(j.positionId ?? j.id ?? "");
          if (!id || vus.has(id)) continue;
          const lieux = (j.locations ?? []).map((l) => (l?.name && l?.countryName && l.name !== l.countryName ? `${l.name}, ${l.countryName}` : (l?.name || l?.countryName || ""))).filter(Boolean);
          const premier = (j.locations ?? [])[0] ?? {};
          const iso3 = String(premier.countryID ?? "").split("-").pop();
          const pays = ISO3[iso3] ?? "";
          const locale = pays === "FR" ? "fr-fr" : pays === "GB" ? "en-gb" : "en-us";
          vus.set(id, {
            natif: id,
            titre: j.postingTitle,
            lieu: lieux.join(" · "),
            pays,
            url: `https://jobs.apple.com/${locale}/details/${encodeURIComponent(id)}/${encodeURIComponent(j.transformedPostingTitle ?? "")}${j.team?.teamCode ? `?team=${encodeURIComponent(j.team.teamCode)}` : ""}`,
            date: dateDe(j.postDateInGMT ?? j.postingDate),
            extrait: texteBrut(j.jobSummary),
            teletravail: j.homeOffice === true,
            equipe: j.team?.teamName ?? "",
          });
        }
        if (postes.length < 20 || page * 20 >= (json.res.totalRecords ?? 0)) break;
        await PAUSE(400);
      }
      if (echecs >= 2) break;
    }
    return coupee ? enPartie([...vus.values()]) : [...vus.values()];
  },
  async google(_entree, { recherches, pays = [] }) {
    // Page de résultats publique, sans API : liens d'offres seulement (titre tiré de l'adresse).
    // Depuis l'Europe (Cloud Shell), google.com montre d'abord sa page de choix
    // des cookies : le cookie que Google pose une fois ce choix fait (SOCS) la passe.
    // n°44 : le robots.txt de Google interdit les pages de résultats numérotées
    // (« page= ») : seulement la première page (20 offres, les plus récentes
    // d'abord) de chaque recherche, une par mot, sans pays puis pour chacun des
    // 6 premiers pays choisis (le pays de l'offre est alors connu). La liste est
    // donc lue « en partie » : les offres déjà trouvées restent (21 jours).
    const vus = new Map();
    let recue = "";
    let premiereErreur = null;
    const lieux = [["", ""], ...pays.map((code) => [code, PAYS_GOOGLE[code]]).filter(([, nom]) => nom).slice(0, 6)];
    for (const texte of recherches) {
      for (const [code, lieu] of lieux) {
        let html;
        try {
          const r = await demander(`https://www.google.com/about/careers/applications/jobs/results?q=${encodeURIComponent(`"${texte}"`)}${lieu ? `&location=${encodeURIComponent(lieu)}` : ""}&sort_by=date`, {
            brut: true,
            navigateur: true,
            entetes: { Cookie: "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg" },
          });
          html = r.texte;
          if (!recue) {
            try {
              const u = new URL(r.reponse?.url || "");
              recue = `page reçue : ${u.host}${u.pathname} — ${couper(texteBrut(html), 100)}`;
            } catch {
              recue = couper(texteBrut(html), 140);
            }
          }
        } catch (e) {
          // Une recherche trop lente ou refusée n'arrête pas les autres.
          if (e?.robots) throw e;
          premiereErreur ??= e;
          continue;
        }
        for (const m of html.matchAll(/jobs\/results\/(\d{6,})-([a-z0-9-]+)/g)) {
          const deja = vus.get(m[1]);
          if (deja) {
            if (code && !deja.pays) Object.assign(deja, { pays: code, lieu });
            continue;
          }
          const titre = m[2].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          vus.set(m[1], { natif: m[1], titre, lieu, pays: code, url: `https://www.google.com/about/careers/applications/jobs/results/${m[1]}-${m[2]}`, date: "", extrait: "" });
        }
      }
    }
    if (!vus.size) {
      if (premiereErreur) throw premiereErreur;
      throw new ErreurSource("aucune offre lue (page changée ?)", 0, recue);
    }
    return enPartie([...vus.values()]);
  },
  async jibe({ hote, chemin = "" }) {
    // Sites carrières « Jibe » (Google Cloud) : Booking.com… Toutes les offres, page par page.
    const vus = new Map();
    for (let page = 1; page <= 40; page += 1) {
      const json = await demander(`https://${hote}/api/jobs?page=${page}&limit=100`, { navigateur: true });
      const postes = Array.isArray(json?.jobs) ? json.jobs.map((j) => j?.data ?? j) : null;
      if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
      let nouveaux = 0;
      for (const j of postes) {
        const id = String(j?.slug ?? j?.req_id ?? "");
        if (!id || vus.has(id)) continue;
        nouveaux += 1;
        vus.set(id, {
          natif: id,
          titre: j.title,
          lieu: j.full_location || [j.city, j.state, j.country].filter(Boolean).join(", ") || j.location_name || "",
          pays: j.country_code ?? "",
          url: `https://${hote}/${chemin ? `${chemin}/` : ""}jobs/${encodeURIComponent(id)}?lang=${encodeURIComponent(j.language || "en-us")}`,
          date: dateDe(j.posted_date ?? j.create_date),
          extrait: texteBrut(j.description),
          texte: texteComplet(j.description, j.responsibilities, j.qualifications),
          contrat: contratDuPoste("", j.employment_type),
          equipe: (Array.isArray(j.categories) ? j.categories : []).map((c) => c?.name).filter(Boolean).join(", "),
        });
      }
      const total = Number(json.totalCount ?? json.count ?? 0);
      if (!nouveaux || (total && vus.size >= total)) break;
    }
    return [...vus.values()];
  },
  /**
   * Oracle Recruiting Cloud (n°43 : Dell, parti de Workday, où son ancienne
   * adresse répond HTTP 422 « mauvais serveur ») : la recherche publique des
   * pages « CandidateExperience » (GET, sans compte), 25 offres par page.
   * `site` : numéro du site (CX_1001 pour Dell), `chemin` : nom du site dans
   * l'adresse des offres (« careers »).
   */
  async oracle({ hote, site, chemin, lien }, { recherches, utile, limite = 0 }) {
    // n°44 (Uber) : numéro du site inconnu → lu dans la page du site.
    const numero = site || (await numeroSiteOracle(hote, chemin));
    const vus = new Map();
    for (const texte of recherches) {
      let total = 0;
      for (let offset = 0; offset < 500; offset += 25) {
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        const finder = `findReqs;siteNumber=${numero},limit=25,offset=${offset},keyword=${encodeURIComponent(`"${texte}"`)},sortBy=POSTING_DATES_DESC`;
        const json = await demander(`https://${hote}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${finder}`, { navigateur: true });
        const bloc = Array.isArray(json?.items) ? json.items[0] : null;
        const postes = Array.isArray(bloc?.requisitionList) ? bloc.requisitionList : null;
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        if (offset === 0) total = Number(bloc.TotalJobsCount) || 0;
        let utiles = 0;
        for (const j of postes) {
          const id = String(j?.Id ?? "");
          if (!id || vus.has(id)) continue;
          if (!utile || utile(j.Title)) utiles += 1;
          const autres = Array.isArray(j.secondaryLocations) ? j.secondaryLocations.length : 0;
          const lieu = `${j.PrimaryLocation ?? ""}${autres ? ` (+${autres} autre${autres > 1 ? "s" : ""} lieu${autres > 1 ? "x" : ""})` : ""}`;
          vus.set(id, {
            natif: id,
            titre: j.Title,
            lieu,
            pays: /^[A-Za-z]{2}$/.test(String(j.PrimaryLocationCountry ?? "")) ? String(j.PrimaryLocationCountry).toUpperCase() : "",
            url: lien ? lien.replace("{id}", encodeURIComponent(id)) : `https://${hote}/hcmUI/CandidateExperience/en/sites/${chemin || numero}/job/${encodeURIComponent(id)}`,
            date: dateDe(j.PostedDate),
            extrait: texteBrut(j.ShortDescriptionStr ?? ""),
            teletravail: estTeletravail(j.WorkplaceType, lieu),
          });
        }
        if (postes.length < 25 || (total && offset + 25 >= total)) break;
        if (utile && offset >= 25 && utiles === 0) break;
      }
    }
    return [...vus.values()];
  },
  /**
   * Avature (n°44 : Electronic Arts, parti de Workday) : le flux RSS public
   * des offres (fait pour être lu par des programmes), toutes les offres,
   * page par page. `chemin` : « en_US/careers/SearchJobs ».
   */
  /**
   * Avature (Electronic Arts, IBM). n°44 lisait son flux RSS : il ne rend que
   * les 20 plus anciennes offres (16/12 : 20 offres pour EA, qui en a 300).
   * n°45 : la page de recherche publique, page après page (`jobOffset` : offres
   * déjà vues ; le site fixe la taille des pages), par mot (`search=`) ou
   * toutes les offres d'un coup (`tout`, pour un site de quelques centaines).
   */
  async avature({ hote, chemin = "en_US/careers/SearchJobs", tout = false }, { recherches = [], limite = 0, pagesMax } = {}) {
    const vus = new Map();
    let premiere = "";
    let coupee = false;
    // Pages de 6 à 20 offres selon le site : 100 pages pour tout lire, 40 par mot.
    const plafond = pagesMax ?? (tout ? 100 : 40);
    for (const texte of tout ? [""] : recherches) {
      let offset = 0;
      for (let page = 0; page < plafond; page += 1) {
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        const adresse = `https://${hote}/${chemin}/?${texte ? `search=${encodeURIComponent(texte)}&` : ""}jobOffset=${offset}`;
        let html;
        try {
          ({ texte: html } = await demander(adresse, { brut: true, navigateur: true }));
        } catch (e) {
          // HTTP 406 : trop loin dans la liste pour ce site (vu ailleurs à partir de 2 000 offres).
          if (e?.statut === 406 && vus.size) break;
          if (vus.size && !e?.robots) {
            coupee = true;
            break;
          }
          throw e;
        }
        premiere ||= html;
        const liens = liensDeLaPage(html, "/careers/JobDetail/(?<titre>[^/?#\"']+)/(?<id>\\d+)", adresse);
        let nouveaux = 0;
        for (const l of liens) {
          if (vus.has(l.id)) continue;
          nouveaux += 1;
          vus.set(l.id, { natif: l.id, titre: l.texte || titreDeSlug(l.groupes.titre), lieu: l.lieu, url: l.url, date: "", extrait: "" });
        }
        if (!nouveaux) break;
        offset += liens.length;
      }
    }
    if (!vus.size) {
      // n°46 : page de vérification anti-robot (careers.ibm.com, le 16/12) : jamais contournée.
      if (pageAntiRobot(premiere)) throw erreurAntiRobot(200, couper(texteBrut(premiere, 400), 160));
      throw new ErreurSource("aucune offre dans la page (page changée ?)", 0, couper(texteBrut(premiere, 400), 160));
    }
    return coupee ? enPartie([...vus.values()]) : [...vus.values()];
  },
  /**
   * Fiches d'offres (n°45) pour les sites sans API publique : Klarna (Deel),
   * Shopify, Disney. Les liens des offres viennent de la page de
   * la liste (`liste`, « {page} » pour la lire page après page) ou du plan du
   * site (`sitemap` ; à défaut, ceux annoncés par son robots.txt). `lien` :
   * expression des adresses d'offres (groupes nommés id, et titre ou lieu
   * quand l'adresse les contient). Puis la fiche de chaque offre utile, une à
   * la fois : sa description schema.org (titre, lieu, date). Une offre dont le
   * titre (tiré du lien) est sans rapport n'est pas ouverte ; si les premières
   * fiches n'ont pas de description, les autres ne le sont pas non plus.
   */
  async fiches({ liste, sitemap, lien }, { utile, limite = 0, pagesMax = 60, essai = false } = {}) {
    const motif = new RegExp(lien, "i");
    const trouves = new Map();
    let premiere = "";
    let coupee = false;
    const ajouter = (url, texte = "", date = "", lieu = "") => {
      const m = url.match(motif);
      if (!m) return;
      const g = m.groups ?? {};
      const id = g.id ?? url;
      const deja = trouves.get(id);
      if (deja) {
        if (!deja.texte && texte) deja.texte = texte;
        return;
      }
      trouves.set(id, { url, texte, titreAdresse: g.titre ? titreDeSlug(g.titre) : "", lieu: lieu || (g.lieu ? titreDeSlug(g.lieu) : ""), date: dateDe(date) });
    };
    if (sitemap) {
      const plans = [sitemap];
      const lus = new Set();
      while (plans.length && lus.size < 30) {
        const plan = plans.shift();
        if (lus.has(plan)) continue;
        lus.add(plan);
        let xml;
        try {
          ({ texte: xml } = await demander(plan, { brut: true, navigateur: true }));
        } catch (e) {
          // Plan absent à cette adresse : ceux que le robots.txt du site annonce.
          if (e?.statut !== 404 || lus.size > 1) throw e;
          const { texte: robots } = await demander(new URL("/robots.txt", plan).toString(), { brut: true, navigateur: true });
          const annonces = [...robots.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((r) => r[1]);
          if (!annonces.length) throw e;
          plans.push(...annonces);
          continue;
        }
        premiere ||= xml;
        for (const m of xml.matchAll(/<(sitemap|url)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
          const loc = decoderEntites(m[2].match(/<loc>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/loc>/i)?.[1] ?? "").trim();
          if (!loc) continue;
          if (m[1].toLowerCase() === "sitemap") plans.push(loc);
          else ajouter(loc, "", m[2].match(/<lastmod>\s*([^<\s]+)/i)?.[1] ?? "");
        }
      }
    } else {
      for (let page = 1; page <= pagesMax; page += 1) {
        if (limite && trouves.size && Date.now() > limite) {
          coupee = true;
          break;
        }
        const adresse = liste.replace("{page}", String(page));
        let html;
        try {
          ({ texte: html } = await demander(adresse, { brut: true, navigateur: true }));
        } catch (e) {
          if (trouves.size && !e?.robots) {
            coupee = true;
            break;
          }
          throw e;
        }
        premiere ||= html;
        const avant = trouves.size;
        // n°46 : liens <a href> d'abord ; à défaut, les adresses écrites dans les données de la page.
        const liens = liensDeLaPage(html, lien, adresse);
        for (const l of liens.length ? liens : adressesDansLaPage(html, lien, adresse)) ajouter(l.url, l.texte, "", l.lieu);
        if (!liste.includes("{page}") || trouves.size === avant) break;
      }
    }
    if (!trouves.size) {
      if (pageAntiRobot(premiere)) throw erreurAntiRobot(200, couper(texteBrut(premiere, 400), 160));
      throw new ErreurSource("aucun lien d'offre (page changée ?)", 0, couper(texteBrut(premiere, 400), 160));
    }
    // Les fiches des offres utiles, une à la fois.
    let ouvertes = 0;
    let decrites = 0;
    let refus = null;
    // n°46 : pourquoi la première fiche sans description n'en a pas (affiché par l'essai).
    let raison = "";
    for (const t of trouves.values()) {
      const titre = t.titreAdresse || t.texte;
      if (titre && utile && !utile(titre)) continue;
      if (essai && ouvertes >= 3) break;
      if (ouvertes >= 250 || (ouvertes >= 5 && !decrites) || (limite && Date.now() > limite)) break;
      if (ouvertes) await PAUSE(nombreEnv("EMPLOIS_PAUSE_FICHES_MS", 300));
      ouvertes += 1;
      try {
        const { texte: html } = await demander(t.url, { brut: true, navigateur: true });
        const jp = offreJsonLd(html);
        const d = jp ? depuisJsonLd(jp) : null;
        if (!d?.titre) {
          raison ||= pourquoiSansDescription(html);
          // Vérification anti-robot sur les fiches : on n'en ouvre pas d'autres.
          if (pageAntiRobot(html)) break;
          continue;
        }
        decrites += 1;
        t.fiche = d;
      } catch (e) {
        if (e?.robots) {
          refus = e;
          break;
        }
        raison ||= e?.message ?? "erreur";
        if (e?.antiRobot) break;
      }
    }
    if (refus && !decrites) throw refus;
    const offres = [...trouves.entries()].map(([id, t]) => ({
      natif: id,
      // n°47 : le titre écrit dans le lien quand il correspond à l'adresse (ponctuation, majuscules).
      titre: t.fiche?.titre || titreFidele(t.texte, t.titreAdresse) || t.texte,
      lieu: t.fiche?.lieu || t.lieu,
      pays: t.fiche?.pays ?? "",
      url: t.url,
      date: t.fiche?.date || t.date,
      extrait: t.fiche?.extrait ?? "",
      teletravail: t.fiche?.teletravail === true || estTeletravail(t.lieu),
      ...(t.fiche?.contrat ? { contrat: t.fiche.contrat } : {}),
    })).filter((o) => o.titre);
    Object.defineProperty(offres, "fiches", { value: { ouvertes, decrites, ...(raison ? { raison } : {}) }, enumerable: false });
    return coupee ? enPartie(offres) : offres;
  },
  async tiktok(_entree, { recherches, limite = 0 }) {
    // API de lifeattiktok.com : il faut annoncer le site (en-tête website-path), sinon HTTP 400.
    // n°45 : comme Apple et Amazon, une page en échec ne fait plus tout perdre.
    const vus = new Map();
    let echecs = 0;
    let coupee = false;
    for (const texte of recherches) {
      for (let offset = 0; offset < 1000; offset += 100) {
        if (limite && vus.size && Date.now() > limite) return enPartie([...vus.values()]);
        let json;
        try {
          json = await demander("https://api.lifeattiktok.com/api/v1/public/supplier/search/job/posts", {
            methode: "POST",
            navigateur: true,
            entetes: { "website-path": "tiktok", Origin: "https://lifeattiktok.com", Referer: "https://lifeattiktok.com/" },
            corps: { keyword: texte, limit: 100, offset },
          });
        } catch (e) {
          if (!vus.size || e?.robots) throw e;
          coupee = true;
          echecs += 1;
          break;
        }
        if (typeof json?.code === "number" && json.code !== 0) throw new ErreurSource(`refus du site (${couper(json.message ?? json.code, 60)})`);
        const donnees = json?.data ?? {};
        const postes = Array.isArray(donnees.job_post_list) ? donnees.job_post_list : trouverListe(donnees, ["id", "title"]);
        if (!postes) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
        for (const j of postes) {
          const id = String(j.id ?? j.code ?? "");
          if (!id || vus.has(id)) continue;
          const chaine = [];
          for (let n = j.city_info, k = 0; n && k < 6; n = n.parent, k += 1) if (n.en_name || n.name) chaine.push(n.en_name || n.name);
          vus.set(id, {
            natif: id,
            titre: j.title,
            lieu: chaine.join(", "),
            url: `https://lifeattiktok.com/search/${encodeURIComponent(id)}`,
            date: dateDe(Number(j.publish_time) || j.publish_time),
            extrait: texteBrut(`${j.description ?? ""} ${j.requirement ?? ""}`),
            texte: texteComplet(j.description, j.requirement ? "Qualifications" : "", j.requirement),
            contrat: contratDuPoste("", j.recruit_type?.en_name),
            equipe: j.job_category?.en_name ?? "",
          });
        }
        const total = Number(donnees.count ?? donnees.total ?? 0);
        if (postes.length < 100 || (total && offset + 100 >= total)) break;
        await PAUSE(300);
      }
      if (echecs >= 2) break;
    }
    return coupee ? enPartie([...vus.values()]) : [...vus.values()];
  },
  async ibm(_entree, options) {
    // Recherche du site carrières d'IBM (www.ibm.com/careers/search) : 100 offres par page.
    // n°45 : « 0 offre » depuis le 15/12 (puis HTTP 502) ; repli sur careers.ibm.com (Avature).
    // n°46 : plus de repli : careers.ibm.com demande une vérification anti-robot
    // (16/12), jamais contournée.
    // n°47 : par mot (titre et description), puis par mot partout, puis toutes
    // les offres ; une manière qui échoue (HTTP 400…) passe à la suivante, des
    // résultats sans titre sont redemandés une fois avec la liste des champs.
    // Rien du tout = échec qui dit ce qu'IBM a répondu à chaque manière (essai).
    // Refus (HTTP 429, robots.txt, vérification anti-robot) : arrêt tout de suite.
    const essais = [];
    let statut = 0;
    for (const mode of ["champs", "libre", "tout"]) {
      for (const source of [false, true]) {
        const nom = `${NOMS_IBM[mode]}${source ? " + liste des champs" : ""}`;
        let r;
        try {
          r = await rechercheIbm(options?.recherches ?? RECHERCHES, mode, { pagesMax: options?.pagesMax ?? 0, source, limite: options?.limite ?? 0 });
        } catch (e) {
          if (e?.robots || e?.antiRobot || e?.statut === 429) throw e;
          statut = e?.statut ?? 0;
          essais.push(`${nom} : ${e?.statut ? `HTTP ${e.statut}` : (e?.message ?? "erreur")}${e?.extrait ? ` ${couper(e.extrait, 140)}` : ""}`);
          break;
        }
        if (r.vus.size) {
          const offres = [...r.vus.values()];
          Object.defineProperty(offres, "note", { value: `recherche « ${nom} »`, enumerable: false });
          return r.coupee ? enPartie(offres) : offres;
        }
        essais.push(`${nom} : ${r.resume || "rien"}`);
        // Vide pour de bon (aucun résultat) : la liste des champs n'y changerait rien.
        if (!r.sansTitre) break;
      }
    }
    throw Object.assign(new ErreurSource("sa recherche ne rend aucune offre lisible en ce moment", statut, essais.join(" | ")), { long: true });
  },
  /**
   * Atlassian (n°44) : la liste publique que lit sa page carrières
   * (www.atlassian.com/company/careers/all-jobs), toutes les offres d'un coup.
   */
  async atlassian() {
    const json = await demander("https://www.atlassian.com/endpoint/careers/listings", { navigateur: true });
    const liste = Array.isArray(json) ? json : trouverListe(json, ["id", "title"]);
    if (!liste) throw new ErreurSource("réponse inattendue", 0, extraitDe(json));
    return liste
      .filter((j) => j && j.id && j.title)
      .map((j) => {
        const lieux = (Array.isArray(j.locations) ? j.locations : [j.locations ?? j.location]).map((l) => (typeof l === "string" ? l : l?.name ?? "")).filter(Boolean);
        return {
          natif: String(j.id),
          titre: decoderEntites(String(j.title)),
          lieu: lieux.join(" · "),
          url: `https://www.atlassian.com/company/careers/details/${encodeURIComponent(String(j.id))}`,
          date: dateDe(j.portalJobPost?.updatedDate ?? j.updatedDate ?? j.postedDate),
          extrait: texteBrut(j.overview ?? j.description ?? ""),
          texte: texteComplet(j.overview, j.responsibilities, j.qualifications, j.description),
          equipe: typeof j.category === "string" ? j.category : "",
          teletravail: lieux.some((l) => /remote/i.test(l)),
        };
      });
  },
  async successfactors({ hote, locale = "en_US" }, { recherches }) {
    // Sites carrières SAP SuccessFactors (pages /search/, 25 lignes par page, chaque offre affichée deux fois).
    const vus = new Map();
    for (const texte of recherches) {
      for (let debut = 0; debut < 500; debut += 25) {
        const { texte: html } = await demander(`https://${hote}/search/?q=${encodeURIComponent(texte)}&locale=${encodeURIComponent(locale)}&startrow=${debut}`, { brut: true, navigateur: true });
        const lignes = html.split(/<tr[^>]*class="[^"]*data-row/).slice(1);
        let nouveaux = 0;
        for (const bloc of lignes.length ? lignes : [html]) {
          for (const m of bloc.matchAll(/<a[^>]+href="(\/job\/[^"]+?\/(\d{5,})\/?)"[^>]*>([\s\S]*?)<\/a>/g)) {
            const titre = texteBrut(m[3], 160);
            if (!titre || vus.has(m[2])) continue;
            nouveaux += 1;
            const lieu = bloc.match(/class="jobLocation[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1];
            const date = bloc.match(/class="jobDate[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1];
            vus.set(m[2], { natif: m[2], titre, lieu: lieu ? texteBrut(lieu, 140) : "", url: `https://${hote}${m[1]}`, date: date ? dateDe(texteBrut(date, 40)) : "", extrait: "" });
            if (lignes.length) break;
          }
        }
        const total = Number((html.match(/of\s*<b>([\d,.\s]+)<\/b>/i)?.[1] ?? "").replace(/\D/g, ""));
        if (!nouveaux || (total && debut + 25 >= total)) break;
        await PAUSE(500);
      }
    }
    if (!vus.size) throw new ErreurSource("aucune offre lue (page changée ?)");
    return [...vus.values()];
  },
  async muse(_entree, { essai = false } = {}) {
    const vus = new Map();
    // n°46 : l'essai (Cloud Shell) lit sa première page seulement : HTTP 403 depuis le relais le 16/12, on veut voir sa réponse.
    const categories = ["Marketing", "Sales", "Advertising and Marketing", "Account Management", "Business Operations", "Public Relations and Communications"];
    for (const categorie of essai ? categories.slice(0, 1) : categories) {
      for (let page = 0; page < (essai ? 1 : 20); page += 1) {
        let json;
        try {
          json = await demander(`https://www.themuse.com/api/public/jobs?category=${encodeURIComponent(categorie)}&page=${page}`, { navigateur: true });
        } catch (e) {
          if (page === 0 && (e.statut === 400 || e.statut === 404)) break;
          throw e;
        }
        const postes = Array.isArray(json?.results) ? json.results : [];
        for (const j of postes) {
          const id = String(j.id ?? "");
          if (!id || vus.has(id)) continue;
          vus.set(id, {
            natif: id,
            titre: j.name,
            lieu: (j.locations ?? []).map((l) => l?.name).filter(Boolean).join(" · "),
            url: j.refs?.landing_page ?? "",
            date: dateDe(j.publication_date),
            extrait: texteBrut(j.contents),
            texte: texteComplet(j.contents),
            entreprise: j.company?.name ?? "",
            niveauIndice: (j.levels ?? []).map((l) => l?.short_name ?? l?.name).join(" "),
          });
        }
        if (!postes.length || page + 1 >= (json.page_count ?? 0)) break;
      }
    }
    return [...vus.values()];
  },
};

const RECHERCHES = ["marketing", "sales", "business development", "partner", "communications", "brand", "account manager"];
const RECHERCHES_APPLE = ["marketing", "sales", "business development", "communications", "partner", "brand", "business pro", "business expert"];
const RECHERCHES_LIMITEES = ["marketing", "sales", "business development", "partner"];

/** Mots de recherche d'une entreprise lue par mots-clés (les autres plateformes rendent toutes leurs offres). */
function recherchesPour(entree, motsPlus) {
  const base = entree.ats === "apple" ? RECHERCHES_APPLE : entree.ats === "eightfold" || entree.ats === "workday" ? RECHERCHES_LIMITEES : RECHERCHES;
  return [...new Set([...base, ...motsPlus.slice(0, 5)])];
}

// ---------------------------------------------------------------------------
// Critères (déposés par l'appli)
// ---------------------------------------------------------------------------

/** Noms de pays compris par la recherche de Google Careers (paramètre location). */
const PAYS_GOOGLE = { FR: "France", GB: "United Kingdom", IE: "Ireland", US: "United States", CA: "Canada", CH: "Switzerland", NL: "Netherlands", BE: "Belgium", LU: "Luxembourg", DE: "Germany", ES: "Spain", IT: "Italy", PT: "Portugal", SE: "Sweden", DK: "Denmark", NO: "Norway", FI: "Finland", AT: "Austria", SG: "Singapore", HK: "Hong Kong", JP: "Japan", AU: "Australia", AE: "United Arab Emirates" };

export const PAYS_DEFAUT = ["FR", "GB", "IE", "US", "CA", "CH", "NL", "BE", "LU", "DE", "ES", "IT", "PT", "SE", "DK", "NO", "FI", "AT", "SG", "HK", "JP", "AU", "AE"];

function liste(valeur, max = 50, longueur = 60) {
  const brute = typeof valeur === "string" ? lireJson(valeur, []) : valeur;
  return Array.isArray(brute) ? brute.filter((v) => typeof v === "string").map((v) => v.trim()).filter(Boolean).slice(0, max).map((v) => v.slice(0, longueur)) : [];
}

export function lireCriteres(brut) {
  const c = brut && typeof brut === "object" ? brut : {};
  const pays = liste(c.pays, 80, 2).map((p) => p.toUpperCase()).filter((p) => /^[A-Z]{2}$/.test(p));
  return {
    actif: c.actif !== false,
    pays: pays.length ? pays : PAYS_DEFAUT,
    tousPays: c.tousPays === true,
    paysInconnus: c.paysInconnus !== false,
    familles: { m: c.marketing !== false, v: c.ventes !== false, p: c.proches !== false },
    motsPlus: liste(c.motsPlus, 20, 40).map((m) => m.toLowerCase()),
    motsExclus: liste(c.motsExclus, 20, 40).map((m) => m.toLowerCase()),
    entreprisesPlus: liste(c.entreprisesPlus, 40, 60),
    demandeLe: typeof c.demandeLe === "string" ? c.demandeLe : null,
    majLe: typeof c.majLe === "string" ? c.majLe : null,
  };
}

/** Identifiants plausibles d'une entreprise ajoutée à la main (« Back Market » → backmarket, back-market). */
export function slugsDe(nom) {
  const base = String(nom ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 .-]/g, "")
    .trim();
  if (!base) return [];
  return [...new Set([base.replace(/[\s.-]+/g, ""), base.replace(/[\s.]+/g, "-"), base.split(/\s+/)[0]])].filter((s) => s.length >= 2);
}

export function chercherMaintenant(criteres, etat, maintenant) {
  if (!criteres.actif) return false;
  const derniere = Date.parse(etat?.derniereRecherche ?? "");
  if (!Number.isFinite(derniere)) return true;
  if (maintenant - derniere >= INTERVALLE_MS) return true;
  const demande = Date.parse(criteres.demandeLe ?? "");
  const modifie = Date.parse(criteres.majLe ?? "");
  return (Number.isFinite(demande) && demande > derniere) || (Number.isFinite(modifie) && modifie > derniere);
}

// ---------------------------------------------------------------------------
// Rangement
// ---------------------------------------------------------------------------

const DUREE_VIE_EXTRAIT = 700;

/** Offre rangée (clés courtes : des milliers d'offres tiennent en quelques documents). */
/**
 * Adresse d'une offre, toujours en https (n°45) : Square (Block) donne des
 * adresses « http:// » (16/12 : 174 offres lues, 0 gardée). Une adresse sans
 * protocole, relative ou vide ne vaut rien : chaîne vide.
 */
export function adresseWeb(url) {
  const u = String(url ?? "").trim();
  if (/^https:\/\/[^/\s]/i.test(u)) return u;
  if (/^http:\/\/[^/\s]/i.test(u)) return `https://${u.slice(7)}`;
  if (/^\/\/[^/\s]/.test(u)) return `https:${u}`;
  return "";
}

export function normaliserOffre(brute, entree, source, criteres, maintenant = Date.now()) {
  const titre = couper(brute.titre, 160);
  const f = familleDuPoste(titre, criteres);
  if (!f || !criteres.familles[f]) return null;
  const url = adresseWeb(brute.url);
  if (!url) return null;
  const lieu = couper(brute.lieu, 140);
  const pays = paysDuLieu(lieu, brute.pays);
  const teletravail = brute.teletravail === true || estTeletravail(lieu);
  const entreprise = couper(brute.entreprise || entree.entreprise || entree.nom, 80);
  const niveau = niveauDuPoste(`${titre} ${brute.niveauIndice ?? ""}`);
  const offre = {
    i: idOffre(source, brute.natif ?? brute.url),
    e: entreprise,
    t: titre,
    l: lieu,
    p: pays,
    u: url.slice(0, 400),
    d: brute.date || "",
    v: new Date(maintenant).toISOString().slice(0, 10),
    f,
    n: niveau,
    c: brute.contrat || contratDuPoste(titre),
    r: teletravail ? 1 : 0,
    x: couper(brute.extrait, DUREE_VIE_EXTRAIT),
    s: source,
    g: entree.grande ? 1 : 0,
  };
  if (brute.equipe) offre.q = couper(brute.equipe, 60);
  // n°48 : expérience demandée, seulement quand le lecteur a le texte entier de l'annonce (sinon : « annonce non lue »).
  const experience = brute.texte ? experienceDemandee(brute.texte, titre) : null;
  if (experience) {
    offre.a = experience.a;
    if (experience.ap) offre.ap = experience.ap;
  }
  return offre;
}

export function dansLesPays(offre, criteres) {
  if (criteres.tousPays) return true;
  if (!offre.p) return criteres.paysInconnus;
  return criteres.pays.includes(offre.p);
}

/**
 * Ordre de rangement dans les lots (jamais montré comme un tri : l'appli
 * classe elle-même). Si la place venait à manquer (n°43 : environ 17 Mo), ce
 * qui perd d'abord son extrait, puis sa place : stages, postes de direction,
 * ventes loin des pays préférés.
 */
function priorite(o) {
  let s = 0;
  if (o.e === "Apple" || o.e.startsWith("Apple ")) s += 40;
  if (o.g) s += 20;
  s += { m: 25, p: 10, v: 5 }[o.f] ?? 0;
  s += { debut: 12, "": 8, senior: -5, direction: -25, stage: -20 }[o.n] ?? 0;
  s += { FR: 15, GB: 12, US: 8, IE: 4, CH: 4, NL: 4, BE: 4, LU: 4 }[o.p] ?? 0;
  if (o.c === "cdd") s -= 5;
  return s;
}

/** Même poste vu par deux sources (The Muse + page de l'entreprise) : on garde la page de l'entreprise. */
function cleDoublon(o) {
  return `${o.e.toLowerCase().replace(/[^a-z0-9]/g, "")}|${o.t.toLowerCase().replace(/[^a-z0-9]/g, "")}|${o.l.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30)}`;
}

/**
 * Fusion avec la lecture précédente : une offre déjà vue garde sa date de
 * découverte ; une source en échec, remise ou lue en partie garde ses offres
 * (21 jours au plus après la dernière fois qu'elles ont été vues) ; une source
 * lue en entier sans l'offre = offre fermée, retirée.
 * n°44 : `w` = dernier jour où l'offre a été vue (avant : la date de découverte
 * comptait, et une offre de la première recherche, sans date, restait toujours).
 */
export function fusionner(nouvelles, precedentes, sourcesEnEchec, maintenant = Date.now()) {
  const aujourdhui = new Date(maintenant).toISOString().slice(0, 10);
  const avant = new Map(precedentes.map((o) => [o.i, o]));
  const resultat = new Map();
  for (const o of nouvelles) {
    const ancienne = avant.get(o.i);
    resultat.set(o.i, { ...o, ...(ancienne ? { v: typeof ancienne.v === "string" ? ancienne.v : o.v } : {}), w: aujourdhui });
  }
  for (const o of precedentes) {
    if (resultat.has(o.i) || !sourcesEnEchec.has(o.s)) continue;
    const vu = Date.parse(o.w || o.v || "");
    if (Number.isFinite(vu) && maintenant - vu > GARDER_SI_ECHEC_MS) continue;
    resultat.set(o.i, Number.isFinite(vu) ? o : { ...o, w: aujourdhui });
  }
  // Doublons entre sources : la source propre à l'entreprise d'abord (The Muse en dernier).
  const parCle = new Map();
  for (const o of [...resultat.values()].sort((a, b) => (a.s.startsWith("muse") ? 1 : 0) - (b.s.startsWith("muse") ? 1 : 0))) {
    const cle = cleDoublon(o);
    if (!parCle.has(cle)) parCle.set(cle, o);
  }
  return [...parCle.values()];
}

/** Les plus importantes d'abord (voir priorite), puis les plus récentes. */
function parPriorite(a, b) {
  return priorite(b) - priorite(a) || String(b.d || b.v || "").localeCompare(String(a.d || a.v || ""));
}

export function limiter(offres, max = MAX_OFFRES) {
  if (offres.length <= max) return { offres, retirees: 0 };
  const triees = [...offres].sort(parPriorite);
  return { offres: triees.slice(0, max), retirees: offres.length - max };
}

/** Lots de taille bornée (un document Firestore ne dépasse pas 1 Mo). Tous les lots : ranger() décide de la place. */
export function enLots(offres, taille = TAILLE_LOT) {
  const lots = [];
  let courant = [];
  let octets = 2;
  for (const o of offres) {
    const n = Buffer.byteLength(JSON.stringify(o)) + 1;
    if (courant.length && octets + n > taille) {
      lots.push(courant);
      courant = [];
      octets = 2;
    }
    courant.push(o);
    octets += n;
  }
  if (courant.length) lots.push(courant);
  return lots;
}

const EXTRAIT_COURT = 200;

/**
 * Range TOUTES les offres (n°43 : la limite de 6 000 écartait les moins
 * prioritaires, 63 le 15/12 puis bien plus une fois Workday lu). Les plus
 * importantes vont dans les premiers lots : une appli d'avant la n°43 n'en
 * lit que 10. Si la place manque (maxLots lots de `taille` octets, environ
 * 17 Mo), l'extrait des offres les moins prioritaires est d'abord raccourci,
 * puis retiré ; une offre n'est écartée qu'en dernier recours, en partant des
 * moins prioritaires, et elle est comptée (« retirees », affiché dans l'appli).
 */
export function ranger(offres, { taille = TAILLE_LOT, maxLots = MAX_LOTS, max = MAX_OFFRES } = {}) {
  const limitees = limiter(offres, max);
  const triees = [...limitees.offres].sort(parPriorite);
  const poids = (o) => Buffer.byteLength(JSON.stringify(o)) + 1;
  let total = triees.reduce((s, o) => s + poids(o), 0);
  const raccourcies = new Set();
  let lots = enLots(triees, taille);
  // Un lot rempli au mieux laisse un peu de place perdue à sa fin : on vise
  // d'abord 97 % de la place, puis moins si les lots débordent encore.
  for (let facteur = 0.97; lots.length > maxLots && facteur > 0.3; facteur -= 0.07) {
    const place = maxLots * taille * facteur;
    // n°48 : puis la phrase de l'expérience demandée (« ap » ; « a » reste).
    for (const longueur of [EXTRAIT_COURT, 0, "ap"]) {
      for (let k = triees.length - 1; k >= 0 && total > place; k -= 1) {
        const o = triees[k];
        let r;
        if (longueur === "ap") {
          if (!o.ap) continue;
          const { ap: _phrase, ...reste } = o;
          r = reste;
        } else {
          if (!o.x || o.x.length <= longueur) continue;
          r = { ...o, x: longueur ? couper(o.x, longueur) : "" };
        }
        const avant = poids(o);
        triees[k] = r;
        total += poids(triees[k]) - avant;
        raccourcies.add(o.i);
      }
    }
    lots = enLots(triees, taille);
  }
  let retirees = limitees.retirees;
  if (lots.length > maxLots) {
    retirees += lots.slice(maxLots).reduce((s, lot) => s + lot.length, 0);
    lots = lots.slice(0, maxLots);
  }
  return { offres: lots.flat(), lots, retirees, raccourcis: raccourcies.size };
}

// ---------------------------------------------------------------------------
// Fiches détaillées : expérience demandée (n°48)
// ---------------------------------------------------------------------------

/** Temps et nombre de fiches détaillées lues au plus par recherche (les autres : aux recherches suivantes). */
const DETAILS_MS = Number(process.env.EMPLOIS_DETAILS_MS) || 6 * 60_000;
const PLAFOND_DETAILS = 150;

/** n°48 : texte d'une fiche Apple : qualifications minimales sous leur titre, le reste, puis les préférées. */
export function texteDetailApple(json) {
  const min = [];
  const pref = [];
  const autres = [];
  const visiter = (v, cle = "", profondeur = 0) => {
    if (profondeur > 6 || v === null || v === undefined) return;
    if (typeof v === "string") {
      if (!v.trim()) return;
      if (/min(?:imum)?[_ ]?qual/i.test(cle)) min.push(v);
      else if (/pref(?:erred)?[_ ]?qual/i.test(cle)) pref.push(v);
      else if (/description|summary|responsibilit|qualif|requirement/i.test(cle)) autres.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) visiter(x, cle, profondeur + 1);
      return;
    }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) visiter(x, /qual/i.test(cle) && !/qual/i.test(k) ? cle : k, profondeur + 1);
  };
  visiter(json);
  return texteComplet(min.length ? "Minimum Qualifications" : "", ...min, autres.length ? "Description" : "", ...autres, pref.length ? "Preferred Qualifications" : "", ...pref);
}

/**
 * n°48 : sources dont la liste ne donne pas les qualifications, mais dont
 * chaque offre a une fiche publique. Apple : GET /api/v1/jobDetails/{numéro}
 * (sans session, comme la page de l'offre ; 404 : offre retirée).
 */
export const DETAILS = {
  apple: {
    id: (url) => {
      const m = String(url ?? "").match(/^https:\/\/jobs\.apple\.com\/[a-z]{2}-[a-z]{2}\/details\/([^/?#]+)/i);
      try {
        return m ? decodeURIComponent(m[1]) : "";
      } catch {
        return "";
      }
    },
    async lire(id) {
      const json = await demander(`https://jobs.apple.com/api/v1/jobDetails/${encodeURIComponent(id)}?locale=en-us`, { navigateur: true, delaiMs: 20_000 });
      return texteDetailApple(json);
    },
  },
};

/**
 * n°48 : expérience demandée des offres dont la liste ne la donne pas (Apple) :
 * reprise de la recherche précédente quand l'offre y était déjà analysée, sinon
 * sa fiche détaillée, une à la fois, les plus importantes d'abord (plafond par
 * recherche, pause entre deux). Un refus (HTTP 429, robots.txt, vérification
 * anti-robot) ou une panne arrête les fiches pour cette fois : les recherches
 * suivantes reprennent là où elles en sont.
 */
export async function completerExperience(offres, precedentes = [], { details = DETAILS, limite = Date.now() + DETAILS_MS, plafond = PLAFOND_DETAILS, pause = nombreEnv("EMPLOIS_PAUSE_DETAILS_MS", 400) } = {}) {
  const avant = new Map(precedentes.map((o) => [o.i, o]));
  const sortie = offres.slice();
  const plateforme = (o) => String(o.s ?? "").split(":")[0];
  const ordre = sortie
    .map((_, k) => k)
    .filter((k) => sortie[k].a === undefined && details[plateforme(sortie[k])])
    .sort((x, y) => parPriorite(sortie[x], sortie[y]));
  let lues = 0;
  let reprises = 0;
  let refus = null;
  for (const k of ordre) {
    const o = sortie[k];
    const ancienne = avant.get(o.i);
    if (ancienne && ancienne.a !== undefined) {
      sortie[k] = { ...o, a: ancienne.a, ...(ancienne.ap ? { ap: ancienne.ap } : {}) };
      reprises += 1;
      continue;
    }
    if (refus || lues >= plafond || Date.now() > limite) continue;
    const d = details[plateforme(o)];
    const id = d.id(o.u);
    if (!id) continue;
    if (lues) await PAUSE(pause);
    lues += 1;
    try {
      const e = experienceDemandee(await d.lire(id), o.t);
      if (e) sortie[k] = { ...o, a: e.a, ...(e.ap ? { ap: e.ap } : {}) };
    } catch (e) {
      // Offre retirée entre-temps : la suivante. Tout autre souci : plus de fiches cette fois.
      if (e?.statut !== 404) refus = e;
    }
  }
  return { offres: sortie, lues, reprises, refus };
}

// ---------------------------------------------------------------------------
// Recherche complète
// ---------------------------------------------------------------------------

function lireJson(texte, defaut) {
  if (typeof texte !== "string" || !texte) return defaut;
  try {
    return JSON.parse(texte);
  } catch {
    return defaut;
  }
}

function lireSources(chemin = new URL("./emplois-sources.json", import.meta.url)) {
  const json = JSON.parse(readFileSync(chemin, "utf8"));
  return Array.isArray(json?.entreprises) ? json.entreprises.filter((e) => e && typeof e.nom === "string") : [];
}

async function parLots(taches, n, limite) {
  const resultats = new Array(taches.length);
  let suivant = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, taches.length) }, async () => {
      while (suivant < taches.length) {
        const i = suivant++;
        if (Date.now() > limite) {
          resultats[i] = { horsDelai: true };
          continue;
        }
        resultats[i] = await taches[i]();
      }
    }),
  );
  return resultats;
}

/**
 * Les entreprises Workday passent l'une après l'autre dans leur propre file
 * (leurs serveurs refusent les rafales), en parallèle des autres sources.
 * n°44 : d'abord celles lues il y a le plus longtemps (`lectures` : nom → date
 * de la dernière lecture réussie ; jamais lue = en tête). Avant, le point de
 * départ ne tournait que d'un cran par recherche : les 5 entreprises remises le
 * 16/12 l'auraient encore été aux recherches suivantes. Et une entreprise
 * refusée (HTTP 429) sans rien de lu (`reprendre`) repasse une fois en fin de
 * file s'il reste du temps, au lieu de retenir toute la file sur place.
 * n°47 : la file Eightfold suit le même ordre.
 */
async function lireParVoies(entrees, taches, n, limite, lectures = {}) {
  const workday = [];
  const eightfold = [];
  const autres = [];
  entrees.forEach((entree, i) => (entree.ats === "workday" ? workday : entree.ats === "eightfold" ? eightfold : autres).push(i));
  const date = (i) => {
    const t = Date.parse(lectures?.[entrees[i].nom] ?? "");
    return Number.isFinite(t) ? t : -Infinity;
  };
  const file = workday.slice().sort((a, b) => date(a) - date(b) || a - b);
  const voieWorkday = async () => {
    const lus = await parLots(file.map((i) => taches[i]), 1, limite);
    const aReprendre = file.map((_, k) => k).filter((k) => lus[k]?.reprendre);
    if (aReprendre.length) {
      const relus = await parLots(aReprendre.map((k) => () => taches[file[k]]({ reprise: true })), 1, limite);
      aReprendre.forEach((k, j) => {
        if (relus[j] && !relus[j].horsDelai) lus[k] = relus[j];
      });
    }
    return lus;
  };
  // Eightfold (n°44) : sa propre file aussi, une entreprise à la fois.
  // n°47 : dans le même ordre que Workday (la plus ancienne lecture d'abord) :
  // Autodesk, dernière de la liste, était remise à chaque recherche (16/12).
  const fileEightfold = eightfold.slice().sort((a, b) => date(a) - date(b) || a - b);
  const voies = (file.length ? 1 : 0) + (eightfold.length ? 1 : 0);
  const [lus, lusWorkday, lusEightfold] = await Promise.all([
    parLots(autres.map((i) => taches[i]), Math.max(1, n - voies), limite),
    voieWorkday(),
    parLots(fileEightfold.map((i) => taches[i]), 1, limite),
  ]);
  const resultats = new Array(taches.length);
  autres.forEach((i, k) => (resultats[i] = lus[k]));
  file.forEach((i, k) => (resultats[i] = lusWorkday[k]));
  fileEightfold.forEach((i, k) => (resultats[i] = lusEightfold[k]));
  return resultats;
}

/**
 * Lit toutes les sources. `decouvertes` : { nom: { ats, slug, le, vide? } | { introuvable: le } }
 * (plateforme trouvée pour une entreprise sans plateforme connue ; `vide` : date
 * à laquelle son tableau d'offres a été vu vide). `lectures` : { nom: date de la
 * dernière lecture réussie } (ordre de la file Workday, date montrée dans l'appli
 * pour une source remise ou en échec).
 */
export async function chercherOffres({ criteres, decouvertes = {}, lectures = {}, maintenant = Date.now(), sources = lireSources(), lecteurs = LECTEURS }) {
  const limite = Date.now() + BUDGET_MS;
  oublierRythmes();
  const iso = new Date(maintenant).toISOString();
  const listees = new Set(sources.map((s) => s.nom.toLowerCase()));
  const ajoutees = criteres.entreprisesPlus
    .filter((nom) => !listees.has(nom.toLowerCase()))
    .map((nom) => ({ nom, slugs: slugsDe(nom), ajoutee: true }));
  const entrees = [...sources, ...ajoutees];
  const nouvellesDecouvertes = { ...decouvertes };
  const utile = (titre) => familleDuPoste(couper(titre, 160), criteres) !== null;
  const pauses = pausesWorkday();
  const taches = entrees.map((entree) => async ({ reprise = false } = {}) => {
    const options = { recherches: recherchesPour(entree, criteres.motsPlus), utile, limite, pays: criteres.tousPays ? [] : criteres.pays };
    // Workday (n°44) : une seule courte pause au premier passage ; les suivantes lors de la reprise en fin de file.
    if (entree.ats === "workday") options.pauses429 = reprise ? pauses.slice(1) : pauses.slice(0, 1);
    // Plateforme connue.
    if (entree.ats) {
      try {
        const brutes = await lecteurs[entree.ats](entree, options);
        return { entree, source: `${entree.ats}:${entree.nom}`, brutes };
      } catch (e) {
        return { entree, source: `${entree.ats}:${entree.nom}`, erreur: e?.message ?? "erreur", statut: e?.statut ?? 0, reprendre: entree.ats === "workday" && e?.statut === 429 && !reprise };
      }
    }
    const trouvee = ({ ats, slug, brutes }) => {
      nouvellesDecouvertes[entree.nom] = { ats, slug, le: decouvertes[entree.nom]?.slug === slug && decouvertes[entree.nom]?.ats === ats ? decouvertes[entree.nom].le ?? iso : iso, ...(brutes.length ? {} : { vide: iso }) };
      return { entree, source: `${ats}:${slug}`, brutes };
    };
    // Plateforme découverte lors d'une recherche précédente.
    const connue = decouvertes[entree.nom];
    let vide = null;
    if (connue?.ats && connue?.slug) {
      try {
        const brutes = await lecteurs[connue.ats]({ ...entree, slug: connue.slug }, options);
        // n°44 : un tableau d'offres vide (entreprise passée sur une autre
        // plateforme : Spotify, Shopify… « 0 offre sur 0 » le 16/12) fait
        // chercher ailleurs, une fois par jour au plus.
        const vuVide = Date.parse(connue.vide ?? "");
        if (brutes.length || (Number.isFinite(vuVide) && maintenant - vuVide < REVERIFIER_VIDE_MS)) return { entree, source: `${connue.ats}:${connue.slug}`, brutes };
        vide = { ats: connue.ats, slug: connue.slug, brutes };
      } catch (e) {
        if (e?.statut !== 404) return { entree, source: `${connue.ats}:${connue.slug}`, erreur: e?.message ?? "erreur", statut: e?.statut ?? 0 };
        delete nouvellesDecouvertes[entree.nom];
      }
    } else if (connue?.introuvable && maintenant - Date.parse(connue.introuvable) < REDECOUVRIR_MS) {
      return { entree, introuvable: true };
    }
    // Découverte : chaque plateforme, chaque identifiant plausible ; le tableau
    // le plus fourni gagne (n°44 : ServiceNow trouvée sur un tableau de 2 offres,
    // la vraie en a des centaines ailleurs), un tableau vide faute de mieux.
    const dejaVu = vide && `${vide.ats}:${vide.slug}`;
    let meilleur = null;
    for (const slug of entree.slugs ?? []) {
      for (const ats of PLATEFORMES_AUTO) {
        if (`${ats}:${slug}` === dejaVu) continue;
        if (Date.now() > limite) {
          const repli = meilleur ?? vide;
          return repli ? trouvee(repli) : { horsDelai: true, entree };
        }
        try {
          const brutes = await lecteurs[ats]({ ...entree, slug }, options);
          if (brutes.length > (meilleur?.brutes.length ?? 0)) meilleur = { ats, slug, brutes };
          else if (!brutes.length) vide ??= { ats, slug, brutes };
        } catch {
          // Pas sur cette plateforme : la suivante.
        }
      }
    }
    if (meilleur || vide) return trouvee(meilleur ?? vide);
    nouvellesDecouvertes[entree.nom] = { introuvable: iso };
    return { entree, introuvable: true };
  });
  const resultats = await lireParVoies(entrees, taches, CONCURRENCE, limite, lectures);
  const offres = [];
  const bilanSources = [];
  const enEchec = new Set();
  const nouvellesLectures = {};
  let horsPays = 0;
  let horsDelai = 0;
  let partielles = 0;
  for (let i = 0; i < resultats.length; i += 1) {
    const r = resultats[i] ?? { horsDelai: true };
    const entree = r.entree ?? entrees[i];
    const grande = entree.grande ? { grande: true } : {};
    const derniere = typeof lectures?.[entree.nom] === "string" ? lectures[entree.nom] : "";
    if (derniere) nouvellesLectures[entree.nom] = derniere;
    const luLe = derniere ? { luLe: derniere } : {};
    if (r.horsDelai) {
      horsDelai += 1;
      bilanSources.push({ nom: entree.nom, etat: "attente", ...grande, ...luLe });
      const connue = decouvertes[entree.nom];
      enEchec.add(entree.ats ? `${entree.ats}:${entree.nom}` : connue?.ats ? `${connue.ats}:${connue.slug}` : "");
      continue;
    }
    if (r.introuvable) {
      bilanSources.push({ nom: entree.nom, etat: "introuvable", ajoutee: entree.ajoutee === true, ...grande });
      continue;
    }
    if (r.erreur) {
      enEchec.add(r.source);
      bilanSources.push({ nom: entree.nom, etat: "echec", erreur: couper(r.erreur, 80), ...(r.statut ? { statut: r.statut } : {}), plateforme: r.source.split(":")[0], ...grande, ...luLe });
      continue;
    }
    // Lue en partie (n°44) : ses offres déjà trouvées et pas relues cette fois restent (avant, elles étaient retirées).
    if (r.brutes.partielle) {
      enEchec.add(r.source);
      partielles += 1;
    }
    nouvellesLectures[entree.nom] = iso;
    let gardees = 0;
    for (const brute of r.brutes) {
      const o = normaliserOffre(brute, entree, r.source, criteres, maintenant);
      if (!o) continue;
      if (!dansLesPays(o, criteres)) {
        horsPays += 1;
        continue;
      }
      offres.push(o);
      gardees += 1;
    }
    bilanSources.push({ nom: entree.nom, etat: "ok", lues: r.brutes.length, gardees, ...(r.brutes.partielle ? { partielle: true } : {}), plateforme: r.source.split(":")[0], ajoutee: entree.ajoutee === true, ...grande });
  }
  return { offres, bilanSources, enEchec, horsPays, horsDelai, partielles, decouvertes: nouvellesDecouvertes, lectures: nouvellesLectures };
}

/**
 * Dates de dernière lecture réussie (n°44). Un état d'avant la n°44 n'en a
 * pas : les sources lues lors de sa dernière recherche le furent ce jour-là,
 * les autres (remises, en échec) passent donc en tête de la file Workday.
 */
export function lireLectures(etat) {
  const lectures = lireJson(etat?.lectures, null);
  if (lectures && typeof lectures === "object" && !Array.isArray(lectures)) return lectures;
  const derniere = typeof etat?.derniereRecherche === "string" ? etat.derniereRecherche : "";
  if (!derniere) return {};
  const bilan = lireJson(etat?.sources, []);
  return Object.fromEntries((Array.isArray(bilan) ? bilan : []).filter((x) => x?.etat === "ok" && typeof x.nom === "string").map((x) => [x.nom, derniere]));
}

// ---------------------------------------------------------------------------
// Firestore
// ---------------------------------------------------------------------------

function base(projet) {
  return `${URL_FIRESTORE}/projects/${projet}/databases/(default)/documents`;
}

async function appel(jeton, url, options = {}) {
  const reponse = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (reponse.status === 404 && (options.method ?? "GET") === "GET") return null;
  const json = await reponse.json().catch(() => ({}));
  if (!reponse.ok) throw new Error(`base : HTTP ${reponse.status}`);
  return json;
}

const champs = (document) => (document ? versJs({ mapValue: { fields: document.fields ?? {} } }) : null);

async function ecrire(jeton, projet, chemin, donnees) {
  await appel(jeton, `${base(projet)}/${chemin}`, { method: "PATCH", body: JSON.stringify({ fields: versFirestore(donnees).mapValue.fields }) });
}

async function supprimer(jeton, projet, chemin) {
  await appel(jeton, `${base(projet)}/${chemin}`, { method: "DELETE" }).catch(() => undefined);
}

/** Espaces qui ont demandé la recherche d'offres : [{ uid, criteres, etat }]. */
export async function lireEspacesEmploi(jeton, projet) {
  const liste = await appel(jeton, `${base(projet)}/espaces?pageSize=50&mask.fieldPaths=revision`);
  const espaces = [];
  for (const entete of liste?.documents ?? []) {
    const uid = String(entete.name ?? "").split("/").pop();
    if (!uid || /_essai-/.test(uid)) continue;
    const criteres = champs(await appel(jeton, `${base(projet)}/espaces/${encodeURIComponent(uid)}/emplois/criteres`));
    if (!criteres) continue;
    const etat = champs(await appel(jeton, `${base(projet)}/espaces/${encodeURIComponent(uid)}/emplois/etat`)) ?? {};
    espaces.push({ uid, criteres: lireCriteres(criteres), etat });
  }
  return espaces;
}

async function lireOffresPrecedentes(jeton, projet, uid, lots) {
  const offres = [];
  for (let k = 0; k < Math.min(Number(lots) || 0, MAX_LOTS); k += 1) {
    const doc = champs(await appel(jeton, `${base(projet)}/espaces/${encodeURIComponent(uid)}/emplois/offres-${k}`));
    const liste = lireJson(doc?.offres, []);
    if (Array.isArray(liste)) offres.push(...liste.filter((o) => o && typeof o.i === "string"));
  }
  return offres;
}

/** Nouvelles offres récentes (pour la notification du matin) : les mieux placées d'abord. */
export function recents(offres, precedentsRecents, maintenant) {
  const semaine = new Date(maintenant - 7 * 86_400_000).toISOString().slice(0, 10);
  const parId = new Map((Array.isArray(precedentsRecents) ? precedentsRecents : []).filter((r) => r?.i && r.v >= semaine).map((r) => [r.i, r]));
  for (const o of offres) {
    if (o.v >= semaine && !parId.has(o.i)) parId.set(o.i, { i: o.i, v: o.v, t: couper(o.t, 70), e: o.e, p: o.p, f: o.f, n: o.n, a: o.e === "Apple" ? 1 : 0, le: new Date(maintenant).toISOString() });
  }
  const valides = new Set(offres.map((o) => o.i));
  return [...parId.values()]
    .filter((r) => valides.has(r.i))
    .sort((a, b) => b.a - a.a || b.le.localeCompare(a.le))
    .slice(0, RECENTS_MAX);
}

export async function passage({ compte, maintenant = Date.now(), journal = console.log, lecteurs = LECTEURS, sources, details = DETAILS } = {}) {
  const jeton = await jetonAcces(compte, maintenant);
  const projet = compte.project_id;
  const espaces = await lireEspacesEmploi(jeton, projet);
  const aFaire = espaces.filter((e) => chercherMaintenant(e.criteres, e.etat, maintenant));
  if (!aFaire.length) {
    journal(`Offres d'emploi : ${espaces.length ? "prochaine recherche plus tard" : "pas encore demandées dans l'appli"}.`);
    return { cherche: 0 };
  }
  for (const espace of aFaire) {
    const debut = Date.now();
    const decouvertes = lireJson(espace.etat.decouvertes, {});
    const lectures = lireLectures(espace.etat);
    const lu = await chercherOffres({ criteres: espace.criteres, decouvertes, lectures, maintenant, lecteurs, ...(sources ? { sources } : {}) });
    const precedentes = await lireOffresPrecedentes(jeton, projet, espace.uid, espace.etat.lots);
    // n°48 : expérience demandée des offres sans texte dans la liste (fiches détaillées d'Apple).
    const completees = await completerExperience(lu.offres, precedentes, { details });
    const fusion = fusionner(completees.offres, precedentes, lu.enEchec, maintenant);
    const aujourdhui = new Date(maintenant).toISOString().slice(0, 10);
    const idsAvant = new Set(precedentes.map((o) => o.i));
    // Première recherche : rien n'est « nouveau » (pas de notification de 2 000 offres).
    const aRanger = premiereRecherche(espace.etat) ? fusion.map((o) => ({ ...o, v: o.v === aujourdhui ? "" : o.v })) : fusion;
    // n°43 : toutes les offres gardées (plus de limite de 6 000), rangées par ordre d'importance.
    const { offres: offresEcrites, lots, retirees, raccourcis } = ranger(aRanger);
    const nouvelles = premiereRecherche(espace.etat) ? 0 : offresEcrites.filter((o) => !idsAvant.has(o.i)).length;
    for (let k = 0; k < lots.length; k += 1) {
      await ecrire(jeton, projet, `espaces/${espace.uid}/emplois/offres-${k}`, { lot: k, majLe: new Date(maintenant).toISOString(), offres: JSON.stringify(lots[k]) });
    }
    for (let k = lots.length; k < Math.min(Number(espace.etat.lots) || 0, MAX_LOTS); k += 1) {
      await supprimer(jeton, projet, `espaces/${espace.uid}/emplois/offres-${k}`);
    }
    const ok = lu.bilanSources.filter((s) => s.etat === "ok").length;
    // n°48 : part des offres dont l'expérience demandée est connue (annonce lue).
    const experienceConnue = offresEcrites.length ? Math.round((100 * offresEcrites.filter((o) => o.a !== undefined).length) / offresEcrites.length) : 0;
    await ecrire(jeton, projet, `espaces/${espace.uid}/emplois/etat`, {
      derniereRecherche: new Date(maintenant).toISOString(),
      dureeSecondes: Math.round((Date.now() - debut) / 1000),
      total: offresEcrites.length,
      nouvelles,
      horsPays: lu.horsPays,
      retirees,
      raccourcis,
      lots: lots.length,
      experienceConnue,
      sources: JSON.stringify(lu.bilanSources),
      decouvertes: JSON.stringify(lu.decouvertes),
      lectures: JSON.stringify(lu.lectures),
      recents: JSON.stringify(recents(offresEcrites.filter((o) => o.v), lireJson(espace.etat.recents, []), maintenant)),
    });
    journal(
      `Offres d'emploi : ${offresEcrites.length} gardées (${nouvelles} nouvelles, ${lu.horsPays} hors des pays choisis` +
        `${retirees ? `, ${retirees} sans place` : ""}${raccourcis ? `, ${raccourcis} extraits raccourcis` : ""}), ${ok}/${lu.bilanSources.length} sources lues` +
        `${lu.partielles ? `, ${lu.partielles} lues en partie` : ""}${lu.horsDelai ? `, ${lu.horsDelai} remises à plus tard` : ""}` +
        `, expérience connue pour ${experienceConnue} % (${completees.lues} fiche${completees.lues > 1 ? "s" : ""} lue${completees.lues > 1 ? "s" : ""}${completees.refus ? `, arrêt : ${completees.refus.statut ? `HTTP ${completees.refus.statut}` : "erreur"}` : ""})` +
        `, ${lots.length} lots, en ${Math.round((Date.now() - debut) / 1000)} s.`,
    );
  }
  return { cherche: aFaire.length };
}

function premiereRecherche(etat) {
  return !etat || !etat.derniereRecherche;
}

/** Lecteurs propres à une entreprise ou à une plateforme d'entreprise (les autres plateformes sont des API documentées). */
const LECTEURS_A_ESSAYER = new Set(["apple", "amazon", "google", "eightfold", "workday", "oracle", "tiktok", "ibm", "jibe", "successfactors", "smartrecruiters", "avature", "atlassian", "fiches", "muse"]);

/**
 * Sites pas encore lus : ce qu'ils répondent, pour écrire leur lecteur ensuite
 * (n°44 : Klarna et Shopify, lus depuis la n°45 par le lecteur « fiches »).
 * n°46 : ServiceNow sur SmartRecruiters — réponse du 16/12 : « totalFound » 1
 * (« Enterprise Sales Associate ») : ce n'est pas son vrai tableau d'offres ;
 * ServiceNow reste « pas lue automatiquement ». Aucune sonde en n°47.
 */
const SONDES = [];

/**
 * Essai depuis Cloud Shell (« node emplois.mjs --essai [noms…] ») : chaque
 * grande entreprise et chaque site carrières à lecteur propre, lu pour le seul
 * mot « marketing » (Workday : sa première page seulement, pour que tous
 * passent dans le temps), puis ce que chaque robots.txt permet et les sondes.
 * Rien n'est écrit dans la base ; le résultat ne s'affiche que dans le terminal.
 */
/** n°48 : une expérience analysée, en mots (essai). */
function libelleExperience(e) {
  const quoi = typeof e.a === "number" ? (e.a === 0 ? "débutants bienvenus" : `${e.a} an${e.a > 1 ? "s" : ""} et +`) : e.a === "e" ? "expérience demandée sans durée" : "rien de dit";
  return `${quoi}${e.ap ? ` (« ${e.ap} »)` : ""}`;
}

/** n°48 : répartition des expériences analysées (essai) : « junior 3, 3–4 ans 5… » (sans les zéros). */
function resumeExperience(liste) {
  const n = { "junior": 0, "3–4 ans": 0, "5 ans et +": 0, "sans durée": 0, "non dite": 0 };
  for (const e of liste) {
    if (typeof e.a === "number") n[e.a <= 2 ? "junior" : e.a <= 4 ? "3–4 ans" : "5 ans et +"] += 1;
    else n[e.a === "e" ? "sans durée" : "non dite"] += 1;
  }
  return Object.entries(n).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ");
}

export async function essayerSources({ noms = [], journal = console.log, lecteurs = LECTEURS, sources = lireSources(), delaiMs = 90_000, sondes = noms.length ? [] : SONDES, details = DETAILS } = {}) {
  const cherches = noms.map((n) => n.toLowerCase());
  const choisies = sources.filter((s) => s.ats && lecteurs[s.ats] && (cherches.length ? cherches.some((n) => s.nom.toLowerCase().includes(n)) : s.grande || LECTEURS_A_ESSAYER.has(s.ats)));
  bilanRobots.clear();
  oublierRythmes();
  const criteres = lireCriteres({});
  const utile = (titre) => familleDuPoste(couper(titre, 160), criteres) !== null;
  const taches = choisies.map((entree) => async () => {
    const debut = Date.now();
    let minuterie;
    try {
      const brutes = await Promise.race([
        // Workday : la première page suffit à vérifier l'accès, et un refus ne retient que 3 s.
        lecteurs[entree.ats](entree, { recherches: ["marketing"], utile, pagesMax: 1, pauses429: [3000], essai: true }),
        new Promise((_, rejeter) => {
          minuterie = setTimeout(() => rejeter(new ErreurSource(`trop long (plus de ${Math.round(delaiMs / 1000)} s)`)), delaiMs);
        }),
      ]);
      const retenues = brutes.filter((b) => b?.titre && adresseWeb(b.url) && familleDuPoste(couper(b.titre, 160), criteres));
      const exemple = retenues[0] ?? brutes[0];
      // n°48 : expérience demandée — dans le texte des annonces, sinon dans la fiche détaillée du premier exemple.
      const analysees = retenues.map((b) => (b.texte ? experienceDemandee(b.texte, b.titre) : null)).filter(Boolean);
      let experience = analysees.length ? `expérience lue ${analysees.length}/${retenues.length} (${resumeExperience(analysees)}${analysees.find((e) => e.ap) ? `, ex. « ${analysees.find((e) => e.ap).ap} »` : ""})` : "";
      const fiche = details[entree.ats];
      if (fiche && retenues.length) {
        const id = fiche.id(adresseWeb(retenues[0].url));
        try {
          const e = id ? experienceDemandee(await fiche.lire(id), retenues[0].titre) : null;
          experience = `fiche détaillée : ${!id ? "adresse sans numéro d'offre" : e ? libelleExperience(e) : "rien de lisible"}`;
        } catch (er) {
          experience = `fiche détaillée : ${er?.antiRobot ? "vérification anti-robot" : er?.statut ? `HTTP ${er.statut}` : (er?.message ?? "erreur")}`;
        }
      }
      return { entree, lues: brutes.length, retenues: retenues.length, exemple: couper(exemple?.titre ?? "", 60), lieu: couper(exemple?.lieu ?? "", 50), fiches: brutes.fiches, note: brutes.note, experience, secondes: Math.round((Date.now() - debut) / 1000) };
    } catch (e) {
      // n°47 : réponse plus longue quand l'erreur résume plusieurs essais (IBM).
      return { entree, erreur: e?.message ?? String(e), statut: e?.statut ?? 0, antiRobot: e?.antiRobot === true, extrait: e?.extrait ? couper(e.extrait, e?.long ? 700 : 120) : "" };
    } finally {
      clearTimeout(minuterie);
    }
  });
  // Workday : une entreprise après l'autre (voir lireParVoies), dans la même limite de 8 minutes.
  const resultats = await lireParVoies(choisies, taches, 6, Date.now() + 8 * 60_000);
  let bons = 0;
  let refuses = 0;
  for (const [i, r] of resultats.entries()) {
    if (!r) continue;
    if (r.horsDelai) {
      journal(`  … ${choisies[i].nom} : pas essayé (temps écoulé)`);
      continue;
    }
    // n°46 : un refus « trop de demandes » est attendu dans l'essai (une seule pause de 3 s) ;
    // la vraie recherche, elle, attend entre deux demandes.
    if (r.erreur && r.statut === 429) {
      refuses += 1;
      journal(`  ⏸ ${r.entree.nom} : refusée pour l'instant (HTTP 429, trop de demandes) — normal dans l'essai, la vraie recherche attend entre deux demandes`);
      continue;
    }
    if (r.erreur) {
      journal(`  ${r.antiRobot ? "⛔" : "✗"} ${r.entree.nom} : ${r.erreur}${r.extrait ? ` — réponse : ${r.extrait}` : ""}`);
      continue;
    }
    bons += 1;
    // n°45 : le lieu de l'exemple (lu dans la page pour les sites sans API) et les fiches décrites ;
    // n°46 : et pourquoi une fiche n'en a pas.
    const fiches = r.fiches ? `, fiches décrites : ${r.fiches.decrites}/${r.fiches.ouvertes}${r.fiches.raison ? ` (${r.fiches.raison})` : ""}` : "";
    // n°47 : la manière de chercher qui a marché (IBM).
    const note = r.note ? `, ${r.note}` : "";
    // n°48 : l'expérience demandée (répartition, ou fiche détaillée d'Apple).
    const experience = r.experience ? `, ${r.experience}` : "";
    journal(`  ✓ ${r.entree.nom} : ${r.lues} offres lues pour « marketing », ${r.retenues} retenues${r.exemple ? ` (ex. « ${r.exemple} »${r.lieu ? ` · ${r.lieu}` : " · lieu inconnu"})` : ""}${fiches}${note}${experience}, ${r.secondes} s`);
  }
  if (choisies.some((s) => s.ats === "workday")) journal(`  (Workday lu par ${curlAbsent || process.env.EMPLOIS_WORKDAY_TRANSPORT === "fetch" ? "fetch : curl absent" : "curl"})`);
  // robots.txt (n°44) : une ligne par site qui refuse, le compte des autres.
  const refus = [...bilanRobots.entries()].filter(([, etat]) => !etat.endsWith("permis"));
  const permis = bilanRobots.size - refus.length;
  if (bilanRobots.size) journal(`  robots.txt : ${permis} site${permis > 1 ? "s" : ""} permet${permis > 1 ? "tent" : ""} la lecture${refus.length ? "" : ", aucun ne la refuse"}.`);
  for (const [hote, etat] of refus) journal(`  ⛔ ${hote} : ${etat}`);
  for (const [nom, adresse] of sondes) {
    try {
      const { texte, reponse } = await demander(adresse, { brut: true, navigateur: true });
      const liens = (texte.match(/job-details\/[0-9a-f-]{36}|\/careers\/[a-z0-9-]+_[0-9a-f-]{36}|"jobUrl"/gi) ?? []).length;
      journal(`  · sonde ${nom} : HTTP ${reponse?.status ?? "?"}, ${reponse?.headers?.get?.("content-type") ?? "?"}, ${texte.length} caractères, ${liens} liens d'offres — début : ${couper(texteBrut(texte, 300), 120)}`);
    } catch (e) {
      journal(`  · sonde ${nom} : ${e?.message ?? e}${e?.extrait ? ` — réponse : ${couper(e.extrait, 100)}` : ""}`);
    }
  }
  journal(`Sites carrières essayés : ${bons}/${choisies.length} lus${refuses ? ` (et ${refuses} refusé${refuses > 1 ? "s" : ""} pour l'instant : trop de demandes)` : ""}.`);
  return { bons, refuses, total: choisies.length };
}

async function principal() {
  if (process.argv.includes("--essai")) {
    const noms = process.argv.slice(process.argv.indexOf("--essai") + 1).filter((a) => !a.startsWith("--"));
    await essayerSources({ noms });
    return;
  }
  const compteTexte = process.env.RAPPELS_COMPTE ?? "";
  if (!compteTexte) {
    console.log("Offres d'emploi : pas encore configurées (relance « bash actualites.sh » dans Cloud Shell).");
    return;
  }
  let compte;
  try {
    compte = JSON.parse(compteTexte);
  } catch {
    console.log("Offres d'emploi : secret illisible (relance « bash actualites.sh »).");
    process.exitCode = 1;
    return;
  }
  try {
    await passage({ compte });
  } catch (e) {
    console.log(`Offres d'emploi : recherche interrompue (${String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[adresse]").slice(0, 160)}).`);
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await principal();
