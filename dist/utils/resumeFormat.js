import { crc32, inflateRawSync } from 'node:zlib';

const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const wordMainType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const endRecord = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const maxFile = 10 * 1024 * 1024;

export function resumeContentType(extension        )         {
  switch (extension.toLowerCase()) {
    case '.pdf': return 'application/pdf';
    case '.docx': return docxMime;
    default: throw new Error('Invalid resume extension');
  }
}

                                                                                                                   

function entities(value        )         {
  const chunks           = [];
  let from = 0, at        ;
  while ((at = value.indexOf('&', from)) !== -1) {
    const end = value.indexOf(';', at + 1);
    if (end < 0 || end - at > 32) throw new Error('Invalid XML entity');
    const entity = value.slice(at + 1, end);
    const named                         = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    let decoded = named[entity];
    if (decoded === undefined) {
      if (!/^#(?:[0-9]+|x[0-9a-fA-F]+)$/.test(entity)) throw new Error('Unknown XML entity');
      const point = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      if (!Number.isInteger(point) || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff) || (point < 32 && ![9, 10, 13].includes(point))) throw new Error('Invalid XML character');
      decoded = String.fromCodePoint(point);
    }
    chunks.push(value.slice(from, at), decoded);
    from = end + 1;
  }
  chunks.push(value.slice(from));
  return chunks.join('');
}

function attributes(source        )                      {
  const values = new Map                ();
  const namePattern = /[A-Za-z_][\w:.-]*/y;
  let at = 0;
  while (at < source.length) {
    if (!/\s/.test(source[at])) throw new Error('Invalid XML attributes');
    while (at < source.length && /\s/.test(source[at])) at++;
    if (at === source.length) break;
    namePattern.lastIndex = at;
    const name = namePattern.exec(source);
    if (!name || values.has(name[0]) || values.size >= 64) throw new Error('Invalid XML attribute');
    at = namePattern.lastIndex;
    while (/\s/.test(source[at] || '') && at < source.length) at++;
    if (source[at++] !== '=') throw new Error('Invalid XML attribute');
    while (/\s/.test(source[at] || '') && at < source.length) at++;
    const quote = source[at++];
    if (quote !== '"' && quote !== "'") throw new Error('Unquoted XML attribute');
    const end = source.indexOf(quote, at);
    if (end < 0 || source.slice(at, end).includes('<')) throw new Error('Invalid XML attribute');
    values.set(name[0], entities(source.slice(at, end)));
    at = end + 1;
  }
  return values;
}

// Bounded structural XML scanner, not an OOXML schema validator. No DTD,
// external entities, XInclude, Office execution or relationship dereferencing.
function scanXml(bytes        , visit                                                                                )       {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('Invalid XML text');
  const stack                                                           = [];
  let at = 0, roots = 0, nodes = 0, declaration = false;
  while (at < text.length) {
    const open = text.indexOf('<', at);
    const segment = text.slice(at, open < 0 ? text.length : open);
    if (!stack.length && segment.trim()) throw new Error('Text outside XML root');
    entities(segment);
    if (open < 0) break;
    if (text.startsWith('<!--', open)) {
      const end = text.indexOf('-->', open + 4);
      if (end < 0) throw new Error('Unterminated XML comment');
      at = end + 3; continue;
    }
    if (text.startsWith('<![CDATA[', open)) {
      const end = text.indexOf(']]>', open + 9);
      if (!stack.length || end < 0) throw new Error('Invalid CDATA');
      at = end + 3; continue;
    }
    if (text.startsWith('<?', open)) {
      const end = text.indexOf('?>', open + 2);
      if (roots || declaration || !text.startsWith('<?xml ', open) || end < 0 || end - open > 512) throw new Error('XML instructions blocked');
      declaration = true; at = end + 2; continue;
    }
    if (text.startsWith('<!', open)) throw new Error('XML declarations blocked');
    let end = open + 1, quote = '';
    for (; end < text.length && end - open <= 8192; end++) {
      const char = text[end];
      if (quote) { if (char === quote) quote = ''; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === '>') break;
      else if (char === '<') throw new Error('Invalid XML tag');
    }
    if (end >= text.length || end - open > 8192 || quote) throw new Error('Invalid XML tag');
    let tag = text.slice(open + 1, end);
    if (tag.startsWith('/')) {
      if (stack.pop()?.name !== tag.slice(1).trim()) throw new Error('Mismatched XML element');
    } else {
      const selfClosing = tag.endsWith('/');
      if (selfClosing) tag = tag.slice(0, -1);
      const match = /^((?:[A-Za-z_][\w.-]*:)?[A-Za-z_][\w.-]*)/.exec(tag);
      if (!match || match[1].length > 256 || ++nodes > 100000 || stack.length >= 128) throw new Error('Invalid XML element');
      const attrs = attributes(tag.slice(match[1].length));
      const namespaces = new Map(stack.at(-1)?.namespaces || [['xml', 'http://www.w3.org/XML/1998/namespace']]);
      for (const [name, value] of attrs) if (name === 'xmlns' || name.startsWith('xmlns:')) namespaces.set(name === 'xmlns' ? '' : name.slice(6), value);
      if (namespaces.size > 64) throw new Error('Too many XML namespaces');
      const pieces = match[1].split(':'), prefix = pieces.length === 2 ? pieces[0] : '', local = pieces.at(-1) ;
      if (prefix && !namespaces.has(prefix)) throw new Error('Unknown XML prefix');
      if (!stack.length && ++roots !== 1) throw new Error('Multiple XML roots');
      visit(namespaces.get(prefix) || '', local, attrs, stack.length);
      if (!selfClosing) stack.push({ name: match[1], namespaces });
    }
    at = end + 1;
  }
  if (roots !== 1 || stack.length) throw new Error('Incomplete XML');
}

