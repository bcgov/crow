import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { matchingClientServers } from "./client-config.mjs";

const resultStatuses = new Set([
  "authenticated", "auth-pending-client", "needs-credentials", "invalid-url", "invalid-value",
  "unauthorized", "forbidden", "unreachable", "timeout", "protocol-error", "provider-error",
]);
const helperErrors = new Set([
  "invalid-selection", "invalid-fields", "invalid-arguments", "interactive-terminal-required",
  "cancelled", "runtime-unavailable", "credential-store-unreadable", "credential-store-changed", "unsupported-value",
  "credential-store-missing", "credential-store-busy", "credential-store-unsupported",
  "legacy-file-unreadable", "empty-value", "result-file-exists", "invalid-input", "invalid-environment",
]);
const recoveryGuidance = {
  "credential-store-missing": "Run credential entry in your own terminal to create the store.",
  "credential-store-unreadable": "Preserve the unreadable store; unlock it or recover it before retrying. Never replace it automatically.",
  "credential-store-busy": "Wait for the writer, then retry. Remove a stale lock only after confirming its owner has exited.",
  "credential-store-changed": "Another writer changed the selected settings; retry the affected fields.",
  "credential-store-unsupported": "Raven uses environment variables only on this platform. Supply them through an approved launcher or secret manager to both the verification process and MCP client, then run verify --confirm. No plaintext file is read.",
  "legacy-file-unreadable": "The legacy file was not deleted; recover it before retrying an explicitly approved import.",
  "invalid-input": "Enter each setting as a single line in your own terminal. Setup cancelled without saving; retry credential entry.",
  "invalid-environment": "Correct the environment override in the approved launcher or secret manager, not in the credential store, then run fresh verify --confirm.",
};
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const quotePowerShell = (value) => `'${value.replaceAll("'", "''")}'`;
const quoteShell = (value) => "'" + value.replaceAll("'", String.raw`'\''`) + "'";
const encode = (value) => Buffer.from(value, "utf16le").toString("base64");

export function credentialStorage(platform = process.platform) {
  return platform === "win32" ? "dpapi" : platform === "darwin" ? "keychain" : "environment";
}

export function ravenEnvironment(env = process.env, platform = process.platform) {
  if (platform !== "win32") return env;
  // Windows PowerShell must rebuild its inbox module path, not inherit PowerShell 7 modules.
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== "psmodulepath"));
}

function helperFailure(value) {
  const code = helperErrors.has(value) ? value : "helper-failed";
  return new Error(`Raven credential helper: ${code}. ${recoveryGuidance[code] ?? ""} Installation was retained.`);
}

export function requireCredentialStore(platform = process.platform) {
  if (credentialStorage(platform) === "environment") throw helperFailure("credential-store-unsupported");
}

export function installationKey(state) {
  return sha256(JSON.stringify([
    state.raven?.runtimePath, state.raven?.runtimeTreeSha256,
    state.codebaseMemory.installPath, state.codebaseMemory.entrypointSha256,
    ...(state.codebaseMemory.nativeExecutableSha256 ? [state.codebaseMemory.nativeExecutableSha256] : []),
    state.selectedServers,
  ]));
}

