#!/usr/bin/env node

import { createRequire } from "node:module";
import { statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function requireFile(path) {
  if (!isAbsolute(path) || !statSync(path).isFile()) {
    throw new Error(`Scanner must resolve to an existing absolute file: ${path}`);
  }
  return path;
}

function checkOutput(run, command, args, version, usage = false) {
  const result = run(command, args, {
    encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024, env: process.env
  });
  if (result.error) throw new Error(`Scanner startup failed: ${command}: ${result.error.message}`, { cause: result.error });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (result.status !== 0) {
    throw new Error(`Scanner exited with code ${result.status}: ${command}\n${output.trim()}`);
  }
  const hasVersion = output.split(/\r?\n/).some((line) =>
    /SonarScanner/i.test(line) && line.split(/\s+/).includes(version));
  if (!hasVersion || (usage && !/usage/i.test(output))) {
    throw new Error(`Expected SonarScanner ${version}${usage ? " usage" : ""}: ${command}\n${output.trim()}`);
  }
}

export async function verifyScannerIntegration({
  resolverModule, cliVersion, msbuildVersion,
  scannerBin = process.env.SONAR_SCANNER_BIN || "sonar-scanner"
}, run) {
  if (process.env.NODE_ENV === "test" || globalThis.vi !== undefined) {
    throw new Error("Raven test-mode bypass is not allowed for scanner integration verification.");
  }
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(cliVersion || "") ||
      !/^\d+\.\d+(?:\.\d+){0,2}$/.test(msbuildVersion || "")) {
    throw new Error("Supply the expected CLI version and MSBuild usage-banner version.");
  }
  const moduleUrl = pathToFileURL(resolve(resolverModule));
  const { getScannerPath } = await import(moduleUrl.href);
  if (typeof getScannerPath !== "function") throw new Error("Raven getScannerPath export is unavailable.");
  const cliPath = requireFile(getScannerPath(scannerBin));
  const msbuildDir = join(dirname(cliPath), "..", "msbuild");
  const exe = join(msbuildDir, "SonarScanner.MSBuild.exe");
  const dll = join(msbuildDir, "SonarScanner.MSBuild.dll");
  let msbuildPath;
  try {
    msbuildPath = requireFile(exe);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    msbuildPath = requireFile(dll);
  }
  // Use Raven's cross-platform launcher, including its Windows batch-file handling.
  const launch = run || createRequire(moduleUrl)("cross-spawn").sync;
  if (msbuildPath === dll) {
    const dotnetPath = requireFile(getScannerPath("dotnet"));
    checkOutput(launch, dotnetPath, [msbuildPath], msbuildVersion, true);
  } else {
    checkOutput(launch, msbuildPath, [], msbuildVersion, true);
  }
  checkOutput(launch, cliPath, ["--version"], cliVersion);
  return {
    toolInstalled: true,
    ravenIntegration: "verified-in-this-process",
    mcpEnvironment: "unverified",
    analysis: "not-run",
    cli: { path: cliPath, version: cliVersion },
    msbuild: { path: msbuildPath, usageVersion: msbuildVersion }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [resolverModule, cliVersion, msbuildVersion, scannerBin, ...extra] = process.argv.slice(2);
  try {
    if (!resolverModule || extra.length) {
      throw new Error("Usage: node verify-sonar-scanners.mjs <Raven sonar-scanner.js> <CLI version> <MSBuild usage version> [scanner binary]");
    }
    console.log(JSON.stringify(await verifyScannerIntegration({
      resolverModule, cliVersion, msbuildVersion, scannerBin
    }), null, 2));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
