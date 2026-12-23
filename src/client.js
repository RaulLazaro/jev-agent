/**
 * HTTP client for the System One contract, with retry, cancellation and
 * secret redaction. The API key never appears in thrown errors.
 */
export const RETRY_DELAYS_MS = [1000, 3000, 8000, 15000, 25000]
export const RETRY_AFTER_CAP_MS = 30000

export function redactSecret(text, secret) {
  const out = String(text ?? '')
  const key = typeof secret === 'string' ? secret.trim() : ''
  return key.length >= 8 ? out.split(key).join('[redacted]') : out
}

function waitRetry(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}

function cancelledError(lastError) {
  const why = lastError && lastError !== 'no attempt was made' ? ` (last attempt: ${lastError})` : ''
  return new Error(`jev request cancelled: the caller aborted the execution${why}`)
}

export async function callJev({
  url,
  model,
  apiKey,
  state,
  questions,
  timeoutMs = 60000,
  signal,
  fetchImpl,
  userAgent = 'jev-agent/0.1.0',
}) {
  const doFetch = fetchImpl ?? globalThis.fetch
  const payload = model ? { model, state, questions } : { state, questions }
  const body = JSON.stringify(payload)
  let lastError = 'no attempt was made'

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (signal?.aborted) throw cancelledError(lastError)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 60000))
    const relay = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', relay, { once: true })
    }

    let response
    try {
      response = await doFetch(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          'user-agent': userAgent,
        },
        body,
        signal: controller.signal,
      })
    } catch (error) {
      if (signal?.aborted) throw cancelledError(redactSecret(String(error?.message ?? error), apiKey))
      lastError = controller.signal.aborted
        ? 'the request timed out'
        : redactSecret(String(error?.message ?? error), apiKey)
      if (attempt < RETRY_DELAYS_MS.length) {
        await waitRetry(RETRY_DELAYS_MS[attempt], signal)
        continue
      }
      throw new Error(`jev request failed: ${lastError}`)
    } finally {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', relay)
    }

    const text = await response.text()
    if (response.ok) {
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(redactSecret(`jev returned a non-JSON body: ${text.slice(0, 200)}`, apiKey))
      }
    }

    lastError = redactSecret(`HTTP ${response.status}: ${text.slice(0, 300)}`, apiKey)
    const retryable = response.status === 429 || response.status >= 500
    const after = Number(response.headers.get('retry-after')) * 1000
    if (Number.isFinite(after) && after > RETRY_AFTER_CAP_MS) {
      throw new Error(
        `jev rate limit reached and the provider asks to retry in ${Math.ceil(after / 60000)} min, `
        + `so this call is not retried (cap ${RETRY_AFTER_CAP_MS / 1000}s). Last response: ${lastError}`,
      )
    }
    if (retryable && attempt < RETRY_DELAYS_MS.length) {
      const wait = Number.isFinite(after) && after > 0 ? after : RETRY_DELAYS_MS[attempt]
      await waitRetry(Math.min(wait, RETRY_AFTER_CAP_MS), signal)
      continue
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `jev rejected the credential (${lastError}). Check the API key for the selected provider: run \`jev status\` or \`jev setup\`.`,
      )
    }
    throw new Error(`jev request failed: ${lastError}`)
  }
  throw new Error(`jev request failed after retries: ${lastError}`)
}
