import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const originalStorageDir = process.env.STORAGE_LOCAL_DIR;
const isolatedStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-api-test-storage-'));

process.env.STORAGE_LOCAL_DIR = isolatedStorageDir;

afterAll(() => {
  if (originalStorageDir === undefined) {
    delete process.env.STORAGE_LOCAL_DIR;
  } else {
    process.env.STORAGE_LOCAL_DIR = originalStorageDir;
  }

  fs.rmSync(isolatedStorageDir, { recursive: true, force: true });
});
