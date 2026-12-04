import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { assinarTexto, logado } from "@/lib/auth";
import { painel } from "@/lib/config";
import { clienteDoLogin, uriDeRetorno } from "@/lib/conexoes";
import { conexaoSegura, hostDiferente, montarEstado, veioPorProxy, COOKIE_ESTADO, criarLimite, VALIDADE_ESTADO_MS } from "@/lib/seguranca";
import { urlAutorizarGoogle } from "@/lib/redes";

export const dynamic = "force-dynamic";

const memoria = globalThis as typeof globalThis & { __estudioLimiteYtIniciar?: Map<string, number[]> };
const limite = criarLimite(10, 15 * 60 * 1000, Date.now, (memoria.__estudioLimiteYtIniciar ??= new Map()));

function para(req: NextRequest, caminho: string): NextResponse {
  const base = painel().url.replace(/\/+$/, "") || req.nextUrl.origin;
  return NextResponse.redirect(new URL(caminho, base));
}

/** Volta para a tela pelo mesmo endereço que a pessoa abriu (o redirecionamento da lista usa o endereço oficial). */
function aqui(caminho: string): Response {
  return new Response(null, { status: 302, headers: { Location: caminho } });
}

/** Começa o login com o Google: guarda um state aleatório em cookie assinado e leva a pessoa ao Google. */
export async function GET(req: NextRequest): Promise<Response> {
  if (!(await logado())) return para(req, "/entrar");
  const encaminhado = veioPorProxy((n) => req.headers.get(n));
  if (!conexaoSegura({ painelUrl: painel().url, host: req.headers.get("host") ?? "", encaminhado, proto: req.headers.get("x-forwarded-proto") })) return para(req, "/conexoes?youtube=inseguro");
  // o cookie do state fica no endereço aberto, e o Google devolve a pessoa ao endereço oficial: precisam ser o mesmo
  if (hostDiferente(painel().url, req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")) return aqui("/conexoes?youtube=host");
  if (limite.tentar("iniciar")) return para(req, "/conexoes?youtube=limite");
  const { cliente: cli } = clienteDoLogin();
  if (!cli || cli.tipo !== "web") return para(req, "/conexoes?youtube=semcliente");
  const retorno = uriDeRetorno();
  if (!retorno) return para(req, "/conexoes?youtube=semurl");
  const estado = randomBytes(24).toString("hex");
  const resp = NextResponse.redirect(urlAutorizarGoogle(cli.client_id, retorno, estado));
  resp.cookies.set(COOKIE_ESTADO, montarEstado(estado, Date.now(), assinarTexto), {
    httpOnly: true, sameSite: "lax", secure: painel().url.startsWith("https://"), path: "/conexoes/youtube", maxAge: VALIDADE_ESTADO_MS / 1000,
  });
  return resp;
}
