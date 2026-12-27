package migrate

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"regexp"
)

// Cluster returns the name of the ClickHouse cluster whose servers replicate each other, from the server's "cluster"
// macro, or "" for a single server.
func Cluster(ctx context.Context, db CHExecer) (string, error) {
	out, err := db.Query(ctx, `SELECT substitution FROM system.macros WHERE macro = 'cluster'`, nil)
	if err != nil {
		return "", err
	}
	if out = bytes.TrimSpace(out); len(out) == 0 {
		return "", nil
	}
	var row struct {
		Cluster string `json:"substitution"`
	}
	if err := json.Unmarshal(out, &row); err != nil {
		return "", fmt.Errorf("migrate: read the cluster macro: %w", err)
	}
	if !clusterRe.MatchString(row.Cluster) {
		return "", fmt.Errorf("migrate: invalid cluster name %q", row.Cluster)
	}
	return row.Cluster, nil
}

var (
	clusterRe = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)
	ddlRe     = regexp.MustCompile(`(?im)^(\s*(?:CREATE TABLE|CREATE VIEW|CREATE MATERIALIZED VIEW|DROP TABLE|DROP VIEW)(?: IF (?:NOT )?EXISTS)?\s+[\w.]+)`)
	engineRe  = regexp.MustCompile(`(?i)(\bENGINE\s*=\s*)(\w*MergeTree\b)`)
)

// replicated turns a statement written for one server into one that every server of the cluster runs, with tables that
// replicate each other. ALTER needs nothing: a replicated table passes it on.
func replicated(sql, cluster string) string {
	if cluster == "" {
		return sql
	}
	sql = ddlRe.ReplaceAllString(sql, "${1} ON CLUSTER '"+cluster+"'")
	return engineRe.ReplaceAllString(sql, "${1}Replicated${2}")
}
