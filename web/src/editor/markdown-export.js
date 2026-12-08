/**
 * Editor HTML -> Markdown (download/copy export).
 * Media become image/link syntax with their captions as alt text; local
 * `tg://` upload ids are noted so the file is not silently lost.
 */

function decodeEntities(text) {
  return String(text || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function inlineMd(node) {
  if (!node) return '';
  if (node.nodeType === 3) return decodeEntities(node.textContent);
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  const inner = [...node.childNodes].map(inlineMd).join('');
  switch (tag) {
    case 'b':
    case 'strong':
      return `**${inner}**`;
    case 'i':
    case 'em':
      return `*${inner}*`;
    case 'code':
      return `\`${inner}\``;
    case 'a': {
      const href = node.getAttribute('href') || '';
      return href ? `[${inner}](${href})` : inner;
    }
    case 'br':
      return '  \n';
    default:
      return inner;
  }
}

function listMd(node, depth = 0) {
  const ordered = node.tagName.toLowerCase() === 'ol';
  const pad = '  '.repeat(depth);
  const lines = [];
  let n = 1;
  for (const li of [...node.children].filter((c) => c.tagName.toLowerCase() === 'li')) {
    const nested = [...li.children].find((c) => ['ul', 'ol'].includes(c.tagName.toLowerCase()));
    const own = [...li.childNodes].filter((c) => c !== nested).map(inlineMd).join('').trim();
    lines.push(`${pad}${ordered ? `${n}.` : '-'} ${own}`);
    n += 1;
    if (nested) lines.push(listMd(nested, depth + 1));
  }
  return lines.join('\n');
}

function tableMd(node) {
  const rows = [...node.querySelectorAll('tr')].map((tr) =>
    [...tr.children].map((cell) => inlineMd(cell).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim()),
  );
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] || ''));
  const [head, ...body] = norm;
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

function figureMd(node) {
  const img = node.querySelector('img, video, audio');
  const caption = node.querySelector('figcaption');
  const alt = caption ? inlineMd(caption).trim() : '';
  const src = img ? img.getAttribute('src') || '' : '';
  if (!src) return alt;
  if (src.startsWith('tg://')) return `![${alt}](${src}) *(local file attachment)*`;
  if (img && img.tagName.toLowerCase() === 'img') return `![${alt}](${src})`;
  return `[${alt || src}](${src})`;
}

function blockMd(node) {
  if (node.nodeType === 3) return decodeEntities(node.textContent).trim();
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${inlineMd(node).trim()}`;
  if (tag === 'ul' || tag === 'ol') return listMd(node);
  if (tag === 'pre') return `\`\`\`\n${decodeEntities(node.textContent).replace(/\n$/, '')}\n\`\`\``;
  if (tag === 'blockquote') {
    return inlineMd(node).trim().split('\n').map((l) => `> ${l}`).join('\n');
  }
  if (tag === 'table') return tableMd(node);
  if (tag === 'figure') return figureMd(node);
  if (tag === 'hr') return '---';
  if (tag === 'img') {
    const src = node.getAttribute('src') || '';
    return src.startsWith('tg://') ? `![](${src}) *(local file attachment)*` : `![](${src})`;
  }
  return inlineMd(node).trim();
}

/** Convert editor HTML to Markdown using the live DOM (browser/WebView). */
export function editorHtmlToMarkdown(html) {
  const doc = new DOMParser().parseFromString(`<div id="tfr-md">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('tfr-md');
  return [...root.childNodes].map(blockMd).filter(Boolean).join('\n\n');
}
