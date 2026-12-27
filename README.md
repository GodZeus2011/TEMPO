# TEMPO

A local, minimalistic CLI habit tracker, task manager, and focus timer built to maximize productivity.

## Demo

<img width="361" height="259" alt="Screenshot 2026-12-27 004520" src="https://github.com/user-attachments/assets/3b82b987-19ce-4058-b12b-9350b26ca144" />

## Why I Built This

Most productivity tools are bloated, buried behind accounts, or stuck in heavy browser tabs that end up being a distraction themselves. I wanted a fast, keyboard-first tool that lives right in the terminal, keeps all data locally in a single JSON file, and combines daily habits, tasks, streaks, heatmaps, and a live focus timer without getting in the way.

## Features

- **Habit Tracking:** Add, list, complete, and remove habits with streak metrics and completion tracking.
- **Task Management:** Add, list, complete, and remove tasks.
- **Live Focus Timer:** Run interactive countdown timers with pause/resume and partial session saving.
- **Analytics & Heatmaps:** View weekly summaries, daily totals, and activity heatmaps right in the terminal.
- **Interactive Menu & Direct CLI:** Use the guided TUI menu or run direct subcommands for quick terminal workflows.
- **Local-First & Exportable:** Everything is stored locally on disk with built-in export support and no external accounts required.

## Requirements

- **Node.js 22+**
- **npm**

## Installation & Setup

### Local

```bash
git clone [https://github.com/GodZeus2011/TEMPO.git](https://github.com/GodZeus2011/TEMPO.git)
cd TEMPO
npm install
npm run build
npm start
