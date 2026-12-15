// Rappels du Cockpit : envoi des notifications (Web Push) dont l'heure est venue.
//
// Lancé par le workflow à chaque passage du relais (toutes les 30 minutes).
// Lit dans Firestore, avec un compte de service réservé à cet usage, les
// documents espaces/{uid}/rappels/* déposés par l'appli :
//   plan           notifications à venir (calculées par l'appli) ;
//   appareil-{id}  abonnements des appareils (adresse du service de notification + clés) ;
//   etat           écrit ici : dernier passage, envois déjà faits, résultat de
//                  chaque rappel et dernier envoi de chaque appareil (accepté,
//                  refusé et pourquoi), dernier souci (gardé une semaine).
// Chaque notification est chiffrée pour l'appareil (RFC 8291, aes128gcm) et
// signée avec la clé du relais (VAPID, RFC 8292). Aucune dépendance : seulement
// le module crypto de Node.
//
// « L'essentiel du jour » / « TL;DR du jour » (modele « essentiel ») : le texte
// est composé ici, au moment de l'envoi, avec les actualités que relais.mjs
// vient de lire (actualites*.json, à côté de ce fichier) : pour chaque rubrique
// choisie dans l'appli (plan.essentiel : flux de la rubrique), les premières
// infos du TL;DR de la page Actualités (tldr.mjs, même calcul que l'appli,
// n°41), numérotées, avec le nombre de médias qui en parlent. Sans titre à
// résumer, rien ne part.
//
// Le propriétaire (plan.espace « cockpit ») reçoit dans son état un résumé des
// autres espaces (Maison Alix) : appareils abonnés et dernier envoi de chacun,
// envois du jour, dernier souci. Jamais le contenu des rappels.
//
// « Proposer à Samy » (n°33) : les coups de cœur qu'Alix envoie depuis sa
// wishlist (boîtes partages/{espace}, et partages/essai-{espace} pour les
// essais du propriétaire) partent en notification vers les appareils du
// propriétaire, une seule fois chacun (identifiants gardés dans son état).
//
// Nouvelle version de l'appli (n°34) : chaque espace dépose dans son plan
// l'adresse de son site (plan.site) et son choix (plan.miseAJour). Le relais
// lit la version en ligne (/version.json : empreinte, n°, nouveautés par
// espace) et l'annonce, une seule fois, à chaque appareil abonné qui ne l'a pas
// encore (appareil.version, déposée par l'appli). Toucher la notification
// ouvre l'appli, qui installe la nouvelle version. Pas pour les dossiers
// d'essai du propriétaire (ses appareils reçoivent déjà celle du Cockpit).
//
// Le dépôt est public : le journal n'affiche JAMAIS le contenu des rappels,
// les noms ou adresses des appareils ni les clés (seulement des nombres et des
// codes de refus comme « HTTP 403 BadJwtToken »).
//
// Secrets (GitHub → Settings → Secrets, posés par actualites.sh) :
//   RAPPELS_COMPTE  clé JSON du compte de service « cockpit-rappels » ;
//   VAPID_CLES      clé privée VAPID (JWK : kty, crv, x, y, d).
import crypto from "node:crypto";
import { readFileSync } from "node:fs";

const AVANCE_MS = 15 * 60_000; // le relais passe toutes les 30 min : on envoie jusqu'à 15 min en avance
const RETARD_MAX_MS = 3 * 3600_000; // au-delà, un rappel manqué n'est plus envoyé
const GARDER_ENVOYES_MS = 3 * 24 * 3600_000;
const GARDER_ERREUR_MS = 7 * 24 * 3600_000;
const MAX_PAR_PASSAGE = 10;
const TTL_SECONDES = 6 * 3600;

const URL_OAUTH = process.env.RAPPELS_URL_OAUTH || "https://oauth2.googleapis.com/token";
const URL_FIRESTORE = process.env.RAPPELS_URL_FIRESTORE || "https://firestore.googleapis.com/v1";

// ---------------------------------------------------------------------------
// Base64url
// ---------------------------------------------------------------------------

export const b64url = (octets) => Buffer.from(octets).toString("base64url");
export const deB64url = (texte) => Buffer.from(String(texte), "base64url");

// ---------------------------------------------------------------------------
// VAPID (RFC 8292) : jeton signé ES256 pour le service de notification
// ---------------------------------------------------------------------------

export function clesVapid(jwkTexte) {
  const jwk = JSON.parse(jwkTexte);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y) throw new Error("VAPID_CLES illisible");
  const privee = crypto.createPrivateKey({ key: jwk, format: "jwk" });
  const publique = Buffer.concat([Buffer.from([4]), deB64url(jwk.x), deB64url(jwk.y)]);
  return { privee, publique: b64url(publique) };
}

export function jetonVapid(endpoint, cles, sujet, maintenant = Date.now()) {
  const entete = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const corps = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: sujet }));
  const signature = crypto.sign("sha256", Buffer.from(`${entete}.${corps}`), { key: cles.privee, dsaEncoding: "ieee-p1363" });
  return `${entete}.${corps}.${b64url(signature)}`;
}

// ---------------------------------------------------------------------------
// Chiffrement du message (RFC 8291 + RFC 8188, aes128gcm, un seul bloc)
// ---------------------------------------------------------------------------

