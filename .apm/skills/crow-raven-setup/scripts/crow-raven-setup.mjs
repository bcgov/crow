#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { applyClientConfig, previewClientConfig } from "./client-config.mjs";
import {
  acceptVerification, clientVerifiedServers, credentialRepairFields, credentialStorage, editInTerminal,
  helperCapabilities, helperInvocation, installationKey, invalidateCredentials,
  invokeHelper, readProgress, recordClientProof, requireCredentialStore, retryServers, saveProgress, selectedInstalledServers,
  verificationIsFresh, withStateLock
} from "./onboarding.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillDir = resolve(scriptDir, "..");
const catalogPath = join(skillDir, "resources", "raven-servers.json");
const ravenRepository = "bcgov/raven";
const ravenRepositoryUrl = `https://github.com/${ravenRepository}`;
const ravenUrl = `${ravenRepositoryUrl}.git`;
const ravenApi = `https://api.github.com/repos/${ravenRepository}`;
const ravenRawUrl = `https://raw.githubusercontent.com/${ravenRepository}`;
const crowApi = "https://api.github.com/repos/bcgov/crow";
const npmRegistryUrl = "https://registry.npmjs.org/codebase-memory-mcp/latest";
const defaultStateDir = join(homedir(), ".crow", "raven-setup");
const defaultCrowUpdateStateDir = join(homedir(), ".crow", "update-check");
const npmCli = process.platform === "win32"
  ? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")
  : null;
const planLifetimeMs = 24 * 60 * 60 * 1000;
const crowUpdateCheckIntervalMs = 24 * 60 * 60 * 1000;
const crowUpdateRetryIntervalMs = 60 * 60 * 1000;
const crowUpdateLockStaleMs = 30 * 1000;
const crowUpdateCheckTimeoutMs = 5000;
const crowUpdateHookTimeoutSeconds = 20;
const crowUpdateHookFileName = "crow-update-notification.json";
const updateReleaseVersionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const startupGraceMs = 5000;
const startupStopMs = 2000;
const networkTimeoutMs = 10000;
const codebaseWindowsMinimumCandidateTimeoutMs = 120000;
const ravenPlatform = `${process.platform}-${process.arch}`;

function fail(message, code = 1) {
  console.error(`ERROR: ${message}`);
  process.exit(code);
}

function parseArgs(values) {
  const parsed = { _: [] };
  let pendingKey = null;
  for (const value of values) {
    if (pendingKey) {
      parsed[pendingKey] = value;
      pendingKey = null;
      continue;
    }
    if (!value.startsWith("--")) {
      parsed._.push(value);
      continue;
    }
    const key = value.slice(2);
    if (["confirm", "force", "retry", "no-raven", "sonar", "include-managed"].includes(key)) {
      parsed[key] = true;
      continue;
    }
    pendingKey = key;
  }
  if (pendingKey) fail(`Missing value for --${pendingKey}.`);
  return parsed;
}

function run(command, args, options = {}) {
  const executable = ["gh", "tar", "git", "npm"].includes(command)
    ? findExecutable(command)?.path || command : command;
  const result = spawnSync(executable, args, {
    cwd: options.cwd,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    shell: false,
    timeout: options.timeout
  });
  if (result.error?.code === "ETIMEDOUT") {
    fail(`${command} timed out after ${options.timeout}ms.`);
  }
  if (result.error) fail(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = options.capture ? ` ${result.stderr.trim()}` : "";
    fail(`${command} exited with code ${result.status}.${detail}`);
  }
  return options.capture ? result.stdout.trim() : "";
}

function findExecutable(name, env = process.env, platform = process.platform,
  currentExecutable = process.execPath) {
  const suffixes = platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  const roots = (env.PATH || "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  const standard = platform === "win32" ? [
    dirname(currentExecutable),
    join(env.SystemRoot || String.raw`C:\Windows`, "System32"),
    join(env.ProgramFiles || String.raw`C:\Program Files`, "nodejs"),
    join(env.ProgramFiles || String.raw`C:\Program Files`, "Git", "cmd"),
    join(env.ProgramFiles || String.raw`C:\Program Files`, "GitHub CLI"),
    join(env.ProgramFiles || String.raw`C:\Program Files`, "dotnet"),
    join(env["ProgramFiles(x86)"] || String.raw`C:\Program Files (x86)`, "dotnet"),
    join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Programs", "GitHub CLI"),
    join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Programs", "apm", "current"),
    join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Programs", "nodejs"),
    join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Programs", "Git", "cmd"),
    join(env.USERPROFILE || homedir(), ".dotnet")
  ] : [
    dirname(currentExecutable), "/usr/bin", "/usr/local/bin", "/opt/homebrew/bin",
    "/usr/local/share/dotnet", "/usr/share/dotnet", join(homedir(), ".local", "bin"),
    join(homedir(), ".dotnet")
  ];
  for (const directory of [...roots, ...standard]) {
    for (const suffix of suffixes) {
      const path = join(directory, `${name}${suffix}`);
      if (existsSync(path) && statSync(path).isFile()) {
        return { path, source: roots.includes(directory) ? "PATH" : "standard-location" };
      }
    }
  }
  return null;
}

function prerequisiteInvocation(name, path) {
  if (name === "npm" && npmCli) {
    return { command: process.execPath, args: [npmCli, "--version"] };
  }
  if (process.platform === "win32" && /\.(?:cmd|bat)$/i.test(path)) {
    return { command: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", `"${path}" --version`] };
  }
  return { command: path, args: [name === "dotnet" ? "--list-sdks" : "--version"] };
}

function inspectPrerequisite(name, required) {
  const resolved = name === "node"
    ? { path: process.execPath, source: "current-process" }
    : findExecutable(name);
  if (!resolved) {
    return { name, required, status: "not-installed-or-unlocated", path: null, version: null };
  }
  const invocation = prerequisiteInvocation(name, resolved.path);
  const checked = spawnSync(invocation.command, invocation.args, {
    encoding: "utf8", shell: false, windowsHide: true, timeout: 5000
  });
  const success = checked.status === 0;
  const onPath = ["PATH", "current-process"].includes(resolved.source);
  let status = "installed-but-unavailable";
  if (success) status = onPath ? "available" : "outside-PATH";
  return {
    name, required, status, path: resolved.path,
    version: success ? checked.stdout.trim() : null,
    ...(success ? {} : { action: checked.error?.message || checked.stderr?.trim() || `exit ${checked.status}` })
  };
}

function preflightCommand(args) {
  const delivery = args.delivery || "release";
  if (!["release", "source", "none"].includes(delivery)) {
    fail("--delivery must be release, source, or none.");
  }
  const required = new Set(["node", "npm"]);
  if (delivery === "release") { required.add("gh"); required.add("tar"); }
  if (delivery === "source") required.add("git");
  const inventory = ["node", "npm", "gh", "tar", "git", ...(args.sonar ? ["dotnet", "sonar-scanner"] : [])]
    .map((name) => inspectPrerequisite(name, required.has(name)));
  let githubAuth = null;
  const gh = inventory.find((item) => item.name === "gh");
  if (delivery === "release" && gh.path) {
    const result = spawnSync(gh.path, ["auth", "status"], {
      encoding: "utf8", stdio: "ignore", shell: false, windowsHide: true, timeout: 5000
    });
    githubAuth = result.status === 0 ? "authenticated" : "login-required";
  }
  let dotnetScanner = null;
  const dotnet = inventory.find((item) => item.name === "dotnet");
  if (args.sonar && dotnet?.path && ["available", "outside-PATH"].includes(dotnet.status)) {
    const tools = spawnSync(dotnet.path, ["tool", "list", "--global"], {
      encoding: "utf8", shell: false, windowsHide: true, timeout: 5000
    });
    if (tools.status === 0) {
      const match = tools.stdout.match(/^dotnet-sonarscanner\s+(\S+)/im);
      dotnetScanner = match ? { status: "installed", version: match[1] } :
        { status: "not-installed", version: null };
    } else {
      dotnetScanner = { status: "inventory-failed", action: tools.error?.message || tools.stderr?.trim() || `exit ${tools.status}` };
    }
  }
  console.log(JSON.stringify({ inventory, githubAuth, ...(args.sonar ? { dotnetScanner } : {}) }, null, 2));
  if (inventory.some((item) => item.required && !["available", "outside-PATH"].includes(item.status)) ||
      githubAuth === "login-required") process.exitCode = 1;
}

function runApm(args) {
  const command = findExecutable("apm")?.path || (process.platform === "win32" ? "apm.exe" : "apm");
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    timeout: networkTimeoutMs,
    windowsHide: true
  });
  return {
    status: result.status,
    stdout: result.stdout?.trim() || "",
    stderr: result.stderr?.trim() || "",
    error: result.error || null
  };
}

function parseCrowOutdatedOutput(output) {
  const ansiEscape = String.fromCodePoint(27);
  const normalized = output.replaceAll(
    new RegExp(String.raw`${ansiEscape}\[[0-9;]*m`, "g"),
    ""
  );
  const line = normalized
    .split(/\r?\n/)
    .find((candidate) => /\bbcgov\/crow\b/i.test(candidate));
  const status = line?.match(/\b(up-to-date|outdated|unknown)\b/i)?.[1]?.toLowerCase() || null;
  return {
    reported: Boolean(line),
    status,
    updateAvailable: status === "outdated"
  };
}

function checkCrowApmUpdate(runCommand = runApm) {
  const metadata = runCommand(["view", "bcgov/crow", "--global"]);
  const metadataOutput = `${metadata.stdout}\n${metadata.stderr}`.trim();
  if (metadata.error?.code === "ENOENT") {
    return {
      checked: false,
      configured: false,
      updateAvailable: null,
      reason: "apm-not-installed"
    };
  }
  if (metadata.error) {
    return {
      checked: false,
      configured: true,
      updateAvailable: null,
      error: `Could not run APM package lookup: ${metadata.error.message}`
    };
  }
  if (metadata.status !== 0) {
    if (/Package .* not found in apm_modules\//i.test(metadataOutput)) {
      return {
        checked: false,
        configured: false,
        updateAvailable: null,
        reason: "crow-not-installed-with-apm"
      };
    }
    return {
      checked: false,
      configured: true,
      updateAvailable: null,
      error: `APM package lookup failed with exit code ${metadata.status}.`
    };
  }

  const current = metadata.stdout.match(/\bVersion:\s+([^\s]+)/i)?.[1] || null;
  const outdated = runCommand(["outdated", "--global"]);
  const outdatedOutput = `${outdated.stdout}\n${outdated.stderr}`.trim();
  if (outdated.error) {
    return {
      checked: false,
      configured: true,
      current,
      updateAvailable: null,
      error: `Could not check APM package freshness: ${outdated.error.message}`
    };
  }
  if (outdated.status !== 0) {
    return {
      checked: false,
      configured: true,
      current,
      updateAvailable: null,
      error: `APM package freshness check failed with exit code ${outdated.status}.`
    };
  }

  const parsed = parseCrowOutdatedOutput(outdatedOutput);
  if (parsed.status === "unknown") {
    return {
      checked: false,
      configured: true,
      current,
      updateAvailable: null,
      error: "APM could not resolve the current Crow package version."
    };
  }
  return {
    checked: true,
    configured: true,
    current,
    updateAvailable: parsed.updateAvailable,
    source: "apm outdated --global"
  };
}

function normalizeCrowVersion(value, label = "Crow version") {
  const match = typeof value === "string"
    ? /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value)
    : null;
  if (!match) throw new Error(`${label} is not a stable semantic version.`);
  const parts = match.slice(1).map(Number);
  if (!parts.every(Number.isSafeInteger)) {
    throw new Error(`${label} exceeds the supported semantic-version range.`);
  }
  return parts.join(".");
}

function compareCrowVersions(left, right) {
  const leftParts = normalizeCrowVersion(left).split(".").map(Number);
  const rightParts = normalizeCrowVersion(right).split(".").map(Number);
  for (let index = 0; index < leftParts.length; index++) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] < rightParts[index] ? -1 : 1;
    }
  }
  return 0;
}

function readCrowPluginVersion(manifestPath) {
  if (!existsSync(manifestPath)) return null;
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(`Crow plugin metadata is malformed: ${error.message}`);
  }
  return manifest.name === "bcgov-crow"
    ? normalizeCrowVersion(manifest.version, "Crow plugin version")
    : null;
}

