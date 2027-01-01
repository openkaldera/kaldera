package command

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"runtime"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

const loginHelp = `Opens the console, where you sign in and approve this computer. The sign-in lasts at most
8 hours. Over SSH, or with --no-browser, open the address yourself and paste the code it shows.

Scripts sign in with a service token instead, in KALDERA_TOKEN, and the address in KALDERA_URL.
`

func (a *app) userAgent() string {
	system := map[string]string{"darwin": "Macintosh", "windows": "Windows", "linux": "Linux"}[runtime.GOOS]
	if system == "" {
		system = runtime.GOOS
	}
	return fmt.Sprintf("kaldera/%s (%s; %s)", a.Version, system, runtime.GOARCH)
}

// client is the installation to call, as the person or service signed in.
func (a *app) client() (*client.Client, error) {
	creds, err := a.Store.Load()
	if err != nil {
		return nil, err
	}
	token := a.Getenv("KALDERA_TOKEN")
	raw := first(a.url, a.Getenv("KALDERA_URL"))
	if raw == "" {
		raw = creds.Current
	}
	if raw == "" {
		return nil, errors.New("not signed in; run: kaldera login https://<address of the console>")
	}
	url, err := client.CleanURL(raw, true)
	if err != nil {
		return nil, err
	}
	s, known := creds.Sessions[url]
	if !known || token != "" {
		if url, err = client.CleanURL(raw, a.allowHTTP); err != nil {
			return nil, err
		}
	}
	c := &client.Client{URL: url, Token: token, UserAgent: a.userAgent(), LogRequests: a.logReqs}
	if token != "" {
		return c, nil
	}
	if !known {
		return nil, fmt.Errorf("not signed in to %s; run: kaldera login %s", url, url)
	}
	if !a.Now().Before(s.ExpiresAt) {
		return nil, fmt.Errorf("the sign-in to %s ended at %s; run: kaldera login", url, clock(s.ExpiresAt))
	}
	c.Token = s.Token
	if a.Interactive {
		c.StepUp = func(ctx context.Context) error { return a.stepUp(ctx, c, s.Subject) }
	}
	return c, nil
}

func (a *app) call(ctx context.Context, r client.Request) ([]byte, error) {
	c, err := a.client()
	if err != nil {
		return nil, err
	}
	return c.Call(ctx, r)
}

// get reads an answer into v and returns it as it came.
func (a *app) get(ctx context.Context, service, path string, v any) ([]byte, error) {
	b, err := a.call(ctx, client.Request{Method: "GET", Service: service, Path: path})
	if err != nil {
		return nil, err
	}
	return b, read(b, v)
}

func read(b []byte, v any) error {
	if err := json.Unmarshal(b, v); err != nil {
		return fmt.Errorf("the answer could not be read: %w", err)
	}
	return nil
}

