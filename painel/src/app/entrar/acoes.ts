"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { autorizarCodigo, autorizarPedidoDeCodigo, chaveCodigos, codigoCerto, cookieSeguro, iniciarSessao, ipDoPedido, modoLogin } from "@/lib/auth";
import { painel, pastaDados, projeto, segredo } from "@/lib/config";
import { conferirCodigo, ErroTravaEmUso, normalizarEmail, processarPedido } from "@/lib/acesso";
import { montarEmailCodigo } from "@/lib/emailAcesso";
import { enviarEmail } from "@/lib/redes";
import { serializar } from "@/lib/segredos";

export type EstadoCodigo = { etapa: "email" | "codigo"; email?: string; msg?: string; enviadoEm?: number };
export type EstadoEntrada = { erro?: string };

// A resposta ao pedido de código é sempre a mesma, e leva sempre o mesmo tempo, autorizado o e-mail ou não. Ela também
// vale quando um limite de envio foi atingido, por isso sugere o código de emergência.
const MSG_ENVIO = "Se este e-mail tiver acesso, o código chega em instantes. Se não chegar, use o código de emergência.";
// Um erro só para código errado, vencido, inexistente ou pedido por outro navegador, para a tela não dizer quem tem acesso.
const MSG_ERRO = "Código incorreto ou vencido. Confira ou peça outro.";
const MSG_IP = "Tentativas demais deste endereço. Tente de novo em 15 minutos, ou use o código de emergência.";
const MSG_OCUPADO = "O painel está ocupado agora. Tente de novo.";
const COOKIE_PEDIDO = "estudio_codigo";
const TEMPO_MINIMO_MS = 800;
const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Manda o código em segundo plano. Falha vai só para o log do servidor, sem chave e sem código, e nunca para o visitante. */
async function enviarEmBackground(email: string, codigo: string): Promise<void> {
  try {
    const p = painel();
    const r = await enviarEmail(segredo(p.varResend), p.remetente, email, montarEmailCodigo(projeto().nome, codigo));
    if (!r.ok) console.error(`[estudio] Não consegui enviar o código de acesso. ${r.motivo}`);
  } catch {
    console.error("[estudio] Não consegui enviar o código de acesso (erro inesperado).");
  }
}

/** O identificador do navegador que pediu o código, vindo do cookie. Vazio se não há um válido. */
async function idDoNavegador(): Promise<string> {
  const v = (await cookies()).get(COOKIE_PEDIDO)?.value ?? "";
  return /^[0-9a-f]{32}$/.test(v) ? v : "";
}

export async function pedirCodigo(_: EstadoCodigo, form: FormData): Promise<EstadoCodigo> {
  const t0 = Date.now();
  const informado = String(form.get("email") ?? "");
  const email = normalizarEmail(informado);
  if (modoLogin() === "email") {
    // o código fica preso ao navegador que pediu: o cookie guarda o identificador, o servidor só o HMAC dele. Todo pedido recebe o cookie
    const id = (await idDoNavegador()) || randomBytes(16).toString("hex");
    (await cookies()).set(COOKIE_PEDIDO, id, { httpOnly: true, sameSite: "lax", secure: await cookieSeguro(), path: "/", maxAge: 600 });
    // por IP, 5 pedidos por hora e 10 por dia, contados antes de olhar o e-mail. Passou do limite, a resposta é a mesma e nada é enviado
    const dentro = autorizarPedidoDeCodigo(await ipDoPedido());
    // o envio não é esperado: quem demora é a rede, e o visitante não pode notar a diferença entre e-mail autorizado e não autorizado
    try {
      if (dentro) await serializar(() => processarPedido({ pasta: pastaDados(), chave: chaveCodigos(), emails: painel().emails, email, navegador: id, enviar: (e, c) => void enviarEmBackground(e, c) }));
    } catch {
      console.error("[estudio] Não consegui gravar o código de acesso. Confira se a pasta de dados aceita escrita.");
    }
  }
  await pausa(Math.max(0, TEMPO_MINIMO_MS - (Date.now() - t0)));
  return { etapa: "codigo", email: email || informado.trim().slice(0, 254), msg: MSG_ENVIO, enviadoEm: Date.now() };
}

async function conferirEEntrar(fin: "login" | "emergencia", email: string, codigo: string): Promise<EstadoEntrada> {
  const t0 = Date.now();
  if (modoLogin() !== "email") return { erro: "O acesso por código está desligado neste painel." };
  // quem erra gasta só as tentativas do código que ele mesmo pediu (5). Por IP, 10 erros em 15 minutos bloqueiam aquele IP. O código de emergência não tem limite
  const ip = fin === "login" ? await ipDoPedido() : "";
  if (fin === "login" && !autorizarCodigo(ip)) {
    await pausa(Math.max(0, 700 - (Date.now() - t0)));
    return { erro: MSG_IP };
  }
  const id = fin === "login" ? await idDoNavegador() : "";
  const confere = fin === "emergencia" || (!!id && !!email && painel().emails.includes(email));
  let r = "vencido";
  try {
    if (confere) r = await serializar(() => conferirCodigo({ pasta: pastaDados(), chave: chaveCodigos(), fin, email, codigo, navegador: id }));
  } catch (erro) {
    console.error("[estudio] Não consegui conferir o código de acesso.");
    if (erro instanceof ErroTravaEmUso) return { erro: MSG_OCUPADO };
  }
  if (r !== "ok") {
    // mesma mensagem e quase o mesmo tempo para qualquer motivo
    await pausa(Math.max(0, 700 - (Date.now() - t0)));
    return { erro: MSG_ERRO };
  }
  if (fin === "login") codigoCerto(ip);
  await iniciarSessao(fin === "emergencia" ? "" : email);
  if (fin === "login") (await cookies()).delete(COOKIE_PEDIDO);
  redirect("/");
}

export async function entrarComCodigo(_: EstadoEntrada, form: FormData): Promise<EstadoEntrada> {
  return conferirEEntrar("login", normalizarEmail(String(form.get("email") ?? "")), String(form.get("codigo") ?? "").replace(/\s+/g, ""));
}

export async function entrarComEmergencia(_: EstadoEntrada, form: FormData): Promise<EstadoEntrada> {
  return conferirEEntrar("emergencia", "", String(form.get("codigo") ?? "").replace(/\s+/g, ""));
}