function readCrowPackageVersion(scriptPath = fileURLToPath(import.meta.url)) {
  let directory = dirname(resolve(scriptPath));
  for (let depth = 0; depth < 8; depth++) {
    const version = readCrowPluginVersion(join(directory, ".github", "plugin", "plugin.json"));
    if (version) return version;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

function removeApmInlineComment(value) {
  for (let index = 1; index < value.length; index++) {
    if (value[index] === "#" && value[index - 1].trim() === "") {
      return value.slice(0, index).trimEnd();
    }
  }
  return value.trim();
}

function removeApmQuotes(value) {
  if (value.length >= 2 &&
      ((value[0] === "'" && value.at(-1) === "'") ||
       (value[0] === "\"" && value.at(-1) === "\""))) {
    return value.slice(1, -1);
  }
  return value;
}

function normalizeCrowApmSelector(value) {
  if (typeof value !== "string") return null;
  const unquoted = removeApmQuotes(removeApmInlineComment(value.trim()));
  const packagePath = unquoted.split("#", 1)[0].trim();
  const githubPrefix = "https://github.com/";
  const repository = packagePath.toLowerCase().startsWith(githubPrefix)
    ? packagePath.slice(githubPrefix.length)
    : packagePath;
  const normalizedRepository = repository.toLowerCase();
  const selector = normalizedRepository.endsWith(".git")
    ? normalizedRepository.slice(0, -4)
    : normalizedRepository;
  if ([
    "bcgov/crow",
    "bcgov/crow/collections/starter-package",
    "bcgov/crow/collections/security-remediation"
  ].includes(selector)) {
    return selector;
  }
  return null;
}

function readCrowApmYamlValue(content, key) {
  const separator = content.indexOf(":");
  if (separator < 0 || content.slice(0, separator).trim() !== key) return null;
  return removeApmInlineComment(content.slice(separator + 1).trim());
}

function parseInlineCrowApmSelectors(inlineValue) {
  if (!inlineValue || inlineValue === "[]") return [];
  const values = inlineValue.startsWith("[") && inlineValue.endsWith("]")
    ? inlineValue.slice(1, -1).split(",")
    : [inlineValue];
  const selectors = [];
  for (const value of values) {
    const selector = normalizeCrowApmSelector(value);
    if (selector) selectors.push(selector);
  }
  return selectors;
}

function parseCrowApmDependency(itemLines) {
  const firstLine = itemLines[0] || "";
  const separator = firstLine.indexOf(":");
  const firstKey = separator < 0 ? "" : firstLine.slice(0, separator).trim();
  if (firstLine && !["git", "repo_url", "path", "ref"].includes(firstKey)) {
    return normalizeCrowApmSelector(firstLine);
  }

  const fields = new Map();
  for (const line of itemLines) {
    const fieldSeparator = line.indexOf(":");
    if (fieldSeparator < 0) continue;
    const key = line.slice(0, fieldSeparator).trim();
    if (["git", "repo_url", "path"].includes(key)) {
      fields.set(key, removeApmInlineComment(line.slice(fieldSeparator + 1).trim()));
    }
  }

  const repository = normalizeCrowApmSelector(fields.get("git") || fields.get("repo_url"));
  if (!repository) return null;
  let dependencyPath = removeApmQuotes(fields.get("path") || "").trim();
  if (!dependencyPath || dependencyPath === ".") return repository;

  dependencyPath = dependencyPath.replaceAll("\\", "/");
  if (dependencyPath.startsWith("./")) dependencyPath = dependencyPath.slice(2);
  let pathEnd = dependencyPath.length;
  while (pathEnd > 0 && dependencyPath[pathEnd - 1] === "/") pathEnd--;
  const normalizedPath = dependencyPath.slice(0, pathEnd);
  if (normalizedPath.startsWith("collections/")) {
    return normalizeCrowApmSelector(`${repository}/${normalizedPath}`);
  }
  return null;
}

function appendCrowApmDependency(itemLines, selectors) {
  if (itemLines === null) return;
  const selector = parseCrowApmDependency(itemLines);
  if (selector) selectors.push(selector);
}

function parseGlobalApmCrowSelectors(manifest) {
  const selectors = [];
  let inDependencies = false;
  let apmIndent = null;
  let currentItem = null;

  for (const line of manifest.split(/\r?\n/)) {
    const content = line.trim();
    if (!content || content.startsWith("#")) continue;
    const indentation = line.length - line.trimStart().length;
    if (indentation === 0) {
      appendCrowApmDependency(currentItem, selectors);
      currentItem = null;
      inDependencies = readCrowApmYamlValue(content, "dependencies") !== null;
      apmIndent = null;
      continue;
    }
    if (!inDependencies) continue;
    if (apmIndent === null) {
      const inlineValue = readCrowApmYamlValue(content, "apm");
      if (inlineValue === null) continue;
      apmIndent = indentation;
      selectors.push(...parseInlineCrowApmSelectors(inlineValue));
      continue;
    }
    if (indentation <= apmIndent) {
      appendCrowApmDependency(currentItem, selectors);
      currentItem = null;
      apmIndent = null;
      continue;
    }
    if (content.startsWith("-")) {
      appendCrowApmDependency(currentItem, selectors);
      currentItem = [content.slice(1).trim()];
    } else if (currentItem !== null) {
      currentItem.push(content);
    }
  }
  appendCrowApmDependency(currentItem, selectors);
  return [...new Set(selectors)];
}

function readGlobalCrowApmSelectors(manifestPath = join(
  process.env.APM_HOME || join(homedir(), ".apm"),
  "apm.yml"
)) {
  if (!existsSync(manifestPath)) return { exists: false, selectors: [] };
  let manifest;
  try {
    manifest = readFileSync(manifestPath, "utf8");
  } catch (error) {
    throw new Error(`Could not read the APM global package manifest: ${error.message}`);
  }
  return { exists: true, selectors: parseGlobalApmCrowSelectors(manifest) };
}

function readApmInstalledPackageVersion(selector, runCommand = runApm) {
  const metadata = runCommand(["view", selector, "--global"]);
  if (metadata.error) {
    if (metadata.error.code === "ENOENT") {
      throw new Error("APM is absent or unavailable on the hook PATH; restore APM or configure its executable path before checking Crow.");
    }
    throw new Error(`Could not read the installed Crow version from APM: ${metadata.error.message}`);
  }
  if (metadata.status !== 0) {
    throw new Error(
      `APM could not look up Crow package '${selector}' (exit code ${metadata.status}); check the installed selector and APM/network access.`
    );
  }
  const version = metadata.stdout.match(/\bVersion:\s+(v?\d+\.\d+\.\d+)\b/i)?.[1];
  return normalizeCrowVersion(version, `APM ${selector} package version`);
}

function resolveInstalledCrowPackage(options = {}) {
  const pluginVersion = readCrowPackageVersion(options.scriptPath);
  const manifestPath = options.manifestPath || join(
    process.env.APM_HOME || join(homedir(), ".apm"),
    "apm.yml"
  );
  const apmManifest = readGlobalCrowApmSelectors(manifestPath);
  const updatePasses = apmManifest.selectors.some((value) => value !== "bcgov/crow") ? 2 : 1;
  let selector = null;
  if (apmManifest.selectors.length === 1) {
    [selector] = apmManifest.selectors;
  } else if (apmManifest.selectors.length > 1) {
    if (pluginVersion && apmManifest.selectors.includes("bcgov/crow")) {
      selector = "bcgov/crow";
    } else if (updatePasses === 2) {
      // Both aliases address Crow; retain a detected identity for the existing
      // version lookup, but the global update plan must cover both passes.
      [selector] = apmManifest.selectors;
    } else {
      throw new Error(
        `Multiple Crow package selectors are installed globally: ${apmManifest.selectors.join(", ")}.`
      );
    }
  }

  if (pluginVersion) {
    return { version: pluginVersion, selector, updatePasses };
  }
  if (updatePasses === 2) {
    // Wrapper metadata can advance before the full-root content is installed.
    const rootVersion = readCrowPluginVersion(join(
      dirname(manifestPath), "apm_modules", "bcgov", "crow", ".github", "plugin", "plugin.json"
    ));
    if (!rootVersion) {
      throw new Error(
        "Installed Crow root content could not be verified. After confirmation, run both native update passes with `apm update --global --target copilot` and verify the full-package installation."
      );
    }
    return { version: rootVersion, selector, updatePasses };
  }
  if (selector) {
    return {
      version: readApmInstalledPackageVersion(selector, options.runApm || runApm),
      selector,
      updatePasses
    };
  }
  if (!apmManifest.exists) {
    return {
      version: readApmInstalledPackageVersion("bcgov/crow", options.runApm || runApm),
      selector: "bcgov/crow",
      updatePasses
    };
  }
  throw new Error(
    "Could not identify an installed Crow package selector from the APM global manifest."
  );
}

async function latestCrowVersion(fetcher = fetch) {
  let response;
  try {
    response = await fetcher(`${crowApi}/releases/latest`, {
      headers: { "User-Agent": "bcgov-crow-update-check" },
      signal: AbortSignal.timeout(crowUpdateCheckTimeoutMs)
    });
  } catch (error) {
    throw new Error(`Could not query the latest Crow release: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status} while checking Crow releases.`);
  }
  let release;
  try {
    release = await response.json();
  } catch {
    throw new Error("GitHub returned invalid Crow release metadata.");
  }
  if (!isRecord(release) ||
      release.draft ||
      release.prerelease ||
      typeof release.tag_name !== "string" ||
      !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) {
    throw new Error("GitHub did not return a stable Crow release.");
  }
  return normalizeCrowVersion(release.tag_name, "GitHub Crow release tag");
}

async function latestRavenVersion(fetcher = fetch) {
  let response;
  try {
    response = await fetcher(`${ravenApi}/releases/latest`, {
      headers: { "User-Agent": "bcgov-crow-update-check" },
      signal: AbortSignal.timeout(crowUpdateCheckTimeoutMs)
    });
  } catch (error) {
    throw new Error(`Could not query the latest Raven release: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status} while checking Raven releases.`);
  }
  let release;
  try {
    release = await response.json();
  } catch {
    throw new Error("GitHub returned invalid Raven release metadata.");
  }
  if (!isRecord(release) ||
      release.draft ||
      release.prerelease ||
      typeof release.tag_name !== "string") {
    throw new Error("GitHub did not return a stable Raven release.");
  }
  const version = release.tag_name.replace(/^v/, "");
  if (!isUpdateReleaseVersion(version)) {
    throw new Error("GitHub returned an invalid Raven release tag.");
  }
  return version;
}

function normalizeUpdateReleaseVersion(value, label) {
  const version = typeof value === "string" ? value.replace(/^v/, "") : "";
  if (!isUpdateReleaseVersion(version)) {
    throw new Error(`${label} is not a valid release version.`);
  }
  return version;
}

function compareNumericPrereleaseIdentifiers(left, right) {
  if (left.length < right.length) return -1;
  if (left.length > right.length) return 1;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareUpdatePrereleaseIdentifiers(left, right) {
  const leftIsNumeric = /^\d+$/.test(left);
  const rightIsNumeric = /^\d+$/.test(right);
  if (leftIsNumeric) {
    return rightIsNumeric ? compareNumericPrereleaseIdentifiers(left, right) : -1;
  }
  if (rightIsNumeric) return 1;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareUpdatePrereleaseVersions(left, right) {
  const leftIdentifiers = left ? left.split(".") : [];
  const rightIdentifiers = right ? right.split(".") : [];
  if (leftIdentifiers.length === 0 && rightIdentifiers.length === 0) return 0;
  if (leftIdentifiers.length === 0) return 1;
  if (rightIdentifiers.length === 0) return -1;

  const commonLength = Math.min(leftIdentifiers.length, rightIdentifiers.length);
  for (let index = 0; index < commonLength; index++) {
    const comparison = compareUpdatePrereleaseIdentifiers(
      leftIdentifiers[index],
      rightIdentifiers[index]
    );
    if (comparison !== 0) return comparison;
  }
  if (leftIdentifiers.length === rightIdentifiers.length) return 0;
  return leftIdentifiers.length < rightIdentifiers.length ? -1 : 1;
}

function compareUpdateReleaseVersions(left, right) {
  const leftMatch = updateReleaseVersionPattern.exec(left);
  const rightMatch = updateReleaseVersionPattern.exec(right);
  for (let index = 1; index <= 3; index++) {
    const leftPart = Number(leftMatch[index]);
    const rightPart = Number(rightMatch[index]);
    if (leftPart < rightPart) return -1;
    if (leftPart > rightPart) return 1;
  }
  return compareUpdatePrereleaseVersions(leftMatch[4], rightMatch[4]);
}

function defaultCrowUpdateState() {
  return {
    schemaVersion: 2,
    hookDecision: "pending",
    hookDecisionAt: null,
    lastAttemptAt: null,
    lastAttemptStatus: null,
    lastSuccessfulComponents: [],
    lastCheckedByComponent: { crow: null, raven: null, codebaseMemory: null },
    lastSuccessfulCheckAt: null,
    versions: {
      crow: { current: null, latest: null },
      raven: { current: null, latest: null },
      codebaseMemory: { current: null, latest: null }
    },
    lastNotifiedAt: null,
    lastNotifiedVersions: {
      crow: null,
      raven: null,
      codebaseMemory: null
    }
  };
}

function isUpdateReleaseVersion(value) {
  if (typeof value !== "string") return false;
  const match = updateReleaseVersionPattern.exec(value);
  if (!match?.slice(1, 4).every((part) => Number.isSafeInteger(Number(part)))) {
    return false;
  }
  const prereleaseIdentifiers = match[4]?.split(".") || [];
  const buildIdentifiers = match[5]?.split(".") || [];
  return prereleaseIdentifiers.every((identifier) =>
    identifier.length > 0 &&
    !(/^\d+$/.test(identifier) && identifier.length > 1 && identifier.startsWith("0"))
  ) && buildIdentifiers.every((identifier) => identifier.length > 0);
}

function hasExactObjectKeys(record, expectedKeys) {
  if (!isRecord(record)) return false;
  const actualKeys = Object.keys(record);
  return actualKeys.length === expectedKeys.length &&
    expectedKeys.every((key) => Object.hasOwn(record, key));
}

function isCrowUpdateState(value) {
  if (!isRecord(value) ||
      value.schemaVersion !== 2 ||
      !["pending", "enabled", "declined"].includes(value.hookDecision) ||
      ![null, "started", "failed", "success"].includes(value.lastAttemptStatus)) {
    return false;
  }
  const components = ["crow", "raven", "codebaseMemory"];
  if (value.lastSuccessfulComponents !== undefined &&
      (!Array.isArray(value.lastSuccessfulComponents) ||
       value.lastSuccessfulComponents.some((component) => !components.includes(component)) ||
       new Set(value.lastSuccessfulComponents).size !== value.lastSuccessfulComponents.length)) {
    return false;
  }
  if (value.lastCheckedByComponent !== undefined &&
      (!hasExactObjectKeys(value.lastCheckedByComponent, components) ||
       components.some((component) => {
         const timestamp = value.lastCheckedByComponent[component];
         return timestamp !== null && !isTimestamp(timestamp);
       }))) {
    return false;
  }
  if (!hasExactObjectKeys(value.versions, components) ||
      !hasExactObjectKeys(value.lastNotifiedVersions, components)) {
    return false;
  }
  const timestamps = [
    value.hookDecisionAt,
    value.lastAttemptAt,
    value.lastSuccessfulCheckAt,
    value.lastNotifiedAt
  ];
  if (!timestamps.every((timestamp) => timestamp === null || isTimestamp(timestamp)) ||
      (value.hookDecision === "pending"
        ? value.hookDecisionAt !== null
        : value.hookDecisionAt === null) ||
      (value.lastAttemptAt === null
        ? value.lastAttemptStatus !== null
        : value.lastAttemptStatus === null)) {
    return false;
  }
  for (const component of components) {
    const versions = value.versions[component];
    const lastNotifiedVersion = value.lastNotifiedVersions[component];
    if (!hasExactObjectKeys(versions, ["current", "latest"]) ||
        ((versions.current === null) !== (versions.latest === null))) {
      return false;
    }
    const isValidVersion = component === "crow"
      ? (version) => normalizeCrowVersionOrNull(version) !== null
      : isUpdateReleaseVersion;
    if ((versions.current !== null &&
        (!isValidVersion(versions.current) || !isValidVersion(versions.latest))) ||
        (lastNotifiedVersion !== null && !isValidVersion(lastNotifiedVersion))) {
      return false;
    }
  }
  if ((value.lastSuccessfulCheckAt !== null && value.versions.crow.current === null) ||
      (value.lastNotifiedAt === null
        ? components.some((component) => value.lastNotifiedVersions[component] !== null)
        : components.every((component) => value.lastNotifiedVersions[component] === null))) {
    return false;
  }
  return true;
}

function normalizeCrowVersionOrNull(value) {
  try {
    return normalizeCrowVersion(value);
  } catch {
    return null;
  }
}

function readCrowUpdateState(path) {
  if (!existsSync(path)) return defaultCrowUpdateState();
  let state;
  try {
    state = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Crow update state is malformed: ${error.message}`);
  }
  if (isRecord(state) && state.schemaVersion === 1) {
    state = {
      schemaVersion: 2,
      hookDecision: state.hookDecision,
      hookDecisionAt: state.hookDecisionAt,
      lastAttemptAt: state.lastAttemptAt,
      lastAttemptStatus: state.lastAttemptStatus,
      lastSuccessfulComponents: [],
      lastCheckedByComponent: { crow: null, raven: null, codebaseMemory: null },
      lastSuccessfulCheckAt: state.lastSuccessfulCheckAt,
      versions: {
        crow: { current: state.currentVersion, latest: state.latestVersion },
        raven: { current: null, latest: null },
        codebaseMemory: { current: null, latest: null }
      },
      lastNotifiedAt: state.lastNotifiedAt,
      lastNotifiedVersions: {
        crow: state.lastNotifiedVersion,
        raven: null,
        codebaseMemory: null
      }
    };
  }
  if (!isCrowUpdateState(state)) {
    throw new Error("Crow update state has an unsupported or invalid schema.");
  }
  return state;
}

function writeCrowUpdateState(path, state) {
  if (!isCrowUpdateState(state)) {
    throw new Error("Refusing to write invalid Crow update state.");
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeJsonAtomic(path, state, { throwOnError: true });
}

function getCrowUpdatePaths(args = {}) {
  const stateDir = resolve(args["state-dir"] || defaultCrowUpdateStateDir);
  const setupStateDir = resolve(args["setup-state-dir"] || defaultStateDir);
  const copilotHome = args["hook-dir"]
    ? null
    : process.env.COPILOT_HOME;
  const hookDir = resolve(
    args["hook-dir"] ||
    (copilotHome
      ? join(copilotHome, "hooks")
      : join(homedir(), ".copilot", "hooks"))
  );
  return {
    stateDir,
    setupStateDir,
    state: join(stateDir, "state.json"),
    lock: join(stateDir, "check.lock"),
    hook: join(hookDir, crowUpdateHookFileName)
  };
}

function quoteBashArgument(value) {
  const backslash = String.fromCodePoint(92);
  const escapable = new Set([backslash, '"', "$", "`"]);
  return `"${Array.from(value, (character) =>
    escapable.has(character) ? backslash + character : character
  ).join("")}"`;
}

function quotePowerShellArgument(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function createCrowUpdateHookConfig(scriptPath, stateDir, setupStateDir = defaultStateDir) {
  const resolvedScript = resolve(scriptPath);
  const resolvedStateDir = resolve(stateDir);
  const resolvedSetupStateDir = resolve(setupStateDir);
  const hookArgs = ["update-hook-event", "--state-dir", resolvedStateDir];
  const setupStateArgument = resolvedSetupStateDir === resolve(defaultStateDir)
    ? ""
    : ` --setup-state-dir ${quoteBashArgument(resolvedSetupStateDir)}`;
  const powershellSetupStateArgument = resolvedSetupStateDir === resolve(defaultStateDir)
    ? ""
    : ` --setup-state-dir ${quotePowerShellArgument(resolvedSetupStateDir)}`;
  const hookCommand = {
    type: "command",
    bash: `${quoteBashArgument(process.execPath)} ${quoteBashArgument(resolvedScript)} ${hookArgs[0]} ${hookArgs[1]} ${quoteBashArgument(resolvedStateDir)}${setupStateArgument}`,
    powershell: `& ${quotePowerShellArgument(process.execPath)} ${quotePowerShellArgument(resolvedScript)} ${hookArgs[0]} ${hookArgs[1]} ${quotePowerShellArgument(resolvedStateDir)}${powershellSetupStateArgument}`,
    timeoutSec: crowUpdateHookTimeoutSeconds
  };
  return {
    version: 1,
    hooks: {
      userPromptSubmitted: [hookCommand],
      userPromptTransformed: [hookCommand]
    }
  };
}

function readExpectedCrowUpdateHook(path, expected) {
  if (!existsSync(path)) return false;
  const content = readFileSync(path, "utf8");
  let current;
  try {
    current = JSON.parse(content);
  } catch (error) {
    throw Object.assign(
      new Error(`The Copilot hook file is malformed and was left unchanged: ${error.message}`),
      { code: "CROW_HOOK_CONFLICT" }
    );
  }
  if (!isDeepStrictEqual(current, expected)) {
    throw Object.assign(
      new Error("The Copilot hook file already exists with different content and was left unchanged."),
      { code: "CROW_HOOK_CONFLICT" }
    );
  }
  return true;
}

function statusCrowUpdateHook(target, state, expected) {
  let hookInstalled = false;
  let conflict = null;
  try {
    hookInstalled = readExpectedCrowUpdateHook(target.hook, expected);
  } catch (error) {
    if (error.code !== "CROW_HOOK_CONFLICT") throw error;
    conflict = error.message;
  }
  let decision = state.hookDecision;
  if (conflict) decision = "conflicting";
  else if (hookInstalled && decision !== "enabled") decision = "recoverable";
  else if (!hookInstalled && decision === "enabled") decision = "missing";
  console.log(JSON.stringify({
    decision,
    hookInstalled,
    persistedDecision: state.hookDecision,
    lastSuccessfulCheckAt: state.lastSuccessfulCheckAt,
    ...(conflict ? {
      conflict,
      hookFile: target.hook,
      hookSha256: createHash("sha256").update(readFileSync(target.hook)).digest("hex")
    } : {})
  }, null, 2));
}

function replaceCrowUpdateHook(args, target, state, expected) {
  if (!args.confirm || !/^[a-f0-9]{64}$/i.test(args["hook-sha256"] || "")) {
    fail("Replacing a conflicting hook requires --hook-sha256 <status digest> and --confirm after explicit approval.");
  }
  if (!existsSync(target.hook)) fail("The conflicting hook is missing; check status again.");
  const actual = createHash("sha256").update(readFileSync(target.hook)).digest("hex");
  if (actual !== args["hook-sha256"].toLowerCase()) {
    fail("The conflicting hook changed since status; review it again before replacement.");
  }
  const backup = `${target.hook}.${randomUUID()}.bak`;
  const replacement = `${JSON.stringify(expected, null, 2)}\n`;
  renameSync(target.hook, backup);
  let wrote = false;
  try {
    const moved = createHash("sha256").update(readFileSync(backup)).digest("hex");
    if (moved !== actual) throw new Error("The conflicting hook changed during replacement.");
    writeFileSync(target.hook, replacement, {
      encoding: "utf8", flag: "wx", mode: 0o600
    });
    wrote = true;
    state.hookDecision = "enabled";
    state.hookDecisionAt = new Date().toISOString();
    writeCrowUpdateState(target.state, state);
  } catch (error) {
    if (wrote && existsSync(target.hook) &&
        readFileSync(target.hook, "utf8") === replacement) {
      unlinkSync(target.hook);
    }
    if (!existsSync(target.hook)) renameSync(backup, target.hook);
    throw new Error(`Could not replace the hook: ${error.message}. Original backup: ${backup}`);
  }
  console.log(JSON.stringify({ decision: "enabled", hookInstalled: true,
    hookFile: target.hook, backupPath: backup }, null, 2));
}

function installCrowUpdateHook(args, target, state, expected) {
  if (!args.confirm) fail("Installing the user-level Copilot hook requires --confirm after the user opts in.");
  const alreadyInstalled = readExpectedCrowUpdateHook(target.hook, expected);
  let created = false;
  try {
    if (!alreadyInstalled) {
      mkdirSync(dirname(target.hook), { recursive: true });
      writeFileSync(target.hook, `${JSON.stringify(expected, null, 2)}\n`, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600
      });
      created = true;
    }
    state.hookDecision = "enabled";
    state.hookDecisionAt = new Date().toISOString();
    writeCrowUpdateState(target.state, state);
  } catch (error) {
    if (created && existsSync(target.hook)) unlinkSync(target.hook);
    throw error;
  }
  console.log(JSON.stringify({
    hookInstalled: true,
    alreadyInstalled,
    decision: "enabled",
    hookFile: target.hook
  }, null, 2));
}

function declineCrowUpdateHook(target, state, expected) {
  if (existsSync(target.hook)) {
    readExpectedCrowUpdateHook(target.hook, expected);
    fail("The Copilot hook is installed; remove it explicitly instead of recording a decline.");
  }
  if (state.hookDecision !== "declined") {
    state.hookDecision = "declined";
    state.hookDecisionAt = new Date().toISOString();
    writeCrowUpdateState(target.state, state);
  }
  console.log(JSON.stringify({ hookInstalled: false, decision: "declined" }, null, 2));
}

function removeCrowUpdateHook(args, target, state, expected) {
  if (!args.confirm) fail("Removing the user-level Copilot hook requires --confirm.");
  const hookInstalled = readExpectedCrowUpdateHook(target.hook, expected);
  if (hookInstalled) unlinkSync(target.hook);
  state.hookDecision = "declined";
  state.hookDecisionAt = new Date().toISOString();
  try {
    writeCrowUpdateState(target.state, state);
  } catch (error) {
    if (hookInstalled) {
      writeFileSync(target.hook, `${JSON.stringify(expected, null, 2)}\n`, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600
      });
    }
    throw error;
  }
  console.log(JSON.stringify({ hookInstalled: false, decision: "declined" }, null, 2));
}

function crowUpdateHookCommand(args) {
  const action = args._[1] || "status";
  const target = getCrowUpdatePaths(args);
  const expected = createCrowUpdateHookConfig(
    fileURLToPath(import.meta.url),
    target.stateDir,
    target.setupStateDir
  );
  const state = readCrowUpdateState(target.state);
  switch (action) {
    case "status":
      statusCrowUpdateHook(target, state, expected);
      break;
    case "install":
      installCrowUpdateHook(args, target, state, expected);
      break;
    case "replace":
      replaceCrowUpdateHook(args, target, state, expected);
      break;
    case "decline":
      declineCrowUpdateHook(target, state, expected);
      break;
    case "remove":
      removeCrowUpdateHook(args, target, state, expected);
      break;
    default:
      fail(`Unknown update-hook action '${action}'. Use status, install, replace, decline, or remove.`);
  }
}

function validateCrowUpdateClock(state, now) {
  for (const value of [
    state.hookDecisionAt,
    state.lastAttemptAt,
    state.lastSuccessfulCheckAt,
    state.lastNotifiedAt,
    ...Object.values(state.lastCheckedByComponent || {})
  ]) {
    if (value !== null && Date.parse(value) > now) {
      throw new Error("Crow update state contains a future timestamp.");
    }
  }
}

function crowUpdateSkipReason(state, now, force) {
  if (force || state.lastAttemptAt === null) return null;
  const elapsed = now - Date.parse(state.lastAttemptAt);
  if (elapsed < 0) throw new Error("Crow update state contains a future attempt timestamp.");
  const interval = state.lastAttemptStatus === "success"
    ? crowUpdateCheckIntervalMs
    : crowUpdateRetryIntervalMs;
  if (elapsed >= interval) return null;
  return state.lastAttemptStatus === "success" ? "fresh" : "retry-backoff";
}

function crowUpdateCheckSkipReason(state, now, options) {
  validateCrowUpdateClock(state, now);
  if (options.requireEnabledHook && state.hookDecision !== "enabled") {
    return "hook-disabled";
  }
  return crowUpdateSkipReason(state, now, options.force === true);
}

function acquireCrowUpdateLock(path) {
  mkdirSync(dirname(path), { recursive: true });
  const createLock = () => {
    try {
      mkdirSync(path, { mode: 0o700 });
      return true;
    } catch (error) {
      if (error.code === "EEXIST") return false;
      throw error;
    }
  };
  if (createLock()) return true;

  let lockAge;
  try {
    lockAge = Date.now() - statSync(path).mtimeMs;
  } catch (error) {
    if (error.code === "ENOENT") return createLock();
    throw error;
  }
  if (lockAge < crowUpdateLockStaleMs) return false;
  try {
    rmdirSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return createLock();
}

function releaseCrowUpdateLock(path) {
  try {
    rmdirSync(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function safeUpdateCheckError(error) {
  const message = error instanceof Error ? error.message : "Unknown update check failure.";
  return message.replaceAll(/[\r\n\t]+/g, " ").slice(0, 240);
}

function shouldNotifyCrowUpdate(state, now, updateAvailable) {
  if (!updateAvailable) return false;
  const sinceLastNotice = state.lastNotifiedAt === null
    ? crowUpdateCheckIntervalMs
    : now - Date.parse(state.lastNotifiedAt);
  if (sinceLastNotice < 0) {
    throw new Error("Crow update state contains a future notification timestamp.");
  }
  return sinceLastNotice >= crowUpdateCheckIntervalMs;
}

function readCrowManagedUpdateVersions(options) {
  try {
    const configured = (options.getConfiguredUpdateVersions || readConfiguredUpdateVersions)(
      options.setupStateDir
    );
    if (!isRecord(configured) ||
        !Object.hasOwn(configured, "raven") ||
        !Object.hasOwn(configured, "codebaseMemory")) {
      throw new Error("Crow setup returned invalid managed-component versions.");
    }
    return { configured, failure: null };
  } catch (error) {
    return {
      configured: { raven: null, codebaseMemory: null },
      failure: safeUpdateCheckError(error)
    };
  }
}

function createCrowUpdateChecks(options, configured) {
  const ravenCurrent = configured.raven === null
    ? null
    : normalizeUpdateReleaseVersion(configured.raven, "Installed Raven version");
  const codebaseMemoryCurrent = configured.codebaseMemory === null
    ? null
    : normalizeUpdateReleaseVersion(
      configured.codebaseMemory,
      "Installed codebase-memory-mcp version"
    );
  let installedCrowPackage = null;
  const currentCrowVersion = options.getCurrentVersion || (() => {
    installedCrowPackage = (options.resolveInstalledCrowPackage || resolveInstalledCrowPackage)();
    return installedCrowPackage.version;
  });
  const checks = [
    {
      component: "crow",
      name: "Crow",
      current: currentCrowVersion,
      latest: options.getLatestVersion || latestCrowVersion,
      normalize: (version, label) => normalizeCrowVersion(version, label)
    }
  ];
  if (ravenCurrent !== null) {
    checks.push({
      component: "raven",
      name: "Raven",
      current: () => ravenCurrent,
      latest: options.getLatestRavenVersion || latestRavenVersion,
      normalize: normalizeUpdateReleaseVersion
    });
  }
  if (codebaseMemoryCurrent !== null) {
    checks.push({
      component: "codebaseMemory",
      name: "codebase-memory-mcp",
      current: () => codebaseMemoryCurrent,
      latest: options.getLatestCodebaseVersion ||
        (() => fetchLatestCodebaseVersion(fetch, crowUpdateCheckTimeoutMs)),
      normalize: normalizeUpdateReleaseVersion
    });
  }
  return {
    checks,
    getSelector: () => options.getCrowInstallSelector
      ? options.getCrowInstallSelector()
      : installedCrowPackage?.selector || null,
    getUpdatePasses: () => options.getCrowUpdatePasses
      ? options.getCrowUpdatePasses()
      : installedCrowPackage?.updatePasses || null
  };
}

async function checkCrowUpdateComponent(check) {
  const values = await Promise.allSettled([
    Promise.resolve().then(() => check.current()),
    Promise.resolve().then(() => check.latest())
  ]);
  const failures = values
    .filter((value) => value.status === "rejected")
    .map((value) => safeUpdateCheckError(value.reason));
  if (failures.length > 0) {
    throw new Error(`${check.name}: ${failures.join("; ")}`);
  }
  return {
    component: check.component,
    current: check.normalize(values[0].value, `Installed ${check.name} version`),
    latest: check.normalize(values[1].value, `Latest ${check.name} version`)
  };
}

function collectCrowUpdateFailures(setupStateFailure, checkedComponents) {
  const failures = [];
  if (setupStateFailure) failures.push(setupStateFailure);
  for (const value of checkedComponents) {
    if (value.status !== "rejected") continue;
    failures.push(safeUpdateCheckError(value.reason));
  }
  return failures;
}

function mergeCrowUpdateVersions(state, checks, checkedComponents) {
  const versions = Object.fromEntries(
    ["crow", "raven", "codebaseMemory"].map((component) => [
      component,
      { ...state.versions[component] }
    ])
  );
  for (const component of ["raven", "codebaseMemory"]) {
    if (!checks.some((check) => check.component === component)) {
      versions[component] = { current: null, latest: null };
    }
  }
  const successfulComponents = new Set();
  for (const value of checkedComponents) {
    if (value.status !== "fulfilled") continue;
    const checked = value.value;
    successfulComponents.add(checked.component);
    versions[checked.component] = {
      current: checked.current,
      latest: checked.latest
    };
  }
  return { versions, successfulComponents };
}

function findCrowUpdateCandidates(versions, successfulComponents) {
  const updates = [];
  const comparisons = {
    crow: compareCrowVersions,
    raven: compareUpdateReleaseVersions,
    codebaseMemory: compareUpdateReleaseVersions
  };
  for (const [component, name] of [
    ["crow", "Crow"],
    ["raven", "Raven"],
    ["codebaseMemory", "codebase-memory-mcp"]
  ]) {
    if (!successfulComponents.has(component)) continue;
    const version = versions[component];
    if (version.current === null) continue;
    if (comparisons[component](version.current, version.latest) < 0) {
      updates.push({
        component,
        name,
        current: version.current,
        latest: version.latest
      });
    }
  }
  return updates;
}

async function runCrowUpdateCheck(statePath, state, now, options) {
  const previousStatus = state.lastAttemptStatus;
  const attemptAt = new Date(now).toISOString();
  state.lastAttemptAt = attemptAt;
  state.lastAttemptStatus = "started";
  writeCrowUpdateState(statePath, state);

  let versions;
  let updates;
  let crowSelector = null;
  let crowUpdatePasses = null;
  let failures = [];
  let successfulComponents = new Set();
  try {
    const { configured, failure: setupStateFailure } = readCrowManagedUpdateVersions(options);
    const updateChecks = createCrowUpdateChecks(options, configured);
    const checkTimes = {
      crow: null, raven: null, codebaseMemory: null,
      ...state.lastCheckedByComponent
    };
    const reuse = new Set();
    if (!options.force && previousStatus === "failed") {
      for (const check of updateChecks.checks) {
        const checkedAt = checkTimes[check.component];
        if (!state.lastSuccessfulComponents?.includes(check.component) || !checkedAt ||
            now - Date.parse(checkedAt) >= crowUpdateCheckIntervalMs) continue;
        if (check.component !== "crow" &&
            check.normalize(check.current(), `Installed ${check.name} version`) !==
              state.versions[check.component].current) continue;
        reuse.add(check.component);
      }
    }
    const pendingChecks = updateChecks.checks.filter((check) => !reuse.has(check.component));
    const checkedComponents = await Promise.allSettled(
      pendingChecks.map(checkCrowUpdateComponent)
    );
    for (const component of ["crow", "raven", "codebaseMemory"]) {
      if (!updateChecks.checks.some((check) => check.component === component)) {
        checkTimes[component] = null;
      }
    }
    pendingChecks.forEach((check, index) => {
      checkTimes[check.component] =
        checkedComponents[index].status === "fulfilled" ? attemptAt : null;
    });
    state.lastCheckedByComponent = checkTimes;
    failures = collectCrowUpdateFailures(setupStateFailure, checkedComponents);
    crowSelector = updateChecks.getSelector();
    crowUpdatePasses = updateChecks.getUpdatePasses();
    const merged = mergeCrowUpdateVersions(state, updateChecks.checks, checkedComponents);
    versions = merged.versions;
    successfulComponents = new Set([
      ...merged.successfulComponents,
      ...updateChecks.checks.filter((check) =>
        reuse.has(check.component) && !pendingChecks.includes(check)
      ).map((check) => check.component)
    ]);
    updates = findCrowUpdateCandidates(versions, successfulComponents);
  } catch (error) {
    state.lastAttemptStatus = "failed";
    state.lastCheckedByComponent = { crow: null, raven: null, codebaseMemory: null };
    writeCrowUpdateState(statePath, state);
    return { checked: false, error: safeUpdateCheckError(error) };
  }

  if (successfulComponents.size === 0) {
    state.lastAttemptStatus = "failed";
    writeCrowUpdateState(statePath, state);
    return {
      checked: false,
      error: failures.length > 0
        ? failures.join("; ")
        : "No component versions could be checked."
    };
  }

  const updateAvailable = updates.length > 0;
  const notify = shouldNotifyCrowUpdate(state, now, updateAvailable);
  state.lastAttemptStatus = failures.length > 0 ? "failed" : "success";
  state.lastSuccessfulComponents = [...successfulComponents];
  if (failures.length === 0) state.lastSuccessfulCheckAt = attemptAt;
  state.versions = versions;
  if (!updateAvailable && failures.length === 0) {
    state.lastNotifiedAt = null;
    state.lastNotifiedVersions = {
      crow: null,
      raven: null,
      codebaseMemory: null
    };
  }
  writeCrowUpdateState(statePath, state);
  return {
    checked: true,
    current: versions.crow.current,
    latest: versions.crow.latest,
    crowSelector,
    crowUpdatePasses,
    versions,
    updates,
    updateAvailable,
    notify,
    checkedAt: attemptAt,
    ...(failures.length > 0 ? { error: failures.join("; ") } : {})
  };
}

async function checkCrowUpdates(options = {}) {
  const stateDir = resolve(options.stateDir || defaultCrowUpdateStateDir);
  const statePath = join(stateDir, "state.json");
  const lockPath = join(stateDir, "check.lock");
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now)) throw new Error("Crow update check time is invalid.");

  let state = readCrowUpdateState(statePath);
  let reason = crowUpdateCheckSkipReason(state, now, options);
  if (reason) return { checked: false, reason };
  if (!acquireCrowUpdateLock(lockPath)) {
    return { checked: false, reason: "check-in-progress" };
  }

  try {
    state = readCrowUpdateState(statePath);
    reason = crowUpdateCheckSkipReason(state, now, options);
    if (reason) return { checked: false, reason };
    return await runCrowUpdateCheck(statePath, state, now, options);
  } finally {
    releaseCrowUpdateLock(lockPath);
  }
}

function markCrowUpdateNotified(stateDir, result, now = Date.now()) {
  if (!result.checked || !result.updateAvailable || !result.notify) return false;
  if (!Number.isFinite(now)) throw new Error("Crow update notification time is invalid.");
  const statePath = join(resolve(stateDir || defaultCrowUpdateStateDir), "state.json");
  const state = readCrowUpdateState(statePath);
  validateCrowUpdateClock(state, now);
  if (!["success", "failed"].includes(state.lastAttemptStatus) ||
      state.lastAttemptAt !== result.checkedAt ||
      !isDeepStrictEqual(state.versions, result.versions)) {
    throw new Error("Crow update state changed before the notification could be recorded.");
  }
  state.lastNotifiedAt = new Date(now).toISOString();
  state.lastNotifiedVersions = {
    crow: result.updates.find((update) => update.component === "crow")?.latest || null,
    raven: result.updates.find((update) => update.component === "raven")?.latest || null,
    codebaseMemory: result.updates
      .find((update) => update.component === "codebaseMemory")?.latest || null
  };
  writeCrowUpdateState(statePath, state);
  return true;
}

function crowUpdateInstallCommand(selector) {
  if (![
    "bcgov/crow",
    "bcgov/crow/collections/starter-package",
    "bcgov/crow/collections/security-remediation"
  ].includes(selector)) {
    throw new Error("The installed Crow package selector is unsupported.");
  }
  return "apm install 'bcgov/crow#stable' --global --target copilot";
}

function updateReminder(result) {
  if (result.checked && result.updateAvailable && result.notify) {
    const updates = result.updates;
    const summary = updates.length === 1
      ? `${updates[0].name} update available: installed v${updates[0].current}; latest v${updates[0].latest}.`
      : `Updates available: ${updates.map((update) =>
        `${update.name} v${update.current} -> v${update.latest}`
      ).join("; ")}.`;
    const instructions = [];
    if (updates.some((update) => update.component === "crow")) {
      if (result.crowSelector) {
        const updateCommand = "apm update --global --target copilot";
        const legacy = result.crowUpdatePasses === 2 || result.crowSelector !== "bcgov/crow";
        const updateSteps = legacy
          ? `After confirmation, while any legacy selector remains, run two native update passes: \`${updateCommand}\`, then \`${updateCommand}\`. The first refreshes wrapper metadata; the second resolves the complete root dependency graph. Verify complete content after the second pass; a first-pass refresh is not migration success.`
          : `After confirmation, \`${updateCommand}\` follows published stable releases.`;
        instructions.push(
          `For an APM global Copilot install, the detected selector is \`${result.crowSelector}\`. ${updateSteps} For a separately confirmed canonical-root installation, use \`${crowUpdateInstallCommand(result.crowSelector)}\`; this is not an update pass and does not remove legacy selector entries. Full-package uninstall removes Crow content needed by aliases too, but must preserve unrelated human-owned files. Selectors are not automatically rewritten. Exact tags and archives need an explicit version/ref change.`
        );
      } else {
        instructions.push(
          "Use the corresponding updater for the Crow installation that provided this agent; its APM package selector could not be determined."
        );
      }
    }
    if (updates.some((update) =>
      update.component === "raven" || update.component === "codebaseMemory"
    )) {
      instructions.push(
        "Ask the Crow Raven Setup Agent to review these component updates; it will request confirmation before applying them."
      );
    }
    const retry = result.error
      ? ` Some update checks failed: ${result.error}. Failed checks will retry in about one hour.`
      : "";
    return `${summary} ${instructions.join(" ")}${retry} No update was installed automatically.`;
  }
  if (result.error) {
    return `The daily Crow, Raven, and codebase-memory-mcp update check could not complete: ${result.error}. It will retry in about one hour; no update was installed.`;
  }
  return null;
}

async function handleUpdateHookEvent(event, options = {}) {
  if (!isRecord(event)) throw new Error("Copilot sent an invalid Crow update-hook event.");
  if (typeof event.sessionId === "string" &&
      typeof event.prompt === "string" &&
      typeof event.transformedPrompt !== "string") {
    return { output: {}, checkResult: null };
  }
  const localPromptSubmit = event.hook_event_name === "UserPromptSubmit";
  const copilotPromptTransform = typeof event.transformedPrompt === "string";
  if (!localPromptSubmit && !copilotPromptTransform) {
    throw new Error("Copilot sent an unsupported Crow update-hook event.");
  }

  const result = await checkCrowUpdates({
    ...options,
    requireEnabledHook: true
  });
  const notice = updateReminder(result);
  if (!notice) return { output: {}, checkResult: result };
  if (localPromptSubmit) {
    return {
      output: {
        systemMessage: notice,
        hookSpecificOutput: {
          hookEventName: "UserPromptSubmit",
          additionalContext: `${notice} Tell the user about this update or check failure.`
        }
      },
      checkResult: result
    };
  }
  return {
    output: {
      modifiedTransformedPrompt: `${event.transformedPrompt}\n\n[${notice}]`
    },
    progress: {
      type: "progress",
      message: notice
    },
    checkResult: result
  };
}

async function updateCheckCommand(args) {
  const result = await checkCrowUpdates({
    stateDir: args["state-dir"],
    setupStateDir: args["setup-state-dir"],
    force: args.force === true
  });
  console.log(JSON.stringify(result, null, 2));
  markCrowUpdateNotified(args["state-dir"], result);
  if (result.error) {
    process.exitCode = 1;
  } else if (result.updateAvailable) {
    process.exitCode = 10;
  }
}

async function updateHookEventCommand(args) {
  let event;
  try {
    const input = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(0));
    event = JSON.parse(input);
  } catch (error) {
    throw new Error(`Copilot sent invalid JSON to the Crow update hook: ${error.message}`);
  }
  const result = await handleUpdateHookEvent(event, {
    stateDir: args["state-dir"],
    setupStateDir: args["setup-state-dir"]
  });
  if (result.progress) process.stdout.write(`${JSON.stringify(result.progress)}\n`);
  process.stdout.write(`${JSON.stringify(result.output)}\n`);
  if (result.checkResult) {
    markCrowUpdateNotified(args["state-dir"], result.checkResult);
  }
}

function persistSuccessfulFreshnessCheck(target, state, result, now = new Date()) {
  if (!isRecord(result.crowPackage)) {
    throw new Error("Crow Raven freshness check did not return APM status.");
  }
  if (result.crowPackage.error) return false;
  state.lastCheckedAt = now.toISOString();
  writeJsonAtomic(target.state, state);
  return true;
}

function npmInvocation(args) {
  return npmCli
    ? { command: process.execPath, args: [npmCli, ...args] }
    : { command: "npm", args };
}

function runNpm(args, options = {}) {
  const invocation = npmInvocation(args);
  return run(invocation.command, invocation.args, options);
}

function writeJsonAtomic(path, value, options = {}) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  const backup = `${path}.${process.pid}.bak`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    if (existsSync(path)) renameSync(path, backup);
    renameSync(temporary, path);
    if (existsSync(backup)) rmSync(backup);
  } catch (error) {
    if (!existsSync(path) && existsSync(backup)) renameSync(backup, path);
    if (existsSync(temporary)) rmSync(temporary);
    if (options.throwOnError) {
      throw new Error(`Could not replace ${path}: ${error.message}`);
    }
    fail(`Could not replace ${path}: ${error.message}`);
  }
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`${label} is malformed: ${error.message}`);
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isRavenState(value) {
  return value === null ||
    (isRecord(value) &&
      typeof value.runtimePath === "string" &&
      /^[0-9a-f]{64}$/.test(value.runtimeTreeSha256 || "") &&
      (
        (value.delivery === "pinned-source" &&
          typeof value.ref === "string" &&
          /^[0-9a-f]{40}$/.test(value.revision || "") &&
          isRecord(value.freshnessTrack) &&
          ["branch", "pinned"].includes(value.freshnessTrack.type) &&
          typeof value.freshnessTrack.value === "string") ||
        (value.delivery === "bundled-release" &&
          /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value.suiteVersion || "") &&
          value.platform === ravenPlatform &&
          /^[0-9a-f]{40}$/.test(value.sourceCommit || "") &&
          /^[0-9a-f]{64}$/.test(value.archiveSha256 || "") &&
          typeof value.releaseTag === "string")
      ));
}

function isCodebaseState(value) {
  return isRecord(value) &&
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value.version || "") &&
    typeof value.installPath === "string" &&
    /^sha512-[A-Za-z0-9+/=]+$/.test(value.integrity || "") &&
    /^[0-9a-f]{64}$/.test(value.entrypointSha256 || "") &&
    (value.nativeExecutableSha256 === undefined ||
      /^[0-9a-f]{64}$/.test(value.nativeExecutableSha256));
}

function isServerCatalogSnapshot(value) {
  if (!isRecord(value) ||
      value.schemaVersion !== 1 ||
      !/^[0-9a-f]{64}$/.test(value.sha256 || "") ||
      !Array.isArray(value.servers)) {
    return false;
  }
  const { sha256, ...snapshot } = value;
  return sha256 === createHash("sha256")
    .update(JSON.stringify(snapshot))
    .digest("hex");
}

function isManagedFragment(value, selectedServers) {
  const isCommand = (entry) => isRecord(entry) &&
    typeof entry.command === "string" &&
    entry.command.length > 0 &&
    Array.isArray(entry.args) &&
    entry.args.every((argument) => typeof argument === "string");
  if (!isRecord(value?.mcpServers) ||
      !isCommand(value.mcpServers["codebase-memory-mcp"])) {
    return false;
  }
  const expectedKeys = ["codebase-memory-mcp", ...selectedServers]
    .sort((left, right) => left.localeCompare(right));
  const actualKeys = Object.keys(value.mcpServers)
    .sort((left, right) => left.localeCompare(right));
  return JSON.stringify(actualKeys) === JSON.stringify(expectedKeys) &&
    selectedServers.every((id) => isCommand(value.mcpServers[id]));
}

function isStateSnapshot(value) {
  if (!isRecord(value) ||
      !["bundled-release", "pinned-source", "codebase-memory-only"].includes(value.delivery) ||
      !isRavenState(value.raven) ||
      !isCodebaseState(value.codebaseMemory) ||
      !Array.isArray(value.selectedServers) ||
      !value.selectedServers.every((id) => /^[a-z][a-z0-9-]+$/.test(id)) ||
      new Set(value.selectedServers).size !== value.selectedServers.length ||
      !((value.selectedServers.length === 0 && value.raven === null) ||
        (value.selectedServers.length > 0 && value.raven !== null)) ||
      (value.raven === null
        ? value.delivery !== "codebase-memory-only"
        : value.raven.delivery !== value.delivery) ||
      !isServerCatalogSnapshot(value.serverCatalog) ||
      !isManagedFragment(value.managedFragment, value.selectedServers)) {
    return false;
  }
  return JSON.stringify(value.serverCatalog.servers.map((server) => server.id)) ===
    JSON.stringify(value.selectedServers);
}

function readConfiguredUpdateVersions(stateDir = defaultStateDir) {
  const statePath = join(resolve(stateDir), "state.json");
  if (!existsSync(statePath)) {
    return { raven: null, codebaseMemory: null };
  }
  let state;
  try {
    state = JSON.parse(readFileSync(statePath, "utf8"));
  } catch (error) {
    throw new Error(`Could not read Crow Raven setup state: ${error.message}`);
  }
  if (!isRecord(state) || state.schemaVersion !== 1 || !isStateSnapshot(state)) {
    throw new Error("Crow Raven setup state is malformed or has an unsupported schema.");
  }
  return {
    raven: state.raven?.delivery === "bundled-release"
      ? normalizeUpdateReleaseVersion(state.raven.suiteVersion, "Installed Raven version")
      : null,
    codebaseMemory: state.codebaseMemory
      ? normalizeUpdateReleaseVersion(
        state.codebaseMemory.version,
        "Installed codebase-memory-mcp version"
      )
      : null
  };
}

function readState(target) {
  const state = readJson(target.state, "Crow Raven setup state");
  const snapshots = [state, state.previous].filter(Boolean);
  if (state.schemaVersion !== 1 ||
      !["bundled-release", "pinned-source", "codebase-memory-only"].includes(state.delivery) ||
      !isStateSnapshot(state) ||
      ((state.raven === null) !== (state.delivery === "codebase-memory-only")) ||
      !isTimestamp(state.configuredAt) ||
      !isTimestamp(state.lastCheckedAt) ||
      (state.previous !== null && !isStateSnapshot(state.previous))) {
    fail("Crow Raven setup state is malformed or has an unsupported schema.");
  }
  for (const snapshot of snapshots) {
    const codebaseName = basename(snapshot.codebaseMemory.installPath);
    const codebasePrefix = `${snapshot.codebaseMemory.version}-`;
    const runtimePathIsManaged = !snapshot.raven ||
      resolve(dirname(snapshot.raven.runtimePath)) === resolve(target.versions);
    const expectedFragment = installedFragment(snapshot, false);
    if (resolve(dirname(snapshot.codebaseMemory.installPath)) !== resolve(target.codebaseMemory) ||
        !codebaseName.startsWith(codebasePrefix) ||
        !runtimePathIsManaged ||
        JSON.stringify(snapshot.managedFragment) !== JSON.stringify(expectedFragment)) {
      fail("Crow Raven setup state contains unmanaged paths or fragment commands.");
    }
  }
  let fragmentMatches = false;
  if (existsSync(target.fragment)) {
    try {
      fragmentMatches = JSON.stringify(JSON.parse(readFileSync(target.fragment, "utf8"))) ===
        JSON.stringify(state.managedFragment);
    } catch {
      fragmentMatches = false;
    }
  }
  if (!fragmentMatches) writeJsonAtomic(target.fragment, state.managedFragment);
  return state;
}

function paths(args) {
  const stateDir = resolve(args["state-dir"] || defaultStateDir);
  return {
    stateDir,
    state: join(stateDir, "state.json"),
    fragment: join(stateDir, "mcp-fragment.json"),
    plan: join(stateDir, "pending-plan.json"),
    promotion: join(stateDir, "pending-promotion.json"),
    versions: join(stateDir, "versions"),
    codebaseMemory: join(stateDir, "codebase-memory")
  };
}

function reconcilePromotion(target) {
  if (!existsSync(target.promotion)) return;
  const promotion = readJson(target.promotion, "Crow Raven promotion journal");
  const validPair = (stagingPath, finalPath, parent) => {
    if (typeof stagingPath !== "string" || typeof finalPath !== "string") return false;
    const resolvedFinal = resolve(finalPath);
    const stagingPrefix = `${resolvedFinal}.staging-`;
    const resolvedStaging = resolve(stagingPath);
    return resolve(dirname(finalPath)) === resolve(parent) &&
      resolvedStaging.startsWith(stagingPrefix) &&
      /^\d+$/.test(resolvedStaging.slice(stagingPrefix.length));
  };
  const ravenPromotionIsValid = promotion.raven === null ||
    (isRecord(promotion.raven) &&
      validPair(promotion.raven.stagingPath, promotion.raven.runtimePath, target.versions));
  let expectedTemporaryPaths = [];
  if (promotion.raven && ravenPromotionIsValid) {
    const stagingPrefix = `${resolve(promotion.raven.runtimePath)}.staging-`;
    const processId = resolve(promotion.raven.stagingPath).slice(stagingPrefix.length);
    expectedTemporaryPaths = [
      `${promotion.raven.runtimePath}.extract-${processId}`,
      `${promotion.raven.runtimePath}.download-${processId}.tar.gz`
    ];
  }
  if (promotion.schemaVersion !== 1 ||
      !isRecord(promotion.codebaseMemory) ||
      !validPair(
        promotion.codebaseMemory.stagingPath,
        promotion.codebaseMemory.installPath,
        target.codebaseMemory
      ) ||
      !ravenPromotionIsValid ||
      !Array.isArray(promotion.temporaryPaths) ||
      JSON.stringify(promotion.temporaryPaths) !== JSON.stringify(expectedTemporaryPaths)) {
    fail("Crow Raven promotion journal is malformed or contains unmanaged paths.");
  }
  const state = existsSync(target.state)
    ? readJson(target.state, "Crow Raven setup state during promotion recovery")
    : null;
  const promotionIsActive =
    state?.codebaseMemory?.installPath === promotion.codebaseMemory.installPath &&
    state?.raven?.runtimePath === promotion.raven?.runtimePath;
  const cleanup = promotionIsActive
    ? [
        promotion.codebaseMemory.stagingPath,
        promotion.raven?.stagingPath,
        ...promotion.temporaryPaths
      ]
    : [
        promotion.codebaseMemory.stagingPath,
        promotion.codebaseMemory.installPath,
        promotion.raven?.stagingPath,
        promotion.raven?.runtimePath,
        ...promotion.temporaryPaths
      ];
  for (const path of cleanup.filter(Boolean)) {
    if (existsSync(path)) rmSync(path, { recursive: true, force: true });
  }
  rmSync(target.promotion, { force: true });
}

function catalog() {
  const value = readJson(catalogPath, "Bundled Raven server catalog");
  if (value.schemaVersion !== 1 || !Array.isArray(value.servers)) {
    fail("Bundled Raven server catalog has an unsupported shape.");
  }
  const remote = value.remoteServers ?? [];
  const ids = new Set(value.servers.map((server) => server.id));
  if (!Array.isArray(remote) || remote.some((server) => {
    if (!isRecord(server)) return true;
    const unique = !ids.has(server.id) && server.id !== "codebase-memory-mcp";
    ids.add(server.id);
    let urls = [server.url];
    if (server.regions !== undefined) {
      urls = isRecord(server.regions) ? Object.values(server.regions) : [];
    }
    return !unique || server.transport !== "http" || urls.length === 0 ||
      urls.some((url) => typeof url !== "string" || !/^https:\/\/[^\s/]+\/\S*$/.test(url));
  })) {
    fail("Bundled Raven remote server catalog has an unsupported shape.");
  }
  return value;
}

function selectedRemoteServers(args, serverCatalog) {
  const requested = String(args.remote || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (Object.hasOwn(args, "remote") && requested.length === 0) {
    fail("--remote must select at least one remote server ID.");
  }
  if (new Set(requested).size !== requested.length) fail("--remote contains duplicate IDs.");
  const known = new Map((serverCatalog.remoteServers ?? []).map((server) => [server.id, server]));
  const unknown = requested.filter((id) => !known.has(id));
  if (unknown.length > 0) fail(`Unknown remote server IDs: ${unknown.join(", ")}.`);
  const selected = requested.map((id) => known.get(id));
  if (Object.hasOwn(args, "region") && !selected.some((server) => server.regions)) {
    fail("--region requires a selected regional remote server.");
  }
  return selected.map((server) => {
    if (!server.regions) return server;
    const region = String(args.region || "").trim();
    if (!region) fail(`Choose --region for '${server.id}': ${Object.keys(server.regions).join(", ")}.`);
    if (!Object.hasOwn(server.regions, region)) {
      fail(`Unknown region '${region}' for '${server.id}'. Choose: ${Object.keys(server.regions).join(", ")}.`);
    }
    return { ...server, url: server.regions[region] };
  });
}

function selectedServers(args, serverCatalog) {
  if (args["no-raven"]) {
    if (args.servers) fail("--no-raven cannot be combined with --servers.");
    return [];
  }
  const requested = String(args.servers || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    fail("Choose Raven servers with --servers <id,...> or explicitly select --no-raven.");
  }
  if (new Set(requested).size !== requested.length) fail("--servers contains duplicate IDs.");
  const known = new Map(serverCatalog.servers.map((server) => [server.id, server]));
  const unknown = requested.filter((id) => !known.has(id));
  if (unknown.length > 0) fail(`Unknown Raven server IDs: ${unknown.join(", ")}.`);
  return requested.map((id) => known.get(id));
}

function verifyGitHubAuth(runCommand = run) {
  runCommand("gh", ["auth", "status"], { capture: true, timeout: networkTimeoutMs });
}

function assertPrerequisites({
  requiresGit = false,
  requiresReleaseTools = false,
  requiresSourceNode = false
} = {}) {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 18) {
    fail(`codebase-memory-mcp requires Node.js 18 or later; found ${process.versions.node}.`);
  }
  const sourceSupported = (major === 22 && minor >= 12) || major === 24 || major >= 26;
  if (requiresSourceNode && !sourceSupported) {
    fail(`Raven requires Node.js 22.12.x, 24.x, or 26+; found ${process.versions.node}.`);
  }
  if (npmCli && !existsSync(npmCli)) fail(`npm CLI was not found beside Node.js: ${npmCli}`);
  if (requiresGit) run("git", ["--version"], { capture: true });
  if (requiresReleaseTools) {
    run("gh", ["--version"], { capture: true });
    verifyGitHubAuth();
    run("tar", ["--version"], { capture: true });
  }
  runNpm(["--version"], { capture: true });
}

function resolveRavenRevision(ref) {
  if (/^[0-9a-f]{40}$/i.test(ref)) return ref.toLowerCase();
  const candidates = ref === "main"
    ? [`refs/heads/${ref}`]
    : [`refs/tags/${ref}^{}`, `refs/tags/${ref}`];
  for (const candidate of candidates) {
    const output = run(
      "git",
      ["ls-remote", ravenUrl, candidate],
      { capture: true, timeout: networkTimeoutMs }
    );
    const revision = output.split(/\s+/)[0];
    if (/^[0-9a-f]{40}$/i.test(revision)) return revision.toLowerCase();
  }
  fail(`Raven ref '${ref}' was not found.`);
}

async function fetchLatestCodebaseVersion(fetcher = fetch, timeoutMs = networkTimeoutMs) {
  let response;
  try {
    response = await fetcher(npmRegistryUrl, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new Error(`Could not query codebase-memory-mcp: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`npm registry returned HTTP ${response.status}.`);
  }
  let metadata;
  try {
    metadata = await response.json();
  } catch {
    throw new Error("npm registry returned invalid codebase-memory-mcp metadata.");
  }
  if (!isRecord(metadata) || !isUpdateReleaseVersion(metadata.version)) {
    throw new Error("npm registry returned an invalid codebase-memory-mcp version.");
  }
  return metadata.version;
}

async function latestCodebaseVersion() {
  try {
    return await fetchLatestCodebaseVersion();
  } catch (error) {
    fail(error.message);
  }
}

async function fetchJson(url, label) {
  let response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "bcgov-crow-raven-setup" },
      signal: AbortSignal.timeout(networkTimeoutMs)
    });
  } catch (error) {
    fail(`Could not query ${label}: ${error.message}`);
  }
  if (!response.ok) fail(`${label} returned HTTP ${response.status}.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  try {
    return { bytes, value: JSON.parse(bytes.toString("utf8")) };
  } catch (error) {
    fail(`${label} returned invalid JSON: ${error.message}`);
  }
}

function validateReleaseManifest(manifest, version, platform) {
  const bundleName = `raven-${version}-${platform}`;
  if (manifest.schemaVersion !== 1 ||
      manifest.suiteVersion !== version ||
      manifest.sourceRepository !== ravenRepositoryUrl ||
      !/^[0-9a-f]{40}$/.test(manifest.sourceCommit || "") ||
      manifest.platform !== platform ||
      manifest.protocolCompatibility !== "MCP over stdio" ||
      manifest.archive !== `${bundleName}.tar.gz` ||
      !/^[0-9a-f]{64}$/.test(manifest.archiveSha256 || "") ||
      manifest.catalog !== "server-catalog.json" ||
      !/^[0-9a-f]{64}$/.test(manifest.catalogSha256 || "") ||
      manifest.smokeTests?.status !== "passed" ||
      !Number.isInteger(manifest.smokeTests?.startedServerCount) ||
      manifest.smokeTests.startedServerCount < 1) {
    fail(`Raven ${version} returned an unsupported ${platform} release manifest.`);
  }
}

function validateReleaseCatalog(releaseCatalog, manifest) {
  if (releaseCatalog.schemaVersion !== 1 ||
      releaseCatalog.suiteVersion !== manifest.suiteVersion ||
      releaseCatalog.nodeVersion !== manifest.nodeVersion ||
      releaseCatalog.protocolCompatibility !== manifest.protocolCompatibility ||
      !releaseCatalog.supportedPlatforms?.includes(manifest.platform) ||
      !Array.isArray(releaseCatalog.servers) ||
      releaseCatalog.servers.length !== manifest.smokeTests.startedServerCount) {
    fail(`Raven ${manifest.suiteVersion} returned an unsupported server catalog.`);
  }
}

async function resolveRavenRelease(version) {
  if (!["darwin-x64", "linux-x64", "win32-x64"].includes(ravenPlatform)) {
    fail(`Raven bundled releases do not support '${ravenPlatform}'. Use --delivery source.`);
  }
  const releaseUrl = version
    ? `${ravenApi}/releases/tags/v${version}`
    : `${ravenApi}/releases/latest`;
  const { value: release } = await fetchJson(releaseUrl, "Raven release metadata");
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(release.tag_name || "")) {
    fail("Raven release metadata does not identify a stable published SemVer release.");
  }
  const suiteVersion = release.tag_name.slice(1);
  if (version && suiteVersion !== version) {
    fail(`Raven release resolved to ${suiteVersion}, expected ${version}.`);
  }
  const bundleName = `raven-${suiteVersion}-${ravenPlatform}`;
  const asset = (name) => release.assets?.find((candidate) => candidate.name === name);
  const manifestAsset = asset(`${bundleName}.manifest.json`);
  const archiveAsset = asset(`${bundleName}.tar.gz`);
  if (!manifestAsset?.browser_download_url || !archiveAsset?.browser_download_url) {
    fail(`Raven ${suiteVersion} does not publish the required ${ravenPlatform} assets.`);
  }
  const { value: manifest } = await fetchJson(
    manifestAsset.browser_download_url,
    "Raven release manifest"
  );
  validateReleaseManifest(manifest, suiteVersion, ravenPlatform);
  if (archiveAsset.digest &&
      archiveAsset.digest !== `sha256:${manifest.archiveSha256}`) {
    fail("Raven release archive digest differs from the signed release manifest.");
  }
  const catalogUrl =
    `${ravenRawUrl}/${release.tag_name}/release/server-catalog.json`;
  const { bytes: catalogBytes, value: releaseCatalog } = await fetchJson(
    catalogUrl,
    "Raven release catalog"
  );
  if (createHash("sha256").update(catalogBytes).digest("hex") !== manifest.catalogSha256) {
    fail("Raven release catalog digest differs from the release manifest.");
  }
  validateReleaseCatalog(releaseCatalog, manifest);
  return {
    delivery: "bundled-release",
    suiteVersion,
    releaseTag: release.tag_name,
    platform: ravenPlatform,
    sourceCommit: manifest.sourceCommit,
    archive: manifest.archive,
    archiveSha256: manifest.archiveSha256,
    archiveUrl: archiveAsset.browser_download_url,
    catalogSha256: manifest.catalogSha256,
    provenanceVerification: manifest.provenanceVerification,
    runtimeNodeVersion: manifest.nodeVersion,
    releasedCatalog: releaseCatalog
  };
}

function validateExactVersion(version) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version || "")) {
    fail("--codebase-memory-version must be an exact semantic version.");
  }
}