func first(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

func login(a *app) action {
	noBrowser := a.flags.Bool("no-browser", false, "do not open a browser; paste the code instead")
	return func(ctx context.Context, args []string) error {
		if len(args) > 1 {
			return usagef("give one address")
		}
		creds, err := a.Store.Load()
		if err != nil {
			return err
		}
		raw := first(append(args, a.url, a.Getenv("KALDERA_URL"), creds.Current)...)
		if raw == "" {
			return usagef("give the address of the console, such as https://kaldera.example.org")
		}
		url, err := client.CleanURL(raw, true)
		if err != nil {
			return err
		}
		old, known := creds.Sessions[url]
		if !known {
			if url, err = client.CleanURL(raw, a.allowHTTP); err != nil {
				return err
			}
		}
		s, err := a.approve(ctx, url, !*noBrowser && a.Getenv("SSH_CONNECTION") == "")
		if err != nil {
			return err
		}
		if err := a.keep(url, s); err != nil {
			return err
		}
		a.end(ctx, url, old)
		if a.json {
			return a.printJSON(map[string]any{"url": url, "subject": s.Subject, "expires_at": s.ExpiresAt})
		}
		fmt.Fprintf(a.Out, "Signed in to %s as %s until %s.\n", url, clean(s.Subject), clock(s.ExpiresAt))
		return nil
	}
}

// approve has the person approve this computer in the console.
func (a *app) approve(ctx context.Context, url string, browser bool) (client.Session, error) {
	l, err := client.NewLogin(url, a.userAgent(), browser)
	if err != nil {
		return client.Session{}, err
	}
	var code string
	if browser {
		fmt.Fprintf(a.Err, "Approve the sign-in in your browser. If it does not open, go to\n\n  %s\n\n", l.Page())
		go func() { _ = a.OpenBrowser(l.Page()) }()
		code, err = l.Wait(ctx)
	} else {
		fmt.Fprintf(a.Err, "Open this address in a browser and approve the sign-in:\n\n  %s\n\n", l.Page())
		code, err = a.ask(ctx, "Code: ")
	}
	if err != nil {
		return client.Session{}, err
	}
	if code == "" {
		return client.Session{}, errors.New("no code was given")
	}
	return l.Redeem(ctx, code)
}

func (a *app) keep(url string, s client.Session) error {
	return a.Store.Update(func(c *client.Credentials) {
		c.Current = url
		c.Sessions[url] = s
	})
}

// end signs a session out at IAM, which may be unreachable or have ended it already.
func (a *app) end(ctx context.Context, url string, s client.Session) bool {
	if s.Token == "" || !a.Now().Before(s.ExpiresAt) {
		return true
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	c := client.Client{URL: url, Token: s.Token, UserAgent: a.userAgent()}
	_, err := c.Call(ctx, client.Request{Method: "POST", Service: "iam", Path: "/v1/auth/logout"})
	var refused *client.Error
	return err == nil || (errors.As(err, &refused) && refused.Status == 401)
}

// stepUp proves the second factor again, with a code here or through the browser.
func (a *app) stepUp(ctx context.Context, c *client.Client, subject string) error {
	fmt.Fprintln(a.Err, "This needs your second factor again.")
	for range 3 {
		code, err := a.ask(ctx, "Code of your authenticator app, or Enter to approve in the browser: ")
		if err != nil {
			return err
		}
		code = strings.ReplaceAll(code, " ", "")
		if code != "" {
			s, err := c.VerifyCode(ctx, code)
			if client.IsCode(err, "iam.mfa_invalid") {
				fmt.Fprintln(a.Err, "That code was not accepted.")
				continue
			}
			if err != nil {
				return err
			}
			c.Token = s.Token
			return a.keep(c.URL, s)
		}
		s, err := a.approve(ctx, c.URL, a.Getenv("SSH_CONNECTION") == "")
		if err != nil {
			return err
		}
		if s.Subject != subject {
			a.end(ctx, c.URL, s)
			return fmt.Errorf("the browser is signed in as %s, this terminal as %s", s.Subject, subject)
		}
		old := client.Session{Token: c.Token, ExpiresAt: s.ExpiresAt}
		c.Token = s.Token
		err = a.keep(c.URL, s)
		a.end(ctx, c.URL, old)
		return err
	}
	return errors.New("no code was accepted")
}

func logout(a *app) action {
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		creds, err := a.Store.Load()
		if err != nil {
			return err
		}
		raw := first(a.url, creds.Current)
		if raw == "" {
			fmt.Fprintln(a.Err, "Not signed in.")
			return nil
		}
		url, err := client.CleanURL(raw, true)
		if err != nil {
			return err
		}
		s, ok := creds.Sessions[url]
		if !ok {
			fmt.Fprintf(a.Err, "Not signed in to %s.\n", url)
			return nil
		}
		ended := a.end(ctx, url, s)
		if err := a.Store.Update(func(c *client.Credentials) { delete(c.Sessions, url) }); err != nil {
			return err
		}
		if !ended {
			return fmt.Errorf("the sign-in is gone from this computer, but %s could not be told to end it; it ends at %s", url, clock(s.ExpiresAt))
		}
		fmt.Fprintf(a.Err, "Signed out of %s.\n", url)
		return nil
	}
}

func whoami(a *app) action {
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		c, err := a.client()
		if err != nil {
			return err
		}
		raw, err := c.Call(ctx, client.Request{Method: "GET", Service: "iam", Path: "/v1/me"})
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		var me struct {
			Principal   string     `json:"principal"`
			DisplayName string     `json:"display_name"`
			ExpiresAt   *time.Time `json:"expires_at"`
			Groups      []string   `json:"groups"`
		}
		if err := read(raw, &me); err != nil {
			return err
		}
		until := "never"
		if me.ExpiresAt != nil {
			until = clock(*me.ExpiresAt)
		}
		a.fields("Signed in as", me.Principal, "Name", me.DisplayName, "Address", c.URL, "Ends", until, "Groups", strings.Join(me.Groups, ", "))
		return nil
	}
}

// ask reads one line. Interrupting the program ends the wait.
func (a *app) ask(ctx context.Context, question string) (string, error) {
	fmt.Fprint(a.Err, question)
	type line struct {
		text string
		err  error
	}
	got := make(chan line, 1)
	go func() {
		s, err := a.input.ReadString('\n')
		if errors.Is(err, io.EOF) && s != "" {
			err = nil
		}
		got <- line{strings.TrimSpace(s), err}
	}()
	select {
	case l := <-got:
		if errors.Is(l.err, io.EOF) {
			return "", errors.New("there was nobody to answer")
		}
		return l.text, l.err
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

// confirm asks before a change that cannot be undone.
func (a *app) confirm(ctx context.Context, question string) error {
	if a.yes {
		return nil
	}
	if !a.Interactive {
		return errors.New("this cannot be undone, and nobody is there to confirm it; add --yes")
	}
	answer, err := a.ask(ctx, clean(question)+" [y/N] ")
	if err != nil {
		return err
	}
	if answer != "y" && answer != "Y" && !strings.EqualFold(answer, "yes") {
		return errors.New("nothing was changed")
	}
	return nil
}
