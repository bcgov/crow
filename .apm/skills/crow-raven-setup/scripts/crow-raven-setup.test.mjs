import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { applyClientConfig, previewClientConfig } from "./client-config.mjs";
import { verifyScannerIntegration } from "./verify-sonar-scanners.mjs";
import {
  acceptVerification, clientVerifiedServers, editInTerminal, helperCapabilities, installationKey, invokeHelper, readProgress,
  ravenEnvironment, recordClientProof, retryServers, saveProgress, selectedInstalledServers, terminalInvocation
} from "./onboarding.mjs";
import {
  checkCrowApmUpdate,
  checkCrowUpdates,
  createFragment,
  createCrowUpdateHookConfig,
  handleUpdateHookEvent,
  fetchLatestCodebaseVersion,
  findExecutable,
  latestCrowVersion,
  latestRavenVersion,
  markCrowUpdateNotified,
  resolveInstalledCrowPackage,
  parseCrowOutdatedOutput,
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
  credentialSetupResult,
  editInstalledCredentials,
  verifyInstalledServers,
  verifyGitHubAuth
} from "./crow-raven-setup.mjs";

const script = fileURLToPath(new URL("./crow-raven-setup.mjs", import.meta.url));

const noManagedUpdateVersions = () => ({ raven: null, codebaseMemory: null });

function scannerFixture() {
  const root = mkdtempSync(join(tmpdir(), "crow-scanners-"));
  const resolverModule = join(root, "sonar-scanner.mjs");
  writeFileSync(resolverModule, `export function getScannerPath(bin) {
    return bin === "dotnet" ? ${JSON.stringify(join(root, "dotnet"))} : bin;
  }`);
  const cliRoot = join(root, "cli");
  mkdirSync(join(cliRoot, "bin"), { recursive: true });
  const cliPath = join(cliRoot, "bin", "sonar-scanner");
  writeFileSync(cliPath, "");
  const options = { resolverModule, scannerBin: cliPath, cliVersion: "1.2.3", msbuildVersion: "4.5.6" };
  const calls = [];
  const launch = (command, args) => {
    calls.push({ command, args });
    return { status: 0, stdout: command.endsWith("sonar-scanner")
      ? "SonarScanner CLI 1.2.3" : "SonarScanner for .NET 4.5.6\nUsage: begin | end" };
  };
  return { root, cliRoot, options, calls, launch };
}

