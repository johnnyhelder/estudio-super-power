// O que o painel sabe sobre cada serviço que dá para ligar. Só texto e nomes, sem segredos e sem importar nada do projeto,
// para a tela, o servidor e os testes usarem a mesma lista.

export type IdServico = "pexels" | "pixabay" | "unsplash" | "firecrawl" | "elevenlabs" | "heygen";
export type IdItem = "instagram" | "youtube" | "avisos" | "acesso" | IdServico | "gpu" | "tiktok" | "anuncios";

export type Servico = {
  id: IdServico;
  nome: string;
  /** Seção do estudio.toml onde dá para trocar o nome da variável (var_chave). */
  secao: IdServico;
  varPadrao: string;
  /** Em uma frase, para que o Estúdio usa o serviço HOJE. */
  hoje: string;
  /** "hoje" já tem função no Estúdio. "breve" só guarda a chave e mostra o saldo. */
  funcao: "hoje" | "breve";
  gratis: string;
  criarConta: string;
  paginaChave: string;
  comoCriar: string;
  comoPegar: string;
  /** Texto do estado quando não há saldo para mostrar. */
  saldo: boolean;
};

export const SERVICOS: Servico[] = [
  {
    id: "pexels", nome: "Pexels", secao: "pexels", varPadrao: "PEXELS_API_KEY", funcao: "hoje", saldo: false,
    hoje: "Busca fotos grátis na tela Imagens e salva com o crédito do autor.",
    gratis: "Gratuito, com limite de pedidos por hora. Confira os limites no site do serviço.",
    criarConta: "https://www.pexels.com/join-consumer/", paginaChave: "https://www.pexels.com/api/new/",
    comoCriar: "Crie uma conta grátis no Pexels. Se já tem, entre nela.",
    comoPegar: "Abra a página da API, descreva em uma frase como vai usar as fotos e toque em gerar. A chave aparece na tela.",
  },
  {
    id: "pixabay", nome: "Pixabay", secao: "pixabay", varPadrao: "PIXABAY_API_KEY", funcao: "hoje", saldo: false,
    hoje: "Busca fotos grátis na tela Imagens e salva com o crédito do autor.",
    gratis: "Gratuito, com limite de pedidos por minuto. Confira os limites no site do serviço.",
    criarConta: "https://pixabay.com/accounts/register/", paginaChave: "https://pixabay.com/api/docs/",
    comoCriar: "Crie uma conta grátis no Pixabay e confirme o e-mail.",
    comoPegar: "Com a conta aberta, entre na página da API. A sua chave aparece em destaque, dentro do texto da documentação.",
  },
  {
    id: "unsplash", nome: "Unsplash", secao: "unsplash", varPadrao: "UNSPLASH_ACCESS_KEY", funcao: "hoje", saldo: false,
    hoje: "Busca fotos grátis na tela Imagens e salva com o crédito do autor.",
    gratis: "Gratuito, com limite de pedidos por hora no modo de testes. Confira os limites no site do serviço.",
    criarConta: "https://unsplash.com/join", paginaChave: "https://unsplash.com/oauth/applications",
    comoCriar: "Crie uma conta grátis no Unsplash e confirme o e-mail.",
    comoPegar: "Na página de aplicativos, crie um aplicativo novo (New Application), aceite os termos e copie o campo Access Key. Não é o Secret Key.",
  },
  {
    id: "firecrawl", nome: "Firecrawl", secao: "firecrawl", varPadrao: "FIRECRAWL_API_KEY", funcao: "breve", saldo: true,
    hoje: "Ainda não tem função no Estúdio. A pesquisa de assuntos chega numa próxima versão. Por enquanto o cartão só guarda a chave e mostra o saldo.",
    gratis: "Tem plano gratuito com créditos limitados. Confira o preço no site do serviço.",
    criarConta: "https://www.firecrawl.dev/signin", paginaChave: "https://www.firecrawl.dev/app/api-keys",
    comoCriar: "Crie uma conta no Firecrawl, ou entre na sua.",
    comoPegar: "No painel do serviço, abra a página de chaves de API e copie a chave. Ela começa com fc-.",
  },
  {
    id: "elevenlabs", nome: "ElevenLabs", secao: "elevenlabs", varPadrao: "ELEVENLABS_API_KEY", funcao: "breve", saldo: true,
    hoje: "Ainda não tem função no Estúdio. A narração com voz chega numa próxima versão. Por enquanto o cartão só guarda a chave e mostra os caracteres livres.",
    gratis: "Tem plano gratuito com poucos caracteres por mês. Confira o preço no site do serviço.",
    criarConta: "https://elevenlabs.io/sign-up", paginaChave: "https://elevenlabs.io/app/settings/api-keys",
    comoCriar: "Crie uma conta no ElevenLabs, ou entre na sua.",
    comoPegar: "Em Configurações, abra a página de chaves de API, crie uma chave e copie na hora, porque ela só aparece uma vez.",
  },
  {
    id: "heygen", nome: "HeyGen", secao: "heygen", varPadrao: "HEYGEN_API_KEY", funcao: "breve", saldo: true,
    hoje: "Ainda não tem função no Estúdio. O vídeo com avatar chega numa próxima versão. Por enquanto o cartão só guarda a chave e mostra o saldo.",
    gratis: "O uso da API costuma ser pago. Confira o preço no site do serviço antes de ligar.",
    criarConta: "https://app.heygen.com/signup", paginaChave: "https://platform.heygen.com/api-keys",
    comoCriar: "Crie uma conta no HeyGen, ou entre na sua.",
    comoPegar: "Na plataforma para desenvolvedores, abra a página de chaves, crie uma e copie na hora, porque ela só aparece uma vez.",
  },
];

