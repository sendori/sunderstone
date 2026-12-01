// Sunderstone: a voxel sandbox on a floating isle that sheds its own rim. The coast crumbles a few
// blocks at a time and drops them into the void, and the wraiths come up out of what fell: pale
// spirits that circle the gap, flare white before they lunge, then go soft and dim to recover, and
// drop the skyglass shard they swallowed when you finally break them. You mine, you build outward
// over the edge to reach the drifting islets, and you learn to read the sky before the next wave.
//
// This directory is the entry handed in: game/ is the whole game as static files (index.html and its
// ES modules, no library and no network request), screenshots/ holds the renders the judge looks at,
// and `node main.ts` carries both to the output directory and writes dossier.json there with the
// vendored make.fun library. The caps are the scorer's own, so an entry that would be refused is
// refused here first, with every reason printed and nothing written. To play it, run `node serve.ts`
// and open http://localhost:8080.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath as directoryOf } from 'node:url';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, buildDossier } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

/** The entry's own directory: main.ts, game/, screenshots/ and the vendored library all sit here. */
const ENTRY_DIR = directoryOf(new URL('.', import.meta.url));

/** Where the hand-in lands: the grader's /output, or MAKEFUN_OUTPUT_DIR when run on a laptop. */
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Sizes below are stated in these, so a cap reads as a size and not as a total nobody can check. */
const KIB = 1024;
const MIB = KIB * KIB;

/**
 * The scorer's caps, kept exactly as the bounty's gate states them (reference/gate.json).
 *
 * text_max_bytes is the dossier's own text; the screenshots caps are 4 images of 256 KiB, which is
 * what the judge will accept; game_max_files leaves 993 of /output's 1000 entries for game/, the
 * rest going to screenshots/ and the dossier; game/ may hold 48 MiB of files in all; and no path
 * under game/ may run past 1000 bytes.
 */
const CAPS: DossierCaps = {
  text_max_bytes: 160 * KIB,
  screenshots: { max: 4, max_bytes: 256 * KIB },
  game_max_files: 993, // /output's 1000 entries less screenshots/ and the dossier
  game_max_bytes: 48 * MIB,
  game_path_max_bytes: 1000,
};

// ---------------------------------------------------------------- the copied entry, measured

/** One file under the copied game/, by its posix path relative to game/. */
interface GameFile {
  path: string;
  bytes: number;
}

/** What the report and the closing summary need to know about the copied game/ tree. */
interface GameScan {
  files: GameFile[];
  directories: string[];
  /** Files and directories together, counted as /output's entry budget counts them. */
  entries: number;
  totalBytes: number;
  /** Entries per top-level name, for the "the most in" hint; root entries only carry themselves. */
  grouped: Map<string, number>;
  /** Paths past the path cap, in walk order, still unformatted. */
  tooLong: string[];
  unreadable: string[];
  special: string[];
  indexIsDirectory: boolean;
  indexBytes: number | null;
}

/** Counted the way every refusal line prints a size or a count. */
const count = (value: number): string => value.toLocaleString('en-US');

/** The path cap: the gate's own when it states one, the dossier library's 1000 bytes otherwise. */
const PATH_CAP: number = CAPS.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;

