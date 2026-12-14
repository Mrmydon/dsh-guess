/**
 * The one-shot model call behind a prediction.
 *
 * A bare `ctx.llm` call appends no session event, so the text never enters the
 * transcript, the token meter or the context window — but the provider bills it.
 */

import { readConfig, readNumber, readString } from './config.js'
import { diag } from './diag.js'
import { buildPromptPayload, loadSystemPrompt, sanitizePrediction } from './prompt.js'

/** Hard cap on the prediction handed back to the Client. */
const MAX_PREDICTION_CHARS = 800

/**
 * @param {unknown} config effective row configuration.
 * @param {unknown[]} args diagnostic payload.
 * @returns {void}
 */
function log(config, ...args) {
  if (readConfig(config, 'debug', false) === true) console.log('[dsh-guess]', ...args)
}

/**
 * Resolve the model route: an explicit pin, else the session's own route, else
 * the app default. Predictions never silently cross providers.
 *
 * @param {object} ctx plugin context.
 * @param {unknown} config effective row configuration.
 * @param {{ requestHeader?: () => ({ config?: { provider?: string, model?: string } } | undefined) }} session live session.
 * @returns {{ provider: string, model: string } | undefined} the route, or undefined when none is usable.
 */
function resolveRoute(ctx, config, session) {
  const pinnedProvider = readString(readConfig(config, 'provider', ''), '').trim()
  const pinnedModel = readString(readConfig(config, 'model', ''), '').trim()
  if (pinnedProvider !== '' && pinnedModel !== '') return { provider: pinnedProvider, model: pinnedModel }

  const header = typeof session.requestHeader === 'function' ? session.requestHeader() : undefined
  const fromHeader = header === null || header === undefined ? undefined : header.config
  if (fromHeader !== undefined && typeof fromHeader.provider === 'string' && typeof fromHeader.model === 'string') {
    return { provider: fromHeader.provider, model: fromHeader.model }
  }

  const fallback = typeof ctx.agentDefaultModel?.currentSelection === 'function' ? ctx.agentDefaultModel.currentSelection() : undefined
  if (fallback !== undefined && fallback !== null && typeof fallback.provider === 'string' && typeof fallback.model === 'string') {
    return { provider: fallback.provider, model: fallback.model }
  }
  return undefined
}

/**
 * Build the generator bound to one plugin context.
 *
 * @param {object} ctx plugin context with `llm`, `agentDefaultModel` and `sessions`.
 * @param {unknown} config effective row configuration.
 * @returns {(session: object, signal?: AbortSignal, context?: { attempt?: number, previous?: string }) => Promise<string | null>} generator.
 *   The third argument carries the reroll attempt number and the suggestion the
 *   user already saw; both only feed the prompt payload and never change the
 *   request controls.
 */
export function createGenerator(ctx, config) {
  return async function generate(session, signal, context = {}) {
    const route = resolveRoute(ctx, config, session)
    log(config, 'route', route)
    if (route === undefined) {
      diag('gen-route-missing', JSON.stringify({ sessionId: session?.id }))
      return null
    }

    const messages = typeof session.deriveMessages === 'function' ? session.deriveMessages() : []
    const payload = buildPromptPayload(messages, {
      maxTurns: readNumber(readConfig(config, 'maxContextTurns', 8), 8),
      maxInputChars: readNumber(readConfig(config, 'maxInputChars', 6000), 6000),
      includeToolActivity: readConfig(config, 'includeToolActivity', true) === true,
      attempt: context.attempt ?? 1,
      previous: context.previous,
      cwd: typeof session.header?.cwd === 'string' ? session.header.cwd : '',
    })
    log(config, 'context', {
      turns: payload?.turns.length ?? 0,
      chars: payload === null ? 0 : JSON.stringify(payload).length,
      actions: payload?.actions?.length ?? 0,
    })
    if (payload === null) {
      diag('gen-payload-null', JSON.stringify({ sessionId: session?.id }))
      return null
    }

    const timeoutMs = readNumber(readConfig(config, 'timeoutMs', 10000), 10000)
    const maxTokens = readNumber(readConfig(config, 'maxOutputTokens', 256), 256)
    diag(
      'gen-start',
      JSON.stringify({
        sessionId: session?.id,
        provider: route.provider,
        model: route.model,
        maxTokens,
        timeoutMs,
        turns: payload.turns.length,
        chars: JSON.stringify(payload).length,
        styleExamples: payload.userStyle?.examples?.length ?? 0,
        styleCount: payload.userStyle?.count ?? 0,
      }),
    )
    const deadline = AbortSignal.timeout(timeoutMs)
    const combined = signal === undefined ? deadline : AbortSignal.any([signal, deadline])

    // Every request control is chosen HERE: the prepared call snapshots this
    // config and refuses to dispatch when the stream options disagree.
    let call
    try {
      call = await ctx.llm.prepareCall({ provider: route.provider, model: route.model, maxTokens }, combined, (controls, model) => ({
        ...controls,
        reasoningEffort: model.reasoning?.efforts?.[0]?.id,
      }))
    } catch (error) {
      diag('gen-prepare-throw', String(error?.stack ?? error))
      throw error
    }

    let text = ''
    let finishKind = 'error'
    try {
      for await (const chunk of call.stream({
        ...call.config,
        system: loadSystemPrompt(),
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: JSON.stringify(payload) }],
          },
        ],
        signal: combined,
        purpose: 'dsh-guess',
      })) {
        if (chunk.type === 'text-delta') text += chunk.text
        else if (chunk.type === 'finish') finishKind = chunk.reason?.kind ?? 'error'
      }
    } catch (error) {
      diag('gen-stream-throw', String(error?.stack ?? error))
      throw error
    }

    log(config, 'finish', { finishKind, rawChars: text.length })
    diag('gen-finish', JSON.stringify({ sessionId: session?.id, finishKind, rawChars: text.length }))
    // `max-tokens` still carries a usable first line; aborted/error do not.
    if (finishKind !== 'stop' && finishKind !== 'max-tokens') return null
    const prediction = sanitizePrediction(text, MAX_PREDICTION_CHARS)
    return prediction
  }
}
