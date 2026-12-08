/**
 * Smart paste — convert plain-text Markdown-ish clipboard content into editor
 * HTML. Conservative by design: only line-start headings, lists, inline
 * **bold** / *italic* / `code`, and Markdown links are converted; every other
 * character is HTML-escaped so pasted markup can never inject nodes.
 */

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inline(text) {
  let html = esc(text);
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  return html;
}

const IMAGE_URL = /^https?:\/\/\S+\.(jpe?g|png|webp|gif)(\?\S*)?$/i;
const MEDIA_URL = /^https?:\/\/\S+$/i;

/**
 * @param {string} text clipboard text/plain
 * @returns {string} editor HTML, or '' when there is nothing to convert
 */
export function parseSmartPaste(text) {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.replace(/\r\n?/g, '\n');
  if (!trimmed.trim()) return '';

  // A block of bare URLs becomes a gallery (slideshow), mirroring the media
  // action's two-or-more-files rule.
  const lines = trimmed.split('\n');
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length >= 2 && nonEmpty.every((l) => MEDIA_URL.test(l))) {
    const images = nonEmpty.filter((l) => IMAGE_URL.test(l));
    if (images.length === nonEmpty.length) {
      const items = images.map((u) => `<img src="${esc(u)}">`).join('');
      return `<div class="tg-gallery" data-kind="slideshow" data-images="${esc(images.join(','))}">${items}</div>`;
    }
  }

  const out = [];
  let list = null; // 'ul' | 'ol' | null
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };

  for (const raw of lines) {
    const heading = raw.match(/^(#{1,6})\s+(.*)$/);
    const bullet = raw.match(/^[-*]\s+(.*)$/);
    const numbered = raw.match(/^\d+[.)]\s+(.*)$/);
    const task = raw.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);

    if (heading) {
      closeList();
      const level = Math.min(6, heading[1].length);
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
    } else if (task) {
      if (list !== 'ul') { closeList(); out.push('<ul data-type="taskList">'); list = 'ul'; }
      out.push(`<li data-checked="${task[1].toLowerCase() === 'x'}">${inline(task[2].trim())}</li>`);
    } else if (bullet) {
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inline(bullet[1].trim())}</li>`);
    } else if (numbered) {
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inline(numbered[1].trim())}</li>`);
    } else if (raw.trim() === '') {
      closeList();
    } else if (/^---+$/.test(raw.trim())) {
      closeList();
      out.push('<hr>');
    } else {
      closeList();
      out.push(`<p>${inline(raw.trim())}</p>`);
    }
  }
  closeList();
  return out.join('');
}
