import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { compile } from 'tailwindcss'
import { Window } from 'happy-dom'
import { Activity, Fragment, act, createElement, createRef, useState } from 'react'

const dom = new Window({
  url: 'http://localhost',
  settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true },
})
for (const key of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLButtonElement',
  'HTMLFormElement',
  'Element',
  'Node',
  'NodeFilter',
  'DocumentFragment',
  'MutationObserver',
  'ResizeObserver',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'PointerEvent',
  'FocusEvent',
  'CustomEvent',
  'DOMRect',
  'ShadowRoot',
]) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom : dom[key] })
}
globalThis.getComputedStyle = dom.getComputedStyle.bind(dom)
globalThis.requestAnimationFrame = dom.requestAnimationFrame.bind(dom)
globalThis.cancelAnimationFrame = dom.cancelAnimationFrame.bind(dom)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const require = createRequire(import.meta.url)
const { createRoot } = require('react-dom/client')
const { Dialog: DialogPrimitive } = require('@base-ui/react/dialog')
const result = await build({
  stdin: {
    contents: [
      ...[
        'ma-form',
        'ma-search',
        'ma-table',
        'ma-pro-table',
        'ma-dialog',
        'ma-drawer',
        'ma-remote-select',
        'ma-dict-select',
        'ma-upload',
        'ma-download',
        'ma-empty',
        'ma-access',
        'ma-date-range-picker',
        'ma-icon',
        'ma-icon-picker',
        'ma-tree-select',
      ].map(name => `export * from './src/components/${name}'`),
      "import { createAppRuntime } from './src/app/runtime/create-runtime'; export { RuntimeContext } from './src/provider/runtime/context'; export const testRuntime = createAppRuntime({ storage: window.localStorage }); export const useDictStore = testRuntime.dictionaries.store;",
    ].join('\n'),
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  // Node does not transform Vite's asset glob; these tests use no custom SVG assets.
  define: { 'import.meta.glob': '__testAssetGlob' },
  banner: { js: 'const __testAssetGlob = () => ({})' },
})
const compiled = { exports: {} }
new Function('module', 'exports', 'require', result.outputFiles[0].text)(compiled, compiled.exports, require)
const { MaForm, MaSearch, MaTable, MaProTable, MaDialog, MaDrawer, MaRemoteSelect, MaDictSelect, useDictStore } =
  compiled.exports

async function mount(t, component, props) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = async nextProps => {
    await act(async () =>
      root.render(
        createElement(
          compiled.exports.RuntimeContext.Provider,
          { value: compiled.exports.testRuntime },
          createElement(
            compiled.exports.MaDictionaryContext.Provider,
            {
              value: {
                subscribe: useDictStore.subscribe,
                getSnapshot: () => useDictStore.getState().dictionaries,
                subscribeLocale: compiled.exports.testRuntime.i18n.store.subscribe,
                getLocaleSnapshot: () => String(compiled.exports.testRuntime.i18n.store.getState().revision),
                translate: (key, fallback) => compiled.exports.testRuntime.i18n.store.getState().t(key, fallback),
              },
            },
            createElement(component, nextProps),
          ),
        ),
      ),
    )
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await render(props)
  return { container, render }
}

async function click(element) {
  assert.ok(element, '应找到可点击的控件')
  await act(async () => element.click())
}

function button(container, text) {
  return [...container.querySelectorAll('button')].find(
    node => node.textContent === text || node.getAttribute('aria-label') === text,
  )
}

async function enterValue(input, value) {
  assert.ok(input, '应找到输入控件')
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

after(async () => {
  await dom.happyDOM.abort()
  dom.close()
})

async function mountEmpty(t, props) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = nextProps => act(async () => root.render(createElement(compiled.exports.MaEmpty, nextProps)))
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await render(props)
  return { container, render }
}

test('迁移后的 MaAccess、MaIcon 公共入口保留权限回退与图标语义', async t => {
  const access = await mount(t, compiled.exports.MaAccess, {
    allowed: false,
    children: '允许操作',
    fallback: '只读',
  })
  assert.equal(access.container.textContent, '只读')
  await access.render({ allowed: true, children: '允许操作', fallback: '只读' })
  assert.equal(access.container.textContent, '允许操作')
  const icon = await mount(t, compiled.exports.MaIcon, { name: '', label: '空图标' })
  assert.equal(icon.container.querySelector('[role="img"]').getAttribute('aria-label'), '空图标')
  await icon.render({ name: '' })
  assert.equal(icon.container.firstElementChild.getAttribute('aria-hidden'), 'true')
})

test('迁移后的 MaDateRangePicker 公共入口保留格式化展示、清除与只读行为', async t => {
  const changes = []
  const props = {
    value: ['2026-09-01', '2026-09-28'],
    valueFormat: 'yyyy-MM-dd',
    displayFormat: 'yyyy-MM-dd',
    onChange: value => changes.push(value),
  }
  const view = await mount(t, compiled.exports.MaDateRangePicker, props)
  assert.ok(view.container.textContent.includes('2026-09-01 — 2026-09-28'))
  await click(button(view.container, '清除时间范围'))
  assert.deepEqual(changes, [undefined])
  await view.render({ ...props, readOnly: true })
  assert.equal(button(view.container, '清除时间范围'), undefined)
})

for (const { name, days, props = {}, expected, staysOpen = false } of [
  {
    name: '连续点击同一天选择全天范围',
    days: [16, 16],
    expected: ['2026-09-16 00:00:00', '2026-09-16 23:59:59'],
  },
  {
    name: '顺序点击选择跨日范围',
    days: [16, 18],
    expected: ['2026-09-16 00:00:00', '2026-09-18 23:59:59'],
  },
  {
    name: '反向点击选择跨日范围',
    days: [18, 16],
    expected: ['2026-09-16 00:00:00', '2026-09-18 23:59:59'],
  },
  {
    name: '已有范围时重新选择单日',
    days: [16, 16],
    props: { value: ['2026-09-01 00:00:00', '2026-09-05 23:59:59'] },
    expected: ['2026-09-16 00:00:00', '2026-09-16 23:59:59'],
  },
  {
    name: 'Date 格式返回同一天的起止时间',
    days: [16, 16],
    props: { valueFormat: 'date' },
    expected: [new Date(2026, 8, 16), new Date(2026, 8, 16, 23, 59, 59, 999)],
  },
  {
    name: '保留显式配置的最小日期间隔',
    days: [16, 16],
    props: { calendarProps: { min: 1 } },
    expected: undefined,
    staysOpen: true,
  },
]) {
  test(`MaDateRangePicker ${name}`, async t => {
    const changes = []
    const pickerProps = {
      value: undefined,
      onChange: value => changes.push(value),
      ...props,
      calendarProps: { defaultMonth: new Date(2026, 8, 1), ...props.calendarProps },
    }
    const view = await mount(t, compiled.exports.MaDateRangePicker, pickerProps)
    const trigger = button(view.container, '请选择时间范围')
    const selectDay = day =>
      click(document.querySelector(`button[data-day="${new Date(2026, 8, day).toLocaleDateString('zh-CN')}"]`))

    await click(trigger)
    await selectDay(days[0])
    assert.equal(changes.length, 1)
    assert.ok(changes[0]?.[0])
    assert.equal(changes[0]?.[1], undefined)
    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    await view.render({ ...pickerProps, value: changes[0] })

    await selectDay(days[1])
    assert.equal(changes.length, 2)
    assert.deepEqual(changes[1], expected)
    assert.equal(trigger.getAttribute('aria-expanded'), String(staysOpen))
  })
}

test('MaEmpty 无 Provider 默认展示搜索插画，透传 ref 并关联独立标题和说明', async t => {
  const ref = createRef()
  const { container } = await mountEmpty(t, { ref, id: 'empty-files', description: '请先上传文件' })
  const status = container.querySelector('[role="status"]')
  const title = container.querySelector('[data-slot="empty-title"]')
  const description = container.querySelector('[data-slot="empty-description"]')
  assert.equal(ref.current, status)
  assert.equal(status.id, 'empty-files')
  assert.equal(status.dataset.type, 'search')
  assert.equal(status.dataset.size, 'default')
  assert.ok(container.querySelector('[data-slot="ma-empty-search-illustration"]'))
  assert.equal(container.querySelector('[data-slot="empty-icon"]').getAttribute('aria-hidden'), 'true')
  assert.equal(title.textContent, '暂无数据')
  assert.equal(status.getAttribute('aria-labelledby'), title.id)
  assert.equal(status.getAttribute('aria-describedby'), description.id)
  assert.equal(description.textContent, '请先上传文件')
  assert.equal(container.querySelector('[data-slot="empty-content"]'), null)

  const other = await mountEmpty(t, {})
  const otherTitle = other.container.querySelector('[data-slot="empty-title"]')
  assert.notEqual(title.id, otherTitle.id)
  assert.equal(other.container.querySelector('[role="status"]').hasAttribute('aria-describedby'), false)
})

test('MaEmpty 切换类型或自定义插画，隐藏空插槽但保留数字零', async t => {
  const { container, render } = await mountEmpty(t, { type: 'simple', size: 'sm' })
  assert.equal(container.querySelector('[data-slot="ma-empty-search-illustration"]'), null)
  assert.ok(container.querySelector('svg'))
  assert.equal(container.querySelector('[data-slot="empty-icon"]').dataset.variant, 'icon')
  assert.equal(container.querySelector('[role="status"]').dataset.size, 'sm')

  await render({ type: 'simple', image: createElement('span', null, '自定义插画') })
  assert.equal(container.querySelector('svg'), null)
  assert.equal(container.querySelector('[data-slot="empty-icon"]').textContent, '自定义插画')
  assert.equal(container.querySelector('[data-slot="empty-icon"]').dataset.variant, 'default')

  for (const empty of [null, false, true, '']) {
    await render({ image: empty, title: empty, description: empty, actions: empty, children: empty })
    assert.equal(container.querySelector('[data-slot="empty-header"]'), null)
    assert.equal(container.querySelector('[data-slot="empty-content"]'), null)
    assert.equal(container.querySelector('[role="status"]').hasAttribute('aria-labelledby'), false)
    assert.equal(container.querySelector('[role="status"]').hasAttribute('aria-describedby'), false)
  }
  await render({ image: null, title: 0, description: 0, actions: 0, children: 0 })
  assert.equal(container.querySelector('[data-slot="empty-icon"]'), null)
  assert.equal(container.querySelector('[data-slot="empty-title"]').textContent, '0')
  assert.equal(container.querySelector('[data-slot="empty-description"]').textContent, '0')
  assert.equal(container.querySelector('[data-slot="empty-content"]').textContent, '00')
})

test('MaEmpty 操作和补充内容保留交互，根容器与各插槽样式可覆盖', async t => {
  let clicks = 0
  const { container } = await mountEmpty(t, {
    title: createElement('strong', null, '未找到结果'),
    description: '调整筛选后重试',
    actions: createElement('button', { type: 'button', onClick: () => clicks++ }, '重试'),
    children: createElement('a', { href: '/help' }, '查看帮助'),
    className: 'p-0 test-root',
    classNames: {
      header: 'test-header',
      image: 'test-image',
      title: 'test-title',
      description: 'test-description',
      content: 'test-content',
      actions: 'test-actions',
    },
    'data-testid': 'empty-results',
  })
  assert.equal(container.querySelector('[role="status"]').getAttribute('data-testid'), 'empty-results')
  assert.equal(container.querySelector('.test-title strong').textContent, '未找到结果')
  for (const slot of ['root', 'header', 'image', 'title', 'description', 'content', 'actions']) {
    assert.ok(container.querySelector(`.test-${slot}`))
  }
  assert.ok(container.querySelector('.test-root').classList.contains('p-0'))
  assert.equal(container.querySelector('.test-root').classList.contains('py-12'), false)
  assert.equal(container.querySelector('.test-content').firstElementChild.classList.contains('test-actions'), true)
  assert.equal(container.querySelector('.test-content').lastElementChild.getAttribute('href'), '/help')
  await click(button(container, '重试'))
  assert.equal(clicks, 1)
})

test('MaEmpty 尊重显式 ARIA 命名和角色，更新文案时不遗留无效关联', async t => {
  const { container, render } = await mountEmpty(t, { 'aria-label': '搜索结果为空', role: 'region' })
  const region = container.querySelector('[role="region"]')
  assert.equal(region.getAttribute('aria-label'), '搜索结果为空')
  assert.equal(region.hasAttribute('aria-labelledby'), false)

  await render({ 'aria-labelledby': 'external-title', 'aria-describedby': 'external-description' })
  const status = container.querySelector('[role="status"]')
  assert.equal(status.getAttribute('aria-labelledby'), 'external-title')
  assert.equal(status.getAttribute('aria-describedby'), 'external-description')

  await render({ title: null, description: '只有说明' })
  assert.equal(status.hasAttribute('aria-labelledby'), false)
  assert.equal(status.getAttribute('aria-describedby'), container.querySelector('[data-slot="empty-description"]').id)
  await render({ title: null })
  assert.equal(status.hasAttribute('aria-describedby'), false)
})

function captureDownloads(t) {
  const links = []
  const blobs = []
  const revoked = []
  const releases = []
  t.mock.method(dom.HTMLAnchorElement.prototype, 'click', function () {
    links.push({ url: this.href, filename: this.download, connected: this.isConnected })
  })
  t.mock.method(URL, 'createObjectURL', blob => {
    blobs.push(blob)
    return `blob:http://localhost/download-${blobs.length}`
  })
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  const schedule = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    if (delay === 60_000) {
      releases.push(callback)
      return 0
    }
    return schedule(callback, delay, ...args)
  })
  return { links, blobs, revoked, releases }
}

async function mountDownload(t, props) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = async (nextProps, mode = 'visible') => {
    await act(async () =>
      root.render(createElement(Activity, { mode }, createElement(compiled.exports.MaDownload, nextProps))),
    )
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
  })
  await render(props)
  return { container, render, clear: () => act(async () => root.render(null)) }
}

test('MaDownload 无 Provider 仍可接收直链文件，保留按钮属性且不会提交表单', async t => {
  const downloads = captureDownloads(t)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    return new Response('template', { headers: { 'content-length': '8' } })
  })
  const ref = createRef()
  let successes = 0
  const view = await mountDownload(t, {
    url: '/files/%E6%A8%A1%E6%9D%BF.xlsx?signature=test',
    ref,
    variant: 'link',
    'aria-label': '下载模板',
    onSuccess: () => successes++,
  })
  assert.equal(ref.current, view.container.querySelector('button'))
  assert.equal(ref.current.type, 'button')
  assert.equal(ref.current.getAttribute('aria-label'), '下载模板')
  await click(ref.current)
  assert.deepEqual(downloads.links, [
    { url: 'blob:http://localhost/download-1', filename: '模板.xlsx', connected: true },
  ])
  assert.equal(successes, 1)
  assert.equal(document.querySelector('a[download]'), null)
  assert.equal(downloads.blobs.length, 1)
  assert.equal(await downloads.blobs[0].text(), 'template')
  assert.equal(requests[0].url, 'http://localhost/files/%E6%A8%A1%E6%9D%BF.xlsx?signature=test')
  await view.render({ url: '/next', disabled: true })
  await click(view.container.querySelector('button'))
  await view.render({ url: '/next', onClick: event => event.preventDefault() })
  await click(view.container.querySelector('button'))
  assert.equal(downloads.links.length, 1)
})

test('MaDownload Blob 和 File 文件名按优先级解析，释放自有 URL 并移除临时链接', async t => {
  const downloads = captureDownloads(t)
  const file = new File(['content'], '原始.txt')
  const view = await mountDownload(t, { blob: file })
  await click(view.container.querySelector('button'))
  await view.render({ request: async () => ({ blob: file, filename: '服务端.txt' }) })
  await click(view.container.querySelector('button'))
  await view.render({ request: async () => ({ blob: file, filename: '服务端.txt' }), filename: '../显式\n.txt' })
  await click(view.container.querySelector('button'))
  await view.render({ blob: new Blob([]) })
  await click(view.container.querySelector('button'))
  assert.deepEqual(
    downloads.links.map(link => link.filename),
    ['原始.txt', '服务端.txt', '.._显式_.txt', 'download'],
  )
  assert.equal(downloads.blobs[0], file)
  assert.equal(document.querySelector('a[download]'), null)
  assert.deepEqual(downloads.revoked, [])
  await view.clear()
  assert.deepEqual(downloads.revoked, [])
  downloads.releases.forEach(release => release())
  assert.deepEqual(
    downloads.revoked,
    downloads.links.map(link => link.url),
  )
})

test('MaDownload 异步期间阻止重复请求并显示 loading，完成后恢复按钮', async t => {
  const downloads = captureDownloads(t)
  const task = deferred()
  const states = []
  let requests = 0
  const view = await mountDownload(t, {
    request: ({ signal }) => {
      assert.equal(signal.aborted, false)
      requests++
      return task.promise
    },
    onDownloadingChange: value => states.push(value),
    children: '导出',
    loadingText: '生成文件…',
  })
  const trigger = view.container.querySelector('button')
  await act(async () => {
    trigger.click()
    trigger.click()
  })
  assert.equal(requests, 1)
  assert.equal(trigger.disabled, true)
  assert.equal(trigger.getAttribute('aria-busy'), 'true')
  assert.match(trigger.textContent, /生成文件/)
  await act(async () => task.resolve(new Blob(['report'])))
  assert.equal(downloads.links.length, 1)
  assert.equal(trigger.disabled, false)
  assert.equal(trigger.textContent, '导出')
  assert.equal(trigger.getAttribute('aria-busy'), 'false')
  assert.deepEqual(states, [true, false])
})

test('MaDownload 请求失败显示关联错误，重试清理错误并使用新来源', async t => {
  const downloads = captureDownloads(t)
  t.mock.method(globalThis, 'fetch', async () => new Response('retry'))
  const errors = []
  let successes = 0
  const view = await mountDownload(t, {
    request: async () => {
      throw new Error('无下载权限')
    },
    'aria-describedby': 'download-help',
    onError: error => errors.push(error),
    onSuccess: () => successes++,
  })
  await click(view.container.querySelector('button'))
  const alert = view.container.querySelector('[role="alert"]')
  assert.equal(alert.textContent, '无下载权限')
  assert.equal(view.container.querySelector('button').getAttribute('aria-describedby'), `download-help ${alert.id}`)
  assert.equal(errors[0].message, '无下载权限')
  assert.equal(successes, 0)
  await view.render({ url: '/retry.txt', onSuccess: () => successes++ })
  await click(view.container.querySelector('button'))
  assert.equal(view.container.querySelector('[role="alert"]'), null)
  assert.equal(downloads.links[0].filename, 'retry.txt')
  assert.equal(successes, 1)
})

