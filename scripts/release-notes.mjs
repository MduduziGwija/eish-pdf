// Prints the CHANGELOG.md notes for one version (default: the version in package.json).
// Used by the deploy workflow to write the GitHub release, and by the tests.
import { readFileSync } from "node:fs";

/** The text under "## [x.y.z]" up to the next "## [" heading, or null if there's no such section. */
export function releaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## ["));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const version = process.argv[2] ?? JSON.parse(readFileSync("package.json", "utf8")).version;
  const notes = releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version);
  if (notes == null) {
    console.error(`CHANGELOG.md has no "## [${version}]" section.`);
    process.exit(1);
  }
  console.log(notes);
}
