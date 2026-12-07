// MIT. Run from ChippedBox. --check never changes the checked-in artifact.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const cargo = path.join(homedir(), ".cargo/bin", process.platform === "win32" ? "cargo.exe" : "cargo");
const result = spawnSync(cargo, ["run", "--quiet", "--manifest-path", "engine/Cargo.toml", "-p", "cb-cli", "--", "devices"], {encoding:"utf8", timeout:180000});
if (result.error) throw result.error;
if (result.status) { process.stderr.write(result.stderr); process.exit(result.status); }
const output = result.stdout.replace(/\r\n/g, "\n");
const file = "web/src/generated/devices.json";
if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== output) throw new Error("Stale devices.json: run npm run devices:generate");
} else { mkdirSync(path.dirname(file), {recursive:true}); writeFileSync(file, output); }
