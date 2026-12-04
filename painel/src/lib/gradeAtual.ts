import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config, pastaDados } from "./config";
import { ordenar, validarVagas, type Vaga } from "./grade";

type DoArquivo = { estado: "ausente" | "invalido" } | { estado: "valido"; vagas: Vaga[] };

function doArquivo(): DoArquivo {
  const caminho = join(pastaDados(), "grade.json");
  if (!existsSync(caminho)) return { estado: "ausente" };
  try {
    const r = validarVagas(JSON.parse(readFileSync(caminho, "utf-8"))?.vagas);
    if ("vagas" in r) return { estado: "valido", vagas: r.vagas };
  } catch { /* ilegível */ }
  return { estado: "invalido" };
}

/** True quando grade.json existe mas não vale. Nesse caso o painel mostra a grade do estudio.toml. */
export function arquivoDaGradeInvalido(): boolean {
  return doArquivo().estado === "invalido";
}

/** Grade em vigor. Se grade.json (gravado pela tela Grade) existe e é válido, vale ele. Senão valem as vagas do estudio.toml. */
export function grade(): Vaga[] {
  const a = doArquivo();
  if (a.estado === "valido") return a.vagas;
  const lista = (config().grade?.vaga ?? []) as Record<string, any>[];
  return ordenar(
    lista.map((v) => ({
      hora: String(v.hora),
      rotulo: String(v.rotulo ?? v.hora),
      dias: (v.dias ?? [1, 2, 3, 4, 5, 6, 7]).map(Number),
    })),
  );
}