test('MaDownload 拒绝危险协议和非 Blob 请求结果，允许有效直链重试', async t => {
  const downloads = captureDownloads(t)
  t.mock.method(globalThis, 'fetch', async () => new Response('external'))
  const view = await mountDownload(t, { url: 'javascript:alert(1)' })
  for (const props of [
    { url: 'javascript:alert(1)' },
    { url: 'data:text/html,test' },
    { url: ' ' },
    { request: async () => ({ code: 200 }) },
  ]) {
    await view.render(props)
    await click(view.container.querySelector('button'))
    assert.ok(view.container.querySelector('[role="alert"]'))
  }
  assert.equal(downloads.links.length, 0)
  assert.equal(downloads.blobs.length, 0)
  await view.render({ url: 'blob:http://localhost/external', filename: '外部.txt' })
  await click(view.container.querySelector('button'))
  assert.equal(downloads.links[0].filename, '外部.txt')
  assert.equal(downloads.releases.length, 1)
  assert.equal(downloads.links[0].url, 'blob:http://localhost/download-1')
})

test('MaDownload 卸载取消请求，忽略不遵守取消信号的晚到响应', async t => {
  const downloads = captureDownloads(t)
  const task = deferred()
  const states = []
  let signal
  let callbacks = 0
  const view = await mountDownload(t, {
    request: options => {
      signal = options.signal
      return task.promise
    },
    onDownloadingChange: value => states.push(value),
    onError: () => callbacks++,
    onSuccess: () => callbacks++,
  })
  await click(view.container.querySelector('button'))
  await view.clear()
  assert.equal(signal.aborted, true)
  await act(async () => task.resolve(new Blob(['late'])))
  assert.equal(downloads.links.length, 0)
  assert.equal(callbacks, 0)
  assert.deepEqual(states, [true, false])
})

test('MaDownload Activity 隐藏取消旧请求，恢复后可下载且不受旧请求结束影响', async t => {
  const downloads = captureDownloads(t)
  const oldTask = deferred()
  const newTask = deferred()
  const states = []
  const calls = []
  const props = {
    request: ({ signal }) => {
      calls.push(signal)
      return calls.length === 1 ? oldTask.promise : newTask.promise
    },
    onDownloadingChange: value => states.push(value),
  }
  const view = await mountDownload(t, props)
  await click(view.container.querySelector('button'))
  await view.render(props, 'hidden')
  assert.equal(calls[0].aborted, true)
  await view.render(props)
  assert.equal(view.container.querySelector('button').disabled, false)
  await click(view.container.querySelector('button'))
  await act(async () => oldTask.reject(new Error('late error')))
  assert.equal(view.container.querySelector('button').disabled, true)
  assert.equal(view.container.querySelector('[role="alert"]'), null)
  await act(async () => newTask.resolve(new Blob(['current'])))
  assert.equal(downloads.links.length, 1)
  assert.deepEqual(states, [true, false, true, false])
})

test('MaDownload 触发浏览器下载失败时立即释放资源并报告失败', async t => {
  const downloads = captureDownloads(t)
  t.mock.method(dom.HTMLAnchorElement.prototype, 'click', () => {
    throw new Error('download blocked')
  })
  const view = await mountDownload(t, { blob: new Blob(['content']) })
  await click(view.container.querySelector('button'))
  assert.equal(view.container.querySelector('[role="alert"]').textContent, 'download blocked')
  assert.deepEqual(downloads.revoked, ['blob:http://localhost/download-1'])
  assert.equal(downloads.releases.length, 0)
  assert.equal(document.querySelector('a[download]'), null)
})

test('MaForm 渲染字段 Label，并保留控件无障碍名称和配置同步', async t => {
  const ref = createRef()
  const originalItems = [{ label: '原字段', prop: 'first' }]
  const view = await mount(t, MaForm, { ref, items: originalItems })
  assert.equal(view.container.querySelector('[data-slot="field-label"]').textContent, '原字段')
  assert.equal(view.container.querySelector('input').getAttribute('aria-label'), '原字段')
  await act(async () => ref.current.setItems([{ label: '命令式字段', prop: 'local' }]))
  assert.equal(view.container.querySelector('[data-slot="field-label"]').textContent, '命令式字段')
  assert.equal(view.container.querySelector('input').getAttribute('aria-label'), '命令式字段')
  await view.render({ ref, items: [{ label: '新字段', prop: 'second' }], options: { disabled: true } })
  assert.equal(view.container.querySelector('[data-slot="field-label"]').textContent, '新字段')
  assert.equal(view.container.querySelector('input').getAttribute('aria-label'), '新字段')
  assert.equal(view.container.querySelector('input').disabled, true)
  await view.render({ ref, items: originalItems })
  assert.equal(view.container.querySelector('[data-slot="field-label"]').textContent, '原字段')
  assert.equal(view.container.querySelector('input').getAttribute('aria-label'), '原字段')
})

test('MaForm 未传配置时 ref 修改可跨内部渲染保留', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, { ref })
  await act(async () => ref.current.setItems([{ label: '添加字段', prop: 'name' }]))
  await act(async () => ref.current.setValues({ name: '新值' }))
  assert.equal(view.container.querySelector('input').value, '新值')
})

test('MaForm 更新数组成员保留数组及未修改成员', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { lines: [{ name: 'before' }, { name: 'keep' }] },
    items: [{ prop: 'lines.0.name', render: 'Input' }],
  })
  await enterValue(view.container.querySelector('input'), 'after')
  assert.deepEqual(ref.current.getValues().lines, [{ name: 'after' }, { name: 'keep' }])
})

test('MaForm 丢弃旧值的异步校验结果', async t => {
  const ref = createRef()
  let release, previous
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { name: 'old' },
    items: [
      {
        prop: 'name',
        itemProps: {
          rules: {
            validator: value =>
              value === 'old'
                ? new Promise(resolve => {
                    release = resolve
                  })
                : undefined,
          },
        },
      },
    ],
  })
  await act(async () => {
    previous = ref.current.validateField('name')
  })
  await act(async () => ref.current.setValues({ name: 'new' }))
  await act(async () => assert.equal(await ref.current.validateField('name'), true))
  await act(async () => {
    release('旧值错误')
    await previous
  })
  assert.equal(view.container.textContent.includes('旧值错误'), false)
})

test('MaForm 在校验和提交阶段均阻止重复提交，失败后允许重试', async t => {
  let submitted = 0,
    release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const view = await mount(t, MaForm, {
    items: [{ prop: 'name' }],
    onSubmit: async () => {
      submitted++
      await gate
    },
  })
  const submit = () =>
    view.container.querySelector('form').dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
  await act(async () => {
    submit()
    submit()
  })
  assert.equal(submitted, 1)
  assert.equal(view.container.querySelector('form').getAttribute('aria-busy'), 'true')
  await act(async () => release())
  await view.render({
    items: [],
    onSubmit: async () => {
      throw new Error('保存失败')
    },
  })
  await act(async () => submit())
  assert.match(view.container.querySelector('[role="alert"]').textContent, /保存失败/)
  await view.render({
    items: [],
    onSubmit: () => {
      submitted++
    },
  })
  await act(async () => submit())
  assert.equal(submitted, 2)
})

test('MaForm 新的 loading 配置不被之前的命令式 false 锁死', async t => {
  const ref = createRef()
  const items = [{ prop: 'name' }]
  const view = await mount(t, MaForm, { ref, items, options: { loading: false } })
  await act(async () => ref.current.setLoadingState(false))
  await view.render({ ref, items, options: { loading: true } })
  assert.equal(view.container.querySelector('input').disabled, true)
})

test('MaForm Select 使用 Root 多选 API，保留选项值类型和事件详情', async t => {
  const ref = createRef()
  const events = []
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { tags: [] },
    items: [
      {
        prop: 'tags',
        label: '标签',
        render: 'Select',
        renderProps: {
          multiple: true,
          options: [
            { label: '第一项', value: 1 },
            { label: '第二项', value: 2 },
          ],
          onValueChange: (value, details) => events.push([value, typeof details.cancel]),
          triggerProps: { 'data-select-trigger': 'true' },
          popupProps: { 'data-select-popup': 'true' },
        },
      },
    ],
  })
  await click(view.container.querySelector('[data-select-trigger]'))
  assert.ok(document.querySelector('[data-select-popup]'))
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent.includes('第一项')))
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent.includes('第二项')))
  assert.deepEqual(ref.current.getValues().tags, [1, 2])
  assert.deepEqual(
    events.map(event => event[1]),
    ['function', 'function'],
  )
  assert.match(view.container.querySelector('[data-select-trigger]').textContent, /第一项/)
  assert.match(view.container.querySelector('[data-select-trigger]').textContent, /第二项/)
})

test('MaForm Select 和 Switch 的 cancel 阻止模型写入，全局 disabled 无法被局部 false 覆盖', async t => {
  const ref = createRef()
  const items = [
    {
      prop: 'status',
      render: 'Select',
      renderProps: { options: [{ label: '启用', value: true }], onValueChange: (_value, details) => details.cancel() },
    },
    {
      prop: 'active',
      render: 'Switch',
      renderProps: { disabled: false, onCheckedChange: (_value, details) => details.cancel() },
    },
  ]
  const view = await mount(t, MaForm, { ref, defaultValue: { active: false }, items })
  await click(view.container.querySelector('[role="switch"]'))
  assert.equal(ref.current.getValues().active, false)
  await click(view.container.querySelector('[role="combobox"]'))
  await click(document.querySelector('[role="option"]'))
  assert.equal(ref.current.getValues().status, undefined)
  await view.render({ ref, items, options: { disabled: true } })
  assert.equal(view.container.querySelector('[role="switch"]').getAttribute('aria-disabled'), 'true')
})

test('MaForm Switch、Radio 和 Checkbox 不显示清除按钮，仍可正常切换业务值', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { active: false, status: 0, checked: false },
    items: [
      { prop: 'active', label: '开关', render: 'Switch', renderProps: { clearable: true } },
      { prop: 'checked', label: '复选框', render: 'Checkbox', renderProps: { clearable: true } },
      {
        prop: 'status',
        label: '状态',
        render: 'Radio',
        renderProps: {
          clearable: true,
          options: [
            { label: '关', value: 0 },
            { label: '开', value: 1 },
          ],
        },
      },
    ],
  })
  assert.ok(view.container.querySelector('[data-slot="switch-thumb"]'))
  assert.equal(view.container.querySelector('[aria-label="清除"]'), null)
  await click(view.container.querySelector('[role="switch"]'))
  await click(view.container.querySelector('[role="checkbox"]'))
  await click(view.container.querySelectorAll('[role="radio"]')[1])
  assert.deepEqual(ref.current.getValues(), { active: true, status: 1, checked: true })
  assert.equal(view.container.querySelector('[aria-label="清除"]'), null)
  await click(view.container.querySelector('[role="switch"]'))
  await click(view.container.querySelector('[role="checkbox"]'))
  await click(view.container.querySelectorAll('[role="radio"]')[0])
  assert.deepEqual(ref.current.getValues(), { active: false, status: 0, checked: false })
  assert.equal(view.container.querySelector('[aria-label="清除"]'), null)
})

test('MaForm InputNumber 不显示清除按钮，步进、范围、事件和手动清空按数值契约处理', async t => {
  const ref = createRef()
  const events = []
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { count: 2 },
    items: [
      {
        prop: 'count',
        render: 'InputNumber',
        renderProps: {
          min: 0,
          max: 4,
          step: 2,
          controls: true,
          clearable: true,
          onValueChange: (value, details) => events.push([value, details.reason]),
        },
      },
    ],
  })
  assert.ok(view.container.querySelector('[data-slot="number-field"]'))
  assert.equal(view.container.querySelector('[aria-label="清除"]'), null)
  await click(button(view.container, '增加'))
  assert.equal(ref.current.getValues().count, 4)
  await click(button(view.container, '增加'))
  assert.equal(ref.current.getValues().count, 4)
  await enterValue(view.container.querySelector('[data-slot="number-field-input"]'), '')
  assert.equal(ref.current.getValues().count, undefined)
  assert.ok(events.some(event => event[1] === 'increment-press'))
})

test('MaForm 内置控件清除时保留 InputNumber、Switch、Radio 和 Checkbox 的值', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: {
      name: '名称',
      description: '描述',
      count: 2,
      status: 'ready',
      active: true,
      enabled: true,
      mode: 'a',
      date: '2026-09-13',
      time: '09:30',
    },
    items: [
      { prop: 'name', render: 'Input' },
      { prop: 'description', render: 'Textarea' },
      { prop: 'count', render: 'InputNumber' },
      { prop: 'status', render: 'Select', renderProps: { options: [{ label: '就绪', value: 'ready' }] } },
      { prop: 'active', render: 'Checkbox' },
      { prop: 'enabled', render: 'Switch' },
      { prop: 'mode', render: 'Radio', renderProps: { options: [{ label: 'A', value: 'a' }] } },
      { prop: 'date', render: 'DatePicker' },
      { prop: 'time', render: 'TimePicker' },
    ],
  })
  const clearButtons = [...view.container.querySelectorAll('[aria-label="清除"]')]
  assert.equal(view.container.querySelector('[data-slot="number-field"] [aria-label="清除"]'), null)
  assert.equal(clearButtons.length, 5)
  for (const clearButton of clearButtons) await click(clearButton)
  assert.deepEqual(ref.current.getValues(), {
    name: '',
    description: '',
    count: 2,
    status: null,
    active: true,
    enabled: true,
    mode: 'a',
    date: undefined,
    time: undefined,
  })
})

test('MaForm 日期清除遵守只读和禁用状态，并使用触发器外的普通按钮', async t => {
  const ref = createRef()
  const defaultValue = { date: '2026-09-27' }
  const props = renderProps => ({ ref, defaultValue, items: [{ prop: 'date', render: 'DatePicker', renderProps }] })
  const view = await mount(t, MaForm, props({ readOnly: true }))
  for (const state of [
    { renderProps: { readOnly: true } },
    { renderProps: { disabled: true } },
    { renderProps: { triggerProps: { disabled: true } } },
    { renderProps: { clearable: false } },
    { renderProps: {}, options: { disabled: true } },
  ]) {
    await view.render({ ...props(state.renderProps), options: state.options ?? {} })
    assert.equal(view.container.querySelector('[aria-label="清除"]'), null)
    assert.deepEqual(ref.current.getValues(), defaultValue)
  }
  const changes = []
  await view.render(props({ onValueChange: value => changes.push(value) }))
  const clear = view.container.querySelector('[aria-label="清除"]')
  assert.equal(clear.tagName, 'BUTTON')
  assert.equal(clear.type, 'button')
  assert.equal(clear.parentElement.closest('button'), null)
  await click(clear)
  assert.equal(ref.current.getValues().date, undefined)
  assert.deepEqual(changes, [undefined])
})

test('MaForm DatePicker 使用 Calendar，TimePicker 使用分段 Select，值仍可序列化', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { date: '2026-09-13', time: '09:30' },
    items: [
      {
        prop: 'date',
        label: '日期',
        render: 'DatePicker',
        renderProps: { calendarProps: { defaultMonth: new Date(2026, 8, 1) } },
      },
      { prop: 'time', label: '时间', render: 'TimePicker', renderProps: { minuteStep: 15 } },
    ],
  })
  assert.equal(view.container.querySelector('input[type="date"], input[type="time"]'), null)
  await click(button(view.container, '请选择日期'))
  const day = [...document.querySelectorAll('button[data-day]')].find(node => node.textContent === '14')
  await click(day)
  assert.equal(ref.current.getValues().date, '2026-09-14')
  await click(view.container.querySelector('[aria-label="分"]'))
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === '45'))
  assert.equal(ref.current.getValues().time, '09:45')
})

test('MaForm 不将下拉或弹层控件的标签点击转发为控件点击', async t => {
  const view = await mount(t, MaForm, {
    items: [
      { prop: 'name', label: '名称', render: 'Input' },
      {
        prop: 'status',
        label: '状态',
        render: 'Select',
        renderProps: { options: [{ label: '启用', value: 'enabled' }] },
      },
    ],
  })
  const input = view.container.querySelector('input[aria-label="名称"]')
  const select = view.container.querySelector('[data-slot="select-trigger"]')
  const selectLabel = [...view.container.querySelectorAll('label')].find(node => node.textContent.trim() === '状态')
  assert.equal(view.container.querySelector('label').htmlFor, input.id)
  assert.equal(selectLabel.getAttribute('for'), null)
  assert.equal(select.getAttribute('aria-expanded'), 'false')
  await click(selectLabel)
  assert.equal(select.getAttribute('aria-expanded'), 'false')
  await click(select)
  assert.equal(select.getAttribute('aria-expanded'), 'true')
})

test('MaForm 必选多选值为空数组时校验不通过', async t => {
  const ref = createRef()
  await mount(t, MaForm, {
    ref,
    defaultValue: { tags: [] },
    items: [
      { prop: 'tags', render: 'Select', renderProps: { multiple: true }, itemProps: { rules: { required: true } } },
    ],
  })
  let validation
  await act(async () => {
    validation = await ref.current.validate()
  })
  assert.equal(validation.valid, false)
  assert.deepEqual(Object.keys(validation.errors), ['tags'])
})

test('MaForm 日期 min/max 兼容旧配置并与 Calendar 禁用规则合并', async t => {
  const view = await mount(t, MaForm, {
    items: [
      {
        prop: 'date',
        render: 'DatePicker',
        renderProps: {
          min: '2026-09-10',
          max: '2026-09-20',
          calendarProps: { defaultMonth: new Date(2026, 8, 1), disabled: new Date(2026, 8, 15) },
        },
      },
    ],
  })
  await click(button(view.container, '请选择日期'))
  const days = [...document.querySelectorAll('button[data-day]')]
  for (const value of ['9', '15', '21']) assert.equal(days.find(day => day.textContent === value).disabled, true)
  assert.equal(days.find(day => day.textContent === '14').disabled, false)
})

test('MaSearch 展开时字段可见，动态字段与表单配置同步到底层', async t => {
  const ref = createRef()
  const items = Array.from({ length: 3 }, (_, index) => ({ label: `字段${index}`, prop: `field${index}` }))
  const options = { fold: true, foldRows: 1, cols: { xs: 1, sm: 1, md: 1, lg: 1, xl: 1 } }
  const view = await mount(t, MaSearch, { ref, items, options })
  assert.equal(view.container.querySelectorAll('[data-slot="field"].hidden').length, 2)
  await click(button(view.container, '展开'))
  assert.equal(view.container.querySelectorAll('[data-slot="field"].hidden').length, 0)
  assert.equal(ref.current.getFold(), false)
  await view.render({
    ref,
    items: [{ prop: 'replacement', label: '替换字段' }],
    options,
    formOptions: { disabled: true },
  })
  assert.equal(view.container.querySelectorAll('input').length, 1)
  assert.equal(view.container.querySelector('input').disabled, true)
})

test('MaSearch 将字段标签作为默认 placeholder，不渲染输入框前缀', async t => {
  const view = await mount(t, MaSearch, {
    items: [{ label: '昵称', prop: 'nickname', render: 'Input' }],
    options: { labelPlacement: 'inside' },
  })
  const input = view.container.querySelector('input')
  assert.equal(input.getAttribute('placeholder'), '昵称')
  assert.equal(input.getAttribute('aria-label'), '昵称')
  assert.equal(view.container.querySelector('[data-slot="input-group-addon"]'), null)
  assert.doesNotMatch(view.container.textContent, /昵称/)
})

