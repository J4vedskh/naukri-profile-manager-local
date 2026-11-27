import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeResumeFilename } from '../dist/api/uploadResume.js';

test('normal PDF and DOCX names keep their original spelling, case, spaces and Unicode', () => {
  for (const name of [
    'Candidate_Resume_2026.pdf',
    'Candidate CV (Final) 2026.PDF',
    'José_简历.pdf',
    'Candidate Resume.docx',
    'Candidate CV (Final) 2026.DOCX',
    'José_简历.docx'
  ]) assert.equal(safeResumeFilename(name), name);
});

test('neither Windows nor Unix directory paths enter the upload name', () => {
  assert.equal(safeResumeFilename('C:\\Users\\Private\\Documents\\Candidate CV.pdf'), 'Candidate CV.pdf');
  assert.equal(safeResumeFilename('/home/private/resumes/Candidate CV.pdf'), 'Candidate CV.pdf');
  assert.equal(safeResumeFilename('..\\..\\Candidate CV.pdf'), 'Candidate CV.pdf');
  assert.equal(safeResumeFilename('C:\\Users\\Private\\Documents\\Candidate CV.docx'), 'Candidate CV.docx');
  assert.equal(safeResumeFilename('/home/private/resumes/Candidate CV.docx'), 'Candidate CV.docx');
});

test('multipart control/header characters and hidden direction controls are sanitized', () => {
  assert.equal(safeResumeFilename('Report"\r\nX: yes.pdf'), 'Report___X_ yes.pdf');
  assert.equal(safeResumeFilename('Report\u202e.exe.pdf'), 'Report_.exe.pdf');
  assert.equal(safeResumeFilename('CON.pdf'), '_CON.pdf');
  assert.equal(safeResumeFilename('...pdf'), 'resume.pdf');
  assert.throws(() => safeResumeFilename('resume.txt'));
});

test('long Unicode names remain valid UTF-8 and bounded while keeping the PDF extension', () => {
  const result = safeResumeFilename('简'.repeat(100) + '.PDF');
  assert.equal(Buffer.byteLength(result, 'utf8') <= 200, true);
  assert.equal(result.endsWith('.PDF'), true);
  assert.equal(result.includes('\ufffd'), false);
  assert.equal(Buffer.byteLength(safeResumeFilename('CON.' + 'a'.repeat(250) + '.pdf'), 'utf8') <= 200, true);
});

test('long Unicode DOCX names remain valid UTF-8 and retain their original uppercase extension', () => {
  const result = safeResumeFilename('简'.repeat(100) + '.DOCX');
  assert.equal(Buffer.byteLength(result, 'utf8') <= 200, true);
  assert.equal(result.endsWith('.DOCX'), true);
  assert.equal(result.includes('\ufffd'), false);
  assert.equal(
    Buffer.byteLength(safeResumeFilename('CON.' + 'a'.repeat(250) + '.docx'), 'utf8') <= 200,
    true
  );
});
