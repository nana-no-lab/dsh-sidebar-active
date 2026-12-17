import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(here, '..')
const mainClient = path.join(pluginDir, 'lib', 'client.js')
const sleep = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const liveEnvs = []

afterEach(() => {
  for (const env of liveEnvs.splice(0)) env.dispose()
})

function store(value) {
  const listeners = new Set()
  return {
    getSnapshot() { return value },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    set(next) { value = next; for (const fn of [...listeners]) fn() },
  }
}

/** Load the real browser module into a function scope with a private window/document. */
function loadPlugin(file, win, key = 'def') {
  let definition
  win.__ModuleLoader__ = { load(def) { definition = def } }
  delete win[key]
  new Function('window', 'document', fs.readFileSync(file, 'utf8'))(win, win.document)
  assert.equal(definition.id !== undefined, true)
  return definition
}

function makeEnv({ withFavorites = false } = {}) {
  const favorites = withFavorites
    ? '<div data-test-favorites><div data-test-fav-empty>暂无收藏</div></div>'
    : ''
  const dom = new JSDOM(
    `<!doctype html><html><head></head><body><div id="sidebar">${favorites}<div data-slot="sidebar.workspaces"><span>workspaces</span></div></div></body></html>`,
    { url: 'http://localhost/' },
  )
  const win = dom.window
  win.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0)
  win.cancelAnimationFrame = (id) => clearTimeout(id)

  const sessions = store({ ids: [], byId: {} })
  const workspaces = store({ archivedSessionIds: [] })
  const status = store(new Map())
  const opened = []
  const archiveCalls = []
  const unarchiveCalls = []
  const uiWorkspace = {
    sessions: { list: sessions },
    workspaces: { list: workspaces },
    mainReference: { sessionId: null },
    openSession(id) {
      opened.push(id)
      uiWorkspace.mainReference.sessionId = id
    },
    archiveSession(id, options = {}) {
      archiveCalls.push({ id, options })
      if (env.archiveImpl) return env.archiveImpl(id, options)
      const snapshot = workspaces.getSnapshot()
      workspaces.set({
        ...snapshot,
        archivedSessionIds: [...new Set([...(snapshot.archivedSessionIds || []), id])],
      })
      if (uiWorkspace.mainReference.sessionId === id) uiWorkspace.mainReference.sessionId = null
      return Promise.resolve()
    },
    unarchiveSession(id) {
      unarchiveCalls.push(id)
      if (env.unarchiveImpl) return env.unarchiveImpl(id)
      const snapshot = workspaces.getSnapshot()
      workspaces.set({
        ...snapshot,
        archivedSessionIds: (snapshot.archivedSessionIds || []).filter((item) => item !== id),
      })
      return Promise.resolve()
    },
  }
  const services = { uiWorkspace, uiSession: { sessionStatus: status } }
  const cleanups = []
  const ctx = {
    get(key) {
      let value = services
      for (const part of key.split('.')) {
        if (value === undefined || value === null) return undefined
        value = value[part]
      }
      return value
    },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
  }
  let disposed = false
  const env = {
    win, dom, ctx, sessions, workspaces, status, opened, archiveCalls, unarchiveCalls, archiveImpl: null, unarchiveImpl: null, uiWorkspace, cleanups,
    render() { this.sessions.set(this.sessions.getSnapshot()) },
    dispose() {
      if (disposed) return
      disposed = true
      for (const cleanup of cleanups.splice(0)) cleanup()
      dom.window.close()
    },
  }
  liveEnvs.push(env)
  return env
}

function seed(env, ids, statuses, extra = {}) {
  const byId = {}
  for (const id of ids) byId[id] = { displayTitle: `会话 ${id}`, updatedAt: 1, ...(extra[id] || {}) }
  env.sessions.set({ ids, byId })
  env.status.set(new Map(Object.entries(statuses)))
  env.workspaces.set({ archivedSessionIds: extra.archived || [] })
}

function makeApproval(key, answer) {
  return { kind: 'approval', key, answerable: true, answer }
}

function text(node) { return node ? node.textContent : '' }

test('collectRows: attention first, then running, error, done; approval rows carry the live object', () => {
  const { win } = makeEnv()
  const { factory } = loadPlugin(mainClient, win)
  const api = factory().__test
  const pending = makeApproval('approval:1', () => Promise.resolve())
  const unanswerable = { kind: 'approval', key: 'approval:2', answerable: false, answer() {} }
  const statusMap = new Map(Object.entries({
    run: { running: true },
    appr: { pendingInteraction: pending },
    plan: { pendingInteraction: { kind: 'plan-review' } },
    q: { pendingInteraction: { kind: 'question' } },
    err: { completionUnread: true, completionFailed: true },
    done: { completionUnread: true },
    idle: {},
    arch: { running: true },
    blank: { running: true },
    locked: { pendingInteraction: unanswerable },
  }))
  const byId = {}
  for (const id of statusMap.keys()) byId[id] = { displayTitle: id, updatedAt: 1 }
  const updatedAt = { plan: 50, q: 30, appr: 10, run: 99, err: 80, done: 70, locked: 5 }
  for (const [id, value] of Object.entries(updatedAt)) byId[id].updatedAt = value
  byId.blank.blank = true
  const uiWorkspace = {
    sessions: { list: store({ ids: [...statusMap.keys()], byId }) },
    workspaces: { list: store({ archivedSessionIds: ['arch'] }) },
  }
  const rows = api.collectRows(uiWorkspace, store(statusMap))
  assert.deepEqual(rows.map((row) => row.id), ['plan', 'q', 'appr', 'locked', 'run', 'err', 'done'])
  assert.deepEqual(rows.map((row) => row.label), ['待审计划', '待回答', '待审批', '待审批', '运行中', '出错未读', '刚完成'])
  const approval = rows.find((row) => row.id === 'appr')
  assert.equal(approval.approval, true)
  assert.equal(approval.actionKey, 'approval:1')
  assert.equal(approval.pending, pending)
  const locked = rows.find((row) => row.id === 'locked')
  assert.equal(locked.approval, false)
  assert.equal(locked.pending, null)
  assert.equal(rows.find((row) => row.id === 'run').approval, false)
})

test('cycle helpers: wrap both ways, start from first/last when current is outside, ignore modifiers', () => {
  const { win } = makeEnv()
  const api = loadPlugin(mainClient, win).factory().__test
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(api.nextRowId(rows, 'a', 1), 'b')
  assert.equal(api.nextRowId(rows, 'c', 1), 'a')
  assert.equal(api.nextRowId(rows, 'a', -1), 'c')
  assert.equal(api.nextRowId(rows, 'c', -1), 'b')
  assert.equal(api.nextRowId(rows, null, 1), 'a')
  assert.equal(api.nextRowId(rows, 'elsewhere', 1), 'a')
  assert.equal(api.nextRowId(rows, 'elsewhere', -1), 'c')
  assert.equal(api.nextRowId([], null, 1), null)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ' }), 1)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyK' }), -1)
  assert.equal(api.cycleDirection({ altKey: true, key: 'j' }), 1)
  assert.equal(api.cycleDirection({ altKey: true, key: 'K' }), -1)
  assert.equal(api.cycleDirection({ code: 'KeyJ' }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', ctrlKey: true }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', metaKey: true }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', shiftKey: true }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', repeat: true }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', isComposing: true }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyJ', keyCode: 229 }), 0)
  assert.equal(api.cycleDirection({ altKey: true, code: 'KeyX' }), 0)
  assert.equal(api.cycleDirection(null), 0)
})

