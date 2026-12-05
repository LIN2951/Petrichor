// 手机浏览器会回收后台网页，切回来时整页重载。这里记住离开前的位置，让重载后回到原处。
(function () {
  var KEY = 'petrichor_resume_v1'
  var HOUR = 3600 * 1000
  function read(k) {
    try { return JSON.parse(localStorage.getItem(k) || 'null') } catch (e) { return null }
  }
  var state = read(KEY) || {}
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch (e) {}
  }

  var away = state.seenAt ? Date.now() - state.seenAt : Infinity
  var recent = away < 12 * HOUR
  var lock = read('petrichor_lockscreen_v1') || {}
  // 把以前的自动锁定时间一次性改成「仅启动时」，切回后台的应用不再回到锁屏；之后在设置里改了就按设置来
  try {
    if (!localStorage.getItem('petrichor_autolock_migrated')) {
      if (typeof lock.autoLockSec === 'number' && lock.autoLockSec >= 0) {
        lock.autoLockSec = -1
        localStorage.setItem('petrichor_lockscreen_v1', JSON.stringify(lock))
      }
      localStorage.setItem('petrichor_autolock_migrated', '1')
    }
  } catch (e) {}
  var sec = typeof lock.autoLockSec === 'number' ? lock.autoLockSec : -1
  // 免锁时间跟随「自动锁定」设置：立即 = 照常锁；N 分钟 = N 分钟内免锁；仅启动时 = 12 小时内免锁
  var limit = sec < 0 ? 12 * HOUR : sec * 1000
  window.__prResume = {
    app: recent && typeof state.app === 'string' ? state.app : null,
    conv: recent && typeof state.conv === 'string' ? state.conv : null,
    // 手动锁屏或离开时已经锁着的，重载后仍然锁着
    unlocked: state.locked === false && away < limit
  }
  window.__prSave = function (k, v) {
    // 恢复用的对话只反映当前状态：退回列表或离开聊天后，再进来不会又跳回旧对话
    if (k === 'conv' && !v) window.__prResume.conv = null
    if (k === 'app' && v !== 'chat') window.__prResume.conv = null
    if (state[k] === v) return
    state[k] = v
    state.seenAt = Date.now()
    write()
  }
  function touch() {
    state.seenAt = Date.now()
    write()
  }
  // 只在「离开」的那一刻记时间；停留在页面上时定时更新，应对来不及触发事件就被杀掉的情况
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') touch()
    else setTimeout(touch, 1000)
  })
  window.addEventListener('pagehide', function () {
    if (document.visibilityState === 'visible') touch()
  })
  setInterval(function () { if (document.visibilityState === 'visible') touch() }, 15000)
})()
