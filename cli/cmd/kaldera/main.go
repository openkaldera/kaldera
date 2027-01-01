// Command kaldera administers an installation from a terminal, through the same API as the console
// (docs/operations/command-line.md).
package main

import (
	"context"
	"os"
	"os/signal"

	"github.com/openkaldera/kaldera/cli/internal/command"
)

var version = "dev"

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	code := command.Run(ctx, command.System(version), os.Args[1:])
	stop()
	os.Exit(code)
}
