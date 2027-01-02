const fs = require('node:fs/promises');
const path = require('node:path');

const media = {
  photo: /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i,
  video: /\.(avi|m4v|mkv|mov|mp4|mpeg|mpg|webm|wmv)$/i,
  music: /\.(aac|aiff|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i,
};
const mediaPatterns = Object.values(media);

function matchesFilter(item, filter) {
  if (!filter) return true;
  if (item.folder) return filter === 'folder';
  if (filter === 'file') return !mediaPatterns.some(pattern => pattern.test(item.name));
  return Object.hasOwn(media, filter) && media[filter].test(item.name);
}

// Visit special folders first. Bound work per query and never descend into links.
async function searchFiles(query, roots, current = () => true, filter = '') {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const queue = [...new Set(roots)].map(folder => ({ folder, depth: 0 }));
  let head = 0;
  const seen = new Set(), matches = new Map();
  const match = (name, target, folder) => {
    const lower = name.toLowerCase();
    if (!lower.includes(term)) return;
    const item = { name, path: target, folder };
    if (matchesFilter(item, filter)) matches.set(target, { item, score: lower === term ? 0 : lower.startsWith(term) ? 1 : 2 });
  };
  let budget = 12000;
  while (head < queue.length && budget > 0 && seen.size < 96 && current()) {
    const { folder, depth } = queue[head++];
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
        if (entry.isDirectory() && depth < 2 && queue.length - head < 128) queue.push({ folder: target, depth: depth + 1 });
      }
    } catch { /* Missing or unreadable folder. */ }
  }
  const sorted = [...matches.values()].sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
  const folders = [], files = [];
  for (const { item } of sorted) {
    if (item.folder) { if (folders.length < 10) folders.push(item); }
    else if (files.length < 10) files.push(item);
    if (folders.length >= 10 && files.length >= 10) break;
  }
  return [...folders, ...files];
}

module.exports = { searchFiles, matchesFilter };
