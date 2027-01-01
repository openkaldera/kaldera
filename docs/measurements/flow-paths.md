# Flow paths

Flow paths show where a pyroclastic flow or a lahar of a given size would go: the valleys it enters, how far it travels
and the chance that it reaches each place. The console app is `console/apps/terrain` ("Flows & dome"). The service is
`services/terrain` (port 8131), and its contract is `contracts/openapi/terrain.yaml`. The same app measures
[dome growth](dome-growth.md).

**It is guidance, not a warning.** Nothing is sent to anyone, and a result is never merged into the hazard map. Until a
specialist has compared it with past flows of the volcano, every page and file says "Not yet validated for this volcano".

## Reading a result

A scenario says how large the flow is and where it starts. Its run computes the flow 50 times by default, each time with
the volume, direction, ground heights and the two size relations changed a little. 60% means that 30 of 50 flows came
within 150 m. It holds only if such a flow happens; it does not say whether it will.

| On the page | What it is |
|---|---|
| Chance that the flow passes | Percent of the variations, on the map, per place and per valley |
| Distance travelled | The middle value. 8 in 10 variations lie in the range under it |
| Ash cloud | For pyroclastic flows: the chance that the cloud above the flow passes, which also crosses ridges |
| Arrives after | The distance along the path at the fastest and slowest speeds under Settings. It is not a simulation of time |

If some flows ran off the map, the page says so. Widen the area under Settings.

## Preparing scenarios

1. Upload the best elevation map you have under **Elevation maps**, as "Flow paths". Without one, the run uses the
   elevation tiles of the 3D view, which are about 30 m apart and may be years old. New deposits change where flows go.
2. List the places people ask about under **Settings**, or import a CSV file with `name`, `lat`, `lon` and, if known,
   `population`. Places and valleys drawn under [Lahar & rain](lahar.md) are added by themselves.
3. Write a few scenarios in advance, such as a small and a large dome collapse, each with its reason.
4. Someone other than the last person who changed a scenario approves it. Any change makes it a draft again.

When the settings or the elevation map change, the page says which results are older and offers to compute them again.

## How it works

- The flow follows the steepest way down from its start and crosses hollows over their lowest edge.
- It fills each cross-section of the valley up to an area `A = a · V^(2/3)`, and stops when the ground it covers reaches
  `B = b · V^(2/3)`, where V is the volume. For lahars `a` is 0.05 and `b` is 200 (Iverson et al. 1998). For
  pyroclastic flows `a` is 0.05 and `b` is 35 (Widiwijayanti et al. 2009). All four can be changed under Settings.
- The ash cloud is an energy line: it reaches ground that a line falling evenly from the summit still passes above (Malin
  and Sheridan 1982).

## Validating it for a volcano

1. Choose past flows with a mapped deposit and a known volume, and an elevation map from before each.
2. Make a scenario of each and compare the map with the deposit: the valleys, the distance, the width.
3. Agree beforehand what is good enough. Adjust `a`, `b` and the spread if needed.
4. Record the outcome under Settings → Validation. A reviewer signs it, and the note says what it was compared with.

**What has been checked.** The tests cover made-up ground: flows stay in a valley, cover the area the relations give and
split at a fork. That shows the program works. It says nothing about a real volcano.

## Limits

- One flow at a time, with its whole volume from the start. A lahar that picks up material grows on the way; give it the
  volume it has at the end.
- No speed, depth, temperature or pressure.
- Flows can jump out of a valley at a bend. The 150 m margin and the ash cloud cover that only in part.
- An elevation map with trees or buildings in it blocks flows that would pass. Use bare ground where you can.

## Who may do what

| Role | May |
|---|---|
| Viewer | Read everything |
| Analyst | Write, compute and archive scenarios, upload elevation maps |
| Reviewer | Approve scenarios, change the settings, sign the validation |

## Repeating a run

Each run keeps its ground, start, places, valleys, settings and random seed (`GET /v1/runs/{id}/inputs`), so the same
inputs give the same answer.

## Running it

- **Locally:** `make sci-python` once, then `scripts/local/demo.sh up`. The demo uses made-up ground for its sample
  volcano, so its maps mean nothing for a real one.
- **Tests:** `cd services/terrain && pytest tests`. Set `TEST_POSTGRES_URL` to run the store on Postgres.
  `make e2e-terrain` tries it in the running demo.
- **In the cluster:** `deploy/k8s/base/terrain`. A migration Job runs first. The service needs a bucket for the maps, and
  an IAM token for `service:terrain` with viewer on the platform to read the rivers and the elevation tiles.
