// Voix du chinois (n°50) : enregistre une fois pour toutes, avec la voix
// Gemini « Kore », chaque phrase et chaque mot du cours (voix-phrases.json,
// écrit à la livraison à partir des contenus de l'appli).
//
// Pourquoi : la voix Gemini de l'appli a un quota gratuit journalier très bas ;
// une fois épuisé, l'iPhone retombe sur sa voix de base, robotique. Les
// phrases enregistrées ici sont servies comme de simples fichiers (branche
// « voix » de ce dépôt public) : l'appli les lit sans rien demander à Gemini.
//
// Lancé par le workflow à chaque passage du relais (toutes les 30 minutes) :
//   • sans clé (secret GEMINI_VOIX_CLE, d'un projet Google à part : son quota
//     s'ajoute à celui de l'appli au lieu de l'entamer) ou tout enregistré :
//     s'arrête aussitôt ;
//   • quota du jour atteint : attend minuit, heure du Pacifique (remise à zéro
//     des quotas de Gemini), sans rien redemander d'ici là ;
//   • sinon : au plus MAX_REQUETES demandes (une toutes les 13 s : sous le
//     plafond de 5 par minute), dans l'ordre du cours (leçon 1 d'abord).
//
// Lots : une demande dit jusqu'à 12 phrases, une par ligne ; l'audio est
// recoupé aux silences entre les lignes. Un lot n'est gardé que si le
// découpage est net (exactement autant de grands silences que de coupures,
// durées plausibles) ; sinon ses phrases repartent par lots de 4, puis une à
// une. Chaque morceau est encodé en MP3 (ffmpeg, 40 kbit/s : ~6 Ko par
// phrase). Fichiers : kore/<sha256 du texte>.mp3 — la même empreinte que le
// cache de l'appli. État : index.json (phrases prêtes, échecs, pauses).
//
// Écriture : un commit ajouté à la branche « voix » (jamais réécrite), fait
// sans télécharger les fichiers déjà présents (clone partiel).
//
//   node voix.mjs          passage normal (workflow)
//   node voix.mjs --bilan  état seulement, sans rien demander à Gemini

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const VOIX = "Kore";
const DOSSIER = "kore";
const LANGUE = "cmn-CN";
const BRANCHE = "voix";
const MODELES = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
const API = process.env.VOIX_API || "https://generativelanguage.googleapis.com/v1beta";
const CLE = (process.env.GEMINI_VOIX_CLE || "").trim();

const MAX_REQUETES = Number(process.env.VOIX_MAX_REQUETES || 30);
const MAX_DUREE_MS = Number(process.env.VOIX_MAX_DUREE_MS || 9 * 60_000);
const ECART_MS = Number(process.env.VOIX_ECART_MS ?? 13_000);
const DELAI_REQUETE_MS = 90_000;
const TAILLE_LOT = [12, 4, 1];
const MAX_CARACTERES_LOT = 170;
const MAX_ECHECS = 4;

const FREQ = 24_000;
const TRAME = 240; // 10 ms
const MARGE_MS = 120;

const STYLE_LOT =
  "Read each line as a separate utterance in natural Mandarin, then leave a clear two-second silence before the next line.";

const ici = new URL(".", import.meta.url).pathname;
const bilanSeul = process.argv.includes("--bilan");

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

export function empreinte(texte) {
  return createHash("sha256").update(texte.trim(), "utf8").digest("hex");
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

function git(args, options = {}) {
  return execFileSync("git", args, { encoding: options.binaire ? "buffer" : "utf8", stdio: ["pipe", "pipe", "pipe"], ...options });
}

/** Prochain minuit à Los Angeles (remise à zéro des quotas journaliers de Gemini), en ms. */
export function prochainMinuitPacifique(maintenant = Date.now()) {
  const parties = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(maintenant))
      .map((p) => [p.type, p.value]),
  );
  const ecoule = (Number(parties.hour) * 3600 + Number(parties.minute) * 60 + Number(parties.second)) * 1000;
  // + 5 minutes de marge.
  return maintenant - ecoule + 24 * 3600 * 1000 + 5 * 60_000;
}

const heureParis = (ms) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }).format(
    new Date(ms),
  );

// ---------------------------------------------------------------------------
// Audio : PCM 16 bits mono, silences, découpage
// ---------------------------------------------------------------------------