test("scanner integration rejects a global-tool-only installation without starting an analysis", async () => {
  const fixture = scannerFixture();
  try {
    const globalTools = join(fixture.root, ".dotnet", "tools");
    mkdirSync(globalTools, { recursive: true });
    writeFileSync(join(globalTools, "dotnet-sonarscanner"), "global tool inventory is not Raven integration");
    await assert.rejects(verifyScannerIntegration(fixture.options, fixture.launch), /ENOENT/);
    assert.deepEqual(fixture.calls, []);
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test("scanner integration checks the derived executable and generic CLI without analysis arguments", async () => {
  const fixture = scannerFixture();
  try {
    mkdirSync(join(fixture.cliRoot, "msbuild"));
    const scanner = join(fixture.cliRoot, "msbuild", "SonarScanner.MSBuild.exe");
    writeFileSync(scanner, "");
    const result = await verifyScannerIntegration(fixture.options, fixture.launch);
    assert.equal(result.msbuild.path, scanner);
    assert.equal(result.ravenIntegration, "verified-in-this-process");
    assert.equal(result.mcpEnvironment, "unverified");
    assert.equal(result.analysis, "not-run");
    assert.deepEqual(fixture.calls, [
      { command: scanner, args: [] },
      { command: fixture.options.scannerBin, args: ["--version"] }
    ]);
    await assert.rejects(verifyScannerIntegration(fixture.options, () => ({
      status: 1, stderr: "scanner startup failed"
    })), /code 1.*[\s\S]*scanner startup failed/);
    await assert.rejects(verifyScannerIntegration(fixture.options, () => ({
      status: 0, stdout: "SonarScanner for .NET 4.5.7\nUsage: begin | end"
    })), /Expected SonarScanner 4.5.6 usage/);
    const shortBanner = await verifyScannerIntegration(
      { ...fixture.options, msbuildVersion: "4.5" },
      (command) => ({ status: 0, stdout: command === scanner
        ? "SonarScanner for .NET 4.5\nUsage: begin | end" : "SonarScanner CLI 1.2.3" })
    );
    assert.equal(shortBanner.msbuild.usageVersion, "4.5");
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test("scanner launch failures include actionable diagnostics in the CLI-visible message", async () => {
  const fixture = scannerFixture();
  try {
    mkdirSync(join(fixture.cliRoot, "msbuild"));
    const scanner = join(fixture.cliRoot, "msbuild", "SonarScanner.MSBuild.exe");
    writeFileSync(scanner, "");
    for (const code of ["ENOENT", "EACCES", "ETIMEDOUT"]) {
      const launchError = Object.assign(new Error(`spawnSync ${scanner} ${code}`), { code });
      await assert.rejects(verifyScannerIntegration(fixture.options, () => ({ error: launchError })), (error) => {
        assert.equal(error.message, `Scanner startup failed: ${scanner}: ${launchError.message}`);
        assert.equal(error.cause, launchError);
        return true;
      });
    }
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test("scanner integration rejects Raven test bypass even with a valid resolver", async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "test";
    await assert.rejects(verifyScannerIntegration({}), /test-mode bypass/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("scanner integration launches the derived DLL with the resolved dotnet host", async () => {
  const fixture = scannerFixture();
  try {
    mkdirSync(join(fixture.cliRoot, "msbuild"));
    const dll = join(fixture.cliRoot, "msbuild", "SonarScanner.MSBuild.dll");
    const dotnet = join(fixture.root, "dotnet");
    writeFileSync(dll, "");
    writeFileSync(dotnet, "");
    assert.equal((await verifyScannerIntegration(fixture.options, fixture.launch)).msbuild.path, dll);
    assert.deepEqual(fixture.calls[0], { command: dotnet, args: [dll] });
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test("CLI promotion requires a new MSBuild link and rollback restores the original integrated pair", async () => {
  const fixture = scannerFixture();
  const current = join(fixture.root, "current");
  const next = join(fixture.root, "next-cli");
  const msbuild = join(fixture.root, "msbuild-4.5.6");
  try {
    mkdirSync(msbuild);
    writeFileSync(join(msbuild, "SonarScanner.MSBuild.exe"), "");
    symlinkSync(msbuild, join(fixture.cliRoot, "msbuild"), "junction");
    symlinkSync(fixture.cliRoot, current, "junction");
    const options = { ...fixture.options, scannerBin: join(current, "bin", "sonar-scanner") };
    assert.equal((await verifyScannerIntegration(options, fixture.launch)).toolInstalled, true);
    mkdirSync(join(next, "bin"), { recursive: true });
    writeFileSync(join(next, "bin", "sonar-scanner"), "");
    unlinkSync(current);
    symlinkSync(next, current, "junction");
    await assert.rejects(verifyScannerIntegration(options, fixture.launch), /ENOENT/);
    symlinkSync(msbuild, join(next, "msbuild"), "junction");
    assert.equal((await verifyScannerIntegration(options, fixture.launch)).toolInstalled, true);
    unlinkSync(current);
    symlinkSync(fixture.cliRoot, current, "junction");
    assert.equal((await verifyScannerIntegration(options, fixture.launch)).toolInstalled, true);
    unlinkSync(join(fixture.cliRoot, "msbuild"));
    await assert.rejects(verifyScannerIntegration(options, fixture.launch), /ENOENT/);
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test("Raven helpers isolate Windows PowerShell module lookup without changing the parent", () => {
  const environment = { PSModulePath: "incompatible", psmodulepath: "also-incompatible", Path: "keep",
    APPROVED_SETTING: "n\u0313-\u14c4-\u00e9-e\u0301-\ud83d\udc26" };
  assert.deepEqual(ravenEnvironment(environment, "win32"), {
    Path: environment.Path, APPROVED_SETTING: environment.APPROVED_SETTING
  });
  assert.equal(ravenEnvironment(environment, "darwin"), environment);
  assert.equal(ravenEnvironment(environment, "linux"), environment);
  const before = { ...process.env };
  invokeHelper({ command: "node", helper: "helper.mjs" }, "check", ["ado"], (_command, _args, options) => {
    const moduleKeys = Object.keys(options.env || {}).filter((key) => key.toLowerCase() === "psmodulepath");
    if (process.platform === "win32") assert.deepEqual(moduleKeys, []);
    else assert.deepEqual(options.env, process.env);
    assert.deepEqual({ ...options.env }, ravenEnvironment(before));
    return { status: 0, stdout: JSON.stringify({ schemaVersion: 1 }) };
  });
  assert.deepEqual({ ...process.env }, before);
});

test("Windows Raven descendants round-trip synthetic DPAPI entries despite a shadowing module",
  { skip: process.platform !== "win32" }, () => {
    const root = mkdtempSync(join(tmpdir(), "crow-dpapi-modules-"));
    const modulePath = join(root, "Microsoft.PowerShell.Security");
    const helper = join(root, "helper.mjs");
    const script = "$ErrorActionPreference = 'Stop'; 1..12 | ForEach-Object { " +
      "$text = 'n' + [char]0x313 + [char]0x14c4 + [char]0xe9 + 'e' + [char]0x301 + $_; " +
      "$encrypted = ConvertTo-SecureString $text -AsPlainText -Force | ConvertFrom-SecureString; " +
      "$restored = [PSCredential]::new('synthetic', (ConvertTo-SecureString $encrypted)).GetNetworkCredential().Password; " +
      "if ($restored -cne $text) { throw 'Synthetic round trip failed' } }; 'ok'";
    try {
      mkdirSync(modulePath);
      writeFileSync(join(modulePath, "Microsoft.PowerShell.Security.psd1"),
        "@{ RootModule = 'shadow.psm1'; ModuleVersion = '1.0.0'; FunctionsToExport = @('ConvertTo-SecureString','ConvertFrom-SecureString') }");
      writeFileSync(join(modulePath, "shadow.psm1"), "throw 'Synthetic incompatible module'");
      writeFileSync(helper, `import { spawnSync } from "node:child_process";
const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ${JSON.stringify(script)}], { encoding: "utf8", windowsHide: true });
console.log(JSON.stringify({ schemaVersion: 1, passed: result.status === 0 && result.stdout.trim() === "ok" }));`);
      const env = { ...ravenEnvironment(), PSModulePath: root };
      const poisoned = spawnSync(process.execPath, [helper], { env, encoding: "utf8", windowsHide: true });
      assert.equal(poisoned.status, 0);
      assert.equal(JSON.parse(poisoned.stdout).passed, false);
      const check = `import { invokeHelper } from ${JSON.stringify(new URL("./onboarding.mjs", import.meta.url).href)};
console.log(JSON.stringify(invokeHelper(${JSON.stringify({ command: process.execPath, helper })}, "check", ["ado"])));`;
      const checked = spawnSync(process.execPath, ["--input-type=module", "-e", check], {
        env, encoding: "utf8", windowsHide: true
      });
      assert.equal(checked.status, 0, checked.stderr);
      assert.equal(JSON.parse(checked.stdout).passed, true);
      const fragment = createFragment(root, [{ id: "ado", launcher: "raven-ado" }], root, "bundled-release", false);
      const launched = spawnSync(process.execPath, [helper], {
        env: { ...env, ...fragment.mcpServers.ado.env }, encoding: "utf8", windowsHide: true
      });
      assert.equal(launched.status, 0);
      assert.equal(JSON.parse(launched.stdout).passed, true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

test("installation never starts credential-dependent Raven servers", async () => {
  const calls = [];
  await verifyPreparedInstallation({ mcpServers: {
    "codebase-memory-mcp": { command: "memory", args: [] },
    jarvis: { command: "must-not-start-without-credentials", args: [] }
  } }, async (name) => { calls.push(name); });
  assert.deepEqual(calls, ["codebase-memory-mcp"]);
});

test("credential repair retains installed software and retries only failed or stale servers", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-onboarding-"));
  try {
    const state = { raven: { runtimePath: join(root, "runtime"), runtimeTreeSha256: "a" },
      codebaseMemory: { installPath: join(root, "memory"), entrypointSha256: "b" },
      selectedServers: ["github", "jarvis"] };
    const progress = readProgress(root, state);
    const now = new Date();
    acceptVerification(progress, state.selectedServers, { results: {
      github: { status: "authenticated", protocol: true, content: "must not persist" },
      jarvis: { status: "unauthorized", protocol: false }
    } }, now);
    saveProgress(root, progress);
    const resumed = readProgress(root, state);
    assert.deepEqual(retryServers(state, resumed, undefined, true, +now), ["jarvis"]);
    assert.deepEqual(retryServers(state, resumed, undefined, true, +now + 300001), ["github", "jarvis"]);
    acceptVerification(resumed, ["jarvis"], { results: { jarvis: { status: "authenticated", protocol: true } } });
    saveProgress(root, resumed);
    assert.deepEqual(retryServers(state, readProgress(root, state), undefined, true), []);
    acceptVerification(resumed, ["github"], {
      results: { github: { status: "invalid-value", protocol: false } }
    }, now);
    saveProgress(root, resumed);
    assert.deepEqual(retryServers(state, readProgress(root, state), undefined, true), ["github"]);
    assert.doesNotMatch(readFileSync(join(root, "onboarding.json"), "utf8"), /must not persist/);
    assert.throws(() => selectedInstalledServers(state, "sonar"), /installed/);
    assert.throws(() => selectedInstalledServers(state, ""), /installed/);
    assert.throws(() => acceptVerification(resumed, ["jarvis"], { results: { jarvis: { status: "unknown", protocol: true } } }), /invalid/);
    const changed = { ...state, raven: { ...state.raven, runtimeTreeSha256: "changed" } };
    assert.deepEqual(readProgress(root, changed).results, {});
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("helper negotiation rejects old capabilities and never forwards raw failure output", () => {
  const invocation = { command: "node", helper: "helper.mjs" };
  assert.throws(() => helperCapabilities(invocation, ["jarvis"], () => ({
    status: 0, stdout: JSON.stringify({ schemaVersion: 1, actions: [] })
  })), /does not support/);
  assert.throws(() => invokeHelper(invocation, "verify", ["jarvis"], () => ({
    status: 1, stdout: "synthetic-secret-provider-response", stderr: "synthetic-token"
  })), (error) => !/secret|token/.test(error.message));
  const terminal = terminalInvocation(invocation, ["jarvis"], ["JARVIS_BASE_URL"], "result.json", "win32");
  assert.equal(terminal.command, "powershell.exe");
  const script = Buffer.from(terminal.args.at(-1), "base64").toString("utf16le");
  assert.match(script, /Start-Process.*-Wait.*-PassThru/);
  assert.throws(() => terminalInvocation(invocation, ["jarvis"], [], "result.json", "linux",
    { DISPLAY: ":0", PATH: "/usr/bin" }), /credential-store-unsupported.*environment variables/);
});

test("Raven's setup errors retain safe recovery guidance without exposing helper details", () => {
  for (const [code, guidance] of [
    ["credential-store-missing", /credential entry/],
    ["credential-store-unreadable", /preserve.*store/i],
    ["credential-store-busy", /owner.*exited/i],
    ["credential-store-changed", /retry.*fields/i],
    ["credential-store-unsupported", /environment variables/],
    ["legacy-file-unreadable", /legacy file.*not deleted/i],
    ["invalid-input", /single line.*without saving/i],
    ["invalid-environment", /environment override.*fresh.*verify --confirm/i],
  ]) {
    assert.throws(() => invokeHelper({ command: "node", helper: "helper.mjs" }, "check", ["jarvis"], () => ({
      status: 1, stdout: JSON.stringify({ schemaVersion: 1, error: code,
        failedKeys: ["SYNTHETIC_PRIVATE_KEY"], detail: "synthetic-private-value" }),
    })), (error) => error.message.includes(code) && guidance.test(error.message) &&
      !/SYNTHETIC_PRIVATE_KEY|synthetic-private-value/.test(error.message));
  }
  assert.throws(() => invokeHelper({ command: "node", helper: "helper.mjs" }, "check", ["jarvis"], () => ({
    status: 1, stdout: JSON.stringify({ schemaVersion: 1, errors: [], environmentKeys: [] }),
  })), /helper-failed/);
});

test("environment-only credential entry stops before terminal launch or progress invalidation", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-linux-credentials-"));
  try {
    const state = { selectedServers: ["jarvis"], codebaseMemory: { installPath: root } };
    const progress = readProgress(root, state);
    acceptVerification(progress, ["jarvis"], { results: {
      jarvis: { status: "authenticated", protocol: true },
    } });
    const before = structuredClone(progress);
    const descriptor = { servers: { jarvis: "jarvis" }, groups: {
      jarvis: [{ key: "JARVIS_TOKEN", secret: true }],
    } };
    await assert.rejects(editInstalledCredentials({}, {
      state, progress, descriptor, ids: ["jarvis"], invocation: {},
      target: { stateDir: root }, platform: "linux",
    }, async () => { throw new Error("terminal must not launch"); }), /credential-store-unsupported/);
    assert.deepEqual(progress, before);
    assert.equal(existsSync(join(root, "onboarding.json")), false);
    const result = credentialSetupResult(state, null, "linux");
    assert.equal(result.credentialSetup.storage, "environment");
    assert.equal(result.credentialSetup.script, null);
    assert.equal(result.next, "verify --confirm");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an expired token opens scoped repair without --fields and retains unrelated successful checks", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-repair-"));
  try {
    const state = { selectedServers: ["jarvis", "github"], codebaseMemory: { installPath: root } };
    const progress = readProgress(root, state);
    acceptVerification(progress, state.selectedServers, { results: {
      jarvis: { status: "unauthorized", protocol: true },
      github: { status: "authenticated", protocol: true }
    } });
    const descriptor = { servers: { jarvis: "jarvis", github: "github" }, groups: {
      jarvis: [{ key: "JARVIS_BASE_URL", secret: false }, { key: "JARVIS_TOKEN", secret: true }],
      github: [{ key: "GITHUB_TOKEN", secret: true }]
    } };
    await assert.rejects(editInstalledCredentials({}, { state, progress, descriptor, invocation: {},
      ids: state.selectedServers, target: { stateDir: root }, platform: "win32" }, async (options) => {
      assert.deepEqual(options.fields, ["JARVIS_TOKEN"]);
      throw new Error("cancelled");
    }), /cancelled/);
    assert.equal(readProgress(root, state).results.jarvis.status, "unauthorized");
    await editInstalledCredentials({}, { state, progress, descriptor, invocation: {},
      ids: state.selectedServers, target: { stateDir: root }, platform: "win32" }, async (options) => {
      assert.deepEqual(options.fields, ["JARVIS_TOKEN"]);
      return ["jarvis"];
    });
    const resumed = readProgress(root, state);
    assert.equal(resumed.results.github.status, "authenticated");
    assert.equal(resumed.results.jarvis, undefined);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("upgrades verify unchanged selections and offer credential entry only for added servers", () => {
  const prior = { selectedServers: ["github"] };
  for (const platform of ["win32", "darwin"]) {
    const unchanged = credentialSetupResult(prior, prior, platform);
    assert.equal(unchanged.credentialSetup, null);
    assert.equal(unchanged.next, "verify --confirm");
    const added = credentialSetupResult({ selectedServers: ["github", "sonar"] }, prior, platform);
    assert.equal(added.next, "credentials --servers sonar --confirm");
    assert.equal(credentialSetupResult(prior, null, platform).next, "credentials --confirm");
  }
  assert.equal(credentialSetupResult({ selectedServers: [] }, prior, "win32").next, "config preview");
});

test("mixed credential repair includes incomplete groups and excludes secret aliases", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-mixed-repair-"));
  try {
    const state = { selectedServers: ["jenkins", "sonar", "github"], codebaseMemory: { installPath: root } };
    const descriptor = { servers: { jenkins: "jenkins", sonar: "sonar", github: "github" }, groups: {
      jenkins: [{ key: "JENKINS_URL", secret: false }, { key: "JENKINS_TOKEN", secret: true },
        { key: "JENKINS_API_TOKEN", secret: true, aliasFor: "JENKINS_TOKEN" }],
      sonar: [{ key: "SONARQUBE_URL", secret: false }, { key: "SONARQUBE_TOKEN", secret: true }],
      github: [{ key: "GITHUB_TOKEN", secret: true }],
    } };
    for (const [status, needsEntry] of [
      [undefined, true], ["needs-credentials", true], ["invalid-url", true], ["invalid-value", true],
      ["forbidden", false], ["unreachable", false], ["timeout", false], ["provider-error", false],
    ]) {
      const progress = readProgress(root, state);
      progress.results = {
        jenkins: { status: "unauthorized", protocol: true, checkedAt: new Date().toISOString() },
        github: { status: "authenticated", protocol: true, checkedAt: new Date().toISOString() },
        ...(status ? { sonar: { status, protocol: false, checkedAt: new Date().toISOString() } } : {}),
      };
      await editInstalledCredentials({}, { state, progress, descriptor, invocation: {},
        ids: state.selectedServers, target: { stateDir: root }, platform: "win32" }, async (options) => {
        assert.deepEqual(options.fields, needsEntry
          ? ["JENKINS_TOKEN", "SONARQUBE_URL", "SONARQUBE_TOKEN"] : ["JENKINS_TOKEN"]);
        return needsEntry ? ["jenkins", "sonar"] : ["jenkins"];
      });
      const saved = readProgress(root, state);
      assert.equal(saved.results.github.status, "authenticated");
      if (!needsEntry) assert.equal(saved.results.sonar.status, status);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("fresh verification clears scoped client proofs and reports readiness for the whole installation", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-verify-proof-"));
  try {
    const config = join(root, "mcp-config.json");
    const state = { selectedServers: ["jira", "confluence"], codebaseMemory: { installPath: root },
      managedFragment: { mcpServers: {
        jira: { command: "node", args: [] }, confluence: { command: "node", args: [] },
      } } };
    const progress = readProgress(root, state);
    const now = new Date();
    acceptVerification(progress, state.selectedServers, { results: Object.fromEntries(
      state.selectedServers.map((id) => [id, { status: "auth-pending-client", protocol: true }])) }, now);
    for (const path of [config, join(root, "other.json")]) {
      writeFileSync(path, JSON.stringify(state.managedFragment));
      progress.clients[path] = { installationKey: installationKey(state), entries: state.managedFragment.mcpServers };
      recordClientProof(progress, state, path, state.selectedServers, now);
    }
    const descriptor = { servers: { jira: "atlassian", confluence: "atlassian" }, groups: {
      atlassian: [{ key: "ATLASSIAN_PASSWORD", secret: true }],
    } };
    const context = { state, progress, descriptor, target: { stateDir: root },
      ids: ["jira"], invocation: { command: "node", helper: "helper.mjs" } };
    const calls = [];
    let status = "auth-pending-client";
    const helper = (command, args) => {
      calls.push(args[1]);
      return { status: args[1] === "verify" ? 2 : 0, stdout: JSON.stringify(args[1] === "check"
        ? { schemaVersion: 1, errors: [], environmentKeys: [] }
        : { schemaVersion: 1, results: { jira: { status, protocol: true } } }) };
    };
    const args = { config, servers: "jira" };
    const cached = verifyInstalledServers({ ...args, retry: true }, context, helper);
    assert.equal(cached.ready, true);
    assert.deepEqual(calls, ["check"]);
    const fresh = verifyInstalledServers(args, context, helper);
    assert.equal(fresh.ready, false);
    assert.equal(fresh.configurationReady, true);
    assert.deepEqual(fresh.clientVerifiedServers, ["confluence"]);
    const saved = readProgress(root, state);
    assert.deepEqual(clientVerifiedServers(saved, state, join(root, "other.json")), ["confluence"]);
    status = "authenticated";
    for (const otherStatus of [undefined, "unauthorized"]) {
      if (otherStatus) acceptVerification(progress, ["confluence"], { results: {
        confluence: { status: otherStatus, protocol: false },
      } });
      else {
        delete progress.results.confluence;
        for (const client of Object.values(progress.clients)) delete client.proofs.confluence;
      }
      const scoped = verifyInstalledServers(args, context, helper);
      assert.equal(scoped.ready, false);
      assert.equal(scoped.configurationReady, false);
    }
    recordClientProof(progress, state, config, ["jira"]);
    assert.throws(() => verifyInstalledServers(args, context, () => {
      throw new Error("synthetic helper failure");
    }), /synthetic helper failure/);
    assert.equal(readProgress(root, state).clients[config].proofs.jira, undefined);
    assert.equal(readProgress(root, state).results.jira, undefined);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("retry saves check-stage invalidation even when a later provider helper fails", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-retry-failure-"));
  try {
    const config = join(root, "mcp-config.json");
    const state = { selectedServers: ["jarvis", "github"], codebaseMemory: { installPath: root },
      managedFragment: { mcpServers: {
        jarvis: { command: "node", args: [] }, github: { command: "node", args: [] },
      } } };
    const progress = readProgress(root, state);
    const now = new Date();
    acceptVerification(progress, state.selectedServers, { results: {
      jarvis: { status: "authenticated", protocol: true }, github: { status: "authenticated", protocol: true },
    } }, now);
    progress.clients[config] = { installationKey: installationKey(state), entries: state.managedFragment.mcpServers };
    recordClientProof(progress, state, config, ["jarvis"], now);
    progress.results.github.checkedAt = new Date(+now - 300001).toISOString();
    saveProgress(root, progress);
    const descriptor = { servers: { jarvis: "jarvis", github: "github" }, groups: {
      jarvis: [{ key: "JARVIS_TOKEN", secret: true }], github: [{ key: "GITHUB_TOKEN", secret: true }],
    } };
    const calls = [];
    assert.throws(() => verifyInstalledServers({ retry: true, config }, {
      state, progress, descriptor, target: { stateDir: root }, ids: state.selectedServers,
      invocation: { command: "node", helper: "helper.mjs" },
    }, (command, args) => {
      if (args[1] === "check") return { status: 2, stdout: JSON.stringify({
        schemaVersion: 1, errors: [{ key: "JARVIS_TOKEN", code: "needs-credentials" }], environmentKeys: [],
      }) };
      calls.push(args.at(-1));
      throw new Error("synthetic provider timeout");
    }), /synthetic provider timeout/);
    assert.deepEqual(calls, ["github"]);
    const saved = readProgress(root, state);
    assert.equal(saved.results.jarvis.status, "needs-credentials");
    assert.equal(saved.results.jarvis.protocol, false);
    assert.deepEqual(clientVerifiedServers(saved, state, config), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("readiness rejects stale unrequested results and requires fresh proofs for every applied client entry", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-ready-proof-"));
  try {
    const config = join(root, "mcp-config.json");
    const state = { selectedServers: ["jira", "confluence"], codebaseMemory: { installPath: root },
      managedFragment: { mcpServers: Object.fromEntries(["jira", "confluence", "codebase-memory-mcp"]
        .map((id) => [id, { command: "node", args: [] }])) } };
    const progress = readProgress(root, state);
    const descriptor = { servers: { jira: "atlassian", confluence: "atlassian" }, groups: {
      atlassian: [{ key: "ATLASSIAN_PASSWORD", secret: true }],
    } };
    const context = { state, progress, descriptor, target: { stateDir: root },
      ids: ["jira"], invocation: { command: "node", helper: "helper.mjs" } };
    const calls = [];
    const helper = (command, args) => {
      if (args[1] === "check") return { status: 0, stdout: JSON.stringify({
        schemaVersion: 1, errors: [], environmentKeys: [],
      }) };
      calls.push(args.at(-1));
      return { status: 0, stdout: JSON.stringify({ schemaVersion: 1,
        results: { jira: { status: "authenticated", protocol: true } } }) };
    };
    const args = { config, servers: "jira", retry: true };
    for (const offset of [-300001, 60000]) {
      acceptVerification(progress, ["confluence"], { results: {
        confluence: { status: "authenticated", protocol: true },
      } }, new Date(Date.now() + offset));
      const stale = verifyInstalledServers(args, context, helper);
      assert.equal(stale.configurationReady, false);
      assert.equal(stale.ready, false);
    }
    assert.deepEqual(calls, ["jira"]);
    acceptVerification(progress, ["confluence"], { results: {
      confluence: { status: "authenticated", protocol: true },
    } });
    const checked = verifyInstalledServers(args, context, helper);
    assert.equal(checked.configurationReady, true);
    assert.equal(checked.ready, false);
    writeFileSync(config, JSON.stringify(state.managedFragment));
    progress.clients[config] = { installationKey: installationKey(state), entries: state.managedFragment.mcpServers };
    recordClientProof(progress, state, config, state.selectedServers);
    assert.equal(verifyInstalledServers(args, context, helper).ready, false);
    recordClientProof(progress, state, config, ["codebase-memory-mcp"]);
    assert.equal(verifyInstalledServers(args, context, helper).ready, true);
    assert.equal(verifyInstalledServers({ ...args, config: join(root, "other.json") }, context, helper).ready, false);
    progress.clients[config].proofs.jira.checkedAt = new Date(Date.now() - 300001).toISOString();
    assert.equal(verifyInstalledServers(args, context, helper).ready, false);
    progress.clients[config].proofs.jira.checkedAt = new Date(Date.now() + 60000).toISOString();
    assert.equal(verifyInstalledServers(args, context, helper).ready, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("cached client proofs require matching current managed launch definitions", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-proof-config-"));
  const diagnostics = [];
  t.mock.method(console, "error", (message) => diagnostics.push(message));
  try {
    const config = join(root, "mcp-config.json");
    const definitions = {
      jarvis: { command: "node", args: ["jarvis.mjs"] },
      "codebase-memory-mcp": { command: "node", args: ["codebase.mjs"] },
    };
    const state = { selectedServers: ["jarvis"], codebaseMemory: { installPath: root },
      managedFragment: { mcpServers: definitions } };
    const progress = readProgress(root, state);
    progress.clients[config] = { installationKey: installationKey(state), entries: structuredClone(definitions) };
    acceptVerification(progress, ["jarvis"], { results: { jarvis: { status: "auth-pending-client", protocol: true } } });
    writeFileSync(config, JSON.stringify(state.managedFragment));
    recordClientProof(progress, state, config, Object.keys(definitions));
    const context = { state, progress, target: { stateDir: root }, ids: ["jarvis"],
      invocation: { command: "node", helper: "helper.mjs" },
      descriptor: { servers: { jarvis: "jarvis" }, groups: { jarvis: [{ key: "JARVIS_TOKEN", secret: true }] } } };
    const verify = () => verifyInstalledServers({ config, retry: true }, context, (command, args) => {
      assert.equal(args[1], "check", "Fresh protocol results should not cause extra provider probes.");
      return { status: 0, stdout: JSON.stringify({ schemaVersion: 1, errors: [], environmentKeys: [] }) };
    });
    assert.equal(verify().ready, true);
    const changed = [
      { ...definitions, jarvis: { ...definitions.jarvis, command: "different-node" } },
      { ...definitions, jarvis: { ...definitions.jarvis, args: ["different.mjs"] } },
      { ...definitions, jarvis: { ...definitions.jarvis, env: { EXAMPLE: "synthetic-private-value" } } },
      { ...definitions, jarvis: { ...definitions.jarvis, cwd: root } },
      { ...definitions, jarvis: { ...definitions.jarvis, type: "http" } },
      { "codebase-memory-mcp": definitions["codebase-memory-mcp"] },
    ];
    for (const entries of changed) {
      const bytes = JSON.stringify({ mcpServers: entries });
      writeFileSync(config, bytes);
      const result = verify();
      assert.equal(result.ready, false);
      assert.deepEqual(result.clientVerifiedServers, ["codebase-memory-mcp"]);
      assert.equal(readFileSync(config, "utf8"), bytes);
    }
    writeFileSync(config, JSON.stringify({ mcpServers: {
      ...definitions, "codebase-memory-mcp": { ...definitions["codebase-memory-mcp"], args: ["different.mjs"] },
    } }));
    const changedCodebase = verify();
    assert.equal(changedCodebase.ready, false);
    assert.deepEqual(changedCodebase.clientVerifiedServers, ["jarvis"]);
    for (const bytes of [
      '{"secret":"synthetic-private-value",',
      "[]", '{"mcpServers":[]}', '{"servers":{}}', "{}",
    ]) {
      writeFileSync(config, bytes);
      assert.equal(verify().ready, false);
      assert.deepEqual(clientVerifiedServers(progress, state, config), []);
    }
    assert.ok(diagnostics.some((message) => /configuration.*pending/.test(message)));
    assert.ok(diagnostics.every((message) => !message.includes("synthetic-private-value")));
    unlinkSync(config);
    assert.equal(verify().ready, false);
    assert.deepEqual(clientVerifiedServers(progress, state, config), []);
    mkdirSync(config);
    assert.equal(verify().ready, false);
    rmSync(config, { recursive: true });
    for (const jarvis of [definitions.jarvis, { type: "stdio", ...definitions.jarvis }]) {
      writeFileSync(config, JSON.stringify({ otherSetting: "preserved", mcpServers: {
        ...definitions, jarvis, unrelated: { type: "http", url: "https://example.invalid/mcp" },
      } }));
      assert.equal(verify().ready, true);
    }
    progress.clients[config].entries.jarvis.command = "previous-node";
    assert.equal(verify().ready, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("cached proofs use the persisted client kind and reject local entries for portable and legacy records", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-proof-client-"));
  try {
    const config = join(root, "mcp-config.json");
    const state = codebaseOnlyState(root);
    writeCodebaseFixture(state.codebaseMemory);
    writeFileSync(join(root, "state.json"), JSON.stringify(state));
    const ids = ["codebase-memory-mcp"];
    const definition = state.managedFragment.mcpServers[ids[0]];
    const options = ["--state-dir", root, "--config", config];
    for (const client of ["copilot", "portable"]) {
      writeFileSync(config, JSON.stringify(state.managedFragment));
      const preview = run(["config", "preview", ...options, "--client", client]);
      assert.equal(preview.status, 0, preview.stderr);
      const applied = run(["config", "apply", ...options, "--client", client,
        "--approval-sha256", JSON.parse(preview.stdout).approvalSha256, "--confirm"]);
      assert.equal(applied.status, 0, applied.stderr);
      const progress = readProgress(root, state);
      assert.equal(progress.clients[config].client, client);
      assert.deepEqual(progress.clients[config].proofs, {});
      recordClientProof(progress, state, config, ids);
      saveProgress(root, progress);
      const resumed = readProgress(root, state);
      assert.deepEqual(clientVerifiedServers(resumed, state, config), ids);
      writeFileSync(config, JSON.stringify({ mcpServers: {
        [ids[0]]: { ...definition, type: "local", tools: ["search_code"] }
      } }));
      assert.deepEqual(clientVerifiedServers(resumed, state, config), client === "copilot" ? ids : []);
      if (client === "portable") {
        assert.throws(() => previewClientConfig({
          client, config, managedEntries: state.managedFragment.mcpServers
        }), /collision/);
      }
      const legacy = structuredClone(resumed);
      delete legacy.clients[config].client;
      saveProgress(root, legacy);
      assert.deepEqual(clientVerifiedServers(readProgress(root, state), state, config), []);
      writeFileSync(config, JSON.stringify(state.managedFragment));
      assert.deepEqual(clientVerifiedServers(readProgress(root, state), state, config), ids);
      saveProgress(root, resumed);
    }
    const malformed = readProgress(root, state);
    malformed.clients[config].client = "unknown";
    saveProgress(root, malformed);
    assert.throws(() => readProgress(root, state), /client-activation state is malformed/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("client proof records the explicitly selected kind for legacy ownership and rejects kind changes", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-proof-kind-"));
  try {
    const state = codebaseOnlyState(root);
    writeCodebaseFixture(state.codebaseMemory);
    writeFileSync(join(root, "state.json"), JSON.stringify(state));
    const config = join(root, "mcp-config.json");
    writeFileSync(config, JSON.stringify(state.managedFragment));
    const progress = readProgress(root, state);
    progress.clients[config] = {
      installationKey: installationKey(state), entries: state.managedFragment.mcpServers,
      proofs: { "codebase-memory-mcp": { status: "verified", checkedAt: "2020-01-01T00:00:00.000Z" } }
    };
    saveProgress(root, progress);
    const options = ["--state-dir", root, "--config", config, "--servers", "codebase-memory-mcp", "--confirm"];
    const recorded = run(["client-proof", ...options, "--client", "copilot"]);
    assert.equal(recorded.status, 0, recorded.stderr);
    const resumed = readProgress(root, state);
    assert.equal(resumed.clients[config].client, "copilot");
    assert.deepEqual(clientVerifiedServers(resumed, state, config), ["codebase-memory-mcp"]);
    const before = readFileSync(join(root, "onboarding.json"), "utf8");
    const switched = run(["client-proof", ...options, "--client", "portable"]);
    assert.equal(switched.status, 1, switched.stderr);
    assert.match(switched.stderr, /selected client kind/);
    assert.equal(readFileSync(join(root, "onboarding.json"), "utf8"), before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("setup state lock excludes concurrent progress writers and generation changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-state-lock-"));
  try {
    const state = codebaseOnlyState(root);
    writeFileSync(join(root, "state.json"), JSON.stringify(state));
    const planned = run(["plan", "--no-raven", "--codebase-memory-version", "0.11.0", "--state-dir", root]);
    assert.equal(planned.status, 0, planned.stderr);
    const plan = JSON.parse(planned.stdout);
    const lock = join(root, "setup.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid }));
    for (const command of [
      ["status"], ["verify", "--confirm"], ["client-proof", "--confirm"],
      ["config", "preview", "--client", "copilot", "--config", join(root, "mcp-config.json")],
      ["config", "apply", "--client", "copilot", "--config", join(root, "mcp-config.json"),
        "--approval-sha256", "0".repeat(64), "--confirm"],
      ["plan", "--no-raven", "--codebase-memory-version", "0.11.0"],
      ["setup", "--plan", plan.planPath, "--plan-sha256", plan.planSha256, "--confirm"],
      ["check"], ["rollback", "--confirm"],
      ...(process.platform === "win32" || process.platform === "darwin" ? [["credentials", "--confirm"]] : []),
    ]) {
      const result = run([...command, "--state-dir", root]);
      assert.notEqual(result.status, 0, command.join(" "));
      assert.match(result.stderr, /Another Crow setup operation.*lock/, command.join(" "));
    }
    const remote = run(["config", "preview", "--client", "copilot", "--config", join(root, "remote", "mcp-config.json"),
      "--remote", "sysdig-secure-mcp", "--region", "us1", "--state-dir", root]);
    assert.equal(remote.status, 0, remote.stderr);
    unlinkSync(lock);
    const { withStateLock } = await import("./onboarding.mjs");
    await assert.rejects(withStateLock(root, async () => {
      await new Promise((resume) => setImmediate(resume));
      const concurrent = run(["status", "--state-dir", root]);
      assert.notEqual(concurrent.status, 0);
      assert.match(concurrent.stderr, /Another Crow setup operation/);
      throw new Error("synthetic terminal cancellation");
    }), /synthetic terminal cancellation/);
    assert.equal(existsSync(lock), false);
    const exited = spawnSync(process.execPath, ["--input-type=module", "-e",
      "import { withStateLock } from './onboarding.mjs'; await withStateLock(process.argv[1], () => process.exit(7));",
      root], { cwd: fileURLToPath(new URL(".", import.meta.url)), encoding: "utf8" });
    assert.equal(exited.status, 7, exited.stderr);
    assert.equal(existsSync(lock), false);
    assert.equal(run(["status", "--state-dir", root]).status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("terminal synchronization waits for a forked launcher and preserves safe error codes", async () => {
    const root = mkdtempSync(join(tmpdir(), "crow-terminal-"));
    const outcomePath = (args) => {
      const outer = Buffer.from(args.at(-1), "base64").toString("utf16le");
      const inner = Buffer.from(outer.match(/'-EncodedCommand','([^']+)'/)[1], "base64").toString("utf16le");
      return inner.match(/'--result-file' '((?:''|[^'])+)'/)[1].replaceAll("''", "'");
    };
    const finish = (args, outcome) => {
      const path = outcomePath(args);
      if (outcome) writeFileSync(path, JSON.stringify(outcome));
      writeFileSync(`${path}.finished`, "");
    };
    const options = { invocation: { command: "node", helper: "helper.mjs" }, servers: ["jarvis"],
      stateDir: root, platform: "win32" };
    try {
      await assert.rejects(editInTerminal({ ...options, run(command, args) {
        finish(args, { schemaVersion: 1, error: "credential-store-changed" });
        return { status: 1 };
      } }), /credential-store-changed/);
      await assert.rejects(editInTerminal({ ...options, run(command, args) {
        finish(args, { schemaVersion: 1,
          error: "credential-store-busy", detail: "synthetic-private-value" });
        return { status: 1 };
      } }), (error) => /credential-store-busy.*owner.*exited/.test(error.message) &&
        !error.message.includes("synthetic-private-value"));
      await assert.rejects(editInTerminal({ ...options, run(command, args) {
        finish(args);
        return { status: 1 };
      } }), /helper ended without.*outcome/);
      await assert.rejects(editInTerminal({ ...options, run() {
        return { pid: 0, error: Object.assign(new Error("synthetic spawn failure"), { code: "ENOENT" }) };
      } }), /terminal.*unavailable/);
      const changed = await editInTerminal({ ...options, run(command, args, spawnOptions) {
        assert.deepEqual(spawnOptions.env, ravenEnvironment(process.env, "win32"));
        setTimeout(() => finish(args, {
          schemaVersion: 1, status: "saved", groups: ["jarvis"]
        }), 10);
        return { status: 0 };
      } });
      assert.deepEqual(changed, ["jarvis"]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

test("native terminal wrappers publish completion only after the foreground helper exits", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-terminal-wrapper-"));
  const result = join(root, "credential-result.json");
  const helper = join(root, "credential helper's fixture.mjs");
  writeFileSync(helper, `
    import { existsSync, writeFileSync } from "node:fs";
    const result = process.argv[process.argv.indexOf("--result-file") + 1];
    writeFileSync(result, JSON.stringify({ schemaVersion: 1, error: "cancelled" }));
    setInterval(() => { if (existsSync(result + ".release")) process.exit(17); }, 20);
  `);
  const platform = process.platform === "win32" ? "win32" : "darwin";
  const terminal = terminalInvocation({ command: process.execPath, helper }, ["jarvis"], [], result, platform);
  let command;
  let args;
  if (platform === "win32") {
    const outer = Buffer.from(terminal.args.at(-1), "base64").toString("utf16le");
    const inner = outer.match(/'-EncodedCommand','([^']+)'/)[1];
    command = terminal.command;
    args = ["-NoProfile", "-NonInteractive", "-EncodedCommand", inner];
  } else {
    const prefix = "set setupTab to do script ";
    const shell = JSON.parse(terminal.args[1].split("\n").find((line) => line.startsWith(prefix)).slice(prefix.length));
    command = "/bin/sh";
    args = ["-c", shell];
  }
  const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
  let ended = false;
  const outcome = new Promise((resolveExit, rejectExit) => {
    child.once("error", rejectExit);
    child.once("exit", resolveExit);
  }).then((code) => { ended = true; return { code }; }, (error) => { ended = true; return { error }; });
  try {
    const deadline = Date.now() + 10000;
    while (!existsSync(result) && !ended && Date.now() < deadline) {
      await new Promise((resume) => setTimeout(resume, 20));
    }
    assert.equal(existsSync(result), true, "The fixture must reach its pre-exit phase.");
    assert.equal(existsSync(`${result}.finished`), false);
    writeFileSync(`${result}.release`, "");
    assert.deepEqual(await outcome, { code: 17 });
    assert.equal(existsSync(`${result}.finished`), true);
  } finally {
    writeFileSync(`${result}.release`, "");
    await outcome;
    rmSync(root, { recursive: true, force: true });
  }
});

test("credential terminal ownership survives old deadlines and failed waiters until helper exit", async (t) => {
  const { withStateLock } = await import("./onboarding.mjs");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(console, "error", () => {});
  for (const child of [
    { status: 0, pid: 123 },
    { status: null, pid: 123, error: Object.assign(new Error("synthetic waiter timeout"), { code: "ETIMEDOUT" }) },
    { status: 1, pid: 123 },
  ]) {
    const root = mkdtempSync(join(tmpdir(), "crow-terminal-owner-"));
    let path;
    let launchOptions;
    let settled = false;
    const outcome = withStateLock(root, (terminalGuard) => editInTerminal({
      invocation: { command: "node", helper: "helper.mjs" }, servers: ["jarvis"], stateDir: root,
      platform: "win32", terminalGuard,
      run(command, args, options) {
        const outer = Buffer.from(args.at(-1), "base64").toString("utf16le");
        const inner = Buffer.from(outer.match(/'-EncodedCommand','([^']+)'/)[1], "base64").toString("utf16le");
        path = inner.match(/'--result-file' '((?:''|[^'])+)'/)[1].replaceAll("''", "'");
        launchOptions = options;
        return child;
      },
    })).then((groups) => { settled = true; return { groups }; },
      (error) => { settled = true; return { error }; });
    try {
      now += 16 * 60 * 1000;
      await new Promise((resume) => setTimeout(resume, 250));
      assert.equal(settled, false, "A waiter failure or elapsed time must not release credential ownership.");
      assert.equal(existsSync(join(root, "setup.lock")), true);
      writeFileSync(path, JSON.stringify({ schemaVersion: 1, status: "saved", groups: ["jarvis"] }));
      await new Promise((resume) => setTimeout(resume, 250));
      assert.equal(settled, false, "An outcome alone does not confirm the helper has exited.");
      const concurrent = run(["verify", "--confirm", "--state-dir", root]);
      assert.notEqual(concurrent.status, 0);
      assert.match(concurrent.stderr, /Another Crow setup operation/);
      writeFileSync(`${path}.finished`, "");
      assert.deepEqual(await outcome, { groups: ["jarvis"] });
      assert.equal(launchOptions.timeout, undefined);
      assert.equal(existsSync(join(root, "setup.lock")), false);
      assert.equal(existsSync(path), false);
      assert.equal(existsSync(`${path}.finished`), false);
    } finally {
      if (path && !settled) {
        writeFileSync(path, JSON.stringify({ schemaVersion: 1, error: "cancelled" }));
        writeFileSync(`${path}.finished`, "");
      }
      await outcome;
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("an interrupted Crow owner retains its lock until credential helper completion is confirmed", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-terminal-interrupted-"));
  try {
    const finished = join(root, "credential-result-test.json.finished");
    const exited = spawnSync(process.execPath, ["--input-type=module", "-e",
      "import { withStateLock } from './onboarding.mjs'; await withStateLock(process.argv[1], guard => { guard.started(process.argv[2]); process.exit(7); });",
      root, finished], { cwd: fileURLToPath(new URL(".", import.meta.url)), encoding: "utf8" });
    assert.equal(exited.status, 7, exited.stderr);
    const lock = join(root, "setup.lock");
    assert.equal(JSON.parse(readFileSync(lock, "utf8")).pendingCredentialTerminal, finished);
    assert.match(exited.stderr, /helper.*unconfirmed.*lock.*retained/);
    assert.notEqual(run(["verify", "--confirm", "--state-dir", root]).status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("client proof is bound to the applied runtime and target, expires, and settles pending probes", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-proof-"));
  try {
    const state = { selectedServers: ["rfcbuddy"], codebaseMemory: { installPath: root },
      managedFragment: { mcpServers: { rfcbuddy: { command: "node", args: [] } } } };
    const progress = readProgress(root, state);
    const config = join(root, "mcp-config.json");
    writeFileSync(config, JSON.stringify(state.managedFragment));
    const now = new Date();
    assert.throws(() => recordClientProof(progress, state, config, ["rfcbuddy"]), /Apply/);
    progress.clients[config] = { installationKey: installationKey(state), entries: state.managedFragment.mcpServers };
    assert.throws(() => recordClientProof(progress, state, config, ["rfcbuddy"]), /Verify/);
    acceptVerification(progress, ["rfcbuddy"], { results: { rfcbuddy: { status: "auth-pending-client", protocol: true } } }, now);
    assert.throws(() => recordClientProof(progress, state, config, ["rfcbuddy", "rfcbuddy"]), /distinct/);
    assert.deepEqual(retryServers(state, progress, undefined, true, +now), []);
    recordClientProof(progress, state, config, ["rfcbuddy"], now);
    assert.doesNotThrow(() => recordClientProof(structuredClone(progress), state, config, ["rfcbuddy"], new Date(+now + 300000)));
    assert.throws(() => recordClientProof(progress, state, config, ["rfcbuddy"], new Date(+now + 300001)), /Verify/);
    assert.throws(() => recordClientProof(progress, state, config, ["rfcbuddy"], new Date(+now - 1)), /Verify/);
    saveProgress(root, progress);
    const resumed = readProgress(root, state);
    assert.deepEqual(clientVerifiedServers(resumed, state, config, +now), ["rfcbuddy"]);
    assert.deepEqual(clientVerifiedServers(resumed, state, config, +now + 300000), ["rfcbuddy"]);
    assert.deepEqual(clientVerifiedServers(resumed, state, join(root, "other.json"), +now), []);
    assert.deepEqual(clientVerifiedServers(resumed, state, config, +now + 300001), []);
    assert.deepEqual(clientVerifiedServers(resumed, { ...state, selectedServers: [] }, config, +now), []);
    acceptVerification(resumed, ["rfcbuddy"], { results: { rfcbuddy: { status: "unauthorized", protocol: true } } },
      new Date(+now + 1));
    assert.deepEqual(clientVerifiedServers(resumed, state, config, +now + 2), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("client-applied ownership survives multiple installed generations before the next apply", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-applied-"));
  try {
    const state = codebaseOnlyState(root);
    writeCodebaseFixture(state.codebaseMemory);
    const statePath = join(root, "state.json");
    const config = join(root, "mcp-config.json");
    mkdirSync(root, { recursive: true });
    writeFileSync(statePath, JSON.stringify(state));
    const args = ["config", "preview", "--state-dir", root, "--client", "copilot", "--config", config];
    let preview = run(args);
    assert.equal(preview.status, 0, preview.stderr);
    let applied = run(["config", "apply", ...args.slice(2), "--approval-sha256", JSON.parse(preview.stdout).approvalSha256, "--confirm"]);
    assert.equal(applied.status, 0, applied.stderr);
    for (const suffix of ["-second", "-third"]) {
      const previous = JSON.parse(readFileSync(statePath, "utf8"));
      const next = { ...previous, previous: { ...previous, previous: undefined },
        codebaseMemory: { ...previous.codebaseMemory, installPath: previous.codebaseMemory.installPath + suffix } };
      writeCodebaseFixture(next.codebaseMemory);
      next.managedFragment = createFragment(null, [], next.codebaseMemory.installPath, next.delivery, false);
      writeFileSync(statePath, JSON.stringify(next));
    }
    preview = run(args);
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout).replaced, ["codebase-memory-mcp"]);
    applied = run(["config", "apply", ...args.slice(2), "--approval-sha256", JSON.parse(preview.stdout).approvalSha256, "--confirm"]);
    assert.equal(applied.status, 0, applied.stderr);
    const progress = readProgress(root, JSON.parse(readFileSync(statePath, "utf8")));
    assert.equal(progress.clients[config].installationKey, installationKey(JSON.parse(readFileSync(statePath, "utf8"))));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function configFixture(client = "copilot") {
  const root = mkdtempSync(join(tmpdir(), "crow-config-fixture-"));
  const fragment = join(root, "mcp-fragment.json");
  const config = join(root, "mcp-config.json");
  writeFileSync(fragment, JSON.stringify({
    mcpServers: {
      sonar: { command: "node", args: [join(root, "sonar.js")] },
      "codebase-memory-mcp": { command: "node", args: [join(root, "memory.js")] }
    }
  }));
  return { root, config, args: { client, config, fragment } };
}

test("VS Code and Copilot merge into the global mcp-config.json and remain idempotent", () => {
  const fixture = configFixture();
  const unrelated = { mcpServers: { existing: { command: "tool", args: [] } }, inputs: [{ id: "keep" }] };
  writeFileSync(fixture.config, JSON.stringify(unrelated));
  const preview = previewClientConfig(fixture.args);
  assert.equal(preview.configPath, fixture.config);
  assert.deepEqual(preview.added, ["sonar", "codebase-memory-mcp"]);
  assert.deepEqual(preview.proposed.sonar, {
    command: "node", args: [join(fixture.root, "sonar.js")]
  });
  assert.throws(() => applyClientConfig(fixture.args), /requires --approval-sha256/);
  const applied = applyClientConfig({
    ...fixture.args, "approval-sha256": preview.approvalSha256, confirm: true
  });
  assert.equal(applied.applied, true);
  assert.deepEqual(JSON.parse(readFileSync(applied.backupPath, "utf8")), unrelated);
  const merged = JSON.parse(readFileSync(fixture.config, "utf8"));
  assert.deepEqual(merged.inputs, unrelated.inputs);
  assert.deepEqual(merged.mcpServers.existing, unrelated.mcpServers.existing);
  assert.deepEqual(Object.keys(merged.mcpServers), ["existing", "sonar", "codebase-memory-mcp"]);
  const repeat = previewClientConfig(fixture.args);
  assert.deepEqual(repeat.added, []);
  assert.equal(applyClientConfig({
    ...fixture.args, "approval-sha256": repeat.approvalSha256, confirm: true
  }).applied, false);
});

test("config merge rejects stale previews, collisions, malformed and wrong-schema files", () => {
  const fixture = configFixture();
  const preview = previewClientConfig(fixture.args);
  writeFileSync(fixture.config, JSON.stringify({ mcpServers: { other: { command: "other" } } }));
  assert.throws(() => applyClientConfig({
    ...fixture.args, "approval-sha256": preview.approvalSha256, confirm: true
  }), /changed since preview/);
  assert.equal(existsSync(`${fixture.config}.crow.lock`), false);
  writeFileSync(fixture.config, JSON.stringify({ mcpServers: { sonar: { command: "not-crow" } } }));
  assert.throws(() => previewClientConfig(fixture.args), /collision/);
  writeFileSync(fixture.config, "{");
  assert.throws(() => previewClientConfig(fixture.args), /malformed/);
  writeFileSync(fixture.config, JSON.stringify({ servers: {} }));
  assert.throws(() => previewClientConfig(fixture.args), /not the selected client's mcpServers format/);
  unlinkSync(fixture.config);
  assert.throws(() => previewClientConfig({ ...fixture.args, config: join(fixture.root, "settings.json") }), /unsupported configuration file/);
  assert.throws(() => previewClientConfig({ ...fixture.args, config: join(fixture.root, "mcp.json") }), /unsupported configuration file/);
  assert.throws(() => previewClientConfig({ ...fixture.args, client: "vscode" }), /Choose --client copilot/);
  assert.equal(existsSync(join(fixture.root, "mcp.json")), false);
});

test("already migrated VS Code entries with stdio type are verified, not duplicated", () => {
  const fixture = configFixture();
  const fragment = JSON.parse(readFileSync(fixture.args.fragment, "utf8"));
  writeFileSync(fixture.config, JSON.stringify({
    mcpServers: {
      sonar: { type: "stdio", ...fragment.mcpServers.sonar },
      "codebase-memory-mcp": fragment.mcpServers["codebase-memory-mcp"]
    }
  }));
  const preview = previewClientConfig(fixture.args);
  assert.deepEqual(preview.added, []);
  assert.deepEqual(preview.unchanged, ["sonar", "codebase-memory-mcp"]);
  const applied = applyClientConfig({
    ...fixture.args, "approval-sha256": preview.approvalSha256, confirm: true
  });
  assert.equal(applied.applied, false);
  assert.equal(applied.backupPath, null);
});

test("approved upgrades replace only previous Crow-managed entries and preserve unrelated config", () => {
  const fixture = configFixture();
  const previousEntries = JSON.parse(readFileSync(fixture.args.fragment, "utf8")).mcpServers;
  const managedEntries = {
    sonar: { command: "node", args: [join(fixture.root, "new-sonar.js")] },
    "codebase-memory-mcp": { command: "node", args: [join(fixture.root, "new-memory.js")] },
    jira: { command: "node", args: [join(fixture.root, "jira.js")] }
  };
  const args = { ...fixture.args, managedEntries, previousEntries };
  const before = {
    mcpServers: {
      sonar: { type: "stdio", ...previousEntries.sonar },
      "codebase-memory-mcp": previousEntries["codebase-memory-mcp"],
      other: { command: "other", args: [] }
    },
    inputs: [{ id: "keep" }]
  };
  writeFileSync(fixture.config, JSON.stringify(before));
  const preview = previewClientConfig(args);
  assert.deepEqual(preview.added, ["jira"]);
  assert.deepEqual(preview.replaced, ["sonar", "codebase-memory-mcp"]);
  assert.deepEqual(preview.proposed, managedEntries);
  assert.equal(preview.backupRequired, true);
  const applied = applyClientConfig({
    ...args, "approval-sha256": preview.approvalSha256, confirm: true
  });
  assert.equal(applied.applied, true);
  assert.deepEqual(JSON.parse(readFileSync(applied.backupPath, "utf8")), before);
  const after = JSON.parse(readFileSync(fixture.config, "utf8"));
  assert.deepEqual(after.inputs, before.inputs);
  assert.deepEqual(after.mcpServers.other, before.mcpServers.other);
  assert.deepEqual(after.mcpServers.sonar, managedEntries.sonar);
  assert.deepEqual(after.mcpServers["codebase-memory-mcp"], managedEntries["codebase-memory-mcp"]);
  assert.deepEqual(after.mcpServers.jira, managedEntries.jira);
  assert.deepEqual(previewClientConfig(args).replaced, []);
  writeFileSync(fixture.config, JSON.stringify({
    ...before,
    mcpServers: { ...before.mcpServers, sonar: { command: "user-custom", args: [] } }
  }));
  assert.throws(() => previewClientConfig(args), /collision.*sonar/);
  writeFileSync(fixture.config, JSON.stringify(before));
  const stale = previewClientConfig(args);
  writeFileSync(fixture.config, JSON.stringify({
    ...before,
    mcpServers: { ...before.mcpServers, other: { command: "changed", args: [] } }
  }));
  assert.throws(() => applyClientConfig({
    ...args, "approval-sha256": stale.approvalSha256, confirm: true
  }), /changed since preview/);
});

test("Copilot upgrades migrated local entries from a prior fragment without widening tools", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-local-upgrade-"));
  try {
    const config = join(root, "mcp-config.json");
    const ids = ["ado", "sonar", "github", "codebase-memory-mcp"];
    const previousEntries = Object.fromEntries(ids.map((id) =>
      [id, { command: "node", args: [join(root, `old-${id}.mjs`)] }]));
    const managedEntries = Object.fromEntries(ids.map((id) =>
      [id, { command: "node", args: [join(root, `new-${id}.mjs`)] }]));
    const tools = [["ado_get_work_item"], [], ["*"], ["search_code"]];
    const before = {
      mcpServers: {
        ...Object.fromEntries(ids.map((id, index) =>
          [id, { ...previousEntries[id], type: "local", tools: tools[index] }])),
        other: { command: "other", args: [] }
      },
      inputs: [{ id: "n\u0313-\u14c4-\u00e9-e\u0301-\ud83d\udc26" }]
    };
    writeFileSync(config, JSON.stringify(before));
    const args = { client: "copilot", config, managedEntries, previousEntries };
    const preview = previewClientConfig(args);
    assert.deepEqual(preview.replaced, ids);
    assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), before);
    const applied = applyClientConfig({
      ...args, confirm: true, "approval-sha256": preview.approvalSha256
    });
    assert.deepEqual(JSON.parse(readFileSync(applied.backupPath, "utf8")), before);
    const after = JSON.parse(readFileSync(config, "utf8"));
    for (const [index, id] of ids.entries()) {
      assert.deepEqual(after.mcpServers[id], {
        ...managedEntries[id], type: "local", tools: tools[index]
      });
    }
    assert.deepEqual(after.inputs, before.inputs);
    assert.deepEqual(after.mcpServers.other, before.mcpServers.other);
    assert.deepEqual(previewClientConfig(args).unchanged, ids);
    const state = { selectedServers: [], codebaseMemory: { installPath: root, entrypointSha256: "a" },
      managedFragment: { mcpServers: managedEntries } };
    const progress = { results: {}, clients: { [config]: {
      client: "copilot", installationKey: installationKey(state), entries: managedEntries, proofs: {}
    } } };
    recordClientProof(progress, state, config, ["codebase-memory-mcp"]);
    assert.deepEqual(clientVerifiedServers(progress, state, config), ["codebase-memory-mcp"]);

    for (const change of [
      { command: "custom" }, { args: ["custom.mjs"] }, { env: { CUSTOM: "override" } },
      { cwd: root }, { timeout: 5000 }, { type: "http" }, { tools: "*" }, { tools: [1] }
    ]) {
      const changed = structuredClone(before);
      Object.assign(changed.mcpServers.ado, change);
      writeFileSync(config, JSON.stringify(changed));
      assert.throws(() => previewClientConfig(args), /collision.*ado/);
    }
    writeFileSync(config, JSON.stringify(before));
    assert.throws(() => previewClientConfig({ ...args, previousEntries: {} }), /collision/);
    assert.throws(() => previewClientConfig({ ...args, client: "portable" }), /collision/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("another editor's verified portable mcp.json preserves unrelated settings", () => {
  const fixture = configFixture("portable");
  fixture.config = join(fixture.root, "mcp.json");
  fixture.args.config = fixture.config;
  writeFileSync(fixture.config, JSON.stringify({ mcpServers: { keep: { command: "keep" } }, other: true }));
  const preview = previewClientConfig(fixture.args);
  const applied = applyClientConfig({
    ...fixture.args, "approval-sha256": preview.approvalSha256, confirm: true
  });
  assert.equal(applied.applied, true);
  const merged = JSON.parse(readFileSync(fixture.config, "utf8"));
  assert.equal(merged.other, true);
  assert.equal(merged.mcpServers.keep.command, "keep");
  assert.equal(merged.mcpServers.sonar.command, "node");
});

test("findExecutable distinguishes a PATH entry from a standard Windows location", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-prerequisite-"));
  const nodeDir = join(root, "nodejs");
  mkdirSync(nodeDir);
  writeFileSync(join(nodeDir, "node.exe"), "");
  const env = { PATH: "", ProgramFiles: root, LOCALAPPDATA: root, USERPROFILE: root };
  assert.deepEqual(findExecutable("node", env, "win32", join(root, "unknown.exe")), {
    path: join(nodeDir, "node.exe"), source: "standard-location"
  });
  assert.deepEqual(findExecutable("node", { ...env, PATH: nodeDir }, "win32", join(root, "unknown.exe")), {
    path: join(nodeDir, "node.exe"), source: "PATH"
  });
});

test("GitHub authentication must succeed before Raven release planning", () => {
  assert.throws(
    () => verifyGitHubAuth((command, args) => {
      assert.equal(command, "gh");
      assert.deepEqual(args, ["auth", "status"]);
      throw new Error("GitHub CLI is not authenticated");
    }),
    /not authenticated/
  );
});

test("CLI dry-run plans and merges only a temporary client configuration", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-config-cli-"));
  const stateDir = join(root, "state");
  mkdirSync(stateDir);
  const plan = run([
    "plan", "--no-raven", "--state-dir", stateDir,
    "--codebase-memory-version", "0.11.0"
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(JSON.parse(plan.stdout).planSha256, /^[a-f0-9]{64}$/);
  const state = codebaseOnlyState(stateDir);
  writeCodebaseFixture(state.codebaseMemory);
  writeFileSync(join(stateDir, "state.json"), JSON.stringify(state));
  writeFileSync(join(stateDir, "mcp-fragment.json"), JSON.stringify(state.managedFragment));
  const config = join(root, "mcp-config.json");
  const options = ["--state-dir", stateDir, "--client", "copilot"];
  const env = { COPILOT_HOME: root };
  const preview = run(["config", "preview", ...options], undefined, env);
  assert.equal(preview.status, 0, preview.stderr);
  const reviewed = JSON.parse(preview.stdout);
  assert.equal(reviewed.configPath, config);
  assert.deepEqual(reviewed.added, ["codebase-memory-mcp"]);
  assert.equal(Object.hasOwn(reviewed, "content"), false);
  assert.equal(existsSync(config), false);
  const apply = run(["config", "apply", ...options, "--approval-sha256", reviewed.approvalSha256, "--confirm"], undefined, env);
  assert.equal(apply.status, 0, apply.stderr);
  assert.equal(JSON.parse(apply.stdout).applied, true);
  assert.deepEqual(
    Object.keys(JSON.parse(readFileSync(config, "utf8")).mcpServers),
    ["codebase-memory-mcp"]
  );
  const retry = run(["config", "preview", ...options], undefined, env);
  assert.equal(retry.status, 0, retry.stderr);
  assert.deepEqual(JSON.parse(retry.stdout).unchanged, ["codebase-memory-mcp"]);
});

test("CLI upgrade and rollback adopt migrated local entries from verified prior fragments", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-config-upgrade-"));
  const stateDir = join(root, "state");
  mkdirSync(stateDir);
  const state = codebaseOnlyState(stateDir);
  writeCodebaseFixture(state.codebaseMemory);
  const oldSnapshot = {
    delivery: state.delivery,
    raven: state.raven,
    codebaseMemory: { ...state.codebaseMemory },
    selectedServers: state.selectedServers,
    serverCatalog: state.serverCatalog,
    managedFragment: state.managedFragment
  };
  const oldDefinition = { ...state.managedFragment.mcpServers["codebase-memory-mcp"],
    type: "local", tools: ["search_code"] };
  state.previous = oldSnapshot;
  state.codebaseMemory = {
    ...state.codebaseMemory,
    installPath: join(stateDir, "codebase-memory", "0.11.0-11111111-1111-1111-1111-111111111111")
  };
  writeCodebaseFixture(state.codebaseMemory);
  state.managedFragment = createFragment(
    null, [], state.codebaseMemory.installPath, "codebase-memory-only", false
  );
  writeFileSync(join(stateDir, "state.json"), JSON.stringify(state));
  const config = join(root, "mcp-config.json");
  writeFileSync(config, JSON.stringify({ mcpServers: { "codebase-memory-mcp": oldDefinition } }));
  const options = ["--state-dir", stateDir, "--client", "copilot"];
  const env = { COPILOT_HOME: root };
  const upgrade = run(["config", "preview", ...options], undefined, env);
  assert.equal(upgrade.status, 0, upgrade.stderr);
  const upgradePreview = JSON.parse(upgrade.stdout);
  assert.deepEqual(upgradePreview.replaced, ["codebase-memory-mcp"]);
  const upgraded = run([
    "config", "apply", ...options,
    "--approval-sha256", upgradePreview.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(upgraded.status, 0, upgraded.stderr);
  assert.equal(JSON.parse(upgraded.stdout).applied, true);
  assert.deepEqual(
    JSON.parse(readFileSync(config, "utf8")).mcpServers["codebase-memory-mcp"],
    { ...state.managedFragment.mcpServers["codebase-memory-mcp"], type: "local", tools: ["search_code"] }
  );

  const newSnapshot = {
    delivery: state.delivery,
    raven: state.raven,
    codebaseMemory: state.codebaseMemory,
    selectedServers: state.selectedServers,
    serverCatalog: state.serverCatalog,
    managedFragment: state.managedFragment
  };
  writeFileSync(join(stateDir, "state.json"), JSON.stringify({
    ...state, ...oldSnapshot, previous: newSnapshot
  }));
  const rollback = run(["config", "preview", ...options], undefined, env);
  assert.equal(rollback.status, 0, rollback.stderr);
  const rollbackPreview = JSON.parse(rollback.stdout);
  assert.deepEqual(rollbackPreview.replaced, ["codebase-memory-mcp"]);
  const restored = run([
    "config", "apply", ...options,
    "--approval-sha256", rollbackPreview.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(
    JSON.parse(readFileSync(config, "utf8")).mcpServers["codebase-memory-mcp"],
    oldDefinition
  );
});

function run(args, input, env) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    input,
    env: env ? { ...process.env, ...env } : process.env,
    windowsHide: true
  });
}

function codebaseOnlyState(stateDir) {
  const serverCatalog = {
    schemaVersion: 1,
    protocolCompatibility: "MCP over stdio",
    dependencySemantics: "none",
    servers: []
  };
  const installPath = join(
    stateDir,
    "codebase-memory",
    "0.11.0-00000000-0000-0000-0000-000000000000"
  );
  return {
    schemaVersion: 1,
    delivery: "codebase-memory-only",
    raven: null,
    codebaseMemory: {
      version: "0.11.0",
      installPath,
      integrity: `sha512-${Buffer.from("integrity").toString("base64")}`,
      entrypointSha256: "a".repeat(64),
      nativeExecutableSha256: "e".repeat(64)
    },
    selectedServers: [],
    serverCatalog: {
      sha256: createHash("sha256").update(JSON.stringify(serverCatalog)).digest("hex"),
      ...serverCatalog
    },
    managedFragment: createFragment(
      null,
      [],
      installPath,
      "codebase-memory-only",
      false
    ),
    configuredAt: "2026-09-21T12:00:00.000Z",
    lastCheckedAt: new Date().toISOString(),
    previous: null
  };
}

function writeCodebaseFixture(codebaseMemory, binaryContent = "synthetic-native-binary") {
  const packagePath = join(codebaseMemory.installPath, "node_modules", "codebase-memory-mcp");
  const binDir = join(packagePath, "bin");
  const binaryPath = join(
    binDir,
    process.platform === "win32" ? "codebase-memory-mcp.exe" : "codebase-memory-mcp"
  );
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(packagePath, "bin.js"), "");
  writeFileSync(binaryPath, binaryContent);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify({
    name: "codebase-memory-mcp",
    version: codebaseMemory.version
  }));
  writeFileSync(join(codebaseMemory.installPath, "package-lock.json"), JSON.stringify({
    packages: {
      "node_modules/codebase-memory-mcp": {
        version: codebaseMemory.version,
        integrity: codebaseMemory.integrity
      }
    }
  }));
  codebaseMemory.entrypointSha256 = createHash("sha256").update("").digest("hex");
  codebaseMemory.nativeExecutableSha256 = createHash("sha256").update(binaryContent).digest("hex");
  return binaryPath;
}

function bundledRavenState(stateDir) {
  const state = codebaseOnlyState(stateDir);
  const servers = [{ id: "jira", launcher: "jira" }];
  const serverCatalog = {
    schemaVersion: 1,
    protocolCompatibility: "MCP over stdio",
    dependencySemantics: "none",
    servers
  };
  const runtimePath = join(stateDir, "versions", "0.1.0");
  state.delivery = "bundled-release";
  state.raven = {
    delivery: "bundled-release",
    suiteVersion: "0.1.0",
    platform: `${process.platform}-${process.arch}`,
    runtimePath,
    runtimeTreeSha256: "b".repeat(64),
    sourceCommit: "c".repeat(40),
    archiveSha256: "d".repeat(64),
    releaseTag: "v0.1.0"
  };
  state.selectedServers = ["jira"];
  state.serverCatalog = {
    sha256: createHash("sha256").update(JSON.stringify(serverCatalog)).digest("hex"),
    ...serverCatalog
  };
  state.managedFragment = createFragment(
    runtimePath,
    servers,
    state.codebaseMemory.installPath,
    "bundled-release",
    false
  );
  return state;
}

test("list emits reviewed Raven servers", () => {
  const result = run(["list", "--group", "atlassian"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^jira\tatlassian\t/m);
  assert.doesNotMatch(result.stdout, /^sonar\t/m);
});

test("remote HTTP servers merge without setup state and reject unknown IDs", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-remote-"));
  const options = ["--state-dir", join(root, "state"), "--client", "copilot", "--remote", "sysdig-secure-mcp", "--region", "us1"];
  const env = { COPILOT_HOME: root };
  const listed = run(["list", "--group", "security"]);
  assert.match(listed.stdout, /^sysdig-secure-mcp\tsecurity\t.*\tremote\tregions: us1,.*eu1/m);
  const preview = run(["config", "preview", ...options], undefined, env);
  assert.equal(preview.status, 0, preview.stderr);
  const reviewed = JSON.parse(preview.stdout);
  assert.deepEqual(reviewed.added, ["sysdig-secure-mcp"]);
  assert.deepEqual(reviewed.proposed["sysdig-secure-mcp"], {
    type: "http",
    url: "https://secure.sysdig.com/mcp/secure"
  });
  const apply = run(["config", "apply", ...options, "--approval-sha256", reviewed.approvalSha256, "--confirm"], undefined, env);
  assert.equal(apply.status, 0, apply.stderr);
  const retry = run(["config", "preview", ...options], undefined, env);
  assert.deepEqual(JSON.parse(retry.stdout).unchanged, ["sysdig-secure-mcp"]);
  const unknown = run(["config", "preview", "--client", "copilot", "--remote", "nope"], undefined, env);
  assert.notEqual(unknown.status, 0);
});

test("remote-only merges preserve customized and omitted local servers without reading setup state", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-remote-existing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stateDir = join(root, "state");
  mkdirSync(stateDir);
  const state = bundledRavenState(stateDir);
  const statePath = join(stateDir, "state.json");
  const stateBytes = JSON.stringify(state);
  writeFileSync(statePath, stateBytes);
  const config = join(root, "mcp-config.json");
  const customized = { command: "user-managed-jira", args: [] };
  writeFileSync(config, JSON.stringify({ mcpServers: { jira: customized } }));
  const options = ["--state-dir", stateDir, "--client", "copilot", "--remote", "sysdig-secure-mcp", "--region", "us1"];
  const env = { COPILOT_HOME: root };
  const preview = run(["config", "preview", ...options], undefined, env);
  assert.equal(preview.status, 0, preview.stderr);
  const reviewed = JSON.parse(preview.stdout);
  assert.deepEqual(reviewed.added, ["sysdig-secure-mcp"]);
  const apply = run([
    "config", "apply", ...options, "--approval-sha256", reviewed.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(apply.status, 0, apply.stderr);
  const merged = JSON.parse(readFileSync(config, "utf8")).mcpServers;
  assert.deepEqual(merged.jira, customized);
  assert.equal(Object.hasOwn(merged, "codebase-memory-mcp"), false);
  assert.equal(readFileSync(statePath, "utf8"), stateBytes);
  assert.equal(existsSync(join(stateDir, "mcp-fragment.json")), false);
  writeFileSync(statePath, "{");
  writeFileSync(join(stateDir, "pending-promotion.json"), "{");
  const repeat = run(["config", "preview", ...options], undefined, env);
  assert.equal(repeat.status, 0, repeat.stderr);
  const repeated = JSON.parse(repeat.stdout);
  const reapply = run([
    "config", "apply", ...options, "--approval-sha256", repeated.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(reapply.status, 0, reapply.stderr);
  assert.equal(readFileSync(statePath, "utf8"), "{");
  assert.equal(readFileSync(join(stateDir, "pending-promotion.json"), "utf8"), "{");
  assert.equal(existsSync(join(stateDir, "mcp-fragment.json")), false);
});

test("mixed remote and managed merges require explicit selection and a matching preview", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-remote-mixed-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stateDir = join(root, "state");
  const options = ["--state-dir", stateDir, "--client", "copilot", "--remote", "sysdig-secure-mcp", "--region", "us1"];
  const env = { COPILOT_HOME: root };
  const missing = run(["config", "preview", ...options, "--include-managed"], undefined, env);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /not configured/);
  mkdirSync(stateDir);
  const state = codebaseOnlyState(stateDir);
  writeCodebaseFixture(state.codebaseMemory);
  writeFileSync(join(stateDir, "state.json"), JSON.stringify(state));
  const remoteOnly = run(["config", "preview", ...options], undefined, env);
  assert.equal(remoteOnly.status, 0, remoteOnly.stderr);
  const stale = run([
    "config", "apply", ...options, "--include-managed",
    "--approval-sha256", JSON.parse(remoteOnly.stdout).approvalSha256, "--confirm"
  ], undefined, env);
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /changed since preview/);
  const preview = run(["config", "preview", ...options, "--include-managed"], undefined, env);
  assert.equal(preview.status, 0, preview.stderr);
  const reviewed = JSON.parse(preview.stdout);
  assert.deepEqual(reviewed.added, ["codebase-memory-mcp", "sysdig-secure-mcp"]);
  const apply = run([
    "config", "apply", ...options, "--include-managed",
    "--approval-sha256", reviewed.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(apply.status, 0, apply.stderr);
  const merged = JSON.parse(readFileSync(join(root, "mcp-config.json"), "utf8")).mcpServers;
  assert.deepEqual(merged["codebase-memory-mcp"], state.managedFragment.mcpServers["codebase-memory-mcp"]);
  assert.deepEqual(merged["sysdig-secure-mcp"], reviewed.proposed["sysdig-secure-mcp"]);
  const invalid = run([
    "config", "preview", "--client", "copilot", "--include-managed"
  ], undefined, env);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /requires --remote/);
});

test("empty remote selections cannot preview or apply the local managed fragment", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-remote-empty-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stateDir = join(root, "state");
  mkdirSync(stateDir);
  const state = codebaseOnlyState(stateDir);
  writeCodebaseFixture(state.codebaseMemory);
  const stateBytes = JSON.stringify(state);
  const statePath = join(stateDir, "state.json");
  writeFileSync(statePath, stateBytes);
  const options = ["--state-dir", stateDir, "--client", "copilot"];
  const env = { COPILOT_HOME: root };
  const local = run(["config", "preview", ...options], undefined, env);
  assert.equal(local.status, 0, local.stderr);
  const approval = JSON.parse(local.stdout).approvalSha256;
  const fragmentBytes = readFileSync(join(stateDir, "mcp-fragment.json"), "utf8");
  for (const selection of ["", ",", " , "]) {
    for (const action of ["preview", "apply"]) {
      const result = run([
        "config", action, ...options, "--remote", selection,
        "--approval-sha256", approval, "--confirm"
      ], undefined, env);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /at least one remote server ID/);
    }
  }
  assert.equal(existsSync(join(root, "mcp-config.json")), false);
  assert.equal(readFileSync(statePath, "utf8"), stateBytes);
  assert.equal(readFileSync(join(stateDir, "mcp-fragment.json"), "utf8"), fragmentBytes);
});

test("Sysdig requires an allowlisted tenant region and binds its endpoint to approval", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-remote-region-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = ["--state-dir", join(root, "state"), "--client", "copilot", "--remote", "sysdig-secure-mcp"];
  const env = { COPILOT_HOME: root };
  const missing = run(["config", "preview", ...options], undefined, env);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Choose --region/);
  for (const region of ["", "unknown", "https://example.invalid/mcp/secure"]) {
    const invalid = run(["config", "preview", ...options, "--region", region], undefined, env);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /Choose --region|Unknown region/);
  }
  const preview = run(["config", "preview", ...options, "--region", "eu1"], undefined, env);
  assert.equal(preview.status, 0, preview.stderr);
  const reviewed = JSON.parse(preview.stdout);
  assert.deepEqual(reviewed.proposed["sysdig-secure-mcp"], {
    type: "http", url: "https://eu1.app.sysdig.com/mcp/secure"
  });
  const stale = run([
    "config", "apply", ...options, "--region", "us1",
    "--approval-sha256", reviewed.approvalSha256, "--confirm"
  ], undefined, env);
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /changed since preview/);
  assert.equal(existsSync(join(root, "mcp-config.json")), false);
  const apply = run([
    "config", "apply", ...options, "--region", "eu1",
    "--approval-sha256", reviewed.approvalSha256, "--confirm"
  ], undefined, env);
  assert.equal(apply.status, 0, apply.stderr);
  const merged = JSON.parse(readFileSync(join(root, "mcp-config.json"), "utf8"));
  assert.deepEqual(merged.mcpServers["sysdig-secure-mcp"], reviewed.proposed["sysdig-secure-mcp"]);
});

test("parses an outstanding Crow APM update without treating current output as stale", () => {
  assert.deepEqual(
    parseCrowOutdatedOutput("bcgov/crow  v0.9.1  -  v0.9.2  outdated  git tags"),
    { reported: true, status: "outdated", updateAvailable: true }
  );
  assert.deepEqual(
    parseCrowOutdatedOutput("[+] All dependencies are up-to-date."),
    { reported: false, status: null, updateAvailable: false }
  );
  const ansiEscape = String.fromCodePoint(27);
  assert.equal(
    parseCrowOutdatedOutput(
      `${ansiEscape}[32mbcgov/crow  v0.9.1  -  v0.9.2  outdated  git tags${ansiEscape}[0m`
    ).updateAvailable,
    true
  );
});

test("checks the globally installed Crow package through APM", () => {
  const calls = [];
  const result = checkCrowApmUpdate((args) => {
    calls.push(args);
    if (args[0] === "view") {
      return {
        status: 0,
        stdout: "Version: 0.9.1",
        stderr: "",
        error: null
      };
    }
    return {
      status: 0,
      stdout: "bcgov/crow  v0.9.1  -  v0.9.2  outdated  git tags",
      stderr: "",
      error: null
    };
  });
  assert.deepEqual(calls, [
    ["view", "bcgov/crow", "--global"],
    ["outdated", "--global"]
  ]);
  assert.deepEqual(result, {
    checked: true,
    configured: true,
    current: "0.9.1",
    updateAvailable: true,
    source: "apm outdated --global"
  });
});

test("reports an up-to-date globally installed Crow package", () => {
  const result = checkCrowApmUpdate((args) => {
    if (args[0] === "view") {
      return { status: 0, stdout: "Version: 0.9.2", stderr: "", error: null };
    }
    return {
      status: 0,
      stdout: "bcgov/crow  v0.9.2  -  v0.9.2  up-to-date  git tags",
      stderr: "",
      error: null
    };
  });
  assert.equal(result.checked, true);
  assert.equal(result.updateAvailable, false);
});

test("reports an unavailable APM installation as an unknown Crow update state", () => {
  const result = checkCrowApmUpdate(() => ({
    status: null,
    stdout: "",
    stderr: "",
    error: { code: "ENOENT", message: "apm was not found" }
  }));
  assert.equal(result.checked, false);
  assert.equal(result.updateAvailable, null);
  assert.equal(result.reason, "apm-not-installed");
});

test("reports an APM freshness failure as an unknown Crow update state", () => {
  let callCount = 0;
  const result = checkCrowApmUpdate((args) => {
    callCount++;
    if (args[0] === "view") {
      return { status: 0, stdout: "Version: 0.9.2", stderr: "", error: null };
    }
    return {
      status: 1,
      stdout: "",
      stderr: "network unavailable",
      error: null
    };
  });
  assert.equal(callCount, 2);
  assert.equal(result.checked, false);
  assert.equal(result.updateAvailable, null);
  assert.match(result.error, /failed with exit code 1/);
});

test("advances Raven freshness timestamps only after APM checks succeed", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-freshness-"));
  const statePath = join(stateDir, "state.json");
  const state = codebaseOnlyState(stateDir);
  writeFileSync(statePath, JSON.stringify(state));
  const previousTimestamp = state.lastCheckedAt;
  const checkedAt = new Date(Date.now() + 60_000);

  assert.equal(
    persistSuccessfulFreshnessCheck(
      { state: statePath },
      state,
      { crowPackage: { error: "APM unavailable" } },
      checkedAt
    ),
    false
  );
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).lastCheckedAt, previousTimestamp);

  assert.equal(
    persistSuccessfulFreshnessCheck(
      { state: statePath },
      state,
      { crowPackage: { checked: true } },
      checkedAt
    ),
    true
  );
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).lastCheckedAt, checkedAt.toISOString());
});

test("checks Crow updates once per day and notifies again on the next daily check", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-update-cadence-"));
  const now = Date.now() + 60_000;
  let versionLookups = 0;
  const check = (at) => checkCrowUpdates({
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: at,
    getCurrentVersion: () => {
      versionLookups++;
      return "0.10.2";
    },
    getLatestVersion: () => {
      versionLookups++;
      return "0.11.0";
    }
  });

  const first = await check(now);
  assert.equal(first.checked, true);
  assert.equal(first.updateAvailable, true);
  assert.equal(first.notify, true);
  assert.deepEqual(first.updates.map((update) => update.component), ["crow"]);
  assert.equal(first.versions.raven.current, null);
  assert.equal(first.versions.codebaseMemory.current, null);
  assert.equal(markCrowUpdateNotified(stateDir, first, now), true);

  const early = await check(now + 24 * 60 * 60 * 1000 - 1);
  assert.deepEqual(early, { checked: false, reason: "fresh" });
  assert.equal(versionLookups, 2);

  const nextDay = await check(now + 24 * 60 * 60 * 1000);
  assert.equal(nextDay.checked, true);
  assert.equal(nextDay.notify, true);
  assert.equal(markCrowUpdateNotified(stateDir, nextDay, now + 24 * 60 * 60 * 1000), true);
  assert.equal(versionLookups, 4);
});

test("checks configured Raven and codebase-memory releases with Crow once per day", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-managed-release-state-"));
  const updateStateDir = mkdtempSync(join(tmpdir(), "crow-managed-release-check-"));
  const setupStatePath = join(setupStateDir, "state.json");
  const setupState = bundledRavenState(setupStateDir);
  writeFileSync(setupStatePath, JSON.stringify(setupState));
  const originalSetupState = readFileSync(setupStatePath, "utf8");
  const now = Date.now() + 60_000;

  const result = await checkCrowUpdates({
    stateDir: updateStateDir,
    setupStateDir,
    now,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0",
    getLatestRavenVersion: () => "0.2.0",
    getLatestCodebaseVersion: () => "0.12.0"
  });

  assert.equal(result.checked, true);
  assert.equal(result.updateAvailable, true);
  assert.equal(result.notify, true);
  assert.deepEqual(result.updates, [
    { component: "raven", name: "Raven", current: "0.1.0", latest: "0.2.0" },
    {
      component: "codebaseMemory",
      name: "codebase-memory-mcp",
      current: "0.11.0",
      latest: "0.12.0"
    }
  ]);
  assert.equal(readFileSync(setupStatePath, "utf8"), originalSetupState);
  assert.equal(existsSync(join(setupStateDir, "mcp-fragment.json")), false);
  assert.equal(markCrowUpdateNotified(updateStateDir, result, now), true);
  const updateState = JSON.parse(readFileSync(join(updateStateDir, "state.json"), "utf8"));
  assert.equal(updateState.lastNotifiedVersions.raven, "0.2.0");
  assert.equal(updateState.lastNotifiedVersions.codebaseMemory, "0.12.0");
});

test("checks codebase-memory when configured without Raven", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-codebase-only-state-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-codebase-only-check-"));
  writeFileSync(
    join(setupStateDir, "state.json"),
    JSON.stringify(codebaseOnlyState(setupStateDir))
  );
  const result = await checkCrowUpdates({
    stateDir,
    setupStateDir,
    now: Date.now() + 60_000,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => "0.12.0"
  });
  assert.deepEqual(result.updates.map((update) => update.component), ["codebaseMemory"]);
  assert.equal(result.versions.raven.current, null);
});

test("compares managed package versions using semantic ordering", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-semver-state-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-semver-check-"));
  const setupState = codebaseOnlyState(setupStateDir);
  setupState.codebaseMemory.version = "1.9.0";
  setupState.codebaseMemory.installPath = join(
    setupStateDir,
    "codebase-memory",
    "1.9.0-00000000-0000-0000-0000-000000000000"
  );
  setupState.managedFragment = createFragment(
    null,
    [],
    setupState.codebaseMemory.installPath,
    "codebase-memory-only",
    false
  );
  writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(setupState));
  const result = await checkCrowUpdates({
    stateDir,
    setupStateDir,
    now: Date.now() + 60_000,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => "1.10.0"
  });
  assert.deepEqual(result.updates.map((update) => update.current), ["1.9.0"]);
});

test("orders managed prerelease identifiers using semantic precedence", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-prerelease-state-"));
  const cases = [
    ["1.0.0-alpha.9", "1.0.0-alpha.10", true],
    ["1.0.0-alpha.10", "1.0.0-alpha.9", false],
    ["1.0.0-rc.1", "1.0.0", true],
    ["1.0.0-alpha.1", "1.0.0-alpha.beta", true],
    ["1.0.0-alpha.beta", "1.0.0-alpha.beta.1", true]
  ];

  for (const [current, latest, updateExpected] of cases) {
    const stateDir = mkdtempSync(join(tmpdir(), "crow-prerelease-check-"));
    const setupState = codebaseOnlyState(setupStateDir);
    setupState.codebaseMemory.version = current;
    setupState.codebaseMemory.installPath = join(
      setupStateDir,
      "codebase-memory",
      `${current}-00000000-0000-0000-0000-000000000000`
    );
    setupState.managedFragment = createFragment(
      null,
      [],
      setupState.codebaseMemory.installPath,
      "codebase-memory-only",
      false
    );
    writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(setupState));

    const result = await checkCrowUpdates({
      stateDir,
      setupStateDir,
      now: Date.now() + 60_000,
      getCurrentVersion: () => "0.11.0",
      getLatestVersion: () => "0.11.0",
      getLatestCodebaseVersion: () => latest
    });
    assert.equal(result.checked, true);
    assert.equal(
      result.updates.some((update) => update.component === "codebaseMemory"),
      updateExpected,
      `${current} -> ${latest}`
    );
  }
});

test("a malformed setup state does not suppress Crow update detection", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-malformed-setup-state-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-malformed-setup-check-"));
  writeFileSync(join(setupStateDir, "state.json"), "{invalid json");
  const result = await checkCrowUpdates({
    stateDir,
    setupStateDir,
    now: Date.now() + 60_000,
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0"
  });
  assert.equal(result.checked, true);
  assert.equal(result.updateAvailable, true);
  assert.match(result.error, /Crow Raven setup state/);
  assert.deepEqual(result.updates.map((update) => update.component), ["crow"]);
});

test("retries a failed managed-component release check after one hour", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-codebase-retry-state-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-codebase-retry-check-"));
  writeFileSync(
    join(setupStateDir, "state.json"),
    JSON.stringify(codebaseOnlyState(setupStateDir))
  );
  const now = Date.now() + 60_000;
  const failed = await checkCrowUpdates({
    stateDir,
    setupStateDir,
    now,
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => {
      throw new Error("registry unavailable");
    }
  });
  assert.equal(failed.checked, true);
  assert.equal(failed.updateAvailable, true);
  assert.equal(failed.notify, true);
  assert.deepEqual(failed.updates.map((update) => update.component), ["crow"]);
  assert.match(failed.error, /codebase-memory-mcp: registry unavailable/);
  assert.equal(markCrowUpdateNotified(stateDir, failed, now), true);

  const retry = await checkCrowUpdates({
    stateDir,
    setupStateDir,
    now: now + 60 * 60 * 1000,
    getCurrentVersion: () => { throw new Error("Crow should not be rechecked on component retry"); },
    getLatestVersion: () => { throw new Error("Crow should not be rechecked on component retry"); },
    getLatestCodebaseVersion: () => "0.11.0"
  });
  assert.equal(retry.checked, true);
  assert.equal(retry.updateAvailable, true);
  assert.deepEqual(retry.updates.map((update) => update.component), ["crow"]);
  assert.equal(retry.notify, false);
});

test("hourly failures do not extend a successful component's daily cache lifetime", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-fixed-retry-deadline-"));
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-fixed-retry-setup-"));
  writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(codebaseOnlyState(setupStateDir)));
  const now = Date.now() + 60_000;
  let crowChecks = 0;
  const options = {
    stateDir,
    setupStateDir,
    getCurrentVersion: () => { crowChecks++; return "0.10.2"; },
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => { throw new Error("registry unavailable"); }
  };
  for (let hour = 0; hour <= 24; hour++) {
    const result = await checkCrowUpdates({ ...options, now: now + hour * 60 * 60 * 1000 });
    assert.equal(result.checked, true);
    assert.match(result.error, /registry unavailable/);
  }
  assert.equal(crowChecks, 2);
  const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
  assert.equal(state.lastCheckedByComponent.crow, new Date(now + 24 * 60 * 60 * 1000).toISOString());
  assert.equal(state.lastCheckedByComponent.codebaseMemory, null);
});

test("changed installed managed versions invalidate successful retry caches", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-changed-install-setup-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-changed-install-check-"));
  const setupState = codebaseOnlyState(setupStateDir);
  writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(setupState));
  const now = Date.now() + 60_000;
  let codebaseLookups = 0;
  const first = await checkCrowUpdates({
    stateDir, setupStateDir, now,
    getCurrentVersion: () => { throw new Error("Crow lookup unavailable"); },
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => { codebaseLookups++; return "0.12.1"; }
  });
  assert.equal(first.checked, true);
  assert.deepEqual(first.versions.codebaseMemory, { current: "0.11.0", latest: "0.12.1" });
  setupState.codebaseMemory = {
    ...setupState.codebaseMemory,
    version: "0.12.0",
    installPath: join(setupStateDir, "codebase-memory", "0.12.0-22222222-2222-2222-2222-222222222222")
  };
  setupState.managedFragment = createFragment(
    null, [], setupState.codebaseMemory.installPath, "codebase-memory-only", false
  );
  writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(setupState));
  const retry = await checkCrowUpdates({
    stateDir, setupStateDir, now: now + 60 * 60 * 1000,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => { codebaseLookups++; return "0.12.1"; }
  });
  assert.equal(retry.checked, true);
  assert.equal(retry.error, undefined);
  assert.equal(codebaseLookups, 2);
  assert.deepEqual(retry.versions.codebaseMemory, { current: "0.12.0", latest: "0.12.1" });
});

test("older v2 retry state without per-component times rechecks successful components", async () => {
  const setupStateDir = mkdtempSync(join(tmpdir(), "crow-old-retry-setup-"));
  const stateDir = mkdtempSync(join(tmpdir(), "crow-old-retry-check-"));
  writeFileSync(join(setupStateDir, "state.json"), JSON.stringify(codebaseOnlyState(setupStateDir)));
  const now = Date.now() + 60_000;
  await checkCrowUpdates({
    stateDir, setupStateDir, now,
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => { throw new Error("registry unavailable"); }
  });
  const path = join(stateDir, "state.json");
  const legacyState = JSON.parse(readFileSync(path, "utf8"));
  delete legacyState.lastCheckedByComponent;
  writeFileSync(path, JSON.stringify(legacyState));
  let crowLookups = 0;
  const retry = await checkCrowUpdates({
    stateDir, setupStateDir, now: now + 60 * 60 * 1000,
    getCurrentVersion: () => { crowLookups++; return "0.10.2"; },
    getLatestVersion: () => "0.11.0",
    getLatestCodebaseVersion: () => "0.11.0"
  });
  assert.equal(retry.checked, true);
  assert.equal(crowLookups, 1);
  assert.deepEqual(retry.updates.map((update) => update.component), ["crow"]);
});

test("migrates Crow-only update state without resetting its daily notice", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-update-state-migration-"));
  const now = Date.now() + 60_000;
  const previousCheck = new Date(now - 25 * 60 * 60 * 1000).toISOString();
  const previousNotice = new Date(now - 60 * 60 * 1000).toISOString();
  writeFileSync(join(stateDir, "state.json"), JSON.stringify({
    schemaVersion: 1,
    hookDecision: "enabled",
    hookDecisionAt: previousCheck,
    lastAttemptAt: previousCheck,
    lastAttemptStatus: "success",
    lastSuccessfulCheckAt: previousCheck,
    currentVersion: "0.10.2",
    latestVersion: "0.11.0",
    lastNotifiedAt: previousNotice,
    lastNotifiedVersion: "0.11.0"
  }));

  const result = await checkCrowUpdates({
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now,
    force: true,
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0"
  });
  assert.equal(result.checked, true);
  assert.equal(result.notify, false);
  const migratedState = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
  assert.equal(migratedState.schemaVersion, 2);
  assert.deepEqual(migratedState.versions.crow, { current: "0.10.2", latest: "0.11.0" });
  assert.equal(migratedState.lastNotifiedVersions.crow, "0.11.0");
  assert.equal(migratedState.lastNotifiedVersions.raven, null);
});

test("retries a failed Crow update check after a short backoff", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-update-retry-"));
  const now = Date.now() + 60_000;
  let currentVersionLookups = 0;

  const failed = await checkCrowUpdates({
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now,
    getCurrentVersion: () => {
      currentVersionLookups++;
      throw new Error("network unavailable");
    },
    getLatestVersion: () => "0.11.0"
  });
  assert.match(failed.error, /network unavailable/);

  const backedOff = await checkCrowUpdates({
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: now + 60 * 60 * 1000 - 1,
    getCurrentVersion: () => {
      currentVersionLookups++;
      return "0.11.0";
    }
  });
  assert.deepEqual(backedOff, { checked: false, reason: "retry-backoff" });
  assert.equal(currentVersionLookups, 1);

  const retry = await checkCrowUpdates({
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: now + 60 * 60 * 1000,
    getCurrentVersion: () => {
      currentVersionLookups++;
      return "0.11.0";
    },
    getLatestVersion: () => "0.11.0"
  });
  assert.equal(retry.checked, true);
  assert.equal(retry.updateAvailable, false);
  assert.equal(currentVersionLookups, 2);
});

test("installs the optional hook once and preserves the user's Copilot hook files", () => {
  const root = mkdtempSync(join(tmpdir(), "crow update hook-"));
  const stateDir = join(root, "state");
  const copilotHome = join(root, "copilot home");
  const hookPath = join(copilotHome, "hooks", "crow-update-notification.json");
  const env = { COPILOT_HOME: copilotHome };

  const initialStatus = run(["update-hook", "status", "--state-dir", stateDir], undefined, env);
  assert.equal(initialStatus.status, 0, initialStatus.stderr);
  assert.equal(JSON.parse(initialStatus.stdout).decision, "pending");

  const unconfirmed = run(["update-hook", "install", "--state-dir", stateDir], undefined, env);
  assert.equal(unconfirmed.status, 1);
  assert.equal(existsSync(hookPath), false);

  const installed = run([
    "update-hook", "install", "--state-dir", stateDir, "--confirm"
  ], undefined, env);
  assert.equal(installed.status, 0, installed.stderr);
  const config = JSON.parse(readFileSync(hookPath, "utf8"));
  assert.deepEqual(config, createCrowUpdateHookConfig(script, stateDir));
  assert.deepEqual(Object.keys(config.hooks), ["userPromptSubmitted", "userPromptTransformed"]);
  assert.match(config.hooks.userPromptSubmitted[0].bash, /"[^"]*crow-raven-setup\.mjs"/);
  assert.match(config.hooks.userPromptSubmitted[0].powershell, /'[^']*crow-raven-setup\.mjs'/);
  assert.match(config.hooks.userPromptSubmitted[0].powershell, /^& '/);
  assert.deepEqual(config.hooks.userPromptSubmitted[0], config.hooks.userPromptTransformed[0]);

  const repeatedInstall = run([
    "update-hook", "install", "--state-dir", stateDir, "--confirm"
  ], undefined, env);
  assert.equal(repeatedInstall.status, 0, repeatedInstall.stderr);
  assert.equal(JSON.parse(repeatedInstall.stdout).alreadyInstalled, true);

  const unconfirmedRemoval = run([
    "update-hook", "remove", "--state-dir", stateDir
  ], undefined, env);
  assert.equal(unconfirmedRemoval.status, 1);
  assert.equal(existsSync(hookPath), true);

  const removed = run([
    "update-hook", "remove", "--state-dir", stateDir, "--confirm"
  ], undefined, env);
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(existsSync(hookPath), false);
  const finalStatus = run(["update-hook", "status", "--state-dir", stateDir], undefined, env);
  assert.equal(JSON.parse(finalStatus.stdout).decision, "declined");
});

test("reports an installed hook with missing opt-in state as recoverable", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-hook-state-recovery-"));
  const stateDir = join(root, "state");
  const hookDir = join(root, "hooks");
  const installArgs = [
    "update-hook", "install",
    "--state-dir", stateDir,
    "--hook-dir", hookDir,
    "--confirm"
  ];
  const installed = run(installArgs);
  assert.equal(installed.status, 0, installed.stderr);
  const hookPath = join(hookDir, "crow-update-notification.json");
  const expectedHook = readFileSync(hookPath, "utf8");
  const statePath = join(stateDir, "state.json");
  const pendingState = JSON.parse(readFileSync(statePath, "utf8"));
  pendingState.hookDecision = "pending";
  pendingState.hookDecisionAt = null;
  writeFileSync(statePath, JSON.stringify(pendingState));

  const pending = run([
    "update-hook", "status", "--state-dir", stateDir, "--hook-dir", hookDir
  ]);
  assert.equal(pending.status, 0, pending.stderr);
  assert.equal(JSON.parse(pending.stdout).decision, "recoverable");

  unlinkSync(statePath);

  const recoverable = run([
    "update-hook", "status", "--state-dir", stateDir, "--hook-dir", hookDir
  ]);
  assert.equal(recoverable.status, 0, recoverable.stderr);
  assert.deepEqual(JSON.parse(recoverable.stdout), {
    decision: "recoverable",
    hookInstalled: true,
    persistedDecision: "pending",
    lastSuccessfulCheckAt: null
  });
  assert.equal(existsSync(statePath), false);

  const restored = run(installArgs);
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(JSON.parse(restored.stdout).alreadyInstalled, true);
  assert.equal(readFileSync(hookPath, "utf8"), expectedHook);
  const restoredStatus = run([
    "update-hook", "status", "--state-dir", stateDir, "--hook-dir", hookDir
  ]);
  assert.equal(JSON.parse(restoredStatus.stdout).decision, "enabled");

  const eventResult = await handleUpdateHookEvent({
    hook_event_name: "UserPromptSubmit",
    session_id: "recovered-hook-session",
    prompt: "Check for updates."
  }, {
    stateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: Date.now() + 60_000,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0"
  });
  assert.equal(eventResult.checkResult.checked, true);
});

test("refuses to overwrite a conflicting Copilot hook file", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-update-hook-conflict-"));
  const stateDir = join(root, "state");
  const hookDir = join(root, "hooks");
  const hookPath = join(hookDir, "crow-update-notification.json");
  const original = JSON.stringify({ hooks: { userPromptSubmitted: [] } });
  mkdirSync(hookDir, { recursive: true });
  writeFileSync(hookPath, original);

  const status = run(["update-hook", "status", "--state-dir", stateDir, "--hook-dir", hookDir]);
  assert.equal(status.status, 0, status.stderr);
  const conflict = JSON.parse(status.stdout);
  assert.equal(conflict.decision, "conflicting");
  assert.equal(conflict.hookInstalled, false);
  const unapproved = run([
    "update-hook", "replace", "--state-dir", stateDir, "--hook-dir", hookDir,
    "--hook-sha256", conflict.hookSha256
  ]);
  assert.notEqual(unapproved.status, 0);
  assert.equal(readFileSync(hookPath, "utf8"), original);
  const stale = run([
    "update-hook", "replace", "--state-dir", stateDir, "--hook-dir", hookDir,
    "--hook-sha256", "a".repeat(64), "--confirm"
  ]);
  assert.notEqual(stale.status, 0);
  assert.equal(readFileSync(hookPath, "utf8"), original);

  const result = run([
    "update-hook", "install",
    "--state-dir", stateDir,
    "--hook-dir", hookDir,
    "--confirm"
  ]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /different content and was left unchanged/);
  assert.equal(readFileSync(hookPath, "utf8"), original);

  const replaced = run([
    "update-hook", "replace", "--state-dir", stateDir, "--hook-dir", hookDir,
    "--hook-sha256", conflict.hookSha256, "--confirm"
  ]);
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(readFileSync(JSON.parse(replaced.stdout).backupPath, "utf8"), original);
  assert.equal(JSON.parse(run([
    "update-hook", "status", "--state-dir", stateDir, "--hook-dir", hookDir
  ]).stdout).decision, "enabled");
});

test("hook status surfaces read errors rather than reporting a conflict", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-unreadable-hook-"));
  const hookDir = join(root, "hooks");
  mkdirSync(join(hookDir, "crow-update-notification.json"), { recursive: true });
  const result = run(["update-hook", "status", "--state-dir", join(root, "state"), "--hook-dir", hookDir]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EISDIR|illegal operation on a directory|permission denied/i);
  assert.doesNotMatch(result.stdout, /"decision": "conflicting"/);
});

test("delivers update reminders using Local and Copilot CLI hook output formats", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-update-hook-output-"));
  const localStateDir = join(root, "local-state");
  const cliStateDir = join(root, "cli-state");
  for (const [stateDir, hookDir] of [
    [localStateDir, join(root, "local-hooks")],
    [cliStateDir, join(root, "cli-hooks")]
  ]) {
    const installed = run([
      "update-hook", "install",
      "--state-dir", stateDir,
      "--hook-dir", hookDir,
      "--confirm"
    ]);
    assert.equal(installed.status, 0, installed.stderr);
  }

  const localNow = Date.now() + 60_000;
  const local = await handleUpdateHookEvent({
    hook_event_name: "UserPromptSubmit",
    session_id: "local-session",
    prompt: "What changed?"
  }, {
    stateDir: localStateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: localNow,
    getCrowInstallSelector: () => "bcgov/crow",
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0"
  });
  assert.match(local.output.systemMessage, /Crow update available/);
  assert.match(local.output.systemMessage, /apm install 'bcgov\/crow#stable'/);
  assert.match(local.output.systemMessage, /apm update --global --target copilot/);
  assert.equal(local.output.systemMessage.match(/apm update --global --target copilot/g).length, 1);
  assert.doesNotMatch(local.output.systemMessage, /run two native update passes/);
  assert.match(local.output.hookSpecificOutput.additionalContext, /Tell the user/);
  assert.equal(markCrowUpdateNotified(localStateDir, local.checkResult, localNow), true);

  let submittedLookups = 0;
  const submitted = await handleUpdateHookEvent({
    sessionId: "cli-session",
    prompt: "What changed?"
  }, {
    stateDir: cliStateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: localNow,
    getCurrentVersion: () => {
      submittedLookups++;
      return "0.10.2";
    }
  });
  assert.deepEqual(submitted.output, {});
  assert.equal(submitted.checkResult, null);
  assert.equal(submittedLookups, 0);

  const transformed = await handleUpdateHookEvent({
    sessionId: "cli-session",
    prompt: "What changed?",
    transformedPrompt: "What changed?"
  }, {
    stateDir: cliStateDir,
    getConfiguredUpdateVersions: noManagedUpdateVersions,
    now: localNow,
    getCrowInstallSelector: () => "bcgov/crow",
    getCurrentVersion: () => "0.10.2",
    getLatestVersion: () => "0.11.0"
  });
  assert.match(transformed.output.modifiedTransformedPrompt, /Crow update available/);
  assert.match(transformed.progress.message, /Crow update available: installed v0\.10\.2; latest v0\.11\.0/);
  assert.match(transformed.progress.message, /apm install 'bcgov\/crow#stable'/);
  assert.equal(markCrowUpdateNotified(cliStateDir, transformed.checkResult, localNow), true);
});

test("legacy selectors and root coexistence require two native update passes", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-collection-update-reminder-"));
  for (const selector of [
    "bcgov/crow/collections/starter-package",
    "bcgov/crow/collections/security-remediation",
    "bcgov/crow"
  ]) {
    const selectorName = selector.split("/").at(-1);
    const stateDir = join(root, selectorName, "state");
    const hookDir = join(root, selectorName, "hooks");
    const installed = run([
      "update-hook", "install",
      "--state-dir", stateDir,
      "--hook-dir", hookDir,
      "--confirm"
    ]);
    assert.equal(installed.status, 0, installed.stderr);

    const now = Date.now() + 60_000;
    const result = await handleUpdateHookEvent({
      hook_event_name: "UserPromptSubmit",
      session_id: `${selectorName}-session`,
      prompt: "What updates are available?"
    }, {
      stateDir,
      getConfiguredUpdateVersions: noManagedUpdateVersions,
      now,
      getCrowInstallSelector: () => selector,
      getCrowUpdatePasses: () => 2,
      getCurrentVersion: () => "0.10.2",
      getLatestVersion: () => "0.11.0"
    });
    assert.ok(
      result.output.systemMessage.includes(
        "apm install 'bcgov/crow#stable' --global --target copilot"
      )
    );
    assert.ok(result.output.systemMessage.includes(`detected selector is \`${selector}\``));
    if (selector !== "bcgov/crow") {
      assert.ok(!result.output.systemMessage.includes(`apm install '${selector}#stable'`));
    }
    assert.match(result.output.systemMessage, /After confirmation/);
    assert.match(result.output.systemMessage, /Selectors are not automatically rewritten/);
    assert.match(result.output.systemMessage, /while any legacy selector remains/);
    assert.match(result.output.systemMessage, /run two native update passes/);
    assert.equal(result.output.systemMessage.match(/apm update --global --target copilot/g).length, 2);
    assert.match(result.output.systemMessage, /first refreshes wrapper metadata; the second resolves/);
    assert.match(result.output.systemMessage, /first-pass refresh is not migration success/);
    assert.match(result.output.systemMessage, /not an update pass and does not remove legacy selector entries/);
    assert.match(result.output.systemMessage, /Full-package uninstall removes Crow content needed by aliases too/);
    assert.match(result.output.systemMessage, /must preserve unrelated human-owned files/);
    assert.match(result.output.systemMessage, /Exact tags and archives need an explicit version\/ref change/);
    assert.match(result.output.systemMessage, /No update was installed automatically/);
    assert.equal(markCrowUpdateNotified(stateDir, result.checkResult, now), true);
  }
});

test("notifies about configured Raven and codebase-memory updates during agent use", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-managed-update-hook-"));
  const setupStateDir = join(root, "custom Raven state");
  const updateStateDir = join(root, "update state");
  const hookDir = join(root, "hooks");
  mkdirSync(setupStateDir, { recursive: true });
  writeFileSync(
    join(setupStateDir, "state.json"),
    JSON.stringify(bundledRavenState(setupStateDir))
  );
  const installed = run([
    "update-hook", "install",
    "--state-dir", updateStateDir,
    "--setup-state-dir", setupStateDir,
    "--hook-dir", hookDir,
    "--confirm"
  ]);
  assert.equal(installed.status, 0, installed.stderr);
  const hookConfig = JSON.parse(readFileSync(join(hookDir, "crow-update-notification.json"), "utf8"));
  assert.match(hookConfig.hooks.userPromptSubmitted[0].bash, /--setup-state-dir ".*custom Raven state"/);
  assert.match(
    hookConfig.hooks.userPromptSubmitted[0].powershell,
    /--setup-state-dir '.*custom Raven state'/
  );

  const now = Date.now() + 60_000;
  const result = await handleUpdateHookEvent({
    hook_event_name: "UserPromptSubmit",
    session_id: "managed-release-session",
    prompt: "What updates are available?"
  }, {
    stateDir: updateStateDir,
    setupStateDir,
    now,
    getCurrentVersion: () => "0.11.0",
    getLatestVersion: () => "0.11.0",
    getLatestRavenVersion: () => "0.2.0",
    getLatestCodebaseVersion: () => "0.12.0"
  });
  assert.match(result.output.systemMessage, /Raven v0\.1\.0 -> v0\.2\.0/);
  assert.match(result.output.systemMessage, /codebase-memory-mcp v0\.11\.0 -> v0\.12\.0/);
  assert.match(result.output.systemMessage, /Crow Raven Setup Agent/);
  assert.doesNotMatch(result.output.systemMessage, /apm install/);
  assert.equal(markCrowUpdateNotified(updateStateDir, result.checkResult, now), true);
});

test("validates GitHub's latest Crow release before accepting its version", async () => {
  let requestedUrl;
  const version = await latestCrowVersion(async (url, options) => {
    requestedUrl = url;
    assert.equal(options.headers["User-Agent"], "bcgov-crow-update-check");
    return {
      ok: true,
      status: 200,
      json: async () => ({ tag_name: "v0.12.3", draft: false, prerelease: false })
    };
  });
  assert.equal(requestedUrl, "https://api.github.com/repos/bcgov/crow/releases/latest");
  assert.equal(version, "0.12.3");
  await assert.rejects(
    latestCrowVersion(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ tag_name: "v0.12.3-rc.1", draft: false, prerelease: true })
    })),
    /stable Crow release/
  );
});

test("resolves the installed root content version for the full package and collections", () => {
  for (const selector of [
    "bcgov/crow",
    "bcgov/crow/collections/starter-package",
    "bcgov/crow/collections/security-remediation"
  ]) {
    const root = mkdtempSync(join(tmpdir(), "crow-apm-selector-"));
    const manifestPath = join(root, "apm.yml");
    writeFileSync(manifestPath, [
      "name: test-global",
      "dependencies:",
      "  apm:",
      `    - ${selector}#v0.10.2`,
      "  mcp: []"
    ].join("\n"));
    let apmCalls = 0;
    const installed = resolveInstalledCrowPackage({
      manifestPath,
      scriptPath: script,
      runApm: (args) => {
        apmCalls++;
        assert.deepEqual(args, ["view", selector, "--global"]);
        return {
          status: 0,
          stdout: "Name: installed-crow-package\nVersion: 0.10.2",
          stderr: "",
          error: null
        };
      }
    });
    assert.equal(installed.selector, selector);
    assert.equal(installed.updatePasses, selector === "bcgov/crow" ? 1 : 2);
    const plugin = JSON.parse(readFileSync(
      new URL("../../../../.github/plugin/plugin.json", import.meta.url),
      "utf8"
    ));
    assert.equal(installed.version, plugin.version);
    assert.equal(apmCalls, 0);
  }
});

test("resolves a Crow collection from its APM repository path", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-apm-collection-path-"));
  const manifestPath = join(root, "apm.yml");
  const selector = "bcgov/crow/collections/starter-package";
  writeFileSync(manifestPath, [
    "name: test-global",
    "dependencies:",
    "  apm:",
    "    - git: https://github.com/bcgov/crow.git",
    "      path: collections/starter-package",
    "      ref: v0.10.2",
    "  mcp: []"
  ].join("\n"));
  const rootMetadata = join(root, "apm_modules", "bcgov", "crow", ".github", "plugin");
  mkdirSync(rootMetadata, { recursive: true });
  writeFileSync(join(rootMetadata, "plugin.json"), JSON.stringify({
    name: "bcgov-crow", version: "0.10.2"
  }));

  const installed = resolveInstalledCrowPackage({
    manifestPath,
    scriptPath: join(root, "installed", "scripts", "crow-raven-setup.mjs"),
    runApm: () => assert.fail("Wrapper metadata must not determine the installed root version")
  });
  assert.deepEqual(installed, { version: "0.10.2", selector, updatePasses: 2 });
});

test("an interrupted legacy update stays actionable until installed root content is verified", async () => {
  for (const selector of [
    "bcgov/crow/collections/starter-package",
    "bcgov/crow/collections/security-remediation"
  ]) {
    const root = mkdtempSync(join(tmpdir(), "crow-interrupted-update-"));
    try {
      const stateDir = join(root, "state");
      const manifestPath = join(root, "apm.yml");
      const installedRoot = join(root, "installed");
      const pluginPath = join(installedRoot, ".github", "plugin", "plugin.json");
      const scriptPath = join(installedRoot, ".apm", "skills", "crow-raven-setup", "scripts", "crow-raven-setup.mjs");
      mkdirSync(join(installedRoot, ".github", "plugin"), { recursive: true });
      writeFileSync(pluginPath, JSON.stringify({ name: "bcgov-crow", version: "0.18.1" }));
      writeFileSync(manifestPath, `dependencies:\n  apm:\n    - ${selector}#stable\n`);
      const installed = run([
        "update-hook", "install", "--state-dir", stateDir,
        "--hook-dir", join(root, "hooks"), "--confirm"
      ]);
      assert.equal(installed.status, 0, installed.stderr);
      const options = {
        stateDir,
        force: true,
        now: Date.now() + 60_000,
        getConfiguredUpdateVersions: noManagedUpdateVersions,
        getLatestVersion: () => "0.19.0",
        resolveInstalledCrowPackage: () => resolveInstalledCrowPackage({
          manifestPath,
          scriptPath,
          runApm: () => ({
            status: 0, stdout: "Version: 0.19.0", stderr: "", error: null
          })
        })
      };
      const event = { hook_event_name: "UserPromptSubmit", prompt: "Check updates" };
      const interrupted = await handleUpdateHookEvent(event, options);
      assert.equal(interrupted.checkResult.current, "0.18.1");
      assert.match(interrupted.output.systemMessage, /Crow update available/);
      assert.match(interrupted.output.systemMessage, /run two native update passes/);
      assert.equal(markCrowUpdateNotified(stateDir, interrupted.checkResult, options.now), true);

      unlinkSync(pluginPath);
      const missing = await handleUpdateHookEvent(event, options);
      assert.equal(missing.checkResult.checked, false);
      assert.match(missing.output.systemMessage, /root content could not be verified/);
      assert.match(missing.output.systemMessage, /run both native update passes/);
      const incompleteState = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
      assert.equal(incompleteState.lastAttemptStatus, "failed");
      assert.equal(incompleteState.lastCheckedByComponent.crow, null);

      const rootMetadata = join(root, "apm_modules", "bcgov", "crow", ".github", "plugin");
      mkdirSync(rootMetadata, { recursive: true });
      writeFileSync(join(rootMetadata, "plugin.json"), JSON.stringify({
        name: "bcgov-crow", version: "0.19.0"
      }));
      const completed = await handleUpdateHookEvent(event, options);
      assert.equal(completed.checkResult.current, "0.19.0");
      assert.equal(completed.checkResult.updateAvailable, false);
      assert.deepEqual(completed.output, {});
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("canonical-root detection does not hide remaining legacy selectors", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-root-alias-coexistence-"));
  try {
    const manifestPath = join(root, "apm.yml");
    writeFileSync(manifestPath, "dependencies:\n  apm:\n    - bcgov/crow#stable\n    - bcgov/crow/collections/starter-package#stable\n");
    const installed = resolveInstalledCrowPackage({ manifestPath, scriptPath: script });
    assert.equal(installed.selector, "bcgov/crow");
    assert.equal(installed.updatePasses, 2);
    writeFileSync(manifestPath, "dependencies:\n  apm:\n    - bcgov/crow/collections/starter-package#stable\n    - bcgov/crow/collections/security-remediation#stable\n");
    const aliases = resolveInstalledCrowPackage({ manifestPath, scriptPath: script });
    assert.equal(aliases.selector, "bcgov/crow/collections/starter-package");
    assert.equal(aliases.updatePasses, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("validates the latest Raven release and codebase-memory registry version", async () => {
  let ravenUrl;
  const ravenVersion = await latestRavenVersion(async (url, options) => {
    ravenUrl = url;
    assert.equal(options.headers["User-Agent"], "bcgov-crow-update-check");
    return {
      ok: true,
      status: 200,
      json: async () => ({ tag_name: "v0.2.0", draft: false, prerelease: false })
    };
  });
  assert.equal(ravenUrl, "https://api.github.com/repos/bcgov/raven/releases/latest");
  assert.equal(ravenVersion, "0.2.0");
  await assert.rejects(
    latestRavenVersion(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ tag_name: "v0.2.0-rc.1", draft: false, prerelease: true })
    })),
    /stable Raven release/
  );

  let registryUrl;
  const codebaseVersion = await fetchLatestCodebaseVersion(async (url, options) => {
    registryUrl = url;
    assert.ok(options.signal);
    return {
      ok: true,
      status: 200,
      json: async () => ({ version: "1.2.3" })
    };
  }, 5000);
  assert.equal(registryUrl, "https://registry.npmjs.org/codebase-memory-mcp/latest");
  assert.equal(codebaseVersion, "1.2.3");
  await assert.rejects(
    fetchLatestCodebaseVersion(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: "not-semver" })
    }), 5000),
    /invalid codebase-memory-mcp version/
  );
});

test("status reports an unconfigured custom state directory", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const result = run(["status", "--state-dir", stateDir]);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.configured, false);
  assert.equal(output.stateDir, stateDir);
});

test("setup requires explicit confirmation before prerequisite or network work", () => {
  const result = run(["setup", "--plan", "not-used.json"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires --confirm/);
});

test("status reconciles the generated fragment from authoritative state", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const state = codebaseOnlyState(stateDir);
  writeFileSync(
    join(stateDir, "state.json"),
    JSON.stringify(state)
  );
  writeFileSync(join(stateDir, "mcp-fragment.json"), JSON.stringify({ mcpServers: {} }));
  const result = run(["status", "--state-dir", stateDir]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    JSON.parse(readFileSync(join(stateDir, "mcp-fragment.json"), "utf8")),
    state.managedFragment
  );
});

test("status rejects injected managed fragment commands", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const state = codebaseOnlyState(stateDir);
  state.managedFragment.mcpServers.injected = {
    command: process.execPath,
    args: ["malicious.js"]
  };
  writeFileSync(join(stateDir, "state.json"), JSON.stringify(state));
  const result = run(["status", "--state-dir", stateDir]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /state is malformed|unmanaged paths or fragment commands/);
});

test("Windows status retains legacy snapshots and validates module-isolated onboarding entries",
  { skip: process.platform !== "win32" }, () => {
    const root = mkdtempSync(join(tmpdir(), "crow-module-state-"));
    try {
      const state = bundledRavenState(root);
      state.previous = structuredClone(state);
      delete state.previous.previous;
      delete state.previous.managedFragment.mcpServers.jira.env;
      const config = join(root, "mcp-config.json");
      const progress = readProgress(root, state);
      progress.clients[config] = {
        installationKey: installationKey(state), entries: state.managedFragment.mcpServers, proofs: {}
      };
      saveProgress(root, progress);
      assert.deepEqual(readProgress(root, state).clients, progress.clients);
      const path = join(root, "state.json");
      writeFileSync(path, JSON.stringify(state));
      const current = run(["status", "--state-dir", root]);
      assert.equal(current.status, 0, current.stderr);
      delete state.managedFragment.mcpServers.jira.env;
      writeFileSync(path, JSON.stringify(state));
      const legacy = run(["status", "--state-dir", root]);
      assert.equal(legacy.status, 0, legacy.stderr);
      state.managedFragment.mcpServers.jira.env = { PSModulePath: "custom" };
      writeFileSync(path, JSON.stringify(state));
      const modified = run(["status", "--state-dir", root]);
      assert.notEqual(modified.status, 0);
      assert.match(modified.stderr, /unmanaged paths or fragment commands/);
      progress.clients[config].entries.jira.env = { PSModulePath: "", CUSTOM: "override" };
      saveProgress(root, progress);
      assert.throws(() => readProgress(root, state), /client-activation state is malformed/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

test("status rejects partial state with a documented schema error", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  writeFileSync(join(stateDir, "state.json"), JSON.stringify({
    schemaVersion: 1,
    selectedServers: [],
    managedFragment: { mcpServers: {} }
  }));
  const result = run(["status", "--state-dir", stateDir]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /state is malformed or has an unsupported schema/);
  assert.doesNotMatch(result.stderr, /TypeError/);
});

test("status recovers an interrupted uncommitted promotion", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  writeFileSync(
    join(stateDir, "state.json"),
    JSON.stringify(codebaseOnlyState(stateDir))
  );
  const installPath = join(stateDir, "codebase-memory", "0.11.0-new-generation");
  const stagingPath = `${installPath}.staging-1234`;
  const runtimePath = join(stateDir, "versions", "0.1.0-win32-x64-new-generation");
  const runtimeStagingPath = `${runtimePath}.staging-1234`;
  const extractionPath = `${runtimePath}.extract-1234`;
  const archivePath = `${runtimePath}.download-1234.tar.gz`;
  mkdirSync(installPath, { recursive: true });
  mkdirSync(stagingPath);
  mkdirSync(runtimePath, { recursive: true });
  mkdirSync(runtimeStagingPath);
  mkdirSync(extractionPath);
  writeFileSync(archivePath, "partial archive");
  writeFileSync(join(stateDir, "pending-promotion.json"), JSON.stringify({
    schemaVersion: 1,
    codebaseMemory: { stagingPath, installPath },
    raven: { stagingPath: runtimeStagingPath, runtimePath },
    temporaryPaths: [extractionPath, archivePath]
  }));

  const result = run(["status", "--state-dir", stateDir]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(installPath), false);
  assert.equal(existsSync(stagingPath), false);
  assert.equal(existsSync(runtimePath), false);
  assert.equal(existsSync(runtimeStagingPath), false);
  assert.equal(existsSync(extractionPath), false);
  assert.equal(existsSync(archivePath), false);
  assert.equal(existsSync(join(stateDir, "pending-promotion.json")), false);
});

test("plan supports an explicit codebase-memory-only selection", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const result = run([
    "plan",
    "--no-raven",
    "--codebase-memory-version", "0.11.0",
    "--state-dir", stateDir
  ]);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.delivery, "codebase-memory-only");
  assert.equal(plan.raven, null);
  assert.deepEqual(plan.selectedServers, []);
  assert.equal(plan.commands.length, process.platform === "win32" ? 2 : 1);
  if (process.platform === "win32") {
    assert.ok(plan.commands[0].args.includes("--ignore-scripts"));
    assert.match(plan.commands[1].note, /120000ms candidate timeout/);
  }
  assert.match(plan.codebaseMemory.installPath, /0\.11\.0-[0-9a-f-]{36}$/);
});

test("Windows installer preserves the 0.13.0 upstream timeout and restores legacy timeout adjustments", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-installer-timeout-"));
  const packagePath = join(root, "node_modules", "codebase-memory-mcp");
  const installerPath = join(packagePath, "install.js");
  mkdirSync(packagePath, { recursive: true });
  try {
    for (const [literal, expected] of [["300_000", 300000], ["15_000", 120000], ["300000", 300000]]) {
      const original = `const CANDIDATE_TIMEOUT_MS = ${literal};\r\n// n\u0313-\u14c4-\u00e9-e\u0301-\ud83d\udc26\r\n`;
      writeFileSync(installerPath, original);
      runCodebaseWindowsInstaller(root, (command, args, options) => {
        assert.equal(command, process.execPath);
        assert.deepEqual(args, [installerPath]);
        assert.equal(options.cwd, packagePath);
        assert.equal(options.shell, false);
        assert.equal(options.timeout, 600000);
        const effective = readFileSync(installerPath, "utf8").match(/CANDIDATE_TIMEOUT_MS = ([\d_]+);/)[1];
        assert.equal(Number(effective.replaceAll("_", "")), expected);
        return { status: 0 };
      });
      assert.equal(readFileSync(installerPath, "utf8"), original);
      assert.throws(() => runCodebaseWindowsInstaller(root, () => {
        throw new Error("synthetic process launch failure");
      }), /synthetic process launch failure/);
      assert.equal(readFileSync(installerPath, "utf8"), original);
    }
    const receipt = join(root, "installer-receipt.json");
    const executable = `const CANDIDATE_TIMEOUT_MS = 300_000;\nrequire("node:fs").writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({ timeout: CANDIDATE_TIMEOUT_MS }));\n`;
    writeFileSync(installerPath, executable);
    runCodebaseWindowsInstaller(root);
    assert.deepEqual(JSON.parse(readFileSync(receipt, "utf8")), { timeout: 300000 });
    assert.equal(readFileSync(installerPath, "utf8"), executable);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Windows installer failures retain original bytes and reject unknown timeout contracts", () => {
  const root = mkdtempSync(join(tmpdir(), "crow-installer-failure-"));
  const packagePath = join(root, "node_modules", "codebase-memory-mcp");
  const installerPath = join(packagePath, "install.js");
  mkdirSync(packagePath, { recursive: true });
  try {
    for (const [literal, result, message] of [
      ["15_000", "{ status: 7 }", /exited with code 7/],
      ["15_000", "{ error: { code: 'ETIMEDOUT' } }", /10-minute setup timeout/],
      ["15_000", "{ error: { code: 'ENOENT', message: 'synthetic missing executable' } }", /synthetic missing executable/],
      ["getTimeout()", "{ status: 0 }", /unsupported candidate-timeout contract/],
      ["0", "{ status: 0 }", /unsupported candidate-timeout contract/],
      ["9007199254740992", "{ status: 0 }", /unsupported candidate-timeout contract/]
    ]) {
      const original = `const CANDIDATE_TIMEOUT_MS = ${literal};\n`;
      writeFileSync(installerPath, original);
      const code = `import { runCodebaseWindowsInstaller } from ${JSON.stringify(new URL("./crow-raven-setup.mjs", import.meta.url).href)};
runCodebaseWindowsInstaller(${JSON.stringify(root)}, () => (${result}));`;
      const child = spawnSync(process.execPath, ["--input-type=module", "-e", code],
        { encoding: "utf8", windowsHide: true });
      assert.equal(child.status, 1, child.stderr);
      assert.match(child.stderr, message);
      assert.equal(readFileSync(installerPath, "utf8"), original);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("plan resolves the latest codebase-memory release unless an exact version was requested", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-memory-resolution-"));
  try {
    for (const requested of [null, "0.13.0"]) {
      const args = ["plan", "--no-raven", "--state-dir", stateDir,
        ...(requested ? ["--codebase-memory-version", requested] : [])];
      const code = `import assert from "node:assert/strict";
let lookups = 0;
globalThis.fetch = async (url) => {
  assert.equal(url, "https://registry.npmjs.org/codebase-memory-mcp/latest");
  lookups++;
  return { ok: true, json: async () => ({ version: "0.13.1" }) };
};
process.argv = [process.execPath, ${JSON.stringify(script)}, ...${JSON.stringify(args)}];
await import(${JSON.stringify(new URL("./crow-raven-setup.mjs", import.meta.url).href)});
assert.equal(lookups, ${requested ? 0 : 1});`;
      const result = spawnSync(process.execPath, ["--input-type=module", "-e", code],
        { encoding: "utf8", windowsHide: true });
      assert.equal(result.status, 0, result.stderr);
      const plan = JSON.parse(result.stdout);
      const expected = requested || "0.13.1";
      assert.equal(plan.codebaseMemory.version, expected);
      assert.ok(plan.commands[0].args.includes(`codebase-memory-mcp@${expected}`));
    }
  } finally { rmSync(stateDir, { recursive: true, force: true }); }
});

test("plan requires an explicit Raven or no-Raven choice", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const result = run([
    "plan",
    "--codebase-memory-version", "0.11.0",
    "--state-dir", stateDir
  ]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /explicitly select --no-raven/);
});

test("plan stages Raven builds in a generation-specific directory", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const revision = "a".repeat(40);
  const result = run([
    "plan",
    "--servers", "jira",
    "--delivery", "source",
    "--raven-ref", revision,
    "--codebase-memory-version", "0.11.0",
    "--state-dir", stateDir
  ]);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.match(plan.raven.runtimePath, new RegExp(`${revision}-[0-9a-f-]{36}$`));
  assert.equal(plan.commands.length, process.platform === "win32" ? 6 : 5);
  assert.equal(plan.commands[0].args.at(-1), `${plan.raven.runtimePath}.staging-<pid>`);
  assert.equal(plan.commands[2].cwd, `${plan.raven.runtimePath}.staging-<pid>`);
});

test("Raven release metadata reconciles reviewed servers and native launchers", () => {
  const version = "0.1.0";
  const platform = `${process.platform}-${process.arch}`;
  const manifest = {
    schemaVersion: 1,
    suiteVersion: version,
    sourceRepository: ravenRepositoryUrl,
    sourceCommit: "a".repeat(40),
    platform,
    nodeVersion: "24.21.0",
    protocolCompatibility: "MCP over stdio",
    archive: `raven-${version}-${platform}.tar.gz`,
    archiveSha256: "b".repeat(64),
    catalog: "server-catalog.json",
    catalogSha256: "c".repeat(64),
    smokeTests: { status: "passed", startedServerCount: 17 }
  };
  const releasedCatalog = {
    schemaVersion: 1,
    suiteVersion: version,
    nodeVersion: "24.21.0",
    protocolCompatibility: "MCP over stdio",
    supportedPlatforms: [platform],
    servers: Array.from({ length: 17 }, (_, index) => ({
      id: index === 0 ? "jira" : `server-${index}`,
      package: index === 0 ? "@bcgov/raven-jira" : `@bcgov/raven-server-${index}`,
      launcher: index === 0 ? "raven-jira" : `raven-server-${index}`,
      entrypoint: index === 0 ? "packages/jira/dist/index.js" : `packages/server-${index}/dist/index.js`,
      packageVersion: "0.1.0",
      access: "read-write"
    }))
  };
  validateReleaseManifest(manifest, version, platform);
  validateReleaseCatalog(releasedCatalog, manifest);
  const reviewed = [{
    id: "jira",
    group: "atlassian",
    description: "Jira",
    entrypoint: "packages/jira/dist/index.js",
    packageVersion: "0.1.0",
    access: "read-write"
  }];
  const selected = releasedServers(reviewed, releasedCatalog);
  assert.equal(selected[0].launcher, "raven-jira");

  const root = mkdtempSync(join(tmpdir(), "crow-raven-release-"));
  const codebase = join(root, "codebase");
  const runtime = join(root, "raven");
  const codebaseEntrypoint = join(codebase, "node_modules", "codebase-memory-mcp", "bin.js");
  const launcher = join(runtime, "bin", process.platform === "win32" ? "raven-jira.cmd" : "raven-jira");
  mkdirSync(join(codebase, "node_modules", "codebase-memory-mcp"), { recursive: true });
  mkdirSync(join(runtime, "bin"), { recursive: true });
  writeFileSync(codebaseEntrypoint, "");
  writeFileSync(launcher, "");
  const fragment = createFragment(runtime, selected, codebase, "bundled-release");
  assert.deepEqual(fragment.mcpServers.jira, {
    command: launcher, args: [], ...(process.platform === "win32" ? { env: { PSModulePath: "" } } : {})
  });
  assert.equal(Object.hasOwn(fragment.mcpServers["codebase-memory-mcp"], "env"), false);
  const invocation = startupInvocation(launcher, []);
  if (process.platform === "win32") {
    assert.equal(invocation.command, process.env.ComSpec);
    assert.deepEqual(invocation.args, ["/d", "/s", "/c", "call", launcher]);
    const spacedDirectory = join(root, "path with spaces");
    const smokeLauncher = join(spacedDirectory, "raven-smoke.cmd");
    mkdirSync(spacedDirectory);
    writeFileSync(smokeLauncher, "@exit /b 0\r\n");
    const smokeInvocation = startupInvocation(smokeLauncher, []);
    const smoke = spawnSync(smokeInvocation.command, smokeInvocation.args);
    assert.equal(smoke.status, 0, smoke.error?.message);
  } else {
    assert.deepEqual(invocation, { command: launcher, args: [] });
  }
});

test("Crow's reviewed catalog accepts Raven v0.4.0 release contracts", () => {
  const catalog = JSON.parse(readFileSync(new URL("../resources/raven-servers.json", import.meta.url), "utf8"));
  for (const server of catalog.servers) {
    assert.equal(server.packageVersion, "0.4.0", server.id);
  }

  const ado = catalog.servers.find((server) => server.id === "ado");
  assert.ok(ado);
  const releasedCatalog = {
    servers: [{
      id: "ado",
      package: "@nrs/ado-mcp",
      launcher: "raven-ado",
      entrypoint: "packages/ado-mcp/dist/index.js",
      packageVersion: "0.4.0",
      access: "read-write"
    }]
  };
  assert.equal(releasedServers([ado], releasedCatalog)[0].launcher, "raven-ado");
});

test("Windows taskkill errors are ignored only when reported processes have exited", () => {
  const result = {
    status: 1,
    stderr: "ERROR: The process with PID 26724 (child process of PID 26648) could not be terminated.\n" +
      "Reason: There is no running instance of the task."
  };
  const checkedPids = [];
  assert.equal(
    taskkillTerminationError(result, 26648, (pid) => {
      checkedPids.push(pid);
      return false;
    }),
    null
  );
  assert.deepEqual(checkedPids, [26648, 26724]);
  assert.match(
    taskkillTerminationError(result, 26648, (pid) => pid === 26724),
    /There is no running instance of the task/
  );
});

test("Windows taskkill root-not-found errors are ignored only when the root has exited", () => {
  const result = {
    status: 1,
    stderr: 'ERROR: The process "26648" not found.'
  };
  const checkedPids = [];
  assert.equal(
    taskkillTerminationError(result, 26648, (pid) => {
      checkedPids.push(pid);
      return false;
    }),
    null
  );
  assert.deepEqual(checkedPids, [26648]);
  assert.match(
    taskkillTerminationError(result, 26648, (pid) => pid === 26648),
    /The process "26648" not found/
  );
});

test("runtime tree digest detects generated and launcher changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-raven-tree-"));
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin", "raven-test"), "launcher");
  mkdirSync(join(root, "packages"));
  writeFileSync(join(root, "packages", "server.js"), "compiled");
  const original = await sha256Tree(root);
  writeFileSync(join(root, "packages", "server.js"), "modified");
  assert.notEqual(await sha256Tree(root), original);
});

test("Windows startup verification terminates the launcher process tree", {
  skip: process.platform !== "win32"
}, async () => {
  const root = mkdtempSync(join(tmpdir(), "crow-raven-process-tree-"));
  const pidPath = join(root, "child.pid");
  const launcher = join(root, "raven-tree.cmd");
  writeFileSync(
    launcher,
    `@"${process.execPath}" -e "require('fs').writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)" "${pidPath}"\r\n`
  );
  await verifyStartup("Windows process-tree fixture", launcher, [], root);
  const childPid = Number(readFileSync(pidPath, "utf8"));
  assert.throws(() => process.kill(childPid, 0));
});

test("setup rejects a future-dated plan", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "crow-raven-test-"));
  const planPath = join(stateDir, "pending-plan.json");
  const serverCatalog = {
    schemaVersion: 1,
    protocolCompatibility: "MCP over stdio",
    dependencySemantics: "none",
    servers: []
  };
  writeFileSync(planPath, JSON.stringify({
    schemaVersion: 1,
    action: "setup",
    createdAt: new Date(Date.now() + 60_000).toISOString(),
    delivery: "codebase-memory-only",
    stateDir,
    raven: null,
    codebaseMemory: {
      version: "0.11.0",
      installPath: join(
        stateDir,
        "codebase-memory",
        "0.11.0-00000000-0000-0000-0000-000000000000"
      )
    },
    selectedServers: [],
    serverCatalog: {
      sha256: createHash("sha256").update(JSON.stringify(serverCatalog)).digest("hex"),
      ...serverCatalog
    }
  }));
  const result = run([
    "setup",
    "--plan", planPath,
    "--plan-sha256", "0".repeat(64),
    "--confirm"
  ]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /timestamp is invalid or outside the 24-hour confirmation window/);
});

test("catalog has unique IDs, safe entrypoints, and selection metadata", () => {
  const catalog = JSON.parse(readFileSync(new URL("../resources/raven-servers.json", import.meta.url), "utf8"));
  const ids = catalog.servers.map((server) => server.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const server of catalog.servers) {
    assert.match(server.id, /^[a-z][a-z0-9-]+$/);
    assert.match(server.entrypoint, /^packages\/[a-z0-9-]+\/dist\/index\.js$/);
    assert.equal(server.entrypoint.includes(".."), false);
    assert.match(server.packageVersion, /^\d+\.\d+\.\d+$/);
    assert.ok(["read-only", "read-write", "mixed"].includes(server.access));
    assert.equal(typeof server.authentication, "string");
    assert.equal(typeof server.securityStatus, "string");
  }
});

test("codebase-memory-mcp validation records native executable digest and fails closed on tampering or missing binary", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-native-integrity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = codebaseOnlyState(root);
  const binaryPath = writeCodebaseFixture(state.codebaseMemory, "verified-native-binary-v1");
  writeFileSync(join(root, "state.json"), JSON.stringify(state));

  const validated = await validateCodebaseInstall(
    state.codebaseMemory.installPath,
    state.codebaseMemory.version
  );
  assert.equal(validated.nativeExecutableSha256, state.codebaseMemory.nativeExecutableSha256);
  await validateInstalledSnapshot(state);

  writeFileSync(binaryPath, "tampered-native-binary");
  const tamperedCheck = run(["check", "--state-dir", root]);
  assert.equal(tamperedCheck.status, 1);
  assert.match(tamperedCheck.stderr, /native executable integrity differs/);
  assert.match(tamperedCheck.stderr, /plan.*setup --confirm/);

  unlinkSync(binaryPath);
  const missingCheck = run(["check", "--state-dir", root]);
  assert.equal(missingCheck.status, 1);
  assert.match(missingCheck.stderr, /native executable is missing or not a regular file/);

  const targetFile = join(root, "redirected-binary");
  writeFileSync(targetFile, "verified-native-binary-v1");
  let symlinkCreated = false;
  try {
    symlinkSync(targetFile, binaryPath);
    symlinkCreated = true;
  } catch (error) {
    if (!["EPERM", "EACCES"].includes(error.code)) throw error;
    mkdirSync(binaryPath);
  }
  const nonRegularCheck = run(["check", "--state-dir", root]);
  assert.equal(nonRegularCheck.status, 1);
  assert.match(
    nonRegularCheck.stderr,
    /native executable is missing or not a regular file/,
    symlinkCreated ? "symlink must be rejected" : "directory must be rejected"
  );
});

test("rollback fails closed when previous native executable is tampered, missing, or unrecorded", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-rollback-native-integrity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const current = codebaseOnlyState(root);
  writeCodebaseFixture(current.codebaseMemory, "current-binary");

  const previous = codebaseOnlyState(root);
  previous.codebaseMemory.installPath = join(
    root,
    "codebase-memory",
    "0.11.0-11111111-1111-1111-1111-111111111111"
  );
  previous.managedFragment = createFragment(
    null, [], previous.codebaseMemory.installPath, "codebase-memory-only", false
  );
  const previousBinaryPath = writeCodebaseFixture(previous.codebaseMemory, "previous-verified-binary");

  const state = {
    ...current,
    previous: {
      delivery: previous.delivery,
      raven: previous.raven,
      codebaseMemory: previous.codebaseMemory,
      selectedServers: previous.selectedServers,
      serverCatalog: previous.serverCatalog,
      managedFragment: previous.managedFragment
    }
  };
  const statePath = join(root, "state.json");
  const fragmentPath = join(root, "mcp-fragment.json");
  writeFileSync(statePath, JSON.stringify(state));
  writeFileSync(fragmentPath, JSON.stringify(state.managedFragment));
  const originalState = readFileSync(statePath, "utf8");
  const originalFragment = readFileSync(fragmentPath, "utf8");

  writeFileSync(previousBinaryPath, "tampered-previous-binary");
  const tamperedRollback = run(["rollback", "--state-dir", root, "--confirm"]);
  assert.equal(tamperedRollback.status, 1);
  assert.match(tamperedRollback.stderr, /native executable integrity differs/);
  assert.equal(readFileSync(statePath, "utf8"), originalState);
  assert.equal(readFileSync(fragmentPath, "utf8"), originalFragment);

  unlinkSync(previousBinaryPath);
  const missingRollback = run(["rollback", "--state-dir", root, "--confirm"]);
  assert.equal(missingRollback.status, 1);
  assert.match(missingRollback.stderr, /native executable is missing or not a regular file/);
  assert.equal(readFileSync(statePath, "utf8"), originalState);

  writeCodebaseFixture(previous.codebaseMemory, "previous-verified-binary");
  delete state.previous.codebaseMemory.nativeExecutableSha256;
  const legacyStateJson = JSON.stringify(state);
  writeFileSync(statePath, legacyStateJson);
  const legacyRollback = run(["rollback", "--state-dir", root, "--confirm"]);
  assert.equal(legacyRollback.status, 1);
  assert.match(legacyRollback.stderr, /lacks recorded native executable integrity \(pre-1\.0\.2 snapshot\)/);
  assert.match(legacyRollback.stderr, /plan.*setup --confirm/);
  assert.equal(readFileSync(statePath, "utf8"), legacyStateJson);
  assert.equal(readFileSync(fragmentPath, "utf8"), originalFragment);
});

test("pre-1.0.2 state without native executable digest allows recovery planning while failing closed on reuse", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-legacy-native-state-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = codebaseOnlyState(root);
  writeCodebaseFixture(state.codebaseMemory, "unverified-pre-1.0.2-binary");
  delete state.codebaseMemory.nativeExecutableSha256;
  writeFileSync(join(root, "state.json"), JSON.stringify(state));
  const config = join(root, "mcp-config.json");
  writeFileSync(config, JSON.stringify(state.managedFragment));

  const status = run(["status", "--state-dir", root]);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).integrityMigrationRequired, true);

  const updateCheck = await checkCrowUpdates({
    stateDir: join(root, "update-check"),
    setupStateDir: root,
    now: Date.now() + 60_000,
    getCurrentVersion: () => "1.0.2",
    getLatestVersion: () => "1.0.2",
    getLatestCodebaseVersion: () => "0.12.0"
  });
  assert.equal(updateCheck.checked, true);
  assert.deepEqual(updateCheck.updates.map((update) => update.component), ["codebaseMemory"]);

  const planned = run([
    "plan", "--no-raven", "--codebase-memory-version", "0.11.0", "--state-dir", root
  ]);
  assert.equal(planned.status, 0, planned.stderr);

  for (const args of [
    ["check", "--state-dir", root],
    ["verify", "--state-dir", root, "--confirm"],
    ["client-proof", "--state-dir", root, "--client", "copilot", "--config", config, "--servers", "codebase-memory-mcp", "--confirm"],
    ["config", "preview", "--state-dir", root, "--client", "copilot", "--config", config]
  ]) {
    const blocked = run(args);
    assert.equal(blocked.status, 1, args.join(" "));
    assert.match(blocked.stderr, /lacks recorded native executable integrity \(pre-1\.0\.2 snapshot\)/);
    assert.match(blocked.stderr, /plan.*setup --confirm/);
  }
});

test("onboarding installationKey invalidates cached results when native executable digest changes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-onboarding-native-key-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = codebaseOnlyState(root);
  const progress = readProgress(root, state);
  acceptVerification(progress, [], { results: {} });
  progress.results.jira = { status: "authenticated", protocol: true, checkedAt: new Date().toISOString() };
  saveProgress(root, progress);
  assert.equal(readProgress(root, state).results.jira.status, "authenticated");
  const modified = structuredClone(state);
  modified.codebaseMemory.nativeExecutableSha256 = "f".repeat(64);
  assert.notEqual(installationKey(modified), installationKey(state));
  assert.deepEqual(readProgress(root, modified).results, {});
});

test("terminateProcessTree isolates POSIX process groups and rejects unsafe PIDs", () => {
  const signals = [];
  const mockKill = (target, signal) => {
    signals.push([target, signal]);
  };
  const liveChild = { pid: 4242, exitCode: null, signalCode: null, kill: () => true };
  assert.equal(terminateProcessTree(liveChild, false, { platform: "linux", kill: mockKill }), null);
  assert.equal(terminateProcessTree(liveChild, true, { platform: "darwin", kill: mockKill }), null);
  assert.deepEqual(signals, [[-4242, "SIGTERM"], [-4242, "SIGKILL"]]);

  for (const badPid of [undefined, null, 0, -1, -42, 1, process.pid, 1.5]) {
    const refused = terminateProcessTree({ pid: badPid }, false, {
      platform: "linux",
      kill: () => assert.fail(`must not signal unsafe PID ${String(badPid)}`)
    });
    assert.match(refused, /unavailable/);
  }

  const exitedChild = { pid: 4343, exitCode: 0, signalCode: null, kill: () => assert.fail("should not fall back after exit") };
  assert.equal(terminateProcessTree(exitedChild, false, {
    platform: "linux",
    kill: () => { throw Object.assign(new Error("ESRCH"), { code: "ESRCH" }); }
  }), null);

  const denied = terminateProcessTree(liveChild, false, {
    platform: "linux",
    kill: () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); }
  });
  assert.match(denied, /could not be signaled \(EPERM\)/);
});

test("Linux startup liveness ignores zombie-only groups but retains live and stopped descendants", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-linux-process-state-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const writeStat = (pid, state, group) => {
    mkdirSync(join(root, String(pid)), { recursive: true });
    writeFileSync(join(root, String(pid), "stat"), `${pid} (fixture ) with spaces) ${state} 1 ${group} 0\n`);
  };
  const options = { platform: "linux", procRoot: root, kill: () => {} };
  writeStat(4242, "Z", 4242);
  writeStat(4243, "X", 4242);
  writeStat(4244, "S", 9999);
  assert.equal(isProcessRunning(-4242, options), false);
  assert.equal(isProcessRunning(4242, options), false);
  writeStat(4243, "S", 4242);
  assert.equal(isProcessRunning(-4242, options), true);
  assert.equal(isProcessRunning(4243, options), true);
  writeStat(4243, "T", 4242);
  assert.equal(isProcessRunning(-4242, options), true);
});