function validateUpstreamConfig(runtimePath, servers) {
  const upstream = readJson(join(runtimePath, ".mcp.json"), "Raven .mcp.json");
  for (const server of servers) {
    const entry = upstream.mcpServers?.[server.id];
    if (entry?.command !== "node" ||
        !Array.isArray(entry.args) ||
        entry.args.length !== 1 ||
        entry.args[0].replaceAll("\\", "/").replace(/^\.\//, "") !== server.entrypoint) {
      fail(`Raven command for '${server.id}' differs from Crow's reviewed catalog.`);
    }
  }
}

function createFragment(
  runtimePath,
  servers,
  codebaseInstallPath,
  ravenDelivery,
  validatePaths = true
) {
  const codebaseEntrypoint = join(
    codebaseInstallPath,
    "node_modules",
    "codebase-memory-mcp",
    "bin.js"
  );
  if (validatePaths && !existsSync(codebaseEntrypoint)) {
    fail(`codebase-memory-mcp entrypoint is missing: ${codebaseEntrypoint}`);
  }
  const mcpServers = {
    "codebase-memory-mcp": {
      command: process.execPath,
      args: [codebaseEntrypoint]
    }
  };
  for (const server of servers) {
    if (ravenDelivery === "bundled-release") {
      const launcher = join(
        runtimePath,
        "bin",
        process.platform === "win32" ? `${server.launcher}.cmd` : server.launcher
      );
      if (validatePaths && !existsSync(launcher)) fail(`Raven launcher is missing: ${launcher}`);
      mcpServers[server.id] = { command: launcher, args: [] };
    } else {
      const entrypoint = join(runtimePath, ...server.entrypoint.split("/"));
      if (validatePaths && !existsSync(entrypoint)) fail(`Built entrypoint is missing: ${entrypoint}`);
      mcpServers[server.id] = { command: process.execPath, args: [entrypoint] };
    }
    if (process.platform === "win32") mcpServers[server.id].env = { PSModulePath: "" };
  }
  return { mcpServers };
}

function installedFragment(snapshot, validatePaths = true) {
  const fragment = createFragment(
    snapshot.raven?.runtimePath || null, snapshot.serverCatalog.servers,
    snapshot.codebaseMemory.installPath, snapshot.delivery, validatePaths
  );
  // Retained pre-1.0.1 snapshots remain valid rollback targets without rewriting their commands.
  if (process.platform === "win32") {
    for (const id of snapshot.selectedServers) {
      if (!Object.hasOwn(snapshot.managedFragment.mcpServers[id], "env")) delete fragment.mcpServers[id].env;
    }
  }
  return fragment;
}

function startupInvocation(command, args) {
  if (process.platform !== "win32" || !command.toLowerCase().endsWith(".cmd")) {
    return { command, args };
  }
  if (args.length > 0) {
    fail("Windows Raven launchers do not accept Crow-managed command arguments.");
  }
  const commandProcessor = process.env.ComSpec;
  if (!commandProcessor) fail("ComSpec is required to verify Windows Raven launchers.");
  return {
    command: commandProcessor,
    args: ["/d", "/s", "/c", "call", command]
  };
}

function isValidRavenPlan(plan) {
  if (plan.selectedServers.length === 0) {
    return plan.raven === null && plan.delivery === "codebase-memory-only";
  }
  if (!isRecord(plan.raven) || plan.raven.delivery !== plan.delivery) return false;
  if (plan.delivery === "pinned-source") {
    return /^[0-9a-f]{40}$/.test(plan.raven.revision || "");
  }
  if (plan.delivery !== "bundled-release") return false;
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(plan.raven.suiteVersion || "") &&
    plan.raven.releaseTag === `v${plan.raven.suiteVersion}` &&
    plan.raven.platform === ravenPlatform &&
    /^[0-9a-f]{40}$/.test(plan.raven.sourceCommit || "") &&
    plan.raven.archive ===
      `raven-${plan.raven.suiteVersion}-${plan.raven.platform}.tar.gz` &&
    plan.raven.archiveUrl ===
      `${ravenRepositoryUrl}/releases/download/${plan.raven.releaseTag}/${plan.raven.archive}` &&
    /^[0-9a-f]{64}$/.test(plan.raven.archiveSha256 || "") &&
    /^[0-9a-f]{64}$/.test(plan.raven.catalogSha256 || "");
}

function validatePlan(plan, planPath) {
  if (plan.schemaVersion !== 1 ||
      plan.action !== "setup" ||
      !["bundled-release", "pinned-source", "codebase-memory-only"].includes(plan.delivery) ||
      !Array.isArray(plan.selectedServers) ||
      !isServerCatalogSnapshot(plan.serverCatalog) ||
      !isRecord(plan.codebaseMemory) ||
      typeof plan.codebaseMemory.installPath !== "string" ||
      JSON.stringify(plan.serverCatalog.servers) !==
        JSON.stringify(plan.selectedServers) ||
      !isValidRavenPlan(plan)) {
    fail(`Setup plan is malformed: ${planPath}`);
  }
  validateExactVersion(plan.codebaseMemory?.version);
  const target = paths({ "state-dir": plan.stateDir });
  const generationPattern = /^[0-9a-f-]{36}$/;
  const codebaseName = basename(plan.codebaseMemory.installPath);
  const codebasePrefix = `${plan.codebaseMemory.version}-`;
  if (resolve(dirname(plan.codebaseMemory.installPath)) !== resolve(target.codebaseMemory) ||
      !codebaseName.startsWith(codebasePrefix) ||
      !generationPattern.test(codebaseName.slice(codebasePrefix.length))) {
    fail(`Setup plan contains an invalid managed codebase-memory-mcp path: ${planPath}`);
  }
  if (plan.raven) {
    const runtimeName = basename(plan.raven.runtimePath);
    const runtimePrefix = plan.delivery === "bundled-release"
      ? `${plan.raven.suiteVersion}-${plan.raven.platform}-`
      : `${plan.raven.revision}-`;
    if (resolve(dirname(plan.raven.runtimePath)) !== resolve(target.versions) ||
        !runtimeName.startsWith(runtimePrefix) ||
        !generationPattern.test(runtimeName.slice(runtimePrefix.length))) {
      fail(`Setup plan contains an invalid managed Raven runtime path: ${planPath}`);
    }
  }
  const createdAt = Date.parse(plan.createdAt || "");
  const age = Date.now() - createdAt;
  if (!Number.isFinite(createdAt) || age < 0 || age > planLifetimeMs) {
    fail("Setup plan timestamp is invalid or outside the 24-hour confirmation window; generate and review a new plan.");
  }
}

function planDigest(plan) {
  return createHash("sha256").update(JSON.stringify(plan)).digest("hex");
}

function catalogSnapshot(serverCatalog, servers) {
  const snapshot = {
    schemaVersion: serverCatalog.schemaVersion,
    protocolCompatibility: serverCatalog.protocolCompatibility,
    dependencySemantics: serverCatalog.dependencySemantics,
    servers
  };
  return {
    sha256: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex"),
    ...snapshot
  };
}

function codebaseNativeExecutable(installPath, platform = process.platform) {
  return join(
    installPath,
    "node_modules",
    "codebase-memory-mcp",
    "bin",
    platform === "win32" ? "codebase-memory-mcp.exe" : "codebase-memory-mcp"
  );
}

function isRealDirectory(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isRegularFile(path) {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

async function validateCodebaseInstall(installPath, version) {
  const nodeModulesDir = join(installPath, "node_modules");
  const packageDir = join(nodeModulesDir, "codebase-memory-mcp");
  const packagePath = join(packageDir, "package.json");
  const lockPath = join(installPath, "package-lock.json");
  const entrypoint = join(packageDir, "bin.js");
  const nativeExecutable = codebaseNativeExecutable(installPath);
  if (!isRealDirectory(nodeModulesDir) || !isRealDirectory(packageDir) ||
      !isRegularFile(packagePath) || !isRegularFile(lockPath) || !isRegularFile(entrypoint)) {
    fail(`codebase-memory-mcp ${version} installation is incomplete at ${installPath}.`);
  }
  if (!isRealDirectory(dirname(nativeExecutable)) || !isRegularFile(nativeExecutable)) {
    fail(
      `codebase-memory-mcp ${version} native executable is missing or not a regular file at ${nativeExecutable}. ` +
      "Re-establish a verified installation from the pinned package source via 'plan' and 'setup --confirm'."
    );
  }
  const packageMetadata = readJson(packagePath, "Installed codebase-memory-mcp package");
  const lock = readJson(lockPath, "codebase-memory-mcp package lock");
  const locked = lock.packages?.["node_modules/codebase-memory-mcp"];
  if (packageMetadata.name !== "codebase-memory-mcp" ||
      packageMetadata.version !== version ||
      locked?.version !== version ||
      !/^sha512-[A-Za-z0-9+/=]+$/.test(locked.integrity || "")) {
    fail(`codebase-memory-mcp ${version} installation failed package and integrity validation.`);
  }
  return {
    entrypoint,
    nativeExecutable,
    integrity: locked.integrity,
    entrypointSha256: await sha256File(entrypoint),
    nativeExecutableSha256: await sha256File(nativeExecutable)
  };
}

function codebaseInstallArgs(stagingPath, version) {
  return [
    "install",
    "--prefix", stagingPath,
    "--save-exact",
    "--omit=dev",
    "--no-audit",
    "--no-fund",
    ...(process.platform === "win32" ? ["--ignore-scripts"] : []),
    `codebase-memory-mcp@${version}`
  ];
}

function runCodebaseWindowsInstaller(stagingPath, runInstaller = spawnSync) {
  const packagePath = join(stagingPath, "node_modules", "codebase-memory-mcp");
  const installerPath = join(packagePath, "install.js");
  const originalBytes = readFileSync(installerPath);
  const original = originalBytes.toString("utf8");
  const timeoutDeclaration = original.match(/^const CANDIDATE_TIMEOUT_MS = (\d+(?:_\d+)*);(?=\r?$)/m);
  const upstreamTimeoutMs = Number(timeoutDeclaration?.[1]?.replaceAll("_", ""));
  if (!Number.isSafeInteger(upstreamTimeoutMs) || upstreamTimeoutMs <= 0) {
    fail("codebase-memory-mcp Windows installer has an unsupported candidate-timeout contract.");
  }
  const adjusted = upstreamTimeoutMs < codebaseWindowsMinimumCandidateTimeoutMs
    ? original.replace(timeoutDeclaration[0],
      `const CANDIDATE_TIMEOUT_MS = ${codebaseWindowsMinimumCandidateTimeoutMs};`)
    : original;
  if (adjusted !== original) writeFileSync(installerPath, adjusted, "utf8");
  let result;
  try {
    result = runInstaller(process.execPath, [installerPath], {
      cwd: packagePath,
      encoding: "utf8",
      stdio: "inherit",
      shell: false,
      timeout: 10 * 60 * 1000,
      windowsHide: true
    });
  } finally {
    if (adjusted !== original) writeFileSync(installerPath, originalBytes);
  }
  if (result.error?.code === "ETIMEDOUT") {
    fail("codebase-memory-mcp Windows installer exceeded the 10-minute setup timeout.");
  }
  if (result.error) fail(`Could not run codebase-memory-mcp installer: ${result.error.message}`);
  if (result.status !== 0) {
    fail(`codebase-memory-mcp installer exited with code ${result.status}.`);
  }
}

async function stageCodebaseMemory(installPath, version) {
  const stagingPath = `${installPath}.staging-${process.pid}`;
  if (existsSync(stagingPath)) rmSync(stagingPath, { recursive: true, force: true });
  mkdirSync(dirname(installPath), { recursive: true });
  mkdirSync(stagingPath);
  runNpm(codebaseInstallArgs(stagingPath, version));
  if (process.platform === "win32") runCodebaseWindowsInstaller(stagingPath);
  return { stagingPath, ...await validateCodebaseInstall(stagingPath, version) };
}

async function downloadFile(url, path, label) {
  let response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "bcgov-crow-raven-setup" },
      redirect: "follow",
      signal: AbortSignal.timeout(5 * 60 * 1000)
    });
  } catch (error) {
    fail(`Could not download ${label}: ${error.message}`);
  }
  if (!response.ok || !response.body) {
    fail(`${label} download returned HTTP ${response.status}.`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path, { mode: 0o600 }));
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function sha256Tree(root, excludeGit = false) {
  const hash = createHash("sha256");
  const visit = async (directory, relativeDirectory = "") => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory
        ? `${relativeDirectory}/${entry.name}`
        : entry.name;
      if (excludeGit && (relativePath === ".git" || relativePath.startsWith(".git/"))) {
        continue;
      }
      const path = join(directory, entry.name);
      const metadata = lstatSync(path);
      if (metadata.isSymbolicLink()) {
        hash.update(`L\0${relativePath}\0${readlinkSync(path)}\0`);
      } else if (metadata.isDirectory()) {
        hash.update(`D\0${relativePath}\0`);
        await visit(path, relativePath);
      } else if (metadata.isFile()) {
        hash.update(`F\0${relativePath}\0${metadata.mode & 0o777}\0${metadata.size}\0`);
        for await (const chunk of createReadStream(path)) hash.update(chunk);
        hash.update("\0");
      } else {
        fail(`Raven runtime contains unsupported filesystem entry '${relativePath}'.`);
      }
    }
  };
  await visit(root);
  return hash.digest("hex");
}

