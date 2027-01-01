// Package command is the kaldera program: its commands, what they print and what they ask.
package command

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

// Env is what the program has around it.
type Env struct {
	Version string
	In      io.Reader
	Out     io.Writer
	Err     io.Writer
	// Interactive: somebody can answer a question. Terminal: the output goes to a screen.
	Interactive bool
	Terminal    bool
	Getenv      func(string) string
	Store       client.Store
	OpenBrowser func(url string) error
	Now         func() time.Time
}

// System is the real surroundings.
func System(version string) *Env {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	return &Env{
		Version: version, In: os.Stdin, Out: os.Stdout, Err: os.Stderr,
		Interactive: isTerminal(os.Stdin) && isTerminal(os.Stderr), Terminal: isTerminal(os.Stdout),
		Getenv: os.Getenv, Store: client.Store{Path: filepath.Join(dir, "kaldera", "credentials.json")},
		OpenBrowser: openBrowser, Now: time.Now,
	}
}

func isTerminal(f *os.File) bool {
	st, err := f.Stat()
	return err == nil && st.Mode()&os.ModeCharDevice != 0
}

func openBrowser(url string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", url).Run()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Run()
	default:
		return exec.Command("xdg-open", url).Run()
	}
}

// app is one run of one command.
type app struct {
	*Env
	flags     *flag.FlagSet
	url       string
	json      bool
	yes       bool
	allowHTTP bool
	logReqs   bool
	input     *bufio.Reader
}

type action func(ctx context.Context, args []string) error

type spec struct {
	name  string
	args  string
	short string
	// long adds to the command's help.
	long  string
	setup func(a *app) action
}

func commands() []spec {
	return []spec{
		{"login", "[address]", "Sign in through the browser", loginHelp, login},
		{"logout", "", "End the sign-in and forget it", "", logout},
		{"whoami", "", "Who is signed in, and where", "", whoami},
		{"stations list", "", "Every station and whether it reports", "", stationsList},
		{"stations status", "<station>", "One station: its agent, programs and computer", "", stationsStatus},
		{"logs", "[station]", "Log lines of a station or of the platform's services", logsHelp, logs},
		{"waveforms list", "[station or stream...]", "What the waveform archive holds, and its gaps", waveformsListHelp, waveformsList},
		{"waveforms download", "<station or stream...>", "Save waveforms as daily files", waveformsDownloadHelp, waveformsDownload},
		{"alarms list", "", "Alarms, the most urgent first", "", alarmsList},
		{"alarms show", "<id>", "One alarm with its history", "", alarmsShow},
		{"alarms ack", "<id>", "Acknowledge an alarm, which stops the paging", "", alarmsAck},
		{"tokens list", "", "Tokens of stations, gateways and services", "", tokensList},
		{"tokens issue", "<station, gateway or service>", "Issue a token; it is shown once", tokensHelp, tokensIssue},
		{"tokens revoke", "<id>", "Stop a token from working", "", tokensRevoke},
		{"releases list", "", "Builds of the station agent, or of programs", "", releasesList},
		{"releases publish", "<file>", "Upload a signed build", releasesHelp, releasesPublish},
		{"api", "[method] <service/path>", "Call any operation of the API", apiHelp, api},
		{"api list", "[words]", "Find an operation of the API", "", apiList},
		{"version", "", "The version of this program", "", version},
	}
}

// errUsage is a command typed wrongly.
type errUsage struct{ text string }

func (e errUsage) Error() string { return e.text }

func usagef(format string, args ...any) error { return errUsage{fmt.Sprintf(format, args...)} }

// Run runs the command in args and returns the exit status: 0, 1 when it failed, 2 when it was typed wrongly.
func Run(ctx context.Context, env *Env, args []string) int {
	if len(args) == 0 {
		overview(env.Out, "")
		return 0
	}
	if args[0] == "help" || args[0] == "-h" || args[0] == "--help" {
		return help(env, args[1:])
	}
	if args[0] == "--version" {
		args = []string{"version"}
	}
	c, rest, ok := find(args)
	if !ok {
		if group(args[0]) {
			overview(env.Err, args[0])
		} else {
			fmt.Fprintf(env.Err, "kaldera: no command %q; kaldera help lists them\n", args[0])
		}
		return 2
	}
	a := &app{Env: env, flags: flag.NewFlagSet(c.name, flag.ContinueOnError), input: bufio.NewReader(env.In)}
	a.flags.SetOutput(io.Discard)
	run := c.setup(a)
	a.common()
	pos, err := parse(a.flags, rest)
	if errors.Is(err, flag.ErrHelp) {
		describe(env.Out, c, a.flags)
		return 0
	}
	if err != nil {
		err = errUsage{err.Error()}
	} else {
		err = run(ctx, pos)
	}
	var wrong errUsage
	var refused *client.Error
	switch {
	case err == nil:
		return 0
	case errors.As(err, &wrong):
		fmt.Fprintf(env.Err, "kaldera %s: %s\nusage: kaldera %s\n", c.name, clean(wrong.text), strings.TrimSpace(c.name+" "+c.args))
		return 2
	case ctx.Err() != nil:
		fmt.Fprintln(env.Err)
		return 130
	case errors.As(err, &refused) && refused.Status == 401:
		next := "Sign in again with: kaldera login"
		if env.Getenv("KALDERA_TOKEN") != "" {
			next = "The token is the one in KALDERA_TOKEN."
		}
		fmt.Fprintf(env.Err, "kaldera: %s\n%s\n", clean(err.Error()), next)
	case client.IsCode(err, "mfa_required"):
		fmt.Fprintln(env.Err, "kaldera: this needs a second factor from the last 10 minutes; run kaldera login, then try again")
	default:
		fmt.Fprintf(env.Err, "kaldera: %s\n", clean(err.Error()))
	}
	return 1
}