export const servicoPor = (id: string): Servico | undefined => SERVICOS.find((s) => s.id === id);

export type Item = { id: IdItem; nome: string; grupo: string; para: string; breve?: boolean };

/** Tudo o que dá para ligar, na ordem em que a tela de primeiro acesso mostra. */
export const ITENS: Item[] = [
  { id: "instagram", grupo: "Publicar", nome: "Instagram", para: "Publica seus Reels e carrosséis na hora marcada." },
  { id: "youtube", grupo: "Publicar", nome: "YouTube", para: "Publica seus Shorts e vídeos." },
  { id: "avisos", grupo: "Avisos", nome: "Telegram", para: "Te chama no celular quando algo precisa de você." },
  { id: "acesso", grupo: "Acesso", nome: "Entrar por e-mail", para: "Entre no painel com um código no e-mail, sem decorar senha." },
  { id: "pexels", grupo: "Imagens", nome: "Pexels", para: "Fotos grátis para seus posts, com o crédito do autor." },
  { id: "pixabay", grupo: "Imagens", nome: "Pixabay", para: "Mais fotos grátis, de outro banco." },
  { id: "unsplash", grupo: "Imagens", nome: "Unsplash", para: "Fotos de alta qualidade, também grátis." },
  { id: "firecrawl", grupo: "Pesquisa", nome: "Firecrawl", para: "Pesquisa de assuntos na internet. A função chega numa próxima versão, hoje só guarda a chave." },
  { id: "elevenlabs", grupo: "Voz", nome: "ElevenLabs", para: "Narração com voz de IA. A função chega numa próxima versão, hoje só guarda a chave." },
  { id: "heygen", grupo: "Avatar", nome: "HeyGen", para: "Vídeo com avatar. A função chega numa próxima versão, hoje só guarda a chave." },
  { id: "gpu", grupo: "Máquina com GPU", nome: "Máquina com GPU", para: "Um computador com placa NVIDIA para editar vídeo. Hoje o Estúdio só testa a conexão." },
  { id: "tiktok", grupo: "Chega em breve", nome: "TikTok", para: "Publicar no TikTok.", breve: true },
  { id: "anuncios", grupo: "Chega em breve", nome: "Anúncios (Meta, Google e TikTok)", para: "Criar e acompanhar anúncios.", breve: true },
];

export const itemPor = (id: string): Item | undefined => ITENS.find((i) => i.id === id);
