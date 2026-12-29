export const DEMO = 'https://demo.tiko.run/demo'
export const DOCS = 'https://docs.tiko.run'
// Screencasts for the site pages, cut to the app window.
export const MEDIA = 'https://media.tiko.run/site'
// The roadmap is a public, view-only board on the demo.
export const ROADMAP = 'https://demo.tiko.run/p/IGoVOBKKIi7IE-kGjrckETccZclVnrCM'
export const REPO = 'https://github.com/tiko-run/tiko'
export const INSTALL_SH = 'curl -fsSL https://tiko.run/install.sh | sh'
export const INSTALL_PS1 = 'irm https://tiko.run/install.ps1 | iex'
export const PRIVACY = '/privacy/'
export const CONTACT = 'hi@tiko.run'

// The header's Features menu and the footer's Features column. An entry points at a landing
// section until its own page exists; then swap the href.
export const FEATURE_PAGES = [
  { href: '/gantt/', title: 'Gantt and Planning', text: 'Stages, people, time off', icon: 'chart-gantt' },
  { href: '/#arrange', title: 'Infinite whiteboard', text: 'Frames, notes and arrows', icon: 'infinity' },
  { href: '/#reminders', title: 'Reminders on cards', text: 'On time or on a status', icon: 'bell-ring' },
  { href: '/#search', title: 'Search with ⌘K', text: 'Find and filter any card', icon: 'search' },
  { href: '/#together', title: 'Work together', text: 'Live cursors and sharing', icon: 'users-round' },
  { href: '/#self-host', title: 'Self-hosted', text: 'One command, your server', icon: 'server' },
]
export const USE_CASE_PAGES = [
  { href: '/use-cases/cross-team-board/', title: 'Cross-team board', text: 'Several teams and projects on one board', icon: 'layout-dashboard' },
  { href: '/#scenarios', title: 'Ten board layouts', text: 'Sprints, releases, incidents, your week', icon: 'layout-template' },
]

export const WAITLIST_URL = import.meta.env.PUBLIC_WAITLIST_URL || 'https://t.tiko.run/v1/waitlist'
// Cloudflare's always-pass test key in `astro dev`; the real one only works on tiko.run.
export const TURNSTILE_SITEKEY = import.meta.env.DEV ? '1x00000000000000000000AA' : '0x4AAAAAAFZdeZlrplRW-RBM'

export const TITLE = 'tiko: open-source canvas with live task cards from your tracker'
export const DESCRIPTION =
  'A self-hosted infinite canvas where the tasks from your tracker live as cards. Lay them out, link what blocks what, see them on a timeline. Statuses update on their own.'

export const FAQ = [
  {
    q: 'What is tiko?',
    a: 'tiko is an open-source, self-hosted whiteboard where the tasks from your tracker live as cards. You lay them out on an infinite canvas with frames, notes and arrows, and each card keeps showing the real status of its task.',
  },
  {
    q: 'Which trackers does tiko work with?',
    a: 'Jira Cloud, Jira Data Center and Server, GitHub issues and pull requests, Linear, and task lists over CalDAV, such as Nextcloud or Apple Reminders. Plane and others are planned. One board can mix tasks from several trackers.',
  },
  {
    q: 'Does tiko replace my tracker?',
    a: 'No. Your tracker stays the source of truth: tiko shows tasks as they are there and keeps its own layout, notes and plans on the board. Each person connects their own token and sees what their tracker access allows.',
  },
  {
    q: 'How fresh are the statuses?',
    a: 'Statuses refresh every 30 seconds while a board is open, with one batched request per board. A closed task is struck through.',
  },
  {
    q: 'Where is my data?',
    a: 'On your server, in its own Postgres. Tracker tokens are encrypted and never sent back to the browser. Usage counts carry no personal data and turn off with one setting.',
  },
  {
    q: 'How do I install it?',
    a: 'With one command on Linux, macOS or Windows: the installer sets up Docker if it is missing and starts the latest release. You can also run the Docker Compose file yourself or deploy to Railway or Render.',
  },
  {
    q: 'Is tiko free?',
    a: 'Yes. tiko is free software under AGPL-3.0: run it on your own server for as many people as you like. A hosted tiko Cloud with a free plan is coming.',
  },
]

// Our own copy only: wraps the product name for `.tiko` in set:html.
export const brand = (text: string) => text.replace(/\btiko\b/g, '<b class="tiko">tiko</b>')

// Trackers for the landing page: `live` ones work today, the rest are on the way.
export const TRACKERS = [
  { id: 'jira', name: 'Jira', live: true },
  { id: 'github', name: 'GitHub', live: true },
  { id: 'linear', name: 'Linear', live: true },
  { id: 'gitlab', name: 'GitLab' },
  { id: 'plane', name: 'Plane' },
  { id: 'notion', name: 'Notion' },
  { id: 'todoist', name: 'Todoist' },
  { id: 'ticktick', name: 'TickTick' },
  { id: 'trello', name: 'Trello' },
  { id: 'clickup', name: 'ClickUp' },
  { id: 'asana', name: 'Asana' },
  { id: 'confluence', name: 'Confluence' },
]