test('MaSearch 保留业务显式 placeholder', async t => {
  const view = await mount(t, MaSearch, {
    items: [{ label: '昵称', prop: 'nickname', render: 'Input', renderProps: { placeholder: '搜索昵称' } }],
  })
  assert.equal(view.container.querySelector('input').getAttribute('placeholder'), '搜索昵称')
})

test('MaTable 隐藏分页器或未配置分页时展示全部本地数据，显式分页按页切分', async t => {
  const rows = Array.from({ length: 25 }, (_, index) => ({ id: index + 1 }))
  const props = { columns: [{ prop: 'id', label: '编号' }], data: rows }
  const view = await mount(t, MaTable, { ...props, options: { showPagination: false } })
  assert.equal(view.container.querySelectorAll('tbody tr[data-row-id]').length, 25)
  await view.render(props)
  assert.equal(view.container.querySelectorAll('tbody tr[data-row-id]').length, 25)
  await view.render({ ...props, options: { pagination: { pageSize: 10 } } })
  assert.equal(view.container.querySelectorAll('tbody tr[data-row-id]').length, 10)
})

test('MaTable 首页和末页跳转本地数据并在边界禁用，不重复触发分页回调', async t => {
  const changes = []
  const pages = []
  const view = await mount(t, MaTable, {
    columns: [{ prop: 'id', label: '编号' }],
    data: Array.from({ length: 95 }, (_, index) => ({ id: index + 1 })),
    options: {
      pagination: {
        pageSize: 10,
        onCurrentChange: page => pages.push(page),
        onChange: (...args) => changes.push(args),
      },
    },
  })
  const first = () => button(view.container, '首页')
  const last = () => button(view.container, '末页')
  assert.ok(first().querySelector('svg[aria-hidden="true"]'))
  assert.ok(last().querySelector('svg[aria-hidden="true"]'))
  assert.equal(first().disabled, true)
  assert.equal(last().disabled, false)
  await click(first())
  assert.deepEqual(changes, [])
  await click(last())
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '91')
  assert.equal(view.container.querySelectorAll('tbody tr[data-row-id]').length, 5)
  assert.equal(first().disabled, false)
  assert.equal(last().disabled, true)
  await click(last())
  await click(first())
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '1')
  assert.deepEqual(pages, [10, 1])
  assert.deepEqual(changes, [
    [10, 10],
    [1, 10],
  ])
})

test('MaTable 首末页导航遵守禁用和加载状态，单页或空数据时隐藏', async t => {
  const changes = []
  const props = { columns: [{ prop: 'id', label: '编号' }], data: [{ id: 21 }] }
  const pagination = { total: 95, currentPage: 3, pageSize: 10, onChange: (...args) => changes.push(args) }
  const view = await mount(t, MaTable, { ...props, options: { pagination: { ...pagination, disabled: true } } })
  const gridPagination = () => view.container.querySelector('[data-slot="data-grid-pagination"]')
  for (const control of gridPagination().querySelectorAll('button')) assert.equal(control.disabled, true)
  await click(button(view.container, '首页'))
  await click(button(view.container, '末页'))
  assert.deepEqual(changes, [])
  for (const options of [
    { pagination, loading: true },
    { pagination: { ...pagination, total: 10 } },
    { pagination: { ...pagination, total: 0 } },
  ]) {
    await view.render({ ...props, options })
    assert.equal(button(view.container, '首页'), undefined)
    assert.equal(button(view.container, '末页'), undefined)
  }
  await view.render({
    ...props,
    options: {
      pagination: { ...pagination, pageSize: 20 },
      dataGridProps: { i18n: { labels: { firstPage: 'First', lastPage: 'Last' } } },
    },
  })
  assert.ok(button(view.container, 'First'))
  await click(button(view.container, 'Last'))
  assert.deepEqual(changes, [[5, 20]])
})

test('MaTable 指定页支持回车和按钮跳转，并保持分页回调与本地数据一致', async t => {
  const changes = []
  const pages = []
  const view = await mount(t, MaTable, {
    columns: [{ prop: 'id', label: '编号' }],
    data: Array.from({ length: 95 }, (_, index) => ({ id: index + 1 })),
    options: {
      pagination: {
        pageSize: 10,
        onCurrentChange: page => pages.push(page),
        onChange: (...args) => changes.push(args),
      },
    },
  })
  const input = view.container.querySelector('[aria-label="跳转页码"]')
  await enterValue(input, '7')
  await act(async () => input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '61')
  assert.equal(input.value, '')
  assert.equal(input.placeholder, '7')
  await enterValue(input, '2')
  await click(button(view.container, '跳转'))
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '11')
  assert.deepEqual(pages, [7, 2])
  assert.deepEqual(changes, [
    [7, 10],
    [2, 10],
  ])
})

test('MaTable 指定页忽略无效输入、限制越界值，当前页不会重复触发回调', async t => {
  const changes = []
  const view = await mount(t, MaTable, {
    columns: [{ prop: 'id', label: '编号' }],
    data: Array.from({ length: 95 }, (_, index) => ({ id: index + 1 })),
    options: { pagination: { pageSize: 10, onChange: (...args) => changes.push(args) } },
  })
  const input = view.container.querySelector('[aria-label="跳转页码"]')
  for (const value of ['', 'abc', '1.5', '99999999999999999999']) {
    await enterValue(input, value)
    assert.equal(button(view.container, '跳转').disabled, true)
    await act(async () => input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  }
  assert.deepEqual(changes, [])
  await enterValue(input, '999')
  await click(button(view.container, '跳转'))
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '91')
  assert.equal(view.container.querySelectorAll('tbody tr[data-row-id]').length, 5)
  await enterValue(input, '-1')
  await click(button(view.container, '跳转'))
  await enterValue(input, '0')
  await click(button(view.container, '跳转'))
  await enterValue(input, '1')
  await click(button(view.container, '跳转'))
  assert.deepEqual(changes, [
    [10, 10],
    [1, 10],
  ])
})

test('MaTable 指定页遵守禁用、加载和显隐配置，并按最新总页数跳转', async t => {
  const changes = []
  const pagination = { total: 50, pageSize: 10, onChange: (...args) => changes.push(args) }
  const props = { columns: [{ prop: 'id', label: '编号' }], data: [{ id: 1 }] }
  const view = await mount(t, MaTable, { ...props, options: { pagination } })
  const input = view.container.querySelector('[aria-label="跳转页码"]')
  await enterValue(input, '4')
  for (const options of [{ pagination: { ...pagination, disabled: true } }, { pagination, loading: true }]) {
    await view.render({ ...props, options })
    assert.equal(input.disabled, true)
    assert.equal(button(view.container, '跳转').disabled, true)
    await act(async () => input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  }
  assert.deepEqual(changes, [])
  await view.render({ ...props, options: { pagination: { ...pagination, total: 20 } } })
  await click(button(view.container, '跳转'))
  assert.deepEqual(changes, [[2, 10]])
  await view.render({ ...props, options: { pagination: { ...pagination, showQuickJumper: false } } })
  assert.equal(view.container.querySelector('[aria-label="跳转页码"]'), null)
  await view.render({ ...props, options: { pagination: { ...pagination, total: 0 } } })
  assert.equal(view.container.querySelector('[aria-label="跳转页码"]'), null)
})

test('MaTable 将标签放在搜索区和工具栏之间', async t => {
  const view = await mount(t, MaTable, {
    columns: [{ prop: 'id', label: '编号' }],
    data: [{ id: 1 }],
    headerContent: createElement('div', { 'data-testid': 'search-content' }, '搜索区'),
    tabs: {
      value: 'shop',
      items: [
        { value: 'shop', label: '店铺' },
        { value: 'jzt', label: '京准通' },
      ],
    },
    toolbarLeft: createElement('button', { type: 'button' }, '新增授权'),
    options: { showPagination: false },
  })
  const search = view.container.querySelector('[data-testid="search-content"]')
  const tab = view.container.querySelector('[role="tab"]')
  const toolbar = view.container.querySelector('[role="toolbar"]')
  assert.ok(search)
  assert.ok(tab)
  assert.ok(toolbar)
  assert.ok(search.compareDocumentPosition(tab) & Node.DOCUMENT_POSITION_FOLLOWING)
  assert.ok(tab.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING)
})

test('MaTable 分组、固定列和行级样式进入真实 DataGrid 渲染链', async t => {
  const view = await mount(t, MaTable, {
    columns: [
      {
        label: '资料',
        children: [
          { prop: 'id', label: '编号', fixed: 'left' },
          { prop: 'name', label: '名称' },
        ],
      },
    ],
    data: [{ id: 1, name: '测试' }],
    options: {
      rowClassName: (_row, index) => `row-${index}`,
      rowStyle: { color: 'red' },
      dataGridProps: { tableLayout: { headerSticky: true, columnsResizable: true } },
    },
  })
  assert.equal(view.container.querySelectorAll('thead tr').length, 2)
  assert.match(view.container.textContent, /资料/)
  assert.ok(view.container.querySelector('td[data-pinned="start"]'))
  assert.equal(view.container.querySelector('tbody tr').style.color, 'red')
  assert.ok(view.container.querySelector('tbody tr.row-0'))
})

test('MaTable 更换选择回调不重复上报，实际选择使用最新回调', async t => {
  const ref = createRef()
  const data = [{ id: 1 }]
  const columns = [{ type: 'selection' }, { prop: 'id', label: '编号' }]
  const first = []
  const second = []
  const view = await mount(t, MaTable, { ref, data, columns, onSelectionChange: rows => first.push(rows) })
  await view.render({ ref, data, columns, onSelectionChange: rows => second.push(rows) })
  assert.equal(first.length, 1)
  assert.equal(second.length, 0)
  await act(async () => ref.current.getTableInstance().toggleAllRowsSelected(true))
  assert.deepEqual(ref.current.getSelectionRows(), data)
  assert.equal(first.length, 1)
  assert.deepEqual(second, [data])
})

test('MaProTable 内联行键配置与父级选择状态不会形成重复渲染', async t => {
  const ref = createRef()
  const data = [{ id: 1, name: '字典项' }]
  const calls = []
  function SelectionPage() {
    const [selected, setSelected] = useState([])
    return createElement(
      'div',
      null,
      createElement('output', null, `已选择 ${selected.length} 项`),
      createElement(MaProTable, {
        ref,
        data,
        schema: { tableColumns: [{ type: 'selection' }, { prop: 'name' }] },
        options: { tableOptions: { rowKey: row => row.id } },
        onSelectionChange: rows => {
          calls.push(rows)
          if (calls.length > 8) throw new Error('选择未变化却重复通知，导致父页面循环渲染')
          setSelected(rows.map(row => row.id))
        },
      }),
    )
  }
  const view = await mount(t, SelectionPage, {})
  assert.deepEqual(calls, [[]])
  await act(async () => ref.current.getTableRef().getTableInstance().toggleAllRowsSelected(true))
  assert.deepEqual(calls, [[], data])
  assert.equal(view.container.querySelector('output').textContent, '已选择 1 项')
  await act(async () => ref.current.getTableRef().clearSelection())
  assert.deepEqual(calls, [[], data, []])
})

test('MaTable 相同选择不重复通知，选中行数据更新仍通知最新对象', async t => {
  const ref = createRef()
  const calls = []
  const data = [{ id: 1, name: '原始标签' }]
  const columns = [{ type: 'selection' }, { prop: 'name' }]
  const onSelectionChange = rows => {
    calls.push(rows)
  }
  const view = await mount(t, MaTable, { ref, data, columns, onSelectionChange, options: { rowKey: row => row.id } })
  await act(async () => ref.current.getTableInstance().toggleAllRowsSelected(true))
  await view.render({ ref, data: [...data], columns, onSelectionChange, options: { rowKey: row => row.id } })
  assert.deepEqual(calls, [[], data])
  const updated = [{ ...data[0], name: '更新后的标签' }]
  await view.render({ ref, data: updated, columns, onSelectionChange, options: { rowKey: row => row.id } })
  assert.deepEqual(calls, [[], data, updated])
  assert.equal(ref.current.getSelectionRows()[0], updated[0])
})

test('MaTable 暴露 TanStack 实例，列排序、列显示、列宽及新 props 生效', async t => {
  const ref = createRef()
  const columns = [
    { prop: 'id', label: '编号' },
    { prop: 'name', label: '名称' },
  ]
  const rows = [{ id: 1, name: '测试' }]
  const options = {
    dataGridProps: { tableLayout: { columnsResizable: true, columnsMovable: true, columnsVisibility: true } },
  }
  const view = await mount(t, MaTable, { ref, columns, data: rows, options })
  await act(async () => ref.current.getTableInstance().setColumnOrder(['name', 'id']))
  assert.equal(view.container.querySelector('tbody td').textContent, '测试')
  await act(async () => ref.current.getTableInstance().setColumnVisibility({ id: false }))
  assert.equal(view.container.querySelectorAll('tbody td:not([aria-hidden="true"])').length, 1)
  await act(async () => ref.current.getTableInstance().setColumnSizing({ name: 240 }))
  assert.equal(ref.current.getTableInstance().getColumn('name').getSize(), 240)
  await act(async () => ref.current.setColumns([{ prop: 'name', label: '临时' }]))
  await view.render({ ref, data: rows, options, columns: [{ prop: 'name', label: '新配置' }] })
  assert.match(view.container.textContent, /新配置/)
})

test('MaProTable 在局部深色作用域切换标题、面板、工具栏及选中文字，并直接读取作用域边框', async t => {
  const ref = createRef()
  const view = await mount(t, MaProTable, {
    ref,
    data: [{ id: 1, name: '主题测试' }],
    schema: { tableColumns: [{ type: 'selection' }, { prop: 'name', label: '名称' }] },
    options: {
      header: { mainTitle: '数据列表', subTitle: '主题说明' },
      selection: { rowKey: 'id' },
      tableOptions: { rowKey: 'id', border: true },
    },
    toolbarLeft: createElement('span', { 'data-theme-toolbar': '' }, '工具栏文字'),
  })
  view.container.className = 'ma-theme-test'
  await act(async () => ref.current.getTableRef().getTableInstance().toggleAllRowsSelected(true))
  const source = await readFile(new URL('../src/assets/styles/globals.css', import.meta.url), 'utf8')
  const theme = source.match(/@theme inline \{[\s\S]*?\n\}/)?.[0]
  assert.ok(theme, '应使用项目的主题颜色映射编译 Tailwind 工具类')
  const { build } = await compile(`
    :root { --foreground: rgb(30, 30, 30); --card-foreground: rgb(35, 35, 35); --card: rgb(255, 255, 255); --border: rgb(220, 220, 220); --muted-foreground: rgb(100, 100, 100); }
    .ma-theme-test.dark { --foreground: rgb(245, 245, 245); --card-foreground: rgb(250, 250, 250); --card: rgb(35, 35, 35); --border: rgb(70, 70, 70); --muted-foreground: rgb(180, 180, 180); }
    body { color: var(--foreground); }
    ${theme}
    @tailwind utilities;
  `)
  const style = document.createElement('style')
  const colors = [...new Set([...view.container.querySelectorAll('*')].flatMap(node => [...node.classList]))].filter(
    name => /^(text-|bg-card$|\[--frame-|border-\(|border-\[)/.test(name),
  )
  style.textContent = build(colors)
  document.head.append(style)
  t.after(() => style.remove())
  const frame = view.container.querySelector('[data-slot="frame"]')
  const panel = view.container.querySelector('[data-slot="frame-panel"]')
  const title = view.container.querySelector('[data-slot="frame-panel-title"]')
  const description = view.container.querySelector('[data-slot="frame-panel-description"]')
  const toolbar = view.container.querySelector('[data-theme-toolbar]')
  const selection = [...view.container.querySelectorAll('span')].find(node => node.textContent === '已选择 1 项')
  for (const name of [
    '[--frame-panel-bg:var(--card)]',
    '[--frame-panel-border-color:var(--border)]',
    '[--frame-border-color:var(--border)]',
  ])
    assert.ok(frame.classList.contains(name), 'Frame 变量应直接读取当前作用域，避免继承根节点已解析的颜色别名')
  for (const dark of [false, true, false]) {
    view.container.classList.toggle('dark', dark)
    assert.equal(getComputedStyle(document.body).color, 'rgb(30, 30, 30)')
    assert.equal(getComputedStyle(title).color, dark ? 'rgb(245, 245, 245)' : 'rgb(30, 30, 30)')
    for (const node of [panel, toolbar, selection])
      assert.equal(getComputedStyle(node).color, dark ? 'rgb(250, 250, 250)' : 'rgb(35, 35, 35)')
    assert.equal(getComputedStyle(description).color, dark ? 'rgb(180, 180, 180)' : 'rgb(100, 100, 100)')
    assert.equal(getComputedStyle(panel).backgroundColor, dark ? 'rgb(35, 35, 35)' : 'rgb(255, 255, 255)')
    for (const node of [frame, panel])
      assert.equal(getComputedStyle(node).borderTopColor, dark ? 'rgb(70, 70, 70)' : 'rgb(220, 220, 220)')
  }
})

test('MaProTable 保留分页回调，动态页码与列配置可从 props 更新', async t => {
  const ref = createRef()
  const calls = []
  const rows = [{ id: 1 }]
  const onChange = (...args) => calls.push(args)
  const view = await mount(t, MaProTable, {
    ref,
    schema: { tableColumns: [{ prop: 'id', label: '编号' }] },
    data: rows,
    options: { tableOptions: { pagination: { currentPage: 1, pageSize: 10, total: 50, onChange } } },
  })
  await act(async () => ref.current.getTableRef().getTableInstance().setPageIndex(1))
  assert.deepEqual(calls, [[2, 10]])
  await view.render({
    ref,
    schema: { tableColumns: [{ prop: 'id', label: '新列名' }] },
    data: rows,
    options: { tableOptions: { pagination: { currentPage: 4, pageSize: 10, total: 50, onChange } } },
  })
  assert.equal(ref.current.getTableRef().getCurrentPage(), 4)
  assert.match(view.container.textContent, /新列名/)
})

test('MaProTable 首末页按钮复用接口请求和分页回调，保留筛选与自定义分页参数', async t => {
  const ref = createRef()
  const requests = []
  const changes = []
  const view = await mount(t, MaProTable, {
    ref,
    schema: { tableColumns: [{ prop: 'id', label: '编号' }] },
    options: {
      tableOptions: { pagination: { pageSize: 10, onChange: (...args) => changes.push(args) } },
      requestOptions: {
        autoRequest: false,
        requestPage: { pageName: 'cursor', sizeName: 'limit' },
        requestParams: { status: 'active' },
        api: params => {
          requests.push(params)
          return { list: [{ id: (params.cursor - 1) * params.limit + 1 }], total: 95 }
        },
      },
    },
  })
  await act(async () => ref.current.refresh())
  await click(button(view.container, '末页'))
  assert.equal(view.container.querySelector('tbody tr[data-row-id]').getAttribute('data-row-id'), '91')
  assert.equal(button(view.container, '末页').disabled, true)
  await click(button(view.container, '末页'))
  await click(button(view.container, '首页'))
  assert.equal(ref.current.getTableRef().getCurrentPage(), 1)
  assert.deepEqual(requests, [
    { status: 'active', cursor: 1, limit: 10 },
    { status: 'active', cursor: 10, limit: 10 },
    { status: 'active', cursor: 1, limit: 10 },
  ])
  assert.deepEqual(changes, [
    [10, 10],
    [1, 10],
  ])
})

test('MaProTable 操作列默认按钮与更多按钮保持相同高度', async t => {
  const view = await mount(t, MaProTable, {
    schema: {
      tableColumns: [
        {
          type: 'operation',
          label: '操作',
          operationConfigure: {
            actions: [
              { name: 'children', text: '子部门' },
              { name: 'leader', text: '设置负责人' },
              { name: 'delete', text: '删除', variant: 'destructive' },
            ],
          },
        },
      ],
    },
    data: [{ id: 1 }],
  })
  const operationButtons = [...view.container.querySelectorAll('tbody button')]
  assert.equal(operationButtons.length, 3)
  assert.ok(operationButtons.slice(0, 2).every(button => button.className.includes('h-7')))
  assert.ok(operationButtons[2].className.includes('size-7'))
})

test('MaProTable 新的请求配置优先，过期响应不能覆盖最新数据', async t => {
  const ref = createRef()
  let resolveOld
  const oldApi = () =>
    new Promise(resolve => {
      resolveOld = resolve
    })
  const calls = []
  const newApi = params => {
    calls.push(params)
    return { list: [{ id: '新数据' }], total: 1 }
  }
  const schema = { tableColumns: [{ prop: 'id', label: '编号' }] }
  const view = await mount(t, MaProTable, {
    ref,
    schema,
    options: { requestOptions: { api: oldApi, autoRequest: false, requestParams: { account: '旧账户' } } },
  })
  let oldRequest
  await act(async () => {
    oldRequest = ref.current.refresh()
  })
  await view.render({
    ref,
    schema,
    options: { requestOptions: { api: newApi, autoRequest: false, requestParams: { account: '新账户' } } },
  })
  await act(async () => ref.current.refresh())
  await act(async () => {
    resolveOld({ list: [{ id: '旧数据' }], total: 1 })
    await oldRequest
  })
  assert.equal(calls[0].account, '新账户')
  assert.match(view.container.textContent, /新数据/)
  assert.doesNotMatch(view.container.textContent, /旧数据/)
})

test('MaProTable 空数据默认使用 MaEmpty，加载和有数据时不显示空状态', async t => {
  const schema = { tableColumns: [{ prop: 'id', label: '编号' }] }
  const options = { tableOptions: { data: [], loadingMode: 'spinner' } }
  const view = await mount(t, MaProTable, { schema, options })
  const empty = () => view.container.querySelector('[data-slot="ma-empty-search-illustration"]')
  assert.ok(empty())
  assert.equal(view.container.querySelector('[data-slot="empty-title"]').textContent, '暂无数据')

  await view.render({ schema, options, loading: true })
  assert.equal(empty(), null)
  await view.render({ schema, options: { tableOptions: { data: [{ id: '已有记录' }] } } })
  assert.equal(empty(), null)
  assert.match(view.container.textContent, /已有记录/)
  await view.render({ schema, options })
  assert.ok(empty())
})

test('MaProTable 保留空状态文案和自定义内容的覆盖优先级', async t => {
  const schema = { tableColumns: [{ prop: 'id', label: '编号' }] }
  const tableOptions = { data: [], emptyText: '没有匹配记录' }
  const view = await mount(t, MaProTable, { schema, options: { tableOptions } })
  assert.equal(view.container.querySelector('[data-slot="empty-title"]').textContent, '没有匹配记录')

  const options = {
    tableOptions: { ...tableOptions, dataGridProps: { emptyMessage: createElement('span', null, '自定义网格空态') } },
  }
  await view.render({ schema, options })
  assert.equal(view.container.querySelector('[data-slot="ma-empty-search-illustration"]'), null)
  assert.match(view.container.textContent, /自定义网格空态/)
  await view.render({ schema, options, empty: createElement('span', null, '自定义表格空态') })
  assert.match(view.container.textContent, /自定义表格空态/)
  assert.doesNotMatch(view.container.textContent, /自定义网格空态/)
})

test('MaProTable 的 tableOptions.data 与分页回调可动态更新', async t => {
  const ref = createRef()
  const events = []
  const schema = { tableColumns: [{ prop: 'id', label: '编号' }] }
  const view = await mount(t, MaProTable, {
    ref,
    schema,
    options: { tableOptions: { data: [{ id: '旧行' }], pagination: { total: 50, currentPage: 3, pageSize: 10 } } },
  })
  await view.render({
    ref,
    schema,
    options: {
      tableOptions: {
        data: [{ id: '新行' }],
        pagination: {
          total: 80,
          currentPage: 3,
          pageSize: 10,
          onSizeChange: value => events.push(['size', value]),
          onCurrentChange: value => events.push(['page', value]),
          onChange: (...values) => events.push(['change', ...values]),
        },
      },
    },
  })
  assert.match(view.container.textContent, /新行/)
  assert.doesNotMatch(view.container.textContent, /旧行/)
  await act(async () => ref.current.getTableRef().getTableInstance().setPageSize(20))
  assert.deepEqual(events, [
    ['size', 20],
    ['page', 1],
    ['change', 1, 20],
  ])
  assert.equal(ref.current.getTableRef().getTableInstance().getPageCount(), 4)
})

test('MaDialog 尺寸参数可动态更新，覆盖同名 Popup 样式并保留其他样式', async t => {
  let popupHeight
  const props = {
    defaultOpen: true,
    title: '尺寸配置',
    height: 520,
    maxHeight: '80dvh',
    popupProps: {
      style: state => ({ height: 280, maxHeight: '95dvh', opacity: state.open ? 1 : 0 }),
      // Happy DOM 的 height 解析器不支持 dvh/svh，通过 Popup render 验证原始 CSS 值。
      render: props => {
        popupHeight = props.style.height
        return createElement('div', props)
      },
    },
  }
  const view = await mount(t, MaDialog, props)
  const popup = () => document.querySelector('[role="dialog"]')
  assert.equal(popup().style.height, '520px')
  assert.equal(popup().style.maxHeight, '80dvh')
  assert.equal(popup().style.opacity, '1')

  await view.render({ ...props, height: '60dvh', maxHeight: 640 })
  assert.equal(popupHeight, '60dvh')
  assert.equal(popup().style.maxHeight, '640px')

  await view.render({ ...props, height: undefined, maxHeight: undefined })
  assert.equal(popup().style.height, '280px')
  assert.equal(popup().style.maxHeight, '95dvh')
  assert.equal(popup().style.opacity, '1')
})

test('MaDialog 全屏时使用视口高度，退出后恢复配置且保留表单输入', async t => {
  const changes = []
  let popupHeight
  await mount(t, MaDialog, {
    defaultOpen: true,
    title: '长表单',
    height: 480,
    maxHeight: '70dvh',
    onFullscreenChange: value => changes.push(value),
    popupProps: {
      render: props => {
        popupHeight = props.style.height
        return createElement('div', props)
      },
    },
    children: createElement('input', { defaultValue: '原始内容', 'aria-label': '表单内容' }),
  })
  const popup = () => document.querySelector('[role="dialog"]')
  await enterValue(popup().querySelector('input'), '尚未保存的内容')
  const fullscreenButton = button(popup(), '全屏显示')
  assert.match(fullscreenButton.className, /absolute/)
  assert.match(fullscreenButton.className, /top-2/)
  assert.match(fullscreenButton.className, /right-12/)
  assert.match(popup().querySelector('[data-slot="dialog-header"]').className, /relative/)
  await click(fullscreenButton)
  assert.equal(popupHeight, '100svh')
  assert.equal(popup().style.maxHeight, '100svh')
  assert.equal(popup().querySelector('input').value, '尚未保存的内容')

  await click(button(popup(), '退出全屏'))
  assert.equal(popup().style.height, '480px')
  assert.equal(popup().style.maxHeight, '70dvh')
  assert.equal(popup().querySelector('input').value, '尚未保存的内容')
  assert.deepEqual(changes, [true, false])
})

function mockDialogGeometry(popup, geometry = {}) {
  const offset = property => Number(popup.style[property].match(/\+\s*(-?[\d.]+)px\)$/)?.[1] ?? 0)
  popup.getBoundingClientRect = () => {
    const {
      width = 480,
      height = 320,
      left = (dom.innerWidth - width) / 2,
      top = (dom.innerHeight - height) / 2,
    } = typeof geometry === 'function' ? geometry() : geometry
    return new dom.DOMRect(left + offset('left'), top + offset('top'), width, height)
  }
}

function mockDialogResize(t) {
  const observers = new Set()
  const OriginalResizeObserver = dom.ResizeObserver
  dom.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback
      this.targets = new Set()
      observers.add(this)
    }
    observe(target) {
      this.targets.add(target)
    }
    unobserve(target) {
      this.targets.delete(target)
    }
    disconnect() {
      this.targets.clear()
    }
  }
  t.after(() => {
    dom.ResizeObserver = OriginalResizeObserver
  })
  return {
    observes: target => [...observers].some(observer => observer.targets.has(target)),
    notify: async target => {
      const bounds = target.getBoundingClientRect()
      await act(async () => {
        for (const observer of observers) {
          if (!observer.targets.has(target)) continue
          observer.callback(
            [{ target, borderBoxSize: [{ inlineSize: bounds.width, blockSize: bounds.height }] }],
            observer,
          )
        }
      })
    },
  }
}

async function dialogPointer(target, type, options = {}) {
  await act(async () =>
    target.dispatchEvent(
      new dom.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: 500,
        clientY: 300,
        ...options,
      }),
    ),
  )
}

