import { describe, expect, it } from "vitest";
import { platformReleaseManifest, verifyPlatformReleaseHistory } from "../../scripts/platform-release-history.mjs";
const manifest = platformReleaseManifest();
const applied = manifest.map(m => ({migration_name:m.name, checksum:m.checksums[0], finished_at:new Date(), rolled_back_at:null as Date|null}));
describe("exact platform release migration history", () => {
  it("accepts only the known 59-migration baseline or fully applied 60", () => {
    expect(verifyPlatformReleaseHistory(manifest,applied.slice(0,-1))).toEqual({applied:59,pending:["20261230010000_saas_service_desk"]});
    expect(verifyPlatformReleaseHistory(manifest,applied)).toEqual({applied:60,pending:[]});
    expect(verifyPlatformReleaseHistory(manifest,applied.map((r,i)=>({...r,checksum:manifest[i].checksums[1]}))).applied).toBe(60);
  });
  it("rejects altered, unfinished, rolled back, duplicated or unknown history, and missing old migrations", () => {
    const candidates = [
      [{...applied[0],checksum:"0".repeat(64)},...applied.slice(1)],
      [{...applied[0],finished_at:null},...applied.slice(1)],
      [{...applied[0],rolled_back_at:new Date()},...applied.slice(1)],
      [applied[0],...applied],
      [{...applied[0],migration_name:"unknown"},...applied.slice(1)],
      applied.slice(1),
    ];
    for (const rows of candidates) expect(()=>verifyPlatformReleaseHistory(manifest,rows)).toThrow();
  });
});
