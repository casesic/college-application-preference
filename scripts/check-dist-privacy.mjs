/* global process, console */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");
const forbiddenFilePatterns = [/高考志愿表.*\.md$/u, /\.xlsx$/iu, /\.xls$/iu];
const configuredMarkers = (process.env.DIST_PRIVACY_MARKERS ?? "")
  .split(",")
  .map((marker) => marker.trim())
  .filter(Boolean);
const forbiddenContent = ["我的志愿", "准考证", "身份证", "手机号", ...configuredMarkers];

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    const stat = statSync(path);
    return stat.isDirectory() ? walk(path) : [path];
  });
}

const files = walk(dist);
const leakedFiles = files
  .map((file) => relative(dist, file))
  .filter((file) => forbiddenFilePatterns.some((pattern) => pattern.test(file)));

if (leakedFiles.length > 0) {
  throw new Error(`dist contains forbidden source files: ${leakedFiles.join(", ")}`);
}

const leakedContent = [];
for (const file of files) {
  if (!/\.(html|js|css|json|txt|map)$/iu.test(file)) {
    continue;
  }
  const content = readFileSync(file, "utf8");
  for (const marker of forbiddenContent) {
    if (content.includes(marker)) {
      leakedContent.push(`${relative(dist, file)} contains ${marker}`);
    }
  }
}

if (leakedContent.length > 0) {
  throw new Error(`dist contains private source markers: ${leakedContent.join("; ")}`);
}

console.log("dist privacy check passed");
