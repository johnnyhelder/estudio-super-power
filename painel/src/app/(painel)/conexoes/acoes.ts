"use server";

import { randomInt } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { exigirLogin } from "@/lib/auth";
import { caminhoSegredos, painel, pastaDados, projeto, segredo } from "@/lib/config";
import { arquivoClientePendente, codigoVigente, limparVerificacoes, nomes, uriDeRetorno, type Rede } from "@/lib/conexoes";
import { atualizarConexoes, lerConexoes } from "@/lib/preferencias";
import { consultarBot, consultarInstagram, detectarChat, enviarTeste, lerClienteGoogle } from "@/lib/redes";
import { conexaoSegura, veioPorProxy, criarLimite, MSG_INSEGURA, VALIDADE_CODIGO_MS } from "@/lib/seguranca";
import { gravarJsonSeguro, gravarSegredos, noAmbiente, serializar } from "@/lib/segredos";

export type Resultado = { ok?: boolean; msg?: string; erro?: string };

// 10 tentativas a cada 15 minutos por conexão, para a tela não virar testador de tokens
const memoria = globalThis as typeof globalThis & { __estudioLimiteConexoes?: Map<string, number[]> };
const limite = criarLimite(10, 15 * 60 * 1000, Date.now, (memoria.__estudioLimiteConexoes ??= new Map()));

const FALHA_GRAVAR = "Não consegui gravar. Confira se a pasta de dados aceita escrita.";

/** Login, conexão protegida e limite de tentativas. Cada passo tem a sua chave, para um não gastar a conta do outro. Devolve a mensagem de recusa, ou null se pode seguir. */
async function barreira(chave: string): Promise<string | null> {
  await exigirLogin();
  const h = await headers();
  const encaminhado = veioPorProxy((n) => h.get(n));
  if (!conexaoSegura({ painelUrl: painel().url, host: h.get("host") ?? "", encaminhado, proto: h.get("x-forwarded-proto") })) return MSG_INSEGURA;
  const espera = limite.tentar(chave);
  return espera ? `Tentativas demais. Tente de novo em ${espera} min.` : null;
}

/** Aviso quando uma variável do ambiente do painel vale mais que o arquivo de segredos onde acabamos de gravar. */
function avisoAmbiente(vars: string[]): string {
  return vars.length
    ? ` Atenção. ${vars.join(" e ")} ${vars.length > 1 ? "estão definidas" : "está definida"} no ambiente do painel, e o valor do ambiente vale mais que o salvo aqui. Enquanto ${vars.length > 1 ? "elas existirem" : "ela existir"}, o Estúdio usa o do ambiente.`
    : "";
}

function atualizado(): void {
  limparVerificacoes();
  revalidatePath("/conexoes");
  revalidatePath("/");
}

// ---------------------------------------------------------------- Instagram

