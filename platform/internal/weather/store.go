package weather

import (
	"context"
	"embed"
	"io"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

type (
	tx = docstore.Tx
	// Store keeps the service's documents.
	Store = docstore.Store
)

func NewMemoryStore() Store { return docstore.NewMemory() }

//go:embed migrations/*.sql
var migrationFiles embed.FS

var schema = docstore.Schema{Service: "weather", Files: migrationFiles, MigrateLock: 0x77656130, WriteLock: 0x77656131}

func MigrateCommand(ctx context.Context, dsn, action string, out io.Writer) int {
	return schema.MigrateCommand(ctx, dsn, action, out)
}

func OpenPG(ctx context.Context, dsn, mode string) (*docstore.Postgres, error) {
	return schema.Open(ctx, dsn, mode)
}

// hourDoc is an hour as stored: with the volcano it belongs to.
type hourDoc struct {
	VolcanoID string `json:"volcano"`
	Hour
}

var (
	kForecasts = docstore.Kind{Table: "weather_forecasts"}
	kHours     = docstore.Kind{Table: "weather_hours", Cols: []string{"volcano", "sort_at"}, Order: "sort_at", Index: func(v any) map[string]string {
		h := v.(*hourDoc)
		return map[string]string{"volcano": h.VolcanoID, "sort_at": docstore.Stamp(h.At)}
	}}
)

func allForecasts(t tx) []*Forecast {
	var out []*Forecast
	t.List(kForecasts, docstore.Query{}, &out)
	return out
}

func getForecast(t tx, volcano string) *Forecast {
	f, ok := docstore.Get[Forecast](t, kForecasts, volcano)
	if !ok {
		api.NotFound("forecast of", volcano)
	}
	return f
}

// hoursOf are a volcano's hours in [from, to), earliest first.
func hoursOf(t tx, volcano string, from, to time.Time) []Hour {
	var docs []hourDoc
	t.List(kHours, docstore.Match("volcano", volcano).Between(from, to), &docs)
	slices.Reverse(docs)
	out := make([]Hour, len(docs))
	for i, d := range docs {
		out[i] = d.Hour
	}
	return out
}

func putHour(t tx, volcano string, h Hour) {
	t.Put(kHours, volcano+"/"+h.At.UTC().Format("2006-01-02T15"), &hourDoc{VolcanoID: volcano, Hour: h})
}
