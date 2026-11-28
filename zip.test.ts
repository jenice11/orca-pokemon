import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, openZip, sniffArchive, type SpriteFile } from './panel/zip.ts';
import { realZip } from './test/real-zip.ts';
import { makeZip, type FixtureEntry } from './test/zip-fixture.ts';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

function sorted(files: SpriteFile[]): string[] {
  return files.map((file: SpriteFile): string => file.name).sort();
}

function open(bytes: Uint8Array<ArrayBuffer>): Promise<SpriteFile[]> {
  return openZip(new Blob([bytes]));
}

test('crc32 matches the standard check value', (): void => {
  assert.equal(crc32(text('123456789')), 0xcbf43926);
});

test('reads a zip made by the zip command line tool, inside a top-level folder', async (): Promise<void> => {
  const files: SpriteFile[] = await open(realZip());
  assert.deepEqual(sorted(files), ['idle.png', 'pack.json', 'sleep.png', 'walk.png']);
  const pack: SpriteFile = files.find((file: SpriteFile): boolean => file.name === 'pack.json')!;
  assert.equal(pack.size, 603);
  assert.equal(JSON.parse(await pack.text()).name, 'Mint Blob');
  const walk: Uint8Array = new Uint8Array(await files.find((file: SpriteFile): boolean => file.name === 'walk.png')!.arrayBuffer());
  assert.deepEqual([...walk.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('reads stored and deflated entries', async (): Promise<void> => {
  const long: string = 'abcdefgh'.repeat(500);
  const files: SpriteFile[] = await open(await makeZip([
    { name: 'pack.json', data: text('{}'), method: 0 },
    { name: 'a.png', data: text(long), method: 8 },
    { name: 'b.png', data: text(long), method: 0 }
  ]));
  assert.equal(await files[1].text(), long);
  assert.equal(await files[2].text(), long);
  assert.equal(files[1].size, long.length);
});

test('picks the shallowest sprite folder and ignores nested forms and junk', async (): Promise<void> => {
  const files: SpriteFile[] = await open(await makeZip([
    { name: '0025/AnimData.xml', data: text('<root/>') }, { name: '0025/Walk-Anim.png', data: text('w') },
    { name: '0025/0000/0001/AnimData.xml', data: text('<form/>') }, { name: '0025/0000/0001/Walk-Anim.png', data: text('f') },
    { name: '__MACOSX/0025/._AnimData.xml', data: text('x') }, { name: '0025/.DS_Store', data: text('x') }, { name: '0025/', data: text('') }
  ]));
  assert.deepEqual(sorted(files), ['AnimData.xml', 'Walk-Anim.png']);
  assert.equal(await files.find((file: SpriteFile): boolean => file.name === 'AnimData.xml')!.text(), '<root/>');
});

test('works with files at the top of the zip', async (): Promise<void> => {
  assert.deepEqual(sorted(await open(await makeZip([{ name: 'pack.json', data: text('{}') }, { name: 'walk.png', data: text('w') }]))), ['pack.json', 'walk.png']);
});

test('rejects zips with no sprite folder or more than one at the same depth', async (): Promise<void> => {
  await assert.rejects(open(await makeZip([{ name: 'readme.txt', data: text('x') }])), /no pack\.json or AnimData\.xml/);
  await assert.rejects(open(await makeZip([{ name: 'a/pack.json', data: text('{}') }, { name: 'b/pack.json', data: text('{}') }])), /more than one sprite folder/);
});

test('rejects things that are not usable zips', async (): Promise<void> => {
  await assert.rejects(open(new Uint8Array(100)), /not a zip file/);
  await assert.rejects(open(new Uint8Array(0)), /not a zip file/);
  const encrypted: FixtureEntry = { name: 'pack.json', data: text('{}'), flags: 1 };
  await assert.rejects(open(await makeZip([encrypted])), /Encrypted zips are not supported/);
  const broken: Uint8Array<ArrayBuffer> = await makeZip([{ name: 'pack.json', data: text('{}') }]);
  await assert.rejects(open(broken.slice(0, broken.length - 30)), /not a zip file|damaged/);
});

test('detects damaged and lying entries only when they are read', async (): Promise<void> => {
  const files: SpriteFile[] = await open(await makeZip([
    { name: 'pack.json', data: text('{}') },
    { name: 'bad-crc.png', data: text('hello'), crc: 123 },
    { name: 'lies-small.png', data: text('x'.repeat(2000)), method: 8, declaredSize: 10 },
    { name: 'lies-large.png', data: text('hello'), method: 8, declaredSize: 99 },
    { name: 'huge.png', data: text('hello'), declaredSize: 50 * 1024 * 1024 }
  ]));
  const find = (name: string): SpriteFile => files.find((file: SpriteFile): boolean => file.name === name)!;
  assert.equal(find('huge.png').size, 50 * 1024 * 1024, 'size is known without reading');
  await assert.rejects(find('bad-crc.png').arrayBuffer(), /bad-crc\.png: the zip entry is damaged/);
  await assert.rejects(find('lies-small.png').arrayBuffer(), /zip file is damaged/);
  await assert.rejects(find('lies-large.png').arrayBuffer(), /zip file is damaged/);
  await assert.rejects(find('huge.png').arrayBuffer(), /larger than 4 MB inside the zip/);
});

// First bytes of real archives made by tar, gzip, bzip2, xz and zip.
const REAL_HEADS: Record<string, string> = {
  'a.tar': 'YS50eHQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAwMDA2NDQAMDAwMDAwMAAwMDAwMDAwADAwMDAwMDAwMDA2ADE1MzAyNDc1NTc3ADAxMDU1MAAgMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB1c3RhciAgAHJvb3QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcm9vdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABoZWxsbwoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'a.tar.gz': 'H4sICH97CmsAA2EudGFyAO3QMQrCMAAF0MyeIieQVBNzng6CQyFQI3h8a0cHxaGI8N7yh798/rjv9x62lRannNdcvOazDUM5pkOupdQa0pBKSSGmjXetbtc+zjGGubW3P3zq/9TlPE1t9+sVAAAAAAAAAAAAfOsBb54jmAAoAAA=',
  'a.txt.bz2': 'QlpoOTFBWSZTWcHAgOIAAAFBAAAQAkSgADDNAMNGKZcXckU4UJDBwIDi',
  'a.txt.xz': '/Td6WFoAAATm1rRGAgAhARYAAAB0L+WjAQAFaGVsbG8KAAAApWCX8ZT2/eAAAR4GwS+kHR+2830BAAAAAARZWg==',
  'a.zip': 'UEsDBAoAAAAAAEQ3fF0gMDo2BgAAAAYAAAAFABwAYS50eHRVVAkAA397Cmt/ewprdXgLAAEEAAAAAAQAAAAAaGVsbG8KUEsBAh4DCgAAAAAARDd8XSAwOjYGAAAABgAAAAUAGAAAAAAAAQAAAKSBAAAAAGEudHh0VVQFAAN/ewprdXgLAAEEAAAAAAQAAAAAUEsFBgAAAAABAAEASwAAAEUAAAAAAA=='
};

function head(name: string): Blob {
  return new Blob([Uint8Array.from(atob(REAL_HEADS[name]), (character: string): number => character.charCodeAt(0))]);
}

test('sniffArchive recognises archives by their first bytes, not their name', async (): Promise<void> => {
  assert.equal(await sniffArchive(new Blob([realZip()])), 'zip');
  assert.equal(await sniffArchive(head('a.zip')), 'zip');
  assert.equal(await sniffArchive(head('a.tar')), 'tar');
  assert.equal(await sniffArchive(head('a.tar.gz')), 'gzip');
  assert.equal(await sniffArchive(head('a.txt.bz2')), 'bzip2');
  if (REAL_HEADS['a.txt.xz']) assert.equal(await sniffArchive(head('a.txt.xz')), 'xz');
  assert.equal(await sniffArchive(new Blob([Uint8Array.from([0x52, 0x61, 0x72, 0x21, 0x1a, 7, 1, 0])])), 'RAR');
  assert.equal(await sniffArchive(new Blob([Uint8Array.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4])])), '7z');
  assert.equal(await sniffArchive(new Blob([Uint8Array.from([0x50, 0x4b, 5, 6, ...new Array(18).fill(0)])])), 'zip', 'an empty zip');
});

test('sniffArchive says undefined for loose files and empty input', async (): Promise<void> => {
  assert.equal(await sniffArchive(new Blob(['{"name":"x"}'])), undefined);
  assert.equal(await sniffArchive(new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])])), undefined, 'a PNG');
  assert.equal(await sniffArchive(new Blob(['<AnimData/>'])), undefined);
  assert.equal(await sniffArchive(new Blob([])), undefined);
});
