'use strict';
// TikTok videos of the home page. The visitor first sees a preview image served by this site
// (no request to TikTok, no cookie); the real TikTok player loads only after they accept it.
// Previews and titles come from TikTok's public oEmbed endpoint and are kept in data/media/tiktok.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const dir = path.join(config.dataDir, 'media', 'tiktok');
const metaFile = path.join(dir, 'videos.json');

// The list of videos is managed in Admin > Photos du site (data/media/site/tiktok-videos.json);
// until it is touched there, the list of the configuration (TIKTOK_VIDEOS) is used.
const listFile = path.join(config.dataDir, 'media', 'site', 'tiktok-videos.json');
const MAX = 12;
function list() {
  try {
    const l = JSON.parse(fs.readFileSync(listFile, 'utf8'));
    if (Array.isArray(l)) return l.filter((v) => v && /^\d{15,25}$/.test(v.id) && /^https:\/\/www\.tiktok\.com\/@[\w.-]+\/video\/\d+$/.test(v.url)).slice(0, MAX);
  } catch { /* no list yet */ }
  return config.company.tiktokVideos;
}
function writeList(l) {
  fs.mkdirSync(path.dirname(listFile), { recursive: true });
  fs.writeFileSync(listFile, JSON.stringify(l.map((v) => ({ id: v.id, url: v.url })), null, 1));
}

