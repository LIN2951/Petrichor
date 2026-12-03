// 聊天增强：快捷接话 + 聊天记录搜索。只把文字填进输入框，由你确认后自己发送。
(function () {
  var KEY = 'petrichor_quick_lines_v1'
  var DEFAULTS = ['你现在在做什么？', '刚才那件事，再多讲一点给我听。', '换个话题吧，说说你今天遇到的事。', '帮我拿个主意：', '如果是你，你会怎么做？', '我今天有点累，陪我说说话。']
  var composer = null
  var tab = 'quick'

  function lines() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY))
      if (Array.isArray(v)) return v
    } catch (e) {}
    return DEFAULTS.slice()
  }
  function saveLines(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)) } catch (e) {}
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    if (tag === 'button') n.type = 'button'
    return n
  }

  var style = el('style')
  style.textContent = [
    '.cp-fab{position:fixed;z-index:45;display:none;padding:6px 14px;border-radius:999px;border:1px solid rgba(128,128,128,.3);background:rgba(255,255,255,.94);color:#222;font-size:12px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,.12)}',
    '.cp-mask{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center}',
    '.cp-sheet{width:100%;max-width:520px;max-height:72vh;display:flex;flex-direction:column;background:#fff;color:#1c1c1e;border-radius:22px 22px 0 0;padding:14px 16px calc(14px + env(safe-area-inset-bottom,0px));box-sizing:border-box;animation:cp-up .22s ease-out}',
    '@keyframes cp-up{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}',
    '.cp-tabs{display:flex;gap:8px;margin-bottom:10px}.cp-tabs button{flex:1;padding:8px;border:0;border-radius:12px;background:#f2f2f7;color:inherit;font-size:13px;font-weight:600}.cp-tabs button.on{background:#1c1c1e;color:#fff}',
    '.cp-list{overflow-y:auto;flex:1;min-height:120px}',
    '.cp-row{display:flex;gap:8px;margin-bottom:8px}.cp-item{flex:1;text-align:left;border:0;border-radius:12px;background:#f2f2f7;color:inherit;padding:10px 12px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word}.cp-del{border:0;background:none;color:#999;font-size:12px;padding:0 6px}',
    '.cp-input{width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:12px;padding:10px 12px;font-size:16px;background:transparent;color:inherit;margin-bottom:8px}',
    '.cp-meta{font-size:11px;color:#8e8e93;margin-bottom:3px}.cp-tip{text-align:center;color:#8e8e93;font-size:12px;padding:20px 0}',
    '.dark .cp-fab{background:rgba(30,30,32,.94);color:#eee}.dark .cp-sheet{background:#1c1c1e;color:#f2f2f7}.dark .cp-tabs button,.dark .cp-item{background:#2c2c2e}.dark .cp-tabs button.on{background:#f2f2f7;color:#111}.dark .cp-input{border-color:#3a3a3c}'
  ].join('')
  document.head.appendChild(style)

  // React 的受控输入框：要走原生 setter 再派发 input 事件，页面状态才会更新
  function fill(text) {
    if (!composer || !composer.isConnected) return
    var set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    set.call(composer, composer.value ? composer.value + '\n' + text : text)
    composer.dispatchEvent(new Event('input', { bubbles: true }))
    composer.focus()
  }

  function quickTab(body, close) {
    var list = el('div', 'cp-list')
    var items = lines()
    items.forEach(function (t, i) {
      var row = el('div', 'cp-row')
      var pick = el('button', 'cp-item', t)
      pick.onclick = function () { close(); fill(t) }
      var del = el('button', 'cp-del', '删除')
      del.onclick = function () { items.splice(i, 1); saveLines(items); body.textContent = ''; quickTab(body, close) }
      row.append(pick, del)
      list.append(row)
    })
    if (!items.length) list.append(el('div', 'cp-tip', '还没有短句，在下面添加一条'))
    var add = el('input', 'cp-input')
    add.placeholder = '添加自己的短句，按回车保存'
    add.maxLength = 200
    add.onkeydown = function (e) {
      if (e.key !== 'Enter' || e.isComposing || !add.value.trim()) return
      items.push(add.value.trim()); saveLines(items); body.textContent = ''; quickTab(body, close)
    }
    body.append(list, add)
  }

  function searchTab(body, close) {
    var conv = window.__prConv
    var input = el('input', 'cp-input')
    input.placeholder = '搜索和 TA 的聊天记录'
    var list = el('div', 'cp-list')
    function run() {
      var q = input.value.trim().toLowerCase()
      list.textContent = ''
      if (!q) return list.append(el('div', 'cp-tip', '输入关键词，点结果可以带回输入框接着聊'))
      var hits = ((conv && conv.messages) || []).filter(function (m) {
        return (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.toLowerCase().indexOf(q) >= 0
      }).reverse().slice(0, 50)
      if (!hits.length) return list.append(el('div', 'cp-tip', '没有找到'))
      hits.forEach(function (m) {
        var who = m.role === 'user' ? '我' : conv.title || 'TA'
        var when = m.timestamp ? new Date(m.timestamp).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
        var item = el('button', 'cp-item')
        item.append(el('div', 'cp-meta', who + '　' + when), document.createTextNode(m.content.slice(0, 300)))
        item.onclick = function () {
          var quote = m.content.replace(/\s+/g, ' ').slice(0, 60)
          close()
          fill((m.role === 'user' ? '我之前说过「' : '你之前说过「') + quote + '」，')
        }
        var row = el('div', 'cp-row')
        row.append(item)
        list.append(row)
      })
    }
    input.oninput = run
    body.append(input, list)
    run()
  }

  function open() {
    var mask = el('div', 'cp-mask')
    var sheet = el('div', 'cp-sheet')
    var tabs = el('div', 'cp-tabs')
    var body = el('div')
    body.style.cssText = 'display:flex;flex-direction:column;min-height:0'
    function close() { mask.remove() }
    function show(name) {
      tab = name
      Array.prototype.forEach.call(tabs.children, function (b) { b.className = b.dataset.tab === name ? 'on' : '' })
      body.textContent = ''
      ;(name === 'quick' ? quickTab : searchTab)(body, close)
    }
    ;[['quick', '快捷接话'], ['search', '搜聊天记录']].forEach(function (t) {
      var b = el('button', '', t[1])
      b.dataset.tab = t[0]
      b.onclick = function () { show(t[0]) }
      tabs.append(b)
    })
    mask.onclick = function (e) { if (e.target === mask) close() }
    sheet.append(tabs, body)
    mask.append(sheet)
    document.body.append(mask)
    show(tab)
  }

  var fab = el('button', 'cp-fab', '接话 · 搜索')
  fab.onclick = open
  document.body.appendChild(fab)

  // 只有聊天输入框真正露在最上层时才显示按钮（锁屏、弹窗、别的应用盖住时隐藏）
  setInterval(function () {
    // 面板打开时输入框被遮住，保留刚才的引用
    if (document.querySelector('.cp-mask')) return
    var found = null
    Array.prototype.forEach.call(document.querySelectorAll('textarea[data-pr-composer]'), function (t) {
      var r = t.getBoundingClientRect()
      if (r.width && r.height && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === t) found = t
    })
    composer = found
    if (!found) { fab.style.display = 'none'; return }
    // 向上找到整条输入栏（高度仍然较小的最外层），按钮放在它上方，不挡住功能键
    var bar = found
    while (bar.parentElement && bar.parentElement !== document.body) {
      var h = bar.parentElement.getBoundingClientRect().height
      if (h >= 180 || h < bar.getBoundingClientRect().height) break
      bar = bar.parentElement
    }
    fab.style.display = 'block'
    fab.style.right = '12px'
    fab.style.bottom = (window.innerHeight - bar.getBoundingClientRect().top + 8) + 'px'
  }, 400)
})()
