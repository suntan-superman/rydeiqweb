// Converts the owner-approved Markdown package into safe, shared article content.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'docs/AnyRyde_SEO_Articles.md'), 'utf8');
const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function inline(value) {
  let result = '', last = 0;
  const links = /\[([^\]]+)\]\((https:\/\/[^\s)]+|\/[^\s)]*)\)/g;
  for (const match of value.matchAll(links)) {
    result += escape(value.slice(last, match.index));
    result += `<a href="${escape(match[2])}">${escape(match[1])}</a>`;
    last = match.index + match[0].length;
  }
  result += escape(value.slice(last));
  return result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}
function markdown(body) {
  const lines = body.trim().split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) { const level = heading[1].length; out.push(`<h${level}>${inline(heading[2])}</h${level}>`); i++; continue; }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++].trim().slice(1, -1).split('|').map(cell => cell.trim()));
      const head = rows.shift();
      if (!rows.shift()?.every(cell => /^:?-{3,}:?$/.test(cell))) throw Error('Invalid article table');
      out.push('<div class="article-table-wrap"><table><thead><tr>' + head.map(cell => `<th>${inline(cell)}</th>`).join('') + '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => `<td>${inline(cell)}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    const ordered = /^\d+\.\s/.test(line), unordered = /^-\s/.test(line);
    if (ordered || unordered) {
      const tag = ordered ? 'ol' : 'ul', pattern = ordered ? /^\d+\.\s+(.+)$/ : /^-\s+(.+)$/;
      const items = [];
      while (i < lines.length && pattern.test(lines[i].trim())) items.push(`<li>${inline(pattern.exec(lines[i++].trim())[1])}</li>`);
      out.push(`<${tag}>${items.join('')}</${tag}>`); continue;
    }
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\||\d+\.\s|-\s)/.test(lines[i].trim())) paragraph.push(lines[i++].trim());
    if (!paragraph.length) throw Error(`Unsupported article line: ${line}`);
    out.push(`<p>${inline(paragraph.join(' '))}</p>`);
  }
  return out.join('\n');
}
const sections = [...source.matchAll(/^## Article (\d+) — Publication metadata\s*$/gm)];
if (!sections.length) throw Error('Expected approved SEO articles');
const articles = sections.map((section, index) => {
  const segment = source.slice(section.index, sections[index + 1]?.index ?? source.indexOf('## Reference links for editorial verification'));
  const title = /\*\*SEO title:\*\* (.+)/.exec(segment)?.[1];
  const description = /\*\*Meta description:\*\* (.+)/.exec(segment)?.[1];
  const url = /\*\*Suggested URL:\*\* https:\/\/anyryde\.com(\/articles\/[^\s]+)/.exec(segment)?.[1];
  const datePublished = /\*\*Published:\*\* (\d{4}-\d{2}-\d{2})/.exec(segment)?.[1] || '2026-12-10';
  const dateModified = /\*\*Updated:\*\* (\d{4}-\d{2}-\d{2})/.exec(segment)?.[1];
  const body = segment.slice(segment.indexOf('\n# ') + 1).replace(/\n---\s*$/, '').trim();
  if (!title || !description || !url || !body.startsWith('# ')) throw Error(`Incomplete article ${index + 1}`);
  return {slug:url.split('/')[2],path:url,title,description,headline:body.split('\n')[0].slice(2),datePublished,...(dateModified ? {dateModified} : {}),html:markdown(body)};
});
fs.writeFileSync(path.join(root, 'src/web/seo-articles.json'), JSON.stringify(articles, null, 2) + '\n');
console.log(`generate-articles: prepared ${articles.length} approved articles`);
