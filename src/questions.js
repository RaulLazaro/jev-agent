export const QUESTION_TYPES = ['noul', 'choice', 'score']

/**
 * Validate the caller's question map before spending a request.
 * Throws with the offending path so the model can fix it.
 */
export function validateQuestions(questions, maxQuestions = 200, maxOptions = 0, scope = 'this tool') {
  if (questions === null || typeof questions !== 'object' || Array.isArray(questions)) {
    throw new Error('`questions` must be an object of {type, instructions, criteria?}')
  }
  const names = Object.keys(questions)
  if (names.length === 0) throw new Error('at least one question is required')
  if (names.length > maxQuestions) {
    throw new Error(`too many questions (${names.length}); ${scope} allows ${maxQuestions}`)
  }
  const out = {}
  for (const key of names) {
    const q = questions[key]
    if (q === null || typeof q !== 'object' || Array.isArray(q)) {
      throw new Error(`questions.${key} must be an object`)
    }
    if (!QUESTION_TYPES.includes(q.type)) {
      throw new Error(
        `questions.${key}.type: expected one of 'noul', 'choice', 'score' (got ${JSON.stringify(q.type)})`,
      )
    }
    const instructions = q.instructions
    if (typeof instructions !== 'string' || instructions.trim().length === 0) {
      const shown = instructions === undefined ? 'undefined' : String(JSON.stringify(instructions)).slice(0, 60)
      throw new Error(`questions.${key}.instructions must be a non-empty string (got ${shown})`)
    }
    const entry = { type: q.type, instructions }
    if (q.type === 'choice') {
      if (q.criteria === null || typeof q.criteria !== 'object' || Array.isArray(q.criteria)) {
        throw new Error(`questions.${key}.criteria must be an object of label → description for a choice`)
      }
      const options = Object.keys(q.criteria)
      if (options.length < 2) {
        throw new Error(`questions.${key}.criteria needs at least two options`)
      }
      if (maxOptions > 0 && options.length > maxOptions) {
        throw new Error(
          `questions.${key}.criteria has ${options.length} options; ${scope} allows ${maxOptions}`,
        )
      }
      entry.criteria = q.criteria
    } else if (q.type === 'score') {
      if (!Array.isArray(q.criteria) || q.criteria.length < 2) {
        throw new Error(
          `questions.${key}.criteria must be an array of at least two ordered labels for a score`,
        )
      }
      entry.criteria = q.criteria
    } else if (q.criteria !== undefined && q.criteria !== null) {
      entry.criteria = q.criteria
    }
    // defineProperty avoids prototype pollution on questions named "__proto__".
    Object.defineProperty(out, key, {
      value: entry,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out
}

/** One human-readable line per answer. */
export function formatAnswers(payload, names) {
  const answers = payload?.answers ?? {}
  const lines = []
  for (const key of names) {
    const a = answers[key]
    if (a === undefined) {
      lines.push(`${key}: (no answer)`)
    } else if (a.type === 'noul') {
      lines.push(`${key}: ${a.noul}${a.noul >= 0.5 ? ' (yes)' : ' (no)'}`)
    } else if (a.type === 'choice') {
      lines.push(`${key}: ${a.choice} | confidence ${a.confidence} | ${JSON.stringify(a.probabilities)}`)
    } else if (a.type === 'score') {
      lines.push(`${key}: ${a.score} | confidence ${a.confidence} | ${JSON.stringify(a.probabilities)}`)
    } else {
      lines.push(`${key}: ${JSON.stringify(a)}`)
    }
  }
  return lines.join('\n')
}