test('DOM: group sits before the shipped workspace slot, shows only total count, and links rows in priority order', async () => {
  const env = makeEnv()
  const plugin = loadPlugin(mainClient, env.win).factory()
  plugin.apply(env.ctx)
  const { document } = env.win
  const group = document.querySelector('[data-dsa-group]')
  const slot = document.querySelector('[data-slot="sidebar.workspaces"]')
  assert.ok(group)
  assert.equal(group.hidden, true, 'empty group stays hidden')
  assert.equal(group.nextElementSibling, slot)

  seed(env, ['r1', 'a1', 'd1'], {
    r1: { running: true },
    a1: { pendingInteraction: makeApproval('approval:1', () => Promise.resolve()) },
    d1: { completionUnread: true },
  }, { r1: { updatedAt: 10 }, a1: { updatedAt: 5 }, d1: { updatedAt: 20 } })
  await sleep(40)

  assert.equal(group.hidden, false)
  const rows = [...document.querySelectorAll('[data-dsa-row]')]
  assert.deepEqual(rows.map((row) => row.getAttribute('data-session-id')), ['a1', 'r1', 'd1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '3')
  assert.match(document.querySelector('[data-dsa-head]').getAttribute('title'), /Alt\+J \/ Alt\+K/)
  const approvalRow = rows[0]
  assert.equal(approvalRow.hasAttribute('data-dsa-approval'), true)
  assert.equal(text(approvalRow.querySelector('[data-dsa-act="allow"]')), '批准')
  assert.equal(text(approvalRow.querySelector('[data-dsa-act="reject"]')), '拒绝')
  assert.equal(rows[1].hasAttribute('data-dsa-approval'), false)
  assert.equal(text(rows[1].querySelector('[data-dsa-state]')), '运行中')
  assert.equal(text(rows[2].querySelector('[data-dsa-state]')), '刚完成')

  // A selected session inside the list does not turn the badge into a position.
  env.uiWorkspace.mainReference.sessionId = 'r1'
  env.render()
  await sleep(40)
  assert.equal(text(document.querySelector('[data-dsa-count]')), '3')

  env.status.set(new Map())
  await sleep(40)
  assert.equal(group.hidden, true)
  assert.equal(document.querySelectorAll('[data-dsa-row]').length, 0)
  env.dispose()
})

test('DOM: inline approve/reject answers the pending object without opening the session, then stays busy until host status changes', async () => {
  const env = makeEnv()
  const plugin = loadPlugin(mainClient, env.win).factory()
  plugin.apply(env.ctx)
  const { document } = env.win
  const calls = []
  const pending = makeApproval('approval:a1', (decision) => { calls.push(['a1', decision]); return Promise.resolve() })
  const pending2 = makeApproval('approval:a2', (decision) => { calls.push(['a2', decision]); return Promise.resolve() })
  seed(env, ['a1', 'a2'], {
    a1: { pendingInteraction: pending },
    a2: { pendingInteraction: pending2 },
  })
  await sleep(40)

  const rows = [...document.querySelectorAll('[data-dsa-row]')]
  const rowA1 = rows.find((row) => row.getAttribute('data-session-id') === 'a1')
  const rowA2 = rows.find((row) => row.getAttribute('data-session-id') === 'a2')
  assert.ok(rowA1 && rowA2)

  rowA1.querySelector('[data-dsa-act="allow"]').click()
  assert.deepEqual(calls, [['a1', 'allowed-once']])
  assert.deepEqual(env.opened, [], 'clicking a decision button must not open the session')
  const allowA1 = rowA1.querySelector('[data-dsa-act="allow"]')
  const rejectA1 = rowA1.querySelector('[data-dsa-act="reject"]')
  assert.equal(allowA1.disabled, true)
  assert.equal(rejectA1.disabled, true)
  assert.equal(text(allowA1), '处理中…')
  assert.equal(text(rejectA1), '拒绝')

  // Clicking again while busy is ignored.
  allowA1.click()
  assert.equal(calls.length, 1)

  // Host settles the request: row either leaves the group or becomes a plain row.
  env.status.set(new Map([['a1', { running: true }], ['a2', { pendingInteraction: pending2 }]]))
  await sleep(40)
  const after = document.querySelector('[data-session-id="a1"]:not([data-session-id="a2"])') || document.querySelector('[data-session-id="a1"]')
  assert.equal(after.hasAttribute('data-dsa-approval'), false)
  assert.equal(text(after.querySelector('[data-dsa-state]')), '运行中')

  document.querySelector('[data-session-id="a2"] [data-dsa-act="reject"]').click()
  assert.deepEqual(calls[1], ['a2', 'rejected'])
  assert.deepEqual(env.opened, [])
  env.dispose()
})

test('DOM: a failed decision returns to a retryable row with the error visible', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  const pending = makeApproval('approval:f1', () => Promise.reject(new Error('审批已失效')))
  seed(env, ['f1'], { f1: { pendingInteraction: pending } })
  await sleep(40)

  const row = document.querySelector('[data-session-id="f1"]')
  row.querySelector('[data-dsa-act="allow"]').click()
  assert.equal(text(row.querySelector('[data-dsa-act="allow"]')), '处理中…')
  await sleep(40)
  assert.equal(row.getAttribute('data-dsa-failed'), 'true')
  assert.equal(text(row.querySelector('[data-dsa-state]')), '失败，重试')
  assert.match(row.getAttribute('title'), /审批已失效/)
  const allow = row.querySelector('[data-dsa-act="allow"]')
  assert.equal(allow.disabled, false)
  assert.equal(text(allow), '批准')

  // Retry succeeds after a transient failure.
  const retry = []
  pending.answer = (decision) => { retry.push(decision); return Promise.resolve() }
  allow.click()
  assert.deepEqual(retry, ['allowed-once'])
  assert.equal(row.hasAttribute('data-dsa-failed'), false)
  assert.equal(text(allow), '处理中…')
  env.dispose()
})

test('DOM: Alt+J / Alt+K cycle through rows both directions and wrap; ignored cases do nothing', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  seed(env, ['a', 'b', 'c'], { a: { running: true }, b: { running: true }, c: { running: true } },
    { a: { updatedAt: 30 }, b: { updatedAt: 20 }, c: { updatedAt: 10 } })
  await sleep(40)
  const { win } = env
  const press = (init) => {
    const event = new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    win.dispatchEvent(event)
    return event
  }
  let event = press({ altKey: true, code: 'KeyJ', key: 'j' })
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(env.opened, ['a'])
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  assert.deepEqual(env.opened, ['a', 'b', 'c'])
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  assert.deepEqual(env.opened, ['a', 'b', 'c', 'a'])
  press({ altKey: true, code: 'KeyK', key: 'k' })
  assert.deepEqual(env.opened, ['a', 'b', 'c', 'a', 'c'])

  env.opened.length = 0
  for (const init of [
    { code: 'KeyJ', key: 'j' },
    { altKey: true, ctrlKey: true, code: 'KeyJ', key: 'j' },
    { altKey: true, metaKey: true, code: 'KeyJ', key: 'j' },
    { altKey: true, shiftKey: true, code: 'KeyJ', key: 'j' },
    { altKey: true, code: 'KeyJ', key: 'j', repeat: true },
    { altKey: true, code: 'KeyJ', key: 'j', isComposing: true },
    { altKey: true, code: 'KeyX', key: 'x' },
    { altKey: true, code: 'Enter', key: 'Enter' },
  ]) {
    const ignored = press(init)
    assert.equal(ignored.defaultPrevented, false)
  }
  assert.deepEqual(env.opened, [])

  env.status.set(new Map())
  await sleep(40)
  env.opened.length = 0
  event = press({ altKey: true, code: 'KeyJ', key: 'j' })
  assert.equal(event.defaultPrevented, false)
  assert.deepEqual(env.opened, [])
  env.dispose()
})

test('DOM: a completed row for the session being read stays until the user leaves it', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  env.uiWorkspace.mainReference.sessionId = 'x'
  seed(env, ['x', 'y'], {
    x: { completionUnread: true },
    y: { running: true },
  }, { x: { updatedAt: 20 }, y: { updatedAt: 10 } })
  await sleep(40)
  const rowOf = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  assert.ok(rowOf('x'))
  assert.equal(text(rowOf('x').querySelector('[data-dsa-state]')), '刚完成')

  // The host acknowledges the completion while the user is still on x.
  env.status.set(new Map([['y', { running: true }]]))
  await sleep(40)
  assert.ok(rowOf('x'), 'completed row must not drop when its unread bit clears')
  assert.equal(text(rowOf('x').querySelector('[data-dsa-state]')), '刚完成')
  assert.ok(rowOf('y'))

  // Further updates and re-renders while still on x keep it.
  env.render()
  env.uiWorkspace.mainReference.sessionId = 'x'
  env.render()
  await sleep(40)
  assert.ok(rowOf('x'))

  // Moving to another conversation releases the kept row.
  env.uiWorkspace.openSession('y')
  env.render()
  await sleep(40)
  assert.equal(rowOf('x'), null)
  assert.ok(rowOf('y'))
  env.dispose()
})

test('DOM: a clicked completed row survives an unread clear that lands before navigation finishes', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  env.uiWorkspace.mainReference.sessionId = 'y'
  seed(env, ['x', 'y'], {
    x: { completionUnread: true },
    y: { running: true },
  }, { x: { updatedAt: 20 }, y: { updatedAt: 10 } })
  await sleep(40)
  const rowOf = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  assert.ok(rowOf('x'))

  // Simulate a main-view navigation that does not update the selection immediately.
  const realOpen = env.uiWorkspace.openSession
  env.uiWorkspace.openSession = (id) => { env.opened.push(id) }
  rowOf('x').click()
  assert.deepEqual(env.opened, ['x'])
  assert.ok(rowOf('x'), 'clicking must not drop the row')

  // Renders happen while the selection is still on y and x is still reported unread.
  env.render()
  await sleep(40)
  assert.ok(rowOf('x'))

  // The host clears x's unread bit before the selection has moved.
  env.status.set(new Map([['y', { running: true }]]))
  await sleep(40)
  assert.ok(rowOf('x'), 'a row not yet reached by navigation must not count as seen')

  // Navigation lands on x: the row is still there.
  env.uiWorkspace.openSession = realOpen
  env.uiWorkspace.mainReference.sessionId = 'x'
  env.render()
  await sleep(40)
  assert.ok(rowOf('x'))

  // Only moving on to y releases it.
  env.uiWorkspace.openSession('y')
  env.render()
  await sleep(40)
  assert.equal(rowOf('x'), null)
  env.dispose()
})

