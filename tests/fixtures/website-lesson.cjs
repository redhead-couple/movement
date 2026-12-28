function layer(name, text, y, fontSize, color, x = 4, width = 92) {
  return { kind: 'text', name, text, layout: { x, y, width },
    style: { align: 'center', fontWeight: 'bold', color, fontSize } };
}

function lesson() {
  const headings = {
    en: ['How many dots?', 'Five dots in all!'],
    he: ['כמה נקודות יש כאן?', 'חמש נקודות בסך הכול!'],
    es: ['¿Cuántos puntos hay?', '¡Cinco puntos en total!']
  };
  const captions = {
    en: ['Count both groups together.', 'Two plus three equals five.'],
    he: ['ספרו את שתי הקבוצות יחד.', 'שתיים ועוד שלוש שווה חמש.'],
    es: ['Cuenta los dos grupos juntos.', 'Dos más tres son cinco.']
  };
  return { title: 'Addition · 2 + 3', schemaVersion: 2, defaultBeatSeconds: 7,
    slides: captions.en.map((text, i) => ({
      id: 'slide-' + i, text, seconds: 7, transition: 'fade', background: {}, audioLayers: [],
      foregroundLayers: [
        layer('Heading', headings.en[i], 9, 61, '#fffcf0'),
        layer('Two', '● ●', 28, 88, '#45ddbd', 10, 32),
        layer('Plus', '+', 28, 88, '#fffcf0', 38, 12),
        layer('Three', '● ● ●', 28, 88, '#ffbb68', 47, 42),
        layer('Sum', i ? '2 + 3 = 5' : '2 + 3 = ?', 53, 90, i ? '#a6e98a' : '#fffcf0')
      ],
      languageVersions: { original: 'en', source: text,
        playback: { defaultLanguage: 'en', autoDetect: true, remember: true },
        tracks: ['he', 'es'].map(language => ({ language, text: captions[language][i], src: null,
          foreground: [{ name: 'Heading', ordinal: 0, source: [headings.en[i]], parts: [headings[language][i]] }]
        })) }
    })) };
}
module.exports = { lesson };
