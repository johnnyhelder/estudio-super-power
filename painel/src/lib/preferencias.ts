// conexoes.json na pasta de dados. A tela Conexões grava aqui, e este arquivo vale mais que o estudio.toml
// para instagram.ativo, youtube.ativo e avisos.modo. É o espelho de carregar() em motor/estudio/config.py.
// Sem importar nada do projeto, para o teste rodar este arquivo direto no node.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gravarJsonSeguro } from "./segredos.ts";
import { comTrava, epocaValida, listaDeEmails } from "./acesso.ts";
import { lerGpu, type ConfigGpu } from "./gpu.ts";

export type Preferencias = {
  instagram?: { ativo: boolean };
  youtube?: { ativo: boolean };
  avisos?: { modo: "telegram" | "nenhum" };
  /** Entrada do painel. "email" só vale com a lista de e-mails autorizados válida. */
  painel?: { login?: "senha" | "email"; emails?: string[]; remetente?: string; epoca?: number };
  /** Máquina com GPU. Vale mais que a seção [gpu] do estudio.toml. */
  gpu?: Partial<ConfigGpu>;
};

/** Tudo o que o arquivo guarda. "info" são só rótulos para a tela (nome da conta, canal), nunca segredos. */
export type Conexoes = Preferencias & { info?: Record<string, Record<string, unknown>> };

export function lerConexoes(pasta: string): Conexoes {
  try {
    const dados = JSON.parse(readFileSync(join(pasta, "conexoes.json"), "utf-8"));
    return dados && typeof dados === "object" && !Array.isArray(dados) ? (dados as Conexoes) : {};
  } catch {
    return {};
  }
}

/** Texto do toml, ou o padrão quando a chave falta ou está vazia (arquivo_cliente = "" não aponta para a pasta do painel). */
export function valorOuPadrao(valor: unknown, padrao: string): string {
  return (typeof valor === "string" ? valor.trim() : "") || padrao;
}

/** Só os valores que valem. Valor de tipo errado é ignorado, como no motor. */
export function lerPreferencias(pasta: string): Preferencias {
  const d = lerConexoes(pasta) as Record<string, any>;
  const out: Preferencias = {};
  for (const rede of ["instagram", "youtube"] as const) {
    if (typeof d[rede]?.ativo === "boolean") out[rede] = { ativo: d[rede].ativo };
  }
  if (d.avisos?.modo === "telegram" || d.avisos?.modo === "nenhum") out.avisos = { modo: d.avisos.modo };
  const g = lerGpu(d.gpu);
  if (Object.keys(g).length) out.gpu = g;
  const p = d.painel;
  if (p && typeof p === "object" && !Array.isArray(p)) {
    const emails = listaDeEmails(p.emails);
    const remetente = typeof p.remetente === "string" && p.remetente.trim() && p.remetente.length <= 200 && !/[\r\n\0]/.test(p.remetente) ? p.remetente.trim() : "";
    const painel: NonNullable<Preferencias["painel"]> = {};
    if (emails) painel.emails = emails;
    if (remetente) painel.remetente = remetente;
    if (p.login === "senha" || (p.login === "email" && emails)) painel.login = p.login;
    if (epocaValida(p.epoca) > 0) painel.epoca = p.epoca;
    if (Object.keys(painel).length) out.painel = painel;
  }
  return out;
}

/** O estudio.toml com as preferências por cima. */
export function aplicarPreferencias(toml: Record<string, any>, prefs: Preferencias): Record<string, any> {
  const efetivo: Record<string, any> = { ...toml };
  for (const [nome, valores] of Object.entries(prefs)) efetivo[nome] = { ...(toml[nome] ?? {}), ...valores };
  return efetivo;
}

/** Muda o arquivo com uma função, mantendo o que a função não tocar. Gravação atômica, permissão 600, com a mesma trava que o motor usa. */
export function atualizarConexoes(pasta: string, mudar: (atual: Conexoes) => Conexoes): void {
  comTrava(pasta, () => gravarJsonSeguro(join(pasta, "conexoes.json"), mudar(lerConexoes(pasta))), { arquivo: "conexoes.json" });
}
