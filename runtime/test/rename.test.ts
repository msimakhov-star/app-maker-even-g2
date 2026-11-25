// renameApp: trimming, the 20 character limit, unique names, empty names.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXAMPLES, LIMITS, validateSpec, type AppSpec } from '@appmaker/shared'
import { addApp, type SavedApp } from '../src/store.ts'
import { renameApp } from '../src/rename.ts'

const spec = (name: string): AppSpec => {
  const r = validateSpec({ ...(EXAMPLES['push-ups'] as object), name })
  assert.ok(r.ok)
  return r.spec
}
const two = (): SavedApp[] => addApp(addApp([], spec('One'), 1).apps, spec('Two'), 2).apps

test('renames, trims and collapses spaces', () => {
  const apps = two()
  const out = renameApp(apps, apps[0]!.id, '  Gym   sets ')!
  assert.equal(out[0]!.spec.name, 'Gym sets')
  assert.equal(out[1]!.spec.name, 'Two')
})

test('cuts to the app name limit', () => {
  const apps = two()
  const out = renameApp(apps, apps[0]!.id, 'x'.repeat(50))!
  assert.equal(out[0]!.spec.name.length, LIMITS.appNameChars)
})

test('a name taken by another app gets a number, the same name on itself does not', () => {
  const apps = two()
  assert.equal(renameApp(apps, apps[0]!.id, 'Two')![0]!.spec.name, 'Two 2')
  assert.equal(renameApp(apps, apps[0]!.id, 'One')![0]!.spec.name, 'One')
})

test('empty names and unknown ids change nothing', () => {
  const apps = two()
  assert.equal(renameApp(apps, apps[0]!.id, '   '), null)
  assert.equal(renameApp(apps, 'nope', 'X'), null)
})
