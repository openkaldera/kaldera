package ingest

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/stations"
	"github.com/openkaldera/kaldera/platform/internal/telemetry"
)

func registry(t *testing.T) *stations.Registry {
	t.Helper()
	return stations.New(stations.Station{ID: "ST01", Channels: []wire.Channel{{ID: "tilt-x", Unit: "urad"}}})
}

func good(now time.Time, seq uint64) wire.Observation {
	return wire.Observation{StationID: "ST01", ChannelID: "tilt-x", Seq: seq, Time: now, Value: 1.5, Unit: "urad"}
}

func TestValidateSplitsGoodAndBadItems(t *testing.T) {
	now := time.Date(2026, 10, 16, 12, 0, 0, 0, time.UTC)
	bad := []wire.Observation{
		{StationID: "ST02", ChannelID: "tilt-x", Seq: 1, Time: now, Unit: "urad"}, // station mismatch
		{StationID: "ST01", ChannelID: "tilt-x", Seq: 0, Time: now, Unit: "urad"}, // zero seq
		{StationID: "ST01", ChannelID: "tilt-x", Seq: 2, Time: now, Value: math.NaN(), Unit: "urad"},
		{StationID: "ST01", ChannelID: "nope", Seq: 3, Time: now, Unit: "urad"}, // unknown channel
		{StationID: "ST01", ChannelID: "tilt-x", Seq: 4, Time: now, Unit: "mm"}, // unit mismatch
		{StationID: "ST01", ChannelID: "tilt-x", Seq: 5, Time: now.AddDate(-1, 0, 0), Unit: "urad"},
		{StationID: "ST01", ChannelID: "tilt-x", Seq: 6, Time: now.Add(time.Hour), Unit: "urad"},
	}
	b := wire.Batch{StationID: "ST01", BatchID: "b1", Items: append([]wire.Observation{good(now, 7)}, bad...)}

	res, err := Validate(b, registry(t), now)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Valid) != 1 || res.Valid[0].Seq != 7 {
		t.Fatalf("valid = %+v", res.Valid)
	}
	if len(res.Invalid) != len(bad) {
		t.Fatalf("invalid = %d, want %d", len(res.Invalid), len(bad))
	}
	for _, d := range res.Invalid {
		if d.Reason == "" {
			t.Fatalf("dead letter without reason: %+v", d)
		}
		if _, err := telemetry.MarshalDeadLetter(d); err != nil {
			t.Fatalf("dead letter does not encode: %v", err)
		}
	}
}

func TestRejectionsAreCountedByReasonAndChannel(t *testing.T) {
	now := time.Date(2026, 10, 16, 12, 0, 0, 0, time.UTC)
	b := wire.Batch{StationID: "ST01", Items: []wire.Observation{good(now, 1)}}
	for i := range 3 {
		o := good(now, uint64(i+2))
		o.Unit = "mm"
		b.Items = append(b.Items, o)
	}
	late := good(now.Add(time.Hour), 9)
	b.Items = append(b.Items, late)
	for i := range 40 {
		o := good(now, uint64(i+10))
		o.ChannelID = "nope-" + string(rune('a'+i))
		b.Items = append(b.Items, o)
	}
	res, err := Validate(b, registry(t), now)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Rejections) != maxRejections || len(res.Invalid) != 44 {
		t.Fatalf("%d kinds of %d rejected", len(res.Rejections), len(res.Invalid))
	}
	u, l, n := res.Rejections[0], res.Rejections[1], res.Rejections[2]
	if u.Reason != "unit_mismatch" || u.ChannelID != "tilt-x" || u.Count != 3 || !strings.Contains(u.Detail, `"mm"`) {
		t.Errorf("unit: %+v", u)
	}
	if l.Reason != "time_out_of_range" || l.Count != 1 || n.Reason != "unknown_channel" || n.ChannelID != "nope-a" {
		t.Errorf("time %+v, channel %+v", l, n)
	}
}

func TestDeadLetterKeepsNonFiniteValueAsText(t *testing.T) {
	d := telemetry.DeadLetter{Reason: "non-finite value", Observation: wire.Observation{StationID: "ST01", Value: math.Inf(1)}}
	b, err := telemetry.MarshalDeadLetter(d)
	if err != nil {
		t.Fatal(err)
	}
	var back struct {
		ValueText string `json:"value_text"`
	}
	if err := json.Unmarshal(b, &back); err != nil || back.ValueText != "+Inf" {
		t.Fatalf("value_text = %q, %v", back.ValueText, err)
	}
}

func TestValidateRejectsWholeBatchLimits(t *testing.T) {
	now := time.Now()
	if _, err := Validate(wire.Batch{}, registry(t), now); err != ErrEmptyStation {
		t.Fatalf("empty station: %v", err)
	}
	items := make([]wire.Observation, MaxItemsPerBatch+1)
	_, err := Validate(wire.Batch{StationID: "ST01", Items: items}, registry(t), now)
	if err == nil || !strings.Contains(err.Error(), "item limit") {
		t.Fatalf("oversized batch: %v", err)
	}
}
