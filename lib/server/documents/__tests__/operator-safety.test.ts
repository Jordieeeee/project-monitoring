import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const run = promisify(execFile);
const script = path.resolve("scripts/repository.mjs");
let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "twd-operator-test-"));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});
// Run with no database credentials or .env file. Guard failures must precede connections.
const options = () => ({
  cwd: directory,
  env: { PATH: process.env.PATH, NODE_ENV: "test" as const },
  timeout: 10000,
  encoding: "utf8" as const,
});
describe("operator mutation gates", () => {
  it("help requires no database connection", async () => {
    const { stdout } = await run(
      process.execPath,
      [script, "--help"],
      options(),
    );
    expect(stdout).toContain("default is read-only");
  });
  it("help stays harmless even when apply is supplied", async () => {
    const { stdout } = await run(
      process.execPath,
      [script, "copy", "--help", "--apply"],
      options(),
    );
    expect(stdout).toContain("No source objects");
  });
  it("refuses mutation without stopped-writes attestation", async () => {
    await expect(
      run(process.execPath, [script, "copy", "--apply"], options()),
    ).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Stop application writes"),
    });
  });
  it("refuses mutation without an accountable Admin identity", async () => {
    await expect(
      run(
        process.execPath,
        [script, "copy", "--apply", "--writes-stopped"],
        options(),
      ),
    ).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Repository operation failed"),
    });
  });
});