function releasedServers(selected, releasedCatalog) {
  const released = new Map(releasedCatalog.servers.map((server) => [server.id, server]));
  return selected.map((server) => {
    const contract = released.get(server.id);
    if (!contract ||
        contract.entrypoint !== server.entrypoint ||
        contract.packageVersion !== server.packageVersion ||
        contract.access !== server.access ||
        typeof contract.package !== "string" ||
        !/^raven-[a-z0-9-]+$/.test(contract.launcher || "")) {
      fail(`Raven release contract for '${server.id}' differs from Crow's reviewed catalog.`);
    }
    return { ...server, package: contract.package, launcher: contract.launcher };
  });
}

async function stageRavenBundle(raven) {
  const stagingRoot = `${raven.runtimePath}.staging-${process.pid}`;
  const extractionRoot = `${raven.runtimePath}.extract-${process.pid}`;
  const archivePath = `${raven.runtimePath}.download-${process.pid}.tar.gz`;
  for (const path of [stagingRoot, extractionRoot, archivePath]) {
    if (existsSync(path)) rmSync(path, { recursive: true, force: true });
  }
  mkdirSync(dirname(raven.runtimePath), { recursive: true });
  await downloadFile(raven.archiveUrl, archivePath, `Raven ${raven.suiteVersion} archive`);
  if (await sha256File(archivePath) !== raven.archiveSha256) {
    rmSync(archivePath, { force: true });
    fail("Downloaded Raven archive digest differs from the reviewed manifest.");
  }
  run("gh", ["attestation", "verify", archivePath, "--repo", ravenRepository], {
    capture: true,
    timeout: 2 * 60 * 1000
  });
  mkdirSync(extractionRoot);
  run("tar", ["-xzf", archivePath, "-C", extractionRoot], {
    capture: true,
    timeout: 2 * 60 * 1000
  });
  rmSync(archivePath, { force: true });
  const extracted = join(
    extractionRoot,
    `raven-${raven.suiteVersion}-${raven.platform}`
  );
  if (!existsSync(extracted)) {
    rmSync(extractionRoot, { recursive: true, force: true });
    fail("Raven archive does not contain its canonical bundle directory.");
  }
  try {
    renameSync(extracted, stagingRoot);
  } catch (error) {
    if (process.platform !== "win32" || error.code !== "EPERM") throw error;
    cpSync(extracted, stagingRoot, {
      recursive: true,
      errorOnExist: true,
      force: false,
      verbatimSymlinks: true
    });
    rmSync(extracted, { recursive: true, force: true });
  }
  rmSync(extractionRoot, { recursive: true, force: true });
  const metadata = readJson(join(stagingRoot, "bundle-metadata.json"), "Raven bundle metadata");
  const embeddedCatalogPath = join(stagingRoot, "server-catalog.json");
  if (metadata.schemaVersion !== 1 ||
      metadata.suiteVersion !== raven.suiteVersion ||
      metadata.sourceCommit !== raven.sourceCommit ||
      metadata.platform !== raven.platform ||
      metadata.smokeTests?.status !== "passed" ||
      await sha256File(embeddedCatalogPath) !== raven.catalogSha256) {
    rmSync(stagingRoot, { recursive: true, force: true });
    fail("Extracted Raven bundle metadata differs from the reviewed release.");
  }
  return stagingRoot;
}

