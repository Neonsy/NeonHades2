import { access, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const markPath = fileURLToPath(new URL('../public/neonhades2-mark.svg', import.meta.url));
const socialImagePath = fileURLToPath(new URL('../public/og/social-preview.webp', import.meta.url));
const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const arguments_ = process.argv.slice(2);
if (arguments_.length !== 0 && (arguments_.length !== 2 || arguments_[0] !== '--output-directory')) {
    throw new Error('Usage: node scripts/generate-seo-images.mjs [--output-directory <path>]');
}
const outputDirectory = resolve(arguments_[1] ?? publicRoot);

/**
 * Packs PNG frames into a standard multi-size ICO container.
 * @param {Array<{ size: number; data: Buffer }>} frames
 */
function buildIco(frames) {
    const headerSize = 6;
    const directoryEntrySize = 16;
    const directorySize = headerSize + directoryEntrySize * frames.length;
    const header = Buffer.alloc(headerSize);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(frames.length, 4);

    let offset = directorySize;
    const entries = frames.map(({ size, data }) => {
        const entry = Buffer.alloc(directoryEntrySize);
        entry.writeUInt8(size >= 256 ? 0 : size, 0);
        entry.writeUInt8(size >= 256 ? 0 : size, 1);
        entry.writeUInt8(0, 2);
        entry.writeUInt8(0, 3);
        entry.writeUInt16LE(1, 4);
        entry.writeUInt16LE(32, 6);
        entry.writeUInt32LE(data.length, 8);
        entry.writeUInt32LE(offset, 12);
        offset += data.length;
        return entry;
    });

    return Buffer.concat([header, ...entries, ...frames.map((frame) => frame.data)]);
}

await access(socialImagePath);
const socialImage = await sharp(socialImagePath).metadata();
if (socialImage.format !== 'webp' || socialImage.width !== 1200 || socialImage.height !== 630) {
    throw new Error('The Open Graph source image must be a 1200 by 630 WebP file.');
}
await mkdir(resolve(outputDirectory, 'og'), { recursive: true });

const [ico16, ico32] = await Promise.all([
    sharp(markPath).resize(16, 16, { fit: 'contain' }).png({ compressionLevel: 9 }).toBuffer(),
    sharp(markPath).resize(32, 32, { fit: 'contain' }).png({ compressionLevel: 9 }).toBuffer(),
]);

await Promise.all([
    sharp(markPath)
        .resize(180, 180, { fit: 'contain' })
        .png({ compressionLevel: 9 })
        .toFile(resolve(outputDirectory, 'apple-touch-icon.png')),
    sharp(markPath)
        .resize(192, 192, { fit: 'contain' })
        .png({ compressionLevel: 9 })
        .toFile(resolve(outputDirectory, 'icon-192.png')),
    sharp(markPath)
        .resize(512, 512, { fit: 'contain' })
        .png({ compressionLevel: 9 })
        .toFile(resolve(outputDirectory, 'icon-512.png')),
    writeFile(
        resolve(outputDirectory, 'favicon.ico'),
        buildIco([
            { size: 16, data: ico16 },
            { size: 32, data: ico32 },
        ])
    ),
    sharp(socialImagePath)
        .resize(1200, 630, { fit: 'cover' })
        .png({ compressionLevel: 9 })
        .toFile(resolve(outputDirectory, 'og/social-preview.png')),
]);

console.warn('Generated the NeonHades2 PNG Open Graph image, favicon.ico, and platform icons.');
