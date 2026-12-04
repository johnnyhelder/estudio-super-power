import { NextResponse, type NextRequest } from "next/server";
import { assinarTexto, iguais, logado } from "@/lib/auth";
import { painel, pastaDados } from "@/lib/config";
import { arquivoClientePendente, clienteDoLogin, clientePendenteBruto, limparVerificacoes, nomes, uriDeRetorno } from "@/lib/conexoes";
import { atualizarConexoes } from "@/lib/preferencias";
import { canalDoYoutube, trocarCodigoGoogle } from "@/lib/redes";
import { conexaoSegura, estadoValido, veioPorProxy, COOKIE_ESTADO, criarLimite } from "@/lib/seguranca";
import { gravarJsonJuntos, serializar } from "@/lib/segredos";
import { rmSync } from "node:fs";

export const dynamic = "force-dynamic";

const memoria = globalThis as typeof globalThis & { __estudioLimiteYtRetorno?: Map<string, number[]> };
const limite = criarLimite(10, 15 * 60 * 1000, Date.now, (memoria.__estudioLimiteYtRetorno ??= new Map()));

function para(req: NextRequest, caminho: string): NextResponse {
  const base = painel().url.replace(/\/+$/, "") || req.nextUrl.origin;
  const resp = NextResponse.redirect(new URL(caminho, base));
  // o state vale uma vez só, qualquer que seja o resultado
  resp.cookies.set(COOKIE_ESTADO, "", { httpOnly: true, path: "/conexoes/youtube", maxAge: 0 });
  return resp;
}

/** Volta do Google com o código. Confere o state, troca o código e grava o login no mesmo formato que o motor lê. */
export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await logado())) return para(req, "/entrar");
  const encaminhado = veioPorProxy((n) => req.headers.get(n));
  if (!conexaoSegura({ painelUrl: painel().url, host: req.headers.get("host") ?? "", encaminhado, proto: req.headers.get("x-forwarded-proto") })) return para(req, "/conexoes?youtube=inseguro");

  const q = req.nextUrl.searchParams;
  const guardado = req.cookies.get(COOKIE_ESTADO)?.value ?? "";
  if (!estadoValido(guardado, q.get("state") ?? "", Date.now(), assinarTexto, iguais)) return para(req, "/conexoes?youtube=estado");
  if (q.get("error")) return para(req, "/conexoes?youtube=negado");
  const codigo = q.get("code") ?? "";
  if (!codigo || codigo.length > 2000) return para(req, "/conexoes?youtube=negado");
  if (limite.tentar("retorno")) return para(req, "/conexoes?youtube=limite");

  const { cliente: cli, pendente } = clienteDoLogin();
  if (!cli || cli.tipo !== "web") return para(req, "/conexoes?youtube=semcliente");
  const r = await trocarCodigoGoogle(cli, codigo, uriDeRetorno());
  if (!r.ok) return para(req, `/conexoes?youtube=${r.motivo.includes("longa duração") ? "semrefresh" : "recusado"}`);
  try {
    const canal = await canalDoYoutube(r.acesso);
    await serializar(() => {
      // o cliente novo só substitui o antigo aqui, junto com o login que nasceu dele. Se algo falhar, nada muda
      const itens: [string, unknown][] = [[nomes().ytToken, { refresh_token: r.refresh }]];
      if (pendente) itens.unshift([nomes().ytCliente, clientePendenteBruto()]);
      gravarJsonJuntos(itens);
      if (pendente) rmSync(arquivoClientePendente(), { force: true });
      atualizarConexoes(pastaDados(), (a) => ({ ...a, youtube: { ativo: true }, info: { ...a.info, youtube: { canal: canal.ok ? canal.canal : "" } } }));
    });
  } catch {
    return para(req, "/conexoes?youtube=gravar");
  }
  limparVerificacoes();
  return para(req, "/conexoes?youtube=ok");
}
