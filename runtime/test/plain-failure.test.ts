import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/api.ts'
import { plainFailure } from '../src/host/requests.ts'

const JARGON = /json|spec|generate|answer:|\d{3}/i

test('a failed generate never shows the server words on the lens', () => {
  const e = new ApiError('generate failed: answer: not valid JSON (Unexpected token)', 422, { errors: ['answer: not valid JSON'] })
  const why = plainFailure(e)
  assert.equal(why, 'The app came out wrong. Try again, or say it another way.')
  assert.doesNotMatch(why, JARGON)
})

test('every server status gets plain words', () => {
  for (const status of [400, 401, 404, 413, 422, 429, 500, 502, 503]) {
    const why = plainFailure(new ApiError(`generate failed (${status})`, status, { error: 'spec: must be an object' }))
    assert.doesNotMatch(why, JARGON, `status ${status}: ${why}`)
  }
})

test('messages written for the glasses in api.ts are kept', () => {
  assert.equal(plainFailure(new ApiError('Cannot reach the server', 0)), 'Cannot reach the server')
  assert.equal(plainFailure(new ApiError('The server sent an app that does not fit the glasses', 200)), 'The server sent an app that does not fit the glasses')
})

test('an unknown failure is plain too', () => {
  assert.equal(plainFailure(new TypeError('x is undefined')), 'Something went wrong. Try again.')
  assert.equal(plainFailure(undefined), 'Something went wrong. Try again.')
})
