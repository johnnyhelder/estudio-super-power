import { headers } from "next/headers";
import { exigirLogin } from "@/lib/auth";
import { painel } from "@/lib/config";
import { acessoEmail, cartaoGpu, cartoes, cartoesServicos, primeiroAcesso } from "@/lib/conexoes";
import { ITENS } from "@/lib/catalogo";
import { conexaoSegura, veioPorProxy, MSG_INSEGURA } from "@/lib/seguranca";
import { Conexoes } from "@/components/Conexoes";

export const dynamic = "force-dynamic";

// o que a volta do Google conta, pelo parâmetro ?youtube=
const RETORNO: Record<string, { tom: "ok" | "erro"; texto: string }> = {
  ok: { tom: "ok", texto: "Pronto, o YouTube está conectado." },
  negado: { tom: "erro", texto: "O Google não liberou o acesso. Abra o passo de conectar e tente de novo." },
  estado: { tom: "erro", texto: "Não consegui confirmar que o retorno veio deste painel. Comece de novo pelo botão Conectar com o Google." },
  semcliente: { tom: "erro", texto: "Falta enviar o arquivo do cliente do tipo Aplicativo da Web. Faça o passo 6." },
  semurl: { tom: "erro", texto: "Falta a chave url na seção [painel] do estudio.toml." },
  semrefresh: { tom: "erro", texto: "O Google não devolveu a permissão de longa duração. Abra myaccount.google.com/permissions, remova o acesso antigo deste app e conecte de novo." },
  recusado: { tom: "erro", texto: "O Google recusou o código. Confira o cliente e a URI de retorno (passo 5) e tente de novo." },
  limite: { tom: "erro", texto: "Tentativas demais. Espere alguns minutos e tente de novo." },
  inseguro: { tom: "erro", texto: MSG_INSEGURA },
  host: { tom: "erro", texto: "Você abriu o painel por um endereço diferente do oficial. Abra o painel pelo endereço de [painel].url do estudio.toml e conecte o Google por lá." },
  gravar: { tom: "erro", texto: "Não consegui gravar o login. Confira se a pasta de dados aceita escrita." },
};

export default async function Conexao({ searchParams }: { searchParams: Promise<{ youtube?: string; abrir?: string }> }) {
  await exigirLogin();
  const { youtube, abrir: pedido } = await searchParams;
  const h = await headers();
  const encaminhado = veioPorProxy((n) => h.get(n));
  const seguro = conexaoSegura({ painelUrl: painel().url, host: h.get("host") ?? "", encaminhado, proto: h.get("x-forwarded-proto") });
  const [lista, servicos] = await Promise.all([cartoes(h.get("x-forwarded-host") ?? h.get("host") ?? ""), cartoesServicos()]);
  const nao = Object.entries(primeiroAcesso().escolhas).filter(([, e]) => e === "nao").map(([id]) => id);
  const aviso = youtube ? RETORNO[youtube] ?? null : null;
  // ?abrir=pexels (e os outros ids) abre o cartão, usado pelo botão "Conectar agora" do primeiro acesso
  const abrir: string | null = youtube ? "youtube" : ITENS.some((i) => i.id === pedido) ? (pedido as string) : null;
  return (
    <section>
      <h1 className="mb-1 text-2xl font-bold">Conexões</h1>
      <p className="mb-6 text-suave">Ligue o que você quer usar, uma vez. Depois o Estúdio trabalha sozinho.</p>
      <Conexoes cartoes={lista} servicos={servicos} gpu={cartaoGpu()} nao={nao} seguro={seguro} msgInsegura={MSG_INSEGURA} aviso={aviso} abrir={abrir} acesso={acessoEmail()} />
    </section>
  );
}
