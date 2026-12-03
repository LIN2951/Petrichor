/* Independent playback engine for Petrichor Otome Audio.
 * It owns one HTMLAudioElement and never touches the existing music player.
 */
(function (root) {
  'use strict';

  class OtomeAudioPlayer extends EventTarget {
    constructor(store) {
      super();
      this.store = store || root.PetrichorOtomeAudio;
      if (!this.store) throw new Error('请先加载 otome/player-core.js');
      this.audio = new Audio();
      this.audio.preload = 'metadata';
      this.audio.playsInline = true;
      this.queue = [];
      this.index = -1;
      this.current = null;
      this.objectURL = null;
      this.rate = 1;
      this.volume = 1;
      this.repeat = 'off';
      this.ab = null;
      this.sleepTimer = null;
      this.lastSavedAt = 0;
      this.destroyed = false;
      this._bind();
    }

    _emit(type, detail) {
      this.dispatchEvent(new CustomEvent(type, { detail: detail || {} }));
    }

    _bind() {
      const a = this.audio;
      a.addEventListener('play', () => { this._mediaState('playing'); this._emit('state', this.snapshot()); });
      a.addEventListener('pause', () => { this._mediaState('paused'); this._emit('state', this.snapshot()); });
      a.addEventListener('waiting', () => this._emit('buffering', this.snapshot()));
      a.addEventListener('playing', () => this._emit('ready', this.snapshot()));
      a.addEventListener('timeupdate', () => {
        this._checkAB();
        this._saveProgress(false);
        this._emit('time', this.snapshot());
      });
      a.addEventListener('loadedmetadata', () => {
        this._emit('metadata', this.snapshot());
        this._saveProgress(true);
      });
      a.addEventListener('ended', () => {
        if (this.repeat === 'one') { this.seek(0); this.play().catch(() => {}); return; }
        this.next().catch(error => this._emit('error', { message: error.message }));
      });
      a.addEventListener('error', () => {
        if (a.currentSrc) this._emit('error', { message: '音频无法解码或读取失败，请检查文件格式' });
      });
    }

    snapshot() {
      return {
        work: this.current,
        currentTime: Number(this.audio.currentTime) || 0,
        duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
        paused: this.audio.paused,
        rate: this.rate,
        volume: this.volume,
        repeat: this.repeat,
        queueIndex: this.index,
        queueLength: this.queue.length,
        ab: this.ab ? { ...this.ab } : null
      };
    }

    async setQueue(workIds, startIndex) {
      const ids = Array.from(workIds || []).filter(Boolean);
      const works = await Promise.all(ids.map(id => this.store.getWork(id)));
      this.queue = works.filter(Boolean);
      const requested = Number.isInteger(startIndex) ? startIndex : 0;
      this.index = this.queue.length ? Math.max(0, Math.min(this.queue.length - 1, requested)) : -1;
      if (this.index >= 0) await this.loadCurrent();
      else await this.stop();
      this._emit('queue', this.snapshot());
    }

    async load(workId) {
      const work = await this.store.getWork(workId);
      if (!work) throw new Error('找不到这部音声作品');
      const at = this.queue.findIndex(item => item.id === workId);
      if (at < 0) { this.queue = [work]; this.index = 0; }
      else { this.queue[this.index] = work; this.index = at; }
      this.current = work;
      await this._replaceSource(work);
      const saved = await this.store.getProgress(work.id).catch(() => null);
      const resumeAt = saved && saved.seconds > 3 && saved.seconds < (saved.duration || Infinity) - 3 ? saved.seconds : 0;
      if (resumeAt) this.seek(resumeAt);
      this._metadata(work);
      this._emit('trackchange', this.snapshot());
      return this.snapshot();
    }

    async loadCurrent() {
      const work = this.queue[this.index];
      if (!work) return;
      this.current = work;
      await this._replaceSource(work);
      const saved = await this.store.getProgress(work.id).catch(() => null);
      const resumeAt = saved && saved.seconds > 3 && saved.seconds < (saved.duration || Infinity) - 3 ? saved.seconds : 0;
      if (resumeAt) this.seek(resumeAt);
      this._metadata(work);
      this._emit('trackchange', this.snapshot());
    }

    async _replaceSource(work) {
      this.audio.pause();
      if (this.objectURL) root.URL.revokeObjectURL(this.objectURL);
      this.objectURL = await this.store.getAudioURL(work.id);
      this.audio.src = this.objectURL;
      this.audio.playbackRate = this.rate;
      this.audio.volume = this.volume;
      this.audio.load();
    }

    async play() {
      if (!this.current && this.queue.length) await this.loadCurrent();
      if (!this.current) throw new Error('请先选择一部音声作品');
      await this.audio.play();
      return this.snapshot();
    }

    pause() { this.audio.pause(); this._saveProgress(true); return this.snapshot(); }

    async toggle() { return this.audio.paused ? this.play() : this.pause(); }

    seek(seconds) {
      const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
      const target = Math.max(0, Math.min(Number(seconds) || 0, duration || Number.MAX_SAFE_INTEGER));
      try { this.audio.currentTime = target; } catch (_) {}
      this._emit('time', this.snapshot());
      return target;
    }

    setRate(rate) {
      const value = Math.max(0.5, Math.min(3, Number(rate) || 1));
      this.rate = value;
      this.audio.playbackRate = value;
      this._emit('state', this.snapshot());
      return value;
    }

    setVolume(volume) {
      this.volume = Math.max(0, Math.min(1, Number(volume)));
      this.audio.volume = this.volume;
      this._emit('state', this.snapshot());
      return this.volume;
    }

    setRepeat(mode) {
      this.repeat = ['off', 'one', 'all'].includes(mode) ? mode : 'off';
      this._emit('state', this.snapshot());
    }

    setAB(start, end) {
      const a = Math.max(0, Number(start) || 0);
      const b = Math.max(0, Number(end) || 0);
      if (!(b > a + 0.25)) throw new Error('B 点必须晚于 A 点至少 0.25 秒');
      this.ab = { start: a, end: b };
      this.seek(a);
      this._emit('state', this.snapshot());
    }

    clearAB() { this.ab = null; this._emit('state', this.snapshot()); }

    _checkAB() {
      if (this.ab && this.audio.currentTime >= this.ab.end) this.seek(this.ab.start);
    }

    setSleepTimer(minutes) {
      this.clearSleepTimer();
      const value = Number(minutes);
      if (!Number.isFinite(value) || value <= 0) return;
      this.sleepTimer = root.setTimeout(() => {
        this.sleepTimer = null;
        this.pause();
        this._emit('sleep', { stopped: true });
      }, Math.min(value, 24 * 60) * 60000);
    }

    clearSleepTimer() {
      if (this.sleepTimer !== null) root.clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }

    async next() {
      if (!this.queue.length) return;
      let next = this.index + 1;
      if (next >= this.queue.length) {
        if (this.repeat !== 'all') { this.pause(); return; }
        next = 0;
      }
      this.index = next;
      await this.loadCurrent();
      return this.play();
    }

    async previous() {
      if (!this.queue.length) return;
      if (this.audio.currentTime > 3) { this.seek(0); return this.play(); }
      let prev = this.index - 1;
      if (prev < 0) prev = this.repeat === 'all' ? this.queue.length - 1 : 0;
      this.index = prev;
      await this.loadCurrent();
      return this.play();
    }

    async _saveProgress(force) {
      if (!this.current) return;
      const now = Date.now();
      if (!force && now - this.lastSavedAt < 5000) return;
      this.lastSavedAt = now;
      await this.store.saveProgress(this.current.id, this.audio.currentTime, this.audio.duration || 0).catch(() => {});
    }

    _metadata(work) {
      const session = root.navigator && root.navigator.mediaSession;
      if (!session || typeof root.MediaMetadata !== 'function') return;
      try {
        session.metadata = new root.MediaMetadata({
          title: work.title || '未命名音声',
          artist: work.cv || work.artist || '未知声优',
          album: work.series || work.circle || 'Petrichor · 乙女音声',
          artwork: work.cover ? [{ src: work.cover, sizes: '512x512' }] : []
        });
      } catch (_) {}
    }

    _mediaState(state) {
      const session = root.navigator && root.navigator.mediaSession;
      if (!session) return;
      try { session.playbackState = state; } catch (_) {}
      const actions = {
        play: () => this.play().catch(error => this._emit('error', { message: error.message })),
        pause: () => this.pause(),
        previoustrack: () => this.previous().catch(() => {}),
        nexttrack: () => this.next().catch(() => {}),
        seekto: event => { if (event && Number.isFinite(event.seekTime)) this.seek(event.seekTime); }
      };
      Object.keys(actions).forEach(name => { try { session.setActionHandler(name, actions[name]); } catch (_) {} });
    }

    async stop() {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      if (this.objectURL) root.URL.revokeObjectURL(this.objectURL);
      this.objectURL = null;
      this.current = null;
      this.clearAB();
      this.clearSleepTimer();
      this._emit('state', this.snapshot());
    }

    async destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      await this._saveProgress(true);
      await this.stop();
      this.audio.src = '';
      this.audio.load();
      const session = root.navigator && root.navigator.mediaSession;
      if (session) ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'].forEach(name => {
        try { session.setActionHandler(name, null); } catch (_) {}
      });
    }
  }

  root.PetrichorOtomePlayer = OtomeAudioPlayer;
})(typeof window !== 'undefined' ? window : globalThis);
