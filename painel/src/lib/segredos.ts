// Gravação do arquivo de segredos (NOME=valor) e de arquivos JSON sigilosos. Sem importar nada do projeto,
// para o teste conseguir rodar este arquivo direto no node. O formato é o que motor/estudio/config.py lê:
// o valor é tudo o que vem depois do primeiro "=", sem aspas e sem escape.
import { chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const NOME_VAR = /^[A-Za-z_][A-Za-z0-9_]*$/;
// as mesmas quebras que o Python separa com splitlines(), mais o caractere nulo
const QUEBRA = /[\r\n\0\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/;

/** Devolve o motivo se o valor não pode ir para o arquivo, ou null se está tudo certo. */
export function motivoInvalido(nome: string, valor: string): string | null {
  if (!NOME_VAR.test(nome)) return `O nome da variável ${nome} não vale.`;
  if (!valor) return `O valor de ${nome} está vazio.`;
  if (QUEBRA.test(valor)) return `O valor de ${nome} tem quebra de linha. Cole o valor em uma linha só.`;
  if (valor !== valor.trim()) return `O valor de ${nome} começa ou termina com espaço.`;
  return null;
}

/** Se o caminho é um link simbólico (mesmo quebrado), devolve o arquivo para onde ele aponta. Assim a gravação não troca o link. */
function alvoDoLink(caminho: string): string {
  try {
    return realpathSync(caminho);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  let atual = caminho;
  for (let i = 0; i < 16; i++) {
    let st;
    try { st = lstatSync(atual); } catch { return atual; }
    if (!st.isSymbolicLink()) return atual;
    atual = resolve(dirname(atual), readlinkSync(atual));
  }
  throw new Error("Link simbólico em volta demais.");
}

/** Fila simples: cada tarefa começa depois que a anterior terminou, para duas ações juntas não se atropelarem. */
const fila = globalThis as typeof globalThis & { __estudioFilaGravacao?: Promise<unknown> };
export function serializar<T>(tarefa: () => T | Promise<T>): Promise<T> {
  const vez = (fila.__estudioFilaGravacao ?? Promise.resolve()).then(tarefa);
  fila.__estudioFilaGravacao = vez.catch(() => undefined);
  return vez;
}

function trocarAtomico(caminho: string, texto: string): void {
  const alvo = alvoDoLink(caminho);
  mkdirSync(dirname(alvo), { recursive: true, mode: 0o700 });
  const tmp = join(dirname(alvo), `.${basename(alvo)}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    const fd = openSync(tmp, "wx", 0o600);
    try {
      writeSync(fd, texto);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chmodSync(tmp, 0o600);
    renameSync(tmp, alvo);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Grava NOME=valor no arquivo de segredos. Troca a linha de uma chave que já existe, acrescenta as que faltam
 * e deixa o resto (outras chaves e comentários) como estava. Arquivo temporário e rename, permissão 600.
 * Se qualquer valor for inválido, nada é gravado e a função levanta Error com a mensagem pronta para mostrar.
 */
export function gravarSegredos(arquivo: string, novos: Record<string, string>): void {
  for (const [nome, valor] of Object.entries(novos)) {
    const motivo = motivoInvalido(nome, valor);
    if (motivo) throw new Error(motivo);
  }
  let linhas: string[] = [];
  try {
    linhas = readFileSync(arquivo, "utf-8").split(/\r?\n/);
    if (linhas[linhas.length - 1] === "") linhas.pop();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const pendentes = new Map(Object.entries(novos));
  const saida: string[] = [];
  const jaTrocadas = new Set<string>();
  for (const linha of linhas) {
    const s = linha.trim();
    const i = linha.indexOf("=");
    const chave = s && !s.startsWith("#") && i > 0 ? linha.slice(0, i).trim() : "";
    if (chave && pendentes.has(chave)) {
      if (!jaTrocadas.has(chave)) saida.push(`${chave}=${pendentes.get(chave)}`);
      jaTrocadas.add(chave);
      pendentes.delete(chave);
    } else if (chave && jaTrocadas.has(chave)) {
      continue; // linha repetida da mesma chave: fica só a nova
    } else {
      saida.push(linha);
    }
  }
  for (const [chave, valor] of pendentes) saida.push(`${chave}=${valor}`);
  trocarAtomico(arquivo, saida.join("\n") + "\n");
}

/** Tira do arquivo de segredos as linhas das chaves dadas e deixa o resto como estava. Arquivo ou chave que não existem não são erro. */
export function removerSegredos(arquivo: string, nomes: string[]): void {
  let texto: string;
  try {
    texto = readFileSync(arquivo, "utf-8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  const alvo = new Set(nomes);
  const linhas = texto.split(/\r?\n/);
  if (linhas[linhas.length - 1] === "") linhas.pop();
  const saida = linhas.filter((l) => {
    const i = l.indexOf("=");
    return !(i > 0 && !l.trim().startsWith("#") && alvo.has(l.slice(0, i).trim()));
  });
  if (saida.length === linhas.length) return;
  trocarAtomico(arquivo, saida.length ? saida.join("\n") + "\n" : "");
}

/** Grava um JSON sigiloso (cliente e token do Google, conexoes.json) com permissão 600, e a pasta criada com 700. */
export function gravarJsonSeguro(caminho: string, dados: unknown): void {
  trocarAtomico(caminho, JSON.stringify(dados, null, 1) + "\n");
}

/** Grava vários JSON sigilosos juntos. Se um falhar, os que já foram gravados voltam ao que eram. */
export function gravarJsonJuntos(itens: [string, unknown][]): void {
  const antes = itens.map(([c]) => { try { return readFileSync(alvoDoLink(c), "utf-8"); } catch { return null; } });
  const feitos: number[] = [];
  try {
    itens.forEach(([c, d], i) => { gravarJsonSeguro(c, d); feitos.push(i); });
  } catch (e) {
    for (const i of feitos) {
      try {
        if (antes[i] === null) rmSync(alvoDoLink(itens[i][0]), { force: true });
        else trocarAtomico(itens[i][0], antes[i] as string);
      } catch { /* melhor esforço */ }
    }
    throw e;
  }
}

/** Das variáveis dadas, as que estão definidas no ambiente do processo. O ambiente vale mais que o arquivo de segredos. */
export function noAmbiente(vars: string[], env: Record<string, string | undefined> = process.env): string[] {
  return vars.filter((v) => !!env[v]);
}
