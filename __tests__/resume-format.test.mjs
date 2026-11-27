import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasResumeFormat, resumeContentType } from '../dist/utils/resumeFormat.js';
import { zip, docxParts, manifest, wordType } from './docx-fixtures.mjs';

test('PDF and stored/deflated DOCX content is recognized with the correct MIME', () => {
  assert.equal(hasResumeFormat(Buffer.from('%PDF-1.4\nsynthetic'), '.PDF'), true);
  for (const method of [0, 8]) assert.equal(hasResumeFormat(zip(docxParts(), method), '.DOCX'), true);
  assert.equal(resumeContentType('.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(resumeContentType('.pdf'), 'application/pdf');
  for (const extension of ['.doc', '.docm', '.exe']) assert.throws(() => resumeContentType(extension));
});

const invalid = {
  'conflicting document type overrides': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: manifest.replace('</Types>', '<Override PartName="/word/document.xml" ContentType="application/octet-stream"/></Types>') } : p),
  'encoded duplicate part aliases': () => [...docxParts(), { name: 'word/%64ocument.xml', content: 'alias' }],
  'encoded macro part aliases': () => [...docxParts(), { name: 'word/%76baProject.bin', content: 'synthetic macro' }],
  'bad streaming descriptors': () => docxParts().map(p => ({ ...p, flags: 8, descriptorCrc: 1 })),
  'unterminated XML comments': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: manifest + '<!--'.repeat(128) } : p),
  'unparsed XML attributes': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: manifest.replace('<Types ', '<Types invalid ') } : p),
  'a body mentioned only inside CDATA': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, content: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><![CDATA[<w:body/>]]></w:document>' } : p),
  'mismatched qualified closing elements': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, content: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body></x:body></w:document>' } : p),
  'encrypted entries': () => docxParts().map(p => ({ ...p, flags: 1 })),
  'macro parts': () => [...docxParts(), { name: 'word/vbaProject.bin', content: 'synthetic macro' }],
  'embedded executables': () => [...docxParts(), { name: 'word/embeddings/payload.exe', content: 'synthetic binary' }],
  'ZIP path traversal': () => [...docxParts(), { name: '../outside.txt', content: 'test' }],
  'backslash ZIP paths': () => [...docxParts(), { name: 'word\\unexpected.xml', content: 'test' }],
  'duplicate Word parts': () => [...docxParts(), docxParts()[2]],
  'missing root relationships': () => docxParts().filter(p => p.name !== '_rels/.rels'),
  'incorrect main document target': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: manifest.replace('/word/document.xml', '/other.xml') } : p),
  'a Word MIME mentioned only in a comment': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: `<Types><!--${wordType}--></Types>` } : p),
  'non-Word main XML': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, content: '<not-a-word-document/>' } : p),
  'XML entity declarations': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: '<!DOCTYPE Types [<!ENTITY unsafe SYSTEM "file:///private">]>' + manifest } : p),
  'bad CRC': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, crc: 1 } : p),
  'unsupported compression': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, method: 99 } : p),
  'different local encryption flags': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, localFlags: 1 } : p),
  'excessive declared uncompressed size': () => docxParts().map(p => p.name === 'word/document.xml' ? { ...p, size: 100 * 1024 * 1024 } : p),
  'oversized compressed XML despite a false declared size': () => docxParts().map(p => p.name === '[Content_Types].xml' ? { ...p, content: 'x'.repeat(1024 * 1024 + 1), size: 100 } : p),
  'symlink parts': () => [...docxParts(), { name: 'word/link', content: 'target', attributes: 0xa1ff0000 }]
};
for (const [description, fixture] of Object.entries(invalid)) test(`DOCX rejects ${description}`, () => {
  assert.equal(hasResumeFormat(zip(fixture()), '.docx'), false);
});

test('valid signed and unsigned streaming ZIP data descriptors are supported', () => {
  for (const unsignedDescriptor of [false, true]) assert.equal(hasResumeFormat(zip(docxParts().map(p => ({ ...p, flags: 8, unsignedDescriptor }))), '.docx'), true);
});

test('streaming headers cannot contradict the authoritative descriptor', () => {
  const data = zip(docxParts().map(p => ({ ...p, flags: 8 })));
  data.writeUInt32LE(1, 14);
  assert.equal(hasResumeFormat(data, '.docx'), false);
});

test('Strict OOXML namespaces and UTF-16 XML remain compatible', () => {
  const parts = docxParts().map(part => ({
    ...part,
    content: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(part.content.replace('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'), 'utf16le')])
  }));
  assert.equal(hasResumeFormat(zip(parts), '.docx'), true);
});

test('truncated DOCX and renamed PDFs or arbitrary ZIPs are rejected', () => {
  const valid = zip();
  for (const size of [0, 1, 4, 21, 40, valid.length - 1]) assert.equal(hasResumeFormat(valid.subarray(0, size), '.docx'), false);
  assert.equal(hasResumeFormat(Buffer.from('%PDF-1.4\nsynthetic'), '.docx'), false);
  assert.equal(hasResumeFormat(zip([{ name: 'readme.txt', content: 'not Word' }]), '.docx'), false);
});