export function readProgress(stateDir, state) {
  const path = join(stateDir, "onboarding.json");
  let progress;
  try {
    progress = existsSync(path) ? JSON.parse(readFileSync(path, "utf8"))
      : { schemaVersion: 1, installationKey: installationKey(state), results: {}, clients: {} };
  } catch { throw new Error(`Crow onboarding state could not be read at ${path}; it was not overwritten.`); }
  if (progress.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(progress.installationKey ?? "") ||
      !isRecord(progress.results) || !isRecord(progress.clients) ||
      Object.entries(progress.results).some(([id, entry]) =>
        !/^[a-z][a-z0-9-]+$/.test(id) || !isRecord(entry) ||
        !resultStatuses.has(entry.status) || typeof entry.protocol !== "boolean" ||
        !Number.isFinite(Date.parse(entry.checkedAt)))) {
    throw new Error(`Crow onboarding state is malformed at ${path}; preserve it for recovery.`);
  }
  for (const [path, client] of Object.entries(progress.clients)) {
    if (resolve(path) !== path || !isRecord(client) || !isRecord(client.entries) ||
        (client.client !== undefined && !["copilot", "portable"].includes(client.client)) ||
        !/^[a-f0-9]{64}$/.test(client.installationKey ?? "") ||
        Object.entries(client.entries).some(([id, entry]) =>
          !/^[a-z][a-z0-9-]+$/.test(id) || !isRecord(entry) ||
          Object.keys(entry).some((key) => !["command", "args", "env"].includes(key)) ||
          (Object.hasOwn(entry, "env") && (process.platform !== "win32" || id === "codebase-memory-mcp" ||
            !isRecord(entry.env) || Object.keys(entry.env).length !== 1 || entry.env.PSModulePath !== "")) ||
          typeof entry.command !== "string" || !Array.isArray(entry.args) ||
          entry.args.some((arg) => typeof arg !== "string"))) {
      throw new Error("Crow client-activation state is malformed in onboarding.json.");
    }
    if (client.proofs !== undefined && (!isRecord(client.proofs) ||
        Object.entries(client.proofs).some(([id, proof]) =>
          !Object.hasOwn(client.entries, id) || !isRecord(proof) ||
          Object.keys(proof).length !== 2 || proof.status !== "verified" ||
          !Number.isFinite(Date.parse(proof.checkedAt))))) {
      throw new Error("Crow client proof state is malformed in onboarding.json.");
    }
  }
  if (progress.installationKey !== installationKey(state)) {
    progress.installationKey = installationKey(state);
    progress.results = {};
  }
  return progress;
}

