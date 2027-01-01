# Dome growth

Dome growth measures a lava dome from repeated elevation surveys, such as drone flights: its volume, how fast it grows,
and where it rose or fell. It is a tab of the "Flows & dome" app; the service is `services/terrain`, described with its
roles and how to run it in [flow-paths.md](flow-paths.md).

## From a flight to a number

1. Fly the dome and some unmoved ground around it, at least as wide as the dome is, and process the pictures with your
   drone mapping program.
2. Export the **elevation model** as a GeoTIFF with heights in metres, in degrees (WGS 84) or a UTM zone. Not the
   orthophoto, which is a picture without heights.
3. Upload it under **Elevation maps** as "Dome growth", with the time of the flight and its height accuracy.
4. After the first survey, a reviewer draws the dome's edge once, a little outside it. Only what lies inside counts.
5. From the second survey on, the volume and the growth appear.

A file can be up to 512 MB. Without the console, use `services/terrain/app.py import`; see its `--help`.

## Reading the numbers

| On the page | What it is |
|---|---|
| Volume since a date | The change since the first survey in use, not the dome's whole volume |
| Growth | The change since the survey before, divided by the days between |
| ± | 95 in 100 of the surveys' random height errors lie within it |
| Dome seen | How much of the outline both surveys cover. Growth is given from 80% on |

Before two surveys are compared, the later one is moved until the ground around the dome agrees (after Nuth and Kääb
2011). The page says by how much. What still differs on that ground gives the ± (after Rolstad et al. 2009). When too
little ground was covered, the page says the two could not be lined up, and the ± comes from the accuracy you gave.

**The ± holds random survey errors only.** It does not hold a wrong scale or a tilted or bowl-shaped model, which drone
surveys without ground control points often have. Measure a few control points on every flight, and be suspicious of a
change that looks like a plane or a bowl.

## When a survey is bad

Open its menu under **Elevation maps** and choose **Take out of use**, with the reason. It stays in the list, and the
volumes are worked out again without it. Deleting a survey removes its file for good.

## Limits

- Lava that flowed beyond the outline, or fell as rockfalls and flows, is not counted.
- The volume includes gas-filled space. It is not the volume of dense rock.
- Steam, shadow and overhanging rock leave gaps, which are left out and lower "Dome seen".
- Heights must use the same reference on every flight. A constant offset is removed when the surveys are lined up.

## The same over the API

```sh
curl -H "Authorization: Bearer $KALDERA_TOKEN" -H "Content-Type: image/tiff" --data-binary @dome.tif \
  "https://kaldera.example.org/api/terrain/v1/surveys?volcano=volcano1&kind=dome&title=Flight%2012&surveyed_at=2026-11-01T02:00:00Z&method=drone&accuracy_m=0.1"
curl -H "Authorization: Bearer $KALDERA_TOKEN" "https://kaldera.example.org/api/terrain/v1/volcanoes/volcano1/growth"
```
