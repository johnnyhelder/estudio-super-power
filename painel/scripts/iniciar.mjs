// Sobe o painel na porta de [painel].porta do estudio.toml, só em 127.0.0.1.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { parse } from "smol-toml";

const arquivo = resolve(process.env.ESTUDIO_CONFIG || "estudio.toml");
let porta = 3400;
try {
  const cfg = parse(readFileSync(arquivo, "utf-8"));
  porta = Number(cfg.painel?.porta) || porta;
} catch {
  console.error(`Não achei ${arquivo}. Defina ESTUDIO_CONFIG com o caminho do estudio.toml.`);
  process.exit(1);
}
process.env.ESTUDIO_CONFIG = arquivo;
const bin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const filho = spawn(process.execPath, [bin, "start", "-H", "127.0.0.1", "-p", String(porta)], { stdio: "inherit" });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => filho.kill(s));
filho.on("exit", (codigo) => process.exit(codigo ?? 0));