export function chiffrer(message, p256dh, auth, { sel = crypto.randomBytes(16), ecdh = crypto.createECDH("prime256v1") } = {}) {
  const clePubliqueAppareil = deB64url(p256dh);
  const secretAuth = deB64url(auth);
  if (clePubliqueAppareil.length !== 65 || secretAuth.length < 16) throw new Error("clés de l'abonnement invalides");
  try {
    ecdh.getPublicKey();
  } catch {
    ecdh.generateKeys();
  }
  const clePubliqueRelais = ecdh.getPublicKey();
  const secretPartage = ecdh.computeSecret(clePubliqueAppareil);
  const infoCle = Buffer.concat([Buffer.from("WebPush: info\0"), clePubliqueAppareil, clePubliqueRelais]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", secretPartage, secretAuth, infoCle, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, sel, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, sel, Buffer.from("Content-Encoding: nonce\0"), 12));
  const clair = Buffer.concat([Buffer.from(message, "utf8"), Buffer.from([2])]);
  const chiffreur = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const chiffre = Buffer.concat([chiffreur.update(clair), chiffreur.final(), chiffreur.getAuthTag()]);
  const taille = Buffer.alloc(4);
  taille.writeUInt32BE(4096);
  return Buffer.concat([sel, taille, Buffer.from([clePubliqueRelais.length]), clePubliqueRelais, chiffre]);
}

/** Service de notification d'un abonnement, d'après son adresse (affiché dans l'appli, jamais dans le journal). */
export function serviceDe(endpoint) {
  let hote = "";
  try {
    hote = new URL(endpoint).hostname.toLowerCase();
  } catch {
    return "inconnu";
  }
  if (/(^|\.)push\.apple\.com$/.test(hote)) return "Apple";
  if (/(^|\.)googleapis\.com$/.test(hote)) return "Google";
  if (/(^|\.)notify\.windows\.com$/.test(hote)) return "Microsoft";
  if (/(^|\.)mozilla\.(com|org|net)$/.test(hote)) return "Mozilla";
  return "autre";
}

/**
 * Motif d'un refus, lu dans la réponse du service de notification : « reason »
 * chez Apple (BadJwtToken, VapidPkHashMismatch…), « message » chez Mozilla,
 * sinon le début du texte. Jamais d'adresse : la réponse peut en citer une.
 */
export function motifDuRefus(texte) {
  let motif = "";
  try {
    const json = JSON.parse(texte);
    motif = [json?.reason, json?.message, json?.error?.message, json?.error].find((v) => typeof v === "string" && v.trim()) ?? "";
  } catch {
    motif = String(texte ?? "");
  }
  return motif
    .replace(/<[^>]*>/g, " ")
    .replace(/https?:\/\/\S+/g, "[adresse]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** Envoie une notification à un abonnement : code HTTP du service de notification et, en cas de refus, son motif. */
export async function envoyerPush(abonnement, message, cles, sujet, { tag } = {}) {
  const corps = chiffrer(message, abonnement.keys.p256dh, abonnement.keys.auth);
  const entetes = {
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(TTL_SECONDES),
    // Rappel attendu à l'heure, même en mode économie d'énergie (RFC 8030 : « high » = alerte à l'heure).
    Urgency: "high",
    Authorization: `vapid t=${jetonVapid(abonnement.endpoint, cles, sujet)}, k=${cles.publique}`,
  };
  if (tag) entetes.Topic = tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const reponse = await fetch(abonnement.endpoint, { method: "POST", headers: entetes, body: corps, signal: AbortSignal.timeout(20_000) });
  const texte = await reponse.text().catch(() => "");
  return { statut: reponse.status, motif: reponse.ok ? "" : motifDuRefus(texte) };
}

// ---------------------------------------------------------------------------
// Firestore (REST) avec le compte de service
// ---------------------------------------------------------------------------

export async function jetonAcces(compte, maintenant = Date.now()) {
  const iat = Math.floor(maintenant / 1000);
  const entete = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: compte.private_key_id }));
  const corps = b64url(
    JSON.stringify({
      iss: compte.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: compte.token_uri || "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    }),
  );
  const signature = crypto.sign("sha256", Buffer.from(`${entete}.${corps}`), compte.private_key);
  const reponse = await fetch(URL_OAUTH, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${entete}.${corps}.${b64url(signature)}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await reponse.json().catch(() => ({}));
  if (!reponse.ok || !json.access_token) throw new Error(`connexion du compte de service refusée (HTTP ${reponse.status})`);
  return json.access_token;
}

// Valeurs Firestore (REST) ↔ JavaScript : seuls les types utilisés ici.
export function versJs(valeur) {
  if (!valeur || typeof valeur !== "object") return null;
  if ("stringValue" in valeur) return valeur.stringValue;
  if ("integerValue" in valeur) return Number(valeur.integerValue);
  if ("doubleValue" in valeur) return Number(valeur.doubleValue);
  if ("booleanValue" in valeur) return valeur.booleanValue;
  if ("timestampValue" in valeur) return valeur.timestampValue;
  if ("nullValue" in valeur) return null;
  if ("arrayValue" in valeur) return (valeur.arrayValue.values ?? []).map(versJs);
  if ("mapValue" in valeur) return Object.fromEntries(Object.entries(valeur.mapValue.fields ?? {}).map(([k, v]) => [k, versJs(v)]));
  return null;
}

export function versFirestore(valeur) {
  if (valeur === null || valeur === undefined) return { nullValue: null };
  if (typeof valeur === "string") return { stringValue: valeur };
  if (typeof valeur === "boolean") return { booleanValue: valeur };
  if (typeof valeur === "number") return Number.isInteger(valeur) ? { integerValue: String(valeur) } : { doubleValue: valeur };
  if (Array.isArray(valeur)) return { arrayValue: { values: valeur.map(versFirestore) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, versFirestore(v)])) } };
}

function base(projet) {
  return `${URL_FIRESTORE}/projects/${projet}/databases/(default)/documents`;
}

async function appelFirestore(jeton, url, options = {}) {
  const reponse = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json", ...(options.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const json = await reponse.json().catch(() => ({}));
  if (!reponse.ok) throw new Error(`base : HTTP ${reponse.status}${json?.error?.status ? ` (${json.error.status})` : ""}`);
  return json;
}

/** Documents « rappels » de chaque espace : espaces/{uid}/rappels/*, regroupés par uid. */
export async function lireRappels(jeton, projet) {
  const espaces = new Map();
  const liste = await appelFirestore(jeton, `${base(projet)}/espaces?pageSize=50&mask.fieldPaths=revision`);
  for (const entete of liste.documents ?? []) {
    const uid = String(entete.name ?? "").split("/").pop();
    if (!uid) continue;
    const rappels = await appelFirestore(jeton, `${base(projet)}/espaces/${encodeURIComponent(uid)}/rappels?pageSize=100`);
    const espace = { plan: null, etat: null, appareils: [], essai: /_essai-[a-z0-9-]+$/.test(uid) };
    for (const document of rappels.documents ?? []) {
      const nom = String(document.name ?? "").split("/").pop() ?? "";
      const champs = versJs({ mapValue: { fields: document.fields ?? {} } });
      if (nom === "plan") espace.plan = champs;
      else if (nom === "etat") espace.etat = champs;
      else if (nom.startsWith("appareil-")) espace.appareils.push({ ...champs, id: nom });
    }
    if (espace.plan || espace.appareils.length) espaces.set(uid, espace);
  }
  return espaces;
}

