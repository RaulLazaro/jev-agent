import test from 'node:test'
import assert from 'node:assert/strict'
import { validateQuestions, formatAnswers } from '../src/questions.js'

test('validates a mixed question map', () => {
  const q = validateQuestions({
    a: { type: 'noul', instructions: 'Is A true?' },
    b: { type: 'choice', instructions: 'Pick', criteria: { x: 'one', y: 'two' } },
    c: { type: 'score', instructions: 'Rate', criteria: ['low', 'high'] },
  })
  assert.deepEqual(Object.keys(q), ['a', 'b', 'c'])
  assert.equal(q.b.criteria.y, 'two')
})

test('rejects bad shapes with a path', () => {
  assert.throws(() => validateQuestions({}), /at least one question/)
  assert.throws(() => validateQuestions({ a: { type: 'nope', instructions: 'x' } }), /questions\.a\.type/)
  assert.throws(() => validateQuestions({ a: { type: 'noul', instructions: '' } }), /questions\.a\.instructions/)
  assert.throws(() => validateQuestions({ a: { type: 'choice', instructions: 'x', criteria: { one: 'x' } } }), /at least two options/)
  assert.throws(() => validateQuestions({ a: { type: 'score', instructions: 'x', criteria: ['only'] } }), /array of at least two/)
})

test('enforces provider option and question limits', () => {
  const tooMany = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`q${i}`, { type: 'noul', instructions: 'x' }]))
  assert.throws(() => validateQuestions(tooMany, 3, 0, 'the p provider'), /the p provider allows 3/)
  assert.throws(
    () => validateQuestions({ a: { type: 'choice', instructions: 'x', criteria: { a: 'a', b: 'b', c: 'c' } } }, 10, 2, 'the p provider'),
    /allows 2/,
  )
})

test('formats answers', () => {
  const text = formatAnswers({
    answers: {
      yes: { type: 'noul', noul: 0.91 },
      no: { type: 'noul', noul: 0.1 },
      pick: { type: 'choice', choice: 'a', confidence: 0.8, probabilities: { a: 0.8, b: 0.2 } },
    },
  }, ['yes', 'no', 'pick', 'missing'])
  assert.match(text, /yes: 0\.91 \(yes\)/)
  assert.match(text, /no: 0\.1 \(no\)/)
  assert.match(text, /pick: a \| confidence 0\.8/)
  assert.match(text, /missing: \(no answer\)/)
})