test('MaDialog 默认标题栏拖动可累积位移，保留 Popup 函数样式、ref 和正文输入', async t => {
  const popupRef = createRef()
  await mount(t, MaDialog, {
    defaultOpen: true,
    title: '拖动表单',
    popupProps: {
      ref: popupRef,
      style: state => ({ opacity: state.open ? 1 : 0, transform: 'scale(1)', color: 'red' }),
    },
    children: createElement('input', { defaultValue: '原始内容' }),
  })
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  assert.match(header.className, /cursor-move/)
  assert.match(header.className, /touch-none/)
  await enterValue(popup.querySelector('input'), '未保存的输入')
  await dialogPointer(header.querySelector('[data-slot="dialog-title"]'), 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  assert.equal(popup.style.left, 'calc(50% + 80px)')
  assert.equal(popup.style.top, 'calc(50% + 40px)')
  assert.equal(popup.style.opacity, '1')
  assert.equal(popup.style.transform, 'scale(1)')
  assert.equal(popup.style.color, 'red')
  assert.equal(popupRef.current, popup)
  assert.equal(popup.querySelector('input').value, '未保存的输入')
  await dialogPointer(document, 'pointerup')
  await dialogPointer(document, 'pointermove', { clientX: 900, clientY: 600 })
  assert.equal(popup.style.left, 'calc(50% + 80px)')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 520, clientY: 290 })
  await dialogPointer(document, 'pointerup')
  assert.equal(popup.style.left, 'calc(50% + 100px)')
  assert.equal(popup.style.top, 'calc(50% + 30px)')
})

test('MaDialog 从 CSS 类定位连续拖动，关闭重开后恢复原有定位', async t => {
  const style = document.createElement('style')
  style.textContent = '.dialog-drag-left { left: 80px; } .dialog-drag-top { top: 40px; }'
  document.head.append(style)
  t.after(() => style.remove())
  const props = {
    open: true,
    title: 'CSS 定位',
    contentClassName: 'dialog-drag-left',
    popupProps: { className: () => 'dialog-drag-top' },
    portalProps: { keepMounted: true },
  }
  const view = await mount(t, MaDialog, props)
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup, { left: 80, top: 40, width: 400, height: 200 })
  assert.equal(dom.getComputedStyle(popup).left, '80px')
  assert.equal(dom.getComputedStyle(popup).top, '40px')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 520, clientY: 320 })
  await dialogPointer(document, 'pointerup')
  assert.equal(popup.style.left, 'calc(80px + 20px)')
  assert.equal(popup.style.top, 'calc(40px + 20px)')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 530, clientY: 310 })
  await dialogPointer(document, 'pointerup')
  assert.equal(popup.style.left, 'calc(80px + 50px)')
  assert.equal(popup.style.top, 'calc(40px + 30px)')
  await view.render({ ...props, open: false })
  assert.equal(popup.style.left, 'calc(80px + 50px)')
  await view.render(props)
  assert.equal(popup.style.left, '')
  assert.equal(popup.style.top, '')
  assert.equal(dom.getComputedStyle(popup).left, '80px')
  assert.equal(dom.getComputedStyle(popup).top, '40px')
})

test('MaDialog 内容尺寸变化后重新约束拖动位置，保留输入和未越界的偏移', async t => {
  const resize = mockDialogResize(t)
  let dimensions = { width: 480, height: 200 }
  const props = () => ({
    open: true,
    title: '异步内容',
    children: [
      createElement('input', { key: 'input', defaultValue: '原始内容' }),
      createElement('div', { key: 'details', style: dimensions }, '加载的内容'),
    ],
  })
  const view = await mount(t, 'div', { children: createElement(MaDialog, props()) })
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup, () => dimensions)
  await resize.notify(popup)
  await enterValue(popup.querySelector('input'), '保留输入')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: -10000, clientY: -10000 })
  await dialogPointer(document, 'pointerup')
  assert.equal(popup.getBoundingClientRect().left, 16)
  assert.equal(popup.getBoundingClientRect().top, 16)
  dimensions = { width: 900, height: 600 }
  await view.render({ children: createElement(MaDialog, props()) })
  assert.equal(popup.getBoundingClientRect().top, -184)
  await resize.notify(popup)
  assert.equal(popup.getBoundingClientRect().left, 16)
  assert.equal(popup.getBoundingClientRect().top, 16)
  assert.equal(popup.querySelector('input').value, '保留输入')
  const correctedPosition = { left: popup.style.left, top: popup.style.top }
  dimensions = { width: 480, height: 200 }
  await view.render({ children: createElement(MaDialog, props()) })
  await resize.notify(popup)
  assert.deepEqual({ left: popup.style.left, top: popup.style.top }, correctedPosition)
  assert.equal(popup.getBoundingClientRect().top, 216)
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 10000, clientY: 10000 })
  await resize.notify(popup)
  assert.equal(document.body.style.cursor, 'move')
  dimensions = { width: 900, height: 600 }
  await view.render({ children: createElement(MaDialog, props()) })
  await resize.notify(popup)
  assert.equal(popup.getBoundingClientRect().right, dom.innerWidth - 16)
  assert.equal(popup.getBoundingClientRect().bottom, dom.innerHeight - 16)
  assert.notEqual(document.body.style.cursor, 'move')
  const resizedPosition = { left: popup.style.left, top: popup.style.top }
  await dialogPointer(document, 'pointermove', { clientX: -10000, clientY: -10000 })
  assert.deepEqual({ left: popup.style.left, top: popup.style.top }, resizedPosition)
  assert.equal(resize.observes(popup), true)
  await view.render({ children: null })
  assert.equal(resize.observes(popup), false)
})

test('MaDialog 不从正文、底部、标题交互控件或非主指针开始拖动', async t => {
  await mount(t, MaDialog, {
    defaultOpen: true,
    title: createElement('span', null, [
      createElement('button', { key: 'button' }, createElement('span', null, '标题按钮')),
      createElement('a', { key: 'link', href: '#title' }, createElement('span', null, '标题链接')),
      createElement('input', { key: 'input' }),
      createElement('span', { key: 'editable', contentEditable: true }),
      createElement('span', { key: 'focusable', tabIndex: 0 }, '自定义控件'),
      createElement('span', { key: 'role', role: 'button' }, '角色按钮'),
      createElement('span', { key: 'prevented', onPointerDown: event => event.preventDefault() }, '取消拖动'),
    ]),
    children: createElement('input', { 'data-dialog-body': '' }),
  })
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  const targets = [
    header.querySelector('button span'),
    header.querySelector('a span'),
    header.querySelector('input'),
    header.querySelector('[contenteditable]'),
    header.querySelector('[tabindex]'),
    header.querySelector('[role="button"]'),
    header.querySelector('[data-slot="dialog-title"] > span > span:last-child'),
    button(popup, '全屏显示').querySelector('svg'),
    popup.querySelector('[data-slot="dialog-close"] svg'),
    popup.querySelector('[data-dialog-body]'),
    button(popup, '确定'),
  ]
  for (const target of targets) {
    assert.ok(target)
    await dialogPointer(target, 'pointerdown')
    await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
    await dialogPointer(document, 'pointerup')
    assert.equal(popup.style.left, '')
    assert.equal(popup.style.top, '')
  }
  for (const options of [{ button: 2 }, { isPrimary: false }]) {
    await dialogPointer(header, 'pointerdown', options)
    await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
    await dialogPointer(document, 'pointerup')
    assert.equal(popup.style.left, '')
  }
})

test('MaDialog draggable 可动态关闭并恢复调用方定位，不将属性透传给 DOM', async t => {
  const props = {
    open: true,
    draggable: false,
    title: '固定位置',
    popupProps: { style: { left: '40%', top: 180, opacity: 0.7 } },
  }
  const view = await mount(t, MaDialog, props)
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup, { left: dom.innerWidth * 0.4 - 240, top: 20 })
  assert.doesNotMatch(header.className, /cursor-move|touch-none/)
  assert.equal(popup.getAttribute('draggable'), null)
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  assert.equal(popup.style.left, '40%')
  assert.equal(popup.style.top, '180px')
  await view.render({ ...props, draggable: true })
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  assert.equal(popup.style.left, 'calc(40% + 80px)')
  assert.equal(popup.style.top, 'calc(180px + 40px)')
  const previousCursor = document.body.style.cursor
  assert.equal(previousCursor, 'move')
  await view.render(props)
  assert.equal(popup.style.left, '40%')
  assert.equal(popup.style.top, '180px')
  assert.equal(popup.style.opacity, '0.7')
  assert.notEqual(document.body.style.cursor, 'move')
  await dialogPointer(document, 'pointermove', { clientX: 650, clientY: 400 })
  assert.equal(popup.style.left, '40%')
})

test('MaDialog 全屏切换清除位移并禁用拖动，受控全屏也保留正文输入', async t => {
  const props = {
    defaultOpen: true,
    title: '全屏拖动',
    children: createElement('input', { defaultValue: '原始内容' }),
  }
  const view = await mount(t, MaDialog, props)
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  await enterValue(popup.querySelector('input'), '保留内容')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  await dialogPointer(document, 'pointerup')
  await click(button(popup, '全屏显示'))
  assert.equal(popup.style.left, '')
  assert.equal(popup.style.top, '')
  assert.doesNotMatch(header.className, /cursor-move|touch-none/)
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  await dialogPointer(document, 'pointerup')
  assert.equal(popup.style.left, '')
  await click(button(popup, '退出全屏'))
  assert.match(header.className, /cursor-move/)
  assert.equal(popup.style.left, '')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  await view.render({ ...props, fullscreen: true })
  assert.equal(popup.style.left, '')
  assert.notEqual(document.body.style.cursor, 'move')
  await view.render({ ...props, fullscreen: false })
  assert.equal(popup.style.left, '')
  assert.equal(popup.style.top, '')
  assert.equal(popup.querySelector('input').value, '保留内容')
})

