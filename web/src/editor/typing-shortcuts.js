/**
 * Typing shortcuts — pure matchers for Markdown-style triggers.
 * The editor glue (see useTfrEditor) applies the matched action; keeping the
 * matching here makes it unit-testable without a ProseMirror instance.
 *
 * @param {string} text full text of the current block (line) before the caret
 * @returns {{action: string, level?: number}|null}
 */
export function matchTypingTrigger(text) {
  if (typeof text !== 'string') return null;
  const heading = text.match(/^(#{1,6})\s$/);
  if (heading) return { action: 'heading', level: Math.min(6, heading[1].length) };
  if (/^[-*]\s\[[ xX]\]\s$/.test(text)) return { action: 'taskList' };
  if (/^[-*]\s$/.test(text)) return { action: 'bulletList' };
  if (/^\d+[.)]\s$/.test(text)) return { action: 'orderedList' };
  if (/^>\s$/.test(text)) return { action: 'blockquote' };
  if (/^-{3,}$/.test(text.trim())) return { action: 'divider' };
  return null;
}

/**
 * Inline trigger: asterisks the user just closed around a word.
 * @param {string} text block text
 * @param {number} caret caret offset within text (must sit just after '**')
 * @returns {{mark: string, from: number, to: number}|null}
 */
export function matchInlineTrigger(text, caret) {
  if (typeof text !== 'string' || typeof caret !== 'number') return null;
  if (text.slice(caret - 2, caret) !== '**') return null;
  const open = text.lastIndexOf('**', caret - 3);
  if (open < 0) return null;
  const inner = text.slice(open + 2, caret - 2);
  if (!inner.trim() || inner.includes('\n')) return null;
  return { mark: 'bold', from: open, to: caret };
}
