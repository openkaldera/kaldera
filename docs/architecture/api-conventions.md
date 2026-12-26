# API conventions

What every Kaldera API does the same way, so that a program written for one service can use the next. Where the web, or
the seismology and volcanology communities, have a standard, Kaldera uses it and adds nothing of its own.

Tests in `platform/tools/contractgen` check the rules marked ✓, so a change that breaks one fails the build.

## The contract comes first

- Each service is described in OpenAPI 3.1, in `contracts/openapi/<service>.yaml`. Change it before the code. ✓
- Addresses start with `/v1`. Their words are lower case with hyphens (`/v1/activity-levels`). ✓
- An action that is not create, read, update or delete is a verb after the resource: `POST /v1/events/{id}/restore`.
- Every operation has an `operationId` in camelCase, which also names the change in the audit trail. ✓
- Fields and query parameters are `snake_case`. ✓

## Identifiers

| What | Identifier | Example |
|---|---|---|
| Something with a code people already use | That code | `XX`, `ST01`, a volcano's id, a person's email address |
| A stream | Its [FDSN Source Identifier](https://docs.fdsn.org/projects/source-identifiers/) | `FDSN:XX_ST01_00_H_H_Z` |
| Seismic events, picks, origins, eruptions | UUID | `0b1f6a1e-5c0c-4b52-9d0e-3f0f7a4f2c11` |
| Everything else | A prefix for the kind and 16 random characters | `al-k3v9x2m7qdh4t8wz` |

- Make the last kind with `api.NewID` in Go or `new_id` in Python, never by hand. ✓ The 80 random bits, in letters and
  digits that are not mistaken for each other, make a collision practically impossible.
- A new record is inserted, never written over another one: `Tx.Add` in the document store. An id that is taken is an
  error.
- A random identifier says nothing about its record. Do not take it apart, and do not sort by it.
- Across services, in permissions and in the audit trail, a resource has its full name:
  `//registry.openkaldera.org/volcanoes/volcano1/stations/ST01`. The patterns are in `contracts/resources.yaml`.

## Errors

- A refused request is answered with Problem Details, [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), as
  `application/problem+json`. ✓
- Its `code` is in `contracts/errors.yaml`, always with the same HTTP status. ✓ A program goes by the code. `detail` is
  for people, and its wording can change.
- Refuse with `apierr` in Go, and `ApiError` or `Problem` in Python. ✓
- [errors.md](../operations/errors.md) explains the fields and every code.

There are three exceptions. The FDSN web services answer in plain text, as their specification asks. The agent's local
API on a station has a short form that tells a program whether to try again. `/readyz` answers the cluster's probes.

## Logs

Every service, the station agent and the simulators write one JSON object per line to stderr, with the same names: ✓

```json
{"time":"2026-12-26T13:00:00.25Z","level":"warn","service":"gas","msg":"upload failed","request_id":"5f0c","error":"status 401"}
```

| Field | What it holds |
|---|---|
| `time` | RFC 3339 in UTC, with fractions of a second |
| `level` | `debug`, `info`, `warn` or `error` |
| `service` | The program that wrote the line |
| `msg` | What happened, in the same words every time. What varies goes in fields of its own. |
| `request_id` | The request's `X-Request-Id`, on lines about a request |
| `error` | Why it failed. `stack` holds the stack trace, if there is one. |

- Any other field is `snake_case` and follows [Units](#units).
- `server.SetupLogging` (platform) or `logging.Setup` (`shared/logging`) does this in Go, and
  `kaldera.service.process.setup_logging` in Python. Do not set up a logger any other way. ✓
- `LOG_LEVEL` sets the lowest level written, `info` by default. `LOG_FORMAT=text` gives lines to read by eye while
  developing.
- Never log a password, a token or a key.
- The Logs app shows lines from other software too. Those without a level it knows are listed as "No level".

## Two people changing the same thing

A record that people edit has a version. A change names the version it was made from, and a stale one is refused instead
of overwriting the newer record:

- the events service sends the version as `ETag` and takes it back in `If-Match`; a stale one gets 412
  `version_conflict`;
- the other services keep it in the document as `version`; a stale one gets 409.

`details.current` holds the newer record where the service sends it.

## Times and places

- A time is [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) in UTC: `2026-12-26T04:30:00Z`. Its field ends in `_at`. ✓
  A calendar day is `2026-12-26`, in the observatory's time zone.
- Only the console, reports and messages show local time, with the zone's name.
- The seismic services take a period as `start` and `end`, the short names of the FDSN web services. The others take
  `from` and `to`.
- Positions are WGS 84 in decimal degrees, as `lat` and `lon`. Shapes are GeoJSON
  ([RFC 7946](https://www.rfc-editor.org/rfc/rfc7946)), with longitude first.
- `elevation_m` is above sea level. `depth_km` is a hypocentre's depth.

## Units

SI, or the unit the field itself uses. A new field's name ends in its unit: `velocity_m_s`, `azimuth_deg`, `flux_t_d`
(tonnes a day). A value that was not measured is `null`, never 0 or -9999.

## Standards of the field

| For | Standard |
|---|---|
| Naming stations and channels | FDSN network codes and Source Identifiers |
| Waveforms | miniSEED 3, and miniSEED 2.4 from older equipment |
| Live waveforms | SeedLink 3 and 4 |
| Stations and instrument responses | StationXML 1.2 |
| Seismic events | QuakeML 1.2 (BED) |
| Reading any of these | FDSN web services: dataselect, station, availability and event |
| Volcanoes | The number of the Smithsonian Global Volcanism Program, beside the local id |
| Notices for aviation | VONA with the ICAO colour codes GREEN, YELLOW, ORANGE and RED |

- Seismic data and aviation notices go to other systems in these formats, not in a format of our own.
- An observatory's own event types and alert levels stay in its settings. On export, each event type maps to a QuakeML
  one, and the local name travels with it.
- A result says how it was made: the method, the model, the stations used and the uncertainty. An automatic result is
  marked so until a person reviews it.
- Apply for a network code at the [FDSN](https://www.fdsn.org/networks/) before exchanging data. `XX` is for tests only.

[standards-exchange.md](../seismology/standards-exchange.md) shows the exchange with SeisComP and ObsPy, and
[validation.md](../seismology/validation.md) what is checked against ObsPy.

## Versions and changes

- The platform and all its APIs share one [semantic version](https://semver.org), now 0.1.0. ✓ Before 1.0 a release may
  change a contract, and its notes say so.
- From 1.0, `/v1` only grows: new optional fields, new addresses, new codes. Anything else is a new major version.
- A client ignores fields it does not know.
- A code, a unit or the meaning of a field is never reused for something else.
