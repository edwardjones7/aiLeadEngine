import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const [job] = await sql`SELECT id, status, result FROM background_jobs WHERE id = 'cmr8ohrbg000004jvamh2b33t'`;
const r = JSON.parse(job.result);
console.log(`status: ${job.status}, phase: ${r.phase}`);
for (const l of (r.logs || []).slice(-8)) console.log(`  ${l.message || l.msg || ""}`);
const [c] = await sql`SELECT COUNT(*) AS n FROM leads`;
console.log("leads:", c.n);
