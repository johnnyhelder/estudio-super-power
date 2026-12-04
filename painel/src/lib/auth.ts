import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { criarLimiteIp, criarTeto, JANELA_ERROS_MS, MAX_ERROS_IP, senhaCurtaDemais, senhaValeNaWeb, TETO_SENHA_POR_SEGUNDO, type LimiteIp } from "./acesso";
import { painel, segredo } from "./config";
import { ipDoCabecalho } from "./seguranca";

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

export function modoLogin(): "senha" | "email" { return painel().login; }

/** Chave dos códigos de e-mail: o segredo de sessão. É a mesma que o motor usa no código de emergência. */
export function chaveCodigos(): string { return segredo(painel().varSegredo); }

/**
 * Modo senha: a senha entra na chave, então trocar a senha encerra todas as sessões abertas. Modo e-mail: só o segredo, e as
 * sessões da senha deixam de valer. Nos dois, a época (painel.epoca) também entra na chave: ela sobe a cada troca de modo e em
 * "sair de todos os aparelhos", e com isso todas as sessões antigas deixam de valer, a de emergência inclusive.
 * Época 0 não muda a chave, para quem já estava em modo senha antes desta mudança continuar dentro.
 */
function chaveSessao(): string {
  const epoca = painel().epoca ? `|e${painel().epoca}` : "";
  return (modoLogin() === "email" ? `${chaveCodigos()}|email` : `${chaveCodigos()}|${segredo(painel().varSenha)}`) + epoca;
}
function segredoOk(): boolean { return chaveCodigos().length >= 16; }
export function senhaConfigurada(): boolean { return !!segredo(painel().varSenha) && segredoOk(); }
/** Há como entrar: a senha no modo senha, ou o segredo de sessão no modo e-mail (a lista de e-mails já é exigida para o modo valer). */
export function loginConfigurado(): boolean { return modoLogin() === "email" ? segredoOk() : senhaConfigurada(); }

/** A senha configurada tem menos de 12 caracteres. Nesse caso o login por senha é recusado. */
export function senhaCurta(): boolean { return senhaCurtaDemais(segredo(painel().varSenha)); }

/** A senha não vale na web quando o painel está no modo e-mail, nem quando a senha configurada tem menos de 12 caracteres. */
export function conferirSenha(tentativa: string): boolean {
  const senha = segredo(painel().varSenha);
  return senhaValeNaWeb(modoLogin()) && !!senha && !senhaCurtaDemais(senha) && segredoOk() && iguais(tentativa, senha);
}

/** Modo e-mail: `validade.e-mail em base64url.assinatura`. O e-mail vazio é o acesso por código de emergência. */
export function criarSessao(email = ""): { valor: string; maxAge: number } {
  const expira = Math.floor(Date.now() / 1000) + VALIDADE_S;
  if (modoLogin() === "email") {
    const corpo = `${expira}.${Buffer.from(email).toString("base64url")}`;
    return { valor: `${corpo}.${assinar(corpo, chaveSessao())}`, maxAge: VALIDADE_S };
  }
  return { valor: `${expira}.${assinar(String(expira), chaveSessao())}`, maxAge: VALIDADE_S };
}

/** O e-mail que entrou (vazio no acesso de emergência), ou null se a sessão não vale. */
function lerSessao(valor: string | undefined): { email: string } | null {
  if (!valor || !loginConfigurado()) return null;
  const partes = valor.split(".");
  if (modoLogin() === "email") {
    if (partes.length !== 3) return null;
    const [expira, mail, assinatura] = partes;
    if (!/^\d+$/.test(expira) || !/^[A-Za-z0-9_-]*$/.test(mail) || Number(expira) < Date.now() / 1000) return null;
    if (!iguais(assinatura, assinar(`${expira}.${mail}`, chaveSessao()))) return null;
    const email = Buffer.from(mail, "base64url").toString();
    // tirar um e-mail da lista encerra a sessão dele
    return !email || painel().emails.includes(email) ? { email } : null;
  }
  const [expira, assinatura] = partes;
  if (!expira || !assinatura || !/^\d+$/.test(expira)) return null;
  if (Number(expira) < Date.now() / 1000) return null;
  return iguais(assinatura, assinar(expira, chaveSessao())) ? { email: "" } : null;
}

export function sessaoValida(valor: string | undefined): boolean {
  return lerSessao(valor) !== null;
}

/** Abre a sessão: grava o cookie (httpOnly, assinado). */
export async function iniciarSessao(email = ""): Promise<void> {
  const s = criarSessao(email);
  (await cookies()).set(COOKIE, s.valor, {
    httpOnly: true, sameSite: "lax", secure: await cookieSeguro(), path: "/", maxAge: s.maxAge,
  });
}

/** O e-mail da sessão atual, para mostrar no cabeçalho. Vazio no modo senha e no acesso de emergência. */
export async function emailDaSessao(): Promise<string> {
  return lerSessao((await cookies()).get(COOKIE)?.value)?.email ?? "";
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

// Limites por endereço IP e teto global (veja criarLimiteIp e criarTeto em acesso.ts). Cada contagem é separada. O IP vem do
// primeiro valor de x-forwarded-for, que o Next preenche e que atrás do proxy traz o IP real. Quem falsifica o cabeçalho sem proxy
// escapa do limite por IP, e o teto global de conferências de senha cobre esse caso.
const HORA_MS = 60 * 60 * 1000;
const globalComLimites = globalThis as typeof globalThis & {
  __estudioLimites?: { senha: LimiteIp; teto: ReturnType<typeof criarTeto>; codigo: LimiteIp; pedidos: LimiteIp };
};
const limites = (globalComLimites.__estudioLimites ??= {
  senha: criarLimiteIp([{ max: MAX_ERROS_IP, janelaMs: JANELA_ERROS_MS }], { bloquear: true }),
  teto: criarTeto(TETO_SENHA_POR_SEGUNDO, 1000),
  codigo: criarLimiteIp([{ max: MAX_ERROS_IP, janelaMs: JANELA_ERROS_MS }], { bloquear: true }),
  pedidos: criarLimiteIp([{ max: 5, janelaMs: HORA_MS }, { max: 10, janelaMs: 24 * HORA_MS }]),
});

export async function ipDoPedido(): Promise<string> {
  const h = await headers();
  return ipDoCabecalho((n) => h.get(n));
}

/** Conta a tentativa de senha deste IP (síncrono, antes de conferir). "ok" pode conferir, "ip" está bloqueado, "teto" passou de 5 por segundo. */
export function autorizarSenha(ip: string): "ok" | "ip" | "teto" {
  if (!limites.senha.reservar(ip)) return "ip";
  return limites.teto.tentar() ? "ok" : "teto";
}
export function senhaCerta(ip: string): void { limites.senha.zerar(ip); }

/** Mesma ideia para a conferência do código de e-mail, com contagem própria. */
export function autorizarCodigo(ip: string): boolean { return limites.codigo.reservar(ip); }
export function codigoCerto(ip: string): void { limites.codigo.zerar(ip); }

/** Pedido de código: 5 por hora e 10 por dia por IP. */
export function autorizarPedidoDeCodigo(ip: string): boolean { return limites.pedidos.reservar(ip); }
