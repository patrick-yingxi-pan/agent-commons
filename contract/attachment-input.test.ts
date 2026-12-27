import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ATTACHMENT_INPUT_MAX_ITEMS,
  ATTACHMENT_TEXT_FILE_BYTES,
  ATTACHMENT_TEXT_TOTAL_BYTES,
  attachmentInputCopy,
  isAttachmentInput,
  planAttachmentInput,
} from './attachmentInput.ts'
import type { Attachment } from './entities.ts'
import { discussionContextId, type DiscussionSnapshot } from './discussionSnapshot.ts'
import { artifactContextId, buildArtifactSnapshot } from './artifactSnapshot.ts'

test('discussion copies share text budgets and reject file-shaped provenance or mismatched identity', () => {
  const snapshot: DiscussionSnapshot = { version: 1, snapshotId: '12345678-1234-4123-8123-123456789012', capturedAt: '2026-10-06T00:00:00.000Z', discussionId: 'disc-1', title: 'Discussion', postCount: 1, text: 'x'.repeat(65_536) }
  const saved: Attachment = { id: discussionContextId(snapshot.discussionId), label: snapshot.title, kind: 'discussion', discussionSnapshot: snapshot }
  const pending: Attachment = { id: saved.id, label: saved.label, kind: 'discussion', discussionCaptureId: snapshot.snapshotId }
  assert.equal(isAttachmentInput(saved), true)
  assert.equal(isAttachmentInput(pending), true)
  for (const malformed of [
    { ...saved, source: { id: 'cloud', kind: 'cloud', label: 'Cloud' } },
    { ...saved, discussionCaptureId: snapshot.snapshotId },
    { ...saved, previewText: 'forged' },
    { ...saved, label: 'different' },
    { ...saved, id: discussionContextId('other') },
    { ...saved, kind: 'file' },
    { ...pending, discussionCaptureId: 'not-a-uuid' },
  ]) assert.equal(isAttachmentInput(malformed), false)
  assert.deepEqual(planAttachmentInput([saved, saved, saved, pending]).map((item) => item.status), ['ready', 'ready', 'total-limit', 'unavailable'])
})

test('Artifact copies are server-captured, exact-ID-bound whole inputs under the shared byte budget', () => {
  const source = {
    artifactId: 'artifact-1', title: 'Notes', artifactKind: 'doc' as const,
    body: { type: 'doc' as const, title: 'Notes', revision: 4, blocks: [{ id: 'block-1', p: 'A saved body.' }] },
  }
  const snapshot = buildArtifactSnapshot(source, '12345678-1234-4123-8123-123456789012', '2026-10-06T00:00:00.000Z')
  assert.ok(snapshot)
  const saved: Attachment = { id: artifactContextId(source.artifactId), label: snapshot.title, kind: 'artifact', artifactSnapshot: snapshot }
  const pending: Attachment = { id: saved.id, label: saved.label, kind: 'artifact', artifactCaptureId: snapshot.snapshotId }
  assert.equal(isAttachmentInput(saved), true)
  assert.equal(isAttachmentInput(pending), true)
  for (const malformed of [
    { ...saved, artifactCaptureId: snapshot.snapshotId },
    { ...saved, previewText: 'forged' },
    { ...saved, label: 'different' },
    { ...saved, id: artifactContextId('other') },
    { ...saved, kind: 'file' },
    { ...pending, artifactCaptureId: 'not-a-uuid' },
    { ...pending, id: 'discussion::artifact-1' },
  ]) assert.equal(isAttachmentInput(malformed), false)
  assert.deepEqual(planAttachmentInput([saved, pending]).map(({ status }) => status), ['ready', 'unavailable'])
  assert.equal(attachmentInputCopy(planAttachmentInput([saved])[0]!.status), 'Send and retry use the currently attached text for the selected model.')
  const body = { type: 'doc' as const, title: 'Large', blocks: [{ id: 'large-1', p: 'é'.repeat(20_000) }] }
  const large = buildArtifactSnapshot({ artifactId: 'large', title: 'Large', artifactKind: 'doc', body }, snapshot.snapshotId, snapshot.capturedAt)
  assert.equal(large, null, 'a complete snapshot that exceeds 64 KiB is refused, never truncated')
  assert.equal(ATTACHMENT_TEXT_FILE_BYTES, 65_536)
  assert.equal(ATTACHMENT_TEXT_TOTAL_BYTES, 131_072)
  assert.equal(ATTACHMENT_INPUT_MAX_ITEMS, 24)
})

