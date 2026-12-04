// Login por código enviado por e-mail. Aqui vive só a lógica, sem Next e sem rede, para o teste rodar direto no node.
// O estado dos códigos fica em acesso-codigos.json na pasta de dados (permissão 600). Lá entra só o HMAC do código,
// nunca o código. A chave do HMAC é o segredo de sessão, e o motor (python3 -m estudio painel codigo) grava o
// código de emergência neste mesmo arquivo, no mesmo formato. O motor e o painel gravam o arquivo, então toda leitura
// e gravação passa por comTrava() (arquivo de trava criado com abertura exclusiva, igual no motor).
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { closeSync, constants, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync, linkSync } from "node:fs";
import { join } from "node:path";
import { gravarJsonSeguro } from "./segredos.ts";

export const VALIDADE_ACESSO_MS = 10 * 60 * 1000;
export const MAX_ERROS_CODIGO = 5;
export const MAX_EMAILS = 10;
const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
// Por e-mail (e finalidade), 1 envio por minuto em cada navegador, 5 por hora e 15 por dia. No total, 20 envios reais por
// hora (o plano gratuito do Resend é pequeno). Até 3 códigos vigentes por e-mail, um por navegador.
const POR_EMAIL_HORA = 5;
const POR_EMAIL_DIA = 15;
const GLOBAL_HORA = 20;
const MAX_VIGENTES = 3;

export type Finalidade = "login" | "teste" | "emergencia";
/** `b` é o HMAC do identificador do navegador que pediu o código (vazio no teste e no código de emergência). */
type Entrada = { h: string; ate: number; erros: number; b: string };
type Estado = { v: 2; codigos: Record<string, Entrada[]>; envios: Record<string, number[]>; global: number[] };

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

/** E-mail em minúsculas e sem espaços, ou "" se não parece um e-mail. */
export function normalizarEmail(texto: unknown): string {
  const e = typeof texto === "string" ? texto.trim().toLowerCase() : "";
  return e.length <= 254 && EMAIL.test(e) ? e : "";
}

/** A lista de e-mails autorizados, ou null se não vale (vazia, mais de 10 ou com um item inválido). Sem repetidos. */
export function listaDeEmails(valor: unknown): string[] | null {
  if (!Array.isArray(valor)) return null;
  const lista: string[] = [];
  for (const x of valor) {
    const e = normalizarEmail(x);
    if (!e) return null;
    if (!lista.includes(e)) lista.push(e);
  }
  return lista.length >= 1 && lista.length <= MAX_EMAILS ? lista : null;
}

/** Texto do campo (um por linha, ou separados por vírgula) em lista, com a mensagem pronta se algo não vale. */
export function lerEmailsDoTexto(texto: string): { ok: true; emails: string[] } | { ok: false; erro: string } {
  const itens = texto.split(/[\s,;]+/).filter(Boolean);
  if (!itens.length) return { ok: false, erro: "Informe pelo menos um e-mail." };
  const ruim = itens.find((x) => !normalizarEmail(x));
  if (ruim) return { ok: false, erro: `"${ruim.slice(0, 60)}" não parece um e-mail. Confira e tente de novo.` };
  const lista = listaDeEmails(itens);
  if (!lista) return { ok: false, erro: `Use de 1 a ${MAX_EMAILS} e-mails.` };
  return { ok: true, emails: lista };
}

