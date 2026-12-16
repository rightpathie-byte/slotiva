// assets/demo/<preset>/* → webapp/public/media/<preset>/*.webp (npm run media).
// cover → 1280×720 (and the same as .jpg for the bot's messages: JPEG is the safe format for photos by address), everything else (master photos) → 512×512, both cropped to the center.
// Files with "-draft" in the name and README files are skipped. Raw assets/ never go to the repo.
import { mkdir, readdir, stat } from "node:fs/promises";
import { extname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(root, "assets", "demo");
const OUT = join(root, "webapp", "public", "media");
const IMAGE = new Set([".jpg", ".jpeg", ".png", ".webp"]);

async function main(): Promise<void> {
  let presets: string[];
  try {
    presets = await readdir(SRC);
  } catch {
    console.error(`No ${SRC} folder — nothing to optimize.`);
    process.exit(1);
  }
  let count = 0;
  for (const preset of presets) {
    const dir = join(SRC, preset);
    if (!(await stat(dir)).isDirectory()) continue;
    await mkdir(join(OUT, preset), { recursive: true });
    for (const file of await readdir(dir)) {
      const ext = extname(file).toLowerCase();
      const name = parse(file).name.toLowerCase();
      if (!IMAGE.has(ext) || name.includes("-draft")) continue;
      const isCover = name === "cover";
      const [w, h] = isCover ? [1280, 720] : [512, 512];
      const out = join(OUT, preset, `${name}.webp`);
      const info = await sharp(join(dir, file))
        .rotate() // respect EXIF orientation
        .resize(w, h, { fit: "cover", position: "attention" })
        .webp({ quality: isCover ? 78 : 80, effort: 6 })
        .toFile(out);
      if (isCover) await sharp(join(dir, file)).rotate().resize(w, h, { fit: "cover", position: "attention" }).jpeg({ quality: 82, mozjpeg: true }).toFile(join(OUT, preset, `${name}.jpg`));
      console.log(`${preset}/${name}.webp  ${w}×${h}  ${Math.round(info.size / 1024)} KB`);
      count++;
    }
  }
  console.log(`Done: ${count} files → webapp/public/media/`);
}

await main();
