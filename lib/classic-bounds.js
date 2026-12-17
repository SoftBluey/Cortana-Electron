// SearchUI 14393, in logical pixels. The original panel included the shell's
// input strip. Electron keeps the whole panel inside the usable desktop.
function classicWindowBounds({ bounds, workArea }) {
  const width = Math.min(bounds.width >= 1280 ? 392 : 368, workArea.width);
  const height = Math.min(workArea.height, bounds.height <= 600 ? 480 : Math.min(680, bounds.height - 100));
  return { x: workArea.x, y: workArea.y + workArea.height - height, width, height };
}

module.exports = { classicWindowBounds };
