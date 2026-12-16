// Node adapter for ByteSource, used only by the command-line test scripts.
import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import type { ByteSource } from '../src/ripper/dbpf';

export async function nodeSource(path: string, name = basename(path)): Promise<ByteSource> {
  const fh = await open(path, 'r');
  const { size } = await fh.stat();
  return {
    name,
    size,
    read: async (offset, length) => {
      const buf = new Uint8Array(length);
      await fh.read(buf, 0, length, offset);
      return buf;
    },
  };
}