/** Boîtes « Proposer à Samy » : partages/{id} → { id, prenom, essai, propositions }. Aucune boîte : liste vide. */
export async function lirePartages(jeton, projet) {
  let liste;
  try {
    liste = await appelFirestore(jeton, `${base(projet)}/partages?pageSize=20`);
  } catch {
    return [];
  }
  const boites = [];
  for (const document of liste.documents ?? []) {
    const id = String(document.name ?? "").split("/").pop() ?? "";
    if (!/^(essai-)?[a-z]+$/.test(id)) continue;
    const champs = versJs({ mapValue: { fields: document.fields ?? {} } });
    const propositions = lireJson(champs.propositions, []);
    boites.push({
      id,
      essai: id.startsWith("essai-"),
      prenom: typeof champs.prenom === "string" && champs.prenom.trim() ? champs.prenom.trim().slice(0, 30) : id.replace(/^essai-/, ""),
      propositions: Array.isArray(propositions) ? propositions : [],
    });
  }
  return boites;
}

const FENETRE_PROPOSITIONS_MS = 3 * 24 * 3600_000;
const MAX_PROPOSITIONS_PAR_PASSAGE = 5;

/** Notification d'un coup de cœur : « Alix a un coup de cœur » + la pièce et son petit mot. */
export function messageProposition(boite, proposition) {
  const prenom = boite.prenom.charAt(0).toUpperCase() + boite.prenom.slice(1);
  const envie = proposition.envie ?? {};
  const nom = couperTitre(String(envie.nom ?? "une pièce"), 70);
  const marque = typeof envie.marque === "string" && envie.marque.trim() ? ` · ${couperTitre(envie.marque.trim(), 30)}` : "";
  const prix = typeof envie.prix === "number" && Number.isFinite(envie.prix) ? ` · ${String(Math.round(envie.prix * 100) / 100).replace(".", ",")} €` : "";
  const mot = typeof proposition.message === "string" && proposition.message.trim() ? ` « ${couperTitre(proposition.message.trim(), 80)} »` : "";
  return {
    titre: boite.essai ? `💌 Essai : un coup de cœur ${/^[aeiouyhàâéèêîïôû]/i.test(prenom) ? "d'" : "de "}${prenom}` : `💌 ${prenom} a un coup de cœur`,
    corps: `${nom}${marque}${prix}.${mot} Elle aimerait que tu y jettes un œil.`,
    lien: `/coups-de-coeur?proposition=${encodeURIComponent(String(proposition.id))}`,
  };
}

