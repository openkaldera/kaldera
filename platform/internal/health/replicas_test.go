package health

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestReplicaIncidents(t *testing.T) {
	ok, away := ReplicaState{Tables: 8}, errors.New("connection refused")
	for _, c := range []struct {
		name   string
		a, b   ReplicaState
		ea, eb error
		want   []string
	}{
		{"both well", ok, ok, nil, nil, nil},
		{"nothing created yet", ReplicaState{}, ReplicaState{}, nil, nil, nil},
		{"a little behind", ok, ReplicaState{Tables: 8, LagS: 300}, nil, nil, nil},
		{"one down", ok, ReplicaState{}, nil, away, []string{"database-replica b: this copy of ClickHouse does not answer"}},
		{"one read-only", ReplicaState{Tables: 8, ReadOnly: 8}, ok, nil, nil, []string{"database-replica a: this copy of ClickHouse is read-only"}},
		{"one far behind", ok, ReplicaState{Tables: 8, LagS: 3600}, nil, nil, []string{"database-replica b: this copy of ClickHouse is far behind"}},
		{"one empty", ok, ReplicaState{}, nil, nil, []string{"database-replica b: this copy of ClickHouse lacks tables"}},
		{"both down", ReplicaState{}, ReplicaState{}, away, away, []string{"database clickhouse: no copy of ClickHouse answers"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := &Replicas{Names: []string{"a", "b"}, Read: func(_ context.Context, n string) (ReplicaState, error) {
				if n == "a" {
					return c.a, c.ea
				}
				return c.b, c.eb
			}}
			now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
			for at := time.Duration(0); at < replicaGrace; at += replicasEvery {
				if got := r.Incidents(context.Background(), now.Add(at)); len(got) != 0 {
					t.Fatalf("after %s: %+v", at, got)
				}
			}
			var got []string
			for _, i := range r.Incidents(context.Background(), now.Add(replicaGrace)) {
				got = append(got, i.Root.Kind+" "+i.Root.ID+": "+i.Reason)
			}
			if len(got) != len(c.want) || len(got) > 0 && got[0] != c.want[0] {
				t.Fatalf("got %q, want %q", got, c.want)
			}
			c.a, c.b, c.ea, c.eb = ok, ok, nil, nil
			if got := r.Incidents(context.Background(), now.Add(replicaGrace+replicasEvery)); len(got) != 0 {
				t.Fatalf("after it recovered: %+v", got)
			}
		})
	}
	if (*Replicas)(nil).Incidents(context.Background(), time.Now()) != nil {
		t.Error("nil finds something")
	}
}
