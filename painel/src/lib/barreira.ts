// A barreira das ações da tela Conexões e Imagens: login, conexão protegida (quando a ação recebe segredo) e limite de tentativas.
import { headers } from "next/headers";
import { exigirLogin } from "./auth";
import { painel } from "./config";
import { conexaoSegura, criarLimite, MSG_INSEGURA, veioPorProxy } from "./seguranca";

// 10 tentativas a cada 15 minutos por ação, para a tela não virar testador de chaves
const memoria = globalThis as typeof globalThis & { __estudioLimiteServicos?: Map<string, number[]> };
const limite = criarLimite(10, 15 * 60 * 1000, Date.now, (memoria.__estudioLimiteServicos ??= new Map()));

export const FALHA_GRAVAR = "Não consegui gravar. Tente de novo. Se continuar, confira se a pasta de dados aceita escrita.";

/** Devolve a mensagem de recusa, ou null se pode seguir. Ação sem segredo passa segura = false. */
export async function barreira(chave: string, segura = true): Promise<string | null> {
  await exigirLogin();
  if (segura) {
    const h = await headers();
    const encaminhado = veioPorProxy((n) => h.get(n));
    if (!conexaoSegura({ painelUrl: painel().url, host: h.get("host") ?? "", encaminhado, proto: h.get("x-forwarded-proto") })) return MSG_INSEGURA;
  }
  const espera = limite.tentar(chave);
  return espera ? `Tentativas demais. Tente de novo em ${espera} min.` : null;
}

/** Aviso quando uma variável do ambiente do painel vale mais que o arquivo de segredos onde acabamos de gravar. */
export function avisoAmbiente(vars: string[]): string {
  return vars.length
    ? ` Atenção. ${vars.join(" e ")} ${vars.length > 1 ? "estão definidas" : "está definida"} no ambiente do painel, e o valor do ambiente vale mais que o salvo aqui.`
    : "";
}
