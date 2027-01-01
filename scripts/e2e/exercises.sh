#!/usr/bin/env bash
# An eruption exercise end to end, against the demo running as a copy for exercises (scripts/local/demo.sh exercise),
# through the console's proxy with real sign-ins:
#   - the copy says it is one, and its stations receive made-up signals;
#   - a viewer cannot read a scenario, and during the exercise sees only its messages;
#   - an explosion reaches the waveform archive, the detector's catalogue and an alarm; gas and an observation arrive;
#   - taking the alarm, declaring the eruption, an aviation notice and a broadcast are timed by themselves, and the
#     notice is marked as an exercise;
#   - the report keeps the leader's judgement and the debrief, and everyone can read it afterwards.
# It removes what the exercise made, except the signals, the catalogue's event and the sent notice. About six minutes:
# the explosion has to fade before the detector reports it.
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=${CONSOLE_URL:-http://localhost:5173}
VOLCANO=${E2E_VOLCANO:-volcano1}
STATION=${E2E_STATION:-ST01}
X="$BASE/api/exercises/v1" EV="$BASE/api/events/v1" AL="$BASE/api/alarms/v1" AV="$BASE/api/aviation/v1" BC="$BASE/api/broadcast/v1"
W=$(mktemp -d /tmp/kalexercise.XXXX)
N=$RANDOM PASSED=0 SCENARIO="" EXERCISE="" RULE="" ERUPTION="" CONTACT="" BROADCAST="" NOTICE="" AVIATION="" ADMIN=""

fail() { echo "FAIL: $*" >&2; [[ -s $W/body ]] && { echo "--- last body:" >&2; head -c 3000 "$W/body" >&2; echo >&2; }; exit 1; }
pass() { echo "PASS: $*"; PASSED=$((PASSED + 1)); }
json() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2], {"d": d}))' "$W/body" "$1"; }
call() { # call <token> <method> <url> [body] [header]
  local args=(-s -o "$W/body" -w '%{http_code}' -X "$2" -H "Authorization: Bearer $1")
  [[ -n ${4:-} ]] && args+=(-H 'Content-Type: application/json' --data "$4")
  [[ -n ${5:-} ]] && args+=(-H "$5")
  CODE=$(curl "${args[@]}" "$3")
}
expect() { [[ $CODE == "$1" ]] || fail "$2: got $CODE, want $1"; }
session() {
  scripts/local/mfa-signin.py "$BASE/api/iam" -d "{\"email\":\"$1\",\"password\":\"$2\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])' || fail "sign-in of $1"
}
criteria() { # criteria add|remove: the alarm rule of this test, beside the volcano's own
  call "$ADMIN" GET "$AL/criteria/$VOLCANO"
  [[ $CODE == 200 || $CODE == 404 ]] || return 1
  python3 - "$W/body" "$1" "$RULE" "$STATION" >"$W/criteria" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
rules = [r for r in (d.get("doc") or {}).get("rules", []) if r["id"] != sys.argv[3]]
if sys.argv[2] == "add":
    rules.append({"id": sys.argv[3], "display_name": "Exercise e2e", "enabled": True, "severity": "high", "match": "all", "hold_h": 0, "conditions": [
        {"input": {"kind": "rsam", "station": "XX." + sys.argv[4]}, "measure": "last", "window_h": 0.25, "op": ">", "value": 5000}]})
print(json.dumps({"version": d.get("version", 0), "doc": {"rules": rules} if rules else None, "note": "end to end test"}))
PY
  call "$ADMIN" PUT "$AL/criteria/$VOLCANO" "$(cat "$W/criteria")"
}
cleanup() {
  set +e
  if [[ -n $ADMIN ]]; then
    [[ -n $EXERCISE ]] && { call "$ADMIN" POST "$X/runs/$EXERCISE/stop"; call "$ADMIN" DELETE "$X/runs/$EXERCISE"; }
    [[ -n $SCENARIO ]] && call "$ADMIN" DELETE "$X/scenarios/$SCENARIO"
    [[ -n $RULE ]] && criteria remove
    if [[ -n $ERUPTION ]]; then
      call "$ADMIN" POST "$EV/eruptions/$ERUPTION/withdraw" '{"reason":"end to end test"}' 'If-Match: "1"'
    fi
    [[ -n $AVIATION ]] && call "$ADMIN" PUT "$AV/settings" "$(python3 -c 'import json,sys; s=json.loads(sys.argv[1]); [s.pop(k,None) for k in ("updated_at","updated_by")]; print(json.dumps(s))' "$AVIATION")"
    [[ -n $NOTICE ]] && call "$ADMIN" DELETE "$AV/notices/$NOTICE"
    [[ -n $BROADCAST ]] && call "$ADMIN" DELETE "$BC/broadcasts/$BROADCAST"
    [[ -n $CONTACT ]] && call "$ADMIN" DELETE "$BC/contacts/$CONTACT"
  fi
  rm -rf "$W"
}
trap cleanup EXIT
run() { call "$ADMIN" GET "$X/runs/$EXERCISE"; expect 200 "read the exercise"; }
step() { json "next(s for s in d['steps'] if s['id']=='$1')['$2']"; }
decision() { json "next(s for s in d['expectations'] if s['id']=='$1')['$2']"; }
wait_for() { # wait_for <seconds> <what> <python expression on the exercise>
  local end=$((SECONDS + $1))
  while run; [[ $(json "bool($3)") != True ]]; do ((SECONDS < end)) || fail "$2 did not come within $1 s"; sleep 3; done
}

