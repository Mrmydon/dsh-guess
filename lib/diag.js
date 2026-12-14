/**
 * Local boot/attach diagnostics.
 *
 * The desktop application swallows the Host's stderr, so a plugin that fails
 * to load leaves no trace anywhere the operator can read. This module appends
 * one JSON line per stage to a file next to the other DSH logs; the client half
 * reaches it through the /dsh-guess/diag route.
 */

import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Directory holding the diagnostic log. */
const DIR = join(homedir(), '.dsh', 'logs')

/** Absolute path of the diagnostic log. */
export const DIAG_LOG = join(DIR, 'dsh-guess-diag.log')

/**
 * Append one diagnostic line. Never throws: a diagnostic must not be able to
 * break the plugin it is watching.
 *
 * @param {string} stage short stage name.
 * @param {unknown} [detail] extra value, stringified and truncated.
 * @returns {void}
 */
export function diag(stage, detail) {
  try {
    mkdirSync(DIR, { recursive: true })
    const record = {
      ts: new Date().toISOString(),
      stage,
      detail: detail === undefined ? undefined : String(detail).slice(0, 500),
    }
    appendFileSync(DIAG_LOG, JSON.stringify(record) + '\n')
  } catch {
    // Diagnostics are best-effort by design.
  }
}
