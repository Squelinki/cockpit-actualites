// Rappels du Cockpit : envoi des notifications (Web Push) dont l'heure est venue.
//
// Lancé par le workflow à chaque passage du relais (toutes les 30 minutes).
// Lit dans Firestore, avec un compte de service réservé à cet usage, les
// documents espaces/{uid}/rappels/* déposés par l'appli :
//   plan           notifications à venir (calculées par l'appli) ;
//   appareil-{id}  abonnements des appareils (adresse du service de notification + clés) ;
//   etat           écrit ici : dernier passage, envois déjà faits, erreurs.
// Chaque notification est chiffrée pour l'appareil (RFC 8291, aes128gcm) et
// signée avec la clé du relais (VAPID, RFC 8292). Aucune dépendance : seulement
// le module crypto de Node.
//
// Le dépôt est public : le journal n'affiche JAMAIS le contenu des rappels,
// les adresses des appareils ni les clés (seulement des nombres).
//
// Secrets (GitHub → Settings → Secrets, posés par actualites.sh) :
//   RAPPELS_COMPTE  clé JSON du compte de service « cockpit-rappels » ;
//   VAPID_CLES      clé privée VAPID (JWK : kty, crv, x, y, d).
import crypto from "node:crypto";

const AVANCE_MS = 15 * 60_000; // le relais passe toutes les 30 min : on envoie jusqu'à 15 min en avance
const RETARD_MAX_MS = 3 * 3600_000; // au-delà, un rappel manqué n'est plus envoyé
const GARDER_ENVOYES_MS = 3 * 24 * 3600_000;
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

/** Envoie une notification à un abonnement. Renvoie le code HTTP du service de notification. */
export async function envoyerPush(abonnement, message, cles, sujet, { tag } = {}) {
  const corps = chiffrer(message, abonnement.keys.p256dh, abonnement.keys.auth);
  const entetes = {
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(TTL_SECONDES),
    Urgency: "normal",
    Authorization: `vapid t=${jetonVapid(abonnement.endpoint, cles, sujet)}, k=${cles.publique}`,
  };
  if (tag) entetes.Topic = tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const reponse = await fetch(abonnement.endpoint, { method: "POST", headers: entetes, body: corps, signal: AbortSignal.timeout(20_000) });
  await reponse.arrayBuffer().catch(() => undefined);
  return reponse.status;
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
    const espace = { plan: null, etat: null, appareils: [] };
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

export async function passage({ compte, cles, sujet, maintenant = Date.now(), journal = console.log }) {
  const jeton = await jetonAcces(compte, maintenant);
  const projet = compte.project_id;
  const espaces = await lireRappels(jeton, projet);
  const bilan = { espaces: espaces.size, appareils: 0, envoyes: 0, echecs: 0, retires: 0 };
  for (const [uid, espace] of espaces) {
    const etat = espace.etat ?? {};
    const envoyes = lireJson(etat.envoyes, {});
    const envois = lireJson(espace.plan?.envois, []);
    const abonnements = espace.appareils
      .map((a) => ({ id: a.id, abonnement: lireJson(a.abonnement, null) }))
      .filter((a) => a.abonnement?.endpoint && a.abonnement?.keys?.p256dh && a.abonnement?.keys?.auth);
    bilan.appareils += abonnements.length;
    let erreur = null;
    let dernierEnvoi = typeof etat.dernierEnvoi === "string" ? etat.dernierEnvoi : null;
    let envoyesAujourdhui = etat.jourEnvois === jourParis(maintenant) ? Number(etat.envoyesAujourdhui) || 0 : 0;
    const retires = new Set();
    for (const envoi of abonnements.length ? aEnvoyer(envois, envoyes, maintenant) : []) {
      const message = JSON.stringify({ titre: envoi.titre, corps: envoi.corps ?? "", lien: envoi.lien ?? "/", tag: envoi.id });
      let reussi = false;
      for (const { id, abonnement } of abonnements) {
        if (retires.has(id)) continue;
        try {
          const statut = await envoyerPush(abonnement, message, cles, sujet, { tag: envoi.id });
          if (statut >= 200 && statut < 300) reussi = true;
          else if (statut === 404 || statut === 410) {
            // Abonnement expiré ou retiré par le téléphone : on le supprime.
            retires.add(id);
            await supprimerDocument(jeton, projet, `espaces/${uid}/rappels/${id}`).catch(() => undefined);
          } else {
            erreur = `le service de notification a répondu HTTP ${statut}`;
            bilan.echecs += 1;
          }
        } catch (e) {
          erreur = `envoi impossible (${String(e?.message ?? e).slice(0, 120)})`;
          bilan.echecs += 1;
        }
      }
      // Marqué comme traité même en cas d'échec : pas de rafale au passage suivant.
      envoyes[envoi.id] = new Date(maintenant).toISOString();
      if (reussi) {
        bilan.envoyes += 1;
        envoyesAujourdhui += 1;
        dernierEnvoi = new Date(maintenant).toISOString();
      }
    }
    bilan.retires += retires.size;
    for (const [id, quand] of Object.entries(envoyes)) {
      if (!(Date.parse(quand) > maintenant - GARDER_ENVOYES_MS)) delete envoyes[id];
    }
    if (erreur?.includes("http") || erreur?.includes("://")) erreur = "envoi impossible";
    await ecrireDocument(jeton, projet, `espaces/${uid}/rappels/etat`, {
      dernierPassage: new Date(maintenant).toISOString(),
      appareils: abonnements.length - retires.size,
      envoyes: JSON.stringify(envoyes),
      envoyesAujourdhui,
      jourEnvois: jourParis(maintenant),
      dernierEnvoi,
      erreur,
    });
  }
  journal(
    `Rappels : ${bilan.appareils} appareil${bilan.appareils > 1 ? "s" : ""} abonné${bilan.appareils > 1 ? "s" : ""}, ${bilan.envoyes} notification${bilan.envoyes > 1 ? "s" : ""} envoyée${bilan.envoyes > 1 ? "s" : ""}` +
      `${bilan.echecs ? `, ${bilan.echecs} échec${bilan.echecs > 1 ? "s" : ""}` : ""}${bilan.retires ? `, ${bilan.retires} abonnement${bilan.retires > 1 ? "s" : ""} expiré${bilan.retires > 1 ? "s" : ""} retiré${bilan.retires > 1 ? "s" : ""}` : ""}.`,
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
