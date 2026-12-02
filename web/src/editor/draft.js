/**
 * Draft helpers.
 *
 * A draft stores the editor's own HTML. Local files picked for upload are shown
 * through `blob:` URLs that die with the page, so they are stripped before a
 * draft is saved instead of coming back as broken images.
 */

/**
 * @param {string} editorHtml
 * @param {(html: string) => Document} [parse] - injected for tests.
 * @returns {{ html: string, removed: number }}
 */
export function stripLocalMedia(editorHtml, parse) {
  const doc = (parse || ((h) => new DOMParser().parseFromString(h, 'text/html')))(
    `<div id="tfr-root">${editorHtml || ''}</div>`,
  );
  const root = doc.getElementById('tfr-root');
  let removed = 0;
  for (const el of Array.from(root.querySelectorAll('img, video, audio'))) {
    if (/^blob:/i.test(el.getAttribute('src') || '')) {
      if (!el.closest('.tg-gallery')) {
        el.remove();
        removed += 1;
      }
    }
  }
  for (const g of Array.from(root.querySelectorAll('.tg-gallery'))) {
    const kept = (g.getAttribute('data-images') || '').split(',').filter((s) => s && !/^blob:/i.test(s));
    const had = (g.getAttribute('data-images') || '').split(',').filter(Boolean).length;
    if (kept.length === had) continue;
    removed += had - kept.length;
    if (!kept.length) g.remove();
    else {
      g.setAttribute('data-images', kept.join(','));
      for (const img of Array.from(g.querySelectorAll('img'))) {
        if (/^blob:/i.test(img.getAttribute('src') || '')) img.remove();
      }
    }
  }
  return { html: root.innerHTML, removed };
}

/** File → base64 (no data: prefix), for the JSON endpoint call. */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error || new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}
