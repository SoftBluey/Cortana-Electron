const fs = require('node:fs/promises');
const path = require('node:path');

const media = {
  photo: /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i,
  video: /\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|webm|wmv)$/i,
  music: /\.(aac|aiff|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i,
};

function matchesFilter(item, filter) {
  if (!filter) return true;
  if (item.folder) return filter === 'folder';
  if (filter === 'file') return !Object.values(media).some(pattern => pattern.test(item.name));
  return Object.hasOwn(media, filter) && media[filter].test(item.name);
}

// Visit special folders first. Bound work per query and never descend into links.
async function searchFiles(query, roots, current = () => true, filter = '') {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const queue = [...new Set(roots)].map(folder => ({ folder, depth: 0 }));
  const seen = new Set(), matches = new Map();
  const match = (name, target, folder) => {
    const lower = name.toLowerCase();
    const item = { name, path: target, folder };
    if (lower.includes(term) && matchesFilter(item, filter)) matches.set(target, item);
  };
  let budget = 12000;
  while (queue.length && budget > 0 && seen.size < 96 && current()) {
    const { folder, depth } = queue.shift();
    if (seen.has(folder)) continue;
    seen.add(folder);
    try {
      const dir = await fs.opendir(folder, { bufferSize: 128 });
      if (!depth) match(path.basename(folder), folder, true);
      for await (const entry of dir) {
        if (!current() || --budget < 0) break;
        if (entry.name.startsWith('.') || !(entry.isDirectory() || entry.isFile())) continue;
        const target = path.join(folder, entry.name);
        match(entry.name, target, entry.isDirectory());
        if (entry.isDirectory() && depth < 2 && queue.length < 128) queue.push({ folder: target, depth: depth + 1 });
      }
    } catch { /* Missing or unreadable folder. */ }
  }
  const score = item => item.name.toLowerCase() === term ? 0 : item.name.toLowerCase().startsWith(term) ? 1 : 2;
  const sorted = [...matches.values()].sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
  return [true, false].flatMap(folder => sorted.filter(item => item.folder === folder).slice(0, 10));
}

module.exports = { searchFiles, matchesFilter };
