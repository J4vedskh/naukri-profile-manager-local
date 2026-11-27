import { lstatSync, openSync, closeSync, fstatSync, readSync, constants } from 'node:fs';
import { resolve, parse, join, win32, sep } from 'node:path';

export function localPath(value, allowMissingLeaf = false, sameResumeVolume = true) {
  if (typeof value !== 'string' || !value || value.includes('\0') || /[\r\n]/.test(value)) throw new Error('Invalid local path');
  if (process.platform === 'win32') {
    const root = win32.parse(process.execPath).root.toLowerCase();
    if (!/^[A-Za-z]:[\\/]/.test(value) || (sameResumeVolume && win32.parse(value).root.replaceAll('/', '\\').toLowerCase() !== root) || value.slice(2).includes(':')) throw new Error('Local path required');
  }
  const absolute = resolve(value), root = parse(absolute).root;
  const components = absolute.slice(root.length).split(sep).filter(Boolean);
  let current = root;
  for (let i = 0; i < components.length; i++) {
    current = join(current, components[i]);
    try { if (lstatSync(current).isSymbolicLink()) throw new Error('Symbolic links are unsupported'); }
    catch (error) { if (!(allowMissingLeaf && i === components.length - 1 && error.code === 'ENOENT')) throw error; }
  }
  return absolute;
}

export function readLocalBytes(filename, limit, privateFile = false, sameResumeVolume = true) {
  const path = localPath(filename, false, sameResumeVolume);
  if (!lstatSync(path).isFile()) throw new Error('A regular local file is required');
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK | constants.O_NOFOLLOW);
  const fd = openSync(path, flags);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit || (privateFile && process.platform !== 'win32' && stat.mode & 0o077)) throw new Error('Invalid local file');
    const bytes = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < bytes.length) { const count = readSync(fd, bytes, size, bytes.length - size, null); if (!count) break; size += count; }
    if (size > limit) throw new Error('Local file too large');
    return bytes.subarray(0, size);
  } finally { closeSync(fd); }
}