export async function conectarInstagram(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("instagram:token");
  if (recusa) return { erro: recusa };
  const token = String(form.get("token") ?? "").trim();
  if (!token) return { erro: "Cole o token no campo." };
  const n = nomes();
  const r = await consultarInstagram(token, n.igVersao);
  if (!r.ok) return { erro: r.motivo };
  const esperado = projeto().perfil.replace(/^@/, "").toLowerCase();
  if (esperado && esperado !== r.conta.toLowerCase()) {
    return { erro: `Esse token é da conta @${r.conta}, mas este projeto é de @${esperado}. Gere o token na conta certa, ou corrija o perfil no estudio.toml.` };
  }
  try {
    await serializar(() => {
      gravarSegredos(caminhoSegredos(), { [n.igToken]: token, [n.igId]: r.id });
      atualizarConexoes(pastaDados(), (a) => ({ ...a, instagram: { ativo: true }, info: { ...a.info, instagram: { conta: `@${r.conta}`, conectado_em: new Date().toISOString() } } }));
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  const sombra = noAmbiente([n.igToken, n.igId]);
  return { ok: true, msg: sombra.length ? `Token salvo.${avisoAmbiente(sombra)}` : `Conectado como @${r.conta}.` };
}

// ---------------------------------------------------------------- YouTube

export async function enviarClienteYoutube(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("youtube:cliente");
  if (recusa) return { erro: recusa };
  const texto = String(form.get("json") ?? "").trim();
  if (!texto) return { erro: "Cole o conteúdo do arquivo JSON ou envie o arquivo." };
  const r = lerClienteGoogle(texto);
  if (!r.ok) return { erro: r.erro };
  try {
    // o cliente novo espera ao lado. Só troca o cliente em uso junto com o novo login, na volta do Google
    await serializar(() => gravarJsonSeguro(arquivoClientePendente(), { web: r.cliente }));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  const uri = uriDeRetorno();
  const aviso = uri && !r.cliente.redirect_uris.includes(uri)
    ? " Atenção. O arquivo ainda não lista a URI de retorno do painel. Se o Google reclamar na hora de conectar, adicione a URI no passo 5 e envie o JSON de novo."
    : "";
  return { ok: true, msg: `Cliente recebido. Ele só passa a valer depois que você conectar com o Google, no próximo passo.${aviso}` };
}

// ---------------------------------------------------------------- Telegram

export async function salvarTokenTelegram(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("avisos:token");
  if (recusa) return { erro: recusa };
  const token = String(form.get("token") ?? "").trim();
  if (!token) return { erro: "Cole o token no campo." };
  const r = await consultarBot(token);
  if (!r.ok) return { erro: r.motivo };
  try {
    await serializar(() => {
      gravarSegredos(caminhoSegredos(), { [nomes().tgToken]: token });
      atualizarConexoes(pastaDados(), (a) => ({ ...a, info: { ...a.info, telegram: { bot: `@${r.usuario}` } } }));
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `Bot @${r.usuario} salvo. Agora gere o código e mande ao bot.${avisoAmbiente(noAmbiente([nomes().tgToken]))}` };
}

export async function gerarCodigoTelegram(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("avisos:codigo");
  if (recusa) return { erro: recusa };
  const codigo = String(randomInt(100000, 1000000));
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => ({ ...a, info: { ...a.info, telegram: { ...a.info?.telegram, codigo: { valor: codigo, ate: Date.now() + VALIDADE_CODIGO_MS }, detectado: undefined } } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: "Código gerado. Ele vale por 10 minutos." };
}

export async function detectarChatTelegram(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("avisos:detectar");
  if (recusa) return { erro: recusa };
  const codigo = codigoVigente();
  if (!codigo) return { erro: "Gere um código novo. O anterior venceu ou ainda não foi criado." };
  const r = await detectarChat(segredo(nomes().tgToken), codigo);
  if (!r.ok) return { erro: r.motivo };
  try {
    // o código vale uma vez só
    await serializar(() => atualizarConexoes(pastaDados(), (a) => ({ ...a, info: { ...a.info, telegram: { ...a.info?.telegram, codigo: undefined, detectado: { id: r.id, nome: r.nome, usuario: r.usuario } } } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `Achei o chat de ${r.nome}${r.usuario ? ` (@${r.usuario})` : ""}. Confira se é você.` };
}

export async function confirmarChatTelegram(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("avisos:confirmar");
  if (recusa) return { erro: recusa };
  const d = lerConexoes(pastaDados()).info?.telegram?.detectado as { id?: string; nome?: string } | undefined;
  if (!d?.id) return { erro: "Detecte o chat primeiro." };
  try {
    await serializar(() => {
      gravarSegredos(caminhoSegredos(), { [nomes().tgChat]: d.id as string });
      atualizarConexoes(pastaDados(), (a) => {
        const { detectado: _descartado, ...resto } = (a.info?.telegram ?? {}) as Record<string, unknown>;
        return { ...a, avisos: { modo: "telegram" }, info: { ...a.info, telegram: { ...resto, chat_nome: d.nome ?? "" } } };
      });
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `Chat salvo e avisos ligados.${avisoAmbiente(noAmbiente([nomes().tgChat]))}` };
}

export async function testarTelegram(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("avisos:teste");
  if (recusa) return { erro: recusa };
  const n = nomes();
  const r = await enviarTeste(segredo(n.tgToken), segredo(n.tgChat), "Aviso de teste do Estúdio. Se você leu isto, os avisos estão funcionando.");
  return r.ok ? { ok: true, msg: "Mandei o aviso. Confira o Telegram." } : { erro: r.motivo };
}

// ---------------------------------------------------------------- ligar, desligar e conferir

/** Só grava a preferência em conexoes.json. Não mexe em segredo, por isso não pede conexão protegida. */
export async function ligarRede(form: FormData): Promise<void> {
  await exigirLogin();
  const rede = String(form.get("rede") ?? "") as Rede;
  const ligar = form.get("ligar") === "sim";
  if (!["instagram", "youtube", "avisos"].includes(rede)) return;
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => (rede === "avisos" ? { ...a, avisos: { modo: ligar ? "telegram" : "nenhum" } } : { ...a, [rede]: { ativo: ligar } })));
  } catch {
    return;
  }
  atualizado();
}

export async function conferirAgora(): Promise<void> {
  await exigirLogin();
  if (limite.tentar("conferir")) return;
  atualizado();
}