test('MaDialog 受控关闭重开与 keepMounted 重置位置，取消关闭保留位移', async t => {
  const actionsRef = createRef()
  let cancelClose = true
  const props = {
    open: true,
    title: '保留实例',
    actionsRef,
    portalProps: { keepMounted: true },
    onOpenChange: (open, details) => {
      if (!open && cancelClose) details.cancel()
    },
    children: createElement('input', { defaultValue: '保留输入' }),
  }
  const view = await mount(t, MaDialog, props)
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  await dialogPointer(document, 'pointerup')
  await act(async () => actionsRef.current.close())
  assert.equal(popup.style.left, 'calc(50% + 80px)')
  assert.equal(popup.style.top, 'calc(50% + 40px)')
  cancelClose = false
  await dialogPointer(header, 'pointerdown')
  await view.render({ ...props, open: false })
  assert.notEqual(document.body.style.cursor, 'move')
  assert.equal(popup.style.left, 'calc(50% + 80px)')
  await dialogPointer(document, 'pointermove', { clientX: 650, clientY: 400 })
  assert.equal(popup.style.left, 'calc(50% + 80px)')
  await view.render(props)
  assert.equal(document.querySelector('[role="dialog"]'), popup)
  assert.equal(popup.style.left, '')
  assert.equal(popup.style.top, '')
  assert.equal(popup.querySelector('input').value, '保留输入')
})

test('MaDialog 拖动只影响当前实例，useMaDialog 重开归位且支持更新 draggable', async t => {
  let dialog
  function Dialogs() {
    dialog = compiled.exports.useMaDialog({ draggable: true })
    return createElement('div', null, [
      createElement(MaDialog, { ...dialog.props, key: 'first', modal: false, popupProps: { 'data-dialog': 'first' } }),
      createElement(MaDialog, {
        key: 'second',
        defaultOpen: true,
        modal: false,
        popupProps: { 'data-dialog': 'second' },
      }),
    ])
  }
  await mount(t, Dialogs, {})
  await act(async () => dialog.open())
  const first = () => document.querySelector('[data-dialog="first"]')
  const second = document.querySelector('[data-dialog="second"]')
  mockDialogGeometry(first())
  await dialogPointer(first().querySelector('[data-slot="dialog-header"]'), 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  await dialogPointer(document, 'pointerup')
  assert.equal(first().style.left, 'calc(50% + 80px)')
  assert.equal(second.style.left, '')
  assert.equal(dialog.props.draggable, true)
  await act(async () => dialog.close())
  await act(async () => dialog.open())
  assert.equal(first().style.left, '')
  assert.equal(second.style.left, '')
  await act(async () => dialog.setAttributes({ draggable: false }))
  assert.doesNotMatch(first().querySelector('[data-slot="dialog-header"]').className, /cursor-move|touch-none/)
})

test('MaDialog 拖动限制视口边界，窗口尺寸变化时恢复默认位置并结束拖动', async t => {
  await mount(t, MaDialog, { defaultOpen: true, title: '边界限制' })
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: 10000, clientY: 10000 })
  assert.equal(popup.getBoundingClientRect().right, dom.innerWidth - 16)
  assert.equal(popup.getBoundingClientRect().bottom, dom.innerHeight - 16)
  await dialogPointer(document, 'pointerup')
  await dialogPointer(header, 'pointerdown')
  await dialogPointer(document, 'pointermove', { clientX: -10000, clientY: -10000 })
  assert.equal(popup.getBoundingClientRect().left, 16)
  assert.equal(popup.getBoundingClientRect().top, 16)
  await act(async () => dom.dispatchEvent(new dom.Event('resize')))
  assert.equal(popup.style.left, '')
  assert.equal(popup.style.top, '')
  assert.notEqual(document.body.style.cursor, 'move')
  await dialogPointer(document, 'pointermove', { clientX: 580, clientY: 340 })
  assert.equal(popup.style.left, '')
})

test('MaDialog 按指针 ID 结束拖动，取消、捕获丢失、失焦和卸载时还原光标与选取', async t => {
  const view = await mount(t, 'div', { children: createElement(MaDialog, { defaultOpen: true }) })
  const popup = document.querySelector('[role="dialog"]')
  const header = popup.querySelector('[data-slot="dialog-header"]')
  mockDialogGeometry(popup)
  const previousCursor = document.body.style.cursor
  const previousUserSelect = document.body.style.userSelect
  document.body.style.cursor = 'crosshair'
  document.body.style.userSelect = 'text'
  t.after(() => {
    document.body.style.cursor = previousCursor
    document.body.style.userSelect = previousUserSelect
  })
  let capturedPointer
  header.setPointerCapture = id => {
    capturedPointer = id
  }
  header.hasPointerCapture = id => capturedPointer === id
  header.releasePointerCapture = () => {
    capturedPointer = undefined
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const before = popup.style.left
    await dialogPointer(header, 'pointerdown', { pointerType: 'touch' })
    assert.equal(capturedPointer, 1)
    assert.equal(document.body.style.cursor, 'move')
    assert.equal(document.body.style.userSelect, 'none')
    await dialogPointer(document, 'pointermove', { pointerId: 2, clientX: 580, clientY: 340 })
    assert.equal(popup.style.left, before)
    const target = type === 'lostpointercapture' ? header : document
    await dialogPointer(target, type, { pointerId: 2 })
    assert.equal(document.body.style.cursor, 'move')
    await dialogPointer(document, 'pointermove', { clientX: 520, clientY: 310 })
    await dialogPointer(target, type)
    assert.equal(capturedPointer, undefined)
    assert.equal(document.body.style.cursor, 'crosshair')
    assert.equal(document.body.style.userSelect, 'text')
    const after = popup.style.left
    await dialogPointer(document, 'pointermove', { clientX: 650, clientY: 400 })
    assert.equal(popup.style.left, after)
  }
  await dialogPointer(header, 'pointerdown')
  await act(async () => dom.dispatchEvent(new dom.Event('blur')))
  assert.equal(document.body.style.cursor, 'crosshair')
  assert.equal(document.body.style.userSelect, 'text')
  assert.equal(capturedPointer, undefined)
  await dialogPointer(header, 'pointerdown')
  const beforeUnmount = popup.style.left
  await view.render({ children: null })
  assert.equal(document.body.style.cursor, 'crosshair')
  assert.equal(document.body.style.userSelect, 'text')
  assert.equal(capturedPointer, undefined)
  await dialogPointer(document, 'pointermove', { clientX: 650, clientY: 400 })
  assert.equal(popup.style.left, beforeUnmount)
})

function mockDrawerGeometry(popup, initialWidth = 480) {
  // Happy DOM 不执行 CSS 布局；仅替代面板几何测量，交互仍走真实组件事件。
  popup.getBoundingClientRect = () => {
    const width = popup.style.width.endsWith('px') ? Number.parseFloat(popup.style.width) : initialWidth
    return new dom.DOMRect(popup.dataset.side === 'left' ? 16 : dom.innerWidth - 16 - width, 16, width, 600)
  }
}

test('MaDrawer 普通头部省略空区域，可见标题和说明直接关联无障碍语义', async t => {
  const props = { defaultOpen: true, title: '用户详情', description: '查看用户信息', footer: false }
  const view = await mount(t, MaDrawer, props)
  const popup = document.querySelector('[role="dialog"]')
  const title = popup.querySelector('[data-slot="sheet-title"]')
  const description = popup.querySelector('[data-slot="sheet-description"]')
  assert.equal(document.getElementById(popup.getAttribute('aria-labelledby')), title)
  assert.equal(document.getElementById(popup.getAttribute('aria-describedby')), description)
  assert.equal(title.textContent, '用户详情')
  assert.equal(title.classList.contains('sr-only'), false)
  assert.equal(popup.querySelector('[data-slot="ma-drawer-header"]').dataset.variant, 'default')
  for (const slot of ['top', 'meta', 'meta-extra', 'title-extra', 'actions', 'toolbar', 'bottom'])
    assert.equal(popup.querySelector(`[data-slot="ma-drawer-header-${slot}"]`), null)

  await view.render({ ...props, title: 0, description: undefined, header: { variant: 'default' } })
  assert.equal(title.textContent, '0')
  assert.equal(popup.querySelector('[data-slot="sheet-description"]'), null)
  assert.equal(popup.hasAttribute('aria-describedby'), false)
  await view.render({ ...props, title: undefined })
  assert.equal(title.textContent, '抽屉')
  assert.equal(title.classList.contains('sr-only'), true)
})

test('MaDrawer 结构化头部保留业务操作和独立正文，状态更新不重复生成标题', async t => {
  let refreshes = 0
  const actions = []
  const title = '带有长名称的记录详情'.repeat(12)
  const props = {
    defaultOpen: true,
    title,
    description: '可换行的说明',
    header: {
      variant: 'style-1',
      meta: 'ID: 123',
      metaExtra: createElement('button', { onClick: () => actions.push('copy') }, '复制编号'),
      titleExtra: createElement('span', null, '待处理'),
      descriptionIcon: createElement('svg', { 'data-description-icon': '' }),
      actions: createElement('button', { onClick: () => refreshes++ }, '刷新详情'),
      toolbar: createElement('button', { onClick: () => actions.push('execute') }, '执行记录'),
      bottom: createElement('div', { role: 'toolbar', 'aria-label': '记录工具栏' }, '扩展内容'),
    },
    children: createElement('input', { 'aria-label': '记录内容', defaultValue: '保留正文' }),
  }
  const view = await mount(t, MaDrawer, props)
  const popup = document.querySelector('[role="dialog"]')
  const body = popup.querySelector('[data-slot="ma-drawer-body"]')
  assert.equal(popup.querySelector('[data-slot="ma-drawer-header"]').dataset.variant, 'style-1')
  assert.equal(popup.querySelectorAll('[data-slot="sheet-title"]').length, 1)
  assert.equal(popup.querySelector('[data-slot="sheet-title"]').textContent, title)
  assert.equal(body.contains(popup.querySelector('[data-slot="ma-drawer-header-bottom"]')), false)
  assert.equal(popup.querySelector('[data-description-icon]').parentElement.getAttribute('aria-hidden'), 'true')
  const header = popup.querySelector('[data-slot="sheet-header"]')
  assert.ok(header.contains(button(popup, '执行记录')))
  assert.equal(popup.querySelector('[data-slot="ma-drawer-header-bottom"]').contains(button(popup, '执行记录')), false)
  await click(button(popup, '复制编号'))
  await click(button(popup, '执行记录'))
  assert.deepEqual(actions, ['copy', 'execute'])
  await click(button(popup, '刷新详情'))
  assert.equal(refreshes, 1)
  assert.ok(document.querySelector('[role="dialog"]'))
  await view.render({ ...props, title: '更新后的记录', header: { ...props.header, titleExtra: '已完成' } })
  assert.equal(popup.querySelector('[data-slot="sheet-title"]').textContent, '更新后的记录')
  assert.equal(popup.querySelector('[data-slot="ma-drawer-header-title-extra"]').textContent, '已完成')
  assert.equal(body.querySelector('input').value, '保留正文')
})

test('MaDrawer 组合式头部只提供一个语义标题和关闭按钮，关闭遵循业务拦截', async t => {
  const events = []
  let saving = true
  const props = {
    defaultOpen: true,
    header: false,
    footer: false,
    closeProps: { children: '关闭详情', disabled: true },
    onOpenChange: (open, details) => {
      events.push([open, details.reason])
      if (saving) details.cancel()
    },
    children: createElement(compiled.exports.MaDrawerHeader, {
      variant: 'style-1',
      title: '组合详情',
      meta: 'RECORD-1',
      description: '保留内容所在的上下文',
      actions: createElement('button', null, '业务操作'),
    }),
  }
  const view = await mount(t, MaDrawer, props)
  const popup = document.querySelector('[role="dialog"]')
  assert.equal(popup.querySelectorAll('[data-slot="sheet-title"]').length, 1)
  assert.equal(popup.querySelectorAll('[data-slot="sheet-close"]').length, 1)
  assert.equal(document.getElementById(popup.getAttribute('aria-labelledby')).textContent, '组合详情')
  await click(button(popup, '关闭详情'))
  assert.deepEqual(events, [])
  await view.render({ ...props, closeProps: { children: '关闭详情' } })
  await click(button(popup, '关闭详情'))
  assert.deepEqual(events, [[false, 'close-press']])
  assert.ok(document.querySelector('[role="dialog"]'))
  saving = false
  await click(button(popup, '关闭详情'))
  assert.equal(document.querySelector('[role="dialog"]'), null)
})

test('MaDrawer setHeader 显式切换样式并替换配置，保留正文、宽度和关闭事件', async t => {
  let drawer
  let closes = 0
  function ControlledDrawer() {
    drawer = compiled.exports.useMaDrawer({ title: '记录详情', description: '查看记录', width: 480 })
    return createElement(MaDrawer, {
      ...drawer.props,
      onOpenChange: (open, details) => {
        if (!open) closes++
        drawer.props.onOpenChange(open, details)
      },
      children: createElement('input', { defaultValue: '保留输入' }),
    })
  }
  await mount(t, ControlledDrawer, {})
  await act(async () => drawer.open())
  const popup = document.querySelector('[role="dialog"]')
  const input = popup.querySelector('input')
  const header = () => popup.querySelector('[data-slot="ma-drawer-header"]')
  assert.equal(header().dataset.variant, 'default')
  await enterValue(input, '未保存的草稿')
  mockDrawerGeometry(popup)
  await act(async () =>
    popup
      .querySelector('[data-slot="ma-drawer-resize-handle"]')
      .dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })),
  )
  assert.equal(popup.style.width, '496px')
  await act(async () => drawer.setHeader({ variant: 'style-1', meta: 0, titleExtra: '草稿' }))
  assert.equal(header().dataset.variant, 'style-1')
  assert.equal(header().querySelector('[data-slot="ma-drawer-header-meta"]').textContent, '0')
  assert.equal(document.getElementById(popup.getAttribute('aria-labelledby')).textContent, '记录详情')
  assert.equal(popup.querySelectorAll('[data-slot="sheet-title"]').length, 1)
  assert.equal(popup.querySelector('input'), input)
  assert.equal(input.value, '未保存的草稿')
  assert.equal(popup.style.width, '496px')
  await act(async () => drawer.setHeader({ variant: 'style-1', meta: '第二条记录' }))
  assert.equal(header().querySelector('[data-slot="ma-drawer-header-title-extra"]'), null)
  await act(async () => drawer.setHeader(undefined))
  assert.equal(header().dataset.variant, 'default')
  assert.equal(header().querySelector('[data-slot="ma-drawer-header-meta"]'), null)
  assert.equal(document.getElementById(popup.getAttribute('aria-describedby')).textContent, '查看记录')
  assert.equal(popup.querySelectorAll('[data-slot="sheet-close"]').length, 1)
  await click(button(popup, '关闭'))
  assert.equal(closes, 1)
  assert.equal(document.querySelector('[role="dialog"]'), null)
})

async function drawerPointer(target, type, options = {}) {
  await act(async () =>
    target.dispatchEvent(
      new dom.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: 500,
        ...options,
      }),
    ),
  )
}

test('MaDrawer 调宽不回写调用方 CSS 宽度，保留输入与 Popup 样式，重开和配置更新恢复初始宽度', async t => {
  const props = {
    open: true,
    title: '可调宽抽屉',
    width: '50%',
    popupProps: { style: state => ({ width: '70%', opacity: state.open ? 1 : 0 }) },
    children: createElement('input', { defaultValue: '初始内容', 'aria-label': '抽屉内容' }),
  }
  const view = await mount(t, MaDrawer, props)
  const popup = () => document.querySelector('[role="dialog"]')
  const handle = () => popup().querySelector('[data-slot="ma-drawer-resize-handle"]')
  mockDrawerGeometry(popup(), 512)
  assert.equal(popup().style.width, '50%')
  assert.equal(handle().getAttribute('role'), 'separator')
  assert.equal(handle().getAttribute('aria-orientation'), 'vertical')
  await enterValue(popup().querySelector('input'), '尚未保存')

  await drawerPointer(handle(), 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  await drawerPointer(document, 'pointerup')
  assert.equal(popup().style.width, '612px')
  assert.equal(handle().getAttribute('aria-valuenow'), '612')
  assert.equal(popup().style.opacity, '1')
  assert.equal(popup().querySelector('input').value, '尚未保存')
  assert.equal(props.width, '50%')
  await view.render({ ...props, title: '更新标题' })
  assert.equal(popup().style.width, '612px')

  await act(async () => handle().dispatchEvent(new dom.MouseEvent('dblclick', { bubbles: true })))
  assert.equal(popup().style.width, '50%')
  assert.equal(popup().querySelector('input').value, '尚未保存')
  await drawerPointer(handle(), 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  await drawerPointer(document, 'pointerup')
  await view.render({ ...props, open: false })
  await view.render(props)
  assert.equal(popup().style.width, '50%')

  mockDrawerGeometry(popup(), 512)
  await drawerPointer(handle(), 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  await view.render({ ...props, width: 640 })
  assert.equal(popup().style.width, '640px')
  assert.equal(document.body.style.cursor, '')
  await view.render({ ...props, width: undefined, resizable: false })
  assert.equal(popup().style.width, '70%')
})

for (const side of ['left', 'right']) {
  test(`MaDrawer ${side} 抽屉从实际宽度拖动，方向键与 Shift、Home/End 遵守边缘方向和范围`, async t => {
    await mount(t, MaDrawer, { defaultOpen: true, side, width: 480 })
    const popup = document.querySelector('[role="dialog"]')
    const handle = popup.querySelector('[data-slot="ma-drawer-resize-handle"]')
    mockDrawerGeometry(popup)
    assert.match(handle.className, side === 'left' ? /-right-4/ : /-left-4/)
    const panel = popup.querySelector('[data-slot="ma-drawer-panel"]')
    assert.ok(panel)
    assert.equal(panel.contains(handle), false)
    assert.match(popup.className, /overflow-visible!/)
    assert.match(panel.className, /overflow-hidden/)
    await drawerPointer(handle, 'pointerdown')
    await drawerPointer(document, 'pointermove', { clientX: 532 })
    await drawerPointer(document, 'pointerup')
    assert.equal(popup.style.width, side === 'left' ? '512px' : '448px')

    const key = async (key, options = {}) =>
      act(async () =>
        handle.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })),
      )
    await key('ArrowLeft')
    assert.equal(popup.style.width, side === 'left' ? '496px' : '464px')
    await key('ArrowRight', { shiftKey: true })
    assert.equal(popup.style.width, side === 'left' ? '560px' : '400px')
    await key('Home')
    assert.equal(popup.style.width, '320px')
    await key('End')
    assert.equal(popup.style.width, `${dom.innerWidth - 32}px`)
    assert.equal(handle.getAttribute('aria-valuemax'), String(dom.innerWidth - 32))
  })
}

