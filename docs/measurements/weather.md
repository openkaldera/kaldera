# Wind & weather

Wind & weather keeps the forecast wind by height, temperature and rain over each volcano the registry places. It
answers where ash or gas will drift at each height, and when rain is forecast. The console app is
`console/apps/weather`. The service is `platform/cmd/weather` with its code in `platform/internal/weather`, and its
contract is `contracts/openapi/weather.yaml`.

It is a weather model on a coarse grid, not a measurement. It is good for the wind well above the summit and poor for
the wind along the slopes. It does not say how much ash falls where; [Ash fall](ashfall.md) does.

## What it holds

One record per volcano and hour: rain, temperature and wind near the ground, and the wind, height and temperature on
up to 16 pressure levels from near sea level to about 30 km. A newer forecast of an hour replaces the older one, so
past hours hold the last forecast made for them. Nothing is deleted.

Directions in the API are where the wind comes from (`direction_deg`), as in meteorology. `toward_deg` and the arrows
in the console are where it goes.

`GET /v1/forecasts/{volcano}/wind?height_m=&at=` gives the wind at one height and time, interpolated between levels and
hours. The Gas app uses it to fill the plume speed and direction of a traverse. The assistant can read it too.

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

Viewers read everything (`weather.forecasts.read`). There is nothing to change in the console.

## Running it

- **Locally:** `scripts/local/demo.sh up` starts the service on :8129 with `WEATHER_SIMULATE=true`, which makes up the
  weather and asks no outside service. It is refused in production.
- **Tests:** `go test ./internal/weather/` runs on an in-memory store. Set `TEST_POSTGRES_URL` to run on Postgres.
- **In the cluster:** `deploy/k8s/base/weather`. A migration Job runs first, then two replicas run with
  `WEATHER_MIGRATE=check`; only one of them fetches a volcano at a time. The secrets are `weather-database` and
  `weather-service-token`, an IAM service token for `service:weather` stored in OpenBao at
  `platform/weather-service-token`. Grant it viewer on the platform. The network policy `egress-weather-source` lets the
  service reach port 443 outside the cluster; narrow it to the source's address where your network allows it.
