#!/usr/bin/env bash
# Flow paths and dome growth end to end, against the running demo (scripts/local/demo.sh up), through the console's
# proxy with real sign-ins:
#   - who may do what: a viewer reads, an analyst writes, only a reviewer approves;
#   - a pyroclastic flow is computed over the sample terrain; it enters valleys and keeps its inputs;
#   - a lahar starts in a river of the lahar service and stays in it;
#   - three made-up dome surveys give a known volume and growth, and one is taken out of use;
#   - refusals: a wrong file, a stale version.
# Everything it creates is removed or archived, and the sample's outline is put back. It needs about a minute and the
# science Python (make sci-python).
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=${CONSOLE_URL:-http://localhost:5173}
API="$BASE/api/terrain/v1"
PY=${SCI_PYTHON:-.state/sci/bin/python}
VOLCANO=volcano1
W=$(mktemp -d /tmp/kalterrain.XXXX)
SCENARIOS=() SURVEYS=() PASSED=0

fail() { echo "FAIL: $*" >&2; [[ -s $W/body ]] && { echo "--- last body:" >&2; head -c 2000 "$W/body" >&2; echo >&2; }; exit 1; }
pass() { echo "PASS: $*"; PASSED=$((PASSED + 1)); }
json() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2], {"d": d}))' "$W/body" "$1"; }
call() { # call <token> <method> <path> [body]
  local args=(-s -o "$W/body" -w '%{http_code}' -X "$2" -H "Authorization: Bearer $1")
  [[ -n ${4:-} ]] && args+=(-H 'Content-Type: application/json' --data "$4")
  CODE=$(curl "${args[@]}" "$API$3")
}
expect() { [[ $CODE == "$1" ]] || fail "$2: got $CODE, want $1"; }
session() {
  scripts/local/mfa-signin.py "$BASE/api/iam" -d "{\"email\":\"$1\",\"password\":\"$2\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])' || fail "sign-in of $1"
}
settings() { # settings <python that changes s, with the folder w>
  call "$REVIEWER" GET "/volcanoes/$VOLCANO"; expect 200 "the volcano"
  call "$REVIEWER" PUT "/volcanoes/$VOLCANO/settings" "$(python3 - "$W" "$1" <<'PY'
import json, pathlib, sys
w = pathlib.Path(sys.argv[1])
d = json.loads((w / "body").read_text())
s = d["settings"]
exec(sys.argv[2])
print(json.dumps({"version": d["settings_version"], "settings": s}))
PY
)"
  expect 200 "the settings"
}
cleanup() {
  set +e
  [[ -s $W/before.json ]] && settings 's["dome"] = json.loads((w / "before.json").read_text())'
  for s in ${SURVEYS[@]+"${SURVEYS[@]}"}; do call "$REVIEWER" DELETE "/surveys/$s"; done
  for s in ${SCENARIOS[@]+"${SCENARIOS[@]}"}; do call "$ANALYST" DELETE "/scenarios/$s"; done
  rm -rf "$W"
}
trap cleanup EXIT
computed() { # computed <scenario> -> its run's id in $RUN, once it ended well
  local status=""
  for _ in $(seq 120); do
    call "$VIEWER" GET "/scenarios?volcano=$VOLCANO"; expect 200 "the scenarios"
    status=$(json "next(s['run']['status'] for s in d['scenarios'] if s['id'] == '$1')")
    [[ $status == done || $status == failed ]] && break
    sleep 0.5
  done
  [[ $status == done ]] || fail "the run of $1 ended as $status"
  RUN=$(json "next(s['run']['id'] for s in d['scenarios'] if s['id'] == '$1')")
}
upload() { # upload <file> <title> <time>
  CODE=$(curl -s -o "$W/body" -w '%{http_code}' -X POST -H "Authorization: Bearer $ANALYST" -H 'Content-Type: image/tiff' --data-binary "@$1" \
    "$API/surveys?volcano=$VOLCANO&kind=dome&title=$2&surveyed_at=$3&method=drone&accuracy_m=0.1")
}
compared() { # waits until no comparison is pending; the growth is in $W/body
  for _ in $(seq 120); do call "$VIEWER" GET "/volcanoes/$VOLCANO/growth"; expect 200 "the growth"; [[ $(json 'd["pending"]') == 0 ]] && return; sleep 0.5; done
  fail "the comparisons never end"
}