export function saveProgress(stateDir, progress) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const temporary = join(stateDir, `onboarding-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, `${JSON.stringify(progress, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, join(stateDir, "onboarding.json"));
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export async function withStateLock(stateDir, action) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const lock = join(stateDir, "setup.lock");
  const owner = { pid: process.pid, startedAt: new Date().toISOString() };
  try {
    writeFileSync(lock, `${JSON.stringify(owner)}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(`Another Crow setup operation holds the lock at ${lock}. Wait for it to finish; after an interruption, confirm both the owner process and any credential helper have ended before removing the lock.`);
    }
    throw error;
  }
  const terminalGuard = {
    started(completionPath) {
      owner.pendingCredentialTerminal = completionPath;
      writeFileSync(lock, `${JSON.stringify(owner)}\n`, { mode: 0o600 });
    },
    finished() {
      delete owner.pendingCredentialTerminal;
      writeFileSync(lock, `${JSON.stringify(owner)}\n`, { mode: 0o600 });
    },
  };
  const release = () => {
    if (owner.pendingCredentialTerminal && !existsSync(owner.pendingCredentialTerminal)) {
      console.error(`WARNING: Credential helper completion is unconfirmed; setup lock retained at ${lock}. Finish or cancel the original credential terminal and confirm the helper has ended before recovery.`);
      return;
    }
    unlinkSync(lock);
  };
  process.once("exit", release);
  try {
    return await action(terminalGuard);
  } finally {
    process.removeListener("exit", release);
    release();
  }
}

export function selectedInstalledServers(state, requested) {
  const ids = requested == null ? state.selectedServers : requested.split(",");
  if (ids.length === 0 || new Set(ids).size !== ids.length ||
      ids.some((id) => !state.selectedServers.includes(id))) {
    throw new Error("Choose only installed Raven server IDs from status.");
  }
  return ids;
}

export function helperInvocation(state) {
  const helper = state.raven && join(state.raven.runtimePath, "scripts", "credential-flow.mjs");
  if (!helper || !existsSync(helper)) {
    throw new Error("This Raven runtime lacks scoped credential setup. Install a compatible attested Raven release or explicitly approved pinned-source build; retained software and client configuration were not changed.");
  }
  const bundledNode = join(state.raven.runtimePath, "runtime", process.platform === "win32" ? "node.exe" : "node");
  return { command: state.delivery === "bundled-release" ? bundledNode : process.execPath, helper };
}

export function invokeHelper(invocation, action, servers, run = spawnSync) {
  const args = [invocation.helper, action, ...(servers ? ["--servers", servers.join(",")] : [])];
  const result = run(invocation.command, args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true,
    env: ravenEnvironment(),
    timeout: action === "verify" ? Math.max(60000, servers.length * 60000) : 45000,
    maxBuffer: 1024 * 1024,
  });
  if (result.error) throw new Error("Raven helper could not run or timed out; installation was retained.");
  let response;
  try { response = JSON.parse(result.stdout); }
  catch { throw new Error("Raven helper returned an invalid response; installation was retained."); }
  if (!isRecord(response) || response.schemaVersion !== 1 || ![0, 2].includes(result.status) || response.error) {
    throw helperFailure(response?.error);
  }
  return response;
}

export function helperCapabilities(invocation, servers, run) {
  const descriptor = invokeHelper(invocation, "describe", null, run);
  if (!Array.isArray(descriptor.actions) ||
      ["edit", "check", "verify"].some((action) => !descriptor.actions.includes(action)) ||
      !isRecord(descriptor.servers) || !isRecord(descriptor.groups) ||
      servers.some((id) => !Object.hasOwn(descriptor.servers, id) ||
        !Array.isArray(descriptor.groups[descriptor.servers[id]])) ||
      Object.values(descriptor.groups).some((fields) => !Array.isArray(fields) ||
        fields.some((field) => !isRecord(field) || !/^[A-Z][A-Z0-9_]+$/.test(field.key) ||
          typeof field.secret !== "boolean" ||
          (field.aliasFor !== undefined &&
            (typeof field.aliasFor !== "string" || !/^[A-Z][A-Z0-9_]+$/.test(field.aliasFor)))))) {
    throw new Error("Raven does not support scoped onboarding for every selected server.");
  }
  return descriptor;
}

export function terminalInvocation(invocation, servers, fields, resultPath, platform = process.platform) {
  requireCredentialStore(platform);
  const args = [invocation.helper, "edit", "--servers", servers.join(","),
    ...(fields?.length ? ["--fields", fields.join(",")] : []), "--result-file", resultPath];
  const completionPath = `${resultPath}.finished`;
  if (platform === "win32") {
    const inner = encode(`$ErrorActionPreference = 'Stop'; & ${[invocation.command, ...args].map(quotePowerShell).join(" ")}; $credentialExit = $LASTEXITCODE; [System.IO.File]::WriteAllText(${quotePowerShell(completionPath)}, ''); exit $credentialExit`);
    const command = "powershell.exe";
    const outer = `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-EncodedCommand','${inner}') -Wait -PassThru; exit $p.ExitCode`;
    return { command, args: ["-NoProfile", "-NonInteractive", "-EncodedCommand", encode(outer)] };
  }
  const shellCommand = [invocation.command, ...args].map(quoteShell).join(" ");
  if (platform === "darwin") {
    const portableShellCommand = "/bin/sh -c " + quoteShell(
      `${shellCommand}; credential_status=$?; printf '' > ${quoteShell(completionPath)}; exit "$credential_status"`);
    return { command: "/usr/bin/osascript", args: ["-e",
      `tell application "Terminal"\nactivate\nset setupTab to do script ${JSON.stringify(portableShellCommand)}\nrepeat while busy of setupTab\ndelay 0.2\nend repeat\nend tell`] };
  }
  throw new Error("A user-controlled local terminal is required for credential entry. Attach a supported desktop terminal; no credentials were requested and installation was retained.");
}

export async function editInTerminal({ invocation, servers, fields, stateDir, run = spawnSync,
  platform = process.platform, terminalGuard }) {
  const resultPath = join(stateDir, `credential-result-${randomUUID()}.json`);
  const completionPath = `${resultPath}.finished`;
  const terminal = terminalInvocation(invocation, servers, fields, resultPath, platform);
  let helperEnded = false;
  terminalGuard?.started(completionPath);
  try {
    const child = run(terminal.command, terminal.args, {
      stdio: "ignore", windowsHide: true,
      env: ravenEnvironment(process.env, platform),
    });
    if (child.error && child.pid === 0) {
      helperEnded = true;
      throw new Error("The credential terminal is unavailable and was not started. Installation was retained; retry credentials, not setup.");
    }
    if ((child.error || child.status !== 0) && !existsSync(completionPath)) {
      console.error("WARNING: The credential terminal waiter ended without confirming helper completion. Finish or cancel the original credential terminal; setup will keep waiting with the lock held.");
    }
    // Only the terminal wrapper can attest that its foreground helper has exited.
    while (!existsSync(completionPath)) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 200));
    }
    helperEnded = true;
    if (!existsSync(resultPath)) throw new Error("The credential helper ended without a Raven outcome. Installation was retained; retry credentials, not setup.");
    let result;
    try { result = JSON.parse(readFileSync(resultPath, "utf8")); }
    catch { throw new Error("Raven returned an invalid terminal outcome; installation was retained."); }
    if (!isRecord(result) || result.schemaVersion !== 1 || result.status !== "saved" || !Array.isArray(result.groups) ||
        result.groups.some((group) => typeof group !== "string")) {
      throw helperFailure(result?.error);
    }
    return result.groups;
  } finally {
    if (helperEnded) {
      terminalGuard?.finished();
      for (const path of [resultPath, completionPath]) {
        if (existsSync(path)) unlinkSync(path);
      }
    }
  }
}

