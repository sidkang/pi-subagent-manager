import { realpath, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { AGENT_DIR_EXTENSION_PREFIX, type SubagentExtensionSelection } from "../prefs/settings.ts";
import { isDefaultEnabledPackage } from "./extension-policy.ts";

const ENTRY_EXT = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
const MANAGER_ENTRY = fileURLToPath(new URL(`../index${ENTRY_EXT}`, import.meta.url));

/** Installed extensions use their npm package name, not a generic entry-point filename. */
export function extensionDisplayName(file: string, packageName?: string): string {
  if (packageName) return packageName;
  const packagePath = file.split(`${path.sep}node_modules${path.sep}`).slice(1).at(-1);
  if (packagePath) {
    const [name, scopedName] = packagePath.split(path.sep);
    return name.startsWith("@") ? `${name}/${scopedName}` : name;
  }
  return /^index\.[cm]?[jt]s$/.test(path.basename(file))
    ? path.basename(path.dirname(file))
    : path.basename(file);
}

async function canonical(file: string): Promise<string> {
  return realpath(file).catch(() => path.resolve(file));
}

async function readManifestName(directory: string): Promise<{ found: boolean; name?: string }> {
  try {
    const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
    const name = typeof manifest?.name === "string" ? manifest.name.trim() : "";
    return { found: true, name: name || undefined };
  } catch {
    return { found: false };
  }
}

async function resolvePackageName(
  resolvedFile: string,
  options: { packageRoot?: string; stopDirs: readonly string[] },
): Promise<string | undefined> {
  if (options.packageRoot) {
    const { name } = await readManifestName(options.packageRoot);
    return name;
  }
  const stopDir = options.stopDirs.find((dir) => relativeWithin(dir, resolvedFile) !== undefined);
  let directory = path.dirname(resolvedFile);
  while (true) {
    if (stopDir && directory === stopDir) return undefined;
    const manifest = await readManifestName(directory);
    if (manifest.found) return manifest.name;
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

/** Exclude this manager before executing factories, including installed copies and symlinks. */
async function isManagerExtension(resolvedFile: string, packageName?: string): Promise<boolean> {
  if (resolvedFile === (await canonical(MANAGER_ENTRY))) return true;
  return packageName === "pi-subagent-manager";
}

function relativeWithin(base: string, file: string): string | undefined {
  const relative = path.relative(base, file);
  return relative &&
    !path.isAbsolute(relative) &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`)
    ? relative
    : undefined;
}

export interface DiscoveredSubagentExtension {
  /** Saved selection: relative to the project or agent directory when possible. */
  id: string;
  /** Canonical path passed to the resource loader. */
  path: string;
  /** Owning package.json name, if the extension belongs to a package. */
  packageName?: string;
}

/**
 * The public ExtensionAPI cannot inspect the main session's resource loader. This is
 * deliberately filesystem/configuration discovery, not exact main-set inheritance: CLI-only,
 * inline and built-in extensions are not reloaded. Missing packages are never installed.
 */
export async function discoverSubagentExtensions(options: {
  cwd: string;
  agentDir: string;
  projectTrusted: boolean;
}): Promise<DiscoveredSubagentExtension[]> {
  const settingsManager = SettingsManager.create(options.cwd, options.agentDir, {
    projectTrusted: options.projectTrusted,
  });
  const packages = new DefaultPackageManager({ ...options, settingsManager });
  // Pi's resolver includes auto-discovery in <agentDir>/extensions and, when
  // trusted, <cwd>/.pi/extensions: direct .ts/.js files and directory entry points.
  // Reuse it so index/manifest precedence, ignore rules and disabled-resource
  // patterns stay identical to Pi instead of bypassing them with a second scan.
  const resources = await packages.resolve(async () => "skip");
  const stopDirs = [
    await canonical(path.join(options.agentDir, "extensions")),
    await canonical(path.join(options.cwd, ".pi", "extensions")),
  ];
  const extensions: DiscoveredSubagentExtension[] = [];
  const seen = new Set<string>();
  for (const resource of resources.extensions) {
    if (!resource.enabled || resource.path.startsWith("builtin:")) continue;
    const resolved = await canonical(resource.path);
    if (seen.has(resolved)) continue;
    const packageName = await resolvePackageName(resolved, {
      packageRoot: resource.metadata.packageRoot,
      stopDirs,
    });
    if (await isManagerExtension(resolved, packageName)) continue;
    seen.add(resolved);
    const projectFile =
      resource.metadata.scope === "project"
        ? relativeWithin(options.cwd, resource.path)
        : undefined;
    const agentFile =
      resource.metadata.scope === "user"
        ? relativeWithin(options.agentDir, resource.path)
        : undefined;
    const id = agentFile
      ? AGENT_DIR_EXTENSION_PREFIX + agentFile.split(path.sep).join("/")
      : (projectFile ?? resolved);
    extensions.push({ id, path: resolved, ...(packageName ? { packageName } : {}) });
  }
  return extensions;
}

export function isDefaultEnabledExtension(
  ext: Pick<DiscoveredSubagentExtension, "packageName">,
): boolean {
  return isDefaultEnabledPackage(ext.packageName);
}

export function isExtensionSelected(
  ext: DiscoveredSubagentExtension,
  selection: SubagentExtensionSelection,
): boolean {
  if (selection === false) return false;
  if (selection === true) return true;
  if (Array.isArray(selection)) return selection.includes(ext.id) || selection.includes(ext.path);
  if (selection === "defaults") return isDefaultEnabledExtension(ext);
  const deny = new Set(selection.deny ?? []);
  const allow = new Set(selection.allow ?? []);
  if (deny.has(ext.id) || deny.has(ext.path)) return false;
  if (allow.has(ext.id) || allow.has(ext.path)) return true;
  if (ext.packageName !== undefined && deny.has(ext.packageName)) return false;
  if (ext.packageName !== undefined && allow.has(ext.packageName)) return true;
  return isDefaultEnabledExtension(ext);
}

/** Intersect saved selections with current trusted discovery; never load arbitrary saved paths. */
export function selectSubagentExtensions(
  available: readonly DiscoveredSubagentExtension[],
  selection: SubagentExtensionSelection,
): string[] {
  if (selection === false) return [];
  return available.filter((ext) => isExtensionSelected(ext, selection)).map(({ path }) => path);
}
