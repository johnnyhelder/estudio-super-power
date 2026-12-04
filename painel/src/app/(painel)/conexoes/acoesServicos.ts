"use server";

import { revalidatePath } from "next/cache";
import { exigirLogin } from "@/lib/auth";
import { caminhoSegredos, pastaDados } from "@/lib/config";
import { ITENS, servicoPor, type IdServico } from "@/lib/catalogo";
import { gpuSalva, limparVerificacoes, varDoServico } from "@/lib/conexoes";
import { hostSshValido, pastaGpuValida, sistemaValido, testarGpu } from "@/lib/gpu";
import { atualizarConexoes } from "@/lib/preferencias";
import { comEscolha, lerPrimeiroAcesso } from "@/lib/primeiro";
import { consultarElevenLabs, consultarFirecrawl, consultarHeygen, consultarPexels, consultarPixabay, consultarUnsplash, type Verificado } from "@/lib/redes";
import { gravarSegredos, noAmbiente, removerSegredos, serializar } from "@/lib/segredos";
import { avisoAmbiente, barreira, FALHA_GRAVAR } from "@/lib/barreira";

export type Resultado = { ok?: boolean; msg?: string; erro?: string };

const CONSULTAR: Record<IdServico, (chave: string) => Promise<Verificado>> = {
  pexels: consultarPexels, pixabay: consultarPixabay, unsplash: consultarUnsplash,
  firecrawl: consultarFirecrawl, elevenlabs: consultarElevenLabs, heygen: consultarHeygen,
};
const IDS = ITENS.map((i) => i.id);

function atualizado(): void {
  limparVerificacoes();
  revalidatePath("/conexoes");
  revalidatePath("/comecar");
  revalidatePath("/imagens");
  revalidatePath("/");
}

/** Confere a chave no serviço, e só então grava. Chave que o serviço recusa nunca vai para o arquivo. */
export async function conectarServico(_: Resultado, form: FormData): Promise<Resultado> {
  const id = String(form.get("servico") ?? "");
  const s = servicoPor(id);
  if (!s) return { erro: "Serviço desconhecido." };
  const recusa = await barreira(`servico:${id}:chave`);
  if (recusa) return { erro: recusa };
  const chave = String(form.get("chave") ?? "").trim();
  if (!chave) return { erro: "Cole a chave no campo." };
  const r = await CONSULTAR[s.id](chave);
  if (!r.ok) return { erro: r.motivo };
  const nome = varDoServico(s.id);
  try {
    await serializar(() => {
      gravarSegredos(caminhoSegredos(), { [nome]: chave });
      atualizarConexoes(pastaDados(), (a) => {
        const novo = { ...a, info: { ...a.info, servicos: { ...a.info?.servicos, [s.id]: { conectado_em: new Date().toISOString() } } } };
        return lerPrimeiroAcesso(novo, IDS).escolhas[s.id] === "nao" ? comEscolha(novo, IDS, s.id, null) : novo;
      });
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: `${r.resumo.startsWith("Conectado") ? r.resumo : `Conectado. ${r.resumo}`}.${avisoAmbiente(noAmbiente([nome]))}` };
}

export async function removerServico(_: Resultado, form: FormData): Promise<Resultado> {
  const id = String(form.get("servico") ?? "");
  const s = servicoPor(id);
  if (!s) return { erro: "Serviço desconhecido." };
  const recusa = await barreira(`servico:${id}:remover`, false);
  if (recusa) return { erro: recusa };
  if (form.get("confirmar") !== "sim") return { erro: "Confirme para remover a chave." };
  const nome = varDoServico(s.id);
  try {
    await serializar(() => {
      removerSegredos(caminhoSegredos(), [nome]);
      atualizarConexoes(pastaDados(), (a) => {
        const { [s.id]: _tirado, ...resto } = (a.info?.servicos ?? {}) as Record<string, unknown>;
        return { ...a, info: { ...a.info, servicos: resto } };
      });
    });
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  const sombra = noAmbiente([nome]);
  return { ok: true, msg: sombra.length ? `Chave removida do arquivo.${avisoAmbiente(sombra)}` : "Chave removida. O serviço foi desconectado." };
}

// ---------------------------------------------------------------- máquina com GPU

export async function salvarGpu(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("gpu:salvar", false);
  if (recusa) return { erro: recusa };
  const host = String(form.get("host") ?? "").trim();
  const sistema = String(form.get("sistema") ?? "");
  const pasta = String(form.get("pasta") ?? "").trim();
  if (!hostSshValido(host)) return { erro: "O endereço de acesso não vale. Use um apelido do arquivo de configuração do ssh ou usuario@endereco, sem espaços nem símbolos." };
  if (!sistemaValido(sistema)) return { erro: "Escolha o sistema da máquina, Windows ou Linux." };
  if (pasta && !pastaGpuValida(pasta)) return { erro: "A pasta de trabalho tem caracteres que não aceito. Use só letras, números, barras, pontos, hífens e espaços." };
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => {
      const { teste: _velho, ...gpu } = (a.info?.gpu ?? {}) as Record<string, unknown>;
      return { ...a, gpu: { ativo: true, host_ssh: host, sistema, pasta }, info: { ...a.info, gpu } };
    }));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: "Salvo. Agora toque em Testar conexão." };
}

export async function testarConexaoGpu(_: Resultado): Promise<Resultado> {
  const recusa = await barreira("gpu:testar", false);
  if (recusa) return { erro: recusa };
  const g = gpuSalva();
  if (!g.ativo || !g.host_ssh) return { erro: "Salve o endereço da máquina primeiro." };
  const r = await testarGpu(g.host_ssh);
  const texto = r.ok ? `${r.placa} (${r.memoria}), ${r.temperatura}, NVENC ${r.nvenc.join(", ")}` : r.motivo;
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => ({ ...a, info: { ...a.info, gpu: { ...a.info?.gpu, teste: { ok: r.ok, texto, host: g.host_ssh, em: new Date().toISOString() } } } })));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return r.ok ? { ok: true, msg: texto } : { erro: texto };
}

export async function removerGpu(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("gpu:remover", false);
  if (recusa) return { erro: recusa };
  if (form.get("confirmar") !== "sim") return { erro: "Confirme para remover a máquina." };
  try {
    // texto vazio vale como "apagado": ele vence o host do estudio.toml
    await serializar(() => atualizarConexoes(pastaDados(), (a) => {
      const { teste: _velho, ...gpu } = (a.info?.gpu ?? {}) as Record<string, unknown>;
      return { ...a, gpu: { ativo: false, host_ssh: "", pasta: "" }, info: { ...a.info, gpu } };
    }));
  } catch {
    return { erro: FALHA_GRAVAR };
  }
  atualizado();
  return { ok: true, msg: "Máquina removida." };
}

// ---------------------------------------------------------------- "Não vou usar" e primeiro acesso (tela Conexões)

/** Volta a mostrar um item que estava marcado como "Não vou usar". Só mexe em preferência, não em segredo. */
export async function voltarAUsar(form: FormData): Promise<void> {
  await exigirLogin();
  const id = String(form.get("id") ?? "");
  if (!IDS.includes(id as never)) return;
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => comEscolha(a, IDS, id, null)));
  } catch {
    return;
  }
  atualizado();
}
