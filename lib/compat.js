/*
 * dsh-thinking-bar — compatibility guard
 *
 * This module is deliberately dependency-free and UMD-style: the build inlines
 * it into client.js, and tests can require() it from Node.
 *
 * Policy:
 *   - BASELINE_DSH is the version this contract was verified against.
 *   - package.json engines.dsh accepts newer releases (>= BASELINE_DSH). We do
 *     NOT reject future versions up front.
 *   - Instead, before taking over the official model seat, we verify only the
 *     small public contract this view actually needs. If the official shape is
 *     not what we understand, the seat inject throws a compatibility error so
 *     the host's slot error boundary abdicates this entry and the official
 *     selector remains visible. The page must never go blank because of us.
 */
(function (root, factory) {
  var api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  root.THINKING_COMPAT = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  var BASELINE_DSH = '0.3.0-rc.4'
  var CODE = 'DSH_THINKING_BAR_INCOMPATIBLE'

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  }

  function isFunction(value) {
    return typeof value === 'function'
  }

  function problem(detail, cause) {
    var error = new Error('[dsh-thinking-bar] incompatible DSH contract: ' + detail)
    error.code = CODE
    error.compat = true
    error.detail = detail
    if (cause !== undefined) error.cause = cause
    return error
  }

  function isCompatError(error) {
    return !!(error && error.code === CODE && error.compat === true)
  }

  var reported = Object.create(null)

  function warnOnce(error) {
    var detail = error && error.detail ? error.detail : String(error)
    if (reported[detail]) return
    reported[detail] = true
    try {
      console.warn(
        '[dsh-thinking-bar] 与当前 DSH 的官方契约不兼容（' + detail + '），已让位给官方模型选择器。'
      )
    } catch (ignored) {
      /* console unavailable */
    }
  }

  function resetWarnings() {
    reported = Object.create(null)
  }

  /* Services the seat needs from its injected Cordis scope. */
  function assertSeatServices(scope) {
    if (!isRecord(scope)) throw problem('seat scope is not an object')
    var models
    var sessions
    var slots
    try {
      models = scope.modelDirectories
      sessions = scope.sessions
      slots = scope.slots
    } catch (error) {
      throw problem('official seat services cannot be read', error)
    }
    if (!models || !isFunction(models.directoryFor)) {
      throw problem('modelDirectories.directoryFor() is unavailable')
    }
    if (!sessions || !isFunction(sessions.subagentAddress)) {
      throw problem('sessions.subagentAddress() is unavailable')
    }
    if (
      !slots ||
      !isFunction(slots.inject) ||
      !isFunction(slots.register) ||
      !isFunction(slots.entriesOfSlot) ||
      !isFunction(slots.subscribe)
    ) {
      throw problem('slots.inject()/register()/entriesOfSlot()/subscribe() is unavailable')
    }
    return true
  }

  function assertSnapshot(snapshot) {
    if (!isRecord(snapshot)) throw problem('ModelDirectory snapshot is not an object')
    if (!Array.isArray(snapshot.groups)) {
      throw problem('ModelDirectory snapshot.groups is not an array')
    }
    var current = snapshot.current
    if (current !== null && current !== undefined && !isRecord(current)) {
      throw problem('ModelDirectory snapshot.current is neither null nor an object')
    }
    return true
  }

  function assertDirectory(directory) {
    if (!isRecord(directory)) throw problem('ModelDirectory is not an object')
    var store
    try {
      store = directory.store
    } catch (error) {
      throw problem('ModelDirectory.store cannot be read', error)
    }
    if (!isRecord(store) || !isFunction(store.subscribe) || !isFunction(store.getSnapshot)) {
      throw problem('ModelDirectory.store lacks subscribe()/getSnapshot()')
    }
    if (!isFunction(directory.load)) throw problem('ModelDirectory.load() is unavailable')
    if (!isFunction(directory.select)) throw problem('ModelDirectory.select() is unavailable')
    var snapshot
    try {
      snapshot = store.getSnapshot()
    } catch (error) {
      throw problem('ModelDirectory.store.getSnapshot() threw', error)
    }
    assertSnapshot(snapshot)
    return directory
  }

  /*
   * Validate a store snapshot from render code. Unknown extra fields are
   * always allowed; only the fields this UI actually reads are checked.
   */
  function readSnapshot(store) {
    if (!isRecord(store) || !isFunction(store.getSnapshot)) {
      throw problem('ModelDirectory.store lacks getSnapshot()')
    }
    var snapshot = store.getSnapshot()
    assertSnapshot(snapshot)
    return snapshot
  }

  /*
   * Resolve this session's official controller and validate its public shape.
   * directoryFor() failures are left untouched: they are usually transient
   * ("session scope/binding not ready yet") and the caller heals those.
   */
  function resolveDirectory(scope, sessionId) {
    assertSeatServices(scope)
    var directory
    try {
      directory = scope.modelDirectories.directoryFor(sessionId)
    } catch (error) {
      if (isCompatError(error)) throw error
      throw error
    }
    return assertDirectory(directory)
  }

  return {
    BASELINE_DSH: BASELINE_DSH,
    CODE: CODE,
    problem: problem,
    isCompatError: isCompatError,
    warnOnce: warnOnce,
    resetWarnings: resetWarnings,
    assertSeatServices: assertSeatServices,
    assertSnapshot: assertSnapshot,
    assertDirectory: assertDirectory,
    readSnapshot: readSnapshot,
    resolveDirectory: resolveDirectory
  }
})
