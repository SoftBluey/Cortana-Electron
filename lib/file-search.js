const fs = require('node:fs/promises');
const path = require('node:path');

// Visit special folders first. Bound work per query and never descend into links.
async function searchFiles(query, roots, current = () => true) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const queue = [...new Set(roots)].map(folder => ({ folder, depth: 0 }));
  const seen = new Set(), matches = new Map();
  const match = (name, target, folder) => {
    const lower = name.toLowerCase();
    if (lower.includes(term)) matches.set(target, { name, path: target, folder });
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

module.exports = { searchFiles };
