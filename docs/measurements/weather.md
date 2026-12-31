# Wind & weather

Wind & weather keeps the forecast wind by height, temperature and rain over each volcano the registry places, and what
the weather stations around it measure. It answers where ash or gas will drift at each height, when rain is forecast,
and how the forecast compares with the readings. The console app is
`console/apps/weather`. The service is `platform/cmd/weather` with its code in `platform/internal/weather`, and its
contract is `contracts/openapi/weather.yaml`.

The forecast is a weather model on a coarse grid, not a measurement. It is good for the wind well above the summit and poor for
the wind along the slopes. It does not say how much ash falls where; [Ash fall](ashfall.md) does.

## What it holds

One record per volcano and hour: rain, temperature and wind near the ground, and the wind, height and temperature on
up to 16 pressure levels from near sea level to about 30 km. A newer forecast of an hour replaces the older one, so
past hours hold the last forecast made for them. Nothing is deleted.

Directions in the API are where the wind comes from (`direction_deg`), as in meteorology. `toward_deg` and the arrows
in the console are where it goes.

`GET /v1/forecasts/{volcano}/wind?height_m=&at=` gives the wind at one height and time, interpolated between levels and
hours. The Gas app uses it to fill the plume speed and direction of a traverse. The assistant can read it too.

## Weather stations

The **Measured** tab lists the weather stations of the chosen volcano with their newest readings, and draws one
station's wind, rain, temperature, humidity and pressure beside the forecast. The readings can be downloaded as CSV.

A station's readings must already reach the platform as telemetry, for example through an edge agent
([agent.md](../edge/agent.md)). To add the station here, a reviewer gives its position and the telemetry channel of each
quantity it measures. The last seven days are read within a minute.

| Quantity | Units accepted | Kept as |
|---|---|---|
| Wind speed, gust | m/s, km/h, kn, mph | m/s |
| Wind direction | deg | where the wind comes from, degrees |
| Temperature | C, K, F | °C |
| Humidity | % | % |
| Pressure | hPa, mbar, kPa, Pa | hPa at the station, not reduced to sea level |
| Rain | mm, cm, in | mm |

A channel with another unit is left out, and the page says so. Values no sensor gives, such as a logger's -999, are
dropped.

**Rain** comes in two forms. Some stations send the rain since their last message; others send a running total that
only grows until it is reset. Set "The rain channel is a running total" for the second kind. The wrong choice gives wrong rain:
a total read as intervals counts the same rain again with every message. Rain that fell while a station was cut off is
counted at its first total afterwards.

The service copies new readings every minute from the data API (`WEATHER_DATA_URL`) and keeps records of ten minutes: means, the highest
gust and the rain. Without a gust channel, the highest wind speed sample is the gust. Once an hour it reads the last day
again, so readings that arrive late are added. A station is late when its newest reading is more than twenty minutes
old. Records are deleted only with their station.

**Forecast against measured** compares the hours that have both. The forecast wind is taken at the station's height in
free air. The forecast temperature is the one near the ground at the volcano, moved to the station's height at 6.5 °C per
km. Slopes and trees slow and turn the wind, so a steady difference is normal; a sudden one is a reason to distrust the
forecast.

Other apps use the stations:

- **Lahar:** a rain gauge can be filled in from a weather station ([lahar.md](lahar.md)).
- **Gas:** a traverse can take its plume speed and direction from a station's mean wind during the traverse
  ([gas.md](gas.md)).
- **The assistant** can read each station's newest values.

## Choosing the source

Nothing is fetched until a site sets `WEATHER_SOURCE_URL`.

| Site | `WEATHER_SOURCE_URL` | Notes |
|---|---|---|
| With internet access | `https://api.open-meteo.com` | The public Open-Meteo API. Free for non-commercial use within its limits, with no guarantee of availability. Read its [terms](https://open-meteo.com/en/terms) and decide whether your organisation's use fits them. |
| With a paid plan | the address the plan gives | Put the key in a file and name it in `WEATHER_API_KEY_FILE`. |
| With its own copy | the copy's address | Open-Meteo is open source and can run inside the network, where it downloads the model files itself. |
| Without internet access | `file:///folder` | One file per volcano, `<volcano>.json`: an answer of `/v1/forecast` with `timeformat=unixtime`, `wind_speed_unit=ms` and the variables the service asks for (`source.go`). Copy new files in before the old ones run out. |

A request to an online source carries the volcano's position and nothing else about the site. The data's licence
(CC BY 4.0) asks for credit, which the console shows under the charts. Show it on anything made from this data.

`WEATHER_MODEL` names a weather model, such as `ecmwf_ifs025`. Left empty, the source chooses one for the place. The
model must have pressure levels.

## When a fetch fails

Each volcano is fetched every three hours (`WEATHER_FETCH_EVERY`). A fetch that fails is tried again after ten minutes, and the
page says why it failed. After twelve hours without a fetch that worked, the forecast is marked old. The hours already
kept stay readable. After a gap, the next fetch asks for up to seven past days to fill it.

If the registry cannot be read, the service goes on with the volcanoes it already knows.

## Who may do what

Viewers read the forecasts (`weather.forecasts.read`) and every weather station (`weather.stations.read`). Reviewers add,
change and delete stations (`weather.stations.update`).

## Running it

- **Locally:** `scripts/local/demo.sh up` starts the service on :8129 with `WEATHER_SIMULATE=true`, which makes up the
  weather, two weather stations and their readings, and asks no outside service. It is refused in production.
- **Tests:** `go test ./internal/weather/` runs on an in-memory store. Set `TEST_POSTGRES_URL` to run on Postgres.
- **In the cluster:** `deploy/k8s/base/weather`. A migration Job runs first, then two replicas run with
  `WEATHER_MIGRATE=check`; only one of them fetches a volcano or reads a station at a time. The secrets are `weather-database` and
  `weather-service-token`, an IAM service token for `service:weather` stored in OpenBao at
  `platform/weather-service-token`. Grant it viewer on the platform: it reads the registry and the data API with it. The network policy `egress-weather-source` lets the
  service reach port 443 outside the cluster; narrow it to the source's address where your network allows it.
