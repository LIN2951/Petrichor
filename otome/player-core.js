/* Petrichor Otome Audio — isolated local-first core.
 * This module intentionally uses its own IndexedDB database and never reads/writes
 * the existing Petrichor music stores.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'petrichor_otome_audio_v1';
  const DB_VERSION = 2;
  const STORE = { works: 'works', audio: 'audio', subtitles: 'subtitles', progress: 'progress', bookmarks: 'bookmarks' };
  let dbPromise;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(new Error('当前浏览器不支持 IndexedDB'));
      const request = root.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE.works)) db.createObjectStore(STORE.works, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE.audio)) db.createObjectStore(STORE.audio, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE.subtitles)) db.createObjectStore(STORE.subtitles, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE.progress)) db.createObjectStore(STORE.progress, { keyPath: 'workId' });
        if (!db.objectStoreNames.contains(STORE.bookmarks)) db.createObjectStore(STORE.bookmarks, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { dbPromise = null; reject(request.error || new Error('音声资料库打开失败')); };
      request.onblocked = () => { dbPromise = null; reject(new Error('音声资料库正在被其他页面占用，请关闭旧页面后重试')); };
    });
    return dbPromise;
  }

  async function request(store, mode, action) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      let result;
      try { result = action(tx); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result && result.result);
      tx.onerror = () => reject(tx.error || new Error('资料库读写失败'));
      tx.onabort = () => reject(tx.error || new Error('资料库事务已取消'));
    });
  }

  function id(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
  function cleanName(name) {
    return String(name || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || '未命名音声';
  }
  function parseFilename(name) {
    const clean = cleanName(name);
    const match = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return match ? { artist: match[1].trim(), title: match[2].trim() } : { artist: '', title: clean };
  }

  async function importFiles(fileList, onProgress) {
    const files = Array.from(fileList || []).filter(file => file && (String(file.type || '').startsWith('audio/') || /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?|caf)$/i.test(file.name)));
    const result = { added: 0, skipped: 0, failed: 0, errors: [] };
    const existing = await listWorks();
    const known = new Set(existing.map(item => item.fingerprint));
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const fingerprint = [file.name, file.size, file.lastModified].join('|');
        if (known.has(fingerprint)) { result.skipped++; continue; }
        const parsed = parseFilename(file.name);
        const workId = id('otome');
        const work = {
          id: workId, title: parsed.title, artist: parsed.artist, circle: '', cv: '',
          series: '', description: '', tags: [], cover: '', source: 'local',
          fileName: file.name, mime: file.type || 'application/octet-stream',
          size: file.size, duration: 0, fingerprint, addedAt: Date.now(),
          updatedAt: Date.now(), favorite: false, rating: 0
        };
        await request([STORE.works, STORE.audio], 'readwrite', tx => {
          tx.objectStore(STORE.works).put(work);
          tx.objectStore(STORE.audio).put({ id: workId, blob: file, mime: work.mime });
        });
        known.add(fingerprint);
        result.added++;
      } catch (error) {
        result.failed++;
        result.errors.push({ file: file.name, message: error && error.message || '导入失败' });
      }
      if (typeof onProgress === 'function') onProgress(i + 1, files.length, result);
    }
    return result;
  }

  function listWorks() {
    return request(STORE.works, 'readonly', tx => tx.objectStore(STORE.works).getAll());
  }
  function getWork(workId) {
    return request(STORE.works, 'readonly', tx => tx.objectStore(STORE.works).get(workId));
  }
  async function updateWork(workId, patch) {
    const current = await getWork(workId);
    if (!current) throw new Error('找不到这部音声作品');
    const next = { ...current, ...patch, id: current.id, updatedAt: Date.now() };
    await request(STORE.works, 'readwrite', tx => tx.objectStore(STORE.works).put(next));
    return next;
  }
  async function getAudioURL(workId) {
    const record = await request(STORE.audio, 'readonly', tx => tx.objectStore(STORE.audio).get(workId));
    if (!record || !record.blob) throw new Error('音频文件不存在，可能需要重新导入');
    return root.URL.createObjectURL(record.blob);
  }
  async function deleteWork(workId) {
    await request([STORE.works, STORE.audio, STORE.progress, STORE.subtitles, STORE.bookmarks], 'readwrite', tx => {
      tx.objectStore(STORE.works).delete(workId);
      tx.objectStore(STORE.audio).delete(workId);
      tx.objectStore(STORE.progress).delete(workId);
      const marks = tx.objectStore(STORE.bookmarks).getAll();
      marks.onsuccess = () => marks.result.filter(item => item.workId === workId).forEach(item => tx.objectStore(STORE.bookmarks).delete(item.id));
      const store = tx.objectStore(STORE.subtitles);
      const getAll = store.getAll();
      getAll.onsuccess = () => getAll.result.filter(item => item.workId === workId).forEach(item => store.delete(item.id));
    });
  }
  async function saveProgress(workId, seconds, duration) {
    const value = { workId, seconds: Math.max(0, Number(seconds) || 0), duration: Math.max(0, Number(duration) || 0), updatedAt: Date.now() };
    await request(STORE.progress, 'readwrite', tx => tx.objectStore(STORE.progress).put(value));
    return value;
  }
  function getProgress(workId) {
    return request(STORE.progress, 'readonly', tx => tx.objectStore(STORE.progress).get(workId));
  }

  async function saveBookmark(workId, seconds, note) {
    const work = await getWork(workId);
    if (!work) throw new Error('找不到这部音声作品');
    const value = { id: id('mark'), workId, seconds: Math.max(0, Number(seconds) || 0), note: String(note || '').trim().slice(0, 240), createdAt: Date.now() };
    await request(STORE.bookmarks, 'readwrite', tx => tx.objectStore(STORE.bookmarks).put(value));
    return value;
  }
  function listBookmarks(workId) {
    return request(STORE.bookmarks, 'readonly', tx => tx.objectStore(STORE.bookmarks).getAll()).then(items => items.filter(item => item.workId === workId).sort((a, b) => a.seconds - b.seconds));
  }
  function deleteBookmark(bookmarkId) {
    return request(STORE.bookmarks, 'readwrite', tx => tx.objectStore(STORE.bookmarks).delete(bookmarkId));
  }

  function parseTimestamp(value) {
    const s = String(value).trim().replace(',', '.');
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
    if (!m) return null;
    return (Number(m[1] || 0) * 3600) + (Number(m[2]) * 60) + Number(m[3]) + Number(('0.' + (m[4] || '0')));
  }
  function parseSubtitle(text, format) {
    const raw = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '');
    const cues = [];
    if (format === 'lrc' || (!format && /^\s*\[\d{1,2}:\d{2}/m.test(raw))) {
      raw.split('\n').forEach(line => {
        const matches = [...line.matchAll(/\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]/g)];
        const content = line.replace(/\[[^\]]+\]/g, '').trim();
        matches.forEach(match => {
          const start = parseTimestamp(match[1]);
          if (start !== null && content) cues.push({ start, end: start + 5, text: content, translation: '' });
        });
      });
    } else {
      const blocks = raw.split(/\n\s*\n/);
      blocks.forEach(block => {
        const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
        const timeLine = lines.find(line => line.includes('-->'));
        if (!timeLine) return;
        const parts = timeLine.split('-->');
        const start = parseTimestamp(parts[0]);
        const end = parseTimestamp((parts[1] || '').trim().split(/\s+/)[0]);
        const timeIndex = lines.indexOf(timeLine);
        const body = lines.slice(timeIndex + 1).filter(line => !/^\d+$/.test(line));
        if (start !== null && end !== null && end >= start && body.length) cues.push({ start, end, text: body.join('\n'), translation: '' });
      });
    }
    return cues.sort((a, b) => a.start - b.start);
  }
  function formatTime(seconds) {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const milli = ms % 1000;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + ',' + String(milli).padStart(3, '0');
  }
  function exportSRT(cues) {
    return (cues || []).map((cue, index) =>
      (index + 1) + '\n' + formatTime(cue.start) + ' --> ' + formatTime(cue.end) + '\n' +
      cue.text + (cue.translation ? '\n' + cue.translation : '')
    ).join('\n\n');
  }
  async function saveSubtitle(workId, name, cues, language) {
    const record = { id: id('sub'), workId, name: name || '字幕', language: language || 'und', cues: cues || [], updatedAt: Date.now() };
    await request(STORE.subtitles, 'readwrite', tx => tx.objectStore(STORE.subtitles).put(record));
    return record;
  }
  function listSubtitles(workId) {
    return request(STORE.subtitles, 'readonly', tx => tx.objectStore(STORE.subtitles).getAll()).then(items => items.filter(item => item.workId === workId));
  }
  async function translateCues(cues, translator, options) {
    if (typeof translator !== 'function') throw new Error('请先连接 Petrichor 的 AI 翻译服务');
    const opts = options || {};
    const batchSize = Math.max(1, Math.min(30, Number(opts.batchSize) || 12));
    const output = (cues || []).map(cue => ({ ...cue }));
    for (let offset = 0; offset < output.length; offset += batchSize) {
      const batch = output.slice(offset, offset + batchSize);
      const translated = await translator(batch.map(cue => cue.text), {
        sourceLanguage: opts.sourceLanguage || 'auto',
        targetLanguage: opts.targetLanguage || '简体中文',
        preserveLineBreaks: true
      });
      if (!Array.isArray(translated) || translated.length !== batch.length) throw new Error('AI 翻译返回格式不正确，已停止以避免字幕错位');
      translated.forEach((text, index) => { output[offset + index].translation = String(text || ''); });
      if (typeof opts.onProgress === 'function') opts.onProgress(Math.min(offset + batch.length, output.length), output.length);
    }
    return output;
  }

  root.PetrichorOtomeAudio = Object.freeze({
    dbName: DB_NAME, importFiles, listWorks, getWork, updateWork, getAudioURL,
    deleteWork, saveProgress, getProgress, saveBookmark, listBookmarks, deleteBookmark, parseSubtitle, exportSRT,
    saveSubtitle, listSubtitles, translateCues
  });
})(typeof window !== 'undefined' ? window : globalThis);