test('anchor hook: a provider wins over the shipped slot, declining or leaving falls back cleanly', async () => {
  const env = makeEnv({ withFavorites: true })
  const { document } = env.win
  const sidebar = document.querySelector('#sidebar')
  const favorites = document.querySelector('[data-test-favorites]')
  const slot = document.querySelector('[data-slot="sidebar.workspaces"]')
  seed(env, ['r1'], { r1: { running: true } })
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  await sleep(40)
  const group = document.querySelector('[data-dsa-group]')
  // Without a provider the standalone plugin uses the shipped slot; in this
  // fixture that places it after the favorites block.
  assert.deepEqual([...sidebar.children], [favorites, group, slot])

  const providers = env.win.__dshSidebarActiveAnchorProviders = []
  const provider = () => {
    const node = document.querySelector('[data-test-favorites]')
    return node && node.parentNode ? node : null
  }
  providers.push(provider)
  env.render()
  await sleep(40)
  assert.deepEqual([...sidebar.children], [group, favorites, slot])

  // A declining provider falls back to the shipped slot.
  favorites.remove()
  env.render()
  await sleep(40)
  assert.equal(group.nextElementSibling, slot)

  // A throwing provider is skipped without breaking the group.
  favorites.remove()
  providers.push(() => { throw new Error('boom') })
  env.render()
  await sleep(40)
  assert.equal(group.nextElementSibling, slot)
  assert.equal(group.hidden, false)
  env.dispose()
})

test('buildRows: merge rolls subagents (including nested and side parents) into the main row; flat keeps every row on its own line', () => {
  const env = makeEnv()
  const api = loadPlugin(mainClient, env.win).factory().__test
  const pending = makeApproval('approval:child', () => Promise.resolve())
  seed(env,
    ['pIdle', 'pRun', 'pDone', 'side', 'pArchived', 'cRun', 'cAppr', 'cNested', 'cRunP', 'cDone', 'cOrphan', 'cArchived'],
    {
      pRun: { running: true },
      pDone: { completionUnread: true },
      side: { running: true },
      cRun: { running: true },
      cAppr: { pendingInteraction: pending },
      cNested: { running: true },
      cRunP: { running: true },
      cDone: { completionUnread: true },
      cOrphan: { running: true },
      cArchived: { running: true },
    },
    {
      pIdle: { displayTitle: '主会话A', origin: 'main', updatedAt: 1 },
      pRun: { displayTitle: '主会话B', updatedAt: 60 },
      pDone: { displayTitle: '主会话C', updatedAt: 70 },
      side: { displayTitle: '旁支对话', origin: 'side', updatedAt: 55 },
      pArchived: { displayTitle: '已归档主会话', updatedAt: 500 },
      cRun: { displayTitle: '子代理一', origin: 'subagent', parentId: 'pIdle', updatedAt: 30 },
      cAppr: { displayTitle: '子代理二', origin: 'subagent', parentId: 'pIdle', updatedAt: 40 },
      cNested: { displayTitle: '孙代理', origin: 'subagent', parentId: 'cRun', updatedAt: 45 },
      cRunP: { displayTitle: '子代理三', origin: 'subagent', parentId: 'pRun', updatedAt: 65 },
      cDone: { displayTitle: '子代理四', origin: 'subagent', parentId: 'pDone', updatedAt: 80 },
      cOrphan: { displayTitle: '孤儿代理', origin: 'subagent', parentId: 'missing', updatedAt: 20 },
      cArchived: { displayTitle: '归档子代理', origin: 'subagent', parentId: 'pArchived', updatedAt: 15 },
      archived: ['pArchived'],
    })
  const merged = api.buildRows(env.uiWorkspace, env.status, 'merge', new Set())
  assert.deepEqual(merged.map((row) => row.id), ['pIdle', 'pRun', 'side', 'cOrphan', 'cArchived', 'pDone'])
  const idle = merged[0]
  assert.equal(idle.kind, 'attention')
  assert.equal(idle.label, '待审批')
  assert.equal(idle.approval, true)
  assert.equal(idle.actionKey, 'approval:child')
  assert.equal(idle.pending, pending)
  assert.equal(idle.subCount, 3)
  assert.equal(idle.subRunning, 2)
  assert.equal(idle.subAttention, 1)
  assert.equal(idle.updatedAt, 45)
  assert.equal(idle.expanded, false)
  assert.equal(merged.some((row) => ['cRun', 'cAppr', 'cNested', 'cRunP', 'cDone'].includes(row.id)), false)
  const run = merged.find((row) => row.id === 'pRun')
  assert.equal(run.kind, 'running')
  assert.equal(run.label, '运行中')
  assert.equal(run.subCount, 1)
  assert.equal(run.subRunning, 1)
  assert.equal(run.updatedAt, 65)
  assert.equal(merged.find((row) => row.id === 'cOrphan').sub, true)
  assert.equal(merged.find((row) => row.id === 'cArchived').sub, true)
  assert.equal(merged.find((row) => row.id === 'side').sub, false)
  assert.equal(merged.find((row) => row.id === 'side').subCount, 0)
  const done = merged.find((row) => row.id === 'pDone')
  assert.equal(done.kind, 'done')
  assert.equal(done.subCount, 1)
  assert.equal(done.subDone, 1)
  assert.equal(done.subRunning, 0)

  const expanded = api.buildRows(env.uiWorkspace, env.status, 'merge', new Set(['pIdle']))
  assert.deepEqual(expanded.map((row) => row.id), ['pIdle', 'cAppr', 'cNested', 'cRun', 'pRun', 'side', 'cOrphan', 'cArchived', 'pDone'])
  assert.equal(expanded[0].expanded, true)
  const child = expanded[1]
  assert.equal(child.id, 'cAppr')
  assert.equal(child.child, true)
  assert.equal(child.sub, true)
  assert.equal(child.approval, true)
  assert.equal(expanded[0].children.length, 3)

  const flat = api.buildRows(env.uiWorkspace, env.status, 'flat', new Set(['pIdle']))
  assert.equal(flat.length, 10)
  assert.equal(flat[0].id, 'cAppr')
  assert.equal(flat.some((row) => row.child === true), false)
  assert.equal(flat.some((row) => row.subCount > 0), false)
  assert.equal(flat.find((row) => row.id === 'cRun').sub, true)
  assert.equal(flat.some((row) => row.id === 'cOrphan' && row.sub === true), true)
  assert.equal(flat.some((row) => row.id === 'pIdle'), false)
  // Flat mode never binds subagents to their parent: no row is indented.
  assert.equal(flat.some((row) => row.indent === true), false)
  assert.equal(flat.find((row) => row.id === 'cRunP').indent, false)
  assert.equal(flat.find((row) => row.id === 'cDone').indent, false)
  assert.equal(flat.find((row) => row.id === 'cRun').indent, false)
  assert.equal(flat.find((row) => row.id === 'cAppr').indent, false)
  assert.equal(flat.find((row) => row.id === 'cOrphan').indent, false)
  assert.equal(flat.find((row) => row.id === 'cArchived').indent, false)
})

