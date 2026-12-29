import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbInstanceForTests } from '@/lib/storage/db';
import {
  commitSmartImport,
  exportWardrobeZipBlob,
  inspectJsonImportText,
  inspectZipImportBytes,
} from '@/lib/storage/smartImport';
import { getAllGarments, resetAll } from '@/lib/storage/wardrobeRepo';

function validPngBytes(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x01, 0x90, 0x00, 0x00, 0x01, 0x90,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03,
  ]);
}

describe('Smart Import & Export (ZIP & ChatGPT JSON)', () => {
  beforeEach(async () => {
    await resetDbInstanceForTests();
    await getDb().delete();
    await resetDbInstanceForTests();
    await resetAll();
  });

  it('imports the documented docs/examples/sample-garments.json and skips duplicates on second append', async () => {
    const rawJson = fs.readFileSync(
      path.resolve('docs/examples/sample-garments.json'),
      'utf8'
    );
    const preview1 = await inspectJsonImportText(rawJson);
    expect(preview1.format).toBe('ai-json');
    expect(preview1.candidates).toHaveLength(2);
    expect(preview1.duplicateCount).toBe(0);

    const res1 = await commitSmartImport(preview1, 'append');
    expect(res1.addedCount).toBe(2);
    expect(res1.skippedDuplicates).toBe(0);
    expect(await getAllGarments()).toHaveLength(2);

    // Re-importing same file in Append mode detects both SHA-256 duplicates cleanly
    const preview2 = await inspectJsonImportText(rawJson);
    expect(preview2.duplicateCount).toBe(2);
    const res2 = await commitSmartImport(preview2, 'append');
    expect(res2.addedCount).toBe(0);
    expect(res2.skippedDuplicates).toBe(2);
    expect(await getAllGarments()).toHaveLength(2);
  });

  it('imports docs/examples/sample-wardrobe-import.zip and supports ZIP export round-trip', async () => {
    const zipBytes = new Uint8Array(
      fs.readFileSync(path.resolve('docs/examples/sample-wardrobe-import.zip'))
    );
    const preview = await inspectZipImportBytes(zipBytes);
    expect(preview.format).toBe('zip-package');
    expect(preview.candidates).toHaveLength(2);

    const commitRes = await commitSmartImport(preview, 'replace');
    expect(commitRes.mode).toBe('replace');
    expect(commitRes.addedCount).toBe(2);

    // Export complete ZIP package and re-inspect it round-trip
    const exportedZip = await exportWardrobeZipBlob();
    expect(exportedZip.garmentsCount).toBe(2);
    const rezipBytes = new Uint8Array(await exportedZip.blob.arrayBuffer());
    const reimportPreview = await inspectZipImportBytes(rezipBytes);
    expect(reimportPreview.candidates).toHaveLength(2);
    expect(reimportPreview.duplicateCount).toBe(2);
  });

  it('rejects zip-slip traversal paths and invalid binary signatures before touching IndexedDB', async () => {
    const evilZip = zipSync({
      'manifest.json': Buffer.from(
        JSON.stringify({
          version: 1,
          garments: [{ name: 'Bad Shirt', category: 'top', image: '../../etc/passwd' }],
        })
      ),
      'images/ok.png': validPngBytes(),
    });
    await expect(inspectZipImportBytes(evilZip)).rejects.toThrow(/unsafe file path/i);

    const corruptPngZip = zipSync({
      'manifest.json': Buffer.from(
        JSON.stringify({
          version: 1,
          garments: [{ name: 'Fake Image', category: 'top', image: 'images/fake.png' }],
        })
      ),
      'images/fake.png': Buffer.from('definitely not a png'),
    });
    await expect(inspectZipImportBytes(corruptPngZip)).rejects.toThrow(/image signature/i);
  });
});