/** Données de Gemini (WAV complet ou PCM brut) → échantillons PCM 16 bits. */
export function versPcm(octets) {
  if (octets.length > 12 && octets.toString("latin1", 0, 4) === "RIFF") {
    let pos = 12;
    while (pos + 8 <= octets.length) {
      const id = octets.toString("latin1", pos, pos + 4);
      const taille = octets.readUInt32LE(pos + 4);
      if (id === "data") return octets.subarray(pos + 8, Math.min(octets.length, pos + 8 + taille));
      pos += 8 + taille + (taille % 2);
    }
    return octets.subarray(44);
  }
  return octets;
}

/** Énergie de chaque trame de 10 ms. */
function energies(pcm) {
  const n = Math.floor(pcm.length / 2 / TRAME);
  const e = new Float64Array(n);
  for (let t = 0; t < n; t += 1) {
    let s = 0;
    for (let i = 0; i < TRAME; i += 1) {
      const v = pcm.readInt16LE((t * TRAME + i) * 2);
      s += v * v;
    }
    e[t] = Math.sqrt(s / TRAME);
  }
  return e;
}

/** Plages parlées et silences (en trames) : seuil relatif au niveau de la voix. */
function plages(pcm) {
  const e = energies(pcm);
  const tri = [...e].sort((a, b) => a - b);
  const fort = tri[Math.floor(tri.length * 0.95)] || 0;
  const seuil = Math.max(200, fort * 0.06);
  const parle = Array.from(e, (v) => v > seuil);
  let debut = parle.indexOf(true);
  let fin = parle.lastIndexOf(true);
  const silences = [];
  if (debut < 0) return { debut: 0, fin: -1, silences, trames: e.length };
  let i = debut;
  while (i <= fin) {
    if (!parle[i]) {
      let j = i;
      while (j <= fin && !parle[j]) j += 1;
      silences.push({ debut: i, fin: j, duree: j - i });
      i = j;
    } else i += 1;
  }
  return { debut, fin, silences, trames: e.length };
}

const nbCaracteres = (texte) => (texte.match(/[\u3400-\u9fff]/g) || []).length || 1;

/**
 * Recoupe l'audio d'un lot en `textes.length` morceaux, aux plus grands
 * silences. null si le découpage n'est pas net.
 */
export function decouper(pcm, textes) {
  const n = textes.length;
  const p = plages(pcm);
  if (p.fin < 0) return null;
  const marge = Math.round(MARGE_MS / 10);
  const morceau = (a, b) => pcm.subarray(Math.max(0, a - marge) * TRAME * 2, Math.min(p.trames, b + 1 + marge) * TRAME * 2);
  if (n === 1) return [morceau(p.debut, p.fin)];
  const tries = [...p.silences].sort((a, b) => b.duree - a.duree);
  if (tries.length < n - 1) return null;
  const coupes = tries.slice(0, n - 1);
  const plusPetite = coupes[n - 2].duree;
  const suivante = tries[n - 1]?.duree ?? 0;
  // Coupures d'au moins 0,4 s, nettement plus longues que les pauses dans une phrase.
  if (plusPetite < 40 || (suivante >= 25 && plusPetite < suivante * 1.5)) return null;
  coupes.sort((a, b) => a.debut - b.debut);
  const bornes = [p.debut, ...coupes.flatMap((c) => [c.debut - 1, c.fin]), p.fin];
  const morceaux = [];
  const rythmes = [];
  for (let k = 0; k < n; k += 1) {
    const a = bornes[2 * k];
    const b = bornes[2 * k + 1];
    const duree = (b - a + 1) / 100;
    const car = nbCaracteres(textes[k]);
    // Entre 0,12 et 1 s par caractère (une syllabe), au moins 0,15 s.
    if (duree < Math.max(0.15, car * 0.12) || duree > car * 1.0 + 0.8) return null;
    morceaux.push(morceau(a, b));
    rythmes.push(duree / (car + 1));
  }
  // Débit régulier d'une ligne à l'autre : une coupure tombée sur une virgule
  // donne un morceau trop court et un autre trop long.
  if (n > 1 && Math.max(...rythmes) > 2.2 * Math.min(...rythmes)) return null;
  return morceaux;
}

// ---------------------------------------------------------------------------
// MP3 (ffmpeg)
// ---------------------------------------------------------------------------

