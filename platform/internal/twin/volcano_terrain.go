package twin

import (
	"math"
	"strconv"
)

// VolcanoTerrain is the ground around a volcano's summit; Terrain is null when the deployment has no elevation tiles
// for the area. Name says what the tiles are, as written in name.txt beside them.
type VolcanoTerrain struct {
	Origin  GeoPoint `json:"origin"`
	Name    string   `json:"name"`
	Terrain *Terrain `json:"terrain"`
}

const (
	maxTerrainHalfKm = 30.0
	maxTerrainCols   = 601
)

// getVolcanoTerrain samples the elevation tiles on a square grid around the summit, as finely as a 3-D view asks for.
func (s *Service) getVolcanoTerrain(c *volcanoCall) (int, any, error) {
	half, cols := 8.0, 161
	q := c.r.URL.Query()
	if v := q.Get("half_km"); v != "" {
		f, err := strconv.ParseFloat(v, 64)
		if err != nil || math.IsNaN(f) || f < 0.5 || f > maxTerrainHalfKm {
			return 0, nil, fail(400, "half_km is a number from 0.5 to 30")
		}
		half = f
	}
	if v := q.Get("cols"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 2 || n > maxTerrainCols {
			return 0, nil, fail(400, "cols is a whole number from 2 to 601")
		}
		cols = n
	}
	summit := summitOf(c.volcano)
	if summit == nil {
		return 0, nil, fail(422, "the volcano has no summit position in the registry")
	}
	out := VolcanoTerrain{Origin: *summit}
	if s.DEM != nil {
		out.Name, out.Terrain = s.DEM.Name, s.DEM.grid(summit.Lat, summit.Lon, half*1000, cols)
	}
	return 200, out, nil
}
