// 音乐接口 /api/mp/*：页面（index.html）的请求在这里转发到 api-enhanced（网易云）。
// 想换接口地址：在 Vercel 项目的环境变量里设置 NCM_API_BASE，然后重新部署。
const BASE = (process.env.NCM_API_BASE || 'https://api-enhanced-ubrb.vercel.app').replace(/\/+$/, '')

class ApiError extends Error {
  constructor(message, status = 502, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function ncm(path, params = {}, cookie) {
  const body = { ...params, randomCNIP: 'true' }
  if (cookie) body.cookie = cookie
  let res
  try {
    // timestamp 用来绕过接口自带的 2 分钟缓存
    res = await fetch(`${BASE}${path}?timestamp=${Date.now()}${Math.random().toString().slice(2, 8)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(9000),
    })
  } catch {
    throw new ApiError('连不上音乐接口，请稍后再试')
  }
  let json
  try {
    json = await res.json()
  } catch {
    throw new ApiError(`音乐接口返回异常（${res.status}），请检查 ${BASE} 是否能打开`)
  }
  if (json.code === 301) throw new ApiError('网易云登录已失效，请重新扫码', 401)
  if (!res.ok) throw new ApiError(json.message || json.msg || `音乐接口请求失败（${res.status}）`)
  return json
}

const https = (u) => (u ? String(u).replace(/^http:\/\//, 'https://') : '')

// 只保留登录需要的 cookie，去掉 Path / Max-Age 等属性
function pickCookie(raw) {
  const keep = {}
  for (const m of String(raw || '').matchAll(/(?:^|;\s*)(MUSIC_U|__csrf|NMTID)=([^;]*)/g)) {
    if (m[2]) keep[m[1]] = m[2]
  }
  return Object.entries(keep).map(([k, v]) => `${k}=${v}`).join('; ')
}

const toTrack = (s) => ({
  platform: 'netease',
  pid: String(s.id),
  title: s.name,
  artist: (s.ar || []).map((a) => a.name).filter(Boolean).join(' / ') || '未知艺人',
  album: s.al?.name || '',
  duration: Math.round((s.dt || 0) / 1000),
  cover: https(s.al?.picUrl),
  vip: s.fee === 1,
})

async function account(cookie) {
  const r = await ncm('/login/status', {}, cookie)
  const p = r.data?.profile
  if (!p) return null
  return { uid: String(p.userId), nickname: p.nickname, avatar: https(p.avatarUrl) }
}

const actions = {
  async 'qr-create'() {
    const r = await ncm('/login/qr/key')
    const key = r.data?.unikey
    if (!key) throw new ApiError('没有拿到二维码，请稍后重试')
    const q = await ncm('/login/qr/create', { key })
    return { key, url: q.data?.qrurl || `https://music.163.com/login?codekey=${key}` }
  },

  async 'qr-check'({ key }) {
    const r = await ncm('/login/qr/check', { key, noCookie: 'true' })
    if (r.code === 800) return { status: 'expired' }
    if (r.code === 801) return { status: 'waiting' }
    if (r.code === 802) return { status: 'scanned' }
    if (r.code !== 803) {
      throw new ApiError(r.message || `扫码登录失败（${r.code ?? '无返回码'}），网易云可能拦截了这次登录`)
    }
    const cookie = pickCookie(r.cookie)
    if (!cookie.includes('MUSIC_U=')) throw new ApiError('扫码成功但没有拿到登录凭证，请重试')
    const profile = await account(cookie).catch(() => null)
    return { status: 'ok', cookie, profile: profile || {} }
  },

  async search({ q, limit, page, auth }) {
    const n = Math.min(Number(limit) || 30, 100)
    const r = await ncm('/cloudsearch', { keywords: String(q || ''), limit: n, offset: n * (Number(page) || 0) }, auth)
    return { tracks: (r.result?.songs || []).map(toTrack) }
  },

  async playlists({ auth }) {
    const me = auth && (await account(auth))
    if (!me) throw new ApiError('网易云登录已失效，请重新扫码', 401)
    const r = await ncm('/user/playlist', { uid: me.uid, limit: 100 }, auth)
    return {
      playlists: (r.playlist || []).map((p) => ({
        id: String(p.id),
        name: p.name,
        cover: https(p.coverImgUrl),
        count: p.trackCount,
        creator: p.creator?.nickname || '',
        mine: String(p.creator?.userId) === me.uid,
      })),
    }
  },

  async playlist({ id, auth }) {
    const [d, t] = await Promise.all([
      ncm('/playlist/detail', { id }, auth),
      ncm('/playlist/track/all', { id, limit: 500 }, auth),
    ])
    const p = d.playlist
    if (!p) throw new ApiError('读不到这个歌单（可能是私密歌单，请先扫码登录）', 404)
    return {
      playlist: {
        id: String(p.id),
        name: p.name,
        cover: https(p.coverImgUrl),
        creator: p.creator?.nickname || '',
        tracks: (t.songs || []).map(toTrack),
      },
    }
  },

  async url({ pid, auth }) {
    let song
    for (const level of ['exhigh', 'standard']) {
      const r = await ncm('/song/url/v1', { id: pid, level }, auth)
      song = r.data?.[0]
      if (song?.url) break
    }
    if (!song?.url) throw new ApiError('没有可用音源（会员 / 版权）', 404, 'no-source')
    return { url: https(song.url), trial: !!song.freeTrialInfo }
  },

  async lyric({ pid, auth }) {
    const r = await ncm('/lyric', { id: pid }, auth)
    return { lyric: r.lrc?.lyric || '' }
  },

  async parse({ text }) {
    let s = String(text || '').trim()
    // 手机分享出来的短链接，先跟随一次跳转
    const short = s.match(/https?:\/\/163cn\.(?:tv|link)\/[A-Za-z0-9]+/)
    if (short) {
      const r = await fetch(short[0], { redirect: 'manual', signal: AbortSignal.timeout(6000) }).catch(() => null)
      s = r?.headers.get('location') || s
    }
    const m = s.match(/playlist(?:\?(?:[^\s#]*&)?id=|\/)(\d+)/) || s.match(/^(\d{5,})$/)
    if (!m) throw new ApiError('没认出歌单链接（目前只支持网易云歌单）', 400)
    return { platform: 'netease', id: m[1] }
  },
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.method !== 'POST') throw new ApiError('只支持 POST', 405)
    const name = String(req.query.action || '')
    if (!Object.prototype.hasOwnProperty.call(actions, name)) throw new ApiError('没有这个接口', 404)
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    if (body.platform === 'qq') throw new ApiError('QQ 音乐接口暂未接入，请使用网易云音乐', 501)
    res.status(200).json({ ok: true, ...(await actions[name](body)) })
  } catch (e) {
    const known = e instanceof ApiError
    res.status(known ? e.status : 500).json({ ok: false, error: known ? e.message : '音乐接口出错了', code: e.code })
  }
}
