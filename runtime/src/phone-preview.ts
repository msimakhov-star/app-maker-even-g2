// Dev only (phone-preview.html, never built): the real phone page markup and code, driven with
// fixed states instead of the glasses, so its look can be checked in any browser. No server is
// called: /health is answered here.

import { EXAMPLES, validateSpec, type AppSpec, type Page } from '@appmaker/shared'

const html = await (await fetch('/index.html')).text()
const doc = new DOMParser().parseFromString(html, 'text/html')
document.head.append(...Array.from(doc.head.querySelectorAll('style, meta[name="viewport"], meta[name="color-scheme"]')))
doc.body.querySelectorAll('script').forEach(s => s.remove())
document.body.replaceChildren(...Array.from(doc.body.childNodes))

const realFetch = globalThis.fetch
globalThis.fetch = (input, init) =>
  String(input).endsWith('/health') ? Promise.resolve(new Response('{"ok":true}')) : realFetch(input, init)

const phone = await import('./phone.ts')

const spec = (key: string): AppSpec => {
  const r = validateSpec(EXAMPLES[key])
  if (!r.ok) throw new Error(r.errors.join('; '))
  return r.spec
}
const home = (saved: number): Page => ({
  containers: [
    { id: 'title', type: 'text', text: 'APP MAKER', x: 0, y: 0, w: 576, h: 60 },
    { id: 'how', type: 'text', input: true, x: 0, y: 60, w: 576, h: 228,
      text: `Hold and say the app you want.\nFor example: "a 30 second rest timer"\nor "a shopping list I can tick off"\n\n${saved ? `Tap: my apps (${saved})` : 'Tap: example apps'}` },
  ],
})

const timer = spec('rest-timer')
const saved = [
  { id: 'a1', name: timer.name, open: false },
  { id: 'a2', name: 'Shopping list', open: false },
  { id: 'a3', name: 'Push-ups', open: false },
  { id: 'a4', name: 'Running late', open: false },
]
const state = new URLSearchParams(location.search).get('state') ?? 'idle'
const host = {
  rename: () => null,
  remove: (id: string) => {
    const i = saved.findIndex(a => a.id === id)
    saved.splice(i, 1)
    phone.publish({ apps: [...saved], app: null, canChange: false, working: false })
  },
  open: () => {},
  change: () => new Promise<void>(r => setTimeout(r, 4000)),
  answer: async () => {},
}
phone.attachPhone(host)
phone.setStatus('Ready. Server: http://localhost:8787')

const running = state === 'running' || state === 'changing' || state === 'question'
const apps = state === 'first' ? [] : saved.map(a => ({ ...a, open: running && a.id === 'a1' }))
if (running) {
  phone.showGlasses({ page: timer.pages[timer.start]!, state: timer.state, hostMenu: ['Change by voice', 'Delete app'] })
  phone.setStatus(`Running "${timer.name}"`)
} else phone.showGlasses({ page: home(apps.length) })
phone.publish({ apps, app: running ? { spec: timer } : null, canChange: running && state !== 'changing', working: state === 'changing' })

if (state === 'question') {
  phone.showGlasses({ page: { containers: [
    { id: 'question', type: 'text', text: 'Should it beep when the rest is over?', x: 0, y: 0, w: 576, h: 96 },
    { id: 'options', type: 'list', items: ['Yes, one beep', 'No sound', 'Vibrate only'], input: true, x: 0, y: 96, w: 576, h: 192 },
  ] } })
  phone.setReply('question', 'Should it beep when the rest is over?', ['Yes, one beep', 'No sound', 'Vibrate only'])
}
if (state === 'cannot') phone.setReply('cannot', "Can't change that: the glasses have no camera. I kept the timer as it was.")
if (state === 'pair') phone.setStatus('Telegram: send the code 4821 to @AppMakerBot in Telegram')
if (state === 'delete') (document.querySelector('[aria-label="Delete Shopping list"]') as HTMLButtonElement).click()
// For checks from the browser console: the page module and the two pages used above.
Object.assign(globalThis, { phone, previewPages: { home: home(apps.length), timer: timer.pages[timer.start]! } })
