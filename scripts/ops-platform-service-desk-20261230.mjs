import { Client } from "pg";
import { spawnSync } from "node:child_process";
import { inspectPlatformReleaseHistory } from "./platform-release-history.mjs";

const branch="ops/platform-service-desk-migration-20261230";
const project="jpoloqivyyqdvqlktfhs";
const pending="20261230010000_saas_service_desk";
// Operator confirmed an encrypted backup and isolated restore + migration rehearsal.
// One-shot authorization expires 30 minutes after the verified rehearsal.
const rehearsal=Date.parse("2026-12-30T02:50:38.641Z");
function requireCondition(condition, error){if(!condition)throw new Error(error);}
function target(value){
  try{
    const u=new URL(value);
    return ["postgres:","postgresql:"].includes(u.protocol)&&u.pathname==="/postgres"&&
      (u.hostname==="db."+project+".supabase.co"||(u.hostname.endsWith(".pooler.supabase.com")&&decodeURIComponent(u.username)==="postgres."+project));
  }catch{return false;}
}
async function inspect(connection){
  const db=new Client({connectionString:connection,connectionTimeoutMillis:10000});
  await db.connect();
  try{
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result=await inspectPlatformReleaseHistory(db);
    const {rows:[row]}=await db.query(`SELECT
      (SELECT count(*)::int FROM public."SaasPlatformAdmin" WHERE active=true AND "identityIssuer"='LOCAL_PLATFORM_V1' AND "identitySubject"='furkanabanoz') AS admins,
      count(*)::int AS tables, count(*) FILTER(WHERE c.relrowsecurity)::int AS rls
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('SaasSupportTicket','SaasSupportMessage','SaasAnnouncement')`);
    requireCondition(row.admins===1,"ADMIN_NOT_VERIFIED");
    const expected=result.applied===60?3:0;
    requireCondition(row.tables===expected&&row.rls===expected,"SERVICE_SCHEMA_MISMATCH");
    await db.query("COMMIT");
    return result;
  }finally{await db.end();}
}
function prisma(...args){
  const result=spawnSync(process.execPath,["node_modules/prisma/build/index.js",...args],{stdio:"ignore",env:process.env});
  requireCondition(result.status===0,"PRISMA_OPERATION_FAILED");
}
async function main(){
  requireCondition(process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF===branch&&process.env.VERCEL_GIT_REPO_OWNER==="furkanabanoz"&&process.env.VERCEL_GIT_REPO_SLUG==="akilli-bakkal","VERCEL_CONTEXT_REJECTED");
  requireCondition(target(process.env.DIRECT_URL)&&target(process.env.DATABASE_URL),"DATABASE_TARGET_REJECTED");
  const session=new URL(process.env.DATABASE_URL);
  requireCondition(session.hostname.endsWith(".pooler.supabase.com")&&decodeURIComponent(session.username)==="postgres."+project,"SESSION_POOLER_TARGET_REJECTED");
  session.port="5432";session.searchParams.delete("pgbouncer");
  const direct=session.toString();
  requireCondition(target(direct),"SESSION_POOLER_TARGET_REJECTED");
  process.env.DIRECT_URL=direct;
  const before=await inspect(direct);
  if(before.applied===60&&before.pending.length===0){prisma("migrate","status");console.log("SERVICE_DESK_MIGRATION_ALREADY_COMPLETE");return;}
  requireCondition(before.applied===59&&before.pending.length===1&&before.pending[0]===pending,"BASELINE_MISMATCH");
  requireCondition(Date.now()>=rehearsal&&Date.now()-rehearsal<=30*60*1000,"REHEARSAL_EXPIRED");
  console.log("SERVICE_DESK_VERIFIED_TARGET_AND_BASELINE_59");
  prisma("migrate","deploy");
  const after=await inspect(direct);
  requireCondition(after.applied===60&&after.pending.length===0,"FINAL_HISTORY_MISMATCH");
  prisma("migrate","status");
  console.log("SERVICE_DESK_MIGRATION_VERIFIED_60");
}
main().catch(error=>{console.error("SERVICE_DESK_MIGRATION_STOPPED",error instanceof Error&&/^[A-Z0-9_]+$/.test(error.message)?error.message:"OPERATION_FAILED");process.exitCode=1;});