# --- The copy
curl -sf "$BASE/api/iam/v1/settings/public" >"$W/body" || fail "the console does not answer"
[[ $(json 'd["exercise"]') == True ]] || fail "not a copy for exercises; start it with scripts/local/demo.sh exercise"
ADMIN=$(session admin@kaldera.local dev-admin-password-123)
ANALYST=$(session analyst@kaldera.local dev-analyst-password-123)
VIEWER=$(session viewer@kaldera.local dev-viewer-password-123)
call "$ADMIN" GET "$X/status"; expect 200 "status"
[[ $(json 'd["running"]') == None ]] || fail "an exercise is running; end it first"
[[ $(json 'd["feed"]["streams"] > 0 and d["feed"]["error"] == ""') == True ]] || fail "no station receives signals"
[[ $(json 'all(s["configured"] and not s["error"] for s in d["sources"])') == True ]] || fail "a service does not answer"
pass "the copy says it is for exercises, $(json 'd["feed"]["streams"]') channels receive signals and every service answers"

# --- The scenario
call "$VIEWER" GET "$X/scenarios"; expect 403 "a viewer reads the scenarios"
call "$ANALYST" POST "$X/runs" "{\"title\":\"no\",\"scenario_id\":\"sudden-explosion-en\",\"volcano\":\"$VOLCANO\"}"; expect 403 "an analyst starts an exercise"
call "$ADMIN" GET "$X/scenarios"; expect 200 "scenarios"
[[ $(json 'sum(s["built_in"] for s in d["scenarios"])') == 6 ]] || fail "the built-in scenarios"
call "$ADMIN" POST "$X/scenarios" '{"language":"en","title":"E2E '"$N"'","description":"","duration_min":20,"replay_from":null,
  "steps":[{"id":"gas","at_min":0,"kind":"gas","title":"More gas","duration_min":5,"so2_t_d":900},
    {"id":"explosion","at_min":1,"kind":"explosion","title":"Explosion","size":15},
    {"id":"cloud","at_min":15,"kind":"observation","title":"The cloud is seen","from":"Observer","text":"Grey cloud '"$N"'","height_m":1500,"drift":"W","colour":"grey"},
    {"id":"call","at_min":16,"kind":"message","title":"A call","from":"Guide","text":"Is the path safe? '"$N"'"}],
  "expectations":[{"id":"ack","title":"Take the alarm","action":"acknowledge","after_step":"explosion","within_min":10},
    {"id":"eruption","title":"Declare it","action":"eruption","after_step":"explosion","within_min":10},
    {"id":"aviation","title":"Warn aviation","action":"aviation","after_step":"explosion","within_min":10,"colour":"orange"},
    {"id":"public","title":"Warn people","action":"broadcast","after_step":"explosion","within_min":10},
    {"id":"answer","title":"Answer the guide","action":"manual","after_step":"call","within_min":5}]}'