/** A path that is a readable directory, and false for anything else including a path that is gone. */
function isDirectory(target: string): boolean {
  try {
    return fs.lstatSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Walk a copied game/ the way buildDossier walks it: every file, directory and link is one entry,
 * file sizes add up to the tree's cost, and a path is measured in UTF-8 bytes from game/'s root.
 * Null means game/ is not a directory at all; a directory inside it that cannot be listed is
 * recorded rather than thrown, so the report can name it.
 */
function scanGameTree(outDir: string): GameScan | null {
  const root = path.join(outDir, 'game');
  if (!isDirectory(root)) return null;
  const scan: GameScan = {
    files: [],
    directories: [],
    entries: 0,
    totalBytes: 0,
    grouped: new Map(),
    tooLong: [],
    unreadable: [],
    special: [],
    indexIsDirectory: false,
    indexBytes: null,
  };
  const walk = (relative: string): void => {
    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(relative === '' ? root : path.join(root, relative), { withFileTypes: true });
    } catch {
      scan.unreadable.push(relative === '' ? 'game/' : `game/${relative}/`);
      return;
    }
    for (const child of children) {
      const childPath = relative === '' ? child.name : `${relative}/${child.name}`;
      if (Buffer.byteLength(childPath, 'utf8') > PATH_CAP) scan.tooLong.push(childPath);
      scan.entries += 1;
      // A root entry is the group itself, so only what sits under a top-level name is grouped.
      if (relative !== '') {
        const top = childPath.slice(0, childPath.indexOf('/'));
        scan.grouped.set(top, (scan.grouped.get(top) ?? 0) + 1);
      }
      const stat = fs.lstatSync(path.join(root, childPath));
      if (stat.isDirectory()) {
        scan.directories.push(childPath);
        walk(childPath);
      } else if (stat.isFile()) {
        scan.files.push({ path: childPath, bytes: stat.size });
        scan.totalBytes += stat.size;
      } else {
        scan.special.push(childPath);
      }
    }
  };
  walk('');
  const page = scan.files.find((file) => file.path === 'index.html');
  scan.indexBytes = page === undefined ? null : page.bytes;
  scan.indexIsDirectory = scan.directories.includes('index.html');
  return scan;
}

/** The paths past the path cap that the report prints before it counts the rest. */
const SHOWN_LONG_PATHS = 5;

/**
 * Every refusal the copied game/ tree earns: paths too long, links and special files, too many
 * entries, too many bytes, and the page itself missing, a directory or over its own cap. Same order
 * as buildDossier meets them, so the first line of the report is the reason it stopped at.
 */
function gameRefusals(scan: GameScan | null): string[] {
  if (scan === null) return ['dossier: game/ is missing or not a directory (it is a directory of static files, its index.html at its root)'];
  const lines: string[] = [];
  for (const shown of scan.unreadable) lines.push(`dossier: ${shown} cannot be read`);
  for (const file of scan.special) lines.push(`dossier: game/${file} is a symbolic link or special file (game/ holds plain files and directories only)`);
  for (const long of scan.tooLong.slice(0, SHOWN_LONG_PATHS)) {
    lines.push(`dossier cap: game/${long} is a path of ${count(Buffer.byteLength(long, 'utf8'))} bytes (max ${count(PATH_CAP)})`);
  }
  if (scan.tooLong.length > SHOWN_LONG_PATHS) {
    lines.push(`dossier cap: ... and ${count(scan.tooLong.length - SHOWN_LONG_PATHS)} more paths under game/ over ${count(PATH_CAP)} bytes`);
  }
  const entriesCap = CAPS.game_max_files ?? Infinity;
  if (scan.entries > entriesCap) {
    const busiest = [...scan.grouped]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([top, howMany]) => `game/${top}/ (${count(howMany)})`);
    lines.push(
      `dossier cap: game/ has ${count(scan.entries)} files and directories (max ${count(entriesCap)})${busiest.length > 0 ? `; the most in ${busiest.join(', ')}` : ''}`,
    );
  }
  const bytesCap = CAPS.game_max_bytes ?? Infinity;
  if (scan.totalBytes > bytesCap) {
    const heaviest = [...scan.files]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((file) => `game/${file.path} (${count(file.bytes)} bytes)`);
    lines.push(`dossier cap: game/'s files come to ${count(scan.totalBytes)} bytes (max ${count(bytesCap)}); the largest: ${heaviest.join(', ')}`);
  }
  if (scan.indexIsDirectory) lines.push('dossier: game/index.html is a directory, not the page');
  else if (scan.indexBytes === null) lines.push("dossier: game/index.html is missing (the page a browser opens, at game/'s root)");
  else if (scan.indexBytes > INDEX_HTML_MAX_BYTES) lines.push(`dossier cap: game/index.html is ${count(scan.indexBytes)} bytes (max ${count(INDEX_HTML_MAX_BYTES)})`);
  return lines;
}