let ffmpegPret = false;
function preparerFfmpeg() {
  if (ffmpegPret || process.env.VOIX_SANS_MP3 === "1") return;
  const verif = spawnSync("bash", ["-c", "command -v ffmpeg"], { encoding: "utf8" });
  if (verif.status !== 0) {
    console.log("Voix : installation de ffmpeg (encodage MP3)…");
    const inst = spawnSync(
      "bash",
      ["-c", "sudo apt-get -qq update && sudo DEBIAN_FRONTEND=noninteractive apt-get -qq install -y ffmpeg >/dev/null"],
      { encoding: "utf8" },
    );
    if (inst.status !== 0) throw new Error(`ffmpeg impossible à installer (${(inst.stderr || "").trim().split("\n").pop()})`);
  }
  ffmpegPret = true;
}

/** PCM → MP3 mono 40 kbit/s (ou WAV si VOIX_SANS_MP3=1, pour les essais hors ligne). */
export function encoder(pcm) {
  if (process.env.VOIX_SANS_MP3 === "1") {
    const entete = Buffer.alloc(44);
    entete.write("RIFF", 0, "latin1");
    entete.writeUInt32LE(36 + pcm.length, 4);
    entete.write("WAVEfmt ", 8, "latin1");
    entete.writeUInt32LE(16, 16);
    entete.writeUInt16LE(1, 20);
    entete.writeUInt16LE(1, 22);
    entete.writeUInt32LE(FREQ, 24);
    entete.writeUInt32LE(FREQ * 2, 28);
    entete.writeUInt16LE(2, 32);
    entete.writeUInt16LE(16, 34);
    entete.write("data", 36, "latin1");
    entete.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([entete, pcm]);
  }
  preparerFfmpeg();
  const r = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", String(FREQ), "-ac", "1", "-i", "pipe:0", "-codec:a", "libmp3lame", "-b:a", "40k", "-f", "mp3", "pipe:1"],
    { input: pcm, maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0 || !r.stdout?.length) throw new Error(`encodage MP3 impossible (${String(r.stderr || "").trim()})`);
  return r.stdout;
}

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

class ErreurQuota extends Error {
  constructor(parJour, message) {
    super(message);
    this.parJour = parJour;
  }
}

let styleRefuse = false;