function isProcessRunning(pid, options = {}) {
  const { platform = process.platform, procRoot = "/proc", kill = process.kill } = options;
  try {
    kill(pid, 0);
  } catch (error) {
    if (error.code === "ESRCH") return false;
    if (error.code === "EPERM") return true;
    throw error;
  }
  if (platform !== "linux" || pid === 0 || pid === -1) return true;

  // Linux still reports unreaped zombies as existing processes and group members.
  const processIds = pid > 0
    ? [String(pid)]
    : readdirSync(procRoot).filter((entry) => /^\d+$/.test(entry));
  for (const processId of processIds) {
    let stat;
    try {
      stat = readFileSync(join(procRoot, processId, "stat"), "utf8");
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ESRCH") continue;
      throw error;
    }
    const commandEnd = stat.lastIndexOf(")");
    const fields = stat.slice(commandEnd + 2).trim().split(/\s+/);
    if (commandEnd < 0 || fields.length < 3 || !/^\d+$/.test(fields[2])) {
      throw new Error(`Could not read Linux process state for PID ${processId}.`);
    }
    if ((pid > 0 || Number(fields[2]) === -pid) && !["Z", "X", "x"].includes(fields[0])) {
      return true;
    }
  }
  return false;
}

function taskkillTerminationError(result, rootPid, processIsRunning = isProcessRunning) {
  if (result.status === 0) return null;
  const output = [result.stderr, result.stdout].filter(Boolean).join("\n").trim();
  const detail = output || result.error?.message || `taskkill exited with ${result.status}`;
  const affectedPids = new Set([rootPid]);
  let reportedPid = false;
  for (const match of detail.matchAll(/\bPID\s+(\d+)\b/gi)) {
    affectedPids.add(Number(match[1]));
    reportedPid = true;
  }
  if (new RegExp(String.raw`\bThe process\s+["']?${rootPid}["']?\s+not found\b`, "i").test(detail)) {
    reportedPid = true;
  }
  if (!reportedPid) return detail;
  for (const pid of affectedPids) {
    if (processIsRunning(pid)) return detail;
  }
  return null;
}

