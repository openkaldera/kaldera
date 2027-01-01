package webhooks

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/platform/internal/version"
)

const (
	sendTimeout = 10 * time.Second
	// lease is how long a claimed delivery is left to the replica that took it.
	lease       = 2 * time.Minute
	atOnce      = 32
	perEndpoint = 4
	maxResponse = 2 << 10
	// stopAfter is how long an endpoint may fail without one success before it is turned off.
	stopAfter = 5 * 24 * time.Hour
)

var errAddress = errors.New("the address is inside the platform's network, which is not allowed here")

// never are public-looking ranges that reach no public host.
var never = []netip.Prefix{netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("64:ff9b::/96"), netip.MustParsePrefix("2002::/16")}

// reachable is the guard against an endpoint that points back into the platform. It sees the address a name resolved
// to, at the moment of the connection.
func (s *Service) reachable(a netip.Addr, secure bool) error {
	a = a.Unmap()
	for _, p := range s.Private {
		if p.Contains(a) {
			return nil
		}
	}
	if !a.IsGlobalUnicast() || a.IsPrivate() {
		return errAddress
	}
	for _, p := range never {
		if p.Contains(a) {
			return errAddress
		}
	}
	if !secure {
		return errors.New("the address must use https")
	}
	return nil
}

func (s *Service) client(secure bool) *http.Client {
	d := &net.Dialer{Timeout: 5 * time.Second, Control: func(_, address string, _ syscall.RawConn) error {
		ap, err := netip.ParseAddrPort(address)
		if err != nil {
			return err
		}
		return s.reachable(ap.Addr(), secure)
	}}
	return &http.Client{Timeout: sendTimeout, Transport: &http.Transport{DialContext: d.DialContext, TLSHandshakeTimeout: 5 * time.Second, MaxIdleConnsPerHost: perEndpoint,
		IdleConnTimeout: time.Minute, ForceAttemptHTTP2: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

type job struct {
	d *Delivery
	e *Endpoint
}

// claim takes due deliveries, leaving alone the endpoints that already have enough on their way. Each endpoint is asked
// for by itself, so one with a long queue does not hold up the others.
func (s *Service) claim(ctx context.Context, flying map[string]int, room int) ([]job, error) {
	due := func(t tx, endpoint string, limit int) []*Delivery {
		q := docstore.Match("status", pending, "endpoint_id", endpoint)
		q.Due, q.Limit = &docstore.Due{Col: "next_at", By: docstore.Stamp(s.now())}, limit
		var list []*Delivery
		t.List(kDeliveries, q, &list)
		return list
	}
	idle := false
	err := s.Store.Read(ctx, func(t tx) error {
		idle = len(due(t, "", 1)) == 0
		return nil
	})
	if err != nil || idle {
		return nil, err
	}
	var out []job
	err = s.Store.Write(ctx, func(t tx) error {
		out = nil
		until := s.now().Add(lease)
		for _, e := range allEndpoints(t) {
			if !e.Active || s.Exercise {
				for _, d := range due(t, e.ID, 500) {
					d.Status, d.NextAt = cancelled, nil
					t.Put(kDeliveries, d.ID, d)
				}
				continue
			}
			n := min(perEndpoint-flying[e.ID], room-len(out))
			if n <= 0 {
				continue
			}
			for _, d := range due(t, e.ID, n) {
				d.NextAt = &until
				t.Put(kDeliveries, d.ID, d)
				out = append(out, job{d, e})
			}
		}
		return nil
	})
	return out, err
}

// attempt sends one delivery once.
func (s *Service) attempt(ctx context.Context, clients map[bool]*http.Client, j job) Attempt {
	now := s.now()
	a := Attempt{At: now}
	secret, err := s.Sealer.Open(j.e.Secret, j.e.ID)
	if err != nil {
		a.Error = "the endpoint's secret cannot be read: " + err.Error()
		return a
	}
	body := []byte(j.d.Body)
	sig := Sign(secret, j.d.EventID, now, body)
	if j.e.OldUntil != nil && now.Before(*j.e.OldUntil) {
		if old, err := s.Sealer.Open(j.e.OldSecret, j.e.ID); err == nil {
			sig += " " + Sign(old, j.d.EventID, now, body)
		}
	}
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, j.e.URL, bytes.NewReader(body))
	if err != nil {
		a.Error = "the address cannot be used"
		return a
	}
	req.Header.Set("Content-Type", "application/cloudevents+json")
	req.Header.Set("User-Agent", "Kaldera-Webhooks/"+version.Release())
	req.Header.Set("webhook-id", j.d.EventID)
	req.Header.Set("webhook-timestamp", strconv.FormatInt(now.Unix(), 10))
	req.Header.Set("webhook-signature", sig)
	began := time.Now()
	res, err := clients[req.URL.Scheme == "https"].Do(req)
	a.DurationMS = time.Since(began).Milliseconds()
	if err != nil {
		a.Error = reason(err)
		return a
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, maxResponse))
	a.Status, a.Response = res.StatusCode, strings.ToValidUTF8(strings.ReplaceAll(string(b), "\x00", ""), "")
	switch {
	case res.StatusCode >= 300 && res.StatusCode < 400:
		a.Error = "it answered with a redirect, which is not followed"
	case res.StatusCode >= 400:
		a.Error = fmt.Sprintf("it answered %d", res.StatusCode)
	}
	return a
}

// reason says why there was no answer, without the address, which may hold a key.
func reason(err error) string {
	var dns *net.DNSError
	switch {
	case errors.Is(err, errAddress):
		return errAddress.Error()
	case errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled):
		return fmt.Sprintf("no answer within %d seconds", int(sendTimeout.Seconds()))
	case errors.As(err, &dns):
		return "the name of the host was not found"
	case errors.Is(err, syscall.ECONNREFUSED):
		return "the connection was refused"
	}
	for e := err; e != nil; e = errors.Unwrap(e) {
		err = e
	}
	m := err.Error()
	for len(m) > 300 || !utf8.ValidString(m) {
		m = m[:min(len(m)-1, 300)]
	}
	return m
}

