package main

import "testing"

func TestExerciseCopySimulatesEveryChannel(t *testing.T) {
	t.Setenv("KALDERA_EXERCISE", "true")
	t.Setenv("BROADCAST_PROVIDERS", "email=smtp")
	if ps, err := providers(true); err != nil || len(ps) != 0 {
		t.Fatalf("%d providers, %v", len(ps), err)
	}
}
