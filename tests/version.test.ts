import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript helper shared with the deploy workflow
import { releaseNotes } from "../scripts/release-notes.mjs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const changelog = readFileSync("CHANGELOG.md", "utf8");

describe("versions", () => {
  it("uses MAJOR.MINOR.PATCH", () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("has release notes in CHANGELOG.md for the version in package.json", () => {
    // Bumping the version without writing what changed would publish an empty release.
    const notes = releaseNotes(changelog, pkg.version);
    expect(notes, `Add a "## [${pkg.version}]" section to CHANGELOG.md`).toBeTruthy();
  });

  it("keeps an Unreleased section and lists versions newest first", () => {
    expect(changelog).toContain("## [Unreleased]");
    const versions = [...changelog.matchAll(/^## \[(\d+)\.(\d+)\.(\d+)\]/gm)].map((m) => Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]));
    expect(versions).toEqual([...versions].sort((a, b) => b - a));
  });

  it("reads one version's notes, stopping at the next version", () => {
    const notes = releaseNotes("## [Unreleased]\n\n## [1.1.0] - x\n### Added\n- New\n\n## [1.0.0]\n- Old\n", "1.1.0");
    expect(notes).toBe("### Added\n- New");
    expect(releaseNotes("## [1.0.0]\n- Old", "2.0.0")).toBeNull();
  });

  it("shows the version in the app", () => {
    expect(__APP_VERSION__).toBe(pkg.version);
  });
});
