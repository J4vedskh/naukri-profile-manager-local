import { createHash, randomBytes } from 'node:crypto';
import { opendirSync, lstatSync, fstatSync, realpathSync, mkdirSync, openSync, writeFileSync, closeSync, renameSync, unlinkSync, fsyncSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { localPath, readLocalBytes } from '../../script/local-files.mjs';
import { configuredResumeFolders, selectedResumeFolder } from '../../script/rotation-settings.mjs';

                                                                                                             
                                                                        
                                                 
                                                                       
const hash = (value        ) => createHash('sha256').update(value).digest('hex');

function resumeDirectories(folders          )           {
  if (!folders.length || folders.length > 20) throw new Error('Invalid resume folders');
  const result           = [], seen = new Set        ();
  for (const folder of folders) {
    const directory = realpathSync(localPath(folder));
    const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
    if (!seen.has(key)) { result.push(directory); seen.add(key); }
  }
  return result;
}

export function resumeCandidates(folders                   )           {
  const directories = resumeDirectories(typeof folders === 'string' ? [folders] : folders);
  const result           = [];
  let count = 0;
  for (const directory of directories) {
    if (!lstatSync(directory).isDirectory()) throw new Error('Invalid resume folder');
    const handle = opendirSync(directory), names           = [];
    try {
      for (let entry = handle.readSync(); entry; entry = handle.readSync()) {
        if (++count > 1000) throw new Error('Resume folder has too many entries');
        if (!entry.isFile() || entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name.startsWith('~$') || !['.pdf', '.docx'].includes(extname(entry.name).toLowerCase())) continue;
        names.push(entry.name);
        if (result.length + names.length > 200) throw new Error('Too many resumes');
      }
    } finally { handle.closeSync(); }
    if (!names.length) throw new Error('No supported resumes found');
    names.sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : a < b ? -1 : a > b ? 1 : 0);
    result.push(...names.map(name => join(directory, name)));
  }
  return result;
}

function readState(filename        )        {
  try { lstatSync(filename); } catch (error) { if ((error                         ).code === 'ENOENT') return { version: 1 }; throw error; }
  const value = JSON.parse(readLocalBytes(filename, 4096, true, false).toString('utf8'));
  if (!value || Array.isArray(value) || value.version !== 1 || Object.keys(value).some(key => !['version', 'resume', 'headline'].includes(key))) throw new Error('Invalid rotation state');
  for (const key of ['resume', 'headline']) {
    const item = value[key];
    if (item !== undefined && (!item || Array.isArray(item) || typeof item !== 'object' || Object.keys(item).length !== 2 || typeof item.source !== 'string' || typeof item.last !== 'string' || !/^[a-f0-9]{64}$/.test(item.source) || !/^[a-f0-9]{64}$/.test(item.last))) throw new Error('Invalid rotation cursor');
  }
  return value;
}

export function beginRotation(settings          , identity          , directory        , options                            = {}) {
  const folders = configuredResumeFolders(settings);
  const requestedFolder = selectedResumeFolder(settings, options.resumeFolder);
  const useResume = settings.enabled && identity.mode !== 'headline' && folders.length > 0;
  if (requestedFolder && !useResume) throw new Error('Resume rotation required');
  const useHeadline = settings.enabled && identity.mode !== 'resume' && settings.headlines.length > 0;
  if (!useResume && !useHeadline) return undefined;
  const root = localPath(join(realpathSync(directory), '.naukri-rotation'), true, false);
  try { mkdirSync(root, { mode: 0o700 }); } catch (error) { if ((error                         ).code !== 'EEXIST') throw error; }
  const info = lstatSync(root);
  if (!info.isDirectory() || info.isSymbolicLink() || (process.platform !== 'win32' && info.mode & 0o077)) throw new Error('Invalid rotation directory');
  const lockFile = join(root, 'update.lock'), stateFile = join(root, 'state.json');
  const token = randomBytes(16).toString('hex');
  const lock = openSync(lockFile, 'wx', 0o600);
  const created = fstatSync(lock, { bigint: true });
  let closed = false, lockWritten = false;
  function close() {
    if (closed) return;
    closed = true;
    try {
      closeSync(lock);
      const current = lstatSync(lockFile, { bigint: true });
      if (current.dev !== created.dev || current.ino !== created.ino || current.isSymbolicLink()) return;
      if (!lockWritten || JSON.parse(readLocalBytes(lockFile, 256, true, false).toString('utf8')).token === token) unlinkSync(lockFile);
    } catch { /* A changed/unverifiable lock is never removed. */ }
  }
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, token }));
    lockWritten = true;
    const state = readState(stateFile), next        = { ...state };
    const account = identity.username.toLowerCase() + '\0' + identity.profileId;
    function choose(key                       , values          , source        )         {
      const sourceHash = hash(account + '\0' + key + '\0' + source);
      const old = state[key];
      const itemHash = (value        ) => hash(key === 'resume' ? (directories.length > 1 ? (process.platform === 'win32' ? value.toLowerCase() : value) : basename(value)) : value);
      const previous = old?.source === sourceHash ? values.findIndex(value => itemHash(value) === old.last) : -1;
      const selected = values[(previous + 1) % values.length];
      next[key] = { source: sourceHash, last: itemHash(selected) };
      return selected;
    }
    const directories = useResume ? resumeDirectories(folders) : [];
    const files = useResume ? resumeCandidates(directories) : [];
    let folderSource = '';
    if (useResume) {
      folderSource = directories.map(folder => {
        const metadata = lstatSync(folder, { bigint: true });
        return [process.platform === 'win32' ? folder.toLowerCase() : folder, String(metadata.dev), String(metadata.ino)].join('\0');
      }).join('\0');
    }
    const selectedFiles = requestedFolder ? files.filter(file => process.platform === 'win32' ? dirname(file).toLowerCase() === requestedFolder.toLowerCase() : dirname(file) === requestedFolder) : files;
    if (useResume && !selectedFiles.length) throw new Error('Requested folder has no resume candidates');
    const resumePath = useResume ? choose('resume', selectedFiles, folderSource) : undefined;
    const headline = useHeadline ? choose('headline', settings.headlines, 'ordered-headlines') : undefined;
    let committed = false;
    function commit() {
      if (closed || committed) throw new Error('Rotation transaction is closed');
      localPath(stateFile, true, false);
      const temporary = join(root, `.state-${token}.tmp`);
      let descriptor                    ;
      try {
        descriptor = openSync(temporary, 'wx', 0o600);
        writeFileSync(descriptor, JSON.stringify(next) + '\n'); fsyncSync(descriptor);
        closeSync(descriptor); descriptor = undefined;
        renameSync(temporary, stateFile); committed = true;
      } finally {
        if (descriptor !== undefined) closeSync(descriptor);
        try { unlinkSync(temporary); } catch (error) { if ((error                         ).code !== 'ENOENT') throw error; }
      }
    }
    return { resumePath, headline, commit, close };
  } catch (error) { close(); throw error; }
}