test('MaDrawer 未设置 width 时默认宽度不会锁住拖动，双击可恢复默认布局', async t => {
  await mount(t, MaDrawer, { defaultOpen: true })
  const popup = document.querySelector('[role="dialog"]')
  const handle = popup.querySelector('[data-slot="ma-drawer-resize-handle"]')
  mockDrawerGeometry(popup)
  assert.match(popup.className, /w-\[min\(30rem/)
  await drawerPointer(handle, 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 380 })
  await drawerPointer(document, 'pointerup')
  assert.equal(popup.style.width, '600px')
  assert.doesNotMatch(popup.className, /w-\[min\(30rem/)
  await act(async () => handle.dispatchEvent(new dom.MouseEvent('dblclick', { bubbles: true })))
  assert.equal(popup.style.width, '')
  assert.match(popup.className, /w-\[min\(30rem/)
})

test('MaDrawer 外侧手柄仅在主指针按住时进入加长状态，松开、取消和失焦后恢复', async t => {
  const props = { open: true, width: 480 }
  const view = await mount(t, MaDrawer, props)
  const popup = () => document.querySelector('[role="dialog"]')
  const handle = () => popup().querySelector('[data-slot="ma-drawer-resize-handle"]')
  mockDrawerGeometry(popup())
  const isPressed = () => handle().hasAttribute('data-resizing')
  assert.equal(isPressed(), false)
  await drawerPointer(handle(), 'pointerdown', { button: 2 })
  await drawerPointer(handle(), 'pointerdown', { isPrimary: false })
  assert.equal(isPressed(), false)

  await drawerPointer(handle(), 'pointerdown')
  assert.equal(isPressed(), true)
  await drawerPointer(document, 'pointermove', { clientX: 450 })
  assert.equal(isPressed(), true)
  assert.equal(popup().style.width, '530px')
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  assert.equal(popup().style.width, '580px')
  await drawerPointer(document, 'pointerup', { pointerId: 2 })
  assert.equal(isPressed(), true)
  await drawerPointer(document, 'pointerup')
  assert.equal(isPressed(), false)

  await drawerPointer(handle(), 'pointerdown')
  assert.equal(isPressed(), true)
  await drawerPointer(document, 'pointercancel')
  assert.equal(isPressed(), false)
  await drawerPointer(handle(), 'pointerdown')
  assert.equal(isPressed(), true)
  await act(async () => dom.dispatchEvent(new dom.Event('blur')))
  assert.equal(isPressed(), false)

  await drawerPointer(handle(), 'pointerdown')
  await view.render({ ...props, open: false })
  await view.render(props)
  assert.equal(isPressed(), false)
})

test('MaDrawer 调宽仅影响当前实例，不修改 useMaDrawer 配置或其他抽屉', async t => {
  let drawer
  function Drawers() {
    drawer = compiled.exports.useMaDrawer({ width: 560 })
    return createElement('div', null, [
      createElement(MaDrawer, {
        ...drawer.props,
        key: 'first',
        modal: false,
        popupProps: { 'data-drawer': 'first' },
      }),
      createElement(MaDrawer, {
        key: 'second',
        defaultOpen: true,
        width: 640,
        modal: false,
        popupProps: { 'data-drawer': 'second' },
      }),
    ])
  }
  await mount(t, Drawers, {})
  await act(async () => drawer.open())
  const first = () => document.querySelector('[data-drawer="first"]')
  const second = document.querySelector('[data-drawer="second"]')
  mockDrawerGeometry(first(), 560)
  await drawerPointer(first().querySelector('[data-slot="ma-drawer-resize-handle"]'), 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  await drawerPointer(document, 'pointerup')
  assert.equal(first().style.width, '660px')
  assert.equal(second.style.width, '640px')
  assert.equal(drawer.props.width, 560)
  await act(async () => drawer.close())
  await act(async () => drawer.open())
  assert.equal(first().style.width, '560px')
  assert.equal(second.style.width, '640px')
})

test('MaDrawer 调宽过滤非主指针，限制宽度，取消和卸载后还原正文选取及光标', async t => {
  const previousCursor = document.body.style.cursor
  const previousUserSelect = document.body.style.userSelect
  document.body.style.cursor = 'crosshair'
  document.body.style.userSelect = 'text'
  t.after(() => {
    document.body.style.cursor = previousCursor
    document.body.style.userSelect = previousUserSelect
  })
  const view = await mount(t, 'div', { children: createElement(MaDrawer, { defaultOpen: true, width: 480 }) })
  const popup = document.querySelector('[role="dialog"]')
  const handle = popup.querySelector('[data-slot="ma-drawer-resize-handle"]')
  mockDrawerGeometry(popup)
  await drawerPointer(handle, 'pointerdown', { button: 2 })
  await drawerPointer(handle, 'pointerdown', { isPrimary: false })
  await drawerPointer(document, 'pointermove', { clientX: 400 })
  assert.equal(popup.style.width, '480px')
  assert.equal(document.body.style.cursor, 'crosshair')

  await drawerPointer(handle, 'pointerdown', { pointerType: 'touch' })
  assert.equal(document.body.style.userSelect, 'none')
  await drawerPointer(document, 'pointermove', { clientX: 400, pointerId: 2 })
  assert.equal(popup.style.width, '480px')
  await drawerPointer(document, 'pointermove', { clientX: -10000 })
  assert.equal(popup.style.width, `${dom.innerWidth - 32}px`)
  await drawerPointer(document, 'pointercancel', { pointerId: 2 })
  assert.equal(document.body.style.cursor, 'col-resize')
  await drawerPointer(document, 'pointercancel')
  assert.equal(document.body.style.cursor, 'crosshair')
  assert.equal(document.body.style.userSelect, 'text')
  await drawerPointer(document, 'pointermove', { clientX: 10000 })
  assert.equal(popup.style.width, `${dom.innerWidth - 32}px`)

  await drawerPointer(handle, 'pointerdown')
  await drawerPointer(document, 'pointermove', { clientX: 10000 })
  assert.equal(popup.style.width, '320px')
  await view.render({ children: null })
  assert.equal(document.body.style.cursor, 'crosshair')
  assert.equal(document.body.style.userSelect, 'text')
  await drawerPointer(document, 'pointermove', { clientX: -10000 })
})

test('MaDrawer 已拖动宽度在窄视口内收缩，关闭调宽后恢复调用方宽度', async t => {
  const originalViewportWidth = dom.innerWidth
  const originalViewportDescriptor = Object.getOwnPropertyDescriptor(dom, 'innerWidth')
  const props = { open: true, width: 480 }
  const view = await mount(t, MaDrawer, props)
  t.after(() => {
    if (originalViewportDescriptor) Object.defineProperty(dom, 'innerWidth', originalViewportDescriptor)
    else delete dom.innerWidth
  })
  const popup = document.querySelector('[role="dialog"]')
  const handle = popup.querySelector('[data-slot="ma-drawer-resize-handle"]')
  mockDrawerGeometry(popup)
  await act(async () =>
    handle.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })),
  )
  assert.equal(popup.style.width, `${originalViewportWidth - 32}px`)
  await act(async () => {
    Object.defineProperty(dom, 'innerWidth', { configurable: true, value: 280 })
    dom.dispatchEvent(new dom.Event('resize'))
  })
  assert.equal(popup.style.width, '248px')
  assert.equal(handle.getAttribute('aria-valuemin'), '248')
  assert.equal(handle.getAttribute('aria-valuemax'), '248')
  await view.render({ ...props, resizable: false })
  assert.equal(popup.style.width, '480px')
  assert.equal(popup.querySelector('[role="separator"]'), null)
})

for (const props of [{ resizable: false }, { side: 'top' }, { side: 'bottom' }]) {
  test(`MaDrawer ${JSON.stringify(props)} 保留调用方宽度且不显示调宽控件`, async t => {
    await mount(t, MaDrawer, { defaultOpen: true, width: '60%', ...props })
    const popup = document.querySelector('[role="dialog"]')
    assert.equal(popup.style.width, '60%')
    assert.equal(popup.querySelector('[data-slot="ma-drawer-resize-handle"]'), null)
  })
}

for (const [name, Component] of [
  ['MaDialog', MaDialog],
  ['MaDrawer', MaDrawer],
]) {
  test(`${name} 确认快捷键只作用于当前浮层，保留 Popup 事件回调`, async t => {
    const calls = []
    const keyEvents = []
    await mount(t, 'div', {
      children: [
        createElement(
          Component,
          {
            key: 'first',
            defaultOpen: true,
            modal: false,
            disablePointerDismissal: true,
            title: '第一个',
            onOk: () => {
              calls.push('first')
              return false
            },
          },
          createElement('input', { 'data-input': 'first' }),
        ),
        createElement(
          Component,
          {
            key: 'second',
            defaultOpen: true,
            modal: false,
            disablePointerDismissal: true,
            title: '第二个',
            onOk: () => {
              calls.push('second')
              return false
            },
            popupProps: { onKeyDown: event => keyEvents.push(event.key) },
          },
          createElement('input', { 'data-input': 'second' }),
        ),
      ],
    })
    await act(async () =>
      document
        .querySelector('[data-input="second"]')
        .dispatchEvent(
          new dom.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }),
        ),
    )
    assert.deepEqual(calls, ['second'])
    assert.deepEqual(keyEvents, ['Enter'])
  })

  test(`${name} 保留关闭原因和 cancel，命令式关闭遵守事件取消`, async t => {
    const actionsRef = createRef()
    const events = []
    let cancel = true
    await mount(t, Component, {
      defaultOpen: true,
      actionsRef,
      title: `${name}标题`,
      onOpenChange: (open, details) => {
        events.push([open, details.reason])
        if (cancel) details.cancel()
      },
    })
    await act(async () => actionsRef.current.close())
    assert.deepEqual(events, [[false, 'imperative-action']])
    assert.ok(document.querySelector('[role="dialog"]'))
    cancel = false
    await act(async () => actionsRef.current.close())
    assert.equal(document.querySelector('[role="dialog"]'), null)
  })

  test(`${name} 透传带类型 payload 的外部触发器及 Popup、Portal、Backdrop、Close 配置`, async t => {
    const handle = DialogPrimitive.createHandle()
    const target = document.createElement('section')
    document.body.append(target)
    t.after(() => target.remove())
    const view = await mount(t, 'div', {
      children: [
        createElement(DialogPrimitive.Trigger, { key: 'trigger', handle, payload: { title: '载荷内容' } }, '打开'),
        createElement(
          Component,
          {
            key: 'popup',
            handle,
            title: '标题',
            footer: false,
            portalProps: { container: target },
            popupProps: {
              'data-custom-popup': 'yes',
              className: state => (state.open ? 'popup-open' : 'popup-closed'),
            },
            backdropProps: { 'data-custom-backdrop': 'yes', className: state => (state.open ? 'backdrop-open' : '') },
            closeProps: { 'aria-label': '自定义关闭', children: '退出' },
          },
          ({ payload }) => payload?.title,
        ),
      ],
    })
    await click(button(view.container, '打开'))
    assert.match(target.textContent, /载荷内容/)
    assert.ok(target.querySelector('[data-custom-popup="yes"].popup-open'))
    assert.ok(target.querySelector('[data-custom-backdrop="yes"].backdrop-open'))
    assert.equal(button(target, '自定义关闭').textContent, '退出')
    await click(button(target, '自定义关闭'))
    assert.equal(target.querySelector('[role="dialog"]'), null)
  })
}

test('MaProTable 父级传入等价内联配置不会丢失在途响应', async t => {
  const ref = createRef()
  const pending = []
  const renderProps = () => ({
    ref,
    schema: { tableColumns: [{ prop: 'id', label: '编号' }] },
    options: {
      requestOptions: {
        api: params => new Promise(resolve => pending.push({ params, resolve })),
        requestParams: { status: 1 },
      },
    },
  })
  const view = await mount(t, MaProTable, renderProps())
  await act(async () => ref.current.setProTableOptions({ selection: { crossPage: false } }))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  await view.render(renderProps())
  assert.equal(pending.length, 1)
  await act(async () => pending[0].resolve({ list: [{ id: '正常数据' }], total: 1 }))
  assert.match(view.container.textContent, /正常数据/)
  assert.equal(ref.current.getElTableStates().loading, false)
})

test('MaProTable 参数与显式数据源键变化自动加载，只接受最新响应', async t => {
  const ref = createRef()
  const pending = []
  const props = (account, requestKey = 'source-1') => ({
    ref,
    schema: { tableColumns: [{ prop: 'id', label: '编号' }] },
    options: {
      requestOptions: {
        requestKey,
        requestParams: { account },
        api: params => new Promise(resolve => pending.push({ params, resolve })),
      },
    },
  })
  const view = await mount(t, MaProTable, props('A'))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  await view.render(props('B'))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.equal(pending.length, 2)
  assert.equal(pending[1].params.account, 'B')
  await act(async () => pending[1].resolve({ list: [{ id: 'B数据' }], total: 1 }))
  await act(async () => pending[0].resolve({ list: [{ id: 'A旧数据' }], total: 1 }))
  assert.match(view.container.textContent, /B数据/)
  assert.doesNotMatch(view.container.textContent, /A旧数据/)
  await view.render(props('B', 'source-2'))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.equal(pending.length, 3)
  await act(async () => pending[2].resolve({ list: [], total: 0 }))
})

test('MaProTable 归一化导出表单快照并去掉分页，保留列表默认和已提交筛选', async t => {
  const ref = createRef()
  const calls = []
  const view = await mount(t, MaProTable, {
    ref,
    options: {
      searchOptions: { defaultValue: { status: '1', keyword: ' 名称 ' } },
      onSearchSubmit: form => ({ ...form, status: Number(form.status) }),
      onSearchReset: () => ({ status: 0 }),
      requestOptions: {
        autoRequest: false,
        api: params => {
          calls.push(params)
          return { list: [], total: 0 }
        },
        requestParams: { tenant: '固定', cursor: 9, limit: 3 },
        requestPage: { pageName: 'cursor', sizeName: 'limit', size: 20 },
        paramsTransform: params => ({
          ...params,
          ...(typeof params.keyword === 'string' ? { keyword: params.keyword.trim() } : {}),
        }),
      },
    },
    schema: { searchItems: [{ prop: 'status' }, { prop: 'keyword' }] },
  })
  const draft = { status: '2', keyword: ' 新名称 ' }
  assert.deepEqual(ref.current.getRequestParams(draft), { tenant: '固定', status: '2', keyword: '新名称' })
  assert.deepEqual(draft, { status: '2', keyword: ' 新名称 ' })
  assert.deepEqual(ref.current.getRequestParams({}), { tenant: '固定' })
  assert.equal(calls.length, 0)
  await act(async () => ref.current.refresh())
  assert.deepEqual(ref.current.getRequestParams(), { tenant: '固定', status: '1', keyword: '名称' })
  assert.equal(calls[0].cursor, 1)
  assert.equal(calls[0].limit, 20)
  await click(button(view.container, '搜索'))
  assert.equal(ref.current.getRequestParams().status, 1)
  await click(button(view.container, '重置'))
  assert.deepEqual(ref.current.getRequestParams(), { tenant: '固定', status: 0 })
})

test('MaRemoteSelect 默认 URL 请求支持固定参数、分页和标准选项响应', async t => {
  const calls = []
  const view = await mount(t, MaRemoteSelect, {
    url: '/admin/advertiser/options',
    params: { platform: 'QC' },
    request: async config => {
      calls.push(config)
      return { data: { code: 200, data: { items: [{ id: 7, name: '广告主 A' }], total: 1 } } }
    },
  })
  await click(view.container.querySelector('button'))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/admin/advertiser/options')
  assert.deepEqual(calls[0].params, { platform: 'QC', page: 1, page_size: 20 })
  assert.match(document.body.textContent, /广告主 A/)
})

test('MaRemoteSelect 初始值自动请求回显选项', async t => {
  const calls = []
  const view = await mount(t, MaRemoteSelect, {
    url: '/admin/advertiser/options',
    value: 7,
    request: async config => {
      calls.push(config)
      return { data: { code: 200, data: { items: [{ id: 7, name: '已选广告主' }], total: 1 } } }
    },
  })
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  assert.equal(calls[0].params.ids, 7)
  assert.match(view.container.textContent, /已选广告主/)
})

async function settleRemoteSelect() {
  for (let step = 0; step < 3; step++) {
    await act(async () => new Promise(resolve => setTimeout(resolve, 10)))
  }
}

test('MaRemoteSelect 空或部分回显不会循环请求，选择变化后可重新回显', async t => {
  for (const example of [
    { value: 404, multiple: false, items: [] },
    { value: [7, 404], multiple: true, items: [{ id: 7, name: '有效选项' }] },
  ]) {
    await t.test(example.multiple ? '部分命中' : '不存在的选项', async t => {
      const calls = []
      const props = {
        url: '/fixture/options',
        value: example.value,
        multiple: example.multiple,
        request: async config => {
          calls.push(config)
          return { data: { code: 200, data: example.items } }
        },
      }
      const view = await mount(t, MaRemoteSelect, props)
      await settleRemoteSelect()
      await view.render({ ...props })
      await settleRemoteSelect()
      assert.equal(calls.length, 1)
      await view.render({ ...props, value: example.multiple ? [] : null })
      await settleRemoteSelect()
      await view.render(props)
      await settleRemoteSelect()
      assert.equal(calls.length, 2)
    })
  }
})

test('MaRemoteSelect 回显失败只在明确重试时再次请求原回显参数', async t => {
  let echoes = 0
  const calls = []
  const view = await mount(t, MaRemoteSelect, {
    url: '/fixture/options',
    value: 7,
    request: async config => {
      calls.push(config)
      if (config.params.ids !== undefined) {
        echoes++
        if (echoes === 1) throw new Error('回显暂时失败')
        return { data: { code: 200, data: [{ id: 7, name: '已恢复' }] } }
      }
      return { data: { code: 200, data: [] } }
    },
  })
  await settleRemoteSelect()
  assert.equal(echoes, 1)
  await click(view.container.querySelector('button'))
  await settleRemoteSelect()
  assert.match(document.body.textContent, /回显暂时失败/)
  await click(button(document.body, '重试'))
  await settleRemoteSelect()
  assert.equal(echoes, 2)
  assert.equal(calls.at(-1).params.ids, 7)
  assert.equal(calls.at(-1).params.page, undefined)
  assert.match(view.container.textContent, /已恢复/)
})

test('MaRemoteSelect 来源、参数、请求体、客户端和解析方式变化时重新回显', async t => {
  const calls = []
  const response = name => ({ data: { code: 200, data: [{ id: 7, name, alternate: '另一字段' }] } })
  const request = async config => {
    calls.push(config)
    return response(`${config.url}:${config.params.scope}:${config.data.scope}:${config.method}`)
  }
  let props = { url: '/a', value: 7, params: { scope: 'A' }, data: { scope: 'A' }, request }
  const view = await mount(t, MaRemoteSelect, props)
  await settleRemoteSelect()
  let previous = '/a:A:A:get'
  assert.ok(view.container.textContent.includes(previous))
  for (const [changes, expected] of [
    [{ url: '/b' }, '/b:A:A:get'],
    [{ params: { scope: 'B' } }, '/b:B:A:get'],
    [{ data: { scope: 'B' } }, '/b:B:B:get'],
    [{ method: 'post' }, '/b:B:B:post'],
    [
      {
        request: async config => {
          calls.push(config)
          return response('新客户端')
        },
      },
      '新客户端',
    ],
    [{ responseMap: () => ({ items: [{ id: 7, name: '新映射', alternate: '另一字段' }] }) }, '新映射'],
    [{ fieldNames: { value: 'id', label: 'alternate' } }, '另一字段'],
  ]) {
    const count = calls.length
    props = { ...props, ...changes }
    await view.render(props)
    assert.equal(view.container.textContent.includes(previous), false)
    await settleRemoteSelect()
    assert.ok(view.container.textContent.includes(expected))
    assert.equal(calls.length, count + 1)
    previous = expected
  }
  const count = calls.length
  await view.render({ ...props, params: { ...props.params }, data: { ...props.data } })
  await settleRemoteSelect()
  assert.equal(calls.length, count)
  await view.render({ ...props, echo: { url: '/echo', valueParam: 'selected' } })
  await settleRemoteSelect()
  assert.equal(calls.at(-1).url, '/echo')
  assert.equal(calls.at(-1).params.selected, 7)
})

test('MaRemoteSelect 来源或已选值变化会取消旧回显并忽略晚到响应', async t => {
  for (const next of [
    { url: '/b', value: 7 },
    { url: '/a', value: 8 },
  ]) {
    await t.test(next.url === '/b' ? '来源切换' : '选中值切换', async t => {
      const calls = []
      const props = {
        url: '/a',
        value: 7,
        request: config => new Promise(resolve => calls.push({ config, resolve })),
      }
      const view = await mount(t, MaRemoteSelect, props)
      await settleRemoteSelect()
      const old = calls[0]
      await view.render({ ...props, ...next })
      await settleRemoteSelect()
      assert.equal(old.config.signal.aborted, true)
      assert.equal(calls.length, 2)
      await act(async () => calls[1].resolve({ data: { code: 200, data: [{ id: next.value, name: '新选项' }] } }))
      await settleRemoteSelect()
      await act(async () => old.resolve({ data: { code: 200, data: [{ id: 7, name: '旧选项' }] } }))
      await settleRemoteSelect()
      assert.match(view.container.textContent, /新选项/)
      assert.equal(view.container.textContent.includes('旧选项'), false)
    })
  }
})

test('MaRemoteSelect 列表与回显独立加载，保留已选标签及列表分页', async t => {
  const calls = []
  const view = await mount(t, MaRemoteSelect, {
    url: '/fixture/options',
    value: 7,
    request: config => new Promise(resolve => calls.push({ config, resolve })),
  })
  await settleRemoteSelect()
  const echo = calls[0]
  await click(view.container.querySelector('button'))
  await settleRemoteSelect()
  const list = calls.find(call => call.config.params.page === 1)
  assert.ok(list)
  assert.equal(echo.config.signal.aborted, false)
  await act(async () => echo.resolve({ data: { code: 200, data: [{ id: 7, name: '保留标签' }] } }))
  await act(async () =>
    list.resolve({ data: { code: 200, data: { items: [{ id: 8, name: '列表项' }], hasMore: true } } }),
  )
  await settleRemoteSelect()
  assert.match(view.container.textContent, /保留标签/)
  const listbox = document.querySelector('[role="listbox"]')
  assert.ok(listbox)
  await act(async () => listbox.dispatchEvent(new Event('scroll', { bubbles: true })))
  await settleRemoteSelect()
  const next = calls.find(call => call.config.params.page === 2)
  assert.ok(next, '回显不能覆盖列表的下一页状态')
  await act(async () => next.resolve({ data: { code: 200, data: { items: [], hasMore: false } } }))
})

test('MaRemoteSelect 关闭下拉后的列表响应保留最新选中值的标签', async t => {
  const calls = []
  const props = {
    url: '/fixture/options',
    value: 7,
    request: config => new Promise(resolve => calls.push({ config, resolve })),
  }
  const view = await mount(t, MaRemoteSelect, props)
  await settleRemoteSelect()
  await click(view.container.querySelector('button'))
  await settleRemoteSelect()
  const list = calls.find(call => call.config.params.page === 1)
  assert.ok(list)
  await act(async () => calls[0].resolve({ data: { code: 200, data: [{ id: 7, name: '初始标签' }] } }))
  await settleRemoteSelect()
  await click(view.container.querySelector('button'))
  assert.equal(view.container.querySelector('button').getAttribute('aria-expanded'), 'false')
  await view.render({ ...props, value: 8 })
  await settleRemoteSelect()
  const next = calls.find(call => call.config.params.ids === 8)
  assert.ok(next)
  await act(async () => next.resolve({ data: { code: 200, data: [{ id: 8, name: '最新标签' }] } }))
  await settleRemoteSelect()
  await act(async () => list.resolve({ data: { code: 200, data: { items: [], hasMore: false } } }))
  await settleRemoteSelect()
  assert.match(view.container.textContent, /最新标签/)
})

test('MaRemoteSelect 可以作为 MaForm 自定义组件并回写表单值', async t => {
  const ref = createRef()
  const view = await mount(t, MaForm, {
    ref,
    defaultValue: { advertiser_id: null },
    items: [
      {
        prop: 'advertiser_id',
        label: '广告主',
        component: MaRemoteSelect,
        renderProps: {
          url: '/admin/advertiser/options',
          request: async () => ({ data: { code: 200, data: { items: [{ id: 7, name: '表单广告主' }] } } }),
        },
      },
    ],
  })
  await click(view.container.querySelector('button'))
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
  })
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent.includes('表单广告主')))
  assert.equal(ref.current.getValues().advertiser_id, 7)
  await click(view.container.querySelector('[aria-label="清除"]'))
  assert.equal(ref.current.getValues().advertiser_id, null)
})

