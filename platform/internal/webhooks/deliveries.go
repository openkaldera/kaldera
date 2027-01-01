package webhooks

import (
	"context"
	"crypto/sha256"
	"encoding/base32"
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	pending   = "pending"
	delivered = "delivered"
	failed    = "failed"
	cancelled = "cancelled"

	// keepDeliveries is how long a delivery can be looked up and sent again.
	keepDeliveries = 14 * 24 * time.Hour
	keepAttempts   = 20
)

// waits are the pauses before each new try; after the last the delivery has failed.
var waits = []time.Duration{10 * time.Second, time.Minute, 5 * time.Minute, 30 * time.Minute, 2 * time.Hour, 6 * time.Hour, 12 * time.Hour, 24 * time.Hour}

// Attempt is one try: the answer's status, or why there was none.
type Attempt struct {
	At         time.Time `json:"at"`
	Status     int       `json:"status"`
	DurationMS int64     `json:"duration_ms"`
	Error      string    `json:"error"`
	// Response is the start of the answer's body.
	Response string `json:"response"`
}

// Delivery is one event on its way to one endpoint.
type Delivery struct {
	ID         string     `json:"id"`
	EndpointID string     `json:"endpoint_id"`
	EventID    string     `json:"event_id"`
	EventType  string     `json:"event_type"`
	Subject    string     `json:"subject"`
	CreatedAt  time.Time  `json:"created_at"`
	Status     string     `json:"status"`
	NextAt     *time.Time `json:"next_at"`
	// Tries counts since the delivery was made or last sent again by a person.
	Tries    int       `json:"tries"`
	Attempts []Attempt `json:"attempts"`
	// Body is the event exactly as it is sent and signed.
	Body string `json:"body"`
}

var kDeliveries = docstore.Kind{Table: "webhooks_deliveries", Cols: []string{"endpoint_id", "status", "event_type", "next_at", "sort_at"}, Order: "sort_at",
	Index: func(v any) map[string]string {
		d := v.(*Delivery)
		next := ""
		if d.NextAt != nil {
			next = docstore.Stamp(*d.NextAt)
		}
		return map[string]string{"endpoint_id": d.EndpointID, "status": d.Status, "event_type": d.EventType, "next_at": next, "sort_at": cursor(d)}
	}}

func cursor(d *Delivery) string { return docstore.Stamp(d.CreatedAt) + " " + d.ID }

func idsOf(list []*Delivery) []string {
	out := make([]string, len(list))
	for i, d := range list {
		out[i] = d.ID
	}
	return out
}

type deliveryOut struct {
	Name string `json:"name"`
	*Delivery
	Body json.RawMessage `json:"body,omitempty"`
}

func (d *Delivery) out(body bool) deliveryOut {
	o := deliveryOut{Name: resname.MustBuild("webhook_delivery", d.ID), Delivery: d}
	if body {
		o.Body = json.RawMessage(d.Body)
	}
	return o
}

// deliveryID is the same for the same event and endpoint, so an event read twice is sent once.
func deliveryID(endpoint, event string) string {
	sum := sha256.Sum256([]byte(endpoint + "|" + event))
	return "wd-" + strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(sum[:10]))
}

func (s *Service) deliver(t tx, e *Endpoint, ev Event, now time.Time) *Delivery {
	id := deliveryID(e.ID, ev.ID)
	if d, ok := docstore.Get[Delivery](t, kDeliveries, id); ok {
		return d
	}
	body, err := json.Marshal(ev)
	docstore.Fail(err)
	d := &Delivery{ID: id, EndpointID: e.ID, EventID: ev.ID, EventType: ev.Type, Subject: ev.Subject, CreatedAt: now, Status: pending, NextAt: &now,
		Attempts: []Attempt{}, Body: string(body)}
	t.Add(kDeliveries, id, d)
	return d
}

// offer makes the deliveries of events to the endpoints that want them.
func (s *Service) offer(t tx, now time.Time, evs ...Event) {
	var list []*Endpoint
	for _, ev := range evs {
		if !known(ev.Type) {
			continue
		}
		if list == nil {
			list = allEndpoints(t)
		}
		f := factsOf(ev)
		for _, e := range list {
			if e.Active && e.wants(ev.Type, f) {
				s.deliver(t, e, ev, now)
			}
		}
	}
}

// Offer takes an event from the platform.
func (s *Service) Offer(ctx context.Context, ev Event) error {
	if !known(ev.Type) {
		return nil
	}
	err := s.Store.Write(ctx, func(t tx) error {
		s.offer(t, s.now(), ev)
		return nil
	})
	if err == nil {
		s.nudge()
	}
	return err
}

func (s *Service) deliveryRoutes(mux *http.ServeMux) {
	s.handle(mux, "GET /v1/deliveries", pRead, func(c *call) {
		limit := 50
		if v := c.Query("limit"); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 || n > 200 {
				api.BadField("limit", "limit must be between 1 and 200")
			}
			limit = n
		}
		status := c.Query("status")
		if status != "" && !slices.Contains([]string{pending, delivered, failed, cancelled}, status) {
			api.BadField("status", "status must be pending, delivered, failed or cancelled")
		}
		q := docstore.Match("endpoint_id", c.Query("endpoint"), "status", status).Top(limit)
		q.Before = c.Query("before")
		var list []*Delivery
		c.read(func(t tx) { t.List(kDeliveries, q, &list) })
		out, next := make([]deliveryOut, len(list)), ""
		for i, d := range list {
			out[i] = d.out(false)
		}
		if len(list) == limit {
			next = cursor(list[limit-1])
		}
		c.Reply(200, map[string]any{"deliveries": out, "next": next})
	})
	s.handle(mux, "GET /v1/deliveries/{id}", pRead, func(c *call) {
		var d *Delivery
		c.read(func(t tx) { d = mustDelivery(t, c.Path("id")) })
		c.Reply(200, d.out(true))
	})
	s.handle(mux, "POST /v1/endpoints/{id}/ping", pSend, func(c *call) {
		var d *Delivery
		c.write(func(t tx) {
			e := mustEndpoint(t, c.Path("id"))
			if !e.Active {
				api.Refuse(apierr.Conflict, "the endpoint is off; turn it on first")
			}
			id := api.NewID("ping")
			d = s.deliver(t, e, Event{SpecVersion: "1.0", ID: s.Region + "-" + id, Source: "kaldera/" + s.Region + "/webhooks", Type: pingType, Subject: e.ID, Time: c.Now,
				DataContentType: "application/json", Region: s.Region, Data: json.RawMessage(`{"message":"A test from Kaldera."}`)}, c.Now)
		})
		s.nudge()
		c.Audit("ping", resname.MustBuild("webhook_endpoint", d.EndpointID))
		c.Reply(202, d.out(true))
	})
	s.handle(mux, "POST /v1/deliveries/{id}/redeliver", pSend, func(c *call) {
		var d *Delivery
		c.write(func(t tx) {
			d = mustDelivery(t, c.Path("id"))
			if e := mustEndpoint(t, d.EndpointID); !e.Active {
				api.Refuse(apierr.Conflict, "the endpoint is off; turn it on first")
			}
			d.Status, d.NextAt, d.Tries = pending, &c.Now, 0
			t.Put(kDeliveries, d.ID, d)
		})
		s.nudge()
		o := d.out(true)
		c.Audit("redeliver", o.Name)
		c.Reply(202, o)
	})
}

func mustDelivery(t tx, id string) *Delivery {
	d, ok := docstore.Get[Delivery](t, kDeliveries, id)
	if !ok {
		api.NotFound("delivery")
	}
	return d
}
