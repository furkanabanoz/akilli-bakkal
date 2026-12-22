import { readFile, readdir, readlink } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";

const root = process.cwd();
const buildDirectory = resolve(root, ".next");
const privateNames = new Set(["backup_data.sql", "backup_schema.sql", "key.dpapi"]);
const privateDirectories = new Set(["backups", ".local-backups"]);
const privateExtensions = /\.(?:akbackup|backup|dump|pem|key|p12|pfx)$/;

function isPrivateFile(file, contentRoot = root) {
  const name = basename(file).toLowerCase();
  const directories = relative(contentRoot, dirname(file)).toLowerCase().split(sep);
  // The generated server route for /accounting/backups is not a backup directory.
  const generatedServerRoute = directories.some((directory, index) =>
    directory === ".next" && directories[index + 1] === "server" && directories[index + 2] === "app",
  );
  return privateNames.has(name)
    || (!generatedServerRoute && directories.some(directory => privateDirectories.has(directory)))
    || privateExtensions.test(name)
    || (name !== ".env.example" && /^\.env(?:\.|$)/.test(name));
}

async function listOutput(directory) {
  try {
    return await readdir(directory, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

const manifests = (await listOutput(buildDirectory))
  .filter(entry => entry.isFile() && entry.name.endsWith(".nft.json"));
if (manifests.length === 0) {
  throw new Error("No Next.js trace manifests found. Run a production build first.");
}

let privateTraceEntries = 0;
for (const manifest of manifests) {
  const location = resolve(manifest.parentPath, manifest.name);
  const manifestDirectory = dirname(location);
  const { files, additionalRoots = [] } = JSON.parse(await readFile(location, "utf8"));

  privateTraceEntries += files.filter(file => isPrivateFile(resolve(manifestDirectory, file))).length;
  for (const additionalRoot of additionalRoots) {
    const directory = resolve(manifestDirectory, additionalRoot.path);
    privateTraceEntries += additionalRoot.files.filter(file => isPrivateFile(resolve(directory, file))).length;
  }
}

let privateOutputEntries = 0;
for (const directory of ["public", ".next/static", ".next/standalone", ".vercel/output"]) {
  const outputRoot = resolve(root, directory);
  for (const entry of await listOutput(outputRoot)) {
    if (entry.isDirectory()) continue;
    const file = resolve(entry.parentPath, entry.name);
    if (isPrivateFile(file, outputRoot)) {
      privateOutputEntries++;
    } else if (entry.isSymbolicLink()) {
      // Check the declared target without walking into a linked directory.
      const target = resolve(dirname(file), await readlink(file));
      if (isPrivateFile(target, outputRoot) || privateDirectories.has(basename(target).toLowerCase())) {
        privateOutputEntries++;
      }
    }
  }
}

if (privateTraceEntries > 0 || privateOutputEntries > 0) {
  throw new Error(
    `Private deployment files detected: ${privateTraceEntries} trace entries, ${privateOutputEntries} output entries. Do not release this build.`,
  );
}
console.log(`No private deployment files in ${manifests.length} Next.js manifests or deployment output.`);