test('MaDictSelect 从字典读取原始值并默认支持清除', async t => {
  const dictName = 'test-ma-dict-select'
  useDictStore.getState().push(
    dictName,
    [
      { label: '启用', value: 1 },
      { label: '禁用', value: 2 },
    ],
    true,
  )
  const changes = []
  function DictionaryFixture() {
    const [value, setValue] = useState(null)
    return createElement(MaDictSelect, {
      dictName,
      value,
      onChange: nextValue => {
        changes.push(nextValue)
        setValue(nextValue)
      },
    })
  }
  const view = await mount(t, DictionaryFixture, {})
  await click(view.container.querySelector('[data-slot="select-trigger"]'))
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent.includes('启用')))
  assert.deepEqual(changes, [1])
  assert.match(view.container.textContent, /启用/)
  await click(view.container.querySelector('[aria-label="清除"]'))
  assert.deepEqual(changes, [1, null])
  await act(async () => useDictStore.getState().remove(dictName))
})

test('MaForm 声明式 DictSelect 和 Upload 回填模型，公共控件不需要应用上传接口', async t => {
  const dictName = 'test-form-dictionary-upload'
  useDictStore.getState().push(dictName, [{ label: '抖音', value: 'DY' }], true)
  t.after(async () => {
    await act(async () => useDictStore.getState().remove(dictName))
  })
  const values = []
  const pending = []
  const uploaded = []
  function FormFixture() {
    const [model, setModel] = useState({ platform: null, avatar: '' })
    return createElement(MaForm, {
      modelValue: model,
      onModelValueChange: next => {
        setModel(next)
        values.push(next)
      },
      items: [
        { label: '平台', prop: 'platform', render: 'DictSelect', renderProps: { dictName } },
        {
          label: '头像',
          prop: 'avatar',
          render: 'Upload',
          renderProps: {
            listType: 'picture',
            label: '图片',
            accept: 'image/*',
            request: async (file, options) => {
              uploaded.push({ file, options })
              return 'https://images.example.test/uploaded.png'
            },
            onUploadingChange: next => pending.push(next),
          },
        },
      ],
    })
  }
  const view = await mount(t, FormFixture, {})
  const trigger = view.container.querySelector('[data-slot="select-trigger"]')
  assert.ok(trigger.id.endsWith('-platform-0'))
  await click(trigger)
  await click([...document.querySelectorAll('[role="option"]')].find(node => node.textContent.includes('抖音')))
  assert.equal(values.at(-1).platform, 'DY')
  const input = view.container.querySelector('input[type="file"]')
  const file = new File(['image'], 'avatar.png', { type: 'image/png' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  assert.equal(uploaded[0].file, file)
  assert.equal(uploaded[0].options.signal.aborted, false)
  assert.equal(values.at(-1).avatar, 'https://images.example.test/uploaded.png')
  assert.deepEqual(pending, [true, false])
  assert.equal(view.container.querySelector('img').style.width, '40px')
  await click(view.container.querySelector('[aria-label="移除图片"]'))
  assert.equal(values.at(-1).avatar, '')
  await click(view.container.querySelector('[aria-label="清除"]'))
  assert.equal(values.at(-1).platform, null)
})

test('MaUpload 无 Provider 时限制图片并取消卸载后的回填', async t => {
  const task = deferred()
  const changes = []
  const calls = []
  function Standalone({ visible = true }) {
    return visible
      ? createElement(compiled.exports.MaUpload, {
          value: 'https://images.example.test/old.png',
          accept: 'image/*',
          listType: 'picture',
          maxSize: 4,
          onChange: next => changes.push(next),
          request: (file, options) => {
            calls.push(options)
            return task.promise
          },
        })
      : null
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(createElement(Standalone)))
  const input = host.querySelector('input[type="file"]')
  const choose = async file => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  }
  await choose(new File(['a'], 'a.txt', { type: 'text/plain' }))
  await choose(new File(['12345'], 'a.png', { type: 'image/png' }))
  assert.equal(calls.length, 0)
  await choose(new File(['a'], 'a.png', { type: 'image/png' }))
  assert.equal(calls.length, 1)
  await act(async () => root.render(createElement(Standalone, { visible: false })))
  assert.equal(calls[0].signal.aborted, true)
  await act(async () => task.resolve('https://images.example.test/late.png'))
  assert.deepEqual(changes, [])
})

test('MaUpload 默认支持普通文件，显示文件名并可替换、移除', async t => {
  const values = []
  const files = []
  const view = await mount(t, compiled.exports.MaUpload, {
    request: async file => {
      files.push(file)
      return `https://files.example.test/${file.name}`
    },
    onChange: value => values.push(value),
  })
  const input = view.container.querySelector('input[type="file"]')
  assert.equal(input.multiple, false)
  const choose = async file => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  }
  await choose(new File(['pdf'], 'report.pdf', { type: 'application/pdf' }))
  assert.equal(files.length, 1)
  assert.match(view.container.textContent, /report.pdf/)
  assert.equal(view.container.querySelector('img'), null)
  await choose(new File(['zip'], 'archive.zip', { type: 'application/zip' }))
  assert.equal(view.container.querySelectorAll('[role="listitem"]').length, 1)
  assert.doesNotMatch(view.container.textContent, /report.pdf/)
  await click(view.container.querySelector('[aria-label="移除archive.zip"]'))
  assert.equal(values.at(-1), '')
})

test('MaUpload 拖拽区域使用非按钮入口，支持选择、拖放及禁用', async t => {
  const files = []
  const props = {
    triggerType: 'dropzone',
    multiple: true,
    label: '附件',
    accept: '.pdf',
    request: async file => {
      files.push(file.name)
      return `https://files.example.test/${file.name}`
    },
  }
  const view = await mount(t, compiled.exports.MaUpload, props)
  const zone = view.container.querySelector('label')
  const input = zone.querySelector('input[type="file"]')
  assert.equal(view.container.querySelector('button'), null)
  assert.match(zone.textContent, /点击选择或拖拽附件到此处/)
  let selections = 0
  input.addEventListener('click', () => selections++)
  await click(zone)
  assert.equal(selections, 1)
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File(['pdf'], 'selected.pdf', { type: 'application/pdf' })],
  })
  await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  const drop = async name => {
    const event = new dom.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { files: [new File(['data'], name)] } })
    await act(async () => zone.dispatchEvent(event))
  }
  await drop('forbidden.exe')
  assert.match(view.container.textContent, /forbidden.exe：请选择允许的文件类型/)
  await drop('dropped.pdf')
  assert.deepEqual(files, ['selected.pdf', 'dropped.pdf'])
  assert.equal(view.container.querySelectorAll('[role="listitem"]').length, 2)
  await view.render({ ...props, disabled: true })
  assert.equal(input.disabled, true)
  await click(zone)
  await drop('disabled.pdf')
  assert.equal(selections, 1)
  assert.deepEqual(files, ['selected.pdf', 'dropped.pdf'])
  await view.render({ ...props, readOnly: true })
  assert.equal(input.disabled, true)
  await drop('read-only.pdf')
  assert.deepEqual(files, ['selected.pdf', 'dropped.pdf'])
})

test('MaForm 多文件 Upload 以数组回填，支持数量限制和逐项移除', async t => {
  const values = []
  let requests = 0
  function MultipleUploadForm() {
    const [model, setModel] = useState({ files: ['https://files.example.test/existing.pdf'] })
    return createElement(MaForm, {
      modelValue: model,
      onModelValueChange: value => {
        values.push(value)
        setModel(value)
      },
      items: [
        {
          prop: 'files',
          label: '附件',
          render: 'Upload',
          renderProps: {
            multiple: true,
            maxCount: 3,
            accept: '.pdf,.zip',
            request: async file => {
              requests++
              return `https://files.example.test/${file.name}`
            },
          },
        },
      ],
    })
  }
  const view = await mount(t, MultipleUploadForm, {})
  const input = view.container.querySelector('input[type="file"]')
  assert.equal(input.multiple, true)
  const choose = async names => {
    Object.defineProperty(input, 'files', { configurable: true, value: names.map(name => new File(['data'], name)) })
    await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  }
  await choose(['a.pdf', 'b.zip', 'c.pdf'])
  assert.equal(requests, 0)
  assert.match(view.container.textContent, /最多上传 3 个文件/)
  await choose(['a.pdf', 'b.zip'])
  assert.deepEqual(values.at(-1).files, [
    'https://files.example.test/existing.pdf',
    'https://files.example.test/a.pdf',
    'https://files.example.test/b.zip',
  ])
  assert.equal(input.disabled, true)
  await click(view.container.querySelector('[aria-label="移除a.pdf"]'))
  assert.deepEqual(values.at(-1).files, ['https://files.example.test/existing.pdf', 'https://files.example.test/b.zip'])
  assert.equal(input.disabled, false)
})

test('多文件上传失败保留已有和已成功文件，拖放也执行类型校验', async t => {
  const values = []
  const pending = []
  let calls = 0
  const view = await mount(t, compiled.exports.MaUpload, {
    multiple: true,
    defaultValue: ['https://files.example.test/existing.pdf'],
    accept: '.pdf',
    onChange: value => values.push(value),
    onUploadingChange: value => pending.push(value),
    request: async file => {
      calls++
      if (file.name === 'fail.pdf') throw new Error('上传失败')
      return `https://files.example.test/${file.name}`
    },
  })
  const drop = async names => {
    const event = new dom.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { files: names.map(name => new File(['data'], name)) } })
    await act(async () => view.container.firstElementChild.dispatchEvent(event))
  }
  await drop(['forbidden.exe'])
  assert.equal(calls, 0)
  await drop(['ok.pdf', 'fail.pdf', 'not-started.pdf'])
  assert.equal(calls, 2)
  assert.deepEqual(values.at(-1), ['https://files.example.test/existing.pdf', 'https://files.example.test/ok.pdf'])
  assert.match(view.container.textContent, /上传失败/)
  assert.equal(pending.at(-1), false)
})

const { useMaFormDialog, useMaConfirm } = compiled.exports

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function formDialogFixture(options, receive) {
  return function Fixture() {
    const editor = useMaFormDialog(options)
    receive(editor)
    return createElement(
      MaDialog,
      { ...editor.dialogProps, title: '编辑记录', okText: '保存记录' },
      createElement(MaForm, {
        ...editor.formProps,
        key: editor.formKey,
        items: [{ prop: 'name', label: '名称', itemProps: { rules: { required: true, message: '请填写名称' } } }],
      }),
    )
  }
}

test('表单弹窗统一校验、原生提交及按钮提交；失败保留输入并阻止重复保存和关闭', async t => {
  let editor
  let request
  const writes = []
  const errors = []
  const completed = []
  await mount(
    t,
    formDialogFixture(
      {
        defaultValues: () => ({ name: '' }),
        onSubmit: values => {
          writes.push(values.name)
          request = deferred()
          return request.promise
        },
        onSuccess: values => completed.push(values.name),
        onError: error => errors.push(error.message),
      },
      value => {
        editor = value
      },
    ),
  )
  await act(async () => editor.open(undefined))
  await click(button(document, '保存记录'))
  assert.equal(writes.length, 0)
  assert.match(document.body.textContent, /请填写名称/)
  await enterValue(document.querySelector('input'), '保留我的输入')
  await act(async () => {
    button(document, '保存记录').click()
    button(document, '保存记录').click()
  })
  assert.deepEqual(writes, ['保留我的输入'])
  assert.equal(button(document, '保存记录').disabled, true)
  await act(async () => {
    editor.close()
    editor.open(undefined)
    document.querySelector('form').dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
  })
  assert.equal(writes.length, 1)
  assert.equal(editor.dialogProps.open, true)
  await act(async () => request.reject(new Error('服务器拒绝保存')))
  assert.deepEqual(errors, ['服务器拒绝保存'])
  assert.equal(document.querySelector('input').value, '保留我的输入')
  assert.equal(editor.dialogProps.open, true)
  await act(async () => {
    document.querySelector('form').dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
  })
  assert.equal(writes.length, 2)
  await act(async () => request.resolve())
  assert.equal(editor.dialogProps.open, false)
  assert.deepEqual(completed, ['保留我的输入'])
  await act(async () => editor.open(undefined))
  assert.equal(document.querySelector('input').value, '')
})

