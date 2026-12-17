window.__ModuleLoader__.load({
  id: 'dsh-guess',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /* ---- Ghost-text layer (from @lsfcy/dsh-composer-predictions, MIT) ---- */

;/**
 * Ghost-text layer for the DSH composer.
 *
 * Paints one dimmed line of "predicted next message" inside an EMPTY composer,
 * the way Codex shows composer predictions. Pure DOM: no React, no imports, so
 * the DSH client bundle and the demo pages run the exact same code (build.mjs
 * concatenates this file into client.js).
 *
 * The composer is a Lexical contenteditable (`[data-composer-input]`), not a
 * textarea, and it already ships its own absolutely-positioned placeholder
 * (`[data-composer-placeholder]`) inside the same `position:relative` `.grow`
 * wrapper. The layer therefore measures THAT element on every paint and copies
 * its typography, so it sits exactly where the placeholder sits without any
 * hard-coded inset. A plain textarea (the demo harness) falls back to the
 * target's own border box.
 *
 * The placeholder is hidden with `visibility` rather than `display`: its box
 * (and therefore the geometry we measure) survives, and React re-creating the
 * placeholder after a draft round-trip cannot leave two lines painted at once —
 * each paint re-queries the live node and hides the current one.
 *
 * Contract:
 *   const layer = createGhostLayer(target, { onAccept, onDismiss, canIntercept })
 *   layer.setText('run the tests')   // '' hides
 *   layer.getText()                  // current line ('' when hidden)
 *   layer.destroy()
 *
 * Keys while the ghost is showing, captured on the CONTAINER (an ancestor), so
 * the listener runs before Lexical's own root listener on the target:
 *   Tab      -> accept: hide, then onAccept(text)
 *   Escape   -> dismiss: hide, then onDismiss()
 *   typing   -> dismiss; the composer inserts the character as usual
 */
;(function (global) {
  'use strict'

  var COPIED_PROPERTIES = [
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'font-variant',
    'font-stretch',
    'letter-spacing',
    'line-height',
    'text-transform',
    'text-indent',
    'tab-size',
    'direction',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
    'box-sizing',
    'overflow-wrap',
    'word-break',
    'text-align',
  ]

  /** True when the composer holds no text of the user's own. */
  function isEmpty(target) {
    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') return target.value === ''
    return String(target.textContent || '').replace(/\u200b/g, '').trim() === ''
  }

  function copyStyle(from, parts) {
    var style = global.getComputedStyle(from)
    for (var index = 0; index < COPIED_PROPERTIES.length; index += 1) {
      var name = COPIED_PROPERTIES[index]
      var value = style.getPropertyValue(name)
      if (value) parts.push(name + ':' + value)
    }
    if (style.color) parts.push('color:' + style.color)
  }

  function createGhostLayer(target, options) {
    var opts = options || {}
    if (!target || !target.parentElement) return null

    var container = target.parentElement
    var previousPosition = container.style.position
    if (global.getComputedStyle(container).position === 'static') {
      container.style.position = 'relative'
    }

    var element = document.createElement('div')
    element.dataset.composerPrediction = 'ghost'
    element.setAttribute('aria-hidden', 'true')
    // Keep the pre-first-paint state out of flow so the composer never grows a
    // stray line before a prediction exists.
    element.style.display = 'none'
    container.appendChild(element)

    var shown = ''
    var placeholder = null

    function livePlaceholder() {
      return container.querySelector('[data-composer-placeholder]')
    }

    /** Hide the CURRENT placeholder. A React remount is handled on every paint. */
    function hidePlaceholder() {
      var next = livePlaceholder()
      if (placeholder !== next) {
        restorePlaceholder()
        placeholder = next
      }
      // DSH never sets an inline visibility on this node, so '' is the honest
      // neutral value. Keeping the box (rather than display:none) is what lets
      // the next paint measure the same rectangle.
      if (next) next.style.visibility = 'hidden'
    }

    function restorePlaceholder() {
      if (placeholder && placeholder.style) placeholder.style.visibility = ''
      placeholder = null
    }

    function measure(source) {
      if (source !== target) {
        return {
          left: source.offsetLeft,
          top: source.offsetTop,
          width: source.offsetWidth,
          height: source.offsetHeight,
        }
      }
      var box = target.getBoundingClientRect()
      var frame = container.getBoundingClientRect()
      return {
        left: box.left - frame.left - container.clientLeft + container.scrollLeft,
        top: box.top - frame.top - container.clientTop + container.scrollTop,
        width: box.width,
        height: box.height,
      }
    }

    function paint() {
      var parts = [
        'display:block',
        'position:absolute',
        'pointer-events:none',
        'user-select:none',
        'z-index:4',
        'margin:0',
        'overflow:hidden',
        'text-overflow:ellipsis',
        'white-space:nowrap',
        'opacity:.5',
      ]
      var source = livePlaceholder() || target
      copyStyle(source, parts)
      // Single-line ellipsis wins over the placeholder's own wrapping rules.
      parts.push('white-space:nowrap', 'overflow:hidden', 'text-overflow:ellipsis')
      if (source === target) {
        parts.push('border-style:solid', 'border-color:transparent', 'background:transparent')
      }
      var box = measure(source)
      if (box.width > 0) {
        parts.push('left:' + box.left + 'px', 'top:' + box.top + 'px', 'width:' + box.width + 'px')
        if (box.height > 0) parts.push('height:' + box.height + 'px')
      }
      element.style.cssText = parts.join(';')
    }

    function render() {
      // A non-empty draft always wins: the user is already typing their own message.
      var blocked =
        isEmpty(target) === false ||
        target.getAttribute('aria-disabled') === 'true' ||
        target.getBoundingClientRect().width === 0
      if (!shown || blocked) {
        element.style.display = 'none'
        element.textContent = ''
        restorePlaceholder()
        return
      }
      element.textContent = shown
      paint()
      element.style.display = 'block'
      // Hide only after measuring: the hidden node keeps its box, so the next
      // paint still measures the same rectangle.
      hidePlaceholder()
    }

    function hide() {
      shown = ''
      render()
    }

    function canIntercept() {
      return typeof opts.canIntercept === 'function' ? opts.canIntercept() !== false : true
    }

    function acceptShown() {
      var text = shown
      hide()
      if (opts.onAccept) opts.onAccept(text)
    }

    function onKeyDown(event) {
      if (!shown || element.style.display === 'none') return
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
        // The slash/@ completion menu owns Tab while it is open.
        if (!canIntercept()) return
        event.preventDefault()
        event.stopPropagation()
        acceptShown()
        return
      }
      if (event.key === 'Escape') {
        // A dialog or menu owns Escape; never close it on the user's behalf.
        if (!canIntercept()) return
        event.preventDefault()
        event.stopPropagation()
        hide()
        if (opts.onDismiss) opts.onDismiss()
        return
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        // Typing only hides the ghost so the user can see their own draft.
        // It is NOT a dismissal: once the draft is emptied again the
        // React layer restores the same prediction.
        hide()
      }
    }

    /**
     * Tab with nothing focused. Switching sessions in DSH leaves focus on
     * <body>; the container listener never sees that key, so the visible
     * suggestion would otherwise be unreachable without clicking the composer
     * first. Only the no-focus state is claimed: a focused control keeps its
     * normal Tab navigation.
     */
    function onDocumentKeyDown(event) {
      if (!shown || element.style.display === 'none') return
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      var active = global.document ? global.document.activeElement : null
      if (active !== null && active !== global.document.body && active !== global.document.documentElement) return
      if (!canIntercept()) return
      event.preventDefault()
      event.stopPropagation()
      acceptShown()
    }

    function onInput() {
      render()
    }

    function onCompositionStart() {
      if (!shown) return
      hide()
    }

    var observer = typeof global.ResizeObserver === 'function' ? new global.ResizeObserver(render) : null
    if (observer) observer.observe(target)
    // The placeholder is a React child: a draft round-trip replaces the node.
    // Re-hide the live one instead of trusting the node captured at attach time.
    var mutations =
      typeof global.MutationObserver === 'function'
        ? new global.MutationObserver(function () {
            if (shown) render()
          })
        : null
    if (mutations) mutations.observe(container, { childList: true })
    global.addEventListener('resize', render)
    // Capture on the ancestor: for listeners registered on the SAME node as
    // Lexical's, capture and bubble listeners both run in registration order,
    // so the ancestor is the only place that reliably runs first.
    container.addEventListener('keydown', onKeyDown, true)
    container.addEventListener('input', onInput, true)
    container.addEventListener('compositionstart', onCompositionStart, true)
    target.addEventListener('focus', render)
    if (global.document) global.document.addEventListener('keydown', onDocumentKeyDown, true)

    return {
      element: element,
      setText: function (text) {
        shown = String(text == null ? '' : text).replace(/\s*\n+\s*/g, ' ').trim()
        render()
      },
      getText: function () {
        return shown
      },
      isShowing: function () {
        return shown !== '' && element.style.display !== 'none'
      },
      hide: hide,
      destroy: function () {
        restorePlaceholder()
        if (observer) observer.disconnect()
        if (mutations) mutations.disconnect()
        global.removeEventListener('resize', render)
        container.removeEventListener('keydown', onKeyDown, true)
        container.removeEventListener('input', onInput, true)
        container.removeEventListener('compositionstart', onCompositionStart, true)
        target.removeEventListener('focus', render)
        if (global.document) global.document.removeEventListener('keydown', onDocumentKeyDown, true)
        element.remove()
        container.style.position = previousPosition
      },
    }
  }

  if (typeof module === 'object' && module && module.exports) {
    module.exports.createGhostLayer = createGhostLayer
  }
  // Also reachable as a global so the standalone demo pages can load this file
  // with a plain <script> and exercise the very same implementation.
  global.createComposerGhost = createGhostLayer
  global.composerGhostIsEmpty = isEmpty
})(typeof globalThis === 'undefined' ? this : globalThis)

    /* ------------------------------------------------------------------ */
    /* Host endpoints (from @wangxiaocuo/dsh-composer-prefill, MIT)        */
    /* ------------------------------------------------------------------ */
    const createGhostLayer = globalThis.createComposerGhost
    const DIAG_PATH = '/dsh-guess/diag'

    // Best-effort stage reporting. The desktop application gives us no console,
    // so every step the client reaches is posted to the Host's diagnostic log.
    function probe(stage, detail) {
      try {
        fetch(new URL(DIAG_PATH, window.location.origin), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-dsh-dsh-guess': '1' },
          body: JSON.stringify({ stage, detail: detail === undefined ? '' : String(detail).slice(0, 300) }),
          keepalive: true,
        }).catch(() => {})
      } catch {
        // Diagnostics never break the UI.
      }
    }

    const PREDICT_PATH = '/dsh-guess/predict'
    const PREFS_PATH = '/dsh-guess/prefs'
    const CSRF_HEADER = 'x-dsh-dsh-guess'
    const DISABLED_TTL_MS = 10 * 60 * 1000
    const MODE_VIEW = 'view'
    const MODE_REFRESH = 'refresh'
    const MODE_GENERATE = 'generate'
    const ATTACH_FRAMES = 120
    const ENTRY_ID = 'dsh-guess'
    const SLOT = 'conversation.input.dock'
    const ORDER = 30

    function createPredictionClient() {
      let disabledUntil = 0
      async function post(path, payload, signal) {
        let response
        try {
          response = await fetch(new URL(path, window.location.origin), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json', [CSRF_HEADER]: '1' },
            body: JSON.stringify(payload),
            signal,
          })
        } catch {
          return undefined
        }
        if (signal && signal.aborted) return undefined
        if (response.status === 403 || response.status === 405) return undefined
        try {
          return await response.json()
        } catch {
          return undefined
        }
      }
      return {
        clearDisabled() {
          disabledUntil = 0
        },
        async request(sessionId, signal, mode) {
          if (Date.now() < disabledUntil) return null
          const body = mode === MODE_GENERATE || mode === undefined ? { sessionId } : { sessionId, mode }
          const result = await post(PREDICT_PATH, body, signal)
          if (result === null || typeof result !== 'object' || result.ok !== true) return null
          const value = result.value
          if (value === null || typeof value !== 'object') return null
          if (value.enabled === false) {
            disabledUntil = Date.now() + DISABLED_TTL_MS
            return null
          }
          const text = typeof value.text === 'string' ? value.text.trim() : ''
          return text === '' ? null : text
        },
        async prefs(signal) {
          const result = await post(PREFS_PATH, {}, signal)
          if (result === null || typeof result !== 'object' || result.ok !== true) return null
          const value = result.value
          if (value === null || typeof value !== 'object') return null
          return { enabled: value.enabled !== false, entryId: typeof value.entryId === 'string' ? value.entryId : null }
        },
      }
    }

    /* ------------------------------------------------------------------ */
    /* Composer seat discovery (from @lsfcy, MIT)                          */
    /* ------------------------------------------------------------------ */
    function findComposerInput(anchor) {
      const seat = anchor && typeof anchor.closest === 'function'
        ? anchor.closest('[data-conversation-region="composer"]')
        : null
      const scope = seat || document
      const nodes = scope.querySelectorAll('[data-composer-input]')
      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        const element = nodes[index]
        const box = element.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) return element
      }
      return null
    }

    function completionMenuOpen(anchor) {
      const seat = anchor && typeof anchor.closest === 'function'
        ? anchor.closest('[data-conversation-region="composer"]')
        : null
      const overlay = (seat || document).querySelector('[data-composer-overlay]')
      if (!overlay) return false
      const nodes = overlay.querySelectorAll('*')
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index]
        if (node.hasAttribute('data-slot') || node.hasAttribute('hidden')) continue
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const box = node.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) return true
      }
      return false
    }

    const EMPTY_INPUT_STATE = {}
    const constantInput = (selector) => {
      try {
        return selector(EMPTY_INPUT_STATE)
      } catch {
        return undefined
      }
    }
    const noStatus = () => undefined

    /* ------------------------------------------------------------------ */
    /* The dock: a hidden anchor that owns ghost text in the composer      */
    /* ------------------------------------------------------------------ */
    function GuessDock(props) {
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const inputActions = props.inputActions || {}
      const runtime = props.runtime
      const useInputHook = typeof props.useInput === 'function' ? props.useInput : constantInput
      const useStatusHook = typeof props.useSessionStatus === 'function' ? props.useSessionStatus : noStatus

      const draft = useInputHook((state) => (state && typeof state.draft === 'string' ? state.draft : ''))
      const attachmentCount = useInputHook((state) =>
        state && Array.isArray(state.attachmentIds) ? state.attachmentIds.length : 0,
      )
      const phase = useInputHook((state) => (state && typeof state.phase === 'string' ? state.phase : 'plain'))
      const running = useStatusHook((state) => {
        if (!state || typeof state.get !== 'function') return false
        const entry = state.get(sessionId)
        return !!(entry && entry.running === true)
      }) === true

      const idleEmpty = !running && draft === '' && attachmentCount === 0 && phase === 'plain'

      const probedRef = React.useRef(false)
      if (!probedRef.current) {
        probedRef.current = true
        probe('dock-render', JSON.stringify({
          sessionId,
          inputActions: typeof props.inputActions,
          useInput: typeof props.useInput,
          useSessionStatus: typeof props.useSessionStatus,
          runtime: typeof runtime,
        }))
      }

      const anchorRef = React.useRef(null)
      const ghostRef = React.useRef(null)
      const editorRef = React.useRef(null)
      const [attachTick, setAttachTick] = React.useState(0)
      const [suggestion, setSuggestion] = React.useState(null)
      const abortRef = React.useRef(null)
      const previousRunning = React.useRef(running)
      const previousIdleEmpty = React.useRef(false)
      const dismissedRef = React.useRef(false)
      const lastSuggestionRef = React.useRef(null)
      const acceptRef = React.useRef(() => {})
      const dismissRef = React.useRef(() => {})
      const suggestionRef = React.useRef(null)
      suggestionRef.current = suggestion

      const abort = React.useCallback(() => {
        if (abortRef.current !== null) {
          abortRef.current.abort()
          abortRef.current = null
        }
      }, [])

      const hideGhost = React.useCallback(() => {
        if (ghostRef.current) ghostRef.current.hide()
      }, [])

      function accept(text) {
        const value = String(text || suggestionRef.current || '').trim()
        if (value === '') return
        abort()
        setSuggestion(null)
        hideGhost()
        if (typeof inputActions.insertText === 'function') {
          const span = typeof inputActions.captureInsertion === 'function' ? inputActions.captureInsertion() : undefined
          if (inputActions.insertText(value, span) && typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
        } else if (typeof inputActions.setDraft === 'function') {
          inputActions.setDraft(value)
        }
        const editor = editorRef.current
        if (editor && editor.isConnected && typeof editor.focus === 'function') editor.focus()
      }

      function dismiss() {
        dismissedRef.current = true
        abort()
        setSuggestion(null)
        lastSuggestionRef.current = null
        hideGhost()
      }

      acceptRef.current = accept
      dismissRef.current = dismiss

      const request = React.useCallback(
        (mode) => {
          if (!sessionId || !runtime) return
          abort()
          const controller = new AbortController()
          abortRef.current = controller
          const timer = setTimeout(() => controller.abort(), 30000)
          runtime
            .request(sessionId, controller.signal, mode)
            .then((text) => {
              clearTimeout(timer)
              if (abortRef.current !== controller) return
              abortRef.current = null
              probe('predict-result', text === null || text === undefined ? 'null' : 'len=' + String(text).length)
              if (typeof text === 'string' && text !== '') {
                lastSuggestionRef.current = text
                setSuggestion(text)
              }
            })
            .catch(() => {
              clearTimeout(timer)
              if (abortRef.current === controller) abortRef.current = null
            })
        },
        [abort, runtime, sessionId],
      )

      // Attach one ghost layer to this session's composer. The composer can
      // mount a frame or two after the dock, so retry briefly.
      React.useEffect(() => {
        let disposed = false
        let frames = 0
        const attach = () => {
          const anchor = anchorRef.current
          const editor = anchor ? findComposerInput(anchor) : null
          if (!editor) {
            if (ghostRef.current) ghostRef.current.destroy()
            ghostRef.current = null
            editorRef.current = null
            return false
          }
          if (ghostRef.current && editorRef.current === editor) return true
          if (ghostRef.current) ghostRef.current.destroy()
          editorRef.current = editor
          ghostRef.current = createGhostLayer(editor, {
            onAccept: (text) => acceptRef.current(text),
            onDismiss: () => dismissRef.current(),
            canIntercept: () => !completionMenuOpen(anchorRef.current),
          })
          probe('attach-ok', editor.tagName + '|' + String(editor.getAttribute('contenteditable')))
          return true
        }
        const retry = () => {
          if (disposed) return
          if (attach()) {
            setAttachTick((tick) => tick + 1)
            return
          }
          frames += 1
          if (frames >= ATTACH_FRAMES) probe('attach-miss', 'after ' + frames + ' frames')
          if (frames < ATTACH_FRAMES && typeof requestAnimationFrame === 'function') requestAnimationFrame(retry)
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(retry)
        else setTimeout(retry, 16)
        return () => {
          disposed = true
          if (ghostRef.current) ghostRef.current.destroy()
          ghostRef.current = null
          editorRef.current = null
        }
      }, [])

      // A suggestion belongs to one turn and one session.
      React.useEffect(() => {
        setSuggestion(null)
        lastSuggestionRef.current = null
        dismissedRef.current = false
      }, [sessionId])

      React.useEffect(() => {
        if (!running) return
        setSuggestion(null)
        lastSuggestionRef.current = null
        hideGhost()
      }, [hideGhost, running])

      // Abort as soon as the suggestion is no longer wanted.
      React.useEffect(() => {
        if (idleEmpty) return
        abort()
        setSuggestion(null)
        hideGhost()
      }, [abort, hideGhost, idleEmpty])

      React.useEffect(() => () => abort(), [abort])

      // Paint (or clear) the ghost line.
      React.useEffect(() => {
        const ghost = ghostRef.current
        if (!ghost) return
        const visible = suggestion !== null && idleEmpty && !dismissedRef.current
        ghost.setText(visible ? suggestion : '')
      }, [attachTick, idleEmpty, suggestion])

      // One trigger for every moment a suggestion may show.
      React.useEffect(() => {
        const wasRunning = previousRunning.current
        const wasIdleEmpty = previousIdleEmpty.current
        previousRunning.current = running
        previousIdleEmpty.current = idleEmpty
        if (running) {
          dismissedRef.current = false
          return
        }
        if (!idleEmpty || dismissedRef.current) return
        if (wasRunning) {
          request(MODE_GENERATE)
          return
        }
        if (!wasIdleEmpty) {
          if (lastSuggestionRef.current !== null && lastSuggestionRef.current !== '') setSuggestion(lastSuggestionRef.current)
          else request(MODE_VIEW)
        }
      }, [idleEmpty, request, running])

      return h('div', { ref: anchorRef, 'aria-hidden': 'true', style: { display: 'none' } })
    }

    probe('module-loaded')

    return {
      inject: ['slots'],
      apply(ctx) {
        probe('client-apply')
        const runtime = createPredictionClient()
        const Dock = (props) => h(GuessDock, { ...props, runtime })
        ctx.slots.inject(SLOT, () => ctx.slots.register({ name: SLOT, id: ENTRY_ID, order: ORDER }, Dock))
      },
    }
  },
})
