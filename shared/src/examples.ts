// Hand-written specs used by tests, the server stub and the demo. The generation
// prompt shows them to the model as the patterns to copy, so keep each one small and idiomatic.
import pushUps from '../examples/push-ups.json' with { type: 'json' }
import runningLate from '../examples/running-late.json' with { type: 'json' }
import shoppingList from '../examples/shopping-list.json' with { type: 'json' }
import restTimer from '../examples/rest-timer.json' with { type: 'json' }
import coinFlip from '../examples/coin-flip.json' with { type: 'json' }
import carbonara from '../examples/carbonara.json' with { type: 'json' }
import intervals from '../examples/intervals.json' with { type: 'json' }
import remindMe from '../examples/remind-me.json' with { type: 'json' }

export const EXAMPLES: Record<string, unknown> = {
  'push-ups': pushUps,
  'running-late': runningLate,
  'shopping-list': shoppingList,
  'rest-timer': restTimer,
  'coin-flip': coinFlip,
  carbonara,
  // A timer with phases. Without this pattern in front of it the model reasons its way to the
  // countdown chain on every timer request: about 2,000 output tokens against 1,000, measured 25 Nov.
  intervals,
  'remind-me': remindMe,
}
