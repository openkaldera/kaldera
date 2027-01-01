package command

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"os"
	"regexp"
	"strings"

	"github.com/openkaldera/kaldera/cli/internal/client"
	"github.com/openkaldera/kaldera/cli/internal/operations"
)

const apiHelp = `The path starts with the service, as kaldera api list shows it. The method is GET when left out.

  kaldera api 'alarms/v1/alarms?state=all'
  kaldera api POST alarms/v1/alarms/al-1/notes --data '{"note":"Battery changed"}'
  kaldera api PUT registry/v1/sites/S1 --data @site.json
`

var apiPath = regexp.MustCompile(`^/?(?:api/)?([a-z][a-z0-9-]*)(/.+)$`)

func api(a *app) action {
	data := a.flags.String("data", "", "the `body`: text, @file, or @- for what is piped in")
	contentType := a.flags.String("type", "application/json", "the body's media `type`")
	output := a.flags.String("output", "", "write the answer to this `file`")
	return func(ctx context.Context, args []string) error {
		method := "GET"
		if len(args) == 2 {
			method, args = strings.ToUpper(args[0]), args[1:]
		}
		if len(args) != 1 {
			return usagef("give a method and a path; kaldera api list shows them")
		}
		switch method {
		case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD":
		default:
			return usagef("no method %q", method)
		}
		m := apiPath.FindStringSubmatch(args[0])
		if m == nil {
			return usagef("%q does not start with a service, such as alarms/v1/alarms", args[0])
		}
		if !operations.HasService(m[1]) {
			return usagef("there is no service %q; a path starts with one, such as alarms/v1/alarms", m[1])
		}
		r := client.Request{Method: method, Service: m[1], Path: m[2], ContentType: *contentType}
		switch {
		case *data == "@-":
			b, err := io.ReadAll(a.input)
			if err != nil {
				return err
			}
			r.Body = bytesBody(b)
		case strings.HasPrefix(*data, "@"):
			r.Body = fileBody((*data)[1:])
		case *data != "":
			r.Body = bytesBody([]byte(*data))
		}
		if method == "DELETE" {
			if err := a.confirm(ctx, "Delete "+m[1]+m[2]+"?"); err != nil {
				return err
			}
		}
		c, err := a.client()
		if err != nil {
			return err
		}
		resp, err := c.Do(ctx, r)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if *output != "" {
			return writeFile(*output, resp.Body)
		}
		kind, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
		switch {
		case kind == "application/json" || strings.HasSuffix(kind, "+json"):
			b, err := io.ReadAll(resp.Body)
			if err != nil || len(bytes.TrimSpace(b)) == 0 {
				return err
			}
			return a.printRaw(b)
		case !a.Terminal:
			_, err = io.Copy(a.Out, resp.Body)
			return err
		case strings.HasPrefix(kind, "text/") || strings.HasSuffix(kind, "xml") || kind == "application/yaml" || kind == "application/x-ndjson":
			return a.copyText(resp.Body)
		}
		if n, _ := io.CopyN(io.Discard, resp.Body, 1); n == 0 {
			return nil
		}
		return fmt.Errorf("the answer is %s, not text; save it with --output", first(kind, "data"))
	}
}

func bytesBody(b []byte) func() (io.ReadCloser, int64, error) {
	return func() (io.ReadCloser, int64, error) { return io.NopCloser(bytes.NewReader(b)), int64(len(b)), nil }
}

// copyText prints text line by line as it comes, as an event stream does.
func (a *app) copyText(r io.Reader) error {
	lines := bufio.NewReader(r)
	for {
		line, err := lines.ReadString('\n')
		if line != "" {
			text := strings.TrimRight(line, "\r\n")
			cells := strings.Split(text, "\t")
			for i := range cells {
				cells[i] = clean(cells[i])
			}
			if _, err := fmt.Fprintln(a.Out, strings.Join(cells, "\t")); err != nil {
				return err
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

func writeFile(path string, r io.Reader) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, r)
	return errors.Join(err, f.Close())
}

func apiList(a *app) action {
	return func(_ context.Context, args []string) error {
		found := operations.Search(args)
		if a.json {
			return a.printJSON(found)
		}
		if len(found) == 0 {
			fmt.Fprintln(a.Err, "No operation has those words.")
			return nil
		}
		rows := [][]string{}
		for _, o := range found {
			rows = append(rows, []string{o.Method, o.Service + o.Path, o.Permission, o.Summary})
		}
		table(a.Out, []string{"METHOD", "PATH", "PERMISSION", "WHAT IT DOES"}, rows)
		return nil
	}
}
