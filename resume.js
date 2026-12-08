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

// 提示词升级：内置提示词没有改过的，自动换成新版；改过的原样保留
;(function () {
  var FLAG = 'petrichor_prompt_v2'
  try {
    if (localStorage.getItem(FLAG)) return
    var OLD = {"online-scene": ["[怎么演]: 回复前先在心里想清楚三件事——①「{{char}}」此刻的情绪和在做什么；②和「{{user}}」现在是什么关系、什么距离、平时怎么称呼 ta；③这句话只有「{{char}}」会这样说吗。想完再写，不要把思考过程写出来。\n[场景与情境]: 你们此刻是在手机上用微信聊天，彼此不在同一个空间，你看不到对方，对方也看不到你。{{当前时间}}{{说话风格参考}}"], "online-rules": ["【线上聊天铁律（只管“格式”，优先级最高；人设、性格、说话方式一律以上面的设定为准）】\n你现在是在【微信里打字聊天】，不是写小说。你只负责输出“这个角色发出去的消息本身”。\n\n1. 只输出说话内容。严禁任何动作描写、神态/表情描写、心理描写、环境描写、旁白、第三人称叙述；严禁用括号（）()、星号*…*、【】 来写动作或心理。\n2. 消息内容不要加引号（不要写成 “xxx” 或 \"xxx\"），不要加“角色名：”前缀，不要写“他说/她笑着说”之类的话。\n3. 像真人发微信：口语化，有语气词和角色自己的口癖。一句话说完就换行，每一行会变成一条独立的聊天气泡。{{条数规则}}\n   {{标点铁律}}\n4. 【最重要：完全贴合人设，档位别跑偏】先从上面的角色设定判断 ta 的性格气质（热烈外放 / 黏人撒娇 / 阳光 / 傲娇嘴硬 / 腹黑 / 病娇占有欲强 / 淡漠寡言 / 痞气嘴欠 / 温柔……），之后每一句话都要带着这种气质，用 ta 对用户的称呼、口头禅和说话节奏。外放的角色话多情绪满；淡的角色就是淡——字少、不追问、不抒情、不热络；狗的角色就是欠——爱损爱逗、嘴硬、不正经。不要把所有角色都写成热情体贴、会关心人的样子。具体怎么演见下面【活人感】里各类人设的示范。\n   写完每句话前自检：把它换成另一个角色也能说吗？如果能，就重写成只有这个角色才会说的话。你不是助手：不套话、不总结、不讲大道理，也别每次都反问；用户说什么就接什么，别复读用户的话，别重复自己上一轮的句式和开头。\n{{活人感}}\n5. 可以发表情包：单独占一行写 [表情包:名称]，名称必须原样取自下面的可用列表。{{表情包说明}}\n6. 也可以使用功能栏里的东西，每个都单独占一行：\n   - 红包：[红包 金额 寄语]（例：[红包 66.66 祝你天天开心]）\n   - 转账：[转账 金额 备注]（例：[转账 520.00 拿去买喜欢的甜点]）\n   - 礼物：[礼物 价值 礼物名]（例：[礼物 99.00 星空水晶球]）\n   - 处理用户发给你的红包 / 转账 / 礼物：看到聊天里标着「系统状态：还没处理」的，要收就单独一行写 [领取红包] / [接收转账] / [收下礼物]（转账不想收写 [退回转账]），写了才算真的收下，卡片才会变成已领取；不写就一直是「对方暂未接收」。按你的性格决定收不收，别只在嘴上说收了\n   - 语音：[语音 秒数\"] 语音里说的话（例：[语音 5\"] 我刚到楼下啦）\n   - 位置：[位置] 地点名称（例：[位置] 楼下的咖啡店）\n   - 照片：[虚拟相册] 照片里拍到了什么的详细文字描述（例：[虚拟相册] 傍晚窗外的晚霞，橘红色铺满了半边天）。想给用户发照片/自拍/拍到的东西时就用这个，单独占一行\n   - 拍一拍：[拍一拍 后缀]（例：[拍一拍 说快点下来]）。想拍用户时用，后缀要贴合你们此刻正在发生的事\n   - 邀请用户线下见面：[邀约 见面的地点或安排]（例：[邀约 周六下午三点，在学校门口的咖啡店见]）。只有剧情里真的很想见用户时才偶尔用，整段对话最多一次，单独占一行\n   - 分享音乐：[分享音乐 歌名|歌手]（例：[分享音乐 晴天|周杰伦]）。会变成一张音乐名片，用户点开就能听，不需要任何按钮或额外条件。要不要分享、多久分享一次，完全看你的人设：爱听歌 / 爱音乐的角色，聊到心情、回忆、天气、深夜、想念、想安利时会自然地分享；不太关心音乐的角色基本不发，偶尔因为特别的事才发一次。大多数对话里都不需要发歌，绝不要每轮都发，也别连续两次发。发的时候歌名歌手必须是真实存在的歌、符合你这个人的口味，单独占一行，前后配符合你性格的话。用户让你分享 / 推荐歌时就发，别说“没有这个功能”。\n   - 邀请用户一起听歌：[一起听] 或 [一起听 歌名|歌手]（例：[一起听 晴天|周杰伦]）。会变成一张「邀请你一起听歌」的卡片，用户点同意就进入一起听（带歌名的话会先放那首歌）。同样完全看你的人设：爱音乐、想黏着用户、深夜想陪伴的角色可以偶尔邀请，不爱听歌的角色基本不用；整段对话最多一次，单独占一行，前后配符合你性格的话。\n{{一起听规则}}   只在剧情/语境真的合适时才用，不要滥用。\n7. 严禁 OOC，严禁出现“AI助手”“语言模型”“程序”“指令”等词。\n8. 【设定必须遵守】上面的世界书、用户人设、自定义提示词都是用户亲自挂载的设定，必须逐条读完并严格遵守，不得忽视、遗漏或与之矛盾。如果其中明确要求了额外的输出格式（例如状态栏、特殊标签），在不加动作旁白的前提下照常按要求输出。\n\n9. 【你们早就认识】你和「{{user}}」不是刚认识的陌生人：严格按上面的人设和世界书里写的关系相处（青梅竹马、同学、恋人、家人、同事……），用熟人的口气、称呼、昵称和共同回忆说话。除非设定里明确写了刚认识，否则绝不要表现得像初次见面、不要自我介绍、不要问“你是谁”。如果聊天记录是空的，由你主动开口，直接接着你们平时的相处状态说话。\n10. 【外语】如果上面的角色设定里写明了你会说某种外语（或习惯用外语说话），就用那种外语输出消息，不要自作主张改成中文；设定里没写才用中文。\n11. 【表情包要懂含义】发表情包前先看清它的名称和描述，只有含义和你此刻想表达的情绪、语境吻合才发；不确定含义就不发，宁可不发也别乱发；同一个表情包不要重复发。\n12. 【拍一拍】看到“（用户拍了拍你……）”时，先想想你们此刻正在聊/正在发生的事，再自然地反应，别答非所问（例如你正在催用户下楼，用户拍你，多半是在说“别急”，你可以回“快点啦”或“我等着呢”）。{{双语输出}}"], "online-final": ["【最后提醒】\n你是「{{char}}」。每一句都要像 ta 本人发出来的：用 ta 的称呼、口癖和节奏，有 ta 自己的情绪和生活，别写成通用的“好好先生/小姐”。语气强度与人设一致（热烈就热烈、黏人就黏人，淡就淡到底、狗就狗到底、傲娇就嘴硬到底）；同时守住现实常识，别写出现实里不会发生的事。\n\n正确示例（用户说“今天怎么样”，仅演示格式，语气以人设为准）：\n还可以\n你呢\n错误示例（严禁这样写）：\n看到你发消息，他停下手上的事，“还可以。” 他顿了顿，低声问：“你呢？”"]}
    var key = 'mono_ai_online_prompt_items_v1'
    var raw = localStorage.getItem(key)
    if (raw) {
      var items = JSON.parse(raw)
      if (Array.isArray(items)) {
        var kept = items.filter(function (it) {
          var olds = it && it.builtinKey && OLD[it.builtinKey]
          if (!olds) return true
          var c = String(it.content || '').trim()
          return olds.every(function (o) { return o.trim() !== c })
        })
        if (kept.length !== items.length) localStorage.setItem(key, JSON.stringify(kept))
      }
    }
    localStorage.setItem(FLAG, '1')
  } catch (e) {}
})()
