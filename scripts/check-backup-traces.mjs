import { readFile, readdir } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";

const root = process.cwd();
const buildDirectory = resolve(root, ".next");
const backupNames = new Set(["backup_data.sql", "backup_schema.sql", "key.dpapi"]);
const protectedDirectories = ["backups", ".local-backups"];

function isPrivateBackup(file) {
  const name = basename(file).toLowerCase();
  const projectPath = relative(root, file).toLowerCase();
  return protectedDirectories.some(directory => projectPath.startsWith(directory + sep))
    || backupNames.has(name)
    || /\.(?:akbackup|backup|dump)$/.test(name);
}

const manifests = (await readdir(buildDirectory, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name.endsWith(".nft.json"));
if (manifests.length === 0) {
  throw new Error("No Next.js trace manifests found. Run a production build first.");
}

let privateEntries = 0;
for (const manifest of manifests) {
  const location = resolve(manifest.parentPath, manifest.name);
  const manifestDirectory = dirname(location);
  const { files, additionalRoots = [] } = JSON.parse(await readFile(location, "utf8"));

  privateEntries += files.filter(file => isPrivateBackup(resolve(manifestDirectory, file))).length;
  for (const additionalRoot of additionalRoots) {
    const directory = resolve(manifestDirectory, additionalRoot.path);
    privateEntries += additionalRoot.files.filter(file => isPrivateBackup(resolve(directory, file))).length;
  }
}

if (privateEntries > 0) {
  throw new Error(`Next.js traces include ${privateEntries} private backup entries. Do not release this build.`);
}
console.log(`No private backup entries in ${manifests.length} Next.js trace manifests.`);
