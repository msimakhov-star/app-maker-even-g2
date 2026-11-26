# Plan 001: The validator rejects every spec that would break at run time or leak connector text

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report: do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 4e4cb6e..HEAD -- shared/src/validate.ts shared/src/spec.ts shared/test`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding. On a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (some specs that pass today will be rejected; that is the point)
- **Depends on**: none
- **Category**: bug, security
- **Planned at**: commit `4e4cb6e`, 2026-11-25

## Why this matters

An LLM writes each app as a JSON "spec". `validateSpec` in `shared/src/validate.ts` is the only gate between that output and the glasses: a spec that passes is run as it is. Three kinds of bad spec pass today, each confirmed by running `validateSpec`:

1. **Page names that are JavaScript built-ins.** `"start": "constructor"` passes, and the app then opens to a frozen screen because the runtime reads a function as a page.
2. **Writes of the wrong type.** `set` of the string `"30"` into a number key passes, and a countdown shown as `{secs:mmss}` then prints the literal text `{secs:mmss}`. `ask_ai` or `call` writing into a number or list key passes, and silently destroys a timer or a list. Writing `"30"` where `30` was meant is a likely model mistake, and today it ships as a broken app instead of being caught by the repair round.
3. **Connector text reaching the model.** The project's safety rule says text that came from Telegram or Notion must never be sent to the model. Two routes around the check pass today, both through the `{item}` variable.

After this plan, all three are rejected with an error message the model can act on, so the existing one-shot repair round fixes them before the wearer ever sees the app.

## Current state

Files:
- `shared/src/validate.ts`: the validator. One exported function, `validateSpec(input: unknown): ValidationResult`. Everything else is local helpers.
- `shared/src/spec.ts`: the TypeScript types of the spec. **Its full source text is also pasted into the LLM prompt**, so its doc comments are instructions to the model.
- `shared/test/spec-v2.test.ts`: validator tests for Spec v2. Model new tests on it.
- `runtime/src/engine.ts`: the interpreter. Read only, to understand what it assumes. Do not edit.

Excerpts (line numbers at `4e4cb6e`):

`shared/src/validate.ts:38-39` and `:55-64`, the kind helpers you will reuse:
```ts
const isScalar = (v: unknown) => ['string', 'number', 'boolean'].includes(typeof v)
const kindOf = (v: unknown): Kind | undefined => (Array.isArray(v) ? 'list' : isScalar(v) ? (typeof v as Kind) : undefined)
...
  const kinds = new Map<string, Kind | undefined>()
  ...
  const isKey = (k: unknown): k is string => typeof k === 'string' && kinds.has(k)
  const isKind = (k: unknown, kind: Kind): k is string => isKey(k) && kinds.get(k) === kind
```

`shared/src/validate.ts:73`, the start-page check:
```ts
  if (typeof s.start !== 'string' || !(s.start in s.pages)) err('start', `must name one of the pages: ${pageIds.join(', ')}`)
