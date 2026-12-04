// Máquina com GPU: validação do endereço ssh e o teste da conexão. É o espelho de motor/estudio/gpu.py.
// O teste roda com execFile (nunca por um shell), com BatchMode, e os comandos remotos são fixos: nada que a pessoa
// digita vira parte de um comando. Sem importar nada do projeto, para o teste rodar direto no node.
import { execFile } from "node:child_process";

/** Apelido do arquivo de configuração do ssh, ou usuario@host. Sem espaço, sem opção (hífen no começo) e sem nenhum caractere de shell. */
export const HOST_SSH = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}@)?[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,100}[A-Za-z0-9_])?$/;
const PASTA_GPU = /^[A-Za-z0-9_.:/\\~-](?:[A-Za-z0-9_.:/\\~ -]{0,198}[A-Za-z0-9_.:/\\~-])?$/;

export type ConfigGpu = { ativo: boolean; host_ssh: string; sistema: "windows" | "linux"; pasta: string };

export const hostSshValido = (h: unknown): h is string => typeof h === "string" && h.length <= 140 && HOST_SSH.test(h);
export const sistemaValido = (s: unknown): s is "windows" | "linux" => s === "windows" || s === "linux";
export const pastaGpuValida = (p: unknown): p is string => typeof p === "string" && PASTA_GPU.test(p);

/** Só os campos que valem. Valor de tipo errado ou com cara de comando é ignorado, como no motor. */
export function lerGpu(d: unknown): Partial<ConfigGpu> {
  const g = d as Record<string, unknown> | null;
  const out: Partial<ConfigGpu> = {};
  if (!g || typeof g !== "object" || Array.isArray(g)) return out;
  if (typeof g.ativo === "boolean") out.ativo = g.ativo;
  // texto vazio vale: é como a tela apaga o host salvo, já que um valor inválido seria ignorado e o do estudio.toml voltaria
  if (g.host_ssh === "" || hostSshValido(g.host_ssh)) out.host_ssh = g.host_ssh as string;
  if (sistemaValido(g.sistema)) out.sistema = g.sistema;
  if (g.pasta === "" || pastaGpuValida(g.pasta)) out.pasta = g.pasta as string;
  return out;
}

/** semSsh: o programa ssh nem existe neste computador. codigo 127 com semSsh falso vem do comando remoto. */
export type Execucao = { codigo: number; saida: string; erro: string; semSsh?: boolean };
export type Executar = (host: string, comando: string) => Promise<Execucao>;

const CONSULTA_PLACA = "nvidia-smi --query-gpu=name,memory.total,temperature.gpu --format=csv,noheader";
const CONSULTA_FFMPEG = "ffmpeg -hide_banner -encoders";
const TEMPO_MS = 20_000;

/** ssh sem pedir senha. Código 255 é falha de conexão, 127 é comando que não existe na máquina remota. */
export const executarSsh: Executar = (host, comando) =>
  new Promise((resolver) => {
    const args = [
      "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "StrictHostKeyChecking=accept-new",
      "-o", "ForwardAgent=no", "-o", "ForwardX11=no", "-o", "ClearAllForwardings=yes", "-o", "PermitLocalCommand=no",
      "--", host, comando,
    ];
    execFile("ssh", args, { timeout: TEMPO_MS, maxBuffer: 1 << 20, windowsHide: true }, (e, saida, erro) => {
      const err = e as (NodeJS.ErrnoException & { killed?: boolean }) | null;
      if (!err) return resolver({ codigo: 0, saida: String(saida), erro: String(erro) });
      if (err.code === "ENOENT") return resolver({ codigo: 127, saida: "", erro: "", semSsh: true });
      if (err.killed) return resolver({ codigo: 255, saida: "", erro: "tempo esgotado" });
      resolver({ codigo: typeof err.code === "number" ? err.code : 255, saida: String(saida ?? ""), erro: String(erro ?? "") });
    });
  });

export type ResultadoGpu =
  | { ok: true; placa: string; memoria: string; temperatura: string; nvenc: string[] }
  | { ok: false; motivo: string };

const limpar = (t: string): string => t.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);

/** Traduz o que o ssh reclamou numa frase fixa. O texto cru do ssh nunca vai para a tela. */
export function frasePorFalhaSsh(erro: string): string {
  const e = erro.toLowerCase();
  if (/tempo esgotado|timed out|timeout/.test(e)) return "O tempo esgotou. A máquina não respondeu a tempo.";
  if (/could not resolve|name or service not known|no route to host|network is unreachable|connection refused|connection closed|nodename nor servname/.test(e)) return "Não achei a máquina. Confira o endereço e se ela está ligada e na mesma rede.";
  if (/permission denied|publickey|host key verification|authentication|too many authentication/.test(e)) return "A máquina recusou a chave de acesso.";
  return "Houve outro erro na conexão.";
}

export async function testarGpu(host: string, executar: Executar = executarSsh): Promise<ResultadoGpu> {
  if (!hostSshValido(host)) return { ok: false, motivo: "O endereço de acesso não vale. Use um apelido do arquivo de configuração do ssh, ou usuario@endereco, sem espaços." };
  const a = await executar(host, CONSULTA_PLACA);
  if (a.semSsh) return { ok: false, motivo: "O programa ssh não está instalado neste computador. No Linux, instale o openssh-client." };
  if (a.codigo === 255) return { ok: false, motivo: `Não consegui entrar por ssh. ${frasePorFalhaSsh(a.erro)} Siga o guia docs/GPU-SSH.md para criar a chave de acesso.` };
  if (a.codigo === 127) return { ok: false, motivo: "Entrei, mas o nvidia-smi não existe na máquina de lá. Instale o driver NVIDIA nela." };
  const linha = a.saida.trim().split(/\r?\n/)[0] ?? "";
  if (a.codigo !== 0 || !linha) return { ok: false, motivo: "Entrei, mas o nvidia-smi não respondeu. Instale ou atualize o driver NVIDIA no outro computador." };
  const partes = linha.split(",").map((p) => limpar(p));
  const placa = partes[0] || "placa sem nome";
  const memoria = partes[1] || "memória desconhecida";
  const t = partes[2] ?? "";
  const temperatura = /^\d{1,3}$/.test(t) ? `${t} °C` : "sem leitura";
  const b = await executar(host, CONSULTA_FFMPEG);
  if (b.codigo !== 0 && !b.saida.trim()) return { ok: false, motivo: `Achei a placa ${placa} (${memoria}), mas não achei o ffmpeg lá. Instale o ffmpeg e deixe no PATH.` };
  const nvenc = [...new Set(b.saida.split(/\r?\n/).filter((l) => /nvenc/i.test(l)).map((l) => l.trim().split(/\s+/)[1]).filter((x): x is string => !!x))].sort();
  if (!nvenc.length) return { ok: false, motivo: `Achei a placa ${placa} (${memoria}), mas o ffmpeg de lá não tem NVENC. Instale uma versão completa do ffmpeg.` };
  return { ok: true, placa, memoria, temperatura, nvenc };
}