async function ecrireDocument(jeton, projet, chemin, donnees) {
  await appelFirestore(jeton, `${base(projet)}/${chemin}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: versFirestore(donnees).mapValue.fields }),
  });
}

async function supprimerDocument(jeton, projet, chemin) {
  await appelFirestore(jeton, `${base(projet)}/${chemin}`, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// « L'essentiel du jour » : l'histoire racontée par le plus de médias
// ---------------------------------------------------------------------------

const FICHIERS_ACTUS = {
  tech: ["actualites.json", "precedent.json"],
  generale: ["actualites-generales.json", "precedent-generales.json"],
  mode: ["actualites-mode.json", "precedent-mode.json"],
  droit: ["actualites-droit.json", "precedent-droit.json"],
};
const FENETRE_ESSENTIEL_MS = 24 * 3600_000;
const MOTS_VIDES = new Set(
  (
    "les des une est sont ont pour par sur sous dans avec sans plus moins tout tous toute toutes apres avant entre contre selon face " +
    "qui que quoi dont comment pourquoi quand quel quelle quels quelles sera fait faire peut doit vont aux ces son ses leur leurs " +
    "cette cet notre nos votre vos mais donc car pas non oui deja encore aussi tres bien comme alors ainsi voici ici " +
    "the and for with from into over after about what when where which who why how this that these those its their they them " +
    "are was were been has have had will would can could should new says said more most just than then out off you your our " +
    "video photos photo direct live interview tribune " +
    // Trop généraux pour dire que deux titres racontent la même histoire.
    "mode fashion style look looks tendance tendances trend trends beaute beauty selection shopping meilleur meilleure meilleurs " +
    "best top idee idees cadeau gift gifts noel christmas annee year jour day semaine week ans comment pourquoi voici " +
    "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre " +
    "january february march april june july august september october november december 2025 2026 2027 2028"
  ).split(" "),
);
// Ni promotions, ni guides d'achat, ni jeux : pas des nouvelles.
const PAS_UNE_NOUVELLE =
  /(bons? plans?|code promo|black friday|cyber monday|jusqu'?à -?\d+ ?%|\(-\d+ ?%\)|à -\d+ ?%|à moins de \d+ ?€|prix (?:cassé|mini|fou)|horoscope|mots croisés|sudoku|id[ée]es? cadeaux?|cadeaux? de no[ëe]l|calendriers? de l'avent|s[ée]lection shopping|gift guide|best gifts?|on a test[ée]|nos coups de c(?:œ|oe)ur)/i;

/** Mots qui comptent d'un titre : minuscules sans accents, sans mots vides, pluriels simples ramenés au singulier. */
export function motsDuTitre(titre) {
  const mots = String(titre)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length >= 3 && !MOTS_VIDES.has(m) && !/^\d{1,2}$/.test(m))
    .map((m) => (m.length > 4 ? m.replace(/[sx]$/, "") : m));
  return [...new Set(mots)];
}

function lireJsonFichier(chemin) {
  try {
    return JSON.parse(readFileSync(chemin, "utf8"));
  } catch {
    return null;
  }
}

/** Actualités publiées (et noms des sources) lues sur le disque, une fois par passage. */
export function lecteurActus(dossier = process.env.RAPPELS_DOSSIER_ACTUS || new URL(".", import.meta.url).pathname) {
  const base = dossier.endsWith("/") ? dossier : `${dossier}/`;
  const fichiers = new Map();
  let sources = null;
  return {
    rubrique(rubrique) {
      if (!fichiers.has(rubrique)) {
        const noms = FICHIERS_ACTUS[rubrique] ?? [];
        let donnees = null;
        for (const nom of noms) {
          donnees = lireJsonFichier(`${base}${nom}`);
          if (donnees?.flux) break;
        }
        fichiers.set(rubrique, donnees?.flux ?? null);
      }
      return fichiers.get(rubrique);
    },
    source(url) {
      if (!sources) {
        const liste = lireJsonFichier(`${base}sources.json`);
        sources = new Map(Array.isArray(liste) ? liste.filter((x) => x && typeof x.url === "string").map((x) => [x.url, x]) : []);
      }
      const connue = sources.get(url);
      if (connue) return { nom: String(connue.nom ?? ""), langue: connue.langue === "en" ? "en" : "fr" };
      try {
        return { nom: new URL(url).hostname.replace(/^www\./, ""), langue: "fr" };
      } catch {
        return { nom: "", langue: "fr" };
      }
    },
  };
}

function couperTitre(texte, max) {
  const propre = String(texte).replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  const coupe = propre.slice(0, max - 1);
  const espace = coupe.lastIndexOf(" ");
  return `${(espace > max * 0.6 ? coupe.slice(0, espace) : coupe).replace(/[\s,;:.—–-]+$/, "")}…`;
}

/** Histoires des dernières 24 h d'une rubrique : articles regroupés quand leurs titres partagent l'essentiel de leurs mots. */
export function histoiresDuJour(articles) {
  const groupes = [];
  for (const a of [...articles].sort((x, y) => y.date - x.date)) {
    let meilleur = null;
    let note = 0;
    for (const g of groupes) {
      const communs = a.mots.filter((m) => g.mots.has(m)).length;
      const part = communs / Math.max(1, Math.min(a.mots.length, g.mots.size));
      if (communs >= 2 && part >= 0.4 && part > note) {
        meilleur = g;
        note = part;
      }
    }
    if (meilleur) meilleur.articles.push(a);
    else groupes.push({ mots: new Set(a.mots), articles: [a] });
  }
  return groupes
    .map((g) => ({ ...g, medias: new Set(g.articles.map((a) => a.source)).size, date: Math.max(...g.articles.map((a) => a.date)) }))
    .sort((x, y) => y.medias - x.medias || y.date - x.date);
}

/**
 * TL;DR des pages Actualités (n°41), empaqueté pour le relais dans tldr.mjs
 * (construire-tldr.mjs) : la notification annonce les infos que la page montre.
 * Absent ou illisible : null, et l'ancien calcul prend le relais.
 */
export async function chargerTldr(chemin = "./tldr.mjs") {
  try {
    const module = await import(new URL(chemin, import.meta.url).href);
    return typeof module.tldrPourNotification === "function" ? module : null;
  } catch {
    return null;
  }
}

/** Ancien calcul (sans tldr.mjs) : les histoires racontées par le plus de médias. */
function histoiresSimples(flux, section, config, maintenant, actus) {
  const articles = [];
  for (const url of section.urls.slice(0, 300)) {
    const f = flux[url];
    if (!f?.ok || !Array.isArray(f.items)) continue;
    const { nom, langue } = actus.source(url);
    for (const item of f.items) {
      const date = Date.parse(item?.publishDate);
      const titre = typeof item?.title === "string" ? item.title.replace(/\s+/g, " ").trim() : "";
      if (!titre || titre.length < 20 || PAS_UNE_NOUVELLE.test(titre)) continue;
      if (!(date > maintenant - FENETRE_ESSENTIEL_MS && date <= maintenant + 3600_000)) continue;
      articles.push({ titre, source: nom || "?", langue, date, mots: motsDuTitre(titre) });
    }
  }
  const infos = [];
  for (const h of histoiresDuJour(articles)) {
    const enFrancais = h.articles.filter((a) => a.langue === "fr");
    if (config.francais && enFrancais.length === 0) continue;
    const principal = (config.francais ? enFrancais : h.articles)[0];
    const autres = [...new Set(h.articles.map((a) => a.source))].filter((nom) => nom !== principal.source);
    infos.push({ titre: principal.titre, sources: [principal.source, ...autres] });
  }
  return infos;
}

/**
 * Texte de « L'essentiel du jour » / « TL;DR du jour » : une ligne numérotée
 * par info (« 1. 💻 Titre (5 médias) »), rubrique par rubrique, les premières
 * du TL;DR de la page (avec `tldr`, voir chargerTldr), ou null s'il n'y a rien
 * à résumer. Une même info dans deux rubriques n'est dite qu'une fois.
 */
export function composerEssentiel(config, maintenant, actus = lecteurActus(), tldr = null) {
  if (!config || !Array.isArray(config.sections)) return null;
  const parSection = Math.min(3, Math.max(1, Number(config.parSection) || 1));
  const lignes = [];
  const dejaDits = [];
  for (const section of config.sections.slice(0, 5)) {
    if (!section || typeof section.rubrique !== "string" || !Array.isArray(section.urls)) continue;
    const flux = actus.rubrique(section.rubrique);
    if (!flux) continue;
    let infos;
    try {
      infos = tldr ? tldr.tldrPourNotification(flux, section.rubrique, section.urls.slice(0, 300), maintenant, { nombre: parSection + 3, francais: config.francais === true }) : null;
    } catch {
      infos = null;
    }
    // Rien du TL;DR (flux inconnus du calcul : appli pas encore à jour) : l'ancien calcul.
    if (!infos?.length) infos = histoiresSimples(flux, section, config, maintenant, actus);
    let pris = 0;
    for (const info of infos) {
      if (pris >= parSection) break;
      const mots = motsDuTitre(info.titre);
      // Une même histoire dans deux rubriques : une seule fois.
      if (dejaDits.some((dits) => mots.filter((m) => dits.includes(m)).length >= Math.max(2, Math.ceil(mots.length * 0.5)))) continue;
      dejaDits.push(mots);
      const emoji = typeof section.emoji === "string" ? section.emoji.slice(0, 4) : "•";
      const medias = info.sources.length > 1 ? `${info.sources.length} médias` : info.sources[0] || "";
      lignes.push(`${lignes.length + 1}. ${emoji} ${couperTitre(info.titre, 100)}${medias ? ` (${medias})` : ""}`);
      pris += 1;
    }
  }
  return lignes.length ? lignes.join("\n") : null;
}

/** Titre de la notification : « TL;DR du jour · 4 infos ». */
export function titreEssentiel(titre, texte) {
  const nombre = String(texte ?? "").split("\n").filter(Boolean).length;
  const base = String(titre || "L'essentiel du jour").replace(/\s*·\s*\d+\s+infos?$/, "");
  return nombre ? `${base} · ${nombre} info${nombre > 1 ? "s" : ""}` : base;
}

/** Configuration de « L'essentiel du jour » déposée par l'appli (plan.essentiel), lue de façon défensive. */
function lireConfigEssentiel(texte) {
  const config = lireJson(texte, null);
  if (!config || typeof config !== "object" || !Array.isArray(config.sections)) return null;
  return config;
}

// ---------------------------------------------------------------------------
// « Nouvelles offres d'emploi » (Mon futur job, Cockpit seulement)
// ---------------------------------------------------------------------------

const DRAPEAUX = { FR: "🇫🇷", GB: "🇬🇧", US: "🇺🇸", IE: "🇮🇪", CA: "🇨🇦", CH: "🇨🇭", NL: "🇳🇱", DE: "🇩🇪", ES: "🇪🇸", SG: "🇸🇬" };

/**
 * Texte de la notification des nouvelles offres (modele « emplois ») : les
 * offres trouvées par emplois.mjs depuis la notification précédente (etat.recents
 * de espaces/{uid}/emplois/etat), Apple d'abord. Null : rien de neuf.
 */
export function composerEmplois(recentsBruts, depuis) {
  const liste = lireJson(recentsBruts, []);
  if (!Array.isArray(liste)) return null;
  const neuves = liste.filter((r) => r && typeof r.t === "string" && typeof r.le === "string" && (!depuis || r.le > depuis));
  if (!neuves.length) return null;
  const apple = neuves.filter((r) => r.a === 1);
  const tete = [...apple, ...neuves.filter((r) => r.a !== 1)].slice(0, 3);
  const lignes = tete.map((r) => `${DRAPEAUX[r.p] ?? "•"} ${couperTitre(String(r.e ?? ""), 24)} : ${couperTitre(r.t, 60)}`);
  const reste = neuves.length - tete.length;
  return {
    titre: apple.length ? `🍎 ${apple.length > 1 ? `${apple.length} offres Apple` : "Une offre Apple"} parmi tes nouvelles offres` : `💼 ${neuves.length} nouvelle${neuves.length > 1 ? "s" : ""} offre${neuves.length > 1 ? "s" : ""} pour toi`,
    corps: `${lignes.join("\n")}${reste > 0 ? `\n+ ${reste} autre${reste > 1 ? "s" : ""}` : ""}`,
    dernier: neuves.map((r) => r.le).sort().pop(),
  };
}

async function lireEtatEmplois(jeton, projet, uid) {
  try {
    const document = await appelFirestore(jeton, `${base(projet)}/espaces/${encodeURIComponent(uid)}/emplois/etat`);
    return versJs({ mapValue: { fields: document.fields ?? {} } });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Passage du relais
// ---------------------------------------------------------------------------

function lireJson(texte, defaut) {
  try {
    return typeof texte === "string" ? JSON.parse(texte) : defaut;
  } catch {
    return defaut;
  }
}

/** Rappels à envoyer maintenant (heure venue ou dans moins de 15 min, pas trop vieux, pas déjà envoyés). */
export function aEnvoyer(envois, envoyes, maintenant) {
  return envois
    .filter((e) => e && typeof e.id === "string" && typeof e.quand === "string" && typeof e.titre === "string")
    .filter((e) => {
      const quand = Date.parse(e.quand);
      return Number.isFinite(quand) && quand <= maintenant + AVANCE_MS && quand > maintenant - RETARD_MAX_MS && !envoyes[e.id];
    })
    .sort((a, b) => a.quand.localeCompare(b.quand))
    .slice(0, MAX_PAR_PASSAGE);
}

const jourParis = (instant) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(instant));

/** Code de refus court, sans risque pour le journal public (« BadJwtToken » oui, une phrase libre non). */
const codeJournal = (motif) => (/^[A-Za-z]{3,40}$/.test(motif ?? "") ? ` ${motif}` : "");

/** « d'Apple », « de Google »… (service connu), sinon rien. */
function duService(service) {
  if (!["Apple", "Google", "Microsoft", "Mozilla"].includes(service)) return "";
  return service === "Apple" ? " d'Apple" : ` de ${service}`;
}

function oublierLesVieux(table, maintenant, champ) {
  for (const [id, valeur] of Object.entries(table)) {
    const quand = Date.parse(champ ? valeur?.[champ] : valeur);
    if (!(quand > maintenant - GARDER_ENVOYES_MS)) delete table[id];
  }
}

/**
 * Résumé d'un espace pour le propriétaire : appareils (nom, service, dernier
 * envoi), envois du jour, dernier envoi accepté, dernier souci. Ni contenu de
 * rappel, ni adresse, ni heure d'utilisation de l'appli.
 */
function resumeEspace(espace, etatEcrit) {
  return {
    espace: typeof espace.plan?.espace === "string" ? espace.plan.espace.slice(0, 30) : "inconnu",
    essai: espace.essai === true,
    // Dernier envoi : quand, et accepté ou refusé (code et motif) ; jamais quel rappel c'était.
    appareils: lireJson(etatEcrit.detailAppareils, []).map((a) => ({
      nom: a.nom,
      service: a.service,
      dernier: a.dernier ? { le: a.dernier.le, statut: a.dernier.statut, motif: a.dernier.motif ?? null } : null,
    })),
    dernierPassage: etatEcrit.dernierPassage,
    dernierEnvoi: etatEcrit.dernierEnvoi,
    envoyesAujourdhui: etatEcrit.envoyesAujourdhui,
    derniereErreur: lireJson(etatEcrit.derniereErreur, null),
  };
}

const NOMS_ESPACES = { cockpit: "Le Cockpit", alix: "Le QG" };
const ICONES_ESPACES = { alix: "/icones/alix/icone-192.png" };

/** Adresse d'un site acceptée pour /version.json : https (http seulement en local, pour les tests). */
export function siteValide(site) {
  if (typeof site !== "string" || site.length > 100) return null;
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(site) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(site) ? site : null;
}

/** Version en ligne d'un site ({ empreinte, numero, cockpit, alix }), ou null (absente, illisible, réseau). */
export async function lireVersionEnLigne(site, { delaiMs = 10_000 } = {}) {
  try {
    const reponse = await fetch(`${site}/version.json?t=${Date.now()}`, { signal: AbortSignal.timeout(delaiMs), redirect: "error" });
    if (!reponse.ok) return null;
    const texte = await reponse.text();
    if (texte.length > 4000) return null;
    const v = JSON.parse(texte);
    if (typeof v?.empreinte !== "string" || !/^[0-9a-f]{8,64}$/.test(v.empreinte)) return null;
    const phrase = (x) => (typeof x === "string" ? x.trim().slice(0, 160) : "");
    return {
      empreinte: v.empreinte,
      numero: Number.isInteger(v.numero) && v.numero > 0 && v.numero < 100000 ? v.numero : null,
      cockpit: phrase(v.cockpit),
      alix: phrase(v.alix),
    };
  } catch {
    return null;
  }
}

/** Vrai quand la version en ligne n'a aucune nouveauté pour cet espace (texte vide) : pas d'annonce. */
export function rienPourCetEspace(version, espace) {
  return typeof version?.[espace] === "string" && version[espace].trim() === "";
}

/** Notification « nouvelle version » d'un espace. */
export function messageMiseAJour(espace, version) {
  const nom = NOMS_ESPACES[espace] ?? "L'appli";
  const nouveautes = version[espace] || "";
  const debut = version.numero ? `Mise à jour n°${version.numero}` : "Nouvelle version";
  const corps = `${debut}${nouveautes ? ` : ${nouveautes.charAt(0).toLowerCase()}${nouveautes.slice(1)}` : "."}`;
  return {
    titre: `${nom} : nouvelle version disponible`,
    corps: `${corps.replace(/[.\s]*$/, ".")} Touche pour l'installer.`,
    lien: "/?maj=1",
    tag: "mise-a-jour",
    ...(ICONES_ESPACES[espace] ? { icone: ICONES_ESPACES[espace] } : {}),
  };
}