function terminateProcessTree(child, force = false, options = {}) {
  const {
    platform = process.platform,
    kill = process.kill,
    spawnSyncImpl = spawnSync
  } = options;
  if (platform === "win32") {
    if (!Number.isInteger(child?.pid) || child.pid <= 0) return "child process ID is unavailable";
    const windowsRoot = process.env.SystemRoot || process.env.windir;
    if (!windowsRoot) return "the Windows system root is unavailable";
    const taskkill = join(windowsRoot, "System32", "taskkill.exe");
    const result = spawnSyncImpl(
      taskkill,
      ["/PID", String(child.pid), "/T", "/F"],
      { encoding: "utf8", stdio: "pipe", shell: false }
    );
    return taskkillTerminationError(result, child.pid);
  }
  const pid = child?.pid;
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) {
    return "child process ID is unavailable";
  }
  const signal = force ? "SIGKILL" : "SIGTERM";
  try {
    kill(-pid, signal);
    return null;
  } catch (error) {
    if (error.code !== "ESRCH") {
      return `the process group could not be signaled (${error.code || error.message})`;
    }
    if (child.exitCode === null && child.signalCode === null && typeof child.kill === "function") {
      if (child.kill(signal)) return null;
    }
    return null;
  }
}

async function verifyStartup(name, command, args, cwd, options = {}) {
  const {
    graceMs = startupGraceMs,
    stopMs = startupStopMs,
    forceTeardownWaitMs = 500,
    processGroupIsRunning = (pid) =>
      process.platform !== "win32" && isProcessRunning(-pid)
  } = options;
  const invocation = startupInvocation(command, args);
  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env: process.env,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    let output = "";
    let settled = false;
    let stopping = false;
    let childExited = false;
    let checkTeardown = null;
    let startupTimer = null;
    let teardownPollTimer = null;
    let forceStopTimer = null;
    let forceWaitTimer = null;
    let livenessError = null;

    const isTreeAlive = () => {
      if (!childExited) return true;
      if (!Number.isInteger(child.pid) || child.pid <= 1 || child.pid === process.pid) return false;
      try {
        const alive = processGroupIsRunning(child.pid);
        livenessError = null;
        return alive;
      } catch (error) {
        // Unknown membership remains live until a later probe or bounded cleanup settles it.
        livenessError = error;
        return true;
      }
    };

    const destroyStdio = () => {
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
    };

    const cleanupOnExit = () => {
      if (!settled && Number.isInteger(child.pid) && child.pid > 1) {
        return terminateProcessTree(child, true);
      }
      return null;
    };

    const removeSignalHandlers = () => {
      process.removeListener("SIGINT", cleanupOnSignal);
      process.removeListener("SIGTERM", cleanupOnSignal);
    };

    // Node's default signal termination skips "exit" listeners.
    const cleanupOnSignal = (signal) => {
      const stopError = cleanupOnExit();
      removeSignalHandlers();
      if (stopError) {
        console.error(`${name} process tree could not be stopped: ${stopError}`);
      }
      process.kill(process.pid, signal);
    };

    const finish = (error = null) => {
      if (settled) return;
      settled = true;
      if (startupTimer) clearTimeout(startupTimer);
      if (teardownPollTimer) clearInterval(teardownPollTimer);
      if (forceStopTimer) clearTimeout(forceStopTimer);
      if (forceWaitTimer) clearTimeout(forceWaitTimer);
      process.removeListener("exit", cleanupOnExit);
      removeSignalHandlers();
      destroyStdio();
      if (!childExited) child.unref();
      if (livenessError) {
        const detail = error ? ` Startup verification also reported: ${error.message}` : "";
        error = new Error(
          `${name} process group ${child.pid} liveness could not be verified (${livenessError.code || livenessError.message}). ` +
          `Ensure process-state inspection is permitted before retrying.${detail}`,
          { cause: livenessError }
        );
      }
      if (error) rejectPromise(error);
      else resolvePromise();
    };

    const beginTeardown = ({ expected, failureError }) => {
      if (stopping || settled) return;
      stopping = true;
      if (startupTimer) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }

      let activeError = failureError;
      checkTeardown = () => {
        if (!isTreeAlive()) finish(activeError);
      };

      const stopError = terminateProcessTree(child, false);
      if (stopError) {
        const forceStopError = terminateProcessTree(child, true);
        const detail = forceStopError ? ` (force-kill: ${forceStopError})` : "";
        finish(new Error(`${name} process tree could not be stopped: ${stopError}${detail}`));
        return;
      }

      if (!isTreeAlive()) {
        finish(activeError);
        return;
      }

      teardownPollTimer = setInterval(() => {
        checkTeardown();
      }, 20);

      forceStopTimer = setTimeout(() => {
        if (teardownPollTimer) {
          clearInterval(teardownPollTimer);
          teardownPollTimer = null;
        }
        const forceStopError = terminateProcessTree(child, true);
        if (expected) {
          const detail = forceStopError ? " " + forceStopError : "";
          activeError = new Error(
            `${name} did not stop within ${stopMs}ms; process ID ${child.pid}.${detail}`
          );
        } else {
          activeError = failureError;
        }

        if (!isTreeAlive()) {
          finish(activeError);
          return;
        }

        teardownPollTimer = setInterval(() => {
          checkTeardown();
        }, 10);

        forceWaitTimer = setTimeout(() => {
          const treeAlive = isTreeAlive();
          if (!expected && treeAlive && !livenessError) {
            activeError = new Error(
              `${activeError.message} (descendant process group ${child.pid} did not terminate after SIGKILL)`
            );
          }
          finish(activeError);
        }, forceTeardownWaitMs);
      }, stopMs);
    };

    process.once("exit", cleanupOnExit);
    process.once("SIGINT", cleanupOnSignal);
    process.once("SIGTERM", cleanupOnSignal);

    const capture = (chunk) => {
      if (output.length < 4000) output += chunk.toString();
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);

    child.once("error", (error) => {
      childExited = true;
      const startError = new Error(`${name} could not start: ${error.message}`);
      if (isTreeAlive()) {
        beginTeardown({ expected: false, failureError: startError });
      } else {
        finish(startError);
      }
    });

    child.once("exit", (code, signal) => {
      childExited = true;
      if (stopping) {
        checkTeardown?.();
        return;
      }
      const exitError = new Error(
        `${name} exited during startup with code ${code ?? "none"} and signal ${signal ?? "none"}: ${output.trim()}`
      );
      if (isTreeAlive()) {
        beginTeardown({ expected: false, failureError: exitError });
      } else {
        finish(exitError);
      }
    });

    startupTimer = setTimeout(() => {
      beginTeardown({ expected: true, failureError: null });
    }, graceMs);
  });
}

function assertNativeExecutableRecorded(codebaseMemory, action = "verified") {
  if (!/^[0-9a-f]{64}$/.test(codebaseMemory?.nativeExecutableSha256 || "")) {
    fail(
      `Installed codebase-memory-mcp state at ${codebaseMemory?.installPath || "unknown"} lacks recorded native executable integrity (pre-1.0.2 snapshot) and cannot be ${action}. ` +
      "Re-establish a verified installation from the pinned package source via 'plan' and 'setup --confirm'."
    );
  }
}

async function validateInstalledSnapshot(snapshot) {
  assertNativeExecutableRecorded(snapshot.codebaseMemory, "verified");
  const codebase = await validateCodebaseInstall(
    snapshot.codebaseMemory.installPath,
    snapshot.codebaseMemory.version
  );
  if (codebase.integrity !== snapshot.codebaseMemory.integrity ||
      codebase.entrypointSha256 !== snapshot.codebaseMemory.entrypointSha256) {
    fail("Installed codebase-memory-mcp integrity differs from Crow's recorded state.");
  }
  if (codebase.nativeExecutableSha256 !== snapshot.codebaseMemory.nativeExecutableSha256) {
    fail(
      "Installed codebase-memory-mcp native executable integrity differs from Crow's recorded state. " +
      "Re-establish a verified installation from the pinned package source via 'plan' and 'setup --confirm'."
    );
  }
  const servers = snapshot.serverCatalog.servers;
  if (snapshot.raven) {
    const runtimeTreeSha256 = await sha256Tree(
      snapshot.raven.runtimePath,
      snapshot.raven.delivery === "pinned-source"
    );
    if (runtimeTreeSha256 !== snapshot.raven.runtimeTreeSha256) {
      fail("Installed Raven runtime files differ from Crow's recorded verified tree.");
    }
  }
  if (snapshot.raven?.delivery === "bundled-release") {
    const metadata = readJson(
      join(snapshot.raven.runtimePath, "bundle-metadata.json"),
      "Installed Raven bundle metadata"
    );
    if (metadata.schemaVersion !== 1 ||
        metadata.suiteVersion !== snapshot.raven.suiteVersion ||
        metadata.sourceCommit !== snapshot.raven.sourceCommit ||
        metadata.platform !== snapshot.raven.platform ||
        metadata.smokeTests?.status !== "passed" ||
        await sha256File(join(snapshot.raven.runtimePath, "server-catalog.json")) !==
          snapshot.raven.catalogSha256) {
      fail("Installed Raven bundle integrity differs from Crow's recorded state.");
    }
  } else if (snapshot.raven) {
    const revision = run(
      "git",
      ["rev-parse", "HEAD"],
      { cwd: snapshot.raven.runtimePath, capture: true }
    ).toLowerCase();
    if (revision !== snapshot.raven.revision) {
      fail("Installed Raven source revision differs from Crow's recorded state.");
    }
    validateUpstreamConfig(snapshot.raven.runtimePath, servers);
  }
  const fragment = installedFragment(snapshot);
  if (JSON.stringify(fragment) !== JSON.stringify(snapshot.managedFragment)) {
    fail("Crow's managed fragment differs from its recorded installed paths.");
  }
}

