#!/usr/bin/env bash
# Relance automatique du relais des actualités : une lecture toutes les 30 minutes.
#
# GitHub saute la plupart des lectures programmées (« schedule ») des petits
# dépôts : fin novembre 2026, une lecture toutes les 5 à 10 heures au lieu de
# toutes les 30 minutes. Chaque lecture prévoit donc elle-même la suivante : le
# job « Relance dans 30 min » attend grâce à la minuterie de l'environnement
# « pause-30-min » (réglée par actualites.sh ; l'attente n'occupe aucune machine
# et ne compte pas dans les minutes GitHub), puis lance une nouvelle lecture
# (workflow_dispatch, permis avec le jeton du workflow). La lecture programmée
# reste en filet de sécurité : elle relance la chaîne si elle s'est arrêtée.
#
#   bash relance.sh etat    début de lecture : lire ? prévoir la lecture suivante ?
#   bash relance.sh suite   après la pause : lance la lecture suivante
#
# Lit : GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REF_NAME,
# GITHUB_OUTPUT, EVENEMENT (github.event_name), PRECEDENTE (inputs.precedente :
# lecture qui a lancé celle-ci) et, pour « suite », FIN (fin de la lecture, en
# secondes depuis 1970).
set -uo pipefail

WORKFLOW="actualites.yml"
JOB_RELANCE="Relance dans 30 min"
# En dessous de 25 minutes, la minuterie n'a pas joué (environnement absent ou
# sans minuterie) : pas de relance, sinon les lectures s'enchaîneraient sans pause.
PAUSE_MINIMALE_S=$((25 * 60))
# Disjoncteur : au-delà de 15 lectures en 3 heures (6 attendues), plus de relance.
MAX_LECTURES_3H=15
# Identifiant numérique, ou rien (lecture lancée à la main, par GitHub ou par un envoi).
[[ "${PRECEDENTE:-}" =~ ^[0-9]+$ ]] || PRECEDENTE=""

# Une autre lecture attend-elle déjà de lancer la suivante ?
# 0 : oui ; 1 : non ; 2 : état illisible (API GitHub).
# La lecture qui a lancé celle-ci (PRECEDENTE) est ignorée : elle se termine.
relance_en_attente() {
  local ids id n
  ids=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW/runs?per_page=30" \
    --jq ".workflow_runs[] | select(.status != \"completed\" and .id != $GITHUB_RUN_ID and .id != ${PRECEDENTE:-0}) | .id") || return 2
  for id in $ids; do
    n=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/jobs" \
      --jq "[.jobs[] | select(.name == \"$JOB_RELANCE\" and .status != \"completed\")] | length") || return 2
    [ "${n:-0}" -gt 0 ] && return 0
  done
  return 1
}

etat() {
  local attente lire=oui relancer=non code
  relance_en_attente
  code=$?
  case "$code" in
    0) attente=oui ;;
    1) attente=non ;;
    *) attente=inconnue ;;
  esac
  # Lecture programmée pendant que la chaîne tourne : inutile.
  if [ "${EVENEMENT:-}" = schedule ] && [ "$attente" = oui ]; then lire=non; fi
  # Une seule relance à la fois. État illisible : seule une lecture déjà relancée
  # continue la chaîne (sinon chaque lecture en créerait une de plus).
  if [ "$attente" = non ]; then
    relancer=oui
  elif [ "$attente" = inconnue ] && [ -n "${PRECEDENTE:-}" ]; then
    relancer=oui
  fi
  {
    echo "lire=$lire"
    echo "relancer=$relancer"
  } >>"$GITHUB_OUTPUT"
  case "$attente" in
    oui) echo "Une relance automatique attend déjà : pas de deuxième relance." ;;
    non) echo "Aucune relance en attente : cette lecture prévoit la suivante dans 30 minutes." ;;
    *) echo "::warning::État des lectures illisible (API GitHub) : relance $([ "$relancer" = oui ] && echo maintenue || echo non prévue)." ;;
  esac
  if [ "$lire" = non ]; then echo "Lecture programmée sautée : la relance automatique s'en charge."; fi
  return 0
}

suite() {
  local maintenant ecart depuis n essai
  maintenant=$(date +%s)
  if ! [[ "${FIN:-}" =~ ^[0-9]+$ ]]; then
    echo "::warning::Fin de la lecture inconnue : pas de relance (la lecture programmée prendra le relais)."
    return 0
  fi
  ecart=$((maintenant - FIN))
  if [ "$ecart" -lt "$PAUSE_MINIMALE_S" ]; then
    echo "::warning::Pause de $((ecart / 60)) min seulement : l'environnement « pause-30-min » n'a pas sa minuterie de 30 minutes. Relance arrêtée ; relance « bash actualites.sh » pour la régler."
    return 0
  fi
  depuis=$(date -u -d "@$((maintenant - 3 * 3600))" +%Y-%m-%dT%H:%M:%SZ)
  n=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW/runs?per_page=30" \
    --jq "[.workflow_runs[] | select(.created_at >= \"$depuis\")] | length") || n=0
  if [ "${n:-0}" -gt "$MAX_LECTURES_3H" ]; then
    echo "::warning::$n lectures en 3 heures : relance suspendue (la lecture programmée prendra le relais)."
    return 0
  fi
  for essai in 1 2 3; do
    if gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW/dispatches" \
      -f "ref=$GITHUB_REF_NAME" -f "inputs[precedente]=$GITHUB_RUN_ID" >/dev/null; then
      echo "Lecture suivante lancée."
      return 0
    fi
    [ "$essai" -lt 3 ] && sleep 10
  done
  echo "::error::Impossible de lancer la lecture suivante : la lecture programmée prendra le relais."
  return 1
}

case "${1:-}" in
  etat) etat ;;
  suite) suite ;;
  *)
    echo "Usage : bash relance.sh etat|suite" >&2
    exit 2
    ;;
esac
