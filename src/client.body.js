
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
        dismissedRef.current = true
        setSuggestion(null)
        lastSuggestionRef.current = null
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