expect 201 "save a scenario"; SCENARIO=$(json 'd["id"]')
pass "scenarios are only for those who lead (403 for others); a new one is saved"

# --- Running
# An explosion of an earlier run may still be in the last minutes: then the rule fires at once, and is made again later.
for try in 1 2 3 4 5 6 7 8; do
  RULE="e2e-exercise-$N-$try"; criteria add; expect 200 "the test's alarm rule"
  sleep 15
  call "$ADMIN" GET "$AL/alarms?source=criteria"; expect 200 "alarms"
  [[ $(json 'any(a["active"] and "Exercise e2e" in a["title"] for a in d["alarms"])') == True ]] || break
  ((try < 8)) || fail "the stations do not become quiet"
  criteria remove; expect 200 "remove the test's rule"; sleep 20
done
call "$ADMIN" POST "$X/runs" "{\"title\":\"Exercise $N\",\"scenario_id\":\"$SCENARIO\",\"volcano\":\"$VOLCANO\"}"; expect 201 "start"
EXERCISE=$(json 'd["id"]')
call "$ADMIN" POST "$X/runs" "{\"title\":\"Second\",\"scenario_id\":\"$SCENARIO\",\"volcano\":\"$VOLCANO\"}"; expect 409 "a second exercise"
for s in cloud call; do call "$ADMIN" POST "$X/runs/$EXERCISE/steps/$s" '{"action":"start"}'; expect 200 "begin $s now"; done
wait_for 30 "the message" 'd["messages"]'
call "$VIEWER" GET "$X/runs/$EXERCISE"; expect 200 "a viewer opens the exercise"
[[ $(json 'd["scenario"] is None and not d["steps"] and not d["expectations"] and "'"$N"'" in d["messages"][0]["text"]') == True ]] || fail "what a viewer sees"
call "$VIEWER" POST "$X/runs/$EXERCISE/notes" '{"text":"no"}'; expect 403 "a viewer writes a note"
call "$ANALYST" POST "$X/runs/$EXERCISE/notes" '{"text":"We heard it first by phone"}'
[[ $CODE == 200 || $CODE == 201 ]] || fail "an analyst's note: $CODE"
pass "one exercise at a time (409); steps begin early; a viewer sees the message and not the plan"
wait_for 60 "the observation" 'next(s for s in d["steps"] if s["id"]=="cloud")["status"]=="done"'
call "$VIEWER" GET "$BASE/api/obslog/v1/entries?volcano=$VOLCANO"; expect 200 "the observation log"
[[ $(json "'Grey cloud $N' in str(d)") == True ]] || fail "the observation is not in the log"
pass "the observer's report is in the observation log"

# --- What the platform makes of it
wait_for 120 "the explosion" 'next(s for s in d["steps"] if s["id"]=="explosion")["status"]=="done"'
AT=$(step explosion at)
wait_for 240 "the alarm" 'next(s for s in d["steps"] if s["id"]=="explosion")["detected_at"]'
ALARM=$(step explosion alarm_id)
[[ -n $ALARM ]] || fail "the alarm has no id"
pass "the explosion raised an alarm after $(python3 -c 'import sys,datetime as t; a,b=[t.datetime.fromisoformat(x.replace("Z","+00:00")) for x in sys.argv[1:]]; print(round((b-a).total_seconds()))' "$AT" "$(step explosion detected_at)") s"