function validParts(parts                   , data        )          {
  function read(name        , limit        )         {
    const part = parts.get(name);
    if (!part || !part.plain || part.plain > limit) throw new Error('Required Word part missing or oversized');
    const compressed = data.subarray(part.start, part.start + part.compressed);
    const content = part.method === 8 ? inflateRawSync(compressed, { maxOutputLength: limit }) : compressed;
    if (content.length !== part.plain || crc32(content) !== part.checksum) throw new Error('Corrupt Word part');
    return content;
  }
  const typesNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types';
  let overrides = 0, correctType = false;
  scanXml(read('[Content_Types].xml', 1024 * 1024), (ns, local, attrs, depth) => {
    if ((!depth && (ns !== typesNamespace || local !== 'Types')) || [...attrs.values()].some(value => /macroEnabled|vbaProject|activeX|oleObject/i.test(value))) throw new Error('Unsupported content type');
    if (ns === typesNamespace && local === 'Override' && depth === 1 && attrs.get('PartName') === '/word/document.xml') { overrides++; correctType = attrs.get('ContentType') === wordMainType; }
  });
  if (overrides !== 1 || !correctType) return false;
  const relsNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const officeTypes = ['http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', 'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument'];
  let links = 0, correctLink = false;
  scanXml(read('_rels/.rels', 1024 * 1024), (ns, local, attrs, depth) => {
    if (!depth && (ns !== relsNamespace || local !== 'Relationships')) throw new Error('Invalid relationships');
    if (depth === 1 && ns === relsNamespace && local === 'Relationship' && officeTypes.includes(attrs.get('Type') || '')) {
      links++; correctLink = ['word/document.xml', '/word/document.xml'].includes(attrs.get('Target') || '') && (!attrs.has('TargetMode') || attrs.get('TargetMode') === 'Internal');
    }
  });
  if (links !== 1 || !correctLink) return false;
  const wordNamespaces = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'];
  let bodies = 0, documentNamespace = '';
  scanXml(read('word/document.xml', 8 * 1024 * 1024), (ns, local, _attrs, depth) => {
    if (!depth) { if (local !== 'document' || !wordNamespaces.includes(ns)) throw new Error('Invalid Word document'); documentNamespace = ns; }
    if (depth === 1 && local === 'body' && ns === documentNamespace) bodies++;
  });
  return bodies === 1;
}