export async function passage({ compte, cles, sujet, maintenant = Date.now(), journal = console.log, actus = null, tldr: tldrDonne }) {
  const jeton = await jetonAcces(compte, maintenant);
  const projet = compte.project_id;
  const espaces = await lireRappels(jeton, projet);
  const bilan = { espaces: espaces.size, appareils: 0, envoyes: 0, echecs: 0, retires: 0, refus: new Set(), coupsDeCoeur: 0, versions: 0 };
  // Version en ligne de chaque site, lue une fois par passage.
  const versions = new Map();
  const versionDe = (site) => {
    if (!versions.has(site)) versions.set(site, lireVersionEnLigne(site));
    return versions.get(site);
  };
  const iso = new Date(maintenant).toISOString();
  // Actualités lues sur le disque (et TL;DR chargé) seulement si un « essentiel du jour » est à envoyer.
  let lecteur = actus;
  let tldr = tldrDonne;
  const etatsEcrits = new Map();
  for (const [uid, espace] of espaces) {
    const etat = espace.etat ?? {};
    const envoyes = lireJson(etat.envoyes, {});
    // Par rappel : combien d'appareils l'ont accepté, refusé, ou avaient un abonnement expiré.
    const resultats = lireJson(etat.resultats, {});
    const envois = lireJson(espace.plan?.envois, []);
    const abonnements = espace.appareils
      .map((a) => ({ id: a.id, nom: a.nom, depuis: a.majLe, version: typeof a.version === "string" ? a.version : null, abonnement: lireJson(a.abonnement, null) }))
      .filter((a) => a.abonnement?.endpoint && a.abonnement?.keys?.p256dh && a.abonnement?.keys?.auth);
    bilan.appareils += abonnements.length;
    // Détail par appareil (montré dans l'appli) : le dernier envoi est gardé d'un passage à l'autre.
    const precedents = lireJson(etat.detailAppareils, []);
    const dernierConnu = new Map((Array.isArray(precedents) ? precedents : []).filter((d) => typeof d?.id === "string").map((d) => [d.id, d.dernier ?? null]));
    const detail = new Map(
      abonnements.map((a) => [
        a.id,
        {
          id: a.id,
          nom: typeof a.nom === "string" && a.nom.trim() ? a.nom.trim().slice(0, 60) : "Appareil",
          depuis: typeof a.depuis === "string" ? a.depuis : null,
          service: serviceDe(a.abonnement.endpoint),
          dernier: dernierConnu.get(a.id) ?? null,
        },
      ]),
    );
    let erreur = null;
    let dernierEnvoi = typeof etat.dernierEnvoi === "string" ? etat.dernierEnvoi : null;
    let envoyesAujourdhui = etat.jourEnvois === jourParis(maintenant) ? Number(etat.envoyesAujourdhui) || 0 : 0;
    const retires = new Set();
    let emploisNotifieLe = typeof etat.emploisNotifieLe === "string" ? etat.emploisNotifieLe : null;
    for (const envoi of abonnements.length ? aEnvoyer(envois, envoyes, maintenant) : []) {
      // Icône de l'espace (Maison Alix) : un chemin du site seulement.
      const icone = typeof envoi.icone === "string" && /^\/icones\/[\w./-]+\.png$/.test(envoi.icone) ? envoi.icone : undefined;
      let corps = envoi.corps ?? "";
      let titre = envoi.titre;
      if (envoi.modele === "essentiel") {
        lecteur ??= lecteurActus();
        if (tldr === undefined) tldr = await chargerTldr();
        const texte = composerEssentiel(lireConfigEssentiel(espace.plan?.essentiel), maintenant, lecteur, tldr);
        if (!texte) {
          // Rien à résumer (aucun titre du jour dans ces rubriques) : traité, rien n'est envoyé.
          envoyes[envoi.id] = iso;
          resultats[envoi.id] = { le: iso, ok: 0, ko: 0, expires: 0, vide: true };
          continue;
        }
        corps = texte;
        titre = titreEssentiel(envoi.titre, texte);
      }
      if (envoi.modele === "emplois") {
        // Jamais pour un espace invité ni un dossier d'essai : la recherche d'emploi est celle du propriétaire.
        const etatEmplois = espace.plan?.espace === "cockpit" && !espace.essai ? await lireEtatEmplois(jeton, projet, uid) : null;
        const offres = etatEmplois ? composerEmplois(etatEmplois.recents, emploisNotifieLe) : null;
        if (!offres) {
          envoyes[envoi.id] = iso;
          resultats[envoi.id] = { le: iso, ok: 0, ko: 0, expires: 0, vide: true };
          continue;
        }
        titre = offres.titre;
        corps = offres.corps;
        emploisNotifieLe = offres.dernier;
      }
      const message = JSON.stringify({ titre, corps, lien: envoi.lien ?? "/", tag: envoi.id, icone });
      const resultat = { le: iso, ok: 0, ko: 0, expires: 0 };
      for (const { id, abonnement } of abonnements) {
        if (retires.has(id)) continue;
        const infos = detail.get(id);
        try {
          const { statut, motif } = await envoyerPush(abonnement, message, cles, sujet, { tag: envoi.id });
          infos.dernier = { le: iso, envoi: envoi.id, statut, motif: motif || null };
          if (statut >= 200 && statut < 300) resultat.ok += 1;
          else if (statut === 404 || statut === 410) {
            // Abonnement expiré ou retiré par le téléphone : on le supprime.
            resultat.expires += 1;
            retires.add(id);
            await supprimerDocument(jeton, projet, `espaces/${uid}/rappels/${id}`).catch(() => undefined);
          } else {
            resultat.ko += 1;
            erreur = `le service de notification${duService(infos.service)} a refusé l'envoi à « ${infos.nom} » (HTTP ${statut}${motif ? ` : ${motif}` : ""})`;
            bilan.echecs += 1;
            bilan.refus.add(`HTTP ${statut}${codeJournal(motif)}`);
          }
        } catch (e) {
          resultat.ko += 1;
          infos.dernier = { le: iso, envoi: envoi.id, statut: 0, motif: "envoi impossible (réseau)" };
          erreur = `envoi impossible vers « ${infos.nom} » (${String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[adresse]").slice(0, 120)})`;
          bilan.echecs += 1;
          bilan.refus.add("réseau");
        }
      }
      // Marqué comme traité même en cas d'échec : pas de rafale au passage suivant.
      envoyes[envoi.id] = iso;
      resultats[envoi.id] = resultat;
      if (resultat.ok > 0) {
        bilan.envoyes += 1;
        envoyesAujourdhui += 1;
        dernierEnvoi = iso;
      }
    }
    // Nouvelle version en ligne : annoncée une fois à chaque appareil qui ne l'a pas encore.
    const precedentesVersions = lireJson(etat.versionsAnnoncees, {});
    let versionsAnnoncees = precedentesVersions && typeof precedentesVersions === "object" && !Array.isArray(precedentesVersions) ? precedentesVersions : {};
    const site = siteValide(espace.plan?.site);
    const espaceVersion = espace.plan?.espace === "alix" ? "alix" : "cockpit";
    if (!espace.essai && site && espace.plan?.miseAJour !== false && abonnements.length) {
      const enLigne = await versionDe(site);
      if (enLigne) {
        const suivantes = {};
        for (const { id, abonnement, version } of abonnements) {
          if (retires.has(id)) continue;
          // Déjà sur cette version, ou déjà prévenu, ou rien de neuf pour cet espace
          // (nouveautés vides : la version arrive à la prochaine ouverture, sans notification).
          if (version === enLigne.empreinte || versionsAnnoncees[id] === enLigne.empreinte || rienPourCetEspace(enLigne, espaceVersion)) {
            suivantes[id] = enLigne.empreinte;
            continue;
          }
          const infos = detail.get(id);
          const message = JSON.stringify(messageMiseAJour(espaceVersion, enLigne));
          try {
            const { statut, motif } = await envoyerPush(abonnement, message, cles, sujet, { tag: "mise-a-jour" });
            infos.dernier = { le: iso, envoi: "mise-a-jour", statut, motif: motif || null };
            if (statut >= 200 && statut < 300) {
              bilan.versions += 1;
              dernierEnvoi = iso;
            } else if (statut === 404 || statut === 410) {
              retires.add(id);
              await supprimerDocument(jeton, projet, `espaces/${uid}/rappels/${id}`).catch(() => undefined);
              continue;
            } else {
              erreur = `le service de notification${duService(infos.service)} a refusé l'annonce de la nouvelle version à « ${infos.nom} » (HTTP ${statut}${motif ? ` : ${motif}` : ""})`;
              bilan.echecs += 1;
              bilan.refus.add(`HTTP ${statut}${codeJournal(motif)}`);
            }
          } catch {
            infos.dernier = { le: iso, envoi: "mise-a-jour", statut: 0, motif: "envoi impossible (réseau)" };
            bilan.echecs += 1;
            bilan.refus.add("réseau");
          }
          // Annoncée une seule fois, même en cas d'échec : pas de rafale au passage suivant.
          suivantes[id] = enLigne.empreinte;
        }
        versionsAnnoncees = suivantes;
      }
    }
    bilan.retires += retires.size;
    for (const id of retires) detail.delete(id);
    oublierLesVieux(envoyes, maintenant);
    oublierLesVieux(resultats, maintenant, "le");
    // Dernier souci gardé une semaine (« erreur » ne vaut que pour ce passage).
    let derniereErreur = erreur ? { le: iso, message: erreur } : lireJson(etat.derniereErreur, null);
    if (!(typeof derniereErreur?.message === "string" && Date.parse(derniereErreur.le) > maintenant - GARDER_ERREUR_MS)) derniereErreur = null;
    etatsEcrits.set(uid, {
      dernierPassage: iso,
      appareils: abonnements.length - retires.size,
      envoyes: JSON.stringify(envoyes),
      resultats: JSON.stringify(resultats),
      detailAppareils: JSON.stringify([...detail.values()]),
      envoyesAujourdhui,
      jourEnvois: jourParis(maintenant),
      dernierEnvoi,
      erreur,
      derniereErreur: derniereErreur ? JSON.stringify(derniereErreur) : null,
      versionsAnnoncees: JSON.stringify(versionsAnnoncees),
      emploisNotifieLe,
    });
  }
  // « Proposer à Samy » : les coups de cœur pas encore transmis partent vers les appareils du propriétaire.
  const proprietaireUid = [...espaces].find(([, e]) => e.plan?.espace === "cockpit" && !e.essai)?.[0];
  if (proprietaireUid && etatsEcrits.has(proprietaireUid)) {
    const espace = espaces.get(proprietaireUid);
    const etatEcrit = etatsEcrits.get(proprietaireUid);
    const deja = lireJson(espace.etat?.propositionsNotifiees, []);
    const notifiees = new Set(Array.isArray(deja) ? deja.filter((id) => typeof id === "string") : []);
    const abonnements = espace.appareils
      .map((a) => ({ id: a.id, abonnement: lireJson(a.abonnement, null) }))
      .filter((a) => a.abonnement?.endpoint && a.abonnement?.keys?.p256dh && a.abonnement?.keys?.auth);
    const boites = abonnements.length ? await lirePartages(jeton, projet) : [];
    let transmises = 0;
    for (const boite of boites) {
      for (const proposition of boite.propositions) {
        const id = typeof proposition?.id === "string" ? proposition.id : "";
        const le = Date.parse(proposition?.le ?? "");
        if (!id || notifiees.has(id) || !(le > maintenant - FENETRE_PROPOSITIONS_MS) || transmises >= MAX_PROPOSITIONS_PAR_PASSAGE) continue;
        // Déjà vue (ou retirée) dans le Cockpit avant ce passage : plus rien à annoncer.
        if (typeof proposition?.vueLe === "string" && proposition.vueLe) {
          notifiees.add(id);
          continue;
        }
        const message = JSON.stringify({ ...messageProposition(boite, proposition), tag: `proposition-${id}` });
        let ok = 0;
        for (const { abonnement } of abonnements) {
          try {
            const { statut } = await envoyerPush(abonnement, message, cles, sujet, { tag: `p${id}` });
            if (statut >= 200 && statut < 300) ok += 1;
          } catch {
            // Appareil injoignable : les rappels du passage suivant le signaleront.
          }
        }
        // Transmise une seule fois, même si un appareil a refusé : pas de rafale.
        notifiees.add(id);
        transmises += 1;
        if (ok > 0) bilan.coupsDeCoeur += 1;
      }
    }
    etatsEcrits.set(proprietaireUid, { ...etatEcrit, propositionsNotifiees: JSON.stringify([...notifiees].slice(-300)) });
  }
  // Le propriétaire voit l'état des autres espaces (sans aucun contenu de rappel).
  const autres = [...espaces].filter(([, e]) => e.plan?.espace !== "cockpit" || e.essai).map(([uid, e]) => resumeEspace(e, etatsEcrits.get(uid)));
  for (const [uid, etatEcrit] of etatsEcrits) {
    const espace = espaces.get(uid);
    const proprietaire = espace.plan?.espace === "cockpit" && !espace.essai;
    await ecrireDocument(jeton, projet, `espaces/${uid}/rappels/etat`, proprietaire ? { ...etatEcrit, autresEspaces: JSON.stringify(autres) } : etatEcrit);
  }
  const refus = bilan.refus.size ? ` (${[...bilan.refus].join(", ")})` : "";
  journal(
    `Rappels : ${bilan.appareils} appareil${bilan.appareils > 1 ? "s" : ""} abonné${bilan.appareils > 1 ? "s" : ""}, ${bilan.envoyes} notification${bilan.envoyes > 1 ? "s" : ""} envoyée${bilan.envoyes > 1 ? "s" : ""}` +
      `${bilan.echecs ? `, ${bilan.echecs} échec${bilan.echecs > 1 ? "s" : ""}${refus}` : ""}${bilan.retires ? `, ${bilan.retires} abonnement${bilan.retires > 1 ? "s" : ""} expiré${bilan.retires > 1 ? "s" : ""} retiré${bilan.retires > 1 ? "s" : ""}` : ""}` +
      `${bilan.coupsDeCoeur ? `, ${bilan.coupsDeCoeur} coup${bilan.coupsDeCoeur > 1 ? "s" : ""} de cœur transmis` : ""}` +
      `${bilan.versions ? `, nouvelle version annoncée à ${bilan.versions} appareil${bilan.versions > 1 ? "s" : ""}` : ""}.`,
  );
  return bilan;
}

async function principal() {
  const compteTexte = process.env.RAPPELS_COMPTE ?? "";
  const vapidTexte = process.env.VAPID_CLES ?? "";
  if (!compteTexte || !vapidTexte) {
    console.log("Rappels : pas encore configurés (relance « bash actualites.sh » dans Cloud Shell).");
    return;
  }
  let compte;
  let cles;
  try {
    compte = JSON.parse(compteTexte);
    cles = clesVapid(vapidTexte);
  } catch {
    console.log("Rappels : secrets illisibles (relance « bash actualites.sh »).");
    process.exitCode = 1;
    return;
  }
  const sujet = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : "https://github.com";
  try {
    await passage({ compte, cles, sujet });
  } catch (e) {
    // Message court, sans détail qui pourrait contenir une donnée personnelle.
    console.log(`Rappels : passage interrompu (${String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[adresse]").slice(0, 160)}).`);
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await principal();
