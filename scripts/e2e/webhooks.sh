#!/usr/bin/env bash
# Webhooks and the request list end to end, against the running demo (scripts/local/demo.sh up), through the console's
# proxy with real sign-ins:
#   - who may do what: a viewer sees nothing, and only an admin changes;
#   - an endpoint on this machine gets a signed test and a real alarm, both checked with the Python SDK's verify();
#   - a failed message is tried again by itself, and sent again by hand;
#   - a new secret signs beside the old one; 410 Gone turns the endpoint off;
#   - addresses inside the platform's network are refused or never reached;
#   - a request with X-Log-Request and a program's refused request show up under GET /v1/logs/requests.
# It removes its endpoints; the alarm it raises is resolved. It needs about a minute.
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE=${CONSOLE_URL:-http://localhost:5173}
API="$BASE/api/webhooks/v1"
PROGRAM_TOKEN_FILE=${E2E_PROGRAM_TOKEN_FILE:-.state/demo/gas.token}
W=$(mktemp -d /tmp/kalhooks.XXXX)
ENDPOINTS=() RECEIVER=""
ALARM="" PASSED=0

fail() { echo "FAIL: $*" >&2; [[ -s $W/body ]] && { echo "--- last body:" >&2; head -c 2000 "$W/body" >&2; echo >&2; }; exit 1; }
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
cleanup() {
  set +e
  for e in ${ENDPOINTS[@]+"${ENDPOINTS[@]}"}; do call "$ADMIN" DELETE "$API/endpoints/$e"; done
  [[ -n $ALARM ]] && call "$ADMIN" POST "$BASE/api/alarms/v1/alarms/$ALARM/resolve" '{"note":"end to end test cleanup"}'
  [[ -n $RECEIVER ]] && kill "$RECEIVER" 2>/dev/null
  rm -rf "$W"
}
trap cleanup EXIT

# The receiver checks every message with the SDK and keeps it; its answer is what the file "answer" says.
cat >"$W/receiver.py" <<'PY'
import json, pathlib, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from kaldera.webhooks import WebhookError, verify
w = pathlib.Path(sys.argv[1])
class Hook(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        signed = []
        for s in (w / "secrets").read_text().split():
            try:
                event = verify(s, dict(self.headers), body); signed.append(s)
            except WebhookError:
                pass
        event = json.loads(body)
        with (w / "got").open("a") as f:
            f.write(json.dumps({"type": event["type"], "subject": event["subject"], "signed": signed, "signatures": len(self.headers["webhook-signature"].split())}) + "\n")
        self.send_response(int((w / "answer").read_text())); self.end_headers()
    def log_message(self, *a): pass
srv = HTTPServer(("127.0.0.1", 0), Hook)
(w / "port").write_text(str(srv.server_port))
srv.serve_forever()
PY
touch "$W/got" "$W/secrets"; echo 204 >"$W/answer"
PYTHONPATH=platform/sdk/python python3 "$W/receiver.py" "$W" & RECEIVER=$!
for _ in $(seq 50); do [[ -s $W/port ]] && break; sleep 0.1; done
[[ -s $W/port ]] || fail "the receiver did not start"
HOOK="http://127.0.0.1:$(cat "$W/port")/hook"
got() { python3 -c 'import json,sys; g=[json.loads(x) for x in open(sys.argv[1])]; print(eval(sys.argv[2], {"g": g}))' "$W/got" "$1"; }
wait_got() { # wait_got <condition on g> <what> [tries of half a second]
  for _ in $(seq "${3:-60}"); do [[ $(got "$1") == True ]] && return; sleep 0.5; done
  cat "$W/got" >&2; fail "$2"
}

[[ $(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/webhooks/readyz") == 200 ]] || fail "the webhooks service is not ready behind the console"
ADMIN=$(session admin@kaldera.local dev-admin-password-123)
ANALYST=$(session analyst@kaldera.local dev-analyst-password-123)
VIEWER=$(session viewer@kaldera.local dev-viewer-password-123)
pass "the service is ready; admin, analyst and viewer signed in"

# --- Who may do what
call "$VIEWER" GET "$API/endpoints"; expect 403 "a viewer reads the endpoints"
NEW="{\"display_name\":\"e2e receiver\",\"url\":\"$HOOK\",\"types\":[\"id.kaldera.alarm.*\"],\"min_severity\":\"high\"}"
call "$ANALYST" POST "$API/endpoints" "$NEW"; expect 403 "an analyst adds an endpoint"
call "$ADMIN" POST "$API/endpoints" '{"display_name":"e2e inside","url":"http://10.0.0.1/","types":["id.kaldera.alarm.*"]}'
if [[ $CODE == 201 ]]; then
  INSIDE=$(json 'd["id"]'); ENDPOINTS+=("$INSIDE")
  call "$ADMIN" POST "$API/endpoints/$INSIDE/ping"; expect 202 "a test to an inside address"
  D=$(json 'd["id"]')
  for _ in $(seq 30); do call "$ADMIN" GET "$API/deliveries/$D"; [[ $(json 'len(d["attempts"])') -ge 1 ]] && break; sleep 0.5; done
  [[ $(json 'd["attempts"][0]["status"]') == 0 && $(json 'd["attempts"][0]["error"]') == *"not allowed"* ]] || fail "an address inside the network is not reached"
else
  expect 400 "an address inside the network"
fi
pass "only an admin adds endpoints, and an address inside the network is not reached"

# --- A test and a real alarm
call "$ADMIN" POST "$API/endpoints" "$NEW"; expect 201 "an admin adds an endpoint"
EP=$(json 'd["id"]'); ENDPOINTS+=("$EP"); FIRST=$(json 'd["secret"]'); echo "$FIRST" >"$W/secrets"
call "$ADMIN" GET "$API/endpoints/$EP"; [[ $(json '"secret" in d') == False ]] || fail "the secret is shown again"
call "$ADMIN" POST "$API/endpoints/$EP/ping"; expect 202 "a test"
wait_got 'any(x["type"].endswith("webhook.ping") and x["signed"] for x in g)' "the test arrives signed"
pass "a test arrives, and the SDK accepts its signature"

call "$ANALYST" POST "$BASE/api/alarms/v1/alarms" '{"title":"E2E webhook alarm","severity":"low","detail":"end to end test"}'; expect 201 "a low alarm"
LOW=$(json 'd["id"]')
call "$ANALYST" POST "$BASE/api/alarms/v1/alarms/$LOW/resolve" '{"note":"end to end test"}'; expect 200 "the low alarm is resolved"
echo 503 >"$W/answer"
call "$ANALYST" POST "$BASE/api/alarms/v1/alarms" '{"title":"E2E webhook alarm","severity":"high","detail":"end to end test","subject":{"kind":"volcano","id":"volcano1"}}'; expect 201 "a high alarm"
ALARM=$(json 'd["id"]')
RAISED="x['type'] == 'id.kaldera.alarm.raised' and x['subject'] == '$ALARM'"
wait_got "any($RAISED for x in g)" "the alarm arrives"
echo 204 >"$W/answer"
wait_got "sum($RAISED for x in g) >= 2" "the refused alarm is tried again" 80
[[ $(got "any(x['subject'] == '$LOW' for x in g)") == False ]] || fail "an alarm below the lowest severity was sent"
pass "a high alarm arrives and is tried again after a 503; a low one is left out"

for _ in $(seq 20); do call "$ADMIN" GET "$API/deliveries?endpoint=$EP&status=delivered"; [[ $(json "any(x['subject'] == '$ALARM' for x in d['deliveries'])") == True ]] && break; sleep 0.5; done
DELIVERY=$(json "next(x['id'] for x in d['deliveries'] if x['subject'] == '$ALARM')")
call "$ADMIN" GET "$API/deliveries/$DELIVERY"; expect 200 "the delivery"
[[ $(json '[a["status"] for a in d["attempts"]]') == "[503, 204]" ]] || fail "both tries are listed"
call "$ADMIN" POST "$API/deliveries/$DELIVERY/redeliver"; expect 202 "sending it again"
wait_got "sum($RAISED for x in g) >= 3" "the message sent again arrives"
pass "the list shows both tries, and a person sends it again"

# --- A new secret, and an endpoint that is gone
call "$ADMIN" POST "$API/endpoints/$EP/rotate-secret"; expect 200 "a new secret"
SECOND=$(json 'd["secret"]'); printf '%s\n%s\n' "$FIRST" "$SECOND" >"$W/secrets"
call "$ADMIN" POST "$API/endpoints/$EP/ping"; expect 202 "a test with two secrets"
wait_got 'any(len(x["signed"]) == 2 and x["signatures"] == 2 for x in g)' "both secrets verify"
echo 410 >"$W/answer"
call "$ADMIN" POST "$API/endpoints/$EP/ping"; expect 202 "a test to an endpoint that is gone"
for _ in $(seq 30); do call "$ADMIN" GET "$API/endpoints/$EP"; [[ $(json 'd["active"]') == False ]] && break; sleep 0.5; done
[[ $(json 'd["stopped"]') == *"410"* ]] || fail "410 Gone turns the endpoint off"
OFF="any('e2e receiver' in a['title'] and a['active'] for a in d['alarms'])"
for _ in $(seq 40); do call "$ADMIN" GET "$BASE/api/alarms/v1/alarms?source=signal&state=all&limit=100"; expect 200 "the alarms"; [[ $(json "$OFF") == True ]] && break; sleep 0.5; done
[[ $(json "$OFF") == True ]] || fail "an endpoint turned off raises an alarm"
pass "a new secret signs beside the old one; 410 Gone turns the endpoint off and raises an alarm"

# --- The request list
RID="e2e-$RANDOM-$RANDOM"
ask() { curl -s -o /dev/null -H "Authorization: Bearer $VIEWER" -H "X-Request-Id: $RID-$1" ${3:+-H "$3"} "$BASE$2"; }
ask quiet /api/events/v1/catalogues
ask go /api/events/v1/catalogues "X-Log-Request: 1"
ask py "/api/terrain/v1/scenarios?volcano=volcano1" "X-Log-Request: 1"
curl -s -o /dev/null -X POST -H "Authorization: Bearer $(cat "$PROGRAM_TOKEN_FILE")" -H "X-Request-Id: $RID-no" -H 'Content-Type: application/json' --data '{}' "$API/endpoints"
LOGS="$BASE/api/logs/v1/logs/requests"
listed() { # listed <token> <query> <condition on r> <what>
  for _ in $(seq 40); do call "$1" GET "$LOGS?$2"; expect 200 "$4"; [[ $(json "(lambda r: bool($3))(d['requests'])") == True ]] && return; sleep 0.5; done
  fail "$4"
}
listed "$VIEWER" "request_id=$RID-go" "r and r[0]['service'] == 'events' and r[0]['status'] == 200" "a person's request to a Go service is listed"
listed "$VIEWER" "request_id=$RID-py" "r and r[0]['service'] == 'terrain' and r[0]['query'] == ['volcano']" "a person's request to a Python service is listed"
call "$VIEWER" GET "$LOGS?request_id=$RID-quiet"; expect 200 "the quiet request"; [[ $(json 'len(d["requests"])') == 0 ]] || fail "a request without the header was kept"
call "$VIEWER" GET "$LOGS?caller=*"; expect 403 "a viewer reads everyone's requests"
listed "$ADMIN" "caller=*&outcome=problems&request_id=$RID-no" "r and r[0]['status'] == 403 and r[0]['caller'].startswith('service:') and r[0]['code']" "a program's refused request is listed without the header"
pass "requests with the header and a program's refusals are listed, a person's others are not"

echo "webhooks end to end: $PASSED checks passed"