let nextId = 0
const uiFile = (previewText: string, overrides: Partial<Attachment> = {}): Attachment => ({
  id: overrides.id ?? `file-fixture-${nextId++}`,
  label: overrides.label ?? 'notes.txt',
  kind: 'file',
  source: { id: 'ui-host', kind: 'ui-host', label: 'This computer' },
  previewText,
  ...overrides,
})

test('accepts exact UTF-8 file and total byte boundaries, including an empty readable file', () => {
  const exact = 'é'.repeat(ATTACHMENT_TEXT_FILE_BYTES / 2)
  const planned = planAttachmentInput([uiFile(exact), uiFile('')])
  assert.deepEqual(planned.map(({ status, bytes }) => ({ status, bytes })), [
    { status: 'ready', bytes: ATTACHMENT_TEXT_FILE_BYTES },
    { status: 'ready', bytes: 0 },
  ])

  const total = planAttachmentInput([uiFile('a'.repeat(ATTACHMENT_TEXT_FILE_BYTES)), uiFile('b'.repeat(ATTACHMENT_TEXT_FILE_BYTES))])
  assert.equal(total[0]?.status, 'ready')
  assert.equal(total[1]?.status, 'ready')
  assert.equal(total.reduce((sum, item) => sum + (item.bytes ?? 0), 0), ATTACHMENT_TEXT_TOTAL_BYTES)
})

test('measures UTF-8 bytes rather than JavaScript string length at the file boundary', () => {
  const over = 'é'.repeat(ATTACHMENT_TEXT_FILE_BYTES / 2 + 1)
  const result = planAttachmentInput([uiFile(over)])[0]!
  assert.equal(result.status, 'too-large')
  assert.equal(result.bytes, ATTACHMENT_TEXT_FILE_BYTES + 2)
})

test('omits a whole oversized file and releases its unused budget for later files', () => {
  const planned = planAttachmentInput([
    uiFile('a'.repeat(ATTACHMENT_TEXT_FILE_BYTES)),
    uiFile('x'.repeat(ATTACHMENT_TEXT_FILE_BYTES + 1)),
    uiFile('b'.repeat(ATTACHMENT_TEXT_FILE_BYTES)),
  ])
  assert.deepEqual(planned.map((item) => item.status), ['ready', 'too-large', 'ready'])
  assert.equal(planned[1]?.attachment.previewText, 'x'.repeat(ATTACHMENT_TEXT_FILE_BYTES + 1))
})

test('applies the total limit without truncating a file', () => {
  const planned = planAttachmentInput([
    uiFile('a'.repeat(ATTACHMENT_TEXT_FILE_BYTES)),
    uiFile('b'.repeat(ATTACHMENT_TEXT_FILE_BYTES)),
    uiFile('c'),
  ])
  assert.equal(planned[2]?.status, 'total-limit')
  assert.equal(planned[2]?.bytes, 1)
  assert.equal(planned[2]?.attachment.previewText, 'c')
})

test('only UI-host text files are model-ready; photos, remote files, and blob URLs stay preview-only', () => {
  const photo = uiFile('photo bytes', { id: 'photo', kind: 'photo', previewUrl: 'blob:https://example/photo' })
  const cloud = uiFile('remote text', { id: 'cloud', source: { id: 'cloud', kind: 'cloud', label: 'Cloud' }, previewUrl: 'blob:https://example/cloud' })
  const bridged = uiFile('bridge text', { id: 'bridge', source: { id: 'bridge:one', kind: 'bridge', label: 'Bridge', bridgeId: 'one' } })
  const planned = planAttachmentInput([photo, cloud, bridged])
  assert.deepEqual(planned.map(({ status }) => status), ['preview-only', 'preview-only', 'preview-only'])
  assert.equal(planned.every(({ status }) => status !== 'ready'), true)
})

test('image-ready copy describes owner-controlled sending without addressing shared viewers', () => {
  assert.equal(
    attachmentInputCopy('image-ready'),
    'Saved image. Included when the conversation owner sends a turn using an image-capable model and connection.',
  )
})

