# Exercises

An exercise rehearses a volcanic crisis with the people who would handle it. Made-up earthquakes, tremor, explosions and
gas arrive as if they came from the stations. The team works in the normal console: it takes alarms, assesses, decides
the level and warns people. At the end a report shows when each sign appeared, when someone noticed it, and how long
each decision took.

Exercises run only on a **copy of the platform kept for them**, never on the one that watches the volcano. Every page of
the copy says EXERCISE, and nothing it makes reaches the public, aviation or anyone outside.

The console app is `console/apps/exercises`. The service is `platform/cmd/exercises` with its code in
`platform/internal/exercises`, and its contract is `contracts/openapi/exercises.yaml`.

An [alarm drill](alarms.md) is smaller: it sends one test alarm through the real platform to see that it reaches the
person on duty.

## Running one

1. **Choose people.** One or two people run the exercise and need the role `reviewer` or `admin`. Everyone else takes
   part with the role they have at work. They should not read the scenario beforehand: give no one else the two roles on
   the copy, because those can open the scenarios.
2. **Check the copy.** Open Exercises. It says whether the stations receive signals and whether every service answers.
   Let the signals run for an hour before the first exercise, so that the detectors know what quiet looks like.
   The page also names alarms that still stand from before: while one stands, a new sign like it raises no new alarm.
   Wait until they clear.
3. **Start.** Choose a scenario and a volcano, and give a title that does not give the scenario away. Everything runs in
   real time.
4. **Follow it.** The exercise's page shows each step. You can begin a step early, leave one out, or send the team an
   extra message. Messages appear at the top of every page each person has open, and in their inbox.
5. **Mark what the platform cannot see.** When the team talks about a sign before it takes the alarm, mark the sign as
   noticed. Judge decisions that leave no record, such as a phone call.
6. **End and talk.** It ends by itself when its time is up, or when you end it. Go through the report together, and write
   down what went well and what to improve. Print the report or download it as CSV.

Anyone with the role `contributor` or higher can write notes during the exercise. One exercise runs at a time.

## How the times are measured

| In the report | From | To |
|---|---|---|
| Alarm after | the sign's start | the first alarm the platform raised for it, until 15 minutes after the sign ended |
| Noticed after | the sign's start | the first time a person took such an alarm, or the time you marked |
| A decision | the step it belongs to, or the start | the first matching record: an alarm taken, an assessment published, an eruption declared, an aviation notice or a broadcast sent |

Taking an alarm shows that someone saw it. It does not show that they understood it. Two signs at the same time can share
an alarm: a swarm's alarm also counts for the tremor that began during it.

A decision that is made after its time is late. One that was never made is missed. If the exercise ended before its time
was up, it is not needed. You can change every judgement; the report shows who changed it.

## Scenarios

Three scenarios come with the platform, in English and Indonesian:

| Scenario | Length | What it trains |
|---|---|---|
| Unrest that ends in an explosion | 90 minutes | Raising the level step by step, and warning aviation and the public in time |
| Explosion without warning | 35 minutes | The first half hour: see it, say so, and warn |
| Unrest that dies down | 60 minutes | Explaining an uncertain situation without a false alarm |

Copy one to change it, or write your own. A step is one of these:

| Step | What happens |
|---|---|
| Earthquakes, tremor, explosion | They are in the signals of every station, with the right delay and strength for its distance |
| Gas | The volcano's gas instruments report a flux that rises to the given value |
| Observation | An entry in the observation log and, with a cloud height, a sighting in Aviation |
| Message | The team reads it on every page |

A scenario can also **play recorded signals**: the stations repeat the copy's own archive from a chosen time. To rehearse
a past crisis, first load its waveforms into the copy's archive.

## What an exercise cannot do

- Ground tilt, GNSS and camera pictures are not made up. Tell the team about them in a message.
- The earthquakes have simple shapes. They are good enough for the detectors and for people, but they are not a model of a
  real volcano, and their locations and magnitudes are rough.
- The data an exercise makes stay in the copy's archive, catalogue and logs. A later exercise sees them as the past.

## The copy

A copy is a separate installation: its own cluster, databases and addresses. Four things make it one:

- `KALDERA_EXERCISE=true` on the services that send something out. Then broadcasts are simulated, alerts to chat and
  webhooks are dropped, every aviation notice is marked `EXER`, and the console shows the banner. The `exercises` service
  refuses to start without it.
- The stations. Enter the same volcanoes, stations and channels as on the real platform, so the pages look familiar. The
  service makes a signal for every waveform channel of 20 samples a second or more.
- The alarm rules. Copy the real platform's settings, above all the alarm criteria and who is on duty: the exercise tests
  them too. A single explosion raises an alarm only if a rule looks at the strength of the shaking, such as the sample
  rule "Strong shaking" in `deploy/local/config/alarms-criteria.json`, or if an infrasound array hears it. The detector
  reports an explosion once its shaking has faded, often minutes later.
- No real data. No station, gateway or other region may send to the copy: real and made-up signals of one channel would
  mix.

### In Kubernetes

`deploy/k8s/overlays/exercise` is such an installation. It uses the component `deploy/k8s/components/exercise`, which adds
the service, sets the variable, and removes the network policies that let Broadcast and webhooks reach the internet.
Never add that component to the overlay of the real platform.

1. Turn on `postgres/exercise` in `deploy/data/kustomization.yaml` for the service's database.
2. Put `postgres/exercises` (`password`) and `platform/exercises-service-token` (`token`) in OpenBao. IAM issues the token
   for the service `exercises` ([secrets.md](../operations/secrets.md)).
3. Change the host names in the overlay, then apply it like any other ([deployment.md](../operations/deployment.md)).
4. Run `iam authz bootstrap` after the first deployment, so that the service gets its grants.

The service runs as one replica: two would send every signal twice.

### Locally

`scripts/local/demo.sh exercise` starts the demo as an exercise copy, without the simulated stations, cameras and gas.
Going back is `scripts/local/demo.sh up`. Both use the same databases, so earthquakes of an exercise stay in the demo's
catalogue.

`make e2e-exercises` runs a short exercise against it.

## Permissions

| Permission | Role | Allows |
|---|---|---|
| `exercises.runs.read` | viewer | Seeing exercises. While one runs, only its messages and notes |
| `exercises.runs.note` | contributor | Writing notes |
| `exercises.scenarios.read`, `exercises.scenarios.update` | reviewer | Reading and writing scenarios |
| `exercises.runs.control` | reviewer | Starting, steering and ending an exercise, judging it, writing the debrief |
