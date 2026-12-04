import { copyFileSync, existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { pastaDados } from "./config";
import type { Vaga } from "./grade";
import { arquivoDaGradeInvalido } from "./gradeAtual";

export type Situacao = "aguarda" | "aprovada" | "atrasada" | "publicando" | "publicada" | "falhou" | "reprovada" | "sistema";

export type Peca = {
  id: string;
  titulo: string;
  tipo: "video" | "carrossel" | string;
  quando: string;
  camada?: string | null;
  sistema: boolean;
  situacao: Situacao;
  problemas: string[];
  aprovada: boolean;
  motivo?: string | null;
  passos: string[];
  resultados: Record<string, string>;
  falhas: Record<string, string>;
  capa_pendente?: unknown;
  legenda: string;
  youtube_titulo: string;
  youtube_descricao: string;
  arquivos: {
    video?: string | null;
    slides: string[];
    capa_instagram?: string | null;
    capa_youtube?: string | null;
    imagens: string[];
  };
  pedidos: { quando: string; texto: string; slide?: number | null }[];
};

export type Fila = { atualizado: string; projeto: string; modo: string; parado: boolean; pecas: Peca[] };

export const ID_PECA = /^[A-Za-z0-9_-]{1,100}$/;
export const CAPA_NOME = /^[\w][\w.-]*\.(png|jpe?g|webp)$/i;

export function pastaFila(): string { return join(pastaDados(), "fila"); }

/** Lê o que o motor grava em estado/fila.json. Devolve null se ainda não existe. */
export function lerFila(): Fila | null {
  try {
    const f = JSON.parse(readFileSync(join(pastaDados(), "estado", "fila.json"), "utf-8")) as Fila;
    f.pecas = (f.pecas ?? []).sort((a, b) => a.quando.localeCompare(b.quando));
    return f;
  } catch {
    return null;
  }
}

export function lerPeca(id: string): Peca | null {
  return lerFila()?.pecas.find((p) => p.id === id) ?? null;
}

export type Modo = "ensaio" | "ao_vivo" | "parado";

/** O modo vem direto dos arquivos da fila, sem esperar o motor atualizar o resumo. */
export function modoAtual(): Modo {
  const f = pastaFila();
  if (existsSync(join(f, "PARADO"))) return "parado";
  return existsSync(join(f, "AO_VIVO")) ? "ao_vivo" : "ensaio";
}

export type Acao = {
  peca: string;
  acao: "aprovar" | "reprovar" | "alterar" | "legenda" | "adiar" | "capa" | "excluir";
  texto?: string;
  rede?: string;
  slide?: number;
};

/** Grava a ação com nome temporário e renomeia no fim, como o motor espera. */
export function gravarAcao(a: Acao): void {
  const dir = join(pastaDados(), "acoes");
  mkdirSync(dir, { recursive: true });
  const base = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const tmp = join(dir, `.${base}.tmp`);
  writeFileSync(tmp, JSON.stringify(a, null, 1), { encoding: "utf-8", mode: 0o640 });
  renameSync(tmp, join(dir, `${base}.json`));
}

/** Ações já gravadas que o motor ainda não aplicou. */
export function acoesPendentes(id?: string): Acao[] {
  const dir = join(pastaDados(), "acoes");
  if (!existsSync(dir)) return [];
  const out: Acao[] = [];
  for (const nome of readdirSync(dir)) {
    if (!nome.endsWith(".json") || nome.startsWith(".")) continue;
    try {
      const a = JSON.parse(readFileSync(join(dir, nome), "utf-8")) as Acao;
      if (!id || a.peca === id) out.push(a);
    } catch { /* arquivo em escrita ou ilegível */ }
  }
  return out;
}

const EXT_MIDIA: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/mp4",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
};

export function tipoMidia(nome: string): string | null {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  return EXT_MIDIA[ext] ?? null;
}

/**
 * Resolve um arquivo de mídia dentro de uma pasta base, sem deixar sair dela.
 * Devolve null para qualquer caminho suspeito, inexistente ou de tipo que não seja mídia.
 */
export function arquivoSeguro(base: string, partes: string[]): { caminho: string; tipo: string; tamanho: number } | null {
  if (!partes.length || partes.some((p) => !p || p === "." || p === ".." || p.startsWith(".") || /[\\\0]/.test(p))) return null;
  const raiz = resolve(base);
  const alvo = resolve(raiz, ...partes);
  if (alvo !== raiz && !alvo.startsWith(raiz + sep)) return null;
  const tipo = tipoMidia(alvo);
  if (!tipo) return null;
  try {
    // link simbólico que sai da pasta da peça não vale: confere o destino real
    const real = realpathSync(alvo);
    const raizReal = realpathSync(raiz);
    if (real !== raizReal && !real.startsWith(raizReal + sep)) return null;
    const st = statSync(real);
    if (!st.isFile()) return null;
    return { caminho: real, tipo, tamanho: st.size };
  } catch {
    return null;
  }
}

/** Grava grade.json na pasta de dados com arquivo temporário e rename, para nunca ficar pela metade. */
export function gravarGrade(vagas: Vaga[]): void {
  const dir = pastaDados();
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.grade.${randomBytes(4).toString("hex")}.tmp`);
  const alvo = join(dir, "grade.json");
  try {
    // arquivo com erro: guarda uma cópia ao lado antes de substituir
    if (arquivoDaGradeInvalido()) copyFileSync(alvo, `${alvo}.invalido`);
    writeFileSync(tmp, JSON.stringify({ vagas }, null, 1), { encoding: "utf-8", mode: 0o640 });
    renameSync(tmp, alvo);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
