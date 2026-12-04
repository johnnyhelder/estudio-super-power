import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { painel, segredo } from "./config";

export const COOKIE = "estudio_sessao";
const VALIDADE_S = 60 * 60 * 24 * 14;

function assinar(texto: string, chave: string): string {
  return createHmac("sha256", chave).update(texto).digest("hex");
}

/** Assina um texto com a chave da sessão (usado no state do login com o Google). Trocar a senha invalida as assinaturas. */
export function assinarTexto(texto: string): string {
  return assinar(`texto|${texto}`, chaveSessao());
}

/** Comparação em tempo constante, sem vazar o tamanho. */
export function iguais(a: string, b: string): boolean {
  const ha = createHmac("sha256", "cmp").update(a).digest();
  const hb = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** A senha entra na chave: trocar a senha encerra todas as sessões abertas. */
function chaveSessao(): string { return `${segredo(painel().varSegredo)}|${segredo(painel().varSenha)}`; }
function segredoOk(): boolean { return segredo(painel().varSegredo).length >= 16; }
export function senhaConfigurada(): boolean { return !!segredo(painel().varSenha) && segredoOk(); }

export function conferirSenha(tentativa: string): boolean {
  const senha = segredo(painel().varSenha);
  return !!senha && segredoOk() && iguais(tentativa, senha);
}

export function criarSessao(): { valor: string; maxAge: number } {
  const expira = Math.floor(Date.now() / 1000) + VALIDADE_S;
  return { valor: `${expira}.${assinar(String(expira), chaveSessao())}`, maxAge: VALIDADE_S };
}

export function sessaoValida(valor: string | undefined): boolean {
  if (!valor || !senhaConfigurada()) return false;
  const [expira, assinatura] = valor.split(".");
  if (!expira || !assinatura || !/^\d+$/.test(expira)) return false;
  if (Number(expira) < Date.now() / 1000) return false;
  return iguais(assinatura, assinar(expira, chaveSessao()));
}

export async function logado(): Promise<boolean> {
  return sessaoValida((await cookies()).get(COOKIE)?.value);
}

/** Use no começo de toda página e ação protegida. */
export async function exigirLogin(): Promise<void> {
  if (!(await logado())) redirect("/entrar");
}

export async function cookieSeguro(): Promise<boolean> {
  if (painel().url.startsWith("https://")) return true;
  return (await headers()).get("x-forwarded-proto") === "https";
}

// Limite de tentativas GLOBAL: 10 erros de senha a cada 15 minutos, somando todo mundo. Não há limite por origem
// porque o cabeçalho X-Forwarded-For é escolhido por quem faz o pedido e qualquer um trocaria de "origem" a cada tentativa.
const JANELA_MS = 15 * 60 * 1000;
const MAX_ERROS = 10;
const globalComTentativas = globalThis as typeof globalThis & { __estudioTentativas?: Map<string, { n: number; ate: number }> };
const tentativas = (globalComTentativas.__estudioTentativas ??= new Map<string, { n: number; ate: number }>());

/** A única chave do limite de tentativas. */
export async function origem(): Promise<string> {
  return "global";
}

export function bloqueado(chave: string): number {
  const t = tentativas.get(chave);
  if (!t) return 0;
  if (t.ate < Date.now()) { tentativas.delete(chave); return 0; }
  return t.n >= MAX_ERROS ? Math.ceil((t.ate - Date.now()) / 60000) : 0;
}

export function registrarErro(chave: string): void {
  const t = tentativas.get(chave);
  if (!t || t.ate < Date.now()) tentativas.set(chave, { n: 1, ate: Date.now() + JANELA_MS });
  else t.n += 1;
  if (tentativas.size > 500) for (const [k, v] of tentativas) if (v.ate < Date.now()) tentativas.delete(k);
}

export function limparErros(chave: string): void { tentativas.delete(chave); }