/** Add a video from its TikTok link. Returns { ok, error }. */
function addVideo(link) {
  const m = String(link || '').trim().match(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\/(@[\w.-]+)\/video\/(\d{15,25})(?:[/?#].*)?$/i);
  if (!m) return { ok: false, error: 'Lien non reconnu. Collez le lien complet de la vidéo, du type https://www.tiktok.com/@bmgraphicfr/video/7333323833492999457 (sur téléphone : Partager → Copier le lien, puis ouvrez-le dans le navigateur pour obtenir le lien complet).' };
  const l = list().slice();
  if (l.some((v) => v.id === m[2])) return { ok: false, error: 'Cette vidéo est déjà dans la liste.' };
  if (l.length >= MAX) return { ok: false, error: `${MAX} vidéos au maximum : retirez-en une d'abord.` };
  l.push({ id: m[2], url: `https://www.tiktok.com/${m[1]}/video/${m[2]}` });
  writeList(l);
  refresh().catch(() => {});
  return { ok: true };
}

/** Move (up/down) or remove a video; removing also deletes its MP4 file and its cover. */
function updateVideo(id, action) {
  const l = list().slice();
  const i = l.findIndex((v) => v.id === id);
  if (i < 0) return;
  if (action === 'up' && i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]];
  if (action === 'down' && i < l.length - 1) [l[i + 1], l[i]] = [l[i], l[i + 1]];
  if (action === 'remove') {
    l.splice(i, 1);
    removeVideo(id);
    require('./site-images').remove(`tiktok-${id}`);
  }
  writeList(l);
}

function readMeta() {
  try { return JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return {}; }
}

/** Videos for the page: [{ id, url, title, thumb }] (thumb = local URL or null). */
// Covers placed by hand in public/img/tiktok/<id>.webp (or .jpg) take priority.
const handDir = path.join(__dirname, '..', '..', 'public', 'img', 'tiktok');
function handCover(id) {
  for (const ext of ['webp', 'jpg']) if (fs.existsSync(path.join(handDir, `${id}.${ext}`))) return `/static/img/tiktok/${id}.${ext}`;
  return null;
}

/** Cover found without the admin: placed by hand, or downloaded from TikTok. */
function autoCover(id) {
  return handCover(id) || (fs.existsSync(path.join(dir, `${id}.jpg`)) ? `/media/tiktok/${id}.jpg` : null);
}

// The video file itself, uploaded in Admin > Photos du site: played by this site, without TikTok.
const videoDir = path.join(config.dataDir, 'media', 'site');
const videoPath = (id) => path.join(videoDir, `tiktok-video-${id}.mp4`);
function videoUrl(id) {
  if (!/^\d{15,25}$/.test(id)) return null;
  try {
    const st = fs.statSync(videoPath(id));
    return `/media/site/tiktok-video-${id}.mp4?v=${Math.floor(st.mtimeMs / 1000).toString(36)}`;
  } catch { return null; }
}

/** An MP4 file starts with an "ftyp" box (QuickTime .mov files are refused: not every browser plays them). */
function isMp4(file) {
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(12);
  try { fs.readSync(fd, b, 0, 12, 0); } finally { fs.closeSync(fd); }
  return b.toString('ascii', 4, 8) === 'ftyp' && b.toString('ascii', 8, 12) !== 'qt  ';
}

function saveVideo(id, tmpPath) {
  if (!list().some((v) => v.id === id)) return { ok: false, error: 'Vidéo inconnue.' };
  if (!isMp4(tmpPath)) return { ok: false, error: 'Format refusé : envoyez un fichier vidéo MP4.' };
  fs.mkdirSync(videoDir, { recursive: true });
  fs.copyFileSync(tmpPath, videoPath(id));
  return { ok: true };
}
function removeVideo(id) {
  if (/^\d{15,25}$/.test(id)) fs.rmSync(videoPath(id), { force: true });
}

function videos() {
  const meta = readMeta();
  const siteImages = require('./site-images');
  return list().map((v) => ({
    ...v,
    title: (meta[v.id] && meta[v.id].title) || '',
    video: videoUrl(v.id),
    // A cover uploaded in Admin > Photos du site comes first.
    thumb: siteImages.img(`tiktok-${v.id}`, autoCover(v.id)),
  }));
}

/** Fetch the missing previews (called at start-up and once a day). */
async function refresh() {
  const videosList = list();
  if (!videosList.length) return;
  fs.mkdirSync(dir, { recursive: true });
  const meta = readMeta();
  for (const v of videosList) {
    if (handCover(v.id)) continue;
    if (meta[v.id] && Date.now() - meta[v.id].at < (meta[v.id].noThumb ? 0.25 : 20) * 864e5) continue;
    try {
      const r = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(v.url)}`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`oEmbed ${r.status}`);
      const o = await r.json();
      // Only images from TikTok's own image servers.
      if (!o.thumbnail_url) { meta[v.id] = { title: String(o.title || '').slice(0, 140), at: Date.now(), noThumb: true }; continue; }
      if (!/^https:\/\/[a-z0-9.-]+\.(tiktokcdn(-[a-z]+)?(\.com)?|ttwstatic\.com|byteimg\.com)\//.test(o.thumbnail_url)) throw new Error('aperçu inattendu');
      const img = await fetch(o.thumbnail_url, { signal: AbortSignal.timeout(15000) });
      if (!img.ok || !/^image\//.test(img.headers.get('content-type') || '')) throw new Error(`aperçu ${img.status}`);
      fs.writeFileSync(path.join(dir, `${v.id}.jpg`), Buffer.from(await img.arrayBuffer()));
      meta[v.id] = { title: String(o.title || '').slice(0, 140), author: o.author_name || '', at: Date.now() };
    } catch (e) {
      console.error('[tiktok]', v.id, e.message);
    }
  }
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 1));
}

// Show or hide the video section of the home page (Admin > Photos du site). Hidden by default:
// TikTok's embedded player currently refuses to play the videos, so the section only makes sense
// once the MP4 files are uploaded.
const settingsFile = path.join(config.dataDir, 'media', 'site', 'videos-settings.json');
function isVisible() {
  try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')).visible === true; } catch { return false; }
}
function setVisible(on) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ visible: !!on }));
}

module.exports = { videos, refresh, autoCover, saveVideo, removeVideo, addVideo, updateVideo, isVisible, setVisible, MAX };
