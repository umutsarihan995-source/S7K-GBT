const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Small, safe Markdown subset renderer.
 * Input is fully HTML-escaped before any markup is added, so model output
 * can never inject HTML or scripts into the page.
 */
export function renderMarkdown(source: string): string {
  const blocks: string[] = [];
  let text = String(source || '').replace(/\r\n/g, '\n');

  text = text.replace(/```([a-zA-Z0-9+#_-]*)\n?([\s\S]*?)```/g, (_match, _lang, code: string) => {
    const index = blocks.push(`<pre class="code-block"><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`) - 1;
    return `\u0000B${index}\u0000`;
  });

  text = escapeHtml(text);
  text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  text = text.replace(/^### (.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^## (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^# (.+)$/gm, '<h2>$1</h2>');
  text = text.replace(/(?:^|\n)((?:[-*] .+\n?)+)/g, (_m, list: string) => {
    const items = list
      .trim()
      .split('\n')
      .map((line) => `<li>${line.replace(/^[-*] /, '')}</li>`)
      .join('');
    return `\n<ul>${items}</ul>`;
  });
  text = text.replace(/(?:^|\n)((?:\d+\. .+\n?)+)/g, (_m, list: string) => {
    const items = list
      .trim()
      .split('\n')
      .map((line) => `<li>${line.replace(/^\d+\. /, '')}</li>`)
      .join('');
    return `\n<ol>${items}</ol>`;
  });
  text = text.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

  const html = text
    .split(/\n{2,}/)
    .map((paragraph) => {
      const trimmed = paragraph.trim();
      if (!trimmed) return '';
      if (/^\u0000B\d+\u0000$/.test(trimmed)) return trimmed;
      if (/^<(h[234]|ul|ol|pre|blockquote)/.test(trimmed)) return trimmed;
      return `<p>${trimmed.replace(/\n/g, '<br/>')}</p>`;
    })
    .join('');

  return html.replace(/\u0000B(\d+)\u0000/g, (_m, index: string) => blocks[Number(index)] || '');
}
