<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/tiko-logo-dark.svg">
    <img src="brand/logo/tiko-logo.svg" alt="tiko" width="420">
  </picture>
</p>

<p align="center"><b>One canvas for all your work: live tasks from your tracker, arranged the way you think</b></p>

<p align="center">
  <a href="https://tiko.run"><b>Website</b></a> •
  <a href="https://docs.tiko.run/"><b>Docs</b></a> •
  <a href="https://demo.tiko.run/demo"><b>Try the demo</b></a> •
  <a href="https://docs.tiko.run/quick-start/"><b>Quick start</b></a> •
  <a href="https://demo.tiko.run/p/IGoVOBKKIi7IE-kGjrckETccZclVnrCM"><b>Roadmap</b></a> •
  <a href="https://github.com/tiko-run/tiko/discussions"><b>Discussions</b></a> •
  <a href="https://tiko.run/discord"><b>Discord</b></a>
</p>

<p align="center">
  <a href="https://github.com/tiko-run/tiko/actions/workflows/ci.yml"><img src="https://github.com/tiko-run/tiko/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/tiko-run/tiko/releases"><img src="https://img.shields.io/github/v/release/tiko-run/tiko" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0"></a>
</p>

[![A 25-second tour: tasks from a dozen tracker tabs land on one canvas, get arranged into frames, update their status on their own, fire a reminder, and the whole board folds into the tiko logo](https://media.tiko.run/readme/tiko-promo.webp)](https://media.tiko.run/readme/tiko-promo.mp4)

## Contents

- [What is tiko](#what-is-tiko)
- [Why tiko](#why-tiko)
- [What you can do](#what-you-can-do)
- [Install](#install)
- [Documentation](#documentation)
- [Community](#community)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)

## What is tiko

tiko is an open-source, self-hosted whiteboard where the tasks from your tracker live as cards. You lay them out the way you think about them, and their statuses update on their own.

It is for people who keep a lot of work in their head: leads, managers, anyone juggling tasks across projects.

## Why tiko

Trackers show work as lists and columns. A plan that spans several projects ends up in your head, or on a whiteboard that is out of date the day after you draw it.

tiko puts the same tasks on an infinite canvas and keeps them current. What makes it different:

- **Cards are live.** Each one shows the task's real status, refreshed while the board is open.
- **Your tracker stays in charge.** tiko shows tasks as they are in your tracker. Each person connects their own token and sees only what their tracker access allows.
- **It is yours.** Self-hosted, your data in your own Postgres, no ads; your boards, tasks and tracker data stay on your server.

Works with Jira Cloud, Jira Data Center and Server, GitHub issues, Linear and CalDAV task lists today. Plane and others are planned: [all trackers](https://docs.tiko.run/trackers/).

## What you can do

### Add tasks from your tracker

Add cards by key, link or query, or paste links straight from your tracker tabs. [Adding tasks →](https://docs.tiko.run/adding-tasks/)

[![A task card added by its key, more cards from a query, and a status that updates from the tracker](https://media.tiko.run/readme/readme-add.webp)](https://media.tiko.run/readme/readme-add.mp4)

### Frames, notes and arrows

Frames, sticky notes, text and arrows around the cards, with smart guides that snap things into place. [The board →](https://docs.tiko.run/on-the-board/)

[![A smart guide lines up a card, a frame groups two cards, and an arrow joins a sticky note to a card](https://media.tiko.run/readme/readme-arrange.webp)](https://media.tiko.run/readme/readme-arrange.mp4)

### Gantt

Drop cards onto a Gantt to get bars with live status, stages, milestones and dependency lines. [Gantt →](https://docs.tiko.run/gantt/)

[![A card dropped onto a Gantt becomes a bar with stages, and a dependency line joins two bars](https://media.tiko.run/readme/readme-gantt.webp)](https://media.tiko.run/readme/readme-gantt.mp4)

### Reminders and a focus timer

Put a reminder next to a card. It goes off after a set time or when the task leaves its status. Turn on the focus timer in the main menu, and it sits at the top of the screen with music. [Reminders and focus →](https://docs.tiko.run/focus-and-reminders/)

[![A reminder on a card goes off when the task leaves its status, then the focus timer starts](https://media.tiko.run/readme/readme-timers.webp)](https://media.tiko.run/readme/readme-timers.mp4)

### Search and shortcuts

`⌘K` searches the board and runs commands, and every tool has a shortcut. [Search →](https://docs.tiko.run/search/) · [Shortcuts →](https://docs.tiko.run/keyboard-shortcuts/)

[![The command palette filters cards by assignee, jumps to one, and switches the theme](https://media.tiko.run/readme/readme-palette.webp)](https://media.tiko.run/readme/readme-palette.mp4)

### Sharing and live editing

Invite people with a link and give each board viewers and editors. Everyone on a board sees each other's changes as they happen. [Working together →](https://docs.tiko.run/working-together/) · [Sharing →](https://docs.tiko.run/security/#sharing-boards)

[![A second person's cursor, card drag and sticky note appear live on the board](https://media.tiko.run/readme/readme-together.webp)](https://media.tiko.run/readme/readme-together.mp4)

## Install

### One command

| System | Run |
|---|---|
| Linux, macOS | `curl -fsSL https://tiko.run/install.sh \| sh` |
| Windows 10, 11 (PowerShell) | `irm https://tiko.run/install.ps1 \| iex` |

The installer sets up Docker if it is missing, starts the latest release and prints the address, the username and the password. Read it first if you like: [install.sh](install/install.sh), [install.ps1](install/install.ps1). Options and step-by-step instructions: [install guide](https://docs.tiko.run/install/).

Once a day tiko sends a few counts with a random install ID (release, tracker types, rounded numbers of boards and people), and the installer reports whether it worked. Nothing names you, your boards or your tracker. To send nothing, add `--no-stats` (`curl -fsSL https://tiko.run/install.sh | sh -s -- --no-stats`); on Windows run `$env:TIKO_USAGE_STATS='false'` before the install command; on a running server set `TIKO_USAGE_STATS=false`. Every field: [Usage stats](https://docs.tiko.run/privacy/).

### Docker

```bash
mkdir tiko && cd tiko
curl -fsSL https://github.com/tiko-run/tiko/releases/latest/download/compose.release.yml -o compose.yaml
docker compose up -d
```

### From source

```bash
git clone https://github.com/tiko-run/tiko.git
cd tiko
docker compose up --build
```

With Docker or from source, open http://localhost:3000 and sign in as `admin`. The password is in the log: `docker compose logs api | grep 'tiko password'`. In PowerShell use `Select-String` in place of `grep`. Lost the password? See [the guide](https://docs.tiko.run/install/#lost-the-password).

### One-click deploy

| Platform | Deploy |
|---|---|
| Railway | [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/tiko) |
| Render | [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/tiko-run/tiko) |

After the deploy sign in as `admin`. The password is generated for you: it is the `TIKO_PASSWORD` variable of the `api` service on Railway, or of `tiko-api` on Render. Costs and limits of each platform are in the [quick start](https://docs.tiko.run/quick-start/#on-railway).

A fresh install opens on a sample board with demo tasks, so you can try everything before you [connect your tracker](https://docs.tiko.run/jira-data-center/).

## Documentation

Everything else lives at [docs.tiko.run](https://docs.tiko.run/).

| | |
|---|---|
| Get started | [Install](https://docs.tiko.run/install/) · [Quick start](https://docs.tiko.run/quick-start/) |
| Use tiko | [Adding tasks](https://docs.tiko.run/adding-tasks/) · [Working together](https://docs.tiko.run/working-together/) · [Search](https://docs.tiko.run/search/) · [Gantt](https://docs.tiko.run/gantt/) · [Reminders and focus](https://docs.tiko.run/focus-and-reminders/) · [Shortcuts](https://docs.tiko.run/keyboard-shortcuts/) |
| Trackers | [Supported trackers](https://docs.tiko.run/trackers/) · [Connect Jira Data Center](https://docs.tiko.run/jira-data-center/) |
| Self-host | [Configuration](https://docs.tiko.run/configuration/) · [Data, backups and upgrades](https://docs.tiko.run/data-and-upgrades/) · [Updates](https://docs.tiko.run/updates/) · [Security and privacy](https://docs.tiko.run/security/) |
| Project | [Roadmap](https://demo.tiko.run/p/IGoVOBKKIi7IE-kGjrckETccZclVnrCM) · [Changelog](CHANGELOG.md) |

## Community

- Questions, or a board to show? Come to [Discord](https://tiko.run/discord).
- Ideas and feature requests go to [Discussions](https://github.com/tiko-run/tiko/discussions).
- Found a bug? Open an [issue](https://github.com/tiko-run/tiko/issues/new/choose).
- What we build next is in the [roadmap](https://demo.tiko.run/p/IGoVOBKKIi7IE-kGjrckETccZclVnrCM).

## Security

- Every page and API route asks you to sign in.
- Tracker tokens are encrypted on the server and never sent back to the browser or written to logs.
- tiko does not track people. It talks to your tracker, to GitHub to check for a new release, and once a day sends a few usage counts with no personal data. Each can be turned off; the fields are listed in [Usage stats](https://docs.tiko.run/privacy/).

Details: [Security and privacy](https://docs.tiko.run/security/). Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, ideas and pull requests are welcome, and a new tracker provider is a good first contribution. Start with [CONTRIBUTING.md](CONTRIBUTING.md). On your first pull request a bot asks you to sign the [CLA](CLA.md) with one comment, once. Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md).


## License

[GNU AGPL v3](LICENSE) (`AGPL-3.0-only`) © The tiko Authors. Use, self-host and modify tiko for free, privately or inside a company. If you let people use a changed version over a network, offer them its source under the same license.

The name and logo are covered by [TRADEMARKS.md](TRADEMARKS.md), third-party components are listed in [THIRD_PARTY.md](THIRD_PARTY.md). For other terms, such as embedding tiko in a closed product, email hi@tiko.run.
