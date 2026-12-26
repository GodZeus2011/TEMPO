# Tempo

A lightweight terminal Pomodoro timer, habit and task tracker, session logger, CSV/JSON exporter, and weekly focus analytics CLI.

## Demo

<!-- Replace this placeholder with your 30-60s terminal recording or GIF -->
![Tempo Demo](./assets/demo.gif)

*Placeholder — drop in a 30–60s terminal recording showing the interactive menu, live Pomodoro timer, weekly summary/heatmap, and export.*

## Quick Start

Requires **Node.js 22+**.

```bash
git clone <repo-url>
cd tempo
npm install
npm run build
npm start
```

Optional global command (`tempo`):

```bash
npm link
tempo
```

*(If published to npm as `tempo-cli`, users can also run `npx tempo-cli`.)*

Run directly from TypeScript source on Node 22+ without building:

```bash
npm run dev
```

## Example Commands

Launch the interactive TUI menu (navigate with `Up`/`Down` or `k`/`j` + `Enter`, digit keys `1`–`8`, `Esc` to go back, `q` to quit):

```bash
tempo
```

All subcommands also accept `--data <path>` and `--date YYYY-MM-DD`:

```bash
# Show help
tempo --help

# Start a Pomodoro focus timer (Space/p pause, q/Ctrl+C stop & save partial time)
tempo timer start 25 --task "Ship CLI" --habit "Deep Work"

# Manage habits
tempo habit add "Deep Work" --freq daily --target 90
tempo habit done "Deep Work"
tempo habit list
tempo habit remove "Deep Work"            # aliases: delete, rm

# Manage tasks
tempo task add "Ship CLI" --priority high --est 4 --habit "Deep Work"
tempo task done "Ship CLI"
tempo task list
tempo task remove "Ship CLI"              # aliases: delete, rm

# Log a focus session manually
tempo log 50 --task "Ship CLI" --habit "Deep Work" --notes "Focused sprint"

# View weekly summary and 7-day ASCII heatmap
tempo summary

# Export sessions (CSV) or full backup (JSON)
tempo export --format csv --out sessions.csv
tempo export --format json --out backup.json
```

## Pomodoro Workflow

- **Work block:** `25m`
- **Short break:** `5m`
- **Long break:** `15m` after `4` completed work cycles
- **Live controls:** `Space` or `p` to pause/resume; `q` or `Ctrl+C` to stop early and save partial elapsed focus time.

## Data Storage

- **Default:** `~/.tempo/tempo-data.json`
- **Custom:** Pass `--data <path>` to use a separate JSON file
- Writes are atomic (temp file + `fsync` + `rename`) and corrupt/invalid files are backed up before recovery.

## Running Tests

```bash
npm test
```