[[ $(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/terrain/readyz") == 200 ]] || fail "the terrain service is not ready behind the console"
REVIEWER=$(session reviewer@kaldera.local dev-reviewer-password-123)
ANALYST=$(session analyst@kaldera.local dev-analyst-password-123)
VIEWER=$(session viewer@kaldera.local dev-viewer-password-123)
pass "the service is ready; reviewer, analyst and viewer signed in"

# --- Flow paths
BODY="{\"volcano\":\"$VOLCANO\",\"title\":\"E2E dome collapse\",\"reason\":\"end to end test\",\"flow\":{\"kind\":\"pyroclastic\",\"volume_m3\":[1000000,3000000],\"start\":{\"type\":\"sector\",\"azimuth_deg\":200,\"spread_deg\":25,\"distance_m\":500},\"surge\":[0.3,0.45]}}"
call "$VIEWER" POST /scenarios "$BODY"; expect 403 "a viewer writes a scenario"
call "$ANALYST" POST /scenarios "$BODY"; expect 201 "an analyst writes a scenario"
ONE=$(json 'd["id"]'); V=$(json 'd["version"]'); SCENARIOS+=("$ONE")
computed "$ONE"
call "$VIEWER" GET "/runs/$RUN"; expect 200 "the run"
[[ $(json 'd["summary"]["runout_m"][1] > 1000 and max(r["chance"] for r in d["summary"]["rivers"]) > 0 and d["result"]["surge"] is not None') == True ]] || fail "the flow goes down a valley and has an ash cloud"
pass "a pyroclastic flow travels $(json 'round(d["summary"]["runout_m"][1])') m and enters $(json 'sum(r["chance"] > 0 for r in d["summary"]["rivers"])') valleys"
call "$VIEWER" GET "/runs/$RUN/inputs"; expect 200 "its inputs"
call "$ANALYST" POST "/scenarios/$ONE/approve" "{\"version\":$V}"; expect 403 "an analyst approves"
call "$REVIEWER" POST "/scenarios/$ONE/approve" "{\"version\":$((V + 7))}"; expect 409 "approving another version"
call "$REVIEWER" POST "/scenarios/$ONE/approve" "{\"version\":$V}"; expect 200 "a reviewer approves"
[[ $(json 'd["state"]') == approved ]] || fail "it is approved"
pass "only a reviewer approves, and only the version they saw"

RIVER=$(curl -sf -H "Authorization: Bearer $VIEWER" "$BASE/api/lahar/v1/rivers?volcano=$VOLCANO" | python3 -c 'import json,sys; print(json.load(sys.stdin)["rivers"][0]["id"])')
call "$ANALYST" POST /scenarios "{\"volcano\":\"$VOLCANO\",\"title\":\"E2E lahar\",\"reason\":\"end to end test\",\"flow\":{\"kind\":\"lahar\",\"volume_m3\":[200000,400000],\"start\":{\"type\":\"river\",\"river\":\"$RIVER\",\"distance_km\":2},\"surge\":null}}"; expect 201 "a lahar"
TWO=$(json 'd["id"]'); SCENARIOS+=("$TWO")
computed "$TWO"
call "$VIEWER" GET "/runs/$RUN"; expect 200 "the lahar's run"
[[ $(json "next(r['chance'] for r in d['summary']['rivers'] if r['id'] == '$RIVER') > 50") == True ]] || fail "the lahar stays in its river"
pass "a lahar that starts in a river stays in it"

# --- Dome growth
call "$VIEWER" GET "/volcanoes/$VOLCANO"; expect 200 "the volcano"
LAT=$(json 'd["lat"]') LON=$(json 'd["lon"]')
json '__import__("json").dumps(d["settings"]["dome"])' >"$W/before.json"
PYTHONPATH=services/terrain:platform/sdk/python "$PY" scripts/e2e/terrain_surveys.py "$W" "$LAT" "$LON" || fail "the surveys could not be written"
for i in 1 2 3; do
  upload "$W/dome$i.tif" "E2E%20flight%20$i" "1991-01-${i}1T02:00:00Z"; expect 201 "survey $i"
  SURVEYS+=("$(json 'd["id"]')")
done
FIRST=${SURVEYS[0]} SECOND=${SURVEYS[1]} THIRD=${SURVEYS[2]}
settings "s['dome'] |= {'outline': json.loads((w / 'ring.json').read_text()), 'reference': '$FIRST'}"
compared
point() { json "(lambda p: $1)(next(p for p in d['surveys'] if p['survey'] == '$THIRD'))"; }
WANT=$(cat "$W/volume")
[[ $(point "abs(p['since_reference']['volume_m3'] - $WANT) < 0.03 * $WANT") == True ]] || fail "the volume is $(point "p['since_reference']['volume_m3']") m3, want about $WANT"
[[ $(point "p['before'] == '$SECOND' and p['rate']['m3_per_day'] > 0") == True ]] || fail "the dome grows since the survey before"
pass "a dome that grew by $WANT m3 measures $(point "round(p['since_reference']['volume_m3'])") ± $(point "round(p['since_reference']['plus_minus_m3'])") m3"
call "$VIEWER" GET "/surveys/$THIRD/map?against=$FIRST"; expect 200 "the change map"
call "$VIEWER" GET "/surveys/$THIRD/profile?from=$(python3 -c "print($LON - 0.001)"),$LAT&to=$(python3 -c "print($LON + 0.001)"),$LAT&against=$FIRST"; expect 200 "the cut"
call "$ANALYST" PATCH "/surveys/$SECOND" '{"excluded":"end to end test"}'; expect 200 "a survey out of use"
compared
[[ $(json "any(p['survey'] == '$SECOND' for p in d['surveys'])") == False && $(point "p['before']") == "$FIRST" ]] || fail "a survey out of use is skipped"
pass "a survey taken out of use is left out"

echo "not a map" >"$W/bad.tif"
upload "$W/bad.tif" "E2E%20bad" "1991-02-01T02:00:00Z"; expect 400 "a file that is no GeoTIFF"
call "$ANALYST" DELETE "/surveys/$SECOND"; expect 403 "an analyst deletes a survey"
pass "a wrong file is refused, and only a reviewer deletes"

echo "terrain end to end: $PASSED checks passed"
