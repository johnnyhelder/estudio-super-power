import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";
import { listaDeEmails, modoEfetivo } from "./acesso.ts";
import { aplicarPreferencias, lerPreferencias } from "./preferencias.ts";

type Tabela = Record<string, any>;

function expandir(p: string): string {
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}

export function caminhoConfig(): string {
  return resolve(expandir(process.env.ESTUDIO_CONFIG || "estudio.toml"));
}

/** Caminho de arquivo escrito no estudio.toml, com o "~" resolvido. */
export function caminhoDe(valor: string): string {
  return resolve(expandir(valor));
}

/** O estudio.toml puro, lido a cada chamada (o arquivo é pequeno e assim mudanças valem sem reiniciar). */
function configToml(): Tabela {
  const arq = caminhoConfig();
  if (!existsSync(arq)) {
    throw new Error(`Não achei ${arq}. Defina ESTUDIO_CONFIG com o caminho do estudio.toml.`);
  }
  return parse(readFileSync(arq, "utf-8")) as Tabela;
}

/**
 * A configuração em vigor: o estudio.toml com o conexoes.json por cima (instagram.ativo, youtube.ativo e
 * avisos.modo). É o espelho de carregar() em motor/estudio/config.py.
 */
export function config(): Tabela {
  const toml = configToml();
  const prefs = lerPreferencias(resolve(expandir(toml.pastas?.dados ?? "~/estudio-dados")));
  const efetivo = aplicarPreferencias(toml, prefs);
  // a época das sessões vive só no conexoes.json: o que estiver no estudio.toml não conta
  efetivo.painel = { ...(efetivo.painel ?? {}), epoca: prefs.painel?.epoca ?? 0 };
  return efetivo;
}

export function pastaDados(): string {
  return resolve(expandir(configToml().pastas?.dados ?? "~/estudio-dados"));
}

/** Arquivo de segredos indicado em [pastas].env, no formato NOME=valor. */
export function caminhoSegredos(): string {
  const indicado = configToml().pastas?.env;
  // sem a chave, vale o mesmo padrão do motor: o arquivo de segredos dentro da pasta de dados
  return indicado ? resolve(expandir(String(indicado))) : join(pastaDados(), ".env");
}

function lerSegredos(): Record<string, string> {
  const valores: Record<string, string> = {};
  const arq = caminhoSegredos();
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
  const emails = listaDeEmails(p.emails) ?? [];
  return {
    url: String(p.url ?? ""),
    varSenha: String(p.var_senha ?? "PAINEL_SENHA"),
    varSegredo: String(p.var_segredo_sessao ?? "PAINEL_SEGREDO"),
    varResend: String(p.var_resend ?? "RESEND_API_KEY"),
    /** "senha" (padrão) ou "email". O modo e-mail só vale com pelo menos um e-mail autorizado. */
    login: modoEfetivo(p.login, emails),
    emails,
    remetente: typeof p.remetente === "string" ? p.remetente.trim() : "",
    /** Número que entra na chave das sessões. Subir o número encerra todas (troca de modo e "sair de todos"). */
    epoca: Number.isInteger(p.epoca) && p.epoca > 0 ? (p.epoca as number) : 0,
  };
}

export function midiaPasta() {
  const c = config().midia?.pasta ?? {};
  return {
    dir: c.dir ? resolve(expandir(String(c.dir))) : "",
    varSegredo: String(c.var_segredo ?? "MIDIA_SEGREDO"),
  };
}