test("Linux startup liveness handles exiting processes and rejects unreadable process state", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-linux-process-race-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "4242"));
  const options = { platform: "linux", procRoot: root, kill: () => {} };
  assert.equal(isProcessRunning(-4242, options), false);
  assert.equal(isProcessRunning(4242, options), false);
  writeFileSync(join(root, "4242", "stat"), "invalid process state");
  assert.throws(() => isProcessRunning(-4242, options), /Could not read Linux process state/);
});

test("startup verification bounds cleanup and rejects unreadable group membership from exit and timer callbacks", {
  timeout: 15000
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-startup-unreadable-group-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const command of ["setInterval(() => {}, 1000)", "process.exit(3)"]) {
    const inspectionError = Object.assign(new Error("EACCES"), { code: "EACCES" });
    const previous = ["SIGINT", "SIGTERM"].map((signal) => process.listeners(signal));
    const stopMs = 80;
    const forceTeardownWaitMs = 60;
    let childPid;
    const started = performance.now();
    await assert.rejects(verifyStartup(
      "unreadable-group fixture", process.execPath, ["-e", command], root,
      {
        graceMs: command.startsWith("process.exit") ? 2000 : 50,
        stopMs,
        forceTeardownWaitMs,
        processGroupIsRunning: (pid) => {
          childPid = pid;
          throw inspectionError;
        }
      }
    ), (error) => {
      assert.match(error.message, /process group \d+ liveness could not be verified \(EACCES\)/);
      assert.equal(error.cause, inspectionError);
      if (command.startsWith("process.exit")) assert.match(error.message, /exited during startup/);
      return true;
    });
    const elapsed = performance.now() - started;
    assert.ok(elapsed >= stopMs + forceTeardownWaitMs - 5, "must complete bounded teardown before rejecting");
    assert.ok(elapsed < 5000, "must not wait indefinitely for unreadable membership");
    assert.equal(isProcessRunning(childPid), false, "the owned launcher must be stopped");
    assert.deepEqual(process.listeners("SIGINT"), previous[0]);
    assert.deepEqual(process.listeners("SIGTERM"), previous[1]);
  }
});