test('DOM: merge folds subagents into the parent, +N expands in place without opening, and approvals on the parent answer the child', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  const calls = []
  const pending = makeApproval('approval:child', (decision) => { calls.push(decision); return Promise.resolve() })
  seed(env, ['p1', 'p2', 'c1', 'c2'], { p1: { running: true }, c1: { running: true }, c2: { pendingInteraction: pending } }, {
    p1: { displayTitle: '主会话一', updatedAt: 10 },
    p2: { displayTitle: '主会话二', updatedAt: 5 },
    c1: { displayTitle: '子代理干活', origin: 'subagent', parentId: 'p1', updatedAt: 12 },
    c2: { displayTitle: '子代理等批', origin: 'subagent', parentId: 'p2', updatedAt: 30 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)

  assert.deepEqual(rowIds(), ['p2', 'p1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2')
  assert.equal(text(row('p2').querySelector('[data-dsa-title]')), '主会话二')
  assert.equal(text(row('p2').querySelector('[data-dsa-state]')), '待审批')
  assert.equal(row('p2').hasAttribute('data-dsa-approval'), true)
  assert.equal(text(row('p2').querySelector('[data-dsa-subs]')), '+1')
  assert.equal(text(row('p1').querySelector('[data-dsa-subs]')), '+1')
  assert.match(row('p2').getAttribute('title'), /1 个子代理：1 个等你处理/)
  assert.equal(row('p1').hasAttribute('data-dsa-sub'), false)

  // Inline approval on the synthesized parent answers the child and stays busy.
  row('p2').querySelector('[data-dsa-act="allow"]').click()
  assert.deepEqual(calls, ['allowed-once'])
  assert.deepEqual(env.opened, [])
  assert.equal(row('p2').querySelector('[data-dsa-act="allow"]').disabled, true)
  assert.equal(text(row('p2').querySelector('[data-dsa-act="allow"]')), '处理中…')

  env.status.set(new Map([['p1', { running: true }], ['c1', { running: true }], ['c2', { running: true }]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p2', 'p1'])
  assert.equal(row('p2').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'running')
  assert.equal(text(row('p2').querySelector('[data-dsa-state]')), '', 'a parent only running through its child keeps the dot but hides the running text')
  assert.equal(row('p2').hasAttribute('data-dsa-approval'), false)
  assert.equal(text(row('p2').querySelector('[data-dsa-subs]')), '+1')

  env.status.set(new Map([['p1', { running: true }], ['c1', { running: true }]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')

  const style = document.querySelector('[data-dsa-style]')
  assert.match(style.textContent, /\[data-dsa-row\]\[data-dsa-indent\]\{padding-left:20px\}/)

  // +N expands children in place and is remembered.
  row('p1').querySelector('[data-dsa-subs]').click()
  assert.deepEqual(env.opened, [], 'expanding must not open the session')
  assert.deepEqual(rowIds(), ['p1', 'c1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1', 'header counts main rows, not expanded children')
  assert.equal(text(row('p1').querySelector('[data-dsa-subs]')), '−1')
  assert.equal(row('p1').querySelector('[data-dsa-subs]').getAttribute('aria-expanded'), 'true')
  assert.equal(row('c1').hasAttribute('data-dsa-sub'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-indent'), true)
  assert.equal(text(row('c1').querySelector('[data-dsa-title]')), '子代理干活')
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:expanded.v1')), ['p1'])

  // Alt+J / Alt+K walk only visible rows, so the expanded child is included.
  const press = (init) => {
    const event = new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    win.dispatchEvent(event)
  }
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  press({ altKey: true, code: 'KeyK', key: 'k' })
  assert.deepEqual(env.opened, ['p1', 'c1', 'p1', 'c1'])

  row('p1').querySelector('[data-dsa-subs]').click()
  assert.deepEqual(rowIds(), ['p1', 'c1'], 'a selected child keeps its parent expanded even after the saved toggle is cleared')
  assert.equal(row('p1').querySelector('[data-dsa-subs]').getAttribute('aria-expanded'), 'true')
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:expanded.v1')), [])
  env.uiWorkspace.mainReference.sessionId = 'p1'
  env.render()
  await sleep(40)
  assert.deepEqual(rowIds(), ['p1'])
  assert.equal(row('p1').querySelector('[data-dsa-subs]').getAttribute('aria-expanded'), 'false')
  assert.equal(text(row('p1').querySelector('[data-dsa-subs]')), '+1')
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:expanded.v1')), [])
  env.dispose()
})

test('DOM: right-click menu has two checkable subagent options that apply immediately and persist', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['p1', 'c1'], { p1: { running: true }, c1: { running: true } }, {
    p1: { displayTitle: '主会话', updatedAt: 10 },
    c1: { displayTitle: '子代理', origin: 'subagent', parentId: 'p1', updatedAt: 20 },
  })
  await sleep(40)
  const head = document.querySelector('[data-dsa-head]')
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const contextmenu = (x, y) => head.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
  const items = () => [...document.querySelectorAll('[data-dsa-menu] [data-dsa-mode]')]

  assert.deepEqual(rowIds(), ['p1'])
  assert.match(head.getAttribute('title'), /右键设置子代理显示/)
  const first = new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 })
  head.dispatchEvent(first)
  assert.equal(first.defaultPrevented, true)
  const menu = document.querySelector('[data-dsa-menu]')
  assert.ok(menu)
  assert.equal(menu.hidden, false)
  assert.equal(menu.getAttribute('role'), 'menu')
  assert.equal(menu.getAttribute('data-menu-material'), 'translucent')
  assert.ok(menu.querySelector('[data-dsa-menu-material]'))
  assert.equal(menu.style.left, '40px')
  assert.equal(menu.style.top, '60px')
  assert.deepEqual(items().map((item) => item.textContent), ['归并到主会话', '子代理单独显示'])
  assert.equal(items()[0].getAttribute('role'), 'menuitemradio')
  assert.equal(items()[0].getAttribute('aria-checked'), 'true')
  assert.equal(items()[1].getAttribute('aria-checked'), 'false')
  assert.equal(items()[0].querySelector('[data-dsa-check]').hidden, false)
  assert.equal(items()[1].querySelector('[data-dsa-check]').hidden, true)
  assert.ok(items()[0].querySelector('[data-dsa-check] svg path'))

  items()[1].click()
  assert.equal(win.localStorage.getItem('dsh-sidebar-active:subagent-mode.v1'), 'flat')
  assert.equal(menu.hidden, true)
  await sleep(40)
  assert.deepEqual(rowIds(), ['c1', 'p1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2')
  assert.equal(row('c1').hasAttribute('data-dsa-sub'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-child'), false)
  assert.equal(row('c1').hasAttribute('data-dsa-indent'), false)
  assert.equal(text(row('c1').querySelector('[data-dsa-title]')), '子代理')
  assert.equal(row('c1').querySelector('[data-dsa-subs]').hidden, true)

  // Re-open: the check mark follows the active mode; Escape closes it.
  contextmenu(40, 60)
  assert.equal(menu.hidden, false)
  assert.equal(items()[0].getAttribute('aria-checked'), 'false')
  assert.equal(items()[1].getAttribute('aria-checked'), 'true')
  assert.equal(items()[1].querySelector('[data-dsa-check]').hidden, false)
  assert.equal(items()[0].querySelector('[data-dsa-check]').hidden, true)
  document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  assert.equal(menu.hidden, true)

  // Shift+F10 opens at the header and focuses the active option; Escape returns focus.
  head.focus()
  head.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
  assert.equal(menu.hidden, false)
  assert.equal(document.activeElement, items()[1])
  document.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  assert.equal(menu.hidden, true)
  assert.equal(document.activeElement, head)

  // A mousedown outside the menu dismisses it; picking merge takes effect at once.
  contextmenu(40, 60)
  document.body.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  assert.equal(menu.hidden, true)
  contextmenu(40, 60)
  items()[0].click()
  await sleep(40)
  assert.equal(win.localStorage.getItem('dsh-sidebar-active:subagent-mode.v1'), 'merge')
  assert.deepEqual(rowIds(), ['p1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  assert.equal(text(row('p1').querySelector('[data-dsa-subs]')), '+1')
  env.dispose()
})

test('DOM: saved subagent mode and expanded parents are restored on load', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:subagent-mode.v1', 'flat')
  env.win.localStorage.setItem('dsh-sidebar-active:expanded.v1', JSON.stringify(['p1']))
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['p1', 'c1'], { p1: { running: true }, c1: { running: true } }, {
    p1: { displayTitle: '主会话', updatedAt: 10 },
    c1: { displayTitle: '子代理', origin: 'subagent', parentId: 'p1', updatedAt: 20 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  assert.deepEqual(rowIds(), ['c1', 'p1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2')
  const head = document.querySelector('[data-dsa-head]')
  head.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
  const items = [...document.querySelectorAll('[data-dsa-menu] [data-dsa-mode]')]
  assert.equal(items[1].getAttribute('aria-checked'), 'true')
  items[0].click()
  await sleep(40)
  assert.deepEqual(rowIds(), ['p1', 'c1'], 'p1 was remembered as expanded before the flat round-trip')
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  assert.equal(text(document.querySelector('[data-dsa-row][data-session-id="p1"] [data-dsa-subs]')), '−1')
  assert.equal(document.querySelector('[data-dsa-row][data-session-id="c1"]').hasAttribute('data-dsa-child'), true)
  assert.equal(document.querySelector('[data-dsa-row][data-session-id="c1"]').hasAttribute('data-dsa-indent'), true)
  env.dispose()
})

test('buildRows: a selected subagent is always kept under its expanded main parent in every state', () => {
  function scenario(childId, childStatus, selected, extra = {}) {
    const env = makeEnv()
    const api = loadPlugin(mainClient, env.win).factory().__test
    const childIds = extra.childIds || []
    const ids = ['p', childId, ...childIds]
    const statuses = { [childId]: childStatus, ...(extra.statuses || {}) }
    const summaries = {
      p: { displayTitle: '主会话', updatedAt: 1 },
      [childId]: { displayTitle: childId, origin: 'subagent', parentId: 'p', updatedAt: 20 },
      ...(extra.summaries || {}),
    }
    for (const id of childIds) summaries[id] = { displayTitle: id, origin: 'subagent', parentId: 'p', updatedAt: 30, ...(summaries[id] || {}) }
    seed(env, ids, statuses, summaries)
    return api.buildRows(env.uiWorkspace, env.status, 'merge', new Set(), selected)
  }

  // Finished and failed children never promote an idle parent on their own.
  assert.deepEqual(scenario('c1', { completionUnread: true }, undefined), [])
  assert.deepEqual(scenario('c1', { completionUnread: true, completionFailed: true }, undefined), [])

  const doneRows = scenario('c1', { completionUnread: true }, 'c1')
  assert.deepEqual(doneRows.map((row) => row.id), ['p', 'c1'])
  assert.equal(doneRows[0].kind, 'idle')
  assert.equal(doneRows[0].expanded, true)
  assert.equal(doneRows[0].subCount, 1)
  assert.equal(doneRows[0].subDone, 1)
  assert.equal(doneRows[1].child, true)
  assert.equal(doneRows[1].kind, 'done')

  const errRows = scenario('c1', { completionUnread: true, completionFailed: true }, 'c1')
  assert.deepEqual(errRows.map((row) => row.id), ['p', 'c1'])
  assert.equal(errRows[0].kind, 'idle')
  assert.equal(errRows[0].expanded, true)
  assert.equal(errRows[1].child, true)
  assert.equal(errRows[1].kind, 'error')

  const idleRows = scenario('c1', {}, 'c1')
  assert.deepEqual(idleRows.map((row) => row.id), ['p', 'c1'])
  assert.equal(idleRows[0].kind, 'idle')
  assert.equal(idleRows[1].kind, 'idle')
  assert.equal(idleRows[1].child, true)
  assert.equal(idleRows[1].label, '')

  const runRows = scenario('c1', { running: true }, 'c1')
  assert.deepEqual(runRows.map((row) => row.id), ['p', 'c1'])
  assert.equal(runRows[0].kind, 'running')
  assert.equal(runRows[0].label, '')
  assert.equal(runRows[0].expanded, true)
  assert.equal(runRows[1].child, true)
  assert.equal(runRows[1].kind, 'running')

  // A selected finished child remains visible beside a running sibling.
  const mixRows = scenario('c1', { completionUnread: true }, 'c1', {
    childIds: ['c2'],
    statuses: { c2: { running: true } },
  })
  assert.deepEqual(mixRows.map((row) => row.id), ['p', 'c2', 'c1'])
  assert.equal(mixRows[0].kind, 'running')
  assert.equal(mixRows[0].label, '')
  assert.equal(mixRows[0].expanded, true)
  assert.equal(mixRows[1].label, '运行中')
  assert.equal(mixRows[2].child, true)
  assert.equal(mixRows[2].kind, 'done')
})

test('DOM: a selected subagent keeps its indent under the parent in done/error/idle/running states; completion color clears on the selected row', async () => {
  const env = makeEnv()
  env.uiWorkspace.mainReference.sessionId = 'c1'
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const group = document.querySelector('[data-dsa-group]')
  seed(env, ['p', 'c1'], { c1: { completionUnread: true } }, {
    p: { displayTitle: '主会话', updatedAt: 1 },
    c1: { displayTitle: '子代理', origin: 'subagent', parentId: 'p', updatedAt: 20 },
  })
  await sleep(40)

  // Done + selected: stays under its parent without +N; green completion tint is cleared.
  assert.deepEqual(rowIds(), ['p', 'c1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  assert.equal(row('p').querySelector('[data-dsa-subs]').getAttribute('aria-expanded'), 'true')
  assert.equal(row('c1').hasAttribute('data-dsa-sub'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-seen'), true)
  assert.equal(row('p').hasAttribute('data-dsa-seen'), false)
  assert.equal(text(row('c1').querySelector('[data-dsa-state]')), '刚完成')
  assert.equal(text(row('c1').querySelector('[data-dsa-title]')), '子代理')
  assert.equal(group.getAttribute('data-dsa-kind'), 'idle', 'a row being read no longer paints the group green')
  assert.equal(env.win.localStorage.getItem('dsh-sidebar-active:expanded.v1'), null, 'forced expansion is not persisted')
  const style = document.querySelector('[data-dsa-style]').textContent
  assert.match(style, /\[data-dsa-row\]\[data-dsa-seen="true"\] \[data-dsa-dot\]\{background:var\(--dsw-alias-label-tertiary,currentColor\);opacity:\.6\}/)
  assert.match(style, /\[data-dsa-row\]\[data-dsa-seen="true"\] \[data-dsa-state\]\{color:var\(--dsw-alias-label-tertiary,inherit\)\}/)

  // Error + selected: stays attached, red cleared.
  env.status.set(new Map([['c1', { completionUnread: true, completionFailed: true }]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p', 'c1'])
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(text(row('c1').querySelector('[data-dsa-state]')), '出错未读')
  assert.equal(row('c1').hasAttribute('data-dsa-seen'), true)
  assert.equal(group.getAttribute('data-dsa-kind'), 'idle')

  // Idle + selected: still attached even though an idle subagent never appears on its own.
  env.status.set(new Map([['c1', {}]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p', 'c1'])
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-seen'), false)
  assert.equal(text(row('c1').querySelector('[data-dsa-state]')), '')
  assert.equal(row('c1').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'idle')
  assert.equal(group.getAttribute('data-dsa-kind'), 'idle')

  // Running + selected: attached and blue again.
  env.status.set(new Map([['c1', { running: true }]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p', 'c1'])
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-seen'), false)
  assert.equal(row('c1').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'running')
  assert.equal(row('p').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'running')
  assert.equal(group.getAttribute('data-dsa-kind'), 'running')

  // Leaving the idle subagent drops the transient rows.
  env.status.set(new Map([['c1', {}]]))
  env.uiWorkspace.mainReference.sessionId = null
  env.render()
  await sleep(40)
  assert.deepEqual(rowIds(), [])
  assert.equal(group.hidden, true)
  env.dispose()
})

test('DOM: clicking a finished child under an active parent keeps it nested and neutral while siblings keep their color', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['p', 'cRun', 'cDone'], { p: { running: true }, cRun: { running: true }, cDone: { completionUnread: true } }, {
    p: { displayTitle: '主会话', updatedAt: 1 },
    cRun: { displayTitle: '还在跑', origin: 'subagent', parentId: 'p', updatedAt: 30 },
    cDone: { displayTitle: '已完成', origin: 'subagent', parentId: 'p', updatedAt: 20 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  assert.deepEqual(rowIds(), ['p'])
  row('p').querySelector('[data-dsa-subs]').click()
  await sleep(40)
  assert.deepEqual(rowIds(), ['p', 'cRun', 'cDone'])
  assert.equal(row('cDone').hasAttribute('data-dsa-seen'), false)
  assert.equal(row('cDone').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'done')

  row('cDone').click()
  env.render()
  await sleep(40)
  assert.deepEqual(env.opened, ['cDone'])
  assert.deepEqual(rowIds(), ['p', 'cRun', 'cDone'])
  assert.equal(row('cDone').hasAttribute('data-dsa-child'), true)
  assert.equal(row('cDone').hasAttribute('data-dsa-seen'), true)
  assert.equal(row('cRun').hasAttribute('data-dsa-seen'), false)
  assert.equal(document.querySelector('[data-dsa-group]').getAttribute('data-dsa-kind'), 'running')
  env.dispose()
})

test('DOM: flat mode leaves every subagent row flush left, whether or not its main conversation is listed', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['p', 'c1'], { c1: { running: true } }, {
    p: { displayTitle: '主会话', updatedAt: 1 },
    c1: { displayTitle: '子代理', origin: 'subagent', parentId: 'p', updatedAt: 20 },
  })
  await sleep(40)
  const head = document.querySelector('[data-dsa-head]')
  head.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
  document.querySelector('[data-dsa-menu] [data-dsa-mode="flat"]').click()
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)

  // Only the subagent is active: the parent row is absent, so the child row is flush left.
  assert.deepEqual(rowIds(), ['c1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  assert.equal(row('c1').hasAttribute('data-dsa-sub'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-child'), false)
  assert.equal(row('c1').hasAttribute('data-dsa-indent'), false)
  assert.equal(text(row('c1').querySelector('[data-dsa-state]')), '运行中')
  assert.equal(row('p') || null, null)

  // Once the main conversation is active too, both rows appear and the subagent indents under it.
  env.status.set(new Map([['p', { running: true }], ['c1', { running: true }]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['c1', 'p'])
  assert.equal(row('c1').hasAttribute('data-dsa-indent'), false)
  assert.equal(row('p').hasAttribute('data-dsa-indent'), false)
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2')
  env.dispose()
})

test('buildRows: retained sessions stay when idle, sort first, and a retained subagent stays under its main parent', () => {
  const env = makeEnv()
  const api = loadPlugin(mainClient, env.win).factory().__test
  seed(env, ['pDonePin', 'pActivePin', 'pIdlePin', 'pRun', 'pSubParent', 'cSubPin', 'pArchivedPin'], {
    pActivePin: { completionUnread: true },
    pRun: { running: true },
  }, {
    pDonePin: { displayTitle: 'Pinned Done', updatedAt: 5 },
    pActivePin: { displayTitle: 'Pinned Unread', updatedAt: 40 },
    pIdlePin: { displayTitle: 'Pinned Idle', updatedAt: 50 },
    pRun: { displayTitle: 'Running', updatedAt: 60 },
    pSubParent: { displayTitle: 'Sub Parent', updatedAt: 1 },
    cSubPin: { displayTitle: 'Pinned Child', origin: 'subagent', parentId: 'pSubParent', updatedAt: 30 },
    pArchivedPin: { displayTitle: 'Archived Pin', updatedAt: 2 },
    archived: ['pArchivedPin'],
  })
  const pinned = new Set(['pIdlePin', 'pDonePin', 'pActivePin', 'cSubPin', 'pArchivedPin', 'missing'])
  const rows = api.buildRows(env.uiWorkspace, env.status, 'merge', new Set(), null, pinned)
  assert.deepEqual(rows.map((row) => row.id), ['pActivePin', 'pIdlePin', 'pSubParent', 'cSubPin', 'pDonePin', 'pRun'])

  const activePin = rows[0]
  assert.equal(activePin.pinned, true)
  assert.equal(activePin.kind, 'done')
  const idlePin = rows[1]
  assert.equal(idlePin.pinned, true)
  assert.equal(idlePin.kind, 'idle')
  assert.equal(idlePin.label, '')
  assert.equal(idlePin.updatedAt, 50)
  const parent = rows[2]
  assert.equal(parent.pinned, false)
  assert.equal(parent.pinned, false)
  assert.equal(parent.kind, 'idle')
  assert.equal(parent.expanded, true, 'a pinned child forces its parent open')
  assert.equal(parent.subCount, 1)
  const child = rows[3]
  assert.equal(child.id, 'cSubPin')
  assert.equal(child.pinned, true)
  assert.equal(child.child, true)
  assert.equal(child.indent, true)
  assert.equal(child.kind, 'idle')
  const donePin = rows[4]
  assert.equal(donePin.pinned, true)
  assert.equal(donePin.kind, 'idle')
  const running = rows[5]
  assert.equal(running.pinned, false)
  assert.equal(running.kind, 'running')
  assert.equal(rows.some((row) => row.id === 'pArchivedPin'), false, 'archived pins are skipped')

  const flat = api.buildRows(env.uiWorkspace, env.status, 'flat', new Set(), null, pinned)
  assert.deepEqual(flat.map((row) => row.id), ['pActivePin', 'pIdlePin', 'cSubPin', 'pDonePin', 'pRun'])
  assert.equal(flat.every((row) => row.indent === false), true)
  assert.equal(flat.find((row) => row.id === 'cSubPin').pinned, true)
  assert.equal(flat.some((row) => row.id === 'pSubParent'), false, 'flat mode never synthesizes a parent for a pinned child')
})

test('DOM: the retain button keeps a session after it becomes idle, persists, and never opens the session', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['p1', 'p2'], { p1: { running: true }, p2: { completionUnread: true } }, {
    p1: { displayTitle: '主会话一', updatedAt: 10 },
    p2: { displayTitle: '主会话二', updatedAt: 20 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const pin = (id) => row(id).querySelector('[data-dsa-pin]')

  assert.deepEqual(rowIds(), ['p1', 'p2'])
  assert.equal(pin('p2').getAttribute('aria-pressed'), 'false')
  assert.equal(pin('p2').getAttribute('title'), '暂留到进行中')
  assert.equal(pin('p2').querySelector('[data-dsa-pin-head]').getAttribute('fill'), 'none')

  pin('p2').click()
  assert.deepEqual(env.opened, [], 'clicking the pin must not open the session')
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['p2'])
  assert.equal(row('p2').getAttribute('data-dsa-pinned'), 'true')
  assert.equal(pin('p2').getAttribute('aria-pressed'), 'true')
  assert.equal(pin('p2').getAttribute('aria-label'), '取消暂留 主会话二')
  assert.equal(pin('p2').querySelector('[data-dsa-pin-head]').getAttribute('fill'), 'currentColor')
  assert.deepEqual(rowIds(), ['p2', 'p1'], 'pinned rows come before unpinned rows')
  const style = document.querySelector('[data-dsa-style]').textContent
  assert.match(style, /\[data-dsa-row\]\[data-dsa-pinned="true"\] \[data-dsa-pin\]\{display:inline-flex;color:var\(--dsa-accent\)\}/)

  // Host clears the unread bit: the pinned row turns idle instead of disappearing.
  env.status.set(new Map([['p1', { running: true }], ['p2', {}]]))
  await sleep(40)
  assert.deepEqual(rowIds(), ['p2', 'p1'])
  assert.equal(row('p2').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'idle')
  assert.equal(text(row('p2').querySelector('[data-dsa-state]')), '')
  assert.equal(row('p2').hasAttribute('data-dsa-pinned'), true)
  assert.equal(pin('p2').getAttribute('title'), '取消暂留')
  assert.match(row('p2').getAttribute('title'), /已暂留/)
  assert.equal(document.querySelector('[data-dsa-group]').hidden, false)
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2', 'the pinned row counts as one top-level row')

  // Clicking the row itself still opens it and leaves it pinned.
  row('p2').click()
  assert.deepEqual(env.opened, ['p2'])
  env.render()
  await sleep(40)
  assert.equal(row('p2').hasAttribute('data-dsa-pinned'), true)

  // Pin the still-running row, then clear all activity: only pinned rows remain.
  pin('p1').click()
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['p2', 'p1'])
  env.status.set(new Map([['p1', {}], ['p2', {}]]))
  await sleep(40)
  assert.deepEqual(rowIds().sort(), ['p1', 'p2'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '2')

  // Unpin both: idle sessions drop out and the group hides.
  pin('p1').click()
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['p2'])
  await sleep(40)
  assert.deepEqual(rowIds(), ['p2'])
  pin('p2').click()
  await sleep(40)
  assert.deepEqual(rowIds(), [])
  assert.equal(document.querySelector('[data-dsa-group]').hidden, true)
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), [])
  env.dispose()
})

test('DOM: legacy pinned preference migrates to retained key and still keeps an idle row', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:pinned.v1', JSON.stringify(['pIdle']))
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['pIdle'], {}, { pIdle: { displayTitle: '旧偏好会话', updatedAt: 1 } })
  await sleep(40)
  assert.equal(win.localStorage.getItem('dsh-sidebar-active:retained.v1'), JSON.stringify(['pIdle']))
  assert.equal(win.localStorage.getItem('dsh-sidebar-active:pinned.v1'), null)
  const row = document.querySelector('[data-dsa-row][data-session-id="pIdle"]')
  assert.ok(row)
  assert.equal(row.hasAttribute('data-dsa-pinned'), true)
  assert.match(row.getAttribute('title'), /已暂留/)
  assert.equal(text(row.querySelector('[data-dsa-state]')), '')
  assert.match(document.querySelector('[data-dsa-style]').textContent, /\[data-dsa-row\]\[data-dsa-pinned-idle="true"\] \[data-dsa-state\]::before\{content:"已暂留"\}/)
  row.querySelector('[data-dsa-pin]').click()
  await sleep(30)
  assert.equal(win.localStorage.getItem('dsh-sidebar-active:retained.v1'), '[]')
  assert.equal(document.querySelector('[data-dsa-row][data-session-id="pIdle"]'), null)
  env.dispose()
})

test('DOM: Active stays after the runtime pinned host and before workspaces when the host relocates', async () => {
  const env = makeEnv()
  const { win } = env
  const { document } = win
  const sidebar = document.getElementById('sidebar')
  const workspaces = sidebar.querySelector('[data-slot="sidebar.workspaces"]')
  const host = document.createElement('div')
  host.setAttribute('data-runtime-pinned-host', '')
  sidebar.insertBefore(host, workspaces)
  seed(env, ['r1'], { r1: { running: true } }, {
    r1: { displayTitle: '进行中的会话', updatedAt: 1 },
  })
  loadPlugin(mainClient, win).factory().apply(env.ctx)
  await sleep(40)
  const order = () => [...sidebar.children].map((el) => {
    if (el === host) return 'pinned'
    if (el.hasAttribute('data-dsa-group')) return 'active'
    if (el === workspaces) return 'workspaces'
    return 'other'
  })
  assert.deepEqual(order(), ['pinned', 'active', 'workspaces'])
  const style = document.querySelector('[data-dsa-style]').textContent
  assert.match(style, /:has\(> \[data-dsa-group\]\) > \[data-runtime-pinned-host\]\{order:-20!important\}/)
  assert.match(style, /:has\(> \[data-dsa-group\]\) > \[data-dsa-group\]\{order:-10!important\}/)

  // When pinned content mounts, the runtime can relocate its host to the end.
  sidebar.insertBefore(host, workspaces)
  assert.deepEqual(order(), ['active', 'pinned', 'workspaces'], 'host was moved by the runtime')
  await sleep(20)
  assert.deepEqual(order(), ['pinned', 'active', 'workspaces'], 'Active follows the host immediately')

  // Ordinary renders and static host placement must keep the same canonical DOM order.
  sidebar.insertBefore(host, sidebar.querySelector('[data-dsa-group]'))
  env.status.set(new Map([['r1', { running: true }], ['r2', { completionUnread: true }]]))
  env.sessions.set({ ids: ['r1', 'r2'], byId: { r1: { displayTitle: '进行中的会话', updatedAt: 1 }, r2: { displayTitle: '刚完成会话', updatedAt: 2 } } })
  await sleep(60)
  assert.deepEqual(order(), ['pinned', 'active', 'workspaces'])
  assert.deepEqual([...sidebar.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id')), ['r1', 'r2'])
  env.dispose()
})

test('DOM: restored retained rows keep an idle subagent nested under a retained parent, stay clickable for cancel, and join Alt+J cycling', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:retained.v1', JSON.stringify(['pIdle', 'c1']))
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { win } = env
  const { document } = win
  seed(env, ['pIdle', 'c1'], {}, {
    pIdle: { displayTitle: '已结束主会话', updatedAt: 1 },
    c1: { displayTitle: '已结束子代理', origin: 'subagent', parentId: 'pIdle', updatedAt: 30 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  assert.deepEqual(rowIds(), ['pIdle', 'c1'])
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  assert.equal(row('pIdle').hasAttribute('data-dsa-pinned'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-pinned'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-child'), true)
  assert.equal(row('c1').hasAttribute('data-dsa-indent'), true)
  assert.equal(text(row('pIdle').querySelector('[data-dsa-subs]')), '−1')
  assert.equal(row('c1').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'idle')

  const press = (init) => win.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  press({ altKey: true, code: 'KeyJ', key: 'j' })
  assert.deepEqual(env.opened, ['pIdle', 'c1'], 'pinned idle rows participate in Alt+J / Alt+K')

  // While c1 is selected it remains visible even after unpinning; leaving c1 collapses it.
  row('c1').querySelector('[data-dsa-pin]').click()
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['pIdle'])
  env.uiWorkspace.mainReference.sessionId = 'pIdle'
  env.render()
  await sleep(40)
  assert.deepEqual(rowIds(), ['pIdle'])
  assert.equal(row('pIdle').querySelector('[data-dsa-subs]').hidden, true)

  row('pIdle').querySelector('[data-dsa-pin]').click()
  await sleep(40)
  assert.deepEqual(rowIds(), [])
  assert.equal(document.querySelector('[data-dsa-group]').hidden, true)
  assert.deepEqual(JSON.parse(win.localStorage.getItem('dsh-sidebar-active:retained.v1')), [])
  env.dispose()
})

test('DOM: archive on a selected retained completed row calls uiWorkspace without opening, shows busy, and removes it cleanly', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:retained.v1', JSON.stringify(['pDone']))
  env.uiWorkspace.mainReference.sessionId = 'pDone'
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['pRun', 'pDone'], { pRun: { running: true }, pDone: { completionUnread: true } }, {
    pRun: { displayTitle: '仍在运行', updatedAt: 50 },
    pDone: { displayTitle: '刚完成并暂留', updatedAt: 20 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const archive = (id) => row(id).querySelector('[data-dsa-archive]')
  assert.deepEqual(rowIds(), ['pDone', 'pRun'])
  assert.equal(row('pDone').hasAttribute('data-dsa-pinned'), true)
  assert.ok(row('pDone').querySelector('[data-dsa-archive] [viewBox="0 0 16 16"]'))
  const style = document.querySelector('[data-dsa-style]').textContent
  assert.match(style, /\[data-dsa-row\]:hover \[data-dsa-archive\],\s*\[data-dsa-row\]:focus-within \[data-dsa-archive\]\{display:inline-flex\}/)
  assert.match(style, /@media \(hover:none\)\{[\s\S]*?\[data-dsa-archive\]\{display:inline-flex\}/)

  let finishArchive
  env.archiveImpl = (id) => new Promise((resolve) => {
    finishArchive = () => {
      const snapshot = env.workspaces.getSnapshot()
      env.workspaces.set({ ...snapshot, archivedSessionIds: [...snapshot.archivedSessionIds, id] })
      if (env.uiWorkspace.mainReference.sessionId === id) env.uiWorkspace.mainReference.sessionId = null
      resolve()
    }
  })
  archive('pDone').click()
  assert.deepEqual(env.opened, [], 'archiving must not open the session')
  assert.deepEqual(env.archiveCalls, [{ id: 'pDone', options: {} }])
  assert.equal(archive('pDone').disabled, true)
  assert.equal(archive('pDone').getAttribute('aria-busy'), 'true')
  assert.equal(archive('pDone').getAttribute('title'), '归档中…')
  assert.equal(text(row('pDone').querySelector('[data-dsa-state]')), '归档中…')
  assert.equal(row('pDone').hasAttribute('data-dsa-archiving'), true)
  archive('pDone').click()
  assert.equal(env.archiveCalls.length, 1, 'a disabled archive button does not submit twice')

  finishArchive()
  await sleep(60)
  assert.deepEqual(rowIds(), ['pRun'])
  assert.equal(row('pDone'), null)
  assert.equal(document.querySelector('[data-dsa-group]').hidden, false)
  assert.deepEqual(JSON.parse(env.win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['pDone'], 'archiving keeps the local retained preference')
  assert.deepEqual(env.opened, [])
  env.dispose()
})

test('DOM: active work opens an anchored confirmation listing concrete tasks; Esc/cancel keep the row and confirm uses stopActivity', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['r1', 'done1'], { r1: { running: true }, done1: { completionUnread: true } }, {
    r1: { displayTitle: '还在跑的任务', updatedAt: 40 },
    done1: { displayTitle: '已完成会话', updatedAt: 10 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const popover = () => document.querySelector('[data-dsa-archive-popover]')
  const activeError = () => {
    const error = new Error('会话有活动')
    error.name = 'WorkspaceArchiveError'
    error.rpcError = {
      code: 'workspace/session-active',
      details: {
        activity: [
          { kind: 'turn', items: [{ id: 'turn-1', label: '整理第 8–11 页' }] },
          { kind: 'job', items: [{ id: 'job-1', label: 'OCR 识别' }, { id: 'job-2', label: '表格导出' }] },
        ],
      },
    }
    return error
  }
  let resolveStop
  env.archiveImpl = (id, options) => {
    if (options.stopActivity === true) {
      return new Promise((resolve) => {
        resolveStop = () => {
          const snapshot = env.workspaces.getSnapshot()
          env.workspaces.set({ ...snapshot, archivedSessionIds: [...snapshot.archivedSessionIds, id] })
          resolve()
        }
      })
    }
    return Promise.reject(activeError())
  }

  row('r1').querySelector('[data-dsa-archive]').click()
  await sleep(50)
  assert.deepEqual(env.archiveCalls, [{ id: 'r1', options: {} }])
  assert.deepEqual(env.opened, [])
  assert.deepEqual(rowIds(), ['r1', 'done1'])
  assert.equal(row('r1').hasAttribute('data-dsa-archive-confirm'), true)
  const pop = popover()
  assert.equal(pop.hidden, false)
  assert.equal(pop.getAttribute('data-session-id'), 'r1')
  assert.equal(text(pop.querySelector('[data-dsa-pop-title]')), '停止并归档「还在跑的任务」？')
  assert.equal(text(pop.querySelector('[data-dsa-pop-desc]')), '以下工作还在进行，归档前会先停止：')
  assert.deepEqual([...pop.querySelectorAll('[data-dsa-pop-activity] li')].map((li) => text(li)), [
    '当前回合：整理第 8–11 页',
    '后台任务：OCR 识别、表格导出',
  ])
  assert.equal(pop.querySelector('[data-dsa-pop-error]').hidden, true)
  assert.equal(text(pop.querySelector('[data-dsa-archive-confirm]')), '停止并归档')
  assert.equal(text(pop.querySelector('[data-dsa-archive-cancel]')), '取消')
  assert.equal(document.activeElement, pop.querySelector('[data-dsa-archive-cancel]'), 'focus opens on the safe cancel button')
  assert.match(row('r1').getAttribute('title'), /归档会先停止正在运行的工作（当前回合：整理第 8–11 页；后台任务：OCR 识别、表格导出）/)
  assert.equal(row('r1').querySelector('[data-dsa-archive]').getAttribute('aria-expanded'), 'true')
  assert.equal(row('r1').querySelector('[data-dsa-archive]').disabled, false)
  assert.equal(text(row('r1').querySelector('[data-dsa-state]')), '运行中')

  // Escape cancels without stopping anything and returns focus to the row's archive button.
  document.dispatchEvent(new env.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  assert.equal(pop.hidden, true)
  assert.equal(row('r1').hasAttribute('data-dsa-archive-confirm'), false)
  assert.equal(row('r1').querySelector('[data-dsa-archive]').disabled, false)
  assert.equal(env.archiveCalls.length, 1)
  assert.equal(document.activeElement, row('r1').querySelector('[data-dsa-archive]'))


  // Reopen and cancel with the button.
  row('r1').querySelector('[data-dsa-archive]').click()
  await sleep(50)
  assert.equal(pop.hidden, false)
  assert.equal(env.archiveCalls.length, 2)
  pop.querySelector('[data-dsa-archive-cancel]').click()
  assert.equal(pop.hidden, true)
  assert.equal(env.archiveCalls.length, 2)

  // Reopen and confirm; only this call carries stopActivity.
  row('r1').querySelector('[data-dsa-archive]').click()
  await sleep(50)
  assert.equal(env.archiveCalls.length, 3)
  pop.querySelector('[data-dsa-archive-confirm]').click()
  assert.deepEqual(env.archiveCalls.slice(-1), [{ id: 'r1', options: { stopActivity: true } }])
  assert.equal(text(pop.querySelector('[data-dsa-archive-confirm]')), '处理中…')
  assert.equal(pop.querySelector('[data-dsa-archive-confirm]').disabled, true)
  assert.equal(pop.querySelector('[data-dsa-archive-cancel]').disabled, true)
  assert.equal(text(row('r1').querySelector('[data-dsa-state]')), '归档中…')
  assert.deepEqual(env.opened, [])

  resolveStop()
  await sleep(60)
  assert.deepEqual(rowIds(), ['done1'])
  assert.equal(row('r1'), null)
  assert.equal(pop.hidden, true)
  assert.equal(text(document.querySelector('[data-dsa-toast-text]')), '已归档「还在跑的任务」')
  env.dispose()
})

test('DOM: archive failures show a retryable row error, keep the row, and a retry succeeds', async () => {
  const env = makeEnv()
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['pDone', 'd2'], { pDone: { completionUnread: true }, d2: { completionUnread: true } }, {
    pDone: { displayTitle: '归档会失败的会话', updatedAt: 20 },
    d2: { displayTitle: '其他会话', updatedAt: 10 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const archive = (id) => row(id).querySelector('[data-dsa-archive]')
  let attempts = 0
  env.archiveImpl = (id) => {
    attempts += 1
    if (attempts === 1) return Promise.reject(new Error('权限不足'))
    const snapshot = env.workspaces.getSnapshot()
    env.workspaces.set({ ...snapshot, archivedSessionIds: [...snapshot.archivedSessionIds, id] })
    return Promise.resolve()
  }
  archive('pDone').click()
  await sleep(50)
  assert.deepEqual(env.archiveCalls, [{ id: 'pDone', options: {} }])
  assert.deepEqual(env.opened, [])
  assert.deepEqual(rowIds(), ['pDone', 'd2'])
  assert.equal(row('pDone').hasAttribute('data-dsa-archive-failed'), true)
  assert.equal(row('pDone').hasAttribute('data-dsa-archive-confirm'), false)
  assert.equal(document.querySelector('[data-dsa-archive-popover]').hidden, true)
  assert.equal(text(row('pDone').querySelector('[data-dsa-state]')), '归档失败')
  assert.match(row('pDone').getAttribute('title'), /归档失败：权限不足/)
  assert.equal(archive('pDone').disabled, false)
  assert.equal(archive('pDone').getAttribute('aria-label'), '归档 归档会失败的会话')

  archive('pDone').click()
  await sleep(60)
  assert.equal(env.archiveCalls.length, 2)
  assert.deepEqual(rowIds(), ['d2'])
  assert.equal(row('pDone'), null)
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')
  env.dispose()
})

test('DOM: archive success shows an undo toast; undo can fail and retry, restores a retained idle row, and announces state', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:retained.v1', JSON.stringify(['pDone']))
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['pDone'], { pDone: { completionUnread: true } }, {
    pDone: { displayTitle: '已完成的暂留会话', updatedAt: 20 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const toast = () => document.querySelector('[data-dsa-toast]')
  const toastText = () => text(document.querySelector('[data-dsa-toast-text]'))
  const undo = () => toast().querySelector('[data-dsa-undo]')
  row('pDone').querySelector('[data-dsa-archive]').click()
  await sleep(60)
  assert.deepEqual(rowIds(), [])
  assert.equal(toast().hidden, false)
  assert.equal(toastText(), '已归档「已完成的暂留会话」')
  assert.equal(text(undo()), '撤销')
  assert.equal(text(document.querySelector('[data-dsa-live]')), '已归档 已完成的暂留会话')

  // The session finished while archived; unarchiving it brings back a pinned idle row.
  env.status.set(new Map([['pDone', {}]]))
  let undoAttempts = 0
  env.unarchiveImpl = (id) => {
    undoAttempts += 1
    if (undoAttempts === 1) return Promise.reject(new Error('恢复失败'))
    const snapshot = env.workspaces.getSnapshot()
    env.workspaces.set({
      ...snapshot,
      archivedSessionIds: snapshot.archivedSessionIds.filter((item) => item !== id),
    })
    return Promise.resolve()
  }
  undo().click()
  assert.equal(text(undo()), '撤销中…')
  assert.equal(undo().disabled, true)
  assert.equal(toastText(), '正在取消归档「已完成的暂留会话」…')
  assert.deepEqual(env.unarchiveCalls, ['pDone'])
  await sleep(50)
  assert.equal(toastText(), '撤销失败：恢复失败')
  assert.equal(text(undo()), '重试')
  assert.equal(undo().disabled, false)
  assert.equal(toast().hidden, false)
  assert.deepEqual(rowIds(), [])

  undo().click()
  await sleep(60)
  assert.deepEqual(env.unarchiveCalls, ['pDone', 'pDone'])
  assert.deepEqual(rowIds(), ['pDone'])
  assert.equal(toastText(), '已取消归档「已完成的暂留会话」')
  assert.equal(undo().hidden, true)
  assert.equal(text(document.querySelector('[data-dsa-live]')), '已取消归档 已完成的暂留会话')
  assert.equal(row('pDone').hasAttribute('data-dsa-pinned'), true)
  assert.equal(row('pDone').hasAttribute('data-dsa-pinned-idle'), true)
  assert.equal(text(row('pDone').querySelector('[data-dsa-state]')), '')
  assert.equal(row('pDone').querySelector('[data-dsa-dot]').getAttribute('data-dsa-dot'), 'idle')
  env.dispose()
  assert.equal(document.querySelector('[data-dsa-toast]'), null)
  assert.equal(document.querySelector('[data-dsa-live]'), null)
})

test('DOM: touch/narrow overflow menu exposes retain and archive, and retained idle rows carry a 已暂留 marker', async () => {
  const env = makeEnv()
  env.win.localStorage.setItem('dsh-sidebar-active:retained.v1', JSON.stringify(['pIdle']))
  loadPlugin(mainClient, env.win).factory().apply(env.ctx)
  const { document } = env.win
  seed(env, ['pIdle', 'pDone', 'pRun'], { pDone: { completionUnread: true }, pRun: { running: true } }, {
    pIdle: { displayTitle: '暂留后的空闲会话', updatedAt: 10 },
    pDone: { displayTitle: '待暂留的完成会话', updatedAt: 20 },
    pRun: { displayTitle: '普通运行会话', updatedAt: 30 },
  })
  await sleep(40)
  const rowIds = () => [...document.querySelectorAll('[data-dsa-row]')].map((row) => row.getAttribute('data-session-id'))
  const row = (id) => document.querySelector(`[data-dsa-row][data-session-id="${id}"]`)
  const more = (id) => row(id).querySelector('[data-dsa-more]')
  const menu = () => document.querySelector('[data-dsa-row-menu]')
  assert.deepEqual(rowIds(), ['pIdle', 'pRun', 'pDone'])
  assert.equal(row('pIdle').hasAttribute('data-dsa-pinned-idle'), true)
  assert.equal(row('pRun').hasAttribute('data-dsa-pinned-idle'), false)
  const style = document.querySelector('[data-dsa-style]').textContent
  assert.match(style, /\[data-dsa-row\]\[data-dsa-pinned-idle="true"\] \[data-dsa-state\]::before\{content:"已暂留"\}/)
  assert.match(style, /@media \(hover:none\),\(max-width:700px\)\{[\s\S]*?\[data-dsa-more\]\{display:inline-flex\}/)
  assert.equal(more('pDone').getAttribute('aria-haspopup'), 'menu')

  more('pDone').click()
  assert.equal(menu().hidden, false)
  assert.equal(menu().getAttribute('data-session-id'), 'pDone')
  assert.deepEqual([...menu().querySelectorAll('[data-dsa-row-menu-item]')].map((item) => text(item)), ['暂留到进行中', '归档会话'])
  assert.equal(document.activeElement, menu().querySelector('[data-dsa-row-menu-item="pin"]'))
  menu().querySelector('[data-dsa-row-menu-item="pin"]').click()
  assert.equal(menu().hidden, true)
  assert.deepEqual(JSON.parse(env.win.localStorage.getItem('dsh-sidebar-active:retained.v1')), ['pIdle', 'pDone'])
  assert.deepEqual(rowIds(), ['pDone', 'pIdle', 'pRun'])
  assert.equal(row('pDone').querySelector('[data-dsa-pin]').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(env.opened, [])

  more('pDone').click()
  assert.deepEqual([...menu().querySelectorAll('[data-dsa-row-menu-item]')].map((item) => text(item)), ['取消暂留', '归档会话'])
  menu().querySelector('[data-dsa-row-menu-item="archive"]').click()
  await sleep(60)
  assert.equal(menu().hidden, true)
  assert.deepEqual(env.archiveCalls, [{ id: 'pDone', options: {} }])
  assert.deepEqual(env.opened, [])
  assert.deepEqual(rowIds(), ['pIdle', 'pRun'])
  env.dispose()
})

test('DOM: remounting a hot-reloaded bundle disposes its predecessor and sweeps legacy duplicate groups', async () => {
  const env = makeEnv()
  const { document } = env.win
  // A group left behind by an older build that did not register its disposer.
  const legacy = document.createElement('div')
  legacy.setAttribute('data-dsa-group', '')
  legacy.setAttribute('data-dsa-legacy', 'true')
  const legacyHead = document.createElement('button')
  legacyHead.setAttribute('data-dsa-head', '')
  legacyHead.textContent = '进行中'
  legacy.appendChild(legacyHead)
  document.getElementById('sidebar').insertBefore(legacy, document.querySelector('[data-slot="sidebar.workspaces"]'))

  const first = loadPlugin(mainClient, env.win).factory()
  first.apply(env.ctx)
  seed(env, ['r1'], { r1: { running: true } }, { r1: { displayTitle: '单实例会话', updatedAt: 10 } })
  await sleep(40)
  assert.equal(document.querySelectorAll('[data-dsa-group]').length, 1)
  assert.equal(document.querySelectorAll('[data-dsa-style]').length, 1)
  assert.equal(legacy.isConnected, false, 'legacy duplicate group is removed')
  assert.equal(legacy.getAttribute('data-dsa-stale'), '', 'legacy duplicate is marked hidden if an old timer reinserts it')
  const firstCleanup = env.cleanups[0]
  assert.equal(typeof firstCleanup, 'function')

  // DSH HMR runs the rebuilt module again without invoking the previous fiber cleanup first.
  const second = loadPlugin(mainClient, env.win).factory()
  second.apply(env.ctx)
  await sleep(40)
  assert.equal(document.querySelectorAll('[data-dsa-group]').length, 1, 'only the newest instance stays mounted')
  assert.equal(document.querySelectorAll('[data-dsa-head]').length, 1, 'the visible group has exactly one header')
  assert.equal(document.querySelectorAll('[data-dsa-style]').length, 1)
  assert.equal(document.querySelectorAll('[data-dsa-row]').length, 1)
  assert.equal(text(document.querySelector('[data-dsa-count]')), '1')

  // The host later tears down the first fiber: its already-disposed cleanup must not touch the new group.
  firstCleanup()
  env.status.set(new Map([['r1', { running: true }]]))
  await sleep(40)
  assert.equal(document.querySelectorAll('[data-dsa-group]').length, 1)
  assert.equal(document.querySelectorAll('[data-dsa-row]').length, 1)
  assert.equal(env.win.__dshSidebarActiveInstance__ !== undefined, true)
  env.dispose()
  assert.equal(document.querySelectorAll('[data-dsa-group]').length, 0)
  assert.equal(env.win.__dshSidebarActiveInstance__, undefined)
})