async function demander(modele, texte, avecStyle) {
  const style = avecStyle && !styleRefuse;
  const corps = {
    contents: [{ role: "user", parts: [style ? { text: texte, speechMetadata: { style: STYLE_LOT } } : { text: texte }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { languageCode: LANGUE, voiceConfig: { prebuiltVoiceConfig: { voiceName: VOIX } } },
    },
  };
  const controle = new AbortController();
  const minuterie = setTimeout(() => controle.abort(), DELAI_REQUETE_MS);
  let reponse;
  try {
    reponse = await fetch(`${API}/models/${modele}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": CLE },
      body: JSON.stringify(corps),
      signal: controle.signal,
    });
  } finally {
    clearTimeout(minuterie);
  }
  const brut = await reponse.text();
  if (reponse.status === 429) {
    const parJour = /per.?day|PerDay|daily|RPD/i.test(brut);
    throw new ErreurQuota(parJour, `HTTP 429${parJour ? " (quota du jour)" : ""}`);
  }
  if (reponse.status === 400 && style && /speech_?metadata|style/i.test(brut)) {
    styleRefuse = true;
    return demander(modele, texte, false);
  }
  if (!reponse.ok) {
    const message = (() => {
      try {
        return JSON.parse(brut).error?.message;
      } catch {
        return "";
      }
    })();
    const erreur = new Error(`HTTP ${reponse.status}${message ? ` : ${String(message).slice(0, 160)}` : ""}`);
    erreur.statut = reponse.status;
    throw erreur;
  }
  const json = JSON.parse(brut);
  for (const partie of json.candidates?.[0]?.content?.parts ?? []) {
    if (partie.inlineData?.data) return versPcm(Buffer.from(partie.inlineData.data, "base64"));
  }
  throw new Error("réponse sans audio");
}

// ---------------------------------------------------------------------------
// Branche « voix » (clone partiel : les fichiers déjà là ne sont jamais téléchargés)
// ---------------------------------------------------------------------------

function lireEtat() {
  let parent = null;
  try {
    git(["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", BRANCHE]);
    parent = git(["rev-parse", "FETCH_HEAD"]).trim();
  } catch {
    parent = null; // branche pas encore créée
  }
  let index = null;
  if (parent) {
    try {
      index = JSON.parse(git(["show", `${parent}:index.json`]));
    } catch {
      index = null;
    }
  }
  if (!index || index.version !== 1 || index.voix !== VOIX) index = { version: 1, voix: VOIX, langue: LANGUE, pretes: {}, echecs: {}, pauses: {} };
  index.pretes ||= {};
  index.echecs ||= {};
  index.pauses ||= {};
  return { parent, index };
}

function publier(parent, index, fichiers, message) {
  const temp = join(ici, ".voix-tmp");
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(temp, { recursive: true });
  const env = { ...process.env, GIT_INDEX_FILE: join(temp, "index") };
  if (parent) git(["read-tree", parent], { env });
  else git(["read-tree", "--empty"], { env });
  const ajouter = (chemin, contenu) => {
    const f = join(temp, "f");
    writeFileSync(f, contenu);
    const sha = git(["hash-object", "-w", f]).trim();
    git(["update-index", "--add", "--cacheinfo", `100644,${sha},${chemin}`], { env });
  };
  for (const [chemin, contenu] of fichiers) ajouter(chemin, contenu);
  ajouter("index.json", `${JSON.stringify(index)}\n`);
  ajouter(
    "LISEZMOI.md",
    "# Voix du chinois du Cockpit\n\nPhrases du cours dites par la voix Gemini « Kore », une fois pour toutes (voix.mjs).\n" +
      "Fichier : kore/<sha256 du texte>.mp3. Branche écrite par le relais : ne pas modifier.\n",
  );
  const arbre = git(["write-tree"], { env }).trim();
  const commitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "relais-actualites",
    GIT_AUTHOR_EMAIL: "relais-actualites@users.noreply.github.com",
    GIT_COMMITTER_NAME: "relais-actualites",
    GIT_COMMITTER_EMAIL: "relais-actualites@users.noreply.github.com",
  };
  const commit = git(["commit-tree", arbre, ...(parent ? ["-p", parent] : []), "-m", message], { env: commitEnv }).trim();
  git(["push", "-q", "origin", `${commit}:refs/heads/${BRANCHE}`]);
  rmSync(temp, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Passage
// ---------------------------------------------------------------------------

function lirePhrases() {
  const brut = JSON.parse(readFileSync(join(ici, "voix-phrases.json"), "utf8"));
  const liste = Array.isArray(brut) ? brut : brut.phrases;
  const vues = new Set();
  const sortie = [];
  for (const t of liste) {
    const texte = String(t).trim();
    if (!texte || vues.has(texte)) continue;
    vues.add(texte);
    sortie.push({ texte, id: empreinte(texte) });
  }
  return sortie;
}

/** Prochain lot : phrases pas encore prêtes, dans l'ordre, de même « niveau d'échec ». */
function prochainLot(restantes, index) {
  const premiere = restantes[0];
  const niveau = Math.min(TAILLE_LOT.length - 1, index.echecs[premiere.id] || 0);
  const taille = TAILLE_LOT[niveau];
  const lot = [premiere];
  let car = premiere.texte.length;
  for (const p of restantes.slice(1)) {
    if (lot.length >= taille) break;
    if (Math.min(TAILLE_LOT.length - 1, index.echecs[p.id] || 0) !== niveau) continue;
    if (car + p.texte.length > MAX_CARACTERES_LOT) break;
    lot.push(p);
    car += p.texte.length;
  }
  return lot;
}

const ligneLot = (texte) => (/[。！？!?…]$/.test(texte) ? texte : `${texte}。`);

export async function passage() {
  const phrases = lirePhrases();
  const { parent, index } = lireEtat();
  const total = phrases.length;
  const pretesAvant = phrases.filter((p) => index.pretes[p.id]).length;
  const ignorees = phrases.filter((p) => !index.pretes[p.id] && (index.echecs[p.id] || 0) >= MAX_ECHECS);
  const restantes = phrases.filter((p) => !index.pretes[p.id] && (index.echecs[p.id] || 0) < MAX_ECHECS);
  const entete = `Voix du chinois : ${pretesAvant}/${total} phrases prêtes`;

  if (bilanSeul) return console.log(`${entete}${ignorees.length ? ` (${ignorees.length} impossibles)` : ""}.`);
  if (!CLE) return console.log(`${entete}. Pas de clé GEMINI_VOIX_CLE : rien d'autre à faire.`);
  if (restantes.length === 0) return console.log(`${entete} : tout est enregistré${ignorees.length ? ` (${ignorees.length} impossibles)` : ""}.`);

  const maintenant = Date.now();
  const disponibles = () => MODELES.filter((m) => !(index.pauses[m] && Date.parse(index.pauses[m]) > Date.now()));
  if (disponibles().length === 0) {
    const reprise = Math.min(...MODELES.map((m) => Date.parse(index.pauses[m])));
    return console.log(`${entete}. Quota du jour atteint : reprise vers ${heureParis(reprise)} (heure de Paris).`);
  }

  const debut = Date.now();
  const nouveaux = [];
  const stats = { requetes: 0, lots: 0, lotsRates: 0, seules: 0, erreurs: [], modeles: new Set() };
  let quotaMinute = 0;
  let suivante = 0;
  while (restantes.length && stats.requetes < MAX_REQUETES && Date.now() - debut < MAX_DUREE_MS) {
    const modeles = disponibles();
    if (!modeles.length) break;
    const modele = modeles[0];
    const lot = prochainLot(restantes, index);
    const texte = lot.map((p) => (lot.length > 1 ? ligneLot(p.texte) : p.texte)).join("\n");
    const pause = suivante - Date.now();
    if (pause > 0) await attendre(pause);
    suivante = Date.now() + ECART_MS;
    stats.requetes += 1;
    let pcm;
    try {
      pcm = await demander(modele, texte, lot.length > 1);
      quotaMinute = 0;
    } catch (erreur) {
      if (erreur instanceof ErreurQuota) {
        if (erreur.parJour || quotaMinute >= 1) {
          index.pauses[modele] = new Date(prochainMinuitPacifique(maintenant)).toISOString();
          stats.erreurs.push(`${modele} : quota du jour`);
        } else {
          quotaMinute += 1;
          suivante = Date.now() + 65_000;
        }
        continue;
      }
      stats.erreurs.push(`${modele} : ${erreur.message}`);
      if (erreur.statut === 403 || erreur.statut === 401) break; // clé refusée : inutile d'insister
      for (const p of lot) index.echecs[p.id] = (index.echecs[p.id] || 0) + 1;
      restantes.splice(0, restantes.length, ...restantes.filter((p) => (index.echecs[p.id] || 0) < MAX_ECHECS));
      continue;
    }
    stats.modeles.add(modele);
    const morceaux = decouper(pcm, lot.map((p) => p.texte));
    if (!morceaux) {
      stats.lotsRates += 1;
      for (const p of lot) index.echecs[p.id] = (index.echecs[p.id] || 0) + 1;
      restantes.splice(0, restantes.length, ...restantes.filter((p) => (index.echecs[p.id] || 0) < MAX_ECHECS));
      continue;
    }
    if (lot.length > 1) stats.lots += 1;
    else stats.seules += 1;
    lot.forEach((p, k) => {
      const mp3 = encoder(morceaux[k]);
      nouveaux.push([`${DOSSIER}/${p.id}.mp3`, mp3]);
      index.pretes[p.id] = mp3.length;
      delete index.echecs[p.id];
    });
    const faits = new Set(lot.map((p) => p.id));
    restantes.splice(0, restantes.length, ...restantes.filter((p) => !faits.has(p.id)));
  }

  const pretes = phrases.filter((p) => index.pretes[p.id]).length;
  index.mis_a_jour = new Date().toISOString();
  index.total = total;
  const changement = nouveaux.length > 0 || stats.erreurs.length > 0;
  if (changement) publier(parent, index, nouveaux, `Voix : ${pretes}/${total} phrases`);

  const details = [
    `${stats.requetes} demandes`,
    stats.lots ? `${stats.lots} lots recoupés` : "",
    stats.lotsRates ? `${stats.lotsRates} lots mal recoupés (repartent plus petits)` : "",
    stats.seules ? `${stats.seules} phrases seules` : "",
    stats.modeles.size ? [...stats.modeles].join(", ") : "",
    styleRefuse ? "style de diction refusé" : "",
  ].filter(Boolean);
  let ligne = `Voix du chinois : ${pretes}/${total} phrases prêtes (+${nouveaux.length} cette fois ; ${details.join(", ")}).`;
  if (stats.erreurs.length) ligne += ` Erreurs : ${[...new Set(stats.erreurs)].slice(0, 3).join(" ; ")}.`;
  if (disponibles().length === 0) {
    const reprise = Math.min(...MODELES.map((m) => Date.parse(index.pauses[m])));
    ligne += ` Quota du jour atteint : reprise vers ${heureParis(reprise)} (heure de Paris).`;
  }
  console.log(ligne);
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  passage().catch((erreur) => {
    console.log(`Voix du chinois : passage interrompu (${erreur.message}).`);
    process.exitCode = 0;
  });
}