async function verifyPreparedInstallation(fragment, startup = verifyStartup) {
  const codebase = fragment.mcpServers["codebase-memory-mcp"];
  await startup("codebase-memory-mcp", codebase.command, codebase.args);
}

function printHelp() {
  console.log(`Crow Raven setup

Commands:
  list [--group <id>]
  status [--state-dir <path>]
  preflight [--delivery release|source|none] [--sonar]
  plan (--servers <id,...> | --no-raven)
       [--delivery release|source] [--raven-version X.Y.Z]
       [--raven-ref main|vX.Y.Z|sha]
       [--codebase-memory-version X.Y.Z] [--state-dir <path>]
  setup --plan <path> --plan-sha256 <digest> --confirm
  credentials [--servers <installed-id,...>] [--fields <KEY,...>] [--state-dir <path>] --confirm
  verify [--servers <installed-id,...>] [--retry] [--state-dir <path>] --confirm
  client-proof --servers <checked-id,...> --client copilot|portable [--config <path>]
       [--state-dir <path>] --confirm
  config preview --client copilot|portable [--config <path>] [--state-dir <path>]
                 [--remote <id,...> [--region <code>] [--include-managed]]
  config apply --client copilot|portable [--config <path>]
               [--state-dir <path>] [--remote <id,...> [--region <code>] [--include-managed]]
               --approval-sha256 <digest> --confirm
  check [--state-dir <path>] [--force]
  rollback [--state-dir <path>] --confirm
  update-check [--state-dir <path>] [--setup-state-dir <path>] [--force]
  update-hook [status|install|replace|decline|remove] [--state-dir <path>]
              [--setup-state-dir <path>] [--hook-dir <path>]
              [--hook-sha256 <status digest>] [--confirm]
  update-hook-event --state-dir <path> [--setup-state-dir <path>]

Plan resolves every mutable version and writes a reviewable pending-plan.json.
Raven uses verified bundled releases by default. Source builds require the
explicit --delivery source fallback. Config preview/apply merges only the
reviewed client configuration: VS Code and Copilot use the same user-level
mcp-config.json, never profile mcp.json or settings.json. Setup does not
collect credentials. After installation, credentials opens a user-controlled
terminal for the selected servers; verify reports per-server readiness without
reinstalling. --retry rechecks only failed or stale results. A compatible
Raven credential-flow helper is required; no secrets pass through Crow.
Windows/macOS use Raven's encrypted stores. Linux uses environment variables
from an approved launcher or secret manager; skip credentials and run verify.
Legacy .env files are never used automatically. Import through Raven's existing
platform script only after separate approval in the user's terminal; Crow
does not import, read, or delete the file.
Remote servers (hosted HTTP/OAuth endpoints such as sysdig-secure-mcp) need no
install or setup state: --remote merges only their reviewed catalog entries.
Add --include-managed to also merge the existing Crow-managed local servers;
this requires setup state. The client handles sign-in on first use.
Sysdig requires --region <code> from the reviewed catalog (list shows codes);
the same server ID is configured with the selected region's allowlisted URL.
The optional Copilot update hook checks at most once
per day during agent use and never installs updates.`);
}

function listCommand(args) {
  const serverCatalog = catalog();
  const servers = args.group
    ? serverCatalog.servers.filter((server) => server.group === args.group)
    : serverCatalog.servers;
  const remote = (serverCatalog.remoteServers ?? [])
    .filter((server) => !args.group || server.group === args.group);
  if (servers.length + remote.length === 0) fail(`No Raven servers found for group '${args.group}'.`);
  for (const server of servers) {
    console.log(`${server.id}\t${server.group}\t${server.description}`);
  }
  for (const server of remote) {
    const regions = server.regions ? `\tregions: ${Object.keys(server.regions).join(", ")}` : "";
    console.log(`${server.id}\t${server.group}\t${server.description}\tremote${regions}`);
  }
}

function statusCommand(args) {
  const target = paths(args);
  reconcilePromotion(target);
  if (!existsSync(target.state)) {
    console.log(JSON.stringify({ configured: false, stateDir: target.stateDir }, null, 2));
    return;
  }

  const state = readState(target);
  const progress = readProgress(target.stateDir, state);
  console.log(JSON.stringify({
    configured: true, installed: true, ...state, stateDir: target.stateDir,
    ...(state.codebaseMemory.nativeExecutableSha256 ? {} : { integrityMigrationRequired: true }),
    onboarding: progress, clientVerifiedServers: clientVerifiedServers(progress, state, clientConfigPath(args))
  }, null, 2));
}

async function editInstalledCredentials(args, { state, target, ids, invocation, descriptor, progress, terminalGuard,
  platform = process.platform }, edit = editInTerminal) {
    requireCredentialStore(platform);
    const fields = credentialRepairFields(ids, progress, descriptor, args.fields?.split(","));
    const groups = new Set(ids.map((id) => descriptor.servers[id]));
    if (fields?.some((key) => ![...groups].some((id) =>
      descriptor.groups[id].some((field) => field.key === key)))) {
      fail("Credential repair fields must belong to the selected installed servers.");
    }
    const affected = fields ? new Set([...groups].filter((id) =>
      descriptor.groups[id].some((field) => fields.includes(field.key)))) : groups;
    invalidateCredentials(progress, state, descriptor, affected, true);
    saveProgress(target.stateDir, progress);
    const changed = await edit({ invocation, servers: ids, fields, stateDir: target.stateDir, terminalGuard });
    if (changed.some((group) => !groups.has(group))) {
      fail("Raven returned an unknown changed credential group.");
    }
    invalidateCredentials(progress, state, descriptor, new Set(changed));
    saveProgress(target.stateDir, progress);
    console.log(JSON.stringify({ saved: true, servers: ids, next: "verify --retry --confirm", clientVisibility: "unverified" }));
}

function verifyInstalledServers(args, { state, target, ids, invocation, descriptor, progress }, run = spawnSync) {
  if (!args.retry) {
    for (const id of ids) {
      delete progress.results[id];
      for (const client of Object.values(progress.clients)) {
        if (client.proofs) delete client.proofs[id];
      }
    }
    saveProgress(target.stateDir, progress);
  }
  const checked = invokeHelper(invocation, "check", ids, run);
  if (!Array.isArray(checked.errors) || !Array.isArray(checked.environmentKeys)) {
    fail("Raven returned an invalid credential check.");
  }
  // Key names only: values and provider responses never belong in Crow state/output.
  const knownKeys = new Set(Object.values(descriptor.groups).flatMap((fields) => fields.map((field) => field.key)));
  if (checked.environmentKeys.some((key) => !knownKeys.has(key)) ||
      checked.errors.some((entry) => !knownKeys.has(entry.key) ||
        !["needs-credentials", "invalid-url", "invalid-value"].includes(entry.code))) fail("Raven returned unknown credential-check fields.");
  const invalid = new Set();
  for (const id of ids) {
    const keys = new Set(descriptor.groups[descriptor.servers[id]].map((field) => field.key));
    const error = checked.errors.find((entry) => keys.has(entry.key));
    if (error) {
      acceptVerification(progress, [id], { results: { [id]: { status: error.code, protocol: false } } });
      invalid.add(id);
    }
  }
  saveProgress(target.stateDir, progress);
  const pending = retryServers(state, progress, args.servers, args.retry).filter((id) => !invalid.has(id));
  for (const id of pending) {
    acceptVerification(progress, [id], invokeHelper(invocation, "verify", [id], run));
    saveProgress(target.stateDir, progress);
  }
  saveProgress(target.stateDir, progress);
  const now = Date.now();
  const clientProofs = clientVerifiedServers(progress, state, clientConfigPath(args), now);
  const configurationReady = state.selectedServers.every((id) =>
    verificationIsFresh(progress.results[id], now) || clientProofs.includes(id));
  const complete = configurationReady && Object.keys(state.managedFragment.mcpServers)
    .every((id) => clientProofs.includes(id));
  return { results: progress.results, ready: complete, configurationReady,
    environmentOverrides: checked.environmentKeys, clientVerifiedServers: clientProofs, installationRetained: true };
}

async function onboardingCommand(args) {
  if (!args.confirm) fail("Credential entry and verification require --confirm after their separate approval.");
  if (args._[0] === "credentials") requireCredentialStore();
  const target = paths(args);
  return withStateLock(target.stateDir, async (terminalGuard) => {
    const state = readState(target);
    await validateInstalledSnapshot(state);
    const ids = selectedInstalledServers(state, args.servers);
    const invocation = helperInvocation(state);
    const descriptor = helperCapabilities(invocation, ids);
    const progress = readProgress(target.stateDir, state);
    const context = { state, target, ids, invocation, descriptor, progress, terminalGuard };
    if (args._[0] === "credentials") {
      await editInstalledCredentials(args, context);
      return;
    }
    const result = verifyInstalledServers(args, context);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ready) process.exitCode = 2;
  });
}

function clientConfigPath(args) {
  return resolve(args.config || join(process.env.COPILOT_HOME || join(homedir(), ".copilot"), "mcp-config.json"));
}

async function clientProofCommand(args) {
  if (!args.confirm) fail("Record client proof only after an actual approved authenticated tool operation, using --confirm.");
  const target = paths(args);
  return withStateLock(target.stateDir, async () => {
    const state = readState(target);
    await validateInstalledSnapshot(state);
    const ids = args.servers?.split(",") ?? [];
    const progress = readProgress(target.stateDir, state);
    const preview = previewClientConfig({ ...args, managedEntries: state.managedFragment.mcpServers,
      previousEntries: progress.clients[clientConfigPath(args)]?.entries });
    if (preview.added.length || preview.replaced.length) fail("Apply the current managed entries to this client before recording proof.");
    const client = progress.clients[preview.configPath];
    if (client?.client !== undefined && client.client !== preview.client) {
      fail("Apply the current managed entries with the selected client kind before recording proof.");
    }
    if (client && client.client !== preview.client) {
      client.client = preview.client;
      client.proofs = {};
    }
    recordClientProof(progress, state, preview.configPath, ids);
    saveProgress(target.stateDir, progress);
    console.log(JSON.stringify({ recorded: ids, configPath: preview.configPath,
      clientVerifiedServers: clientVerifiedServers(progress, state, preview.configPath) }));
  });
}

async function configCommand(args) {
  const action = args._[1];
  if (!["preview", "apply"].includes(action)) fail("Use config preview or config apply.");
  const target = paths(args);
  const remote = selectedRemoteServers(args, catalog());
  if (args["include-managed"] && remote.length === 0) {
    fail("--include-managed requires --remote <id,...>.");
  }
  const includeManaged = remote.length === 0 || args["include-managed"];
  const remoteEntries = Object.fromEntries(
    remote.map((server) => [server.id, { type: server.transport, url: server.url }])
  );
  if (includeManaged && !existsSync(target.state)) fail("Crow Raven setup is not configured.");
  const configure = async () => {
    const state = includeManaged ? readState(target) : null;
    if (state) await validateInstalledSnapshot(state);
    const progress = state ? readProgress(target.stateDir, state) : null;
    const configPath = clientConfigPath(args);
    const options = {
      ...args,
      managedEntries: { ...state?.managedFragment.mcpServers, ...remoteEntries },
      previousEntries: progress?.clients[configPath]?.entries ?? state?.previous?.managedFragment.mcpServers
    };
    const result = action === "preview"
      ? previewClientConfig(options)
      : applyClientConfig(options);
    if (action === "apply" && progress) {
      progress.clients[result.configPath] = {
        client: result.client,
        installationKey: installationKey(state),
        entries: { ...progress.clients[result.configPath]?.entries, ...state.managedFragment.mcpServers },
        proofs: progress.clients[result.configPath]?.client === result.client &&
          progress.clients[result.configPath]?.installationKey === installationKey(state)
          ? progress.clients[result.configPath].proofs ?? {} : {}
      };
      saveProgress(target.stateDir, progress);
    }
    const { bytes, content, ...output } = result;
    console.log(JSON.stringify(output, null, 2));
  };
  return includeManaged ? withStateLock(target.stateDir, configure) : configure();
}

function planAssurance(raven) {
  if (!raven) return "registry-package";
  return raven.delivery === "bundled-release"
    ? "publisher-attestation-required-at-setup"
    : "transitional-source-build";
}

function ravenPlanEffects(raven) {
  if (!raven) return [];
  if (raven.delivery === "bundled-release") {
    return [
      "download the platform-specific Raven release archive",
      "verify its SHA-256 digest and GitHub build attestation before extraction",
      "validate embedded release metadata and the server catalog"
    ];
  }
  return [
    "clone and build the immutable Raven revision in a new staging directory",
    "publish the Raven runtime only after all startup checks pass"
  ];
}

function ravenPlanCommands(raven, npmCi, npmBuild) {
  if (!raven) return [];
  if (raven.delivery === "bundled-release") {
    return [
      { command: "download", args: [raven.archiveUrl, raven.archive] },
      { command: "sha256", args: [raven.archiveSha256] },
      { command: "gh", args: ["attestation", "verify", raven.archive, "--repo", ravenRepository] },
      { command: "tar", args: ["-xzf", raven.archive] }
    ];
  }
  const stagingPath = `${raven.runtimePath}.staging-<pid>`;
  return [
    { command: "git", args: ["clone", "--no-checkout", "--filter=blob:none", ravenUrl, stagingPath] },
    { command: "git", args: ["checkout", "--detach", raven.revision], cwd: stagingPath },
    { ...npmCi, cwd: stagingPath },
    { ...npmBuild, cwd: stagingPath }
  ];
}

async function planCommand(args) {
  const serverCatalog = catalog();
  let servers = selectedServers(args, serverCatalog);
  const includesRaven = servers.length > 0;
  const requestedDelivery = args.delivery || "release";
  if (!["release", "source"].includes(requestedDelivery)) {
    fail("--delivery must be 'release' or 'source'.");
  }
  if (!includesRaven && (args["raven-ref"] || args["raven-version"] || args.delivery)) {
    fail("Raven delivery, ref, and version options cannot be combined with --no-raven.");
  }
  if (includesRaven && requestedDelivery === "release" && args["raven-ref"]) {
    fail("--raven-ref requires --delivery source.");
  }
  if (includesRaven && requestedDelivery === "source" && args["raven-version"]) {
    fail("--raven-version cannot be combined with --delivery source.");
  }
  assertPrerequisites({
    requiresGit: includesRaven && requestedDelivery === "source",
    requiresSourceNode: includesRaven && requestedDelivery === "source",
    requiresReleaseTools: includesRaven && requestedDelivery === "release"
  });
  let raven = null;
  if (includesRaven && requestedDelivery === "release") {
    const release = await resolveRavenRelease(args["raven-version"]);
    servers = releasedServers(servers, release.releasedCatalog);
    const generationId = randomUUID();
    raven = {
      ...release,
      runtimePath: join(
        paths(args).versions,
        `${release.suiteVersion}-${release.platform}-${generationId}`
      )
    };
    delete raven.releasedCatalog;
  } else if (includesRaven) {
    const ref = args["raven-ref"] || "main";
    const revision = resolveRavenRevision(ref);
    raven = {
      delivery: "pinned-source",
      source: ravenUrl,
      ref,
      revision,
      freshnessTrack: ref === "main"
        ? { type: "branch", value: "main" }
        : { type: "pinned", value: ref },
      runtimePath: join(paths(args).versions, `${revision}-${randomUUID()}`)
    };
  }
  const codebaseVersion = args["codebase-memory-version"] || await latestCodebaseVersion();
  validateExactVersion(codebaseVersion);
  const target = paths(args);
  reconcilePromotion(target);
  const priorState = existsSync(target.state) ? readState(target) : null;
  const generationId = randomUUID();
  const codebaseInstallPath = join(
    target.codebaseMemory,
    `${codebaseVersion}-${generationId}`
  );
  const npmCi = npmInvocation(["ci"]);
  const npmBuild = npmInvocation(["run", "build"]);
  const plannedCodebaseStagingPath = `${codebaseInstallPath}.staging-<pid>`;
  const npmInstallCodebase = npmInvocation(
    codebaseInstallArgs(plannedCodebaseStagingPath, codebaseVersion)
  );
  const codebaseCommands = [{ ...npmInstallCodebase }];
  if (process.platform === "win32") {
    codebaseCommands.push({
      command: process.execPath,
      args: [
        join(
          plannedCodebaseStagingPath,
          "node_modules",
          "codebase-memory-mcp",
          "install.js"
        )
      ],
      note: `Run the integrity-verified upstream installer with at least a ${codebaseWindowsMinimumCandidateTimeoutMs}ms candidate timeout, preserving longer upstream values, and a 10-minute overall timeout.`
    });
  }
  const plan = {
    schemaVersion: 1,
    action: "setup",
    createdAt: new Date().toISOString(),
    delivery: raven?.delivery || "codebase-memory-only",
    assurance: planAssurance(raven),
    stateDir: target.stateDir,
    raven,
    codebaseMemory: {
      source: npmRegistryUrl,
      version: codebaseVersion,
      installPath: codebaseInstallPath
    },
    selectedServers: servers,
    serverCatalog: catalogSnapshot(serverCatalog, servers),
    rollbackTarget: priorState ? {
      raven: priorState.raven,
      codebaseMemory: priorState.codebaseMemory,
      selectedServers: priorState.selectedServers,
      serverCatalog: priorState.serverCatalog
    } : null,
    effects: [
      ...ravenPlanEffects(raven),
      "install the exact codebase-memory-mcp package in an isolated user-local directory",
      "startup-smoke-test codebase-memory-mcp and every selected Raven server",
      "replace only Crow's state.json and mcp-fragment.json after verification"
    ],
    commands: [
      ...ravenPlanCommands(raven, npmCi, npmBuild),
      ...codebaseCommands
    ]
  };
  writeJsonAtomic(target.plan, plan);
  console.log(JSON.stringify({ planPath: target.plan, planSha256: planDigest(plan), ...plan }, null, 2));
}