test("startup verification can confirm cleanup after a transient group inspection failure", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-startup-transient-group-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let probes = 0;
  await verifyStartup("transient-group fixture", process.execPath, ["-e", "setInterval(() => {}, 1000)"], root, {
    graceMs: 50,
    stopMs: 1000,
    processGroupIsRunning: () => {
      probes += 1;
      if (probes === 1) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      return false;
    }
  });
  assert.ok(probes >= 2, "cleanup must be positively verified after the failed inspection");
});

test("startup verification removes interruption handlers after success and failure", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-startup-signal-listeners-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const args of [
    { command: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"], fails: false },
    { command: process.execPath, args: ["-e", "process.exit(3)"], fails: true },
    { command: join(root, "does-not-exist"), args: [], fails: true }
  ]) {
    const signals = ["SIGINT", "SIGTERM"];
    const previous = signals.map((signal) => process.listeners(signal));
    const outcome = verifyStartup("signal-listener fixture", args.command, args.args, root, {
      graceMs: args.fails ? 2000 : 200,
      stopMs: 1000
    }).then(() => null, (error) => error);
    try {
      for (let index = 0; index < signals.length; index += 1) {
        assert.equal(process.listenerCount(signals[index]), previous[index].length + 1);
      }
      const error = await outcome;
      if (args.fails) assert.ok(error instanceof Error);
      else assert.equal(error, null);
      for (let index = 0; index < signals.length; index += 1) {
        assert.deepEqual(process.listeners(signals[index]), previous[index]);
      }
    } finally {
      await outcome;
    }
  }
});

