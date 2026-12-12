import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MODEL_TEXT,
  boardIssue,
  buildBoard,
  parseSnapshot,
} from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const root = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { input: string; output: string } {
  let input = "/input";
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--input" && i + 1 < argv.length) {
      input = argv[i + 1];
      i += 1;
    } else if (arg === "--output" && i + 1 < argv.length) {
      output = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--input=")) {
      input = arg.slice("--input=".length);
    } else if (arg.startsWith("--output=")) {
      output = arg.slice("--output=".length);
    }
  }
  return { input, output };
}

function copyTree(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir).sort();
  for (const entry of entries) {
    if (entry.startsWith(".")) {
      continue;
    }
    const srcPath = join(srcDir, entry);
    const dstPath = join(dstDir, entry);
    const stat = statSync(srcPath);
    if (stat.isDirectory()) {
      copyTree(srcPath, dstPath);
    } else if (stat.isFile()) {
      copyFileSync(srcPath, dstPath);
    }
  }
}

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
]);

function countImages(dir: string): number {
  let count = 0;
  const entries = readdirSync(dir).sort();
  for (const entry of entries) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      count += countImages(path);
    } else if (stat.isFile()) {
      const dot = entry.lastIndexOf(".");
      const ext = dot === -1 ? "" : entry.slice(dot).toLowerCase();
      if (IMAGE_EXTENSIONS.has(ext)) {
        count += 1;
      }
    }
  }
  return count;
}

function fail(message: string, code: number): never {
  process.stderr.write(message + "\n");
  process.exit(code);
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const inputPath = input.endsWith(".json")
    ? input
    : join(input, "snapshot.json");
  const outputDir = resolve(output);

  if (!existsSync(inputPath)) {
    fail(`input snapshot not found: ${inputPath}`, 2);
  }

  const snapshot = parseSnapshot(readFileSync(inputPath, "utf8"));
  const board = buildBoard(snapshot);
  const { rows, totals, radarData } = board;

  const issue = boardIssue(rows, snapshot);
  if (issue !== null) {
    fail(`board issue: ${issue}`, 1);
  }

  mkdirSync(outputDir, { recursive: true });

  const boardJson = {
    title: "Token Launch Radar",
    as_of: snapshot.as_of,
    source: snapshot.source,
    model: MODEL_TEXT,
    watchlist_size: snapshot.watchlist.length,
    rows,
  };
  writeFileSync(
    join(outputDir, "board.json"),
    JSON.stringify(boardJson, null, 1) + "\n",
  );

  const dashboardOut = join(outputDir, "dashboard");
  copyTree(join(root, "dashboard"), dashboardOut);
  writeFileSync(
    join(dashboardOut, "zdata.js"),
    `window.RADAR_DATA=${JSON.stringify(radarData)};\n`,
  );

  const screenshotsOut = join(outputDir, "screenshots");
  copyTree(join(root, "screenshots"), screenshotsOut);
  const imageCount = countImages(screenshotsOut);
  if (imageCount < 3) {
    fail(`expected at least 3 screenshots, found ${imageCount}`, 1);
  }

  const dossier = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, "dossier.json"), dossier);

  process.stdout.write(
    `scanned=${totals.scanned} watchlist_covered=${totals.watchlist_covered}/${totals.watchlist} rows=${totals.board_rows} traded=${totals.traded} aside=${totals.aside}\n`,
  );
}

try {
  main();
} catch (error) {
  const message =
    error instanceof Error ? error.message : String(error);
  process.stderr.write(message + "\n");
  process.exit(1);
}
