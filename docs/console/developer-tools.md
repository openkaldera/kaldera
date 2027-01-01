# Developer tools

Two pages of the Developer app help people who build on Kaldera: **Requests** shows what your program asked and why it
was refused, and **Webhooks** tells your program when something happens. Programs on a station have their own page; see
[the station agent](../edge/agent.md).

## Requests

Open Developer → Requests. Each line is one request as the service saw it: time, status, path, caller, how long it took
and, for a refusal, the code, the message and how to fix it. The page renews itself every three seconds.

What is kept:

| Request | Kept |
|---|---|
| A program's, or an app's that acts for a person: refused or failed | Always |
| The same, successful | When it carries the header `X-Log-Request` (any value) |
| Made with a person's own sign-in | When it carries the header |

Turn the header on while you build, and off in production:

```sh
kaldera --log-requests stations list
KALDERA_LOG_REQUESTS=1 python my_program.py      # every program that uses the Python SDK
curl -H "X-Log-Request: 1" -H "Authorization: Bearer $KALDERA_TOKEN" https://kaldera.example.org/api/events/v1/events
```

**Try it** in the API reference sends the header and links to the request.

Every answer has an `X-Request-Id`. Write it in your own log: it finds the request here. Tokens, the values of query
parameters and bodies are never kept, only the parameters' names and the body's size. At most 300 requests a minute are
kept per caller in each copy of a service, for as long as the other logs.

Everyone sees their own requests. Those of a service account, or of everyone, need `logs.lines.read`. Over the API it is
`GET /v1/logs/requests` of the logs service.

## Webhooks

A webhook is a message Kaldera sends to an address of yours when an alarm, an event of the main catalogue or an
assessment changes. Use it for a duty chat, a public website or another database. Your program needs no open connection
and need not ask again and again.

### Adding an endpoint

1. Open Developer → Webhooks and choose **Add endpoint**. This needs the admin role; operators can look.
2. Give its `https://` address, and choose the events, the volcanoes and the lowest alarm severity.
3. Copy the secret. It is shown once.
4. Choose **Send a test** in its menu. The delivery opens, with your system's answer.

### Receiving

The body is a [CloudEvent](https://cloudevents.io) in JSON, signed as [Standard
Webhooks](https://www.standardwebhooks.com) describes, so ready-made libraries in many languages can check it. In Python:

```python
from http.server import BaseHTTPRequestHandler, HTTPServer

from kaldera.webhooks import WebhookError, verify

SECRET = "whsec_..."  # read it from a file or a secret store
seen: set[str] = set()


class Hook(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        try:
            event = verify(SECRET, dict(self.headers), body)
        except WebhookError:
            self.send_response(400)
            self.end_headers()
            return
        self.send_response(204)
        self.end_headers()
        if event["id"] not in seen:
            seen.add(event["id"])
            print(event["type"], event["subject"], event["data"])


HTTPServer(("", 8000), Hook).serve_forever()
```

Four rules:

- **Check the signature** on the body exactly as received. Without it, anyone who knows the address can send false alarms.
- **Answer 2xx within 10 seconds**, then do the slow work.
- **Expect the same event twice.** Keep the `id` of those you handled and skip them.
- **Do not count on the order.** Use `time`, or read the record again from the API.

`GET /v1/event-types` of the webhooks service lists every type with a sample.

### When your system is down

A message without a 2xx answer is tried again after 10 seconds, then at growing intervals for about two days. Redirects
are not followed. Every try is listed for 14 days under **Deliveries**, where a message can also be sent again.

An endpoint is turned off when it answers `410 Gone`, or when nothing was delivered for five days. An alarm then says so.
Fix the address and turn it on again in its menu. Messages that waited meanwhile are cancelled.

### Changing the secret

**Make a new secret** in the menu. Messages are signed with both the new and the old one for 24 hours.

**A webhook does not replace the alarm board or its calls.** It is one more copy, over the internet, with no person who
confirms it.

### Running the service

`webhooks` (port 8132) reads the event stream and the alarms, and needs:

| Variable | What it is |
|---|---|
| `WEBHOOKS_DATABASE_URL` | Its database |
| `WEBHOOKS_SECRETS_KEY_FILE` | The key that encrypts the endpoints' secrets. Keep a copy: without it, every endpoint needs a new secret |
| `WEBHOOKS_ALARMS_URL`, `WEBHOOKS_TOKEN_FILE` | The alarms service, and the token of `service:webhooks` |
| `WEBHOOKS_PRIVATE_NETWORKS` | Internal networks an endpoint may be in, such as `10.20.0.0/16`. Empty by default |

Without the last one, only public `https` addresses are allowed, so an endpoint cannot be used to reach the inside of the
network. `make e2e-webhooks` tries it all in the running demo.