test("startup verification stops owned processes before restoring each interruption signal", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-startup-signal-cleanup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const kill = process.kill;
  const restored = [];
  t.mock.method(process, "kill", (pid, signal) => {
    if (pid === process.pid) {
      assert.ok(["SIGINT", "SIGTERM"].includes(signal), "must not terminate the test runner");
      restored.push(signal);
      return true;
    }
    return kill.call(process, pid, signal);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    const previous = ["SIGINT", "SIGTERM"].map((name) => process.listeners(name));
    const outcome = verifyStartup(
      "interrupted-startup fixture", process.execPath, ["-e", "setInterval(() => {}, 1000)"], root,
      { graceMs: 2000, stopMs: 1000 }
    ).then(() => null, (error) => error);
    try {
      const index = signal === "SIGINT" ? 0 : 1;
      const handlers = process.listeners(signal).filter((handler) => !previous[index].includes(handler));
      assert.equal(handlers.length, 1);
      handlers[0](signal);
      assert.equal(restored.at(-1), signal);
      assert.deepEqual(process.listeners("SIGINT"), previous[0]);
      assert.deepEqual(process.listeners("SIGTERM"), previous[1]);
      assert.match((await outcome)?.message || "", /exited during startup/);
    } finally {
      await outcome;
    }
  }
  assert.deepEqual(restored, ["SIGINT", "SIGTERM"]);
});

