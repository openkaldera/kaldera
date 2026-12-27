package migrate

import "testing"

func TestReplicated(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"-- CREATE TABLE in a comment\nCREATE TABLE IF NOT EXISTS a\n(\n  x UInt8\n)\nENGINE = ReplacingMergeTree(at)\nORDER BY x",
			"-- CREATE TABLE in a comment\nCREATE TABLE IF NOT EXISTS a ON CLUSTER 'main'\n(\n  x UInt8\n)\nENGINE = ReplicatedReplacingMergeTree(at)\nORDER BY x"},
		{"CREATE TABLE IF NOT EXISTS a (x UInt8) ENGINE = MergeTree ORDER BY x",
			"CREATE TABLE IF NOT EXISTS a ON CLUSTER 'main' (x UInt8) ENGINE = ReplicatedMergeTree ORDER BY x"},
		{"DROP TABLE IF EXISTS a", "DROP TABLE IF EXISTS a ON CLUSTER 'main'"},
		{"ALTER TABLE a ADD COLUMN IF NOT EXISTS y UInt8", "ALTER TABLE a ADD COLUMN IF NOT EXISTS y UInt8"},
	} {
		if got := replicated(c.in, "main"); got != c.want {
			t.Errorf("got %q\nwant %q", got, c.want)
		}
		if got := replicated(c.in, ""); got != c.in {
			t.Errorf("a single server got %q", got)
		}
	}
}
