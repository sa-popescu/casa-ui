# Contributing to Casa UI

Thanks for helping. For anything bigger than a small fix, open an issue first
so we can agree on the goal before you spend time on it.

## Set up

You need Node.js 22.22 or newer (`.nvmrc` has the exact version).

```bash
npm ci
npm run dev        # Vite on http://localhost:3000
```

The app expects to run inside Home Assistant. Without one, open
`http://localhost:3000/dev-harness.html?fixture=/tests/fixtures/sample-home.json`:
it runs the real panel bridge with a fake Home Assistant that answers from
that invented house. Without `?fixture=` the harness reads
`dev-fixtures/ha-snapshot.json`, a snapshot of your own Home Assistant that git
ignores; keep it that way, since it holds your data.

## Check your change

```bash
npm run verify     # type-check, lint, locales, unit tests, build, budget, audit
```

`npm run verify` is what CI runs on every push, so run it before you push.

The harness suite drives the app in Chromium through `dev-harness.html`. It
starts its own dev server; give it a free port so it does not clash with yours:

```bash
PORT=3100 TEST_BASE_URL=http://127.0.0.1:3100 DISABLE_HMR=1 npx playwright test
```

On Windows PowerShell set the variables with `$env:PORT = "3100"` and so on.
Run `npx playwright install chromium` once before the first run.

The third layer installs Casa UI into a real Home Assistant container and runs
in GitHub Actions only (`.github/workflows/real-ha-e2e.yml`): nightly, on pull
requests to `main`, and by hand. [Architecture notes](docs/architecture.md)
describes the three layers and how to run the real Home Assistant specs
against the harness locally.

## Python tests

The integration has tests of its own under `tests/python`, in two folders,
because Home Assistant runs only on Linux with Python 3.14:

- `tests/python/plain` is for the modules that import no Home Assistant code
  (the shared documents, the house modes, the notification rules and their
  engine, the client log). It runs anywhere with Python 3.13 or newer,
  Windows included.
- `tests/python/ha` is for everything else. It runs the integration inside
  pytest-homeassistant-custom-component, which brings Home Assistant's own
  test fixtures, so it needs Linux and Python 3.14. On Windows that means WSL.

`npm run verify` does not run them, so you need no Python to work on the app.

Keep the virtual environments outside the worktree, so the linters never walk
into one, and outside the projects folder, so it holds only projects:
`~\.venvs\casaui` on Windows and `~/.venvs/casaui` in WSL.

On Windows, once:

```powershell
python -m venv $HOME\.venvs\casaui
~\.venvs\casaui\Scripts\python -m pip install -r tests\python\requirements-plain.txt
```

and then each time:

```powershell
~\.venvs\casaui\Scripts\python -m pytest tests\python\plain
```

In WSL, once (uv brings Python 3.14 without touching the system's packages):

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
uv venv --python 3.14 ~/.venvs/casaui
uv pip install --python ~/.venvs/casaui/bin/python -r tests/python/requirements-ha.txt
```

and then each time, from the worktree (under `/mnt/c/` when it lives on the
Windows disk):

```bash
~/.venvs/casaui/bin/python -m pytest tests/python/ha
~/.venvs/casaui/bin/python -m pytest tests/python/plain -p no:homeassistant
```

`-p no:homeassistant` switches Home Assistant's test plugin off, so the plain
folder runs there the way it does on Windows.

A few things to know:

- `python -m pytest tests/python` runs what the environment can. Without Home
  Assistant that is the plain folder, and the first lines of the run say that
  the other one was left out;
- `npm run test:py` runs the plain folder with whichever `python` comes first
  on your PATH, so activate the environment before it;
- the two folders are not packages, so a test or helper file name must not
  repeat between them;
- fixtures use invented data like everything else here: ids of the sample
  house, and addresses from 192.0.2.0/24 for a device on the local network.

## Where things live

- `custom_components/casaui/`: the Home Assistant integration (Python)
- `docs/home-assistant-panel-bridge.md`: the panel script, extracted at build
  time; edit it there, not in `dist/`
- `src/`: the React app; `src/i18n/` holds the four languages
- `tests/`: harness specs and the real Home Assistant suite
- `tests/python/`: the integration's Python tests

## Pull requests

- keep each pull request to one problem;
- add or update tests for what you change;
- keep light and dark themes, keyboard use and the phone, tablet and desktop
  layouts working;
- add every new interface string to all four languages
  (`npm run i18n:parity` tells you what is missing);
- describe visible changes in `CHANGELOG.md`;
- never include tokens, PINs, Home Assistant addresses, real names, entity ids
  from your home, or screenshots of a real home. Use the sample house.

Contributions are distributed under the project's licence, the GNU GPL
version 3. By opening a pull request you confirm you have the right to license
your code under those terms.

## Security

Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md),
never in a public issue or pull request.
