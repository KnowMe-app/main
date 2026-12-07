#!/usr/bin/env bash
# Чекає CI і Codex-рев'ю на поточному head PR, або деплой після мерджу,
# і друкує лише стислий підсумок. Навіщо: щоб агент не писав щоразу власний
# цикл опитування (це коштувало токенів і давало помилкові/порожні результати).
#
#   scripts/pr-wait.sh pr <number> [minutes]      CI + Codex на head PR
#   scripts/pr-wait.sh deploy <sha> [minutes]     workflow-и main для коміту
#
# Codex сам не переглядає нові коміти після першого рев'ю: якщо стан не
# з'явився для поточного head, скрипт пише codex=not-reviewed і не чекає далі
# CI. Запускати у фоні (run_in_background), а не опитувати вручну.
set -euo pipefail
REPO="${PR_WAIT_REPO:-KnowMe-app/main}"
mode="${1:-}"; target="${2:-}"; minutes="${3:-30}"
[ -n "$mode" ] && [ -n "$target" ] || { sed -n 5,7p "$0"; exit 2; }
deadline=$(( $(date +%s) + minutes * 60 ))

codex_state() { # $1 = head sha → completed:<unresolved>|pending|none
  gh api "repos/$REPO/issues/$target/comments?per_page=100" \
    --jq '[.[]|select(.body|contains("codex-review-state:v1"))|.body]|last // ""' \
  | { grep -o 'codex-review-state:v1 {.*}' || true; } | sed 's/^codex-review-state:v1 //' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      if(!s.trim()){console.log("none");return}
      const c=JSON.parse(s).code_review||{};
      if(c.commit_sha!==process.argv[1]){console.log("none");return}
      console.log(c.status==="completed"?`completed:${c.has_unresolved_findings}`:"pending")})' "$1"
}

if [ "$mode" = pr ]; then
  ci=""; codex=none
  while :; do
    head=$(gh api "repos/$REPO/pulls/$target" --jq .head.sha)
    ci=$(gh api "repos/$REPO/commits/$head/check-runs" \
      --jq '[.check_runs[]|.name+"="+(if .status=="completed" then .conclusion else .status end)]|join(" ")')
    codex=$(codex_state "$head")
    ci_done=true; case "$ci" in ""|*=queued*|*=in_progress*) ci_done=false;; esac
    if $ci_done && [ "${codex%%:*}" = completed ]; then break; fi
    if $ci_done && [ "$codex" = none ] && [ "$(date +%s)" -gt $(( deadline - minutes * 60 + 600 )) ]; then
      codex=not-reviewed; break
    fi
    [ "$(date +%s)" -lt "$deadline" ] || { echo "TIMEOUT"; break; }
    sleep 30
  done
  echo "head=${head:0:7} ci: ${ci:-none} codex=$codex"
  gh api "repos/$REPO/pulls/$target/ccr/review_threads" \
    --jq '"unresolved threads: \([.[]|select(.resolved|not)]|length)"'
  gh api "repos/$REPO/pulls/$target/comments?per_page=100" \
    --jq '.[]|select(.in_reply_to_id==null and (.body|contains("codex-code-review-finding")))|"[\(.id)] \(.path):\(.line // "-") \(.body|gsub("<[^>]*>|!\\[[^]]*]\\([^)]*\\)|\\*\\*";"")|gsub("\\s+";" ")|.[0:600])"' \
    | while read -r line; do id=${line#[}; id=${id%%]*}
        gh api "repos/$REPO/pulls/$target/ccr/review_threads" --jq ".[]|select(.comment_ids[0]==$id and (.resolved|not))|1" | grep -q 1 && echo "$line" || true; done
elif [ "$mode" = deploy ]; then
  sha=$(gh api "repos/$REPO/commits/$target" --jq .sha)
  while :; do
    runs=$(gh api "repos/$REPO/actions/runs?head_sha=$sha&per_page=100" \
      --jq "[.workflow_runs[]|.name+\"=\"+(if .status==\"completed\" then .conclusion else .status end)]|join(\" \")")
    case "$runs" in ""|*=queued*|*=in_progress*|*=waiting*|*=pending*) ;; *) break;; esac
    [ "$(date +%s)" -lt "$deadline" ] || { echo "TIMEOUT"; break; }
    sleep 30
  done
  echo "${runs:-no runs}"
else
  sed -n 5,7p "$0"; exit 2
fi