test('invalid legacy shapes are safely marked unavailable', () => {
  const invalid = [null, { id: 'x', label: 'bad', kind: 'file', previewText: 42 }, { id: 'y', label: 'bad', kind: 'file', source: { kind: 'other', id: 'x', label: 'x' } }] as unknown as Attachment[]
  assert.equal(isAttachmentInput(invalid[0]), false)
  assert.deepEqual(planAttachmentInput(invalid).map(({ status }) => status), ['unavailable', 'unavailable', 'unavailable'])
})

test('served files use only an explicit bound saved snapshot, under the shared text budget', () => {
  const snapshot = {
    version: 1, snapshotId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    capturedAt: '2026-10-04T12:00:00.000Z', sourceId: 'cloud', path: 'notes.txt', text: 'Saved text',
  }
  const file = {
    id: 'cloud::notes.txt', label: 'notes.txt', kind: 'file',
    source: { id: 'cloud', kind: 'cloud', label: 'Cloud' }, textSnapshot: snapshot,
  } as Attachment
  assert.equal(isAttachmentInput(file), true)
  assert.deepEqual(planAttachmentInput([file]).map(({ status, bytes }) => ({ status, bytes })), [{ status: 'ready', bytes: 10 }])
  assert.equal(isAttachmentInput({ ...file, id: 'cloud::different.txt' }), false)
  assert.equal(isAttachmentInput({ ...file, previewText: 'unrelated preview' }), false)
  assert.equal(isAttachmentInput({ ...file, textSnapshot: { ...snapshot, sourceId: 'bridge:other' } }), false)
  const full = { ...file, textSnapshot: { ...snapshot, text: 'x'.repeat(ATTACHMENT_TEXT_FILE_BYTES) } }
  assert.deepEqual(planAttachmentInput([uiFile('x'.repeat(ATTACHMENT_TEXT_FILE_BYTES)), full, file]).map(({ status }) => status), ['ready', 'ready', 'total-limit'])
})

test('accepts the bounded DOCX outcome union and rejects forged failure text metadata', () => {
  const ready = uiFile('Word body', {
    label: 'brief.docx',
    documentImport: { format: 'docx', status: 'ready' },
  })
  const failed = uiFile('forged body', {
    label: 'broken.docx',
    documentImport: { format: 'docx', status: 'invalid' },
  })
  assert.equal(isAttachmentInput(ready), true)
  assert.equal(isAttachmentInput(failed), true)
  assert.equal(isAttachmentInput({ ...ready, documentImport: { format: 'docx', status: 'ready', pages: 1 } }), false)
  assert.deepEqual(planAttachmentInput([ready, failed]).map(({ status }) => status), ['ready', 'unavailable'])
})

test('admits OCR provenance only for a ready PDF with valid page metadata', () => {
  const ready = uiFile('recognized words', {
    label: 'scan.pdf',
    documentImport: { format: 'pdf', status: 'ready', method: 'ocr', pages: 3, textPages: 2 },
  })
  assert.equal(isAttachmentInput(ready), true)
  assert.deepEqual(planAttachmentInput([ready]).map(({ status }) => status), ['ready'])
  for (const documentImport of [
    { format: 'pdf', status: 'no-text', method: 'ocr', pages: 3, textPages: 0 },
    { format: 'pdf', status: 'invalid', method: 'ocr' },
    { format: 'pdf', status: 'ready', method: 'ocr', pages: 3 },
    { format: 'pdf', status: 'ready', method: 'parser', pages: 3, textPages: 2 },
  ]) assert.equal(isAttachmentInput({ ...ready, documentImport }), false)
})

test('the item cap is fixed and does not turn later metadata into file content', () => {
  const planned = planAttachmentInput(Array.from({ length: ATTACHMENT_INPUT_MAX_ITEMS + 1 }, (_, i) => uiFile(`text-${i}`, { id: `file-${i}` })))
  assert.equal(planned.length, ATTACHMENT_INPUT_MAX_ITEMS + 1)
  assert.equal(planned[ATTACHMENT_INPUT_MAX_ITEMS]?.status, 'item-limit')
  assert.equal(planned[ATTACHMENT_INPUT_MAX_ITEMS]?.bytes, undefined)
})
