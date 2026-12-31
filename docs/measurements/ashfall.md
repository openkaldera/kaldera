# Ash fall

Ash fall forecasts how likely ash is to reach each place around a volcano, how much, and how soon, for the coming days
and for an eruption under way. The console app is `console/apps/ashfall`. The service is `services/ashfall`, and its
contract is `contracts/openapi/ashfall.yaml`. It runs [Tephra2](https://github.com/geoscience-community-codes/tephra2),
a published model, unchanged, over the forecast wind of [Wind & weather](weather.md).

**It is guidance, not a warning.** Nothing is sent to anyone, and the forecast is never merged into the hazard map.
Until a specialist has compared it with ash measured on the ground, every page and file says "Not yet validated for this
volcano".

## Reading a forecast

One forecast tries many variations of an eruption, 30 by default. They differ in column height, duration, mass and the
hour of the wind. The result is a chance: 60% at 1 kg/m² means that in 6 of 10 variations the place got at least that
much. It holds only if the volcano erupts as described; it does not say whether it will. The console shows "<5%" and
">95%" at the ends, because 30 variations cannot tell a small chance from none.

| On the page | What it is |
|---|---|
| Chance at each load level | Percent of the variations, on the map and per place |
| Likely load | Half the variations give more. The range under it holds 8 in 10 |
| First ash after | An estimate: how long the coarsest grains that land there take to fall from the column's top |

The load levels start at 1, 10 and 100 kg/m² of dry ash, about 1 mm, 1 cm and 10 cm. They are starting values, not a
standard. Set the ones your office uses. Wet ash is heavier.

## The four tabs

- **Next days** runs every approved scenario for each six hours of the coming three days, when a new wind forecast
  arrives.
- **Eruption forecasts** are started by a person with the height they see or expect. The eruption page has a button that
  opens the form with the newest plume height filled in. Start another when the height or the wind changes.
- **Scenarios** are eruptions prepared in advance, each with its reason. Someone other than the last person who changed
  one approves it. Any change makes it a draft again.
- **Settings** hold the load levels, the area, the number of variations, the places and the model's own values. Places
  are imported from a CSV file with the columns `name`, `lat`, `lon` and, if known, `elevation_m`.

## Eruption values

Height is the top of the column in metres above sea level, at least 200 m above the summit. The erupted mass is rarely
known at the time. Left out, it is estimated from height and duration with the relation of Mastin et al. (2009). Real
eruptions differ from that relation by several times, so the forecast spreads the estimate and the page calls it one.

## When the wind is old or missing

The service refuses a new forecast on wind fetched more than twelve hours ago unless the person confirms it. The result
then says it was made with old wind. The daily forecast waits for new wind. With no wind at all, nothing is computed.

## Validating it for a volcano

1. Choose past eruptions with measured ash thickness or load at known points.
2. Take the wind of those days from a past-weather archive and the best known eruption values.
3. Compare forecast and measured load at each point. Agree beforehand what is good enough.
4. Record the outcome under Settings → Validation. A reviewer signs it, and the note says what it was compared with.

If no measurements exist, use it for direction and rough extent only. Changing the model's values may undo a validation;
withdraw it when they change.

**What has been checked.** Tephra2 as built here was run on the example its authors ship. Of the 59 measured points in
it, 66% were within a factor of 2 and 76% within a factor of 3. That shows the program works. It says nothing about
another volcano.

## Limits

- One wind for the whole area. An eruption longer than three hours is split into up to four parts, each with its own
  hour's wind. It is weaker far away, for long eruptions and in fast-changing wind.
- Wind close to the slopes is poor in any weather model, so low plumes are the least reliable.
- Rain does not wash ash out of the air.
- Ground heights come from the twin's elevation tiles up to 30 km from the summit. Beyond that the ground is level.
- The forecast ends at the edge of its area, 80 km from the summit unless changed under Settings. Ash from a large
  eruption can go further, and the page says so when it reaches the edge.
- Ash on the ground only: no pyroclastic flows, ballistic blocks, gas, or ash in the air for flights.

## Who may do what

| Role | May |
|---|---|
| Viewer | Read everything |
| Analyst | Start eruption forecasts, write and archive scenarios |
| Reviewer | Approve scenarios, change the settings, sign the validation |

## Repeating a forecast

Each one keeps its wind, ground heights, places, model values and random seed (`GET /v1/runs/{id}/inputs`), so the same
inputs give the same answer. Forecasts of eruptions are kept. Those of the coming days are deleted after seven days.

## Running it

- **Locally:** run `make tephra2` once; it builds the model from a pinned, checksummed source into `bin/tephra2` and
  needs a C compiler. Then `scripts/local/demo.sh up` starts the service on :8130 with sample places and scenarios over
  simulated wind. Offline, set `TEPHRA2_MIRROR` to a folder that holds the source archive.
- **Tests:** `cd services/ashfall && pytest tests`. Set `TEST_POSTGRES_URL` to run the store on Postgres.
- **In the cluster:** `deploy/k8s/base/ashfall`. A migration Job runs first, then the service with `ASHFALL_MIGRATE=check`.
  The secrets are `ashfall-database` and `ashfall-service-token`, an IAM service token for `service:ashfall`. Grant it
  viewer on the platform, so it can read the wind and the ground.

Tephra2 is GPL-3.0. It runs as a separate program, and its licence is in the image and in `THIRD_PARTY.md`.