func (a *app) common() {
	a.flags.StringVar(&a.url, "url", "", "`address` of the console, instead of the one signed in to last")
	a.flags.BoolVar(&a.json, "json", false, "print JSON")
	a.flags.BoolVar(&a.yes, "yes", false, "do not ask before a change that cannot be undone")
	a.flags.BoolVar(&a.allowHTTP, "allow-http", false, "accept an address without encryption")
	a.flags.BoolVar(&a.logReqs, "log-requests", false, "have the platform log every request, to see them in the console under Developer, Requests")
}

// find takes the command with the longest name that args start with.
func find(args []string) (c spec, rest []string, ok bool) {
	longest := 0
	for _, s := range commands() {
		w := strings.Fields(s.name)
		if len(w) > longest && len(w) <= len(args) && strings.Join(args[:len(w)], " ") == s.name {
			c, longest = s, len(w)
		}
	}
	return c, args[longest:], longest > 0
}

func group(word string) bool {
	for _, s := range commands() {
		if strings.HasPrefix(s.name, word+" ") {
			return true
		}
	}
	return false
}

// parse reads flags before and after the arguments; "--" ends the flags.
func parse(fs *flag.FlagSet, args []string) ([]string, error) {
	pos := []string{}
	for {
		if err := fs.Parse(args); err != nil {
			return nil, err
		}
		rest := fs.Args()
		if n := len(args) - len(rest); n > 0 && args[n-1] == "--" {
			return append(pos, rest...), nil
		}
		if len(rest) == 0 {
			return pos, nil
		}
		pos, args = append(pos, rest[0]), rest[1:]
	}
}

func help(env *Env, args []string) int {
	if len(args) == 0 {
		overview(env.Out, "")
		return 0
	}
	if c, _, ok := find(args); ok {
		a := &app{Env: env, flags: flag.NewFlagSet(c.name, flag.ContinueOnError)}
		c.setup(a)
		a.common()
		describe(env.Out, c, a.flags)
		return 0
	}
	if group(args[0]) {
		overview(env.Out, args[0])
		return 0
	}
	fmt.Fprintf(env.Err, "kaldera: no command %q; kaldera help lists them\n", args[0])
	return 2
}

func overview(w io.Writer, only string) {
	if only == "" {
		fmt.Fprint(w, "kaldera administers a Kaldera installation from the terminal.\n\n")
	}
	rows := [][]string{}
	for _, c := range commands() {
		if only == "" || strings.HasPrefix(c.name+" ", only+" ") {
			rows = append(rows, []string{"  kaldera " + strings.TrimSpace(c.name+" "+c.args), c.short})
		}
	}
	table(w, nil, rows)
	fmt.Fprint(w, "\nkaldera help <command> shows its options. Every command takes --json, --url and --yes.\n")
}

func describe(w io.Writer, c spec, fs *flag.FlagSet) {
	fmt.Fprintf(w, "%s\n\nusage: %s\n\n", c.short, strings.TrimSpace("kaldera "+c.name+" "+c.args))
	if c.long != "" {
		fmt.Fprintln(w, c.long)
	}
	rows := [][]string{}
	fs.VisitAll(func(f *flag.Flag) {
		value, text := flag.UnquoteUsage(f)
		if f.DefValue != "" && f.DefValue != "false" && f.DefValue != "0" {
			text += " (default " + f.DefValue + ")"
		}
		dashes := "--"
		if len(f.Name) == 1 {
			dashes = "-"
		}
		rows = append(rows, []string{"  " + strings.TrimSpace(dashes+f.Name+" "+value), text})
	})
	table(w, nil, rows)
}

func version(a *app) action {
	return func(context.Context, []string) error {
		if a.json {
			return a.printJSON(map[string]string{"version": a.Version})
		}
		fmt.Fprintln(a.Out, a.Version)
		return nil
	}
}

func one(args []string, what string) (string, error) {
	if len(args) != 1 || args[0] == "" {
		return "", usagef("give one %s", what)
	}
	return args[0], nil
}

func none(args []string) error {
	if len(args) > 0 {
		return usagef("unexpected %q", args[0])
	}
	return nil
}