/** Remetente no formato "Nome <voce@dominio.com>" ou só o endereço. */
export function remetenteValido(texto: string): boolean {
  const t = texto.trim();
  if (t.length > 200 || /[\r\n\0]/.test(t)) return false;
  if (normalizarEmail(t)) return true;
  const m = /^([^<>"\r\n@]{1,80}?)\s*<([^<>\s]+)>$/.exec(t);
  return !!m && !!normalizarEmail(m[2]);
}

/** O modo que vale. "email" só vale com pelo menos um e-mail autorizado, para ninguém ficar sem entrada. */
export function modoEfetivo(login: unknown, emails: string[]): "senha" | "email" {
  return login === "email" && emails.length > 0 ? "email" : "senha";
}

/** A senha só vale na web no modo senha. No modo e-mail ela é recusada, mesmo certa. */
export function senhaValeNaWeb(modo: "senha" | "email"): boolean {
  return modo === "senha";
}

/** O modo e-mail só liga depois que um código de teste enviado a um e-mail da lista foi digitado de volta, com a chave e o remetente de agora. */
export function podeLigarModoEmail(o: { testado: string; emails: string[]; chaveSalva: boolean; remetente: string }): string | null {
  if (!o.chaveSalva) return "Falta salvar a chave do Resend.";
  if (!remetenteValido(o.remetente) || !o.emails.length) return "Falta informar o remetente e os e-mails com acesso.";
  if (!o.testado || !o.emails.includes(o.testado)) return "Antes de ligar, envie um código de teste e digite o código que chegou.";
  return null;
}

/** Selo do teste confirmado. Só vale enquanto a chave do Resend e o remetente forem os mesmos de quando o teste foi feito. */
export function seloDoTeste(chave: string, chaveResend: string, remetente: string): string {
  return createHmac("sha256", chave).update(`selo|${chaveResend}|${remetente}`).digest("hex");
}

/** O e-mail do teste confirmado, se o selo guardado bate com a chave do Resend e o remetente de agora e o e-mail ainda está na lista. Senão "". */
export function testeVigente(testado: unknown, o: { chave: string; chaveResend: string; remetente: string; emails: string[] }): string {
  const t = testado as { email?: unknown; h?: unknown } | undefined;
  if (typeof t?.email !== "string" || typeof t.h !== "string" || !o.emails.includes(t.email)) return "";
  return iguaisHex(t.h, seloDoTeste(o.chave, o.chaveResend, o.remetente)) ? t.email : "";
}

/** Época válida: inteiro de 0 a 10^15. Ausente, de outro tipo ou fora disso vale 0. */
export function epocaValida(n: unknown): number {
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1e15 ? (n as number) : 0;
}

/**
 * A próxima época das sessões, guardada só em painel.epoca do conexoes.json (o estudio.toml não conta). Sempre maior que a atual,
 * e nunca menor que o tempo em segundos, para não repetir um número já usado nem se o arquivo for recriado.
 * Subir o número encerra todas as sessões.
 */
export function proximaEpoca(painel: unknown, agoraS: number = Math.floor(Date.now() / 1000)): number {
  return Math.max(epocaValida((painel as { epoca?: unknown } | undefined)?.epoca) + 1, agoraS);
}

// ---------------------------------------------------------------- limites por IP e teto global

export const SENHA_MIN = 12;
/** Senha configurada com menos de 12 caracteres (contados por caractere, não por byte). */
export function senhaCurtaDemais(senha: string): boolean {
  return !!senha && [...senha].length < SENHA_MIN;
}

const MIN_MS = 60_000;
export const JANELA_ERROS_MS = 15 * MIN_MS;
export const MAX_ERROS_IP = 10;
export const MAX_IPS = 10_000;
export const TETO_SENHA_POR_SEGUNDO = 5;

type EntradaIp = { t: number[]; ate: number };
export type LimiteIp = { reservar: (ip: string, agora?: number) => boolean; zerar: (ip: string) => void; tamanho: () => number };

/**
 * Limite por endereço IP. reservar() conta a tentativa na hora, de forma síncrona, ANTES de conferir qualquer coisa, então
 * pedidos simultâneos não passam do limite. Devolve false se o IP já está no limite. Com `bloquear`, ao chegar no limite o IP
 * fica bloqueado pela janela inteira a partir daquele momento. Sem `bloquear` a janela é deslizante. zerar() apaga o IP (acerto).
 * A memória guarda no máximo `maxIps` endereços: ao estourar, sai o que já venceu e depois os mais antigos.
 */
export function criarLimiteIp(regras: { max: number; janelaMs: number }[], o: { bloquear?: boolean; maxIps?: number; memoria?: Map<string, EntradaIp> } = {}): LimiteIp {
  const memoria = o.memoria ?? new Map<string, EntradaIp>();
  const maxIps = o.maxIps ?? MAX_IPS;
  const maior = Math.max(...regras.map((r) => r.janelaMs));
  return {
    reservar(ip, agora = Date.now()) {
      const e = memoria.get(ip) ?? { t: [], ate: 0 };
      if (e.ate > agora) return false;
      e.t = e.t.filter((x) => x > agora - maior);
      const conta = (r: { janelaMs: number }) => e.t.filter((x) => x > agora - r.janelaMs).length;
      if (regras.some((r) => conta(r) >= r.max)) { memoria.set(ip, e); return false; }
      e.t.push(agora);
      if (o.bloquear) for (const r of regras) if (conta(r) >= r.max) e.ate = Math.max(e.ate, agora + r.janelaMs);
      memoria.delete(ip);
      memoria.set(ip, e);
      if (memoria.size > maxIps) {
        for (const [k, v] of memoria) if (v.ate <= agora && !v.t.some((x) => x > agora - maior)) memoria.delete(k);
        const alvo = Math.floor(maxIps * 0.9);
        for (const k of memoria.keys()) { if (memoria.size <= alvo) break; memoria.delete(k); }
      }
      return true;
    },
    zerar: (ip) => { memoria.delete(ip); },
    tamanho: () => memoria.size,
  };
}

/** Teto de quantas coisas por janela no processo inteiro. tentar() conta e devolve false quando passou do teto. */
export function criarTeto(max: number, janelaMs: number, memoria: number[] = []): { tentar: (agora?: number) => boolean } {
  return {
    tentar(agora = Date.now()) {
      while (memoria.length && memoria[0] <= agora - janelaMs) memoria.shift();
      if (memoria.length >= max) return false;
      memoria.push(agora);
      return true;
    },
  };
}

// ---------------------------------------------------------------- código de emergência

// 16 caracteres de um alfabeto sem 0, 1, I, L e O, em 4 grupos de 4. O motor gera, o painel só confere.
export const ALFABETO_EMERGENCIA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** O código de emergência sem hifens, espaços e diferença de maiúsculas, ou "" se não tem o formato. */
export function normalizarEmergencia(texto: unknown): string {
  const t = typeof texto === "string" ? texto.replace(/[\s-]+/g, "").toUpperCase() : "";
  return t.length === 16 && [...t].every((c) => ALFABETO_EMERGENCIA.includes(c)) ? t : "";
}

// ---------------------------------------------------------------- estado em arquivo, com trava

function arquivo(pasta: string): string {
  return join(pasta, "acesso-codigos.json");
}

export class ErroTravaEmUso extends Error {}

function dono(caminho: string): string {
  try { return readFileSync(caminho, "utf-8"); } catch { return ""; }
}

/** Remove a trava se tem mais de `velhaMs`. Antes de apagar, tira o arquivo do caminho e confere que é o mesmo que foi examinado. */
function removerSeVelha(caminho: string, velhaMs: number): boolean {
  let visto: string;
  try {
    if (Date.now() - statSync(caminho).mtimeMs <= velhaMs) return false;
    visto = readFileSync(caminho, "utf-8");
  } catch { return true; /* a trava sumiu entre as duas chamadas: o laço tenta de novo */ }
  const tmp = `${caminho}.velha.${randomBytes(4).toString("hex")}`;
  try { renameSync(caminho, tmp); } catch { return true; }
  if (dono(tmp) !== visto) {
    // era outra trava, mais nova: devolve ao dono se o caminho ainda está livre
    try { linkSync(tmp, caminho); } catch { /* já há outra trava */ }
  }
  rmSync(tmp, { force: true });
  return true;
}

/**
 * Roda a tarefa com a trava de um arquivo da pasta de dados (por padrão acesso-codigos.json, ou outro em `arquivo`). A trava é um
 * arquivo criado com abertura exclusiva, com um identificador aleatório do dono dentro. Espera até `esperaMs` (300 ms, em passos
 * curtos, para não parar o servidor) e depois falha com ErroTravaEmUso. Uma trava com mais de `velhaMs` é de um processo que
 * morreu e é removida, conferindo que o arquivo removido é o mesmo que foi examinado. Quem solta só apaga a própria trava.
 */
export function comTrava<T>(pasta: string, tarefa: () => T, o: { esperaMs?: number; velhaMs?: number; arquivo?: string } = {}): T {
  const nome = o.arquivo ?? "acesso-codigos.json";
  const caminho = join(pasta, `${nome}.lock`);
  const meu = randomBytes(16).toString("hex");
  const limite = Date.now() + (o.esperaMs ?? 300);
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  for (;;) {
    try {
      const fd = openSync(caminho, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
      try { writeSync(fd, meu); } finally { closeSync(fd); }
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (removerSeVelha(caminho, o.velhaMs ?? 10_000)) continue;
      if (Date.now() >= limite) throw new ErroTravaEmUso(`O arquivo ${nome} está em uso. Tente de novo.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return tarefa(); } finally { if (dono(caminho) === meu) rmSync(caminho, { force: true }); }
}

function lerEstado(pasta: string, agora: number): Estado {
  let d: any = {};
  try { d = JSON.parse(readFileSync(arquivo(pasta), "utf-8")); } catch { /* arquivo novo ou ilegível */ }
  const e: Estado = { v: 2, codigos: {}, envios: {}, global: [] };
  if (d && typeof d === "object") {
    for (const [k, x] of Object.entries<any>(d.codigos ?? {})) {
      const vigentes: Entrada[] = [];
      for (const y of Array.isArray(x) ? x : [x]) {
        if (typeof y?.h === "string" && typeof y.ate === "number" && y.ate > agora) vigentes.push({ h: y.h, ate: y.ate, erros: Number(y.erros) || 0, b: typeof y.b === "string" ? y.b : "" });
      }
      if (vigentes.length) e.codigos[k] = vigentes;
    }
    for (const [k, l] of Object.entries<any>(d.envios ?? {})) {
      const janela = k.startsWith("m:") ? 60_000 : DIA_MS;
      const recentes = Array.isArray(l) ? l.filter((t) => typeof t === "number" && t > agora - janela) : [];
      if (recentes.length) e.envios[k] = recentes;
    }
    if (Array.isArray(d.global)) e.global = d.global.filter((t: unknown) => typeof t === "number" && t > agora - HORA_MS);
  }
  return e;
}

function gravarEstado(pasta: string, e: Estado): void {
  gravarJsonSeguro(arquivo(pasta), e);
}

function nomeDaEntrada(fin: Finalidade, email: string): string {
  return fin === "emergencia" ? "emergencia" : `${fin}:${email}`;
}

/** O HMAC guardado. O motor calcula o mesmo para o código de emergência (veja motor/estudio/acesso.py). */
export function hashDoCodigo(chave: string, fin: Finalidade, email: string, codigo: string): string {
  const texto = fin === "emergencia" ? `emergencia|${codigo}` : `${fin}|${email}|${codigo}`;
  return createHmac("sha256", chave).update(texto).digest("hex");
}

/** O que fica guardado do identificador do navegador (que só existe no cookie). Vazio sem identificador. */
export function hashDoNavegador(chave: string, id: string): string {
  return id ? createHmac("sha256", chave).update(`navegador|${id}`).digest("hex") : "";
}

function iguaisHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export type Motivo = "minuto" | "hora" | "dia" | "global";
type Trava = { esperaMs?: number; velhaMs?: number };

/**
 * Cria um código novo para o e-mail e conta o envio. Cada navegador (identificador `navegador`) tem um código vigente por
 * e-mail, o novo troca o anterior do mesmo navegador, e no máximo 3 ficam vigentes. Se o navegador já pediu no último
 * minuto, ou o e-mail já recebeu 5 na última hora ou 15 no dia, ou o total da hora acabou, não cria nada e diz o motivo.
 * Chamar sempre dentro de serializar().
 */
export function emitirCodigo(o: { pasta: string; chave: string; fin: Exclude<Finalidade, "emergencia">; email: string; navegador?: string; agora?: number; trava?: Trava }): { ok: true; codigo: string } | { ok: false; motivo: Motivo } {
  const agora = o.agora ?? Date.now();
  return comTrava(o.pasta, () => {
    const e = lerEstado(o.pasta, agora);
    const nome = nomeDaEntrada(o.fin, o.email);
    const b = hashDoNavegador(o.chave, o.navegador ?? "");
    const doMinuto = e.envios[`m:${nome}:${b}`] ?? [];
    const doEmail = e.envios[`e:${nome}`] ?? [];
    if (doMinuto.some((t) => t > agora - 60_000)) return { ok: false as const, motivo: "minuto" as const };
    if (doEmail.filter((t) => t > agora - HORA_MS).length >= POR_EMAIL_HORA) return { ok: false as const, motivo: "hora" as const };
    if (doEmail.length >= POR_EMAIL_DIA) return { ok: false as const, motivo: "dia" as const };
    if (e.global.length >= GLOBAL_HORA) return { ok: false as const, motivo: "global" as const };
    const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const outros = (e.codigos[nome] ?? []).filter((x) => x.b !== b);
    e.codigos[nome] = [...outros, { h: hashDoCodigo(o.chave, o.fin, o.email, codigo), ate: agora + VALIDADE_ACESSO_MS, erros: 0, b }].slice(-MAX_VIGENTES);
    e.envios[`m:${nome}:${b}`] = [...doMinuto, agora];
    e.envios[`e:${nome}`] = [...doEmail, agora];
    e.global.push(agora);
    gravarEstado(o.pasta, e);
    return { ok: true as const, codigo };
  }, o.trava);
}

export type Conferencia = "ok" | "errado" | "vencido" | "esgotado";

/**
 * Confere o código. Certo vale uma vez só. No login, só vale o código pedido pelo mesmo navegador (`navegador`), então
 * quem não pediu o código não gasta as tentativas dele. Errado conta uma tentativa, e na quinta o código é invalidado.
 * O código de emergência não tem limite de erros, porque tem 16 caracteres que ninguém adivinha.
 * Sem código vigente devolve "vencido". Chamar sempre dentro de serializar().
 */
export function conferirCodigo(o: { pasta: string; chave: string; fin: Finalidade; email: string; codigo: string; navegador?: string; agora?: number; trava?: Trava }): Conferencia {
  const agora = o.agora ?? Date.now();
  return comTrava(o.pasta, () => {
    const e = lerEstado(o.pasta, agora);
    const nome = nomeDaEntrada(o.fin, o.email);
    const lista = e.codigos[nome] ?? [];
    if (o.fin === "emergencia") {
      if (!lista.length) return "vencido";
      const codigo = normalizarEmergencia(o.codigo);
      const h = hashDoCodigo(o.chave, "emergencia", "", codigo);
      if (!codigo || !lista.some((x) => iguaisHex(x.h, h))) return "errado";
      delete e.codigos[nome];
      gravarEstado(o.pasta, e);
      return "ok";
    }
    if (o.fin === "login" && !o.navegador) return "vencido";
    const b = hashDoNavegador(o.chave, o.navegador ?? "");
    const entrada = lista.find((x) => x.b === b);
    if (!entrada) return "vencido";
    if (!/^\d{6}$/.test(o.codigo)) return "errado";
    const sem = () => {
      const resto = lista.filter((x) => x !== entrada);
      if (resto.length) e.codigos[nome] = resto; else delete e.codigos[nome];
    };
    if (iguaisHex(entrada.h, hashDoCodigo(o.chave, o.fin, o.email, o.codigo))) {
      sem();
      gravarEstado(o.pasta, e);
      return "ok";
    }
    entrada.erros += 1;
    const esgotou = entrada.erros >= MAX_ERROS_CODIGO;
    if (esgotou) sem();
    gravarEstado(o.pasta, e);
    return esgotou ? "esgotado" : "errado";
  }, o.trava);
}

/**
 * O pedido de código na tela de entrada. Só e-mail da lista recebe código, e só dentro dos limites de envio. E-mail fora
 * da lista não grava nada e não conta em limite nenhum. Quem chama responde sempre a mesma coisa, então o retorno daqui
 * nunca vai para o visitante. Chamar dentro de serializar().
 */
export function processarPedido(o: {
  pasta: string; chave: string; emails: string[]; email: string; navegador: string; enviar: (email: string, codigo: string) => void; agora?: number;
}): "enviado" | "ignorado" {
  if (!o.email || !o.emails.includes(o.email)) return "ignorado";
  const r = emitirCodigo({ pasta: o.pasta, chave: o.chave, fin: "login", email: o.email, navegador: o.navegador, agora: o.agora });
  if (!r.ok) return "ignorado";
  o.enviar(o.email, r.codigo);
  return "enviado";
}