function validatePlannedServers(plan) {
  const serverCatalog = catalog();
  const servers = selectedServers(
    plan.selectedServers.length > 0
      ? { servers: plan.selectedServers.map((server) => server.id).join(",") }
      : { "no-raven": true },
    serverCatalog
  );
  for (const server of servers) {
    const planned = plan.selectedServers.find((candidate) => candidate.id === server.id);
    const reviewedFields = Object.fromEntries(
      Object.entries(planned || {}).filter(([key]) => !["package", "launcher"].includes(key))
    );
    if (JSON.stringify(reviewedFields) !== JSON.stringify(server)) {
      fail(`Planned metadata for '${server.id}' differs from Crow's reviewed catalog.`);
    }
    if (plan.delivery === "bundled-release" &&
        (typeof planned.package !== "string" || typeof planned.launcher !== "string")) {
      fail(`Released metadata for '${server.id}' is incomplete.`);
    }
  }
  return plan.selectedServers;
}

function ensureGenerationAvailable(plan, priorState) {
  const protectedRuntimePaths = [
    priorState?.raven?.runtimePath,
    priorState?.previous?.raven?.runtimePath
  ].filter(Boolean);
  const protectedCodebasePaths = [
    priorState?.codebaseMemory?.installPath,
    priorState?.previous?.codebaseMemory?.installPath
  ].filter(Boolean);
  if ((plan.raven?.runtimePath &&
       protectedRuntimePaths.includes(plan.raven.runtimePath)) ||
      protectedCodebasePaths.includes(plan.codebaseMemory.installPath)) {
    fail("This setup plan is already active or retained as a rollback target.");
  }
}

function credentialSetupResult(state, priorState, platform = process.platform) {
  const storage = credentialStorage(platform);
  const addedServers = state.selectedServers.filter((id) =>
    !priorState?.selectedServers.includes(id));
  const next = !state.selectedServers.length ? "config preview"
    : storage === "environment" || !addedServers.length ? "verify --confirm"
    : addedServers.length < state.selectedServers.length
      ? `credentials --servers ${addedServers.join(",")} --confirm` : "credentials --confirm";
  if (addedServers.length === 0) return { addedServers, credentialSetup: null, next };
  let credentialScriptName = null;
  if (platform === "win32") credentialScriptName = "setup-credentials.ps1";
  if (platform === "darwin") credentialScriptName = "setup-credentials-mac.mjs";
  const candidate = credentialScriptName && state.raven?.runtimePath
    ? join(state.raven.runtimePath, "scripts", credentialScriptName) : null;
  const script = candidate && existsSync(candidate) ? candidate : null;
  return {
    addedServers,
    next,
    credentialSetup: {
      storage,
      script,
      documentation: `${ravenRepositoryUrl}#2-configure-authentication`
    }
  };
}

async function stageRavenRuntime(plan, target, servers, runtimeStagingPath) {
  if (!runtimeStagingPath) return;
  mkdirSync(target.versions, { recursive: true });
  if (plan.delivery === "bundled-release") {
    await stageRavenBundle(plan.raven);
    return;
  }
  run("git", ["clone", "--no-checkout", "--filter=blob:none", ravenUrl, runtimeStagingPath]);
  run("git", ["checkout", "--detach", plan.raven.revision], { cwd: runtimeStagingPath });
  runNpm(["ci"], { cwd: runtimeStagingPath });
  runNpm(["run", "build"], { cwd: runtimeStagingPath });
  const actualRevision = run(
    "git",
    ["rev-parse", "HEAD"],
    { cwd: runtimeStagingPath, capture: true }
  ).toLowerCase();
  if (actualRevision !== plan.raven.revision) {
    fail(`Raven checkout resolved to ${actualRevision}, expected ${plan.raven.revision}.`);
  }
  validateUpstreamConfig(runtimeStagingPath, servers);
}

async function setupCommand(args) {
  if (!args.confirm) fail("Setup requires --confirm after the user reviews the resolved plan.");
  if (!args.plan) fail("Setup requires --plan <path> from the plan command.");
  if (!/^[0-9a-f]{64}$/i.test(args["plan-sha256"] || "")) {
    fail("Setup requires --plan-sha256 <digest> from the reviewed plan output.");
  }
  const planPath = resolve(args.plan);
  const plan = readJson(planPath, "Crow Raven setup plan");
  validatePlan(plan, planPath);
  assertPrerequisites({
    requiresGit: plan.delivery === "pinned-source",
    requiresReleaseTools: plan.delivery === "bundled-release",
    requiresSourceNode: plan.delivery === "pinned-source"
  });
  if (planDigest(plan) !== args["plan-sha256"].toLowerCase()) {
    fail("Setup plan content changed after review; generate and review a new plan.");
  }
  const target = paths({ "state-dir": plan.stateDir });
  if (resolve(target.plan) !== planPath) {
    fail(`Plan must be the managed pending plan at ${target.plan}.`);
  }
  return withStateLock(target.stateDir, async () => {
    reconcilePromotion(target);
    const servers = validatePlannedServers(plan);
    const codebaseVersion = plan.codebaseMemory.version;
    const priorState = existsSync(target.state) ? readState(target) : null;
    ensureGenerationAvailable(plan, priorState);

    const runtimePath = plan.raven?.runtimePath || null;
    const runtimeStagingPath = runtimePath ? `${runtimePath}.staging-${process.pid}` : null;
    const codebaseInstallPath = plan.codebaseMemory.installPath;
    if (runtimePath && existsSync(runtimePath)) {
      rmSync(runtimePath, { recursive: true, force: true });
    }
    if (runtimeStagingPath && existsSync(runtimeStagingPath)) {
      rmSync(runtimeStagingPath, { recursive: true, force: true });
    }
    if (existsSync(codebaseInstallPath)) {
      rmSync(codebaseInstallPath, { recursive: true, force: true });
    }

    const codebaseStagingPath = `${codebaseInstallPath}.staging-${process.pid}`;
    const temporaryPaths = runtimePath ? [
      `${runtimePath}.extract-${process.pid}`,
      `${runtimePath}.download-${process.pid}.tar.gz`
    ] : [];
    writeJsonAtomic(target.promotion, {
      schemaVersion: 1,
      codebaseMemory: {
        stagingPath: codebaseStagingPath,
        installPath: codebaseInstallPath
      },
      raven: runtimePath ? {
        stagingPath: runtimeStagingPath,
        runtimePath
      } : null,
      temporaryPaths
    });
    let cleanupArmed = true;
    const cleanupUnpromotedGeneration = () => {
      if (cleanupArmed && existsSync(target.promotion)) reconcilePromotion(target);
    };
    process.prependOnceListener("exit", cleanupUnpromotedGeneration);

    try {
      await stageRavenRuntime(plan, target, servers, runtimeStagingPath);

      const codebaseInstall = await stageCodebaseMemory(codebaseInstallPath, codebaseVersion);
      if (codebaseInstall.stagingPath !== codebaseStagingPath) {
        fail("codebase-memory-mcp staging path differs from the promotion journal.");
      }
      const stagingFragment = createFragment(
        runtimeStagingPath,
        servers,
        codebaseInstall.stagingPath,
        plan.delivery
      );
      try {
        await verifyPreparedInstallation(stagingFragment);
      } catch (error) {
        fail(error.message);
      }
      const verifiedCodebase = await validateCodebaseInstall(
        codebaseInstall.stagingPath,
        codebaseVersion
      );
      if (verifiedCodebase.integrity !== codebaseInstall.integrity ||
          verifiedCodebase.entrypointSha256 !== codebaseInstall.entrypointSha256 ||
          verifiedCodebase.nativeExecutableSha256 !== codebaseInstall.nativeExecutableSha256) {
        fail("Staged codebase-memory-mcp integrity changed during startup verification.");
      }
      const runtimeTreeSha256 = runtimeStagingPath
        ? await sha256Tree(runtimeStagingPath, plan.delivery === "pinned-source")
        : null;

      const fragment = createFragment(
        runtimePath,
        servers,
        codebaseInstallPath,
        plan.delivery,
        false
      );
      const now = new Date().toISOString();
      const state = {
        schemaVersion: 1,
        delivery: plan.delivery,
        raven: plan.raven ? { ...plan.raven, runtimePath, runtimeTreeSha256 } : null,
        codebaseMemory: {
          version: codebaseVersion,
          installPath: codebaseInstallPath,
          integrity: codebaseInstall.integrity,
          entrypointSha256: codebaseInstall.entrypointSha256,
          nativeExecutableSha256: codebaseInstall.nativeExecutableSha256
        },
        selectedServers: servers.map((server) => server.id),
        serverCatalog: plan.serverCatalog,
        managedFragment: fragment,
        configuredAt: now,
        lastCheckedAt: now,
        previous: priorState ? {
          delivery: priorState.delivery,
          raven: priorState.raven,
          codebaseMemory: priorState.codebaseMemory,
          selectedServers: priorState.selectedServers,
          serverCatalog: priorState.serverCatalog,
          managedFragment: priorState.managedFragment
        } : null
      };
      try {
        renameSync(codebaseInstall.stagingPath, codebaseInstallPath);
        if (runtimeStagingPath) renameSync(runtimeStagingPath, runtimePath);
        writeJsonAtomic(target.state, state, { throwOnError: true });
        writeJsonAtomic(target.fragment, fragment, { throwOnError: true });
        rmSync(target.promotion, { force: true });
        cleanupArmed = false;
      } catch (error) {
        reconcilePromotion(target);
        fail(`Could not promote the verified setup: ${error.message}`);
      }
      console.log(JSON.stringify({
        statePath: target.state, fragmentPath: target.fragment, ...state,
        ...credentialSetupResult(state, priorState),
        installed: true, authentication: "unverified", clientVisibility: "unverified"
      }, null, 2));
    } finally {
      process.removeListener("exit", cleanupUnpromotedGeneration);
      cleanupUnpromotedGeneration();
    }
  });
}

async function checkCommand(args) {
  const target = paths(args);
  reconcilePromotion(target);
  if (!existsSync(target.state)) fail("Crow Raven setup is not configured.");
  const state = readState(target);
  await validateInstalledSnapshot(state);
  const lastChecked = Date.parse(state.lastCheckedAt || "");
  const age = Date.now() - lastChecked;
  if (!Number.isFinite(lastChecked) || age < 0) {
    fail("Crow Raven setup state has an invalid future lastCheckedAt timestamp.");
  }
  if (!args.force && Number.isFinite(lastChecked) && age < 24 * 60 * 60 * 1000) {
    console.log(JSON.stringify({ checked: false, reason: "fresh", lastCheckedAt: state.lastCheckedAt }, null, 2));
    return;
  }
  assertPrerequisites({
    requiresGit: state.delivery === "pinned-source",
    requiresSourceNode: state.delivery === "pinned-source"
  });
  const freshnessTrack = state.raven?.freshnessTrack || null;
  const latestRelease = state.delivery === "bundled-release"
    ? await resolveRavenRelease()
    : null;
  const latestRevision = freshnessTrack?.type === "branch"
    ? resolveRavenRevision(freshnessTrack.value)
    : state.raven?.revision || null;
  const latestCodebase = await latestCodebaseVersion();
  let ravenResult = null;
  if (state.raven && state.delivery === "bundled-release") {
    ravenResult = {
      current: state.raven.suiteVersion,
      latest: latestRelease.suiteVersion,
      track: { type: "release", value: "latest" },
      updateAvailable: state.raven.suiteVersion !== latestRelease.suiteVersion,
      note: null
    };
  } else if (state.raven) {
    ravenResult = {
      current: state.raven.revision,
      latest: latestRevision,
      track: freshnessTrack,
      updateAvailable: state.raven.revision !== latestRevision,
      note: freshnessTrack.type === "pinned"
        ? "Pinned refs have no automatic Raven update track."
        : null
    };
  }
  const result = {
    checked: true,
    raven: ravenResult,
    codebaseMemory: { current: state.codebaseMemory.version, latest: latestCodebase, updateAvailable: state.codebaseMemory.version !== latestCodebase },
    crowPackage: checkCrowApmUpdate()
  };
  persistSuccessfulFreshnessCheck(target, state, result);
  console.log(JSON.stringify(result, null, 2));
  if (result.crowPackage.error) {
    process.exitCode = 1;
  } else if (
    result.raven?.updateAvailable ||
    result.codebaseMemory.updateAvailable ||
    (result.crowPackage.checked && result.crowPackage.updateAvailable)
  ) {
    process.exitCode = 10;
  }
}

async function rollbackCommand(args) {
  if (!args.confirm) fail("Rollback requires --confirm after the user reviews the target.");
  const target = paths(args);
  reconcilePromotion(target);
  if (!existsSync(target.state)) fail("Crow Raven setup is not configured.");
  const state = readState(target);
  if (!state.previous) {
    fail("No retained previous setup is available.");
  }
  if (state.previous.raven?.runtimePath &&
      !existsSync(state.previous.raven.runtimePath)) {
    fail("The retained previous Raven runtime is unavailable.");
  }
  if (!existsSync(state.previous.codebaseMemory.installPath)) {
    fail("The retained previous codebase-memory-mcp installation is unavailable.");
  }
  if (!Array.isArray(state.previous.selectedServers) ||
      state.previous.selectedServers.some((id) => !/^[a-z][a-z0-9-]+$/.test(id))) {
    fail("Previous state contains invalid selected server IDs.");
  }
  const servers = state.previous.selectedServers.map((id) => ({ id }));
  const fragment = state.previous.managedFragment;
  if (!fragment?.mcpServers) fail("Previous state does not contain its verified managed fragment.");
  for (const server of servers) {
    if (!fragment.mcpServers[server.id]) fail(`Previous fragment is missing '${server.id}'.`);
  }
  await validateInstalledSnapshot(state.previous);
  const current = {
    delivery: state.delivery,
    raven: state.raven,
    codebaseMemory: state.codebaseMemory,
    selectedServers: state.selectedServers,
    serverCatalog: state.serverCatalog,
    managedFragment: state.managedFragment
  };
  state.delivery = state.previous.delivery;
  state.raven = state.previous.raven;
  state.codebaseMemory = state.previous.codebaseMemory;
  state.selectedServers = state.previous.selectedServers;
  state.serverCatalog = state.previous.serverCatalog;
  state.managedFragment = state.previous.managedFragment;
  state.previous = current;
  state.configuredAt = new Date().toISOString();
  writeJsonAtomic(target.state, state);
  writeJsonAtomic(target.fragment, fragment);
  console.log(JSON.stringify({ rolledBack: true, fragmentPath: target.fragment, ...state }, null, 2));
}

export {
  checkCrowApmUpdate,
  checkCrowUpdates,
  createFragment,
  createCrowUpdateHookConfig,
  handleUpdateHookEvent,
  latestCrowVersion,
  latestRavenVersion,
  fetchLatestCodebaseVersion,
  findExecutable,
  markCrowUpdateNotified,
  parseCrowOutdatedOutput,
  resolveInstalledCrowPackage,
  persistSuccessfulFreshnessCheck,
  ravenRepositoryUrl,
  releasedServers,
  runCodebaseWindowsInstaller,
  sha256Tree,
  startupInvocation,
  isProcessRunning,
  taskkillTerminationError,
  terminateProcessTree,
  validateCodebaseInstall,
  validateInstalledSnapshot,
  validateReleaseCatalog,
  validateReleaseManifest,
  verifyStartup,
  verifyPreparedInstallation,
  editInstalledCredentials,
  credentialSetupResult,
  verifyInstalledServers,
  verifyGitHubAuth
};

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || "help";
  switch (command) {
    case "help": printHelp(); break;
    case "list": listCommand(args); break;
    case "status": await withStateLock(paths(args).stateDir, () => statusCommand(args)); break;
    case "preflight": preflightCommand(args); break;
    case "config": await configCommand(args); break;
    case "plan": await withStateLock(paths(args).stateDir, () => planCommand(args)); break;
    case "setup": await setupCommand(args); break;
    case "credentials":
    case "verify":
      try { await onboardingCommand(args); }
      catch (error) { fail(error.message); }
      break;
    case "client-proof":
      try { await clientProofCommand(args); }
      catch (error) { fail(error.message); }
      break;
    case "check": await withStateLock(paths(args).stateDir, () => checkCommand(args)); break;
    case "rollback": await withStateLock(paths(args).stateDir, () => rollbackCommand(args)); break;
    case "update-check": await updateCheckCommand(args); break;
    case "update-hook": crowUpdateHookCommand(args); break;
    case "update-hook-event": await updateHookEventCommand(args); break;
    default: fail(`Unknown command '${command}'. Run 'help' for usage.`);
  }
}
