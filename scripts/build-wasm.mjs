import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
const cargo = path.join(homedir(), ".cargo", "bin", process.platform === "win32" ? "cargo.exe" : "cargo");
const result = spawnSync(cargo, ["build", "--manifest-path", "engine/Cargo.toml", "-p", "cb-wasm", "--release", "--target", "wasm32-unknown-unknown"], { stdio: "inherit" });
if (result.error) throw result.error;
if (result.status) process.exit(result.status);
mkdirSync("website", { recursive: true });
copyFileSync("engine/target/wasm32-unknown-unknown/release/cb_wasm.wasm", "website/chippedbox_engine.wasm");

copyFileSync(path.join("runtime", "chippedbox_worklet.js"), path.join("website", "chippedbox_worklet.js"));

// Separate offline build preserves each browser's legacy Math rounding without
// changing the deterministic worklet/native engine.
const offline = spawnSync(cargo, ["build", "--manifest-path", "engine/Cargo.toml", "-p", "cb-wasm", "--release", "--target", "wasm32-unknown-unknown", "--features", "browser-math"], { stdio: "inherit" });
if (offline.error) throw offline.error;
if (offline.status) process.exit(offline.status);
copyFileSync("engine/target/wasm32-unknown-unknown/release/cb_wasm.wasm", "website/chippedbox_export.wasm");
