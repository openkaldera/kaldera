package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/segmentio/kafka-go"

	"github.com/openkaldera/kaldera/platform/internal/kafkaconn"
	"github.com/openkaldera/kaldera/platform/internal/webhooks"
)

var topics = []string{"event.catalog.v1", "assessment.v1"}

// consume follows the events service's topics in a consumer group, committing each message once its deliveries are
// stored; a message that cannot be stored is tried again.
func consume(ctx context.Context, svc *webhooks.Service, brokers []string, group string) {
	dialer, err := kafkaconn.Dialer()
	if err != nil {
		slog.Error("webhooks: kafka", "err", err)
		return
	}
	r := kafka.NewReader(kafka.ReaderConfig{Brokers: brokers, GroupID: group, GroupTopics: topics, Dialer: dialer, MaxBytes: 4 << 20,
		StartOffset: kafka.LastOffset, CommitInterval: 0})
	defer r.Close()
	for {
		m, err := r.FetchMessage(ctx)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			slog.Warn("webhooks: kafka fetch", "err", err)
			time.Sleep(5 * time.Second)
			continue
		}
		var ev webhooks.Event
		if json.Unmarshal(m.Value, &ev) != nil || ev.ID == "" || ev.Type == "" {
			slog.Warn("webhooks: skipping a message that is not an event", "topic", m.Topic, "offset", m.Offset)
		} else {
			for ctx.Err() == nil {
				if err := svc.Offer(ctx, ev); err == nil {
					break
				} else {
					slog.Warn("webhooks: storing an event's deliveries", "event", ev.ID, "err", err)
					time.Sleep(5 * time.Second)
				}
			}
		}
		if err := r.CommitMessages(ctx, m); err != nil && ctx.Err() == nil {
			slog.Warn("webhooks: kafka commit", "err", err)
		}
	}
}