# --- The team
call "$ANALYST" POST "$AL/alarms/$ALARM/acknowledge" '{}'; expect 200 "take the alarm"
call "$ANALYST" POST "$EV/eruptions" "{\"volcano\":\"$VOLCANO\",\"began_at\":\"$AT\",\"note\":\"e2e $N\"}"; expect 201 "declare the eruption"
ERUPTION=$(json 'd["id"]')
# The demo's sample notice waits for approval, and only one may: the test sends its own without the two-person rule.
call "$ADMIN" GET "$AV/settings"; expect 200 "aviation settings"; AVIATION=$(cat "$W/body")
call "$ADMIN" PUT "$AV/settings" "$(python3 -c 'import json,sys; s=json.loads(sys.argv[1]); s["two_person_rule"]=False; [s.pop(k,None) for k in ("updated_at","updated_by")]; print(json.dumps(s))' "$AVIATION")"; expect 200 "turn the two-person rule off"
call "$ANALYST" POST "$AV/notices" "{\"volcano\":\"$VOLCANO\",\"volcano_name\":\"E2E\",\"volcano_number\":\"\",\"lat\":-7.5,\"lon\":100.4,\"area\":\"TESTLAND\",\"source_elev_m\":2900,\"current_code\":\"red\",\"activity\":\"eruption_ongoing\",\"eruption\":true,\"onset_kind\":\"unknown\",\"duration_kind\":\"ongoing_cons\",\"cloud_kind\":\"none\",\"remarks\":\"E2E $N\"}"
expect 201 "draft a notice"; NOTICE=$(json 'd["id"]')
call "$ADMIN" POST "$AV/notices/$NOTICE/send"; expect 200 "send the notice"
[[ $(json 'd["status"] == "sent" and "STATUS: EXER" in d["text"]') == True ]] || fail "the notice is not marked as an exercise"
call "$ADMIN" POST "$BC/contacts" "{\"display_name\":\"e2e $N\",\"emails\":[{\"label\":\"work\",\"address\":\"e2e-$N@example.org\"}],\"consent\":{\"email\":{\"status\":\"opted_in\"}}}"; expect 201 "a contact"
CONTACT=$(json 'd["id"]')
call "$ADMIN" POST "$BC/broadcasts" "{\"title\":\"e2e $N\",\"channels\":[\"email\"],\"audience\":{\"contacts\":[\"$CONTACT\"]},\"content\":[{\"language\":\"en\",\"email_subject\":\"Ash\",\"email_body\":\"Stay away from the crater.\"}]}"; expect 201 "a broadcast"
BROADCAST=$(json 'd["id"]')
call "$ADMIN" POST "$BC/broadcasts/$BROADCAST/send"; expect 200 "send the broadcast"
wait_for 60 "the decisions" '[e["status"] for e in d["expectations"][:4]] == ["done"]*4'
[[ $(decision ack by) == analyst@kaldera.local && $(step explosion noticed_by) == analyst@kaldera.local ]] || fail "who took the alarm"
pass "taking the alarm, the eruption, the notice (STATUS: EXER) and the broadcast are timed by themselves"
call "$ADMIN" POST "$X/runs/$EXERCISE/expectations/answer" '{"status":"done","at":null,"by":"Analyst","note":"By phone"}'; expect 200 "judge a phone call"

wait_for 60 "the gas" 'next(s for s in d["steps"] if s["id"]=="gas")["sent"]'
pass "the gas instruments report scans"
FOUND=""
for _ in $(seq 80); do
  call "$VIEWER" GET "$EV/events?volcano=$VOLCANO&limit=10"; expect 200 "the catalogue"
  FOUND=$(python3 - "$W/body" "$AT" <<'PY'
import datetime as t, json, sys
at = lambda s: t.datetime.fromisoformat(s.replace("Z", "+00:00"))
print(next((e["id"] for e in json.load(open(sys.argv[1]))["events"] if abs((at(e["time"]) - at(sys.argv[2])).total_seconds()) < 30), ""))
PY
)
  [[ -n $FOUND ]] && break
  sleep 3
done
[[ -n $FOUND ]] || fail "the detector did not report the explosion"
pass "the detector put the explosion in the catalogue"

# --- The report
call "$ADMIN" POST "$X/runs/$EXERCISE/stop"; expect 200 "end the exercise"
call "$ADMIN" PUT "$X/runs/$EXERCISE/debrief" "{\"went_well\":\"Good: fast. $N\",\"improve\":\"\"}"; expect 200 "the debrief"
call "$VIEWER" GET "$X/runs/$EXERCISE"; expect 200 "a viewer reads the report"
[[ $(json 'd["status"]=="ended" and len(d["steps"])==4 and [e["status"] for e in d["expectations"]]==["done"]*5') == True ]] || fail "the report"
[[ $(json "'Good: fast. $N' in str(d['debrief']) and len(d['notes'])==1") == True ]] || fail "the debrief and the note"
call "$VIEWER" DELETE "$X/runs/$EXERCISE"; expect 403 "a viewer deletes an exercise"
pass "everyone reads the report once it ended, with the judgement, the note and the debrief"

echo "all $PASSED checks passed"
