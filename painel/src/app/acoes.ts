"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  autorizarSenha, conferirSenha, COOKIE, exigirLogin, iniciarSessao, ipDoPedido, modoLogin, senhaCerta, senhaCurta,
} from "@/lib/auth";
import { CAPA_NOME, gravarAcao, gravarGrade, ID_PECA, lerPeca, type Acao } from "@/lib/dados";
import { validarVagas, type Vaga } from "@/lib/grade";

export type EstadoLogin = { erro?: string };

const MSG_SENHA_CURTA = "A senha do painel está curta demais. Defina uma com 12 caracteres ou mais no arquivo de segredos.";
const MSG_IP = "Tentativas demais deste endereço. Tente de novo em 15 minutos.";
const MSG_TETO = "Muitas tentativas agora. Tente de novo em alguns segundos.";

export async function entrar(_: EstadoLogin, form: FormData): Promise<EstadoLogin> {
  if (modoLogin() === "email") return { erro: "Este painel entra com um código enviado por e-mail." };
  if (senhaCurta()) {
    console.error("[estudio] A senha do painel tem menos de 12 caracteres, então o login por senha está recusado. Defina uma maior no arquivo de segredos.");
    return { erro: MSG_SENHA_CURTA };
  }
  // a tentativa é contada aqui, de forma síncrona, antes de conferir: 10 erros em 15 minutos bloqueiam o IP, e o processo todo confere no máximo 5 por segundo
  const ip = await ipDoPedido();
  const permitido = autorizarSenha(ip);
  if (permitido !== "ok") return { erro: permitido === "ip" ? MSG_IP : MSG_TETO };
  const senha = String(form.get("senha") ?? "");
  if (!conferirSenha(senha)) {
    // pausa curta para tornar tentativas em série mais lentas
    await new Promise((r) => setTimeout(r, 700));
    return { erro: "Senha incorreta." };
  }
  senhaCerta(ip);
  await iniciarSessao();
  redirect("/");
}

export async function sair(): Promise<void> {
  await exigirLogin();
  (await cookies()).delete(COOKIE);
  redirect("/entrar");
}

const ACOES = ["aprovar", "reprovar", "alterar", "legenda", "adiar", "capa", "excluir"] as const;

function voltar(id: string, params: Record<string, string>): never {
  const q = new URLSearchParams(params).toString();
  redirect(`/peca/${encodeURIComponent(id)}?${q}`);
}

export async function acaoPeca(form: FormData): Promise<void> {
  await exigirLogin();
  const id = String(form.get("peca") ?? "");
  const acao = String(form.get("acao") ?? "") as Acao["acao"];
  if (!ID_PECA.test(id) || id.includes("..") || !ACOES.includes(acao)) redirect("/");
  const peca = lerPeca(id);
  if (!peca) redirect("/");

  const texto = String(form.get("texto") ?? "").trim();
  const erro = (m: string) => voltar(id, { erro: m });
  const fechada = peca.situacao === "publicada" || peca.situacao === "publicando";
  const a: Acao = { peca: id, acao };

  if (acao !== "excluir" && fechada) erro("Esta peça já foi publicada. Só dá para tirá-la do painel.");

  switch (acao) {
    case "aprovar":
      if (peca.sistema) erro("Peça de sistema nunca é publicada.");
      if (peca.problemas.length) erro("Ainda falta resolver: " + peca.problemas.join("; ") + ".");
      break;
    case "reprovar":
      if (texto.length > 500) erro("O motivo passa de 500 caracteres.");
      a.texto = texto;
      break;
    case "alterar": {
      if (!texto) erro("Diga o que mudar.");
      if (texto.length > 2000) erro("O pedido passa de 2000 caracteres.");
      a.texto = texto;
      const slide = Number(form.get("slide"));
      if (peca.tipo === "carrossel" && Number.isInteger(slide) && slide >= 1 && slide <= peca.arquivos.slides.length) a.slide = slide;
      break;
    }
    case "legenda": {
      const nova = String(form.get("texto") ?? "").replace(/\r\n/g, "\n").trim();
      if (!nova) erro("A legenda não pode ficar vazia.");
      if (nova.split("\n").some((l) => ["INSTAGRAM", "YOUTUBE TÍTULO", "YOUTUBE DESCRIÇÃO"].includes(l.trim()))) {
        erro("A legenda não pode ter uma linha só com INSTAGRAM, YOUTUBE TÍTULO ou YOUTUBE DESCRIÇÃO.");
      }
      if (nova.length > 2200) erro("A legenda passa de 2200 caracteres, o limite do Instagram.");
      a.texto = nova;
      break;
    }
    case "adiar": {
      const t = texto.replace("T", " ");
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(t) || Number.isNaN(Date.parse(t.replace(" ", "T") + ":00Z"))) {
        erro("Escolha uma data e uma hora.");
      }
      a.texto = t;
      break;
    }
    case "capa": {
      const rede = String(form.get("rede") ?? "instagram");
      if (!CAPA_NOME.test(texto) || !peca.arquivos.imagens.includes(texto)) erro("Escolha uma das imagens da peça.");
      if (rede !== "instagram" && rede !== "youtube") erro("Rede inválida.");
      if (rede === "youtube" && !peca.passos.includes("youtube")) erro("Esta peça não vai para o YouTube.");
      a.texto = texto;
      a.rede = rede;
      break;
    }
    case "excluir":
      if (form.get("confirmar") !== "sim") erro("Marque a confirmação para excluir.");
      break;
  }

  gravarAcao(a);
  if (acao === "excluir") redirect("/?enviado=excluir");
  voltar(id, { enviado: acao });
}

/** Grava a grade inteira em grade.json. Devolve uma mensagem curta se algo não vale. */
export async function salvarGrade(vagas: Vaga[]): Promise<{ erro?: string }> {
  await exigirLogin();
  const r = validarVagas(vagas);
  if ("erro" in r) return { erro: r.erro };
  try {
    gravarGrade(r.vagas);
  } catch {
    return { erro: "Não consegui gravar. Confira se a pasta de dados aceita escrita." };
  }
  revalidatePath("/grade");
  revalidatePath("/");
  return {};
}
