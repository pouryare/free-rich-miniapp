import { extractPlaceholders } from './placeholders.js';

/**
 * Pre-send inspection. Clean content yields no issues and sends immediately;
 * blockers stop the send, warnings ask once (Send anyway / Back to edit).
 */

function visibleText(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ');
}

function captionOfFigure(chunk) {
  const m = String(chunk || '').match(/<figcaption>([\s\S]*?)<\/figcaption>/i);
  return m ? m[1].replace(/<[^>]*>/g, '').trim() : '';
}

export function runHealthCheck({ html = '', uploads = [], mode = 'rich' } = {}) {
  const blockers = [];
  const warnings = [];
  const source = String(html || '');

  const tokens = extractPlaceholders(source);
  if (tokens.length) {
    blockers.push({ code: 'placeholder', tokens });
  }

  const hasUploads = Array.isArray(uploads) && uploads.length > 0;
  if (hasUploads && mode !== 'rich') {
    warnings.push({ code: 'uploadsDraft' });
  }

  const figures = source.match(/<figure[\s\S]*?<\/figure>/gi) || [];
  const hasUncaptionedFigure = figures.some((f) => !captionOfFigure(f));
  const bareMedia = (source.match(/<(img|video|audio)\b[^>]*>/gi) || []).length;
  const figureMedia = figures.reduce((count, f) => count + ((f.match(/<(img|video|audio)\b/gi) || []).length), 0);
  if (hasUncaptionedFigure || bareMedia > figureMedia || hasUploads) {
    // Uploads travel inside figures in the editor; if any figure lacks a
    // caption we warn. Bare media outside figures warns too.
    if (hasUncaptionedFigure || bareMedia > figureMedia) warnings.push({ code: 'mediaCaption' });
  }

  const tableRows = (source.match(/<tr\b/gi) || []).length;
  if (tableRows > 200) warnings.push({ code: 'largeTable', rows: tableRows });

  void visibleText;
  return { blockers, warnings };
}
