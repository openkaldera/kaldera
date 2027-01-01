package command

import (
	"context"
	"fmt"
	"net/url"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

const tokensHelp = `Prints the token alone, so it can go into a file:

  kaldera tokens issue ST01 > token
  kaldera tokens issue nightly-export --service --days 90

A token names who it is for. What a service may do is granted in Identity & access.
`

type serviceToken struct {
	ID        string    `json:"id"`
	Principal string    `json:"principal"`
	IssuedBy  string    `json:"issued_by"`
	IssuedAt  time.Time `json:"issued_at"`
	ExpiresAt time.Time `json:"expires_at"`
	Never     bool      `json:"never_expires"`
	RevokedAt time.Time `json:"revoked_at"`
}

func (t serviceToken) expiry() string {
	if t.Never {
		return "never"
	}
	return clock(t.ExpiresAt)
}

func (a *app) tokens(ctx context.Context) ([]byte, []serviceToken, error) {
	var got struct {
		Tokens []serviceToken `json:"tokens"`
	}
	raw, err := a.get(ctx, "iam", "/v1/service-tokens", &got)
	return raw, got.Tokens, err
}

func tokensList(a *app) action {
	all := a.flags.Bool("all", false, "also those revoked or expired")
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		raw, list, err := a.tokens(ctx)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		rows := [][]string{}
		for _, t := range list {
			state := "works"
			switch {
			case !t.RevokedAt.IsZero():
				state = "revoked"
			case !t.Never && !a.Now().Before(t.ExpiresAt):
				state = "expired"
			}
			if state == "works" || *all {
				rows = append(rows, []string{t.ID, t.Principal, state, clock(t.IssuedAt), t.expiry(), t.IssuedBy})
			}
		}
		if len(rows) == 0 {
			fmt.Fprintln(a.Err, "No tokens.")
			return nil
		}
		table(a.Out, []string{"ID", "FOR", "STATE", "ISSUED", "EXPIRES", "BY"}, rows)
		return nil
	}
}

func tokensIssue(a *app) action {
	service := a.flags.Bool("service", false, "for a service or script, not a station or gateway")
	days := a.flags.Int("days", 365, "how many days it works, at most 1825")
	never := a.flags.Bool("never-expires", false, "for a station that is rarely visited; only revoking ends it")
	return func(ctx context.Context, args []string) error {
		subject, err := one(args, "station, gateway or service")
		if err != nil {
			return err
		}
		switch {
		case *days < 1 || *days > 1825:
			return usagef("--days is between 1 and 1825")
		case *never && *service:
			return usagef("only a station's or gateway's token can go without an expiry")
		}
		body := map[string]any{"subject": subject, "kind": "device"}
		if *service {
			body["kind"] = "service"
		}
		if *never {
			body["never_expires"] = true
		} else {
			body["ttl_hours"] = *days * 24
		}
		raw, err := a.call(ctx, client.Request{Method: "POST", Service: "iam", Path: "/v1/service-tokens", Body: client.JSON(body)})
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		var got struct {
			serviceToken
			Token string `json:"token"`
		}
		if err := read(raw, &got); err != nil {
			return err
		}
		fmt.Fprintf(a.Err, "Token for %s, expires: %s. It is shown only now.\n", clean(got.Principal), got.expiry())
		_, err = fmt.Fprintln(a.Out, clean(got.Token))
		return err
	}
}

func tokensRevoke(a *app) action {
	return func(ctx context.Context, args []string) error {
		id, err := one(args, "token id, from kaldera tokens list")
		if err != nil {
			return err
		}
		_, list, err := a.tokens(ctx)
		if err != nil {
			return err
		}
		what := "token " + id
		for _, t := range list {
			if t.ID == id {
				what = fmt.Sprintf("the token for %s issued %s", t.Principal, clock(t.IssuedAt))
			}
		}
		if err := a.confirm(ctx, "Revoke "+what+"? Whatever uses it stops within 30 seconds."); err != nil {
			return err
		}
		if _, err := a.call(ctx, client.Request{Method: "DELETE", Service: "iam", Path: "/v1/service-tokens/" + url.PathEscape(id)}); err != nil {
			return err
		}
		if a.json {
			return a.printJSON(map[string]any{"id": id, "revoked": true})
		}
		fmt.Fprintf(a.Out, "Revoked %s.\n", clean(what))
		return nil
	}
}
