import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";

type Tabela = Record<string, any>;

export type Vaga = { hora: string; rotulo: string; dias: number[] };

function expandir(p: string): string {
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}

export function caminhoConfig(): string {
  return resolve(expandir(process.env.ESTUDIO_CONFIG || "estudio.toml"));
}

/** Lê o estudio.toml a cada chamada (o arquivo é pequeno e assim mudanças valem sem reiniciar). */
export function config(): Tabela {
  const arq = caminhoConfig();
  if (!existsSync(arq)) {
    throw new Error(`Não achei ${arq}. Defina ESTUDIO_CONFIG com o caminho do estudio.toml.`);
  }
  return parse(readFileSync(arq, "utf-8")) as Tabela;
}

export function pastaDados(): string {
  return resolve(expandir(config().pastas?.dados ?? "~/estudio-dados"));
}

/** Arquivo de segredos indicado em [pastas].env, no formato NOME=valor. */
function lerSegredos(): Record<string, string> {
  const indicado = config().pastas?.env;
  const valores: Record<string, string> = {};
  // sem a chave, vale o mesmo padrão do motor: o arquivo de segredos dentro da pasta de dados
  const arq = indicado ? resolve(expandir(String(indicado))) : join(pastaDados(), ".env");
  if (!existsSync(arq)) return valores;
  // valor cru: tudo depois do primeiro "=", sem aspas e sem escape (igual ao motor)
  for (const bruta of readFileSync(arq, "utf-8").split(/\r?\n/)) {
    if (!bruta.trim() || bruta.trimStart().startsWith("#") || !bruta.includes("=")) continue;
    const i = bruta.indexOf("=");
    valores[bruta.slice(0, i).trim()] = bruta.slice(i + 1);
  }
  return valores;
}

/** Segredo pelo NOME da variável: primeiro o ambiente, depois o arquivo de segredos. */
export function segredo(nomeVar: string): string {
  return process.env[nomeVar] || lerSegredos()[nomeVar] || "";
}

export function projeto() {
  const p = config().projeto ?? {};
  return {
    nome: String(p.nome ?? "Estúdio"),
    perfil: String(p.perfil ?? ""),
    fuso: String(p.fuso ?? "America/Sao_Paulo"),
  };
}

export function painel() {
  const p = config().painel ?? {};
  return {
    url: String(p.url ?? ""),
    varSenha: String(p.var_senha ?? "PAINEL_SENHA"),
    varSegredo: String(p.var_segredo_sessao ?? "PAINEL_SEGREDO"),
  };
}

export function grade(): Vaga[] {
  const lista = (config().grade?.vaga ?? []) as Tabela[];
  return lista
    .map((v) => ({
      hora: String(v.hora),
      rotulo: String(v.rotulo ?? v.hora),
      dias: (v.dias ?? [1, 2, 3, 4, 5, 6, 7]).map(Number),
    }))
    .sort((a, b) => a.hora.localeCompare(b.hora));
}

export function midiaPasta() {
  const c = config().midia?.pasta ?? {};
  return {
    dir: c.dir ? resolve(expandir(String(c.dir))) : "",
    varSegredo: String(c.var_segredo ?? "MIDIA_SEGREDO"),
  };
}
