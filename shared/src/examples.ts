// Hand-written specs used by tests, the server stub and the demo.
import pushUps from '../examples/push-ups.json' with { type: 'json' }
import physicsQuiz from '../examples/physics-quiz.json' with { type: 'json' }
import runningLate from '../examples/running-late.json' with { type: 'json' }

export const EXAMPLES: Record<string, unknown> = {
  'push-ups': pushUps,
  'physics-quiz': physicsQuiz,
  'running-late': runningLate,
}