```

`shared/src/validate.ts:108-109`, an existing helper for "must be a string key":
```ts
    const needStringKey = (field: 'into') => {
      if (!isKind(a[field], 'string')) err(`${path}.${field}`, 'must be a string state key')
```

`shared/src/validate.ts:118-123`, `set`:
```ts
      case 'set':
        needKey()
        if (isKind(a.key, 'list')) err(`${path}.key`, 'set cannot change a list; use push, tick, untick_all or remove')
        if (!isScalar(a.to)) err(`${path}.to`, 'must be a string, number or boolean')
        else if (typeof a.to === 'string') checkText(`${path}.to`, a.to, ctx)
        break
```

`shared/src/validate.ts:133-135`, `go`:
```ts
      case 'go':
        if (typeof a.page !== 'string' || !(a.page in (s.pages as object))) err(`${path}.page`, 'must name a page')
        break
```

`shared/src/validate.ts:148` (inside `case 'call'`) and `:154` (inside `case 'ask_ai'`):
```ts
        if (a.into !== undefined && !isKey(a.into)) err(`${path}.into`, 'must be a state key')
...
        if (!isKey(a.into)) err(`${path}.into`, 'must be a state key')
```

`shared/src/validate.ts:91` and `:101`, how every action is recorded for the connector-text check:
```ts
  const seen: { path: string; a: Record<string, unknown>; selectKey?: string }[] = []
  ...
    seen.push({ path, a, selectKey: ctx.select?.key })
```

`shared/src/validate.ts:245-258`, the three places `onSelect` is checked. A list with fixed `items` passes `{ vars: SELECT_VARS }` and no `select`. A list bound to state with `itemsFrom` passes `select: { key: c.itemsFrom, ticks: ... }`.

`shared/src/validate.ts:313-342`, the connector-text check, whole:
```ts
function checkConnectorText(
  seen: { path: string; a: Record<string, unknown>; selectKey?: string }[],
  err: (p: string, m: string) => void,
) {
  const tainted = new Set<string>()
  for (const { a } of seen)
    if (a.do === 'call' && READ_CONNECTORS.includes(a.connector as ConnectorName) && typeof a.into === 'string') tainted.add(a.into)

  const reachesTainted = (template: unknown) =>
    typeof template === 'string' && refsIn(template).some(r => tainted.has(r.key))
  for (let changed = true; changed; ) {
    changed = false
    for (const { a } of seen) {
      const source = a.do === 'set' ? a.to : a.do === 'push' ? a.value : undefined
      if (typeof a.key === 'string' && !tainted.has(a.key) && reachesTainted(source)) {
        tainted.add(a.key)
        changed = true
      }
    }
  }

  for (const { path, a, selectKey } of seen) {
    if (a.do !== 'ask_ai' || typeof a.prompt !== 'string') continue
    const hit = refsIn(a.prompt).find(r => tainted.has(r.key) || (r.key === 'item' && selectKey !== undefined && tainted.has(selectKey)))
    if (hit) err(`${path}.prompt`, `{${hit.key}} holds text from a connector; text from a connector must never reach the model`)
  }
}
```
`refsIn(template)` comes from `shared/src/template.ts` and returns `{ key: string; prop?: ...; format?: ... }[]`, one entry per `{key}` in the text.

What the engine does with these actions (`runtime/src/engine.ts`, read only):
- `set` stores `fill(a.to, vars)` when `to` is a string, otherwise `a.to` itself. So a string `to` always stores a string.
- `ask_ai` and `call` store a **string** into `into`.
- In a list's `onSelect`, `{item}` is the text of the selected row. For a list with fixed `items`, that is the filled template of that item. For a list bound with `itemsFrom`, it is the stored item.

The rule these checks defend, from `shared/src/spec.ts:9`: "The type of a state key (string, number, boolean or list) never changes."

Conventions to match:
- Error messages are `path: message`, written so an LLM can fix the spec from the message alone. See any `err(...)` call above.
- Comments explain why, not what. No em dashes or en dashes in comments or messages.
- Tests use the `app(...)`, `assertOk` and `assertError(spec, fragment)` helpers at the top of `shared/test/spec-v2.test.ts`.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Install | `npm install` | exit 0 |
| Shared tests only | `npm test -w shared` | all pass |
| Typecheck and all tests | `npm run check` | exit 0, every workspace reports `fail 0` |

## Scope

**In scope** (the only files you should modify):
- `shared/src/validate.ts`
- `shared/src/spec.ts` (doc comments only, step 4)
- `shared/test/spec-v2.test.ts` (add tests)

**Out of scope** (do NOT touch, even though they look related):
- `runtime/src/engine.ts` and `runtime/src/render.ts`: the fix belongs in the validator, so that a bad spec is repaired by the model before it runs. Do not add defensive code to the engine.
- `shared/examples/*.json`: they must keep validating unchanged. If one fails, that is a STOP condition.
- `server/src/generate.ts`: the prompt reads `spec.ts` from disk, so it updates itself.
- Any type in `spec.ts`. Only comments change.

## Git workflow

- Branch: `plan-001-validator-hardening`, created from `origin/main`.
- One commit per step is fine. Message style, from `git log`: a plain sentence, for example `Spec v2: timer, tick-off list, voice input, random pick`.
- Do NOT add a `Co-Authored-By` line.
- Do NOT push or open a pull request unless the operator told you to. If told to open one, label it `contract`: it changes what `spec.ts` tells the model.

## Steps

### Step 1: Page names must be the spec's own keys

In `shared/src/validate.ts`, replace both `in` checks with `Object.hasOwn`:
- line 73: `!(s.start in s.pages)` becomes `!Object.hasOwn(s.pages, s.start)`
- line 134: `!(a.page in (s.pages as object))` becomes `!Object.hasOwn(s.pages as object, a.page)`

Add one test to `shared/test/spec-v2.test.ts`: `start: 'constructor'` is rejected with an error containing `start`, and a `go` action to page `'toString'` is rejected with an error containing `must name a page`.

**Verify**: `grep -n " in s.pages\| in (s.pages" shared/src/validate.ts` prints nothing, and `npm test -w shared` passes.

### Step 2: A write must match the type of its key

In `case 'set'` (line 118), after the existing checks, add: when `a.key` is a state key and `a.to` is a scalar, `typeof a.to` must equal the key's kind (`kinds.get(a.key)`). Error on `${path}.to`:
`must be a <kind> because "<key>" is a <kind> (write 30, not "30")` for a number key, and the matching wording for boolean and string keys. A string `to` with templates is only valid for a string key.

In `case 'call'` (line 148): when `a.into` is given it must be a **string** key. Reuse the wording of `needStringKey`: `must be a string state key`.

In `case 'ask_ai'` (line 154): `a.into` must be a **string** key. Use `needStringKey('into')`.

Add tests, one accepted and one rejected each:
- `set` a number key to a number passes; to the string `"30"` is rejected.
- `set` a boolean key to `"yes"` is rejected; `set` a string key to `"Count: {n}"` passes.
- `ask_ai` into a number key is rejected; into a string key passes.
- `call` with `connector: 'telegram.read'` into a list key is rejected; into a string key passes.

**Verify**: `npm test -w shared` passes, including the existing test `every example validates`.

### Step 3: Close the two `{item}` routes around the connector-text rule

The two specs that pass today and must be rejected:

(a) A list with fixed items built from connector text:
```json
{ "id": "a", "type": "list", "items": ["{msg}"], "input": true,
  "onSelect": [{ "do": "ask_ai", "prompt": "{item}", "into": "s" }] }
```
where another action does `{ "do": "call", "connector": "telegram.read", "into": "msg" }`.

(b) A list bound to a tainted list key, where `{item}` is copied into a state key first:
```json
"on": { "swipe_up": [ { "do": "call", "connector": "telegram.read", "into": "msg" },
                      { "do": "push", "key": "l", "value": "{msg}" } ],
        "swipe_down": [ { "do": "ask_ai", "prompt": "{s}", "into": "s" } ] }
```
with a list container `{ "itemsFrom": "l", "onSelect": [{ "do": "set", "key": "s", "to": "{item}" }] }`.

Change `checkConnectorText` and its inputs:
1. Record more about the list an action belongs to. Extend the `seen` entry type (lines 91 and 318) with `selectItems?: string[]`: the fixed `items` templates of the list whose `onSelect` the action is in. Extend `Ctx.select` (line 31) or pass a new optional `Ctx` field so that `seen.push` (line 101) can fill it for a list with fixed items (line 245 and line 258), and keep filling `selectKey` for a bound list (line 254).
2. Inside `checkConnectorText`, add a helper `itemTainted(entry)`: true when `entry.selectKey` is tainted, or when any template in `entry.selectItems` references a tainted key.
3. In the spreading loop, a `set.to` or `push.value` template also reaches tainted text when it references `item` and `itemTainted(entry)` is true. The loop must therefore iterate over whole entries, not just `a`.
4. In the final loop, an `ask_ai` prompt is an error when it references a tainted key, or references `item` and `itemTainted(entry)` is true.
Keep the error message text unchanged.

Add tests:
- spec (a) is rejected with an error containing `text from a connector`.
- spec (b) is rejected with the same fragment.
- Control that must still pass: a list with fixed items `["Dogs", "Cats"]` and `onSelect: [{ do: 'ask_ai', prompt: 'One fact about {item}', into: 's' }]`, with no read connector anywhere.
- Control that must still pass: a `telegram.read` into `msg` shown in a text container, with an `ask_ai` whose prompt does not reference `msg`.

**Verify**: `npm test -w shared` passes with the 4 new tests.

### Step 4: Tell the model the rules

`shared/src/spec.ts` is pasted into the LLM prompt. Update doc comments only:
- On the `set` action: add "`to` must have the same type as the key: a number for a number key, true or false for a boolean key. Text (with templates) only for a string key."
- On the `call` action: "`into` must be a STRING state key."
- On the `ask_ai` action: "`into` must be a STRING state key."

**Verify**: `git diff shared/src/spec.ts` shows comment lines only, and `npm run check` exits 0.

## Test plan

- About 10 new tests in `shared/test/spec-v2.test.ts`, listed in steps 1 to 3, each with a rejected case and, where named, an accepted control.
- Pattern: the existing test `set: rejected on a list key` at `shared/test/spec-v2.test.ts:49`.
- Verification: `npm run check` exits 0. The shared workspace reported 47 passing tests before this plan, so it must report at least 55 after.

## Done criteria

ALL must hold:

- [ ] `npm run check` exits 0, every workspace reports `fail 0`
- [ ] `npm test -w shared` reports at least 55 passing tests
- [ ] `grep -n " in s.pages\| in (s.pages" shared/src/validate.ts` returns no matches
- [ ] `git diff --stat` lists only `shared/src/validate.ts`, `shared/src/spec.ts` and `shared/test/spec-v2.test.ts`
- [ ] `git diff shared/src/spec.ts` contains comment changes only
- [ ] `plans/README.md` status row updated (unless a reviewer maintains it)

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the lines in "Current state" does not match the excerpts.
- Any file in `shared/examples/` fails validation after your change. Report which example and which error. Do not weaken the rule and do not edit the example.
- An existing test fails and the only way to make it pass is to change what it asserts.
- Step 3 seems to need a change to `shared/src/template.ts` or to the engine.
- A step's verification fails twice after a reasonable fix attempt.

## Maintenance notes

- Any new action that writes into a state key must get the same type check as `set`, `call` and `ask_ai`.
- Any new source of third-party text (a new read connector, a web lookup) must be added to `READ_CONNECTORS` in `shared/src/spec.ts`, or the connector-text check will not see it.
- Reviewer: rerun `npm run eval -w server` (needs an LLM provider, see `CLAUDE.md`) and compare `server/eval/TALLY.md` with the committed one. The stricter rules should move a few rows from "valid first time" to "valid after repair" and none to "failed". If rows fail, the error messages from step 2 are not clear enough for the model.
- Deferred on purpose: capping the length of text that `set` can build up (`set big "{big}{big}"` doubles on every tap), and enforcing the 1,000 character page budget after templates are filled. Both need changes in `runtime/src/render.ts` and are a separate plan.
