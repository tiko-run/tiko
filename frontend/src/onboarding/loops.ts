// Small drawings in the board's own look, one per tour step, after the feature loops on
// tiko.run. Plain markup and CSS: no media files, the theme's colors, still under reduced motion.
// Keys, names and tasks are made up.
import '@/onboarding/loops.css'
import type { StepId } from '@/onboarding/tour'

// Lucide's bookmark, square-check and bug, the icons a card gives these types.
const TYPES = {
  story:
    '<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>',
  task: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m16 9-5.5 5.5L8 12"/>',
  bug: '<path d="M12 20v-9M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4zM14.12 3.88 16 2M21 21a4 4 0 0 0-3.81-4M21 5a4 4 0 0 1-3.55 3.97M22 13h-4M3 21a4 4 0 0 1 3.81-4M3 5a4 4 0 0 0 3.55 3.97M6 13H2m6-11 1.88 1.88M9 7.13V6a3 3 0 1 1 6 0v1.13"/>',
}
const icon = (type: keyof typeof TYPES) =>
  `<svg class="tl-ty" viewBox="0 0 24 24" aria-hidden="true">${TYPES[type]}</svg>`

const card = (key: string, title: string, type: keyof typeof TYPES, extra = '', style = '') =>
  `<div class="tl-card${extra}" style="${style}">${icon(type)}<span class="tl-k">${key}</span>${title}</div>`

const lozenge = (status: 'todo' | 'progress' | 'done', text: string) =>
  `<span class="tl-lz ${status}">${text}</span>`

export const LOOPS: Record<StepId, string> = {
  welcome: `<div class="tl-art tl-live">
    <span class="tl-chip"><i></i>Synced just now</span>
    ${card('DEMO-12', `Retry payments${lozenge('progress', 'In Progress')}`, 'story', '', '--y:40px')}
    ${card('DEMO-18', `Billing cron<span class="tl-swap">${lozenge('progress', 'In Review')}${lozenge('done', 'Done')}</span>`, 'task', ' tl-turning', '--y:84px')}
    ${card('DEMO-27', `Flaky login test${lozenge('todo', 'To Do')}`, 'bug', '', '--y:128px')}
  </div>`,

  add: `<div class="tl-art tl-add">
    <div class="tl-in">
      <span class="tl-q tl-q1" style="--n:7ch">DEMO-12</span>
      <span class="tl-q tl-q2" style="--n:14ch">project = DEMO</span>
      <span class="tl-q tl-q3" style="--n:22ch">tracker.example/DEMO-7</span>
    </div>
    ${card('DEMO-12', 'Retry payments', 'story', ' tl-c1', '--y:64px')}
    ${card('DEMO-14', 'Invoice export', 'task', ' tl-c2', '--y:104px')}
    ${card('DEMO-7', 'Card for a pasted link', 'bug', ' tl-c3', '--y:144px')}
  </div>`,

  search: `<div class="tl-art tl-find">
    <div class="tl-pal">
      <div class="tl-pal-in"><span class="tl-typed">status:</span><span class="tl-filter">Status: In Review</span><i></i></div>
      <div class="tl-row on">${icon('task')}<span class="tl-k">DEMO-18</span><span>Billing cron</span><small>In Review</small></div>
      <div class="tl-row">${icon('story')}<span class="tl-k">DEMO-31</span><span>New pricing page</span><small>In Review</small></div>
      <div class="tl-row">${icon('bug')}<span class="tl-k">DEMO-40</span><span>Typo in footer</span><small>In Review</small></div>
    </div>
  </div>`,

  timer: `<div class="tl-art tl-wait">
    <span class="tl-list">Reminders <b>1</b></span>
    <span class="tl-cube"><span class="tl-run">2m</span><span class="tl-fired">●</span></span>
    ${card('DEMO-18', `Billing cron${lozenge('progress', 'In Review')}`, 'task', '', '--x:72px;--y:46px')}
    <div class="tl-went"><b>Ping QA about the cron</b><small>On DEMO-18 · Went off at 15:30</small></div>
  </div>`,

  gantt: `<div class="tl-art tl-plan">
    <div class="tl-gm">
      <div class="tl-gm-head">Oct<span>5</span><span>12</span><span>19</span><span>26</span></div>
      <div class="tl-gm-row"><i class="progress" style="--l:6%;--w:38%"></i></div>
      <div class="tl-gm-row"><i class="done" style="--l:24%;--w:34%;--t:0.25s"></i></div>
      <div class="tl-gm-row"><i class="tl-dropped" style="--l:60%;--w:30%;--t:0.5s"></i></div>
      <span class="tl-gm-today"></span>
    </div>
    ${card('DEMO-12', 'Retry payments', 'story', ' tl-dragged', '--x:24px;--y:142px')}
  </div>`,

  arrange: `<div class="tl-art tl-arrange">
    <div class="tl-fr"><b>Ideas</b></div>
    <i class="tl-st yellow">Split the cron</i>
    <i class="tl-st blue">Ask QA first</i>
    <span class="tl-guide"></span>
  </div>`,
}
