// @ts-check
import { defineConfig } from 'astro/config'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import starlight from '@astrojs/starlight'
import starlightOpenAPI, { openAPISidebarGroups } from 'starlight-openapi'
import starlightSidebarTopics from 'starlight-sidebar-topics'
import { byNewest } from './src/lib/releases.mjs'

// Release pages are named 2026-10-21; the sidebar shows them as versions, newest first.
const releases = readdirSync(new URL('./src/content/docs/whats-new/', import.meta.url))
  .filter((file) => file.endsWith('.mdx'))
  .map((file) => file.slice(0, -4))
  .sort(byNewest)
  .map((name) => ({
    slug: `whats-new/${name}`,
    label: name.replaceAll('-', '.'),
  }))

export default defineConfig({
  site: 'https://docs.tiko.run',
  // A fixed address for the newest release page, so links from the site never go stale.
  // The roadmap moved to a public board; old links to the page land there.
  // Board timers became reminders; links to the old page address keep working.
  redirects: {
    '/whats-new/latest': `/${releases[0].slug}/`,
    '/roadmap': 'https://demo.tiko.run/p/IGoVOBKKIi7IE-kGjrckETccZclVnrCM',
    '/focus-and-timers': '/focus-and-reminders/',
    '/architecture': 'https://github.com/tiko-run/tiko/blob/main/CONTRIBUTING.md',
  },
  integrations: [
    starlight({
      title: 'tiko',
      // MDX pages get code styles as a file, since inline styles break inside <Tabs>; Head.astro loads it before a page swap.
      expressiveCode: { styleOverrides: { codeFontSize: '0.875rem' } },
      logo: {
        light: './src/assets/logo-light.svg',
        dark: './src/assets/logo-dark.svg',
        replacesTitle: true,
      },
      description: 'User guide for tiko, an open-source infinite canvas for your tasks.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/tiko-run/tiko' }, { icon: 'discord', label: 'Discord', href: 'https://tiko.run/discord' }],
      editLink: { baseUrl: 'https://github.com/tiko-run/tiko/edit/main/docs/guide/' },
      customCss: [
        '@fontsource-variable/ibm-plex-sans',
        '@fontsource-variable/jetbrains-mono',
        './src/styles/tiko.css',
      ],
      // Marks pages flagged experimental in the sidebar (src/routeData.ts).
      routeMiddleware: './src/routeData.ts',
      components: {
        Head: './src/components/Head.astro',
        Header: './src/components/Header.astro',
        PageTitle: './src/components/PageTitle.astro',
        Sidebar: './src/components/Sidebar.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
      },
      plugins: [
        // The API v1 reference, from the schema `make openapi` writes.
        starlightOpenAPI([
          {
            base: 'reference',
            schema: './openapi.json',
            sidebar: { label: 'API', collapsed: false, operations: { badges: true } },
            snippets: {
              operation: {
                clients: {
                  shell: ['curl'],
                  python: ['requests'],
                  javascript: ['fetch'],
                  go: ['nethttp'],
                },
              },
            },
          },
        ]),
        {
          name: 'tiko-reference',
          hooks: {
            // After starlight-openapi's own middleware, which fills in the reference sidebar.
            'config:setup'({ addRouteMiddleware }) {
              const entrypoint = fileURLToPath(new URL('./src/referenceRoute.ts', import.meta.url))
              addRouteMiddleware({ entrypoint, order: 'post' })
            },
          },
        },
        // One sidebar per tab of the top bar.
        starlightSidebarTopics(
          [
            {
              id: 'docs',
              label: 'Docs',
              link: '/',
              icon: 'open-book',
              items: [
                { label: 'Get started', items: ['index', 'why', 'install', 'quick-start'] },
                {
                  label: 'Boards',
                  items: [
                    'home',
                    'my-day',
                    'adding-tasks',
                    'on-the-board',
                    'what-you-can-add',
                    'search',
                    'keyboard-shortcuts',
                    'moving-boards',
                    {
                      label: 'Working together',
                      collapsed: true,
                      items: [
                        { slug: 'working-together', label: 'Overview' },
                        'working-together/live-editing',
                        'working-together/reactions-and-voting',
                      ],
                    },
                  ],
                },
                {
                  label: 'Modules',
                  items: [
                    // A nested group folds open under its static section title.
                    {
                      label: 'Gantt',
                      collapsed: true,
                      items: [
                        { slug: 'gantt', label: 'Overview' },
                        'gantt/stages',
                        'gantt/columns-and-filters',
                        'gantt/working-time',
                      ],
                    },
                    'calendar',
                    'focus-and-reminders',
                  ],
                },
                { label: 'Trackers', items: ['trackers', 'own-tasks', 'jira-data-center', 'jira-cloud', 'github-issues', 'linear', 'todoist', 'caldav'] },
                { label: 'API', items: ['ai-agents', 'api', 'api-keys', 'webhooks'] },
                {
                  label: 'Self-hosting',
                  items: ['configuration', 'updates', 'data-and-upgrades', 'monitoring', 'demo'],
                },
                { label: 'Security and privacy', items: ['security', 'privacy'] },
              ],
            },
            {
              id: 'reference',
              label: 'Reference',
              link: '/reference/',
              icon: 'seti:json',
              items: openAPISidebarGroups,
            },
            {
              id: 'whats-new',
              label: "What's new",
              link: '/whats-new/',
              icon: 'rocket',
              items: [
                { slug: 'whats-new', label: 'Overview' },
                { label: 'All releases', items: releases },
              ],
            },
          ],
          // The reference pages are generated after the topics are matched, so they are claimed by path.
          { topics: { reference: ['/reference/**'] } },
        ),
      ],
    }),
  ],
})
