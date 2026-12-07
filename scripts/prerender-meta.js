// Writes per-route index.html files into build so crawlers see the correct
// title, description and canonical without running JavaScript.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const build = path.resolve(root, process.env.BUILD_PATH || 'build');
const ORIGIN = 'https://anyryde.com';

const source = fs.readFileSync(path.join(root, 'src', 'components', 'SeoMetadata.js'), 'utf8');
const block = source.match(/const publicPages = (\{[\s\S]*?\n\});/);
if (!block) throw new Error('prerender-meta: could not find publicPages in SeoMetadata.js');
const pages = new Function(`return ${block[1]}`)();

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const base = fs.readFileSync(path.join(build, 'index.html'), 'utf8');

function setTag(html, pattern, tag) {
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `${tag}</head>`);
}

function render(route, [title, description]) {
  const canonical = route === '/' ? `${ORIGIN}/` : `${ORIGIN}${route}`;
  let html = base;
  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`);
  html = setTag(html, /<meta\s+name="description"[^>]*>/, `<meta name="description" content="${esc(description)}" />`);
  html = setTag(html, /<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${canonical}" />`);
  html = setTag(html, /<meta\s+property="og:url"[^>]*>/, `<meta property="og:url" content="${canonical}" />`);
  html = setTag(html, /<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(title)}" />`);
  html = setTag(html, /<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(description)}" />`);
  html = setTag(html, /<meta\s+property="og:image"[^>]*>/, `<meta property="og:image" content="${ORIGIN}/images/bakersfield-drive.jpg" />`);
  html = setTag(html, /<meta\s+name="twitter:image"[^>]*>/, `<meta name="twitter:image" content="${ORIGIN}/images/bakersfield-drive.jpg" />`);
  return html;
}

let count = 0;
for (const [route, meta] of Object.entries(pages)) {
  if (route === '/') {
    fs.writeFileSync(path.join(build, 'index.html'), render(route, meta), 'utf8');
  } else {
    const dir = path.join(build, route.replace(/^\//, ''));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), render(route, meta), 'utf8');
  }
  count += 1;
}
console.log(`prerender-meta: wrote head tags for ${count} routes`);
