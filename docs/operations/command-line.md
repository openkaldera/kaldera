# The command line

`kaldera` administers an installation from a terminal on Linux, macOS or Windows. It is one file, needs nothing
installed on the server, and uses the same API and permissions as the console. It cannot do more than the account
signed in with.

`make cli-dist` builds it for every system into `dist/cli/`, with `SHA256SUMS`. Put the file for your system on the
`PATH` as `kaldera`.

## Signing in

```sh
kaldera login https://kaldera.example.org    # the address of the console
kaldera whoami
kaldera logout
```

`kaldera login` opens the console, where you sign in as usual, with your second factor, and press **Approve**. Over SSH,
or with `--no-browser`, open the address it prints on any computer and paste the code the page shows. Never give that
code to anyone.

The sign-in lasts 8 hours; for an account without a second factor it ends when the browser's does. An administrator sees
it among the person's sign-ins and can end it. It is kept in a file only you can read: `~/.config/kaldera` on Linux,
`~/Library/Application Support/kaldera` on macOS, `%AppData%\kaldera` on Windows.

Critical changes need a second factor from the last 10 minutes, as in the console. The command line then asks for the
code of your authenticator app, or opens the browser again for a passkey.

You can be signed in to several installations. Commands go to the last one; `--url` names another. An address without
encryption is refused, except on your own computer, unless you add `--allow-http`.

## Commands

| Command | What it does |
|---|---|
| `kaldera stations list` | Every station, whether it reports, and what it still has to send. |
| `kaldera stations status ST01` | One station: agent, computer, parts and programs. |
| `kaldera logs ST01 --follow` | A station's log as it is written. Without a station, every service you may read. |
| `kaldera waveforms list ST01` | What the waveform archive holds for a station, and its gaps. |
| `kaldera waveforms download ST01` | Saves waveforms as daily files. |
| `kaldera alarms list` | Open alarms, the most urgent first. |
| `kaldera alarms show <id>` | One alarm with its history. |
| `kaldera alarms ack <id> --note "On my way"` | Acknowledges it, which stops the paging. |
| `kaldera tokens list` | Tokens of stations, gateways and services. |
| `kaldera tokens issue ST01` | A new token for a station, shown once. `--service` is for a script. |
| `kaldera tokens revoke <id>` | Stops a token from working. |
| `kaldera releases list` | Builds of the station agent; `--programs` for programs. |
| `kaldera releases publish <file>` | Signs and uploads a build. Nothing is installed until a [rollout](../edge/fleet.md). |

`kaldera help <command>` lists the options.

## Waveforms

```sh
kaldera waveforms list ST01 --from 2027-01-01 --to 2027-03-01
kaldera waveforms download ST01 --channel HHZ --from 2027-01-01 --to 2027-03-01 --dir data
kaldera waveforms download XX.ST01.00.HHZ --from 2027-01-01T10:00:00Z --to 2027-01-01T10:30:00Z --format csv
```

- Name one or more stations or streams. `--channel` takes several, and patterns: `--channel 'HH?,BDF'`.
- Dates are days in UTC, and the day of `--to` is included. A time is exact.
- Each stream gets one file per day, named as in the archive: `XX.ST01.00.HHZ.D.2027.001.mseed`. The format is
  `miniseed` (2.4, for ObsPy and most programs), `miniseed3` (as stored) or `csv`.
- After an interruption, run the same command again: days already saved are kept. A day saved before
  it was over, or within two hours after, is fetched again. For data that reached the archive later than that, add `--overwrite`.
- miniSEED records are not cut, so the files of two days can share the record at midnight.
- It needs the data downloader role on the streams ([auth.md](../architecture/auth.md)). `waveforms list` shows which
  ones you may download.

## Any other operation

`kaldera api` calls any operation of the API, with the service's name in front of the path:

```sh
kaldera api list alarm rules
kaldera api 'alarms/v1/alarms?state=all'
kaldera api POST alarms/v1/alarms/al-1/notes --data '{"note":"Battery changed"}'
kaldera api GET fleet/v1/programs/so2/releases/1.0.0/any --output so2.tar.gz
```

## Scripts

A script signs in with a service token, not a person's account:

```sh
kaldera tokens issue nightly-report --service --days 90    # then grant it a role in Identity & access
export KALDERA_URL=https://kaldera.example.org KALDERA_TOKEN=…
kaldera stations list --json
```

- `--json` prints the service's answer; `kaldera logs --json` prints one object per line.
- Results go to the standard output; questions and remarks go to the standard error.
- The exit status is 0 when it worked, 1 when it failed, 2 when the command was typed wrongly.
- `--log-requests` has the platform keep every request of the command, to see them in
  [Developer → Requests](../console/developer-tools.md).
- Changes that cannot be undone ask first; a script adds `--yes`.

## What stays on the server

First-time setup, database migrations, backups and restores are not in the command line. They need the server itself;
see [deployment.md](deployment.md) and [backups.md](backups.md).