/** The names buildDossier accepts for a screenshot: letters, digits and . _ -, no leading dot. */
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The eight bytes a PNG opens with, the only magic either image format shares with this check. */
const PNG_OPENING = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The first `want` bytes of a file, read without loading an image that may be far over its cap. */
function openingBytes(file: string, want: number): Buffer {
  const head = Buffer.alloc(want);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, head, 0, want, 0);
  } finally {
    fs.closeSync(fd);
  }
  return head;
}

/** Whether those first bytes say PNG or JPEG, the only two a hand-in may carry. */
function isAPicture(head: Buffer): boolean {
  return head.subarray(0, 8).equals(PNG_OPENING) || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff);
}

/**
 * The screenshots the hand-in would carry, in the name order the first one is the cover by, and
 * every reason buildDossier would refuse them: none at all, too many, a name it cannot carry, one
 * past its byte cap, or a file that is not an image.
 */
function scanScreenshots(outDir: string): { names: string[]; refusals: string[] } {
  const refusals: string[] = [];
  const dir = path.join(outDir, 'screenshots');
  if (!isDirectory(dir)) {
    return { names: [], refusals: ['dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)'] };
  }
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    refusals.push('dossier: screenshots/ cannot be read');
  }
  const imagesCap = Math.min(CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const imageBytesCap = Math.min(CAPS.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (names.length === 0) refusals.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  if (names.length > imagesCap) refusals.push(`dossier cap: screenshots/ has ${count(names.length)} files (max ${count(imagesCap)}): ${names.join(', ')}`);
  for (const name of names) {
    const file = path.join(dir, name);
    if (!IMAGE_NAME.test(name)) refusals.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    const bytes = fs.lstatSync(file).size;
    if (bytes > imageBytesCap) refusals.push(`dossier cap: screenshots/${name} is ${count(bytes)} bytes (max ${count(imageBytesCap)})`);
    if (!isAPicture(openingBytes(file, 8))) {
      refusals.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
    }
  }
  return { names, refusals };
}

/**
 * What a refused hand-in prints on stderr: every refusal this walk finds, one path and one cap to a
 * line, then buildDossier's own words for the first one it met. A tree the walk itself cannot read
 * falls back to those words alone, the only report then available.
 */
function reportRefusals(outDir: string, err: Error): string {
  let lines: string[] = [];
  try {
    lines = [...gameRefusals(scanGameTree(outDir)), ...scanScreenshots(outDir).refusals];
  } catch {
    lines = [];
  }
  if (lines.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  const reasons = lines.length === 1 ? '1 reason' : `${lines.length} reasons`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${reasons}):`,
    ...lines.map((text) => `  ${text}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

// ---------------------------------------------------------------- the hand-in itself

/** Put the game and its screenshots into the output directory, game/ first and then the renders. */
function copyEntry(outDir: string): void {
  fs.cpSync(path.join(ENTRY_DIR, 'game'), path.join(outDir, 'game'), { recursive: true });
  const shotsFrom = path.join(ENTRY_DIR, 'screenshots');
  const shotsTo = path.join(outDir, 'screenshots');
  fs.mkdirSync(shotsTo, { recursive: true });
  if (fs.existsSync(shotsFrom)) fs.cpSync(shotsFrom, shotsTo, { recursive: true });
}

/**
 * Hand the entry in. A clean copy earns its dossier.json and one line saying what went out; a copy
 * the caps refuse earns no dossier at all: the reasons go to stderr and the run exits 1, with
 * nothing on stdout, since a refused entry has nothing to report but the refusal.
 */
function main(): void {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  copyEntry(OUTPUT_DIR);

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(OUTPUT_DIR, CAPS);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    console.error(reportRefusals(OUTPUT_DIR, err));
    process.exitCode = 1;
    return;
  }
  fs.writeFileSync(path.join(OUTPUT_DIR, 'dossier.json'), dossier);

  const tree = scanGameTree(OUTPUT_DIR);
  const renders = scanScreenshots(OUTPUT_DIR).names.length;
  console.log(`handed in to ${OUTPUT_DIR}: ${renders} screenshots, ${count(tree?.totalBytes ?? 0)} bytes of game/ (${count(tree?.entries ?? 0)} entries)`);
}

main();
