"use server";

import { randomInt } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { chaveCodigos, COOKIE, exigirLogin, iniciarSessao, modoLogin } from "@/lib/auth";
import { caminhoSegredos, painel, pastaDados, projeto, segredo } from "@/lib/config";
import { conferirCodigo, emitirCodigo, lerEmailsDoTexto, normalizarEmail, podeLigarModoEmail, proximaEpoca, remetenteValido, seloDoTeste } from "@/lib/acesso";
import { montarEmailCodigo } from "@/lib/emailAcesso";
import { acessoEmail, arquivoClientePendente, codigoVigente, limparVerificacoes, nomes, uriDeRetorno, type Rede } from "@/lib/conexoes";
import { atualizarConexoes, lerConexoes } from "@/lib/preferencias";
import { consultarBot, consultarInstagram, detectarChat, enviarEmail, enviarTeste, FORMATO_CHAVE_RESEND, lerClienteGoogle } from "@/lib/redes";
import { conexaoSegura, veioPorProxy, criarLimite, MSG_INSEGURA, VALIDADE_CODIGO_MS } from "@/lib/seguranca";
import { gravarJsonSeguro, gravarSegredos, noAmbiente, serializar } from "@/lib/segredos";

export type Resultado = { ok?: boolean; msg?: string; erro?: string };

// 10 tentativas a cada 15 minutos por conexão, para a tela não virar testador de tokens
const memoria = globalThis as typeof globalThis & { __estudioLimiteConexoes?: Map<string, number[]> };
const limite = criarLimite(10, 15 * 60 * 1000, Date.now, (memoria.__estudioLimiteConexoes ??= new Map()));

const FALHA_GRAVAR = "Não consegui gravar. Tente de novo. Se continuar, confira se a pasta de dados aceita escrita.";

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

// ---------------------------------------------------------------- acesso por e-mail

const JA_LIGADO = "O acesso por e-mail está ligado. Volte ao modo senha para trocar estes dados e faça o teste de novo, assim ninguém fica sem entrar.";

/** Quem mudou os dados precisa testar de novo. Só roda dentro de serializar(). */
function semTeste<T extends Record<string, any>>(a: T): T {
  const { testado: _descartado, ...resto } = (a.info?.acesso ?? {}) as Record<string, unknown>;
  return { ...a, info: { ...a.info, acesso: resto } };
}