test('表单弹窗隔离异步回填，加载时可取消，失败和无权限不能提交', async t => {
  let editor
  let allowed = true
  const loads = new Map()
  const errors = []
  const writes = []
  const view = await mount(
    t,
    formDialogFixture(
      {
        defaultValues: () => ({ name: '' }),
        loadValues: (id, signal) => {
          const pending = deferred()
          loads.set(id, { ...pending, signal })
          return pending.promise
        },
        canSubmit: () => allowed,
        onSubmit: values => {
          writes.push(values.name)
        },
        onError: error => errors.push(error.message),
      },
      value => {
        editor = value
      },
    ),
  )
  await act(async () => editor.open('A'))
  assert.equal(button(document, '保存记录').disabled, true)
  assert.equal(button(document, '取消').disabled, false)
  await click(button(document, '取消'))
  assert.equal(loads.get('A').signal.aborted, true)
  await act(async () => editor.open('B'))
  await act(async () => loads.get('B').resolve({ name: 'B' }))
  await act(async () => loads.get('A').resolve({ name: 'A' }))
  assert.equal(document.querySelector('input').value, 'B')
  await enterValue(document.querySelector('input'), '临时修改')
  await act(async () => editor.formProps.ref.current.resetFields())
  assert.equal(document.querySelector('input').value, 'B')
  allowed = false
  await view.render({})
  assert.equal(button(document, '保存记录'), undefined)
  await act(async () =>
    document.querySelector('form').dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })),
  )
  assert.deepEqual(writes, [])
  await click(button(document, '取消'))
  allowed = true
  await act(async () => editor.open('C'))
  await act(async () => loads.get('C').reject(new Error('回填失败')))
  assert.equal(button(document, '保存记录').disabled, true)
  assert.equal(editor.ready, false)
  assert.deepEqual(errors, ['回填失败'])
  await click(button(document, '取消'))
  await act(async () => editor.open('D'))
  await click(button(document, '取消'))
  await act(async () => loads.get('D').reject(new Error('过期失败')))
  assert.deepEqual(errors, ['回填失败'])
})

test('确认 Hook 共用默认弹窗：重复提交被拦截，失败保留，成功关闭，取消不执行', async t => {
  let confirm
  let request
  let writes = 0
  const errors = []
  function Fixture() {
    confirm = useMaConfirm({ onError: error => errors.push(error.message) })
    return createElement(MaDialog, { ...confirm.dialogProps })
  }
  await mount(t, Fixture)
  const options = {
    title: '删除记录',
    description: '确认删除吗？',
    okText: '执行删除',
    onConfirm: () => {
      writes++
      request = deferred()
      return request.promise
    },
  }
  await act(async () => confirm.open(options))
  await click(button(document, '取消'))
  assert.equal(writes, 0)
  await act(async () => confirm.open(options))
  await act(async () => {
    button(document, '执行删除').click()
    button(document, '执行删除').click()
  })
  assert.equal(writes, 1)
  assert.equal(button(document, '取消').disabled, true)
  await act(async () => confirm.open({ ...options, title: '另一条记录' }))
  assert.equal(confirm.dialogProps.title, '删除记录')
  await act(async () => request.reject(new Error('删除失败')))
  assert.equal(confirm.dialogProps.open, true)
  assert.deepEqual(errors, ['删除失败'])
  await click(button(document, '执行删除'))
  await act(async () => request.resolve())
  assert.equal(confirm.dialogProps.open, false)
})

test('MaProTable cancels hidden Activity work and resumes without accepting late data', async t => {
  const ref = createRef()
  const pending = []
  const options = {
    requestOptions: { api: (params, signal) => new Promise(resolve => pending.push({ params, signal, resolve })) },
  }
  const Wrapper = ({ mode }) =>
    createElement(
      Activity,
      { mode },
      createElement(MaProTable, {
        ref,
        options,
        schema: { tableColumns: [{ prop: 'id', label: 'ID' }] },
      }),
    )
  const view = await mount(t, Wrapper, { mode: 'visible' })
  const tick = () =>
    act(async () => {
      await new Promise(resolve => setTimeout(resolve, 15))
    })
  await tick()
  assert.equal(pending.length, 1)
  await view.render({ mode: 'hidden' })
  assert.equal(pending[0].signal.aborted, true)
  await act(async () => pending[0].resolve({ list: [{ id: 'stale-hidden' }], total: 1 }))
  await view.render({ mode: 'visible' })
  await tick()
  assert.equal(pending.length, 2)
  await act(async () => pending[1].resolve({ list: [{ id: 'resumed' }], total: 1 }))
  assert.equal(ref.current.getElTableStates().loading, false)
  assert.match(view.container.textContent, /resumed/)
  assert.doesNotMatch(view.container.textContent, /stale-hidden/)
  await act(async () => {
    void ref.current.refresh()
  })
  assert.equal(pending.length, 3)
  await act(async () => {
    void ref.current.refresh()
  })
  assert.equal(pending[2].signal.aborted, true)
  await act(async () => pending[3].resolve({ list: [], total: 0 }))
})

const activitySettle = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20))
  })
async function mountActivity(t, Component) {
  const view = await mount(t, Activity, { mode: 'visible', children: createElement(Component) })
  return {
    container: view.container,
    render: async mode => {
      await view.render({ mode: mode ?? 'visible', children: mode === null ? null : createElement(Component) })
      await activitySettle()
    },
  }
}

for (const name of ['MaDialog', 'MaDrawer']) {
  test(`Ma Activity: ${name} late success cannot close a different reopened record`, async t => {
    const pending = deferred()
    const closes = []
    function Fixture() {
      const [record, setRecord] = useState('A')
      const [open, setOpen] = useState(true)
      return createElement(
        Fragment,
        null,
        createElement(
          'button',
          {
            onClick: () => {
              setRecord('B')
              setOpen(true)
            },
          },
          'Open record B',
        ),
        createElement(
          compiled.exports[name],
          {
            open,
            title: `Record ${record}`,
            okText: 'Save record',
            closeProps: { 'aria-label': 'Close review overlay' },
            onOpenChange: value => {
              if (!value) closes.push(record)
              setOpen(value)
            },
            onOk: () => pending.promise,
          },
          createElement('input', { value: record, readOnly: true }),
        ),
      )
    }
    await mountActivity(t, Fixture)
    await click(button(document, 'Save record'))
    assert.equal(button(document, 'Save record').disabled, true)
    await click(document.querySelector('button[aria-label="Close review overlay"]'))
    await activitySettle()
    assert.deepEqual(closes, ['A'])
    await click(button(document, 'Open record B'))
    await activitySettle()
    assert.equal(document.querySelector('[role="dialog"] input').value, 'B')
    await act(async () => pending.resolve())
    await activitySettle()
    assert.deepEqual(closes, ['A'])
    assert.equal(document.querySelector('[role="dialog"] input').value, 'B')
    assert.equal(button(document, 'Save record').disabled, false)
  })
}

test('Ma Activity: cached form retains its draft and submits after Activity resumes', async t => {
  let editor
  const writes = []
  function Fixture() {
    editor = compiled.exports.useMaFormDialog({
      defaultValues: () => ({ name: 'Synthetic draft' }),
      onSubmit: values => {
        writes.push(values.name)
        return false
      },
      onError: error => {
        throw error
      },
    })
    return createElement(
      compiled.exports.MaDialog,
      { ...editor.dialogProps, title: 'Edit record', okText: 'Save record' },
      createElement(compiled.exports.MaForm, {
        ...editor.formProps,
        key: editor.formKey,
        items: [{ prop: 'name', label: 'Name', itemProps: { rules: { required: true } } }],
      }),
    )
  }
  const view = await mountActivity(t, Fixture)
  await act(async () => editor.open(undefined))
  await activitySettle()
  await click(button(document, 'Save record'))
  assert.deepEqual(writes, ['Synthetic draft'])
  await view.render('hidden')
  await view.render('visible')
  assert.equal(editor.dialogProps.open, true)
  assert.equal(button(document, 'Save record').disabled, false)
  assert.equal(document.querySelector('[role="dialog"] input').value, 'Synthetic draft')
  await click(button(document, 'Save record'))
  await activitySettle()
  assert.deepEqual(writes, ['Synthetic draft', 'Synthetic draft'])
  assert.equal(editor.dialogProps.open, true)
})

test('Ma Activity: confirmation completed while hidden settles on resume', async t => {
  let confirmation
  const pending = deferred()
  let writes = 0
  function Fixture() {
    confirmation = compiled.exports.useMaConfirm({
      onError: error => {
        throw error
      },
    })
    return createElement(compiled.exports.MaDialog, {
      ...confirmation.dialogProps,
      title: 'Confirm record',
      okText: 'Confirm review',
    })
  }
  const view = await mountActivity(t, Fixture)
  await act(async () =>
    confirmation.open({
      title: 'Confirm record',
      onConfirm: () => {
        writes++
        return pending.promise
      },
    }),
  )
  await click(button(document, 'Confirm review'))
  assert.equal(writes, 1)
  assert.equal(confirmation.dialogProps.loading, true)
  await view.render('hidden')
  await act(async () => pending.resolve())
  await view.render('visible')
  assert.equal(confirmation.dialogProps.open, false)
  assert.equal(confirmation.dialogProps.loading, false)
  await act(async () =>
    confirmation.open({
      title: 'Next record',
      onConfirm: () => {
        writes++
      },
    }),
  )
  assert.equal(button(document, 'Confirm review').disabled, false)
  await click(button(document, 'Confirm review'))
  assert.equal(writes, 2)
})

test('Ma Activity upload: Activity cancellation restores controls and permits a new upload', async t => {
  const pending = deferred()
  const states = []
  let signal
  function Fixture() {
    return createElement(compiled.exports.MaUpload, {
      request: (_file, options) => {
        signal = options.signal
        return pending.promise
      },
      onUploadingChange: value => states.push(value),
    })
  }
  const view = await mountActivity(t, Fixture)
  const input = view.container.querySelector('input[type="file"]')
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['synthetic'], 'review.txt')] })
  await act(async () => input.dispatchEvent(new dom.Event('change', { bubbles: true })))
  assert.equal(view.container.querySelector('button').disabled, true)
  await view.render('hidden')
  assert.equal(signal.aborted, true)
  await act(async () => pending.resolve('/synthetic/review.txt'))
  await view.render('visible')
  assert.deepEqual(states, [true, false])
  assert.equal(view.container.querySelector('button').disabled, false)
  assert.equal(view.container.querySelector('[aria-busy]').getAttribute('aria-busy'), 'false')
  assert.equal(view.container.querySelector('[data-upload-file]'), null)
  const nextInput = view.container.querySelector('input[type="file"]')
  Object.defineProperty(nextInput, 'files', { configurable: true, value: [new File(['new'], 'new.txt')] })
  await act(async () => nextInput.dispatchEvent(new dom.Event('change', { bubbles: true })))
  assert.equal(signal.aborted, false)
  assert.deepEqual(states, [true, false, true, false])
  assert.ok(view.container.querySelector('[data-upload-file]'))
})

for (const control of ['Input', 'Password', 'Textarea', 'Select']) {
  test(`Ma readonly: ${control} read-only controls cannot clear their value`, async t => {
    const ref = createRef()
    function Fixture() {
      return createElement(compiled.exports.MaForm, {
        ref,
        defaultValue: { field: 'synthetic' },
        items: [
          {
            prop: 'field',
            label: 'Read only',
            render: control,
            renderProps: {
              readOnly: true,
              ...(control === 'Select' ? { options: [{ label: 'Synthetic', value: 'synthetic' }] } : {}),
            },
          },
        ],
      })
    }
    const view = await mountActivity(t, Fixture)
    assert.equal(ref.current.getValues().field, 'synthetic')
    if (control !== 'Select') assert.equal(view.container.querySelector('input,textarea').readOnly, true)
    assert.equal(view.container.querySelector('button[aria-label="清除"]'), null)
    assert.equal(ref.current.getValues().field, 'synthetic')
  })
}

test('Ma labels: same field in two forms has distinct controls and matching labels', async t => {
  function Fixture() {
    return createElement(
      Fragment,
      null,
      createElement(compiled.exports.MaForm, {
        defaultValue: { name: 'First' },
        items: [{ prop: 'name', label: 'First form name' }],
      }),
      createElement(compiled.exports.MaForm, {
        defaultValue: { name: 'Second' },
        items: [{ prop: 'name', label: 'Second form name' }],
      }),
    )
  }
  const view = await mountActivity(t, Fixture)
  const [first, second] = view.container.querySelectorAll('input')
  const labels = view.container.querySelectorAll('label')
  assert.notEqual(first.id, second.id)
  assert.equal(labels[0].control, first)
  assert.equal(labels[1].htmlFor, second.id)
  assert.equal(labels[1].control, second)
})

test('MaRemoteSelect retries a canceled second page after Activity resumes', async t => {
  const secondPage = deferred()
  const requests = []
  const request = async config => {
    requests.push(config)
    if (config.params.page === 1) return { data: { items: [{ value: 'one', label: 'First option' }], total: 2 } }
    return secondPage.promise
  }
  function Fixture() {
    return createElement(compiled.exports.MaRemoteSelect, {
      url: '/synthetic/options',
      request,
      pageSize: 1,
      'aria-label': 'Remote review',
    })
  }
  const view = await mountActivity(t, Fixture)
  await click(document.querySelector('button[aria-label="Remote review"]'))
  await activitySettle()
  assert.equal(requests.length, 1)
  assert.match(document.body.textContent, /First option/)
  const list = document.querySelector('[role="listbox"]')
  assert.ok(list)
  await act(async () => list.dispatchEvent(new dom.Event('scroll')))
  await activitySettle()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].params.page, 2)
  await view.render('hidden')
  assert.equal(requests[1].signal.aborted, true)
  await act(async () => secondPage.resolve({ data: { items: [{ value: 'two', label: 'Second option' }], total: 2 } }))
  await view.render('visible')
  assert.equal(requests.length, 2)
  assert.doesNotMatch(document.body.textContent, /正在加载/)
  assert.doesNotMatch(document.body.textContent, /Second option/)
  const resumedList = document.querySelector('[role="listbox"]')
  assert.ok(resumedList)
  await act(async () => resumedList.dispatchEvent(new dom.Event('scroll')))
  await activitySettle()
  assert.equal(requests.length, 3)
  assert.equal(requests[2].params.page, 2)
  assert.match(document.body.textContent, /Second option/)
})

for (const name of ['MaDialog', 'MaDrawer']) {
  test(`${name} ignores old loading, close and error callbacks while the next action runs`, async t => {
    const first = deferred(),
      second = deferred(),
      failures = [],
      contexts = []
    let setOpen, setRecord
    function Fixture() {
      const [open, changeOpen] = useState(true),
        [record, changeRecord] = useState('A')
      setOpen = changeOpen
      setRecord = changeRecord
      return createElement(compiled.exports[name], {
        open,
        title: record,
        okText: 'Save new action',
        onOpenChange: changeOpen,
        onActionError: error => failures.push(error),
        onOk: context => {
          contexts.push(context)
          return record === 'A' ? first.promise : second.promise
        },
      })
    }
    await mountActivity(t, Fixture)
    await click(button(document, 'Save new action'))
    await act(async () => setOpen(false))
    await act(async () => {
      setRecord('B')
      setOpen(true)
    })
    await click(button(document, 'Save new action'))
    await act(async () => {
      contexts[0].setLoading(false)
      contexts[0].close()
      first.reject(new Error('old action error'))
    })
    assert.equal(button(document, 'Save new action').disabled, true)
    assert.deepEqual(failures, [])
    assert.ok(document.querySelector('[role="dialog"]'))
    await act(async () => second.resolve())
    assert.equal(document.querySelector('[role="dialog"]'), null)
  })
}

for (const end of ['resume', 'destroy']) {
  test(`form submission completed during Activity absence: ${end}`, async t => {
    const pending = deferred(),
      successes = [],
      errors = []
    let editor,
      writes = 0
    function Fixture() {
      editor = compiled.exports.useMaFormDialog({
        defaultValues: () => ({ name: 'Draft' }),
        onSubmit: () => {
          writes++
          return pending.promise
        },
        onSuccess: values => successes.push(values),
        onError: error => errors.push(error),
      })
      return createElement(
        MaDialog,
        { ...editor.dialogProps, title: 'Draft', okText: 'Save draft' },
        createElement(MaForm, { ...editor.formProps, items: [{ prop: 'name', label: 'Name' }] }),
      )
    }
    const view = await mountActivity(t, Fixture)
    await act(async () => editor.open(undefined))
    await click(button(document, 'Save draft'))
    assert.equal(writes, 1)
    await view.render(end === 'destroy' ? null : 'hidden')
    await act(async () => pending.resolve())
    assert.deepEqual(successes, [])
    assert.deepEqual(errors, [])
    if (end === 'resume') {
      await view.render('visible')
      assert.equal(editor.saving, false)
      assert.equal(editor.dialogProps.open, false)
      assert.deepEqual(successes, [{ name: 'Draft' }])
      await view.render('hidden')
      await view.render('visible')
      assert.equal(successes.length, 1)
      assert.equal(writes, 1)
    }
  })
}

test('form load canceled by Activity restarts on resume and ignores the old response', async t => {
  const pending = [],
    errors = []
  let editor
  function Fixture() {
    editor = compiled.exports.useMaFormDialog({
      defaultValues: () => ({ name: '' }),
      loadValues: (_data, signal) => {
        const request = deferred()
        pending.push({ ...request, signal })
        return request.promise
      },
      onSubmit: () => false,
      onError: error => errors.push(error),
    })
    return createElement(
      MaDialog,
      { ...editor.dialogProps, title: 'Load', okText: 'Save loaded' },
      createElement(MaForm, { ...editor.formProps, items: [{ prop: 'name', label: 'Name' }] }),
    )
  }
  const view = await mountActivity(t, Fixture)
  await act(async () => editor.open(undefined))
  await view.render('hidden')
  assert.equal(pending[0].signal.aborted, true)
  await view.render('visible')
  assert.equal(pending.length, 2)
  await act(async () => pending[1].resolve({ name: 'Current' }))
  await act(async () => pending[0].resolve({ name: 'Old' }))
  assert.equal(document.querySelector('[role="dialog"] input').value, 'Current')
  assert.equal(editor.ready, true)
  assert.deepEqual(errors, [])
})

test('MaForm explicit IDs and colliding punctuation paths keep distinct labels and error descriptions', async t => {
  const first = createRef(),
    second = createRef()
  function Fixture() {
    return createElement(
      Fragment,
      null,
      createElement(MaForm, {
        ref: first,
        items: [
          { prop: 'a.b', label: 'Nested', itemProps: { rules: { required: true } } },
          { prop: 'a-b', label: 'Hyphen', itemProps: { rules: { required: true } } },
        ],
      }),
      createElement(MaForm, {
        ref: second,
        items: [
          {
            prop: 'a.b',
            label: 'Explicit',
            renderProps: { id: 'explicit-field' },
            itemProps: { rules: { required: true } },
          },
        ],
      }),
    )
  }
  const view = await mountActivity(t, Fixture)
  await act(async () => {
    await first.current.validate()
    await second.current.validate()
  })
  const inputs = [...view.container.querySelectorAll('input')],
    labels = [...view.container.querySelectorAll('label')]
  assert.equal(new Set(inputs.map(input => input.id)).size, 3)
  assert.equal(inputs[2].id, 'explicit-field')
  for (let i = 0; i < inputs.length; i++) {
    assert.equal(labels[i].control, inputs[i])
    assert.ok(document.getElementById(inputs[i].getAttribute('aria-describedby')))
  }
  assert.equal(new Set(inputs.map(input => input.getAttribute('aria-describedby'))).size, 3)
})
