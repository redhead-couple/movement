const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const MovementText = require('../../studio/player/foreground-text.js');

// Keep the same folder across new exports, even if the ZIP itself is renamed.
function websiteFolder(projectId) {
  const name = String(projectId);
  if (/^[a-z0-9_-]+$/i.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) return name;
  return 'lesson-' + createHash('sha256').update(name).digest('hex').slice(0, 12);
}

function fitPlayer(html, openingImage) {
  const style = [
    'html,body{height:100%;margin:0;background:#0f0d0c}',
    '#player.player-shell{width:100%;height:100dvh;min-height:0;padding:0;gap:0;justify-content:center;overflow:auto}',
    '#visual.visual{min-height:0;flex:1 1 0;border-radius:0;min-width:0}',
    '#controlsBar.controls{box-sizing:border-box;width:100%;flex:none;gap:6px;padding:6px;justify-content:center}',
    openingImage ? '' : '#controlsBar.controls{display:flex}',
    '#controlsBar button,#controlsBar select{font:600 13px system-ui;padding:7px 9px;border-radius:7px}',
    '#backBtn,#status:empty{display:none}',
    '#scrub{min-width:76px;flex:1 1 110px}',
    '#captionText{font-size:clamp(13px,2.3vw,22px);line-height:1.35}',
    '#captionsOverlay{bottom:5%;width:94%}',
    '.startOverlay{flex-wrap:wrap;align-content:center;gap:6px}',
    '.movement-text-links{max-height:22vh;overflow:auto}',
    '@media(max-width:630px){#controlsBar.controls{gap:4px;padding:4px}#controlsBar button,#controlsBar select{font-size:12px;padding:5px 6px}#scrub{flex-basis:50%}}'
  ].join('\n');
  return html.replace('</head>', '<style>\n' + style + '\n</style></head>');
}

const codePattern = /^[a-z]{2,3}$/;
function playerLanguages(normalized) {
  const first = normalized.slides[0].languageVersions;
  const original = typeof first?.original === 'string' && codePattern.test(first.original) ? first.original : '';
  const candidates = new Set();
  const issues = normalized.slides.map(() => new Map());
  const bySlide = normalized.slides.map(({ text, foregroundLayers, languageVersions: version }, index) => {
    const tracks = new Map();
    if (!Array.isArray(version?.tracks)) return tracks;
    const objects = MovementText.textObjects(foregroundLayers);
    for (const t of version.tracks) {
      if (typeof t?.language !== 'string' || !codePattern.test(t.language) || t.language === original) continue;
      candidates.add(t.language);
      const reason = label => issues[index].set(t.language, label);
      reason('Incomplete version');
      if (!original || version.original !== original) continue;
      if (!MovementText.sameSource(version.source, String(text ?? '').trim())) {
        reason('Original caption changed');
        continue;
      }
      if (typeof t.text !== 'string' || !(t.src === null || typeof t.src === 'string' && /^speech\/[a-f0-9]{64}\.mp3$/.test(t.src))) continue;
      const track = { language: t.language, text: t.text, src: t.src };
      if (t.foreground != null) {
        if (!MovementText.validForeground(objects, t.foreground)) {
          reason('Check foreground text');
          continue;
        }
        const matches = MovementText.matchObjects(objects, t.foreground);
        track.foreground = [...matches].map(([{ name, ordinal, source }, { parts }]) =>
          ({ name, ordinal, source, parts }));
      }
      tracks.set(t.language, track);
    }
    return tracks;
  });
  // An incomplete version must never expose a stale caption or its old recording.
  const available = [...candidates].filter(code => bySlide.every(rows => rows.has(code)));
  const omitted = [...candidates].filter(code => !available.includes(code));
  const languages = original ? [original, ...available] : [];
  const problems = omitted.map(code => {
    const groups = new Map();
    bySlide.forEach((rows, i) => {
      if (rows.has(code)) return;
      const label = issues[i].get(code) || 'Missing track';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(i + 1);
    });
    return { code, groups };
  });
  return { original, available, omitted, languages, problems, bySlide };
}

// Use the exporter's complete-track check.
function hasMultiplePlayerLanguages(flow) {
  if (!Array.isArray(flow?.slides) || !flow.slides[0]?.languageVersions?.tracks?.length) return false;
  return playerLanguages(flow).languages.length > 1;
}

// Only read language identifiers for the local dialog. Drafts never enter a website ZIP.
function exportLanguagePreview(flow) {
  const { languages, omitted, problems } = playerLanguages(flow);
  const names = new Intl.DisplayNames('en', { type: 'language' });
  const label = code => names.of(code) + ' (' + code + ')';
  const lines = problems.map(({ code, groups }) => label(code) + ' — ' +
    [...groups].map(([reason, numbers]) => reason + ' on slide' + (numbers.length > 1 ? 's ' : ' ') + numbers.join(', ')).join('. '));
  const included = languages.length ? languages.map(label).join(', ') : 'Original only';
  const warning = lines.length > 0;
  const detail = ['Available in the ZIP player', included];
  if (warning) detail.push('', 'Unavailable in the ZIP player', ...lines, '',
    'Check the affected slides and export again with complete language tracks.');
  return { warning, show: warning || languages.length > 0, detail: detail.join('\n') };
}

function prepareWebsite(normalized, projectId) {
  if (!normalized.slides?.length) throw Error('Save at least one slide before exporting for a website.');
  const folder = websiteFolder(projectId);
  // Include playback data only. Editor history and project metadata stay local.
  const { title, schemaVersion, openingImage, defaultBeatSeconds, globalAudioLayers } = normalized;
  const slides = normalized.slides.map(({ id, text, textLinks, seconds, afterSpeechSeconds, transition, transitionDraft,
    background, foregroundLayers, audioLayers }) => ({ id, text, textLinks, seconds, afterSpeechSeconds, transition, transitionDraft,
    background, foregroundLayers, audioLayers }));
  const flow = { title, schemaVersion, openingImage, defaultBeatSeconds, globalAudioLayers, slides };
  const { original, available, omitted, languages, bySlide } = playerLanguages(normalized);
  const first = normalized.slides[0].languageVersions;
  const settings = first?.playback;
  const playback = {
    defaultLanguage: languages.includes(settings?.defaultLanguage) ? settings.defaultLanguage : original,
    autoDetect: settings?.autoDetect !== false,
    remember: settings?.remember !== false
  };
  if (available.length) {
    flow.slides.forEach((slide, index) => {
      slide.languageVersions = { original, playback, source: String(slide.text ?? '').trim(),
        tracks: available.map(code => bySlide[index].get(code)) };
    });
  }
  const links = { automatic: 'index.html', original: original || null,
    languages: Object.fromEntries(languages.map(code => [code, 'index.html?lang=' + code])) };
  const config = JSON.stringify({ folder, title: String(title || 'Slideshow'), links, omitted }).replace(/</g, '\\u003c');
  const guide = fs.readFileSync(path.join(__dirname, 'website-embed.html'), 'utf8')
    .replace('/* WEBSITE_CONFIG */', () => config);
  return { folder, flow, links, guide, omitted, fitPlayer: html => fitPlayer(html, openingImage) };
}

module.exports = { prepareWebsite, exportLanguagePreview, hasMultiplePlayerLanguages };
