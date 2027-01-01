package command

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
	"github.com/openkaldera/kaldera/shared/release"
)

const releasesHelp = `Signs the build here with --key, or takes a signature made elsewhere with --signature. The
private key never leaves this computer. Publishing installs nothing: a rollout does.

  kaldera releases publish agent --version 0.2.0 --platform linux-arm64 --key release.key
  kaldera releases publish so2.tar.gz --program so2 --version 1.0.0 --platform any --key release.key
`

type releaseRow struct {
	Flavor     string    `json:"flavor"`
	Program    string    `json:"program"`
	Version    string    `json:"version"`
	Platform   string    `json:"platform"`
	Size       int64     `json:"size"`
	SHA256     string    `json:"sha256"`
	UploadedAt time.Time `json:"uploaded_at"`
	UploadedBy string    `json:"uploaded_by"`
}

func releasesList(a *app) action {
	programs := a.flags.Bool("programs", false, "programs instead of the station agent")
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		path, head := "/v1/releases", "FLAVOR"
		if *programs {
			path, head = "/v1/programs", "PROGRAM"
		}
		var got struct {
			Releases []releaseRow `json:"releases"`
			Programs []struct {
				Releases []releaseRow `json:"releases"`
			} `json:"programs"`
		}
		raw, err := a.get(ctx, "fleet", path, &got)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		list := got.Releases
		for _, p := range got.Programs {
			list = append(list, p.Releases...)
		}
		rows := [][]string{}
		for _, r := range list {
			rows = append(rows, []string{first(r.Program, r.Flavor), r.Version, r.Platform, size(r.Size), clock(r.UploadedAt), r.UploadedBy})
		}
		if len(rows) == 0 {
			fmt.Fprintln(a.Err, "No releases.")
			return nil
		}
		table(a.Out, []string{head, "VERSION", "PLATFORM", "SIZE", "PUBLISHED", "BY"}, rows)
		return nil
	}
}

func releasesPublish(a *app) action {
	version := a.flags.String("version", "", "`version` of the build, such as 0.2.0")
	platform := a.flags.String("platform", "", "`os-arch`, such as linux-arm64; any for an interpreted program")
	flavor := a.flags.String("flavor", release.Standard, "`name` of a custom agent")
	program := a.flags.String("program", "", "`name` of the program the file is a bundle of, instead of an agent")
	keyFile := a.flags.String("key", "", "`file` with the private key to sign with")
	signature := a.flags.String("signature", "", "a `signature` made elsewhere, or @file holding it")
	return func(ctx context.Context, args []string) error {
		file, err := one(args, "file")
		if err != nil {
			return err
		}
		if (*keyFile == "") == (*signature == "") {
			return usagef("give --key or --signature")
		}
		if *program != "" {
			err = release.CheckProgram(*program, *version, *platform)
		} else {
			err = release.CheckAgent(*flavor, *version, *platform)
		}
		if err != nil {
			return errUsage{strings.TrimPrefix(err.Error(), "release: ")}
		}
		sig := strings.TrimSpace(*signature)
		if p, ok := strings.CutPrefix(sig, "@"); ok {
			b, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			sig = strings.TrimSpace(string(b))
		}
		if *keyFile != "" {
			if sig, err = signFile(*keyFile, file, *flavor, *program, *version, *platform); err != nil {
				return err
			}
		}
		r := client.Request{Method: "POST", Service: "fleet", Path: "/v1/releases", ContentType: "application/octet-stream", Body: fileBody(file),
			Header: map[string]string{"X-Release-Version": *version, "X-Release-Platform": *platform, "X-Release-Signature": sig}}
		what := *flavor + " agent"
		if *program != "" {
			what, r.Path, r.ContentType = *program, "/v1/programs/"+url.PathEscape(*program)+"/releases", "application/gzip"
		} else {
			r.Header["X-Release-Flavor"] = *flavor
		}
		raw, err := a.call(ctx, r)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		fmt.Fprintf(a.Out, "Published %s %s for %s.\n", what, *version, *platform)
		return nil
	}
}

func signFile(keyFile, file, flavor, program, version, platform string) (string, error) {
	b, err := os.ReadFile(keyFile)
	if err != nil {
		return "", err
	}
	key, err := release.ParsePrivateKey(string(b))
	if err != nil {
		return "", fmt.Errorf("%s: %s", keyFile, strings.TrimPrefix(err.Error(), "release: "))
	}
	f, err := os.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	sum := hex.EncodeToString(h.Sum(nil))
	if program != "" {
		return release.SignProgram(key, program, version, platform, sum), nil
	}
	return release.Sign(key, flavor, version, platform, sum), nil
}

func fileBody(path string) func() (io.ReadCloser, int64, error) {
	return func() (io.ReadCloser, int64, error) {
		f, err := os.Open(path)
		if err != nil {
			return nil, 0, err
		}
		st, err := f.Stat()
		if err == nil && !st.Mode().IsRegular() {
			err = fmt.Errorf("%s is not a file", path)
		}
		if err != nil {
			f.Close()
			return nil, 0, err
		}
		return f, st.Size(), nil
	}
}