export async function salvarChaveResend(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("acesso:chave");
  if (recusa) return { erro: recusa };
  if (modoLogin() === "email") return { erro: JA_LIGADO };
  const chave = String(form.get("chave") ?? "").trim();
  if (!chave) return { erro: "Cole a chave no campo." };
  if (!FORMATO_CHAVE_RESEND.test(chave)) return { erro: "Esse texto não parece uma chave do Resend. Ela começa com re_ e deve ser copiada inteira, sem espaços." };
  const nome = painel().varResend;
  try {
    await serializar(() => {
      gravarSegredos(caminhoSegredos(), { [nome]: chave });
      atualizarConexoes(pastaDados(), semTeste);
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `Chave salva. Ela é conferida de verdade no código de teste.${avisoAmbiente(noAmbiente([nome]))}` };
}

export async function salvarDadosAcesso(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("acesso:dados");
  if (recusa) return { erro: recusa };
  if (modoLogin() === "email") return { erro: JA_LIGADO };
  const remetente = String(form.get("remetente") ?? "").trim();
  if (!remetenteValido(remetente)) return { erro: "O remetente não vale. Use o formato Estúdio <acesso@seudominio.com>, com um endereço do domínio que você verificou no Resend." };
  const lista = lerEmailsDoTexto(String(form.get("emails") ?? ""));
  if (!lista.ok) return { erro: lista.erro };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => semTeste({ ...a, painel: { ...a.painel, remetente, emails: lista.emails } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `Salvo. ${lista.emails.length === 1 ? "1 e-mail com acesso" : `${lista.emails.length} e-mails com acesso`}. Agora envie o código de teste.` };
}

export async function enviarCodigoTeste(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("acesso:teste");
  if (recusa) return { erro: recusa };
  const a = acessoEmail();
  const email = normalizarEmail(String(form.get("email") ?? ""));
  if (!a.chaveSalva || !a.remetente || !a.emails.length) return { erro: "Falta salvar a chave, o remetente e os e-mails (passos anteriores)." };
  if (!email || !a.emails.includes(email)) return { erro: "Escolha um dos e-mails da lista." };
  const r = await serializar(() => emitirCodigo({ pasta: pastaDados(), chave: chaveCodigos(), fin: "teste", email }));
  if (!r.ok) return { erro: r.motivo === "minuto" ? "Já mandei um código há menos de 1 minuto. Espere um pouco para pedir outro." : "Muitos códigos enviados. Tente de novo mais tarde." };
  const env = await enviarEmail(segredo(painel().varResend), a.remetente, email, montarEmailCodigo(projeto().nome, r.codigo));
  if (!env.ok) return { erro: env.motivo };
  return { ok: true, msg: `Mandei um código para ${email}. Digite abaixo. Se não chegar em um minuto, olhe a caixa de spam.` };
}

export async function confirmarCodigoTeste(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("acesso:confirmar");
  if (recusa) return { erro: recusa };
  const a = acessoEmail();
  const email = normalizarEmail(String(form.get("email") ?? ""));
  const codigo = String(form.get("codigo") ?? "").replace(/\s+/g, "");
  if (!email || !a.emails.includes(email)) return { erro: "Escolha um dos e-mails da lista." };
  const r = await serializar(() => conferirCodigo({ pasta: pastaDados(), chave: chaveCodigos(), fin: "teste", email, codigo }));
  if (r === "vencido") return { erro: "Esse código venceu ou já foi usado. Envie um novo." };
  if (r === "esgotado") return { erro: "Muitas tentativas com esse código. Envie um novo." };
  if (r !== "ok") return { erro: "Código incorreto. Confira os 6 dígitos." };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (c) => ({ ...c, info: { ...c.info, acesso: { ...c.info?.acesso, testado: { email, em: new Date().toISOString(), h: seloDoTeste(chaveCodigos(), segredo(painel().varResend), painel().remetente) } } } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: "Código confirmado. O envio funciona. Agora você pode ligar o acesso por e-mail." };
}

export async function ligarAcessoEmail(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("acesso:ligar");
  if (recusa) return { erro: recusa };
  const a = acessoEmail();
  const motivo = podeLigarModoEmail(a);
  if (motivo) return { erro: motivo };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (c) => ({ ...c, painel: { ...c.painel, login: "email", epoca: proximaEpoca(c.painel) } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  // a sessão da senha deixa de valer. Quem acabou de provar o e-mail entra direto, sem digitar outro código
  await iniciarSessao(a.testado);
  atualizado();
  return { ok: true, msg: `Acesso por e-mail ligado. Você já está dentro como ${a.testado}. Da próxima vez, o painel pede o e-mail.` };
}

export async function voltarAoModoSenha(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("acesso:senha");
  if (recusa) return { erro: recusa };
  if (form.get("confirmar") !== "sim") return { erro: "Confirme para voltar ao modo senha." };
  if (!acessoEmail().senhaSalva) return { erro: "Não há senha do painel salva neste computador, então não dá para voltar ao modo senha por aqui. Defina PAINEL_SENHA no arquivo de segredos." };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (c) => ({ ...c, painel: { ...c.painel, login: "senha", epoca: proximaEpoca(c.painel) } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  await iniciarSessao();
  atualizado();
  return { ok: true, msg: "Pronto, o painel voltou a entrar com senha." };
}

/** Encerra a sessão de todos os aparelhos, este inclusive: sobe a época das sessões e manda para a tela de entrada. */
export async function sairDeTodos(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("acesso:sair");
  if (recusa) return { erro: recusa };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (c) => ({ ...c, painel: { ...c.painel, epoca: proximaEpoca(c.painel) } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  (await cookies()).delete(COOKIE);
  redirect("/entrar");
}
