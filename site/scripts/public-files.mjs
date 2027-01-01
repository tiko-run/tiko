// Files the site serves next to its pages: the installers and brand pictures of this checkout,
// and the redirects: tiko.run/<guide page> leads to the guide, as when the whole domain did, and
// tiko.run/discord to the community.
import { copyFileSync, readdirSync, writeFileSync } from 'node:fs'

const DOCS = 'https://docs.tiko.run'
// When the invitation changes, change it here only.
const DISCORD = 'https://discord.gg/MY3QtFwA5P'

const copies = {
  'install.sh': '../install/install.sh',
  'install.ps1': '../install/install.ps1',
  'favicon.svg': '../brand/app-icon/favicon.svg',
  'apple-touch-icon.png': '../brand/app-icon/apple-touch-icon.png',
  'og.png': '../brand/social/site-share.png',
}
for (const [name, source] of Object.entries(copies)) copyFileSync(source, `public/${name}`)

// /demo is the demo itself, not the guide's page about it; a page of the site keeps its own path.
const own = new Set(readdirSync('src/pages').map((file) => file.replace(/\.astro$/, '')))
const pages = readdirSync('../docs/guide/src/content/docs')
  .map((file) => file.replace(/\.mdx?$/, ''))
  .filter((page) => page !== 'index' && page !== 'demo' && !own.has(page))
  .sort()

const lines = [
  '/demo https://demo.tiko.run/demo 302',
  '/demo/* https://demo.tiko.run/demo 302',
  `/discord ${DISCORD} 302`,
  `/discord/ ${DISCORD} 302`,
  ...pages.flatMap((page) => [
    `/${page} ${DOCS}/${page}/ 302`,
    `/${page}/ ${DOCS}/${page}/ 302`,
  ]),
]
writeFileSync('public/_redirects', `${lines.join('\n')}\n`)
