// Daily job: find recent announcements, label them, pre-build the top paths.
// Run: npm run just-happened            (default: last 30 days, pre-build 3 paths)
//      npm run just-happened -- --days 14 --build 5
import "../lib/loadEnv";
import { ingest, pregenerate } from "../lib/justHappened";

const arg = (name: string, d: number) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};

async function main() {
  const days = arg("--days", 30);
  const build = arg("--build", 3);
  console.log(`Looking for announcements from the last ${days} days…`);
  await ingest(days);
  if (build > 0) await pregenerate(build);
  console.log("Done. Open Huginn to see the topics.");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