// Inspect ZIP metadata and only inflate three bounded OOXML parts in memory.
// Never extract files, resolve entities/relationships, open Word or execute code.
function isWordDocument(data        )          {
  if (data.length < 22 || data.length > maxFile || data.readUInt32LE(0) !== 0x04034b50) return false;
  const lowestEnd = Math.max(0, data.length - 22 - 0xffff);
  let end = data.lastIndexOf(endRecord, data.length - 22);
  while (end >= lowestEnd && end + 22 + data.readUInt16LE(end + 20) !== data.length) end = end > 0 ? data.lastIndexOf(endRecord, end - 1) : -1;
  if (end < lowestEnd || data.readUInt32LE(end + 4) !== 0) return false;
  const count = data.readUInt16LE(end + 10);
  if (!count || count > 2048 || data.readUInt16LE(end + 8) !== count) return false;
  let offset = data.readUInt32LE(end + 16);
  const directory = offset;
  if (directory + data.readUInt32LE(end + 12) !== end) return false;
  const parts = new Map              ();
  const names = new Set        ();
  const ranges                          = [];
  let totalPlain = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || data.readUInt32LE(offset) !== 0x02014b50) return false;
    const flags = data.readUInt16LE(offset + 8), method = data.readUInt16LE(offset + 10);
    if (data.readUInt16LE(offset + 6) > 20 || flags & ~0x080e || (method !== 0 && method !== 8) || data.readUInt16LE(offset + 34) !== 0) return false;
    const nameLength = data.readUInt16LE(offset + 28), nameEnd = offset + 46 + nameLength;
    const next = nameEnd + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
    if (!nameLength || next > end) return false;
    const name = data.toString('utf8', offset + 46, nameEnd), decoded = decodeURIComponent(name);
    if ([name, decoded].some(value => /[\\:\x00-\x1f\x7f\ufffd]/.test(value) || value.startsWith('/') || value.split('/').some(segment => segment === '..' || segment === '.'))) return false;
    const lower = decoded.toLowerCase();
    if (names.has(lower) || /(^|\/)(vbaproject|vbadata)\.|(^|\/)(activex|embeddings)\//i.test(decoded)) return false;
    names.add(lower);
    const unixType = (data.readUInt32LE(offset + 38) >>> 16) & 0xf000;
    if (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000) return false;
    const local = data.readUInt32LE(offset + 42), compressed = data.readUInt32LE(offset + 20), plain = data.readUInt32LE(offset + 24), checksum = data.readUInt32LE(offset + 16);
    totalPlain += plain;
    if (plain > 20 * 1024 * 1024 || totalPlain > 50 * 1024 * 1024 || local + 30 > directory || data.readUInt32LE(local) !== 0x04034b50) return false;
    if (data.readUInt16LE(local + 6) !== flags || data.readUInt16LE(local + 8) !== method) return false;
    const localNameEnd = local + 30 + data.readUInt16LE(local + 26), start = localNameEnd + data.readUInt16LE(local + 28);
    if (start + compressed > directory || data.toString('utf8', local + 30, localNameEnd) !== name || (method === 0 && plain !== compressed)) return false;
    if (!(flags & 8) && (data.readUInt32LE(local + 14) !== checksum || data.readUInt32LE(local + 18) !== compressed || data.readUInt32LE(local + 22) !== plain)) return false;
    if (flags & 8 && [[14, checksum], [18, compressed], [22, plain]].some(([field, expected]) => data.readUInt32LE(local + field) !== 0 && data.readUInt32LE(local + field) !== expected)) return false;
    let rangeEnd = start + compressed;
    if (flags & 8) {
      const matches = (position        ) => position + 12 <= directory && data.readUInt32LE(position) === checksum && data.readUInt32LE(position + 4) === compressed && data.readUInt32LE(position + 8) === plain;
      if (rangeEnd + 16 <= directory && data.readUInt32LE(rangeEnd) === 0x08074b50 && matches(rangeEnd + 4)) rangeEnd += 16;
      else if (matches(rangeEnd)) rangeEnd += 12;
      else return false;
    }
    ranges.push([local, rangeEnd]);
    parts.set(decoded, { name, start, compressed, plain, method, checksum });
    offset = next;
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges[0][0] !== 0 || ranges.at(-1) [1] !== directory || ranges.some((range, i) => i > 0 && range[0] !== ranges[i - 1][1])) return false;
  return offset === end && validParts(parts, data);
}

export function hasResumeFormat(data        , extension        )          {
  try {
    return data.length <= maxFile && (resumeContentType(extension) === docxMime ? isWordDocument(data) : data.subarray(0, 5).toString() === '%PDF-');
  } catch { return false; }
}
