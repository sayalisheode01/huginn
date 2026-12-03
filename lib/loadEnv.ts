// Scripts (evals, jobs, MCP server) run outside Next.js, so load .env.local here.
// Also switch to the project folder, so the database and keys are found even
// when Claude Desktop starts the MCP server from somewhere else.
import path from "node:path";
import { config } from "dotenv";

const root = path.resolve(__dirname, "..");
process.chdir(root);
config({ path: path.join(root, ".env.local"), quiet: true });
config({ path: path.join(root, ".env"), quiet: true });
