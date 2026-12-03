# Petrichor · 乙女音声

这是 Petrichor 的独立乙女向 Drama CD / 情景音声模块核心。当前阶段先提供本地音源和字幕数据层，不接管原音乐播放器。

## 数据隔离

- 数据库：`petrichor_otome_audio_v1`
- 对象仓库：`works`、`audio`、`subtitles`、`progress`
- 不读取、不修改原音乐数据库 `petrichor_music_v1`、`petrichor_music_accounts_v1`。
- 删除作品只删除本模块自己的作品、音频、进度和字幕记录。

## 当前核心接口

加载脚本后使用 `window.PetrichorOtomeAudio`：

- `importFiles(files, onProgress)`：导入本地音频文件
- `listWorks()` / `getWork(id)` / `updateWork(id, patch)`
- `getAudioURL(id)`：读取音频并创建临时播放 URL
- `window.PetrichorOtomePlayer`：独立播放引擎，支持队列、断点续播、倍速、音量、单曲/列表循环、AB 循环、睡眠定时、Media Session 锁屏控制
- `saveProgress(id, seconds, duration)` / `getProgress(id)`
- `parseSubtitle(text, 'srt' | 'vtt' | 'lrc')`
- `saveSubtitle(id, name, cues, language)` / `listSubtitles(id)`
- `translateCues(cues, translator, options)`：保留时间轴，分批翻译文本
- `exportSRT(cues)`

## 接入边界

1. UI 和桌面入口需在 Petrichor 当前打包入口中单独注册，不能复用 `music` app id。
2. AI 翻译应通过 Petrichor 已配置的模型/API 设置提供 translator 适配器；本核心不保存 API Key。
3. DLsite 账号连接目前只预留适配层。只有在确认官方公开授权/API 文档后才能实现真实登录、订单和音声同步；不采集账号密码、不模拟网页登录、不绕过 DRM。
4. 后台播放、锁屏控制、音频焦点和 Android WebView 生命周期需要集成后单独实测。