test("POSIX startup verification preserves interruption exit signals and removes descendants", {
  skip: process.platform === "win32",
  timeout: 15000
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-posix-interruption-"));
  const trackedPids = [];
  const pidPaths = [];
  const groupPidPaths = [];
  const readPid = (path) => {
    if (!existsSync(path)) return null;
    const pid = Number(readFileSync(path, "utf8").trim());
    return Number.isInteger(pid) && pid > 1 && pid !== process.pid ? pid : null;
  };
  const isAlive = (pid) => isProcessRunning(pid);
  t.after(() => {
    const targets = new Set([
      ...groupPidPaths.map(readPid).filter(Boolean).map((pid) => -pid),
      ...trackedPids,
      ...pidPaths.map(readPid).filter(Boolean)
    ]);
    for (const pid of targets) {
      try {
        process.kill(pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    rmSync(root, { recursive: true, force: true });
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    const launcherPidPath = join(root, `${signal}-launcher.pid`);
    const descendantPidPath = join(root, `${signal}-descendant.pid`);
    pidPaths.push(launcherPidPath, descendantPidPath);
    groupPidPaths.push(launcherPidPath);
    const launcher = join(root, `${signal}-launcher.mjs`);
    writeFileSync(launcher, `
      import { spawn } from "node:child_process";
      import { writeFileSync } from "node:fs";
      writeFileSync(${JSON.stringify(launcherPidPath)}, String(process.pid));
      spawn(process.execPath, ["-e", "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);", ${JSON.stringify(descendantPidPath)}], { stdio: "ignore" });
      setInterval(() => {}, 1000);
    `);
    const supervisor = spawn(process.execPath, ["--input-type=module", "-e", `
      import { verifyStartup } from ${JSON.stringify(new URL("./crow-raven-setup.mjs", import.meta.url).href)};
      await verifyStartup("interruption fixture", process.execPath, [${JSON.stringify(launcher)}], ${JSON.stringify(root)}, { graceMs: 30000 });
    `], { stdio: ["ignore", "ignore", "pipe"] });
    trackedPids.push(supervisor.pid);
    let diagnostics = "";
    supervisor.stderr.on("data", (chunk) => { diagnostics += chunk; });
    const exited = new Promise((resolveExit, rejectExit) => {
      supervisor.once("error", rejectExit);
      supervisor.once("exit", (code, exitSignal) => resolveExit({ code, signal: exitSignal }));
    });
    const readyBy = Date.now() + 5000;
    while ((!readPid(launcherPidPath) || !readPid(descendantPidPath)) && Date.now() < readyBy) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    const ownedPids = [readPid(launcherPidPath), readPid(descendantPidPath)];
    assert.ok(ownedPids.every(Boolean), diagnostics);
    trackedPids.push(...ownedPids);
    assert.equal(supervisor.kill(signal), true);
    assert.deepEqual(await exited, { code: null, signal }, diagnostics);
    const stoppedBy = Date.now() + 3000;
    while (ownedPids.some(isAlive) && Date.now() < stoppedBy) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    assert.equal(ownedPids.some(isAlive), false, `${signal} left an owned process running`);
  }
});

test("POSIX startup verification cleans up isolated process group on success, early parent exit, and SIGTERM-ignoring descendants", {
  skip: process.platform === "win32"
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-posix-process-tree-"));
  const trackedPids = [];
  t.after(() => {
    for (const pid of trackedPids) {
      try { process.kill(pid, "SIGKILL"); } catch {}
    }
    rmSync(root, { recursive: true, force: true });
  });

  const waitForPidFile = async (path) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (existsSync(path)) {
        const content = readFileSync(path, "utf8").trim();
        if (/^\d+$/.test(content)) {
          const pid = Number(content);
          trackedPids.push(pid);
          return pid;
        }
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    assert.fail(`Timed out waiting for PID file ${path}`);
  };

  // 1. Successful startup cleanup terminates launcher and grandchild in isolated process group.
  const successLauncherPidPath = join(root, "success-launcher.pid");
  const successChildPidPath = join(root, "success-child.pid");
  const successScript = join(root, "success-launcher.mjs");
  writeFileSync(successScript, `
    import { spawn } from "node:child_process";
    import { writeFileSync } from "node:fs";
    writeFileSync(${JSON.stringify(successLauncherPidPath)}, String(process.pid));
    const child = spawn(process.execPath, ["-e", "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);", ${JSON.stringify(successChildPidPath)}], { stdio: "ignore" });
    setInterval(() => {}, 1000);
  `);
  const successRun = verifyStartup("POSIX process-tree fixture", process.execPath, [successScript], root, {
    graceMs: 800,
    stopMs: 1000
  });
  const successLauncherPid = await waitForPidFile(successLauncherPidPath);
  const successChildPid = await waitForPidFile(successChildPidPath);
  assert.notEqual(successLauncherPid, process.pid);
  const ps = spawnSync("ps", ["-o", "pgid=", "-p", String(successChildPid)], { encoding: "utf8" });
  if (ps.status === 0 && ps.stdout.trim()) {
    assert.equal(Number(ps.stdout.trim()), successLauncherPid);
  }
  await successRun;
  assert.equal(isProcessRunning(successLauncherPid), false);
  assert.equal(isProcessRunning(successChildPid), false);

  // 2. Early parent exit still tears down surviving descendants before rejecting.
  const earlyChildPidPath = join(root, "early-child.pid");
  const earlyScript = join(root, "early-launcher.mjs");
  writeFileSync(earlyScript, `
    import { spawn } from "node:child_process";
    import { existsSync } from "node:fs";
    spawn(process.execPath, ["-e", "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);", ${JSON.stringify(earlyChildPidPath)}], { stdio: "ignore" });
    const deadline = Date.now() + 3000;
    while (!existsSync(${JSON.stringify(earlyChildPidPath)}) && Date.now() < deadline) {}
    process.exit(0);
  `);
  await assert.rejects(
    verifyStartup("POSIX early-exit fixture", process.execPath, [earlyScript], root, {
      graceMs: 2000,
      stopMs: 500
    }),
    /exited during startup with code 0/
  );
  const earlyChildPid = Number(readFileSync(earlyChildPidPath, "utf8").trim());
  trackedPids.push(earlyChildPid);
  assert.equal(isProcessRunning(earlyChildPid), false);

  // 3. SIGTERM-ignoring descendant triggers bounded SIGKILL teardown.
  const stubbornChildPidPath = join(root, "stubborn-child.pid");
  const stubbornScript = join(root, "stubborn-launcher.mjs");
  writeFileSync(stubbornScript, `
    import { spawn } from "node:child_process";
    spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000);", ${JSON.stringify(stubbornChildPidPath)}], { stdio: "ignore" });
    setInterval(() => {}, 1000);
  `);
  const stubbornRun = verifyStartup("POSIX force-kill fixture", process.execPath, [stubbornScript], root, {
    graceMs: 800,
    stopMs: 200,
    forceTeardownWaitMs: 500
  });
  const stubbornChildPid = await waitForPidFile(stubbornChildPidPath);
  await assert.rejects(stubbornRun, /did not stop within 200ms/);
  assert.equal(isProcessRunning(stubbornChildPid), false);

  // 4. Spawn error fails cleanly.
  await assert.rejects(
    verifyStartup("POSIX missing executable", join(root, "does-not-exist"), [], root, {
      graceMs: 200,
      stopMs: 200
    }),
    /could not start/
  );
});

test("Windows startup verification rejects early launcher exit cleanly", {
  skip: process.platform !== "win32"
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-win-early-exit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const launcher = join(root, "early-exit.cmd");
  writeFileSync(launcher, "@exit /b 3\r\n");
  await assert.rejects(
    verifyStartup("Windows early-exit fixture", launcher, [], root, {
      graceMs: 2000,
      stopMs: 500
    }),
    /exited during startup with code 3/
  );
});

test("config preview and apply fail closed when native executable is tampered or missing and leave target unchanged", (t) => {
  const root = mkdtempSync(join(tmpdir(), "crow-config-native-integrity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stateDir = join(root, "state");
  mkdirSync(stateDir);
  const state = codebaseOnlyState(stateDir);
  const binaryPath = writeCodebaseFixture(state.codebaseMemory, "verified-config-binary");
  writeFileSync(join(stateDir, "state.json"), JSON.stringify(state));

  const configPath = join(root, "mcp-config.json");
  const initialConfig = JSON.stringify({ mcpServers: { existing: { command: "keep", args: [] } } });
  writeFileSync(configPath, initialConfig);
  const options = ["--state-dir", stateDir, "--client", "copilot", "--config", configPath];

  const validPreview = run(["config", "preview", ...options]);
  assert.equal(validPreview.status, 0, validPreview.stderr);
  const approval = JSON.parse(validPreview.stdout).approvalSha256;

  writeFileSync(binaryPath, "tampered-config-binary");
  const tamperedPreview = run(["config", "preview", ...options]);
  assert.equal(tamperedPreview.status, 1);
  assert.match(tamperedPreview.stderr, /native executable integrity differs/);
  const tamperedApply = run(["config", "apply", ...options, "--approval-sha256", approval, "--confirm"]);
  assert.equal(tamperedApply.status, 1);
  assert.match(tamperedApply.stderr, /native executable integrity differs/);
  assert.equal(readFileSync(configPath, "utf8"), initialConfig);
  assert.equal(existsSync(join(stateDir, "onboarding.json")), false);

  unlinkSync(binaryPath);
  const missingPreview = run(["config", "preview", ...options]);
  assert.equal(missingPreview.status, 1);
  assert.match(missingPreview.stderr, /native executable is missing or not a regular file/);
  const missingApply = run(["config", "apply", ...options, "--approval-sha256", approval, "--confirm"]);
  assert.equal(missingApply.status, 1);
  assert.match(missingApply.stderr, /native executable is missing or not a regular file/);
  assert.equal(readFileSync(configPath, "utf8"), initialConfig);

  writeCodebaseFixture(state.codebaseMemory, "verified-config-binary");
  const restoredPreview = run(["config", "preview", ...options]);
  assert.equal(restoredPreview.status, 0, restoredPreview.stderr);
  const restoredApply = run([
    "config", "apply", ...options,
    "--approval-sha256", JSON.parse(restoredPreview.stdout).approvalSha256, "--confirm"
  ]);
  assert.equal(restoredApply.status, 0, restoredApply.stderr);
  const merged = JSON.parse(readFileSync(configPath, "utf8")).mcpServers;
  assert.deepEqual(merged.existing, { command: "keep", args: [] });
  assert.deepEqual(merged["codebase-memory-mcp"], state.managedFragment.mcpServers["codebase-memory-mcp"]);
});