// record writes what became of a try, and turns the endpoint off when it is gone or has failed for too long.
func (s *Service) record(ctx context.Context, j job, a Attempt) error {
	return s.Store.Write(ctx, func(t tx) error {
		d, ok := docstore.Get[Delivery](t, kDeliveries, j.d.ID)
		if !ok {
			return nil
		}
		now, good := s.now(), a.Error == ""
		d.Attempts = append(d.Attempts, a)
		if n := len(d.Attempts); n > keepAttempts {
			d.Attempts = d.Attempts[n-keepAttempts:]
		}
		d.Tries++
		switch {
		case good:
			d.Status, d.NextAt = delivered, nil
		case d.Tries > len(waits):
			d.Status, d.NextAt = failed, nil
		default:
			next := now.Add(waits[d.Tries-1])
			d.Status, d.NextAt = pending, &next
		}
		e, ok := docstore.Get[Endpoint](t, kEndpoints, d.EndpointID)
		if !ok {
			return nil
		}
		was := *e
		if good {
			e.LastSuccessAt, e.FailingSince, e.LastError = &a.At, nil, ""
		} else {
			e.LastError = a.Error
			if e.FailingSince == nil {
				e.FailingSince = &a.At
			}
			switch {
			case !e.Active:
			case a.Status == http.StatusGone:
				e.Active, e.Stopped = false, "the address answered 410 Gone"
			case now.Sub(*e.FailingSince) >= stopAfter:
				e.Active, e.Stopped = false, "nothing was delivered for five days"
			}
			if was.Active && !e.Active {
				d.Status, d.NextAt = failed, nil
				slog.Warn("webhooks: endpoint turned off", "endpoint", e.ID, "reason", e.Stopped)
			}
		}
		t.Put(kDeliveries, d.ID, d)
		t.Put(kEndpoints, e.ID, e)
		return nil
	})
}

// Run sends what is due until the context ends, and lets go of old deliveries.
func (s *Service) Run(ctx context.Context) {
	clients := map[bool]*http.Client{true: s.client(true), false: s.client(false)}
	var mu sync.Mutex
	var wg sync.WaitGroup
	flying, total := map[string]int{}, 0
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	swept := time.Time{}
	for {
		mu.Lock()
		now, room := make(map[string]int, len(flying)), atOnce-total
		for k, v := range flying {
			now[k] = v
		}
		mu.Unlock()
		if room > 0 {
			jobs, err := s.claim(ctx, now, room)
			if err != nil && ctx.Err() == nil {
				slog.Warn("webhooks: reading what is due", "err", err)
			}
			mu.Lock()
			for _, j := range jobs {
				flying[j.e.ID]++
				total++
			}
			mu.Unlock()
			for _, j := range jobs {
				wg.Add(1)
				go func() {
					defer wg.Done()
					a := s.attempt(context.WithoutCancel(ctx), clients, j)
					if err := s.record(context.WithoutCancel(ctx), j, a); err != nil {
						slog.Warn("webhooks: recording a delivery", "delivery", j.d.ID, "err", err)
					}
					mu.Lock()
					flying[j.e.ID]--
					total--
					mu.Unlock()
					s.nudge()
				}()
			}
		}
		if time.Since(swept) > time.Hour {
			swept = time.Now()
			if err := s.sweep(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("webhooks: removing old deliveries", "err", err)
			}
		}
		select {
		case <-ctx.Done():
			wg.Wait()
			return
		case <-tick.C:
		case <-s.wake:
		}
	}
}

func (s *Service) sweep(ctx context.Context) error {
	for ctx.Err() == nil {
		n := 0
		err := s.Store.Write(ctx, func(t tx) error {
			var old []*Delivery
			t.List(kDeliveries, docstore.Query{To: docstore.Stamp(s.now().Add(-keepDeliveries)), Limit: 500}, &old)
			n = len(old)
			t.Del(kDeliveries, idsOf(old)...)
			return nil
		})
		if err != nil || n < 500 {
			return err
		}
	}
	return ctx.Err()
}
