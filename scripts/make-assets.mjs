// Renders the source images for the Android icon and splash screen from scripts/icon.mjs, and the icons of the website.
// Run: node scripts/make-assets.mjs && npx capacitor-assets generate --android, then undo what that does to res/mipmap-anydpi-v26:
// those two files use the vector drawings res/drawable/ic_dart*.xml, which are sharp at every size and include the one-colour icon.
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { dart, ground, svg } from './icon.mjs';
const png = (px, body, to) => sharp(Buffer.from(svg(px, body))).png().toFile(to);
await png(1024, ground() + dart(0.88), 'assets/icon-only.png');
await png(1024, dart(0.88), 'assets/icon-foreground.png');
await png(1024, ground(), 'assets/icon-background.png');
for (const n of ['splash', 'splash-dark']) await png(2732, `<rect width="100" height="100" fill="#040A18"/>${dart(0.17, false)}`, `assets/${n}.png`);
for (const px of [192, 512]) await png(px, ground() + dart(0.88), `public/icon-${px}.png`);
writeFileSync('public/icon.svg', svg(512, ground(24) + dart()));
console.log('assets written');
