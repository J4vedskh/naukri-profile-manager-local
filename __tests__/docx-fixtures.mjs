import { crc32, deflateRawSync } from 'node:zlib';

export const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
export const manifest = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${wordType}"/></Types>`;
export const relationships = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
export const document = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Synthetic resume</w:t></w:r></w:p></w:body></w:document>';
export function docxParts() {
  return [
    { name: '[Content_Types].xml', content: manifest },
    { name: '_rels/.rels', content: relationships },
    { name: 'word/document.xml', content: document }
  ];
}

// Tiny independent ZIP writer for controlled malformed and valid test inputs.
// It writes no files and imports no production validation logic.
export function zip(parts = docxParts(), method = 8) {
  const local = [], central = [];
  let offset = 0, directorySize = 0;
  for (const part of parts) {
    const name = Buffer.from(part.name), body = Buffer.from(part.content);
    const compression = part.method ?? method;
    const data = compression === 8 ? deflateRawSync(body) : body;
    const checksum = part.crc ?? crc32(body);
    const size = part.size ?? body.length;
    const flags = part.flags ?? 0;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(part.localFlags ?? flags, 6); header.writeUInt16LE(part.localMethod ?? compression, 8);
    if (!(flags & 8)) { header.writeUInt32LE(checksum, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(size, 22); }
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, data);
    const descriptor = flags & 8 ? Buffer.alloc(part.unsignedDescriptor ? 12 : 16) : Buffer.alloc(0);
    if (descriptor.length) {
      const position = part.unsignedDescriptor ? 0 : 4;
      if (position) descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(part.descriptorCrc ?? checksum, position);
      descriptor.writeUInt32LE(data.length, position + 4); descriptor.writeUInt32LE(size, position + 8);
      local.push(descriptor);
    }
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(flags, 8); entry.writeUInt16LE(compression, 10);
    entry.writeUInt32LE(checksum, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(part.attributes ?? 0, 38); entry.writeUInt32LE(offset, 42);
    central.push(entry, name); directorySize += entry.length + name.length;
    offset += header.length + name.length + data.length + descriptor.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directorySize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}