export function verificationIsFresh(entry, now = Date.now()) {
  const age = now - Date.parse(entry?.checkedAt);
  return entry?.protocol === true && ["authenticated", "auth-pending-client"].includes(entry.status) &&
    age >= 0 && age <= 5 * 60 * 1000;
}

export function retryServers(state, progress, requested, retry, now = Date.now()) {
  return selectedInstalledServers(state, requested).filter((id) =>
    !retry || !verificationIsFresh(progress.results[id], now));
}

export function credentialRepairFields(ids, progress, descriptor, explicit) {
  if (explicit) return explicit;
  if (!ids.some((id) => progress.results[id]?.status === "unauthorized")) return undefined;
  const keys = ids.flatMap((id) => {
    const entry = progress.results[id];
    if (entry && !["unauthorized", "needs-credentials", "invalid-url", "invalid-value"].includes(entry.status)) return [];
    return descriptor.groups[descriptor.servers[id]]
      .filter((field) => !field.aliasFor && (entry?.status !== "unauthorized" || field.secret))
      .map((field) => field.key);
  });
  return keys.length ? [...new Set(keys)] : undefined;
}

export function invalidateCredentials(progress, state, descriptor, groups, positiveOnly = false) {
  for (const id of state.selectedServers) {
    if (!groups.has(descriptor.servers[id])) continue;
    if (!positiveOnly || ["authenticated", "auth-pending-client"].includes(progress.results[id]?.status)) {
      delete progress.results[id];
    }
    for (const client of Object.values(progress.clients)) {
      if (client.proofs) delete client.proofs[id];
    }
  }
}

export function clientVerifiedServers(progress, state, configPath, now = Date.now()) {
  const client = progress.clients[configPath];
  if (client?.installationKey !== installationKey(state)) return [];
  const fresh = Object.entries(client.proofs ?? {}).filter(([, proof]) => {
    const age = now - Date.parse(proof.checkedAt);
    return age >= 0 && age <= 5 * 60 * 1000;
  });
  if (fresh.length === 0) return [];
  const matching = new Set(matchingClientServers(
    configPath, state.managedFragment.mcpServers, client.entries, client.client
  ));
  return fresh.filter(([id]) => matching.has(id)).map(([id]) => id);
}

export function recordClientProof(progress, state, configPath, ids, now = new Date()) {
  const client = progress.clients[configPath];
  if (!client || client.installationKey !== installationKey(state) ||
      ids.length === 0 || ids.some((id) => !Object.hasOwn(state.managedFragment.mcpServers, id))) {
    throw new Error("Apply the current installation to this client before recording an actual tool check.");
  }
  if (new Set(ids).size !== ids.length) throw new Error("Choose distinct managed server IDs for client proof.");
  if (ids.some((id) => state.selectedServers.includes(id) &&
      !verificationIsFresh(progress.results[id], +now))) {
    throw new Error("Verify each selected Raven server successfully within five minutes before recording an actual tool check.");
  }
  client.proofs ??= {};
  for (const id of ids) client.proofs[id] = { status: "verified", checkedAt: now.toISOString() };
}

export function acceptVerification(progress, ids, response, now = new Date()) {
  if (!isRecord(response.results) || Object.keys(response.results).length !== ids.length ||
      ids.some((id) => !isRecord(response.results[id]) ||
        !resultStatuses.has(response.results[id].status) || typeof response.results[id].protocol !== "boolean")) {
    throw new Error("Raven verification returned invalid per-server results.");
  }
  for (const id of ids) {
    const { status, protocol } = response.results[id];
    progress.results[id] = { status, protocol, checkedAt: now.toISOString() };
    if (!protocol || !["authenticated", "auth-pending-client"].includes(status)) {
      for (const client of Object.values(progress.clients)) {
        if (client.proofs) delete client.proofs[id];
      }
    }
  }
}
