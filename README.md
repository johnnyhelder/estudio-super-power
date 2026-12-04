# Estúdio Super Power

Uma fila de publicação para redes sociais que roda na sua máquina, com as suas contas e os seus tokens.
Você prepara a peça, aprova no painel pelo celular e o Estúdio publica na hora marcada no Instagram e no YouTube.

Nada passa por servidor de terceiros. Não há mensalidade, conta para criar nem limite de posts além dos limites das próprias redes.

## O que funciona hoje

- Fila com hora marcada para Reel, carrossel e Short.
- Aprovação antes de publicar. Sem o seu ok, a peça não sai.
- Modo ensaio. Enquanto você não ligar o modo ao vivo, o Estúdio prepara tudo e não publica nada.
- Trava geral. Um comando para o sistema inteiro.
- Publicação de Reel e carrossel no Instagram pela API oficial.
- Publicação de Short no YouTube, com título, descrição e capa.
- Renovação automática do token do Instagram.
- Gerador de carrossel em 1080x1350 com as cores, as fontes e o nome da sua marca.
- Tela Grade no painel para montar as vagas do dia, com sugestões prontas, e instalador que sugere horários e nomes.
- Painel web com login por senha, ou por código de 6 dígitos enviado ao seu e-mail (opcional, pelo Resend, ligado pelo terminal com `python3 -m estudio painel acesso-email` ou pelo cartão da tela Conexões). Plano do dia, aprovação, agendadas, publicadas, calendário e avisos.
- Avisos no Telegram quando algo falha ou quando uma peça sai (opcional).
- Instalador que pergunta o que precisa e escreve a configuração por você.
- Tela Conexões no painel. Ela guia você, um passo por vez, para conectar o Instagram, o YouTube e os avisos no Telegram, e confere cada token na hora. Você não precisa digitar token no terminal. Uma tela de **Primeiros passos** recebe quem acabou de instalar e deixa escolher o que conectar agora, depois ou nunca.
- Tela **Imagens**. Busca fotos grátis no Pexels, no Pixabay e no Unsplash e salva a escolhida no seu computador, com o crédito do autor. Os bancos têm plano gratuito, com limites que você confere no site de cada um.
- Cartões para guardar a chave do Firecrawl, do ElevenLabs e do HeyGen e para testar uma máquina com GPU. **As funções desses serviços (pesquisa, voz, avatar e edição de vídeo pela placa) ainda não existem e chegam em versões seguintes**, assim como o TikTok e os anúncios. O resumo de cada conexão está em `docs/CONEXOES.md`.
- Comando que testa cada conexão e diz o que está faltando.

## O que ainda não funciona

- TikTok. Fica para uma versão futura.
- Edição de vídeo. O instalador já pergunta se você tem um computador com placa NVIDIA e testa a conexão, mas a edição ainda não faz parte do Estúdio. Você entrega o vídeo pronto.
- Roteiro, legenda e pauta. O Estúdio publica o que você escreve. Ele não escreve por você.
- Anúncios pagos.
- Música em carrossel e Stories. A API do Instagram não oferece.
- Vários projetos numa instalação só. Cada instalação cuida de um perfil.

## Estado do projeto

Esta é a primeira versão pública. O desenho da fila vem de um sistema que publica todos os dias há meses, mas o código foi reescrito para ser instalável por qualquer pessoa.
Os testes automáticos passam e o ensaio funciona. Use o modo ensaio por alguns dias antes de ligar o modo ao vivo e confira as primeiras publicações de perto.

## O que custa

O Estúdio é gratuito e de código aberto. O que você precisa ter por fora

- Uma máquina ligada o dia todo. Pode ser uma VPS, um servidor ou um computador seu. Uma VPS pequena já basta.
- Um endereço com HTTPS para o painel e para o Instagram buscar o seu vídeo. Sem domínio, dá para usar um bucket do Oracle Object Storage.
- Conta profissional no Instagram e um app seu no painel de desenvolvedores da Meta. Gratuito.
- Projeto seu no Google Cloud para o YouTube. Gratuito dentro da cota padrão.
- Bot do Telegram, se quiser avisos. Gratuito.
- Conta no Resend com um domínio seu verificado, só se quiser entrar no painel por código de e-mail. O plano gratuito basta.

Criar o app da Meta e o projeto do Google é a parte mais demorada. Reserve cerca de uma hora e meia e siga os guias com calma.

## Instalar

O caminho mais simples é abrir uma sessão do Claude Code na pasta do repositório e pedir

```
Leia docs/INSTALAR.md e instale o Estúdio para mim.
```

Ela faz as perguntas, escreve a configuração e testa as conexões. Se preferir fazer à mão

```
git clone <endereço deste repositório>
cd estudio-super-power
python3 -m venv .venv && . .venv/bin/activate
pip install -r motor/requisitos.txt
export PYTHONPATH=motor
python3 -m estudio instalar
python3 -m estudio conferir
```

Depois siga `docs/PAINEL.md` para subir o painel e conecte as redes pela tela **Conexões**. Digitar o token no terminal continua valendo como alternativa.

### Requisitos

Python 3.11 ou mais novo (de preferência num ambiente virtual, `python3 -m venv .venv`), Node 20 ou mais novo, ffmpeg e o Chromium do Playwright (só para o carrossel). **Windows não é suportado.** Use Linux ou macOS (ou o WSL com Ubuntu). O passo a passo do ambiente virtual está em `docs/INSTALAR.md`.

## Guias

- `docs/INSTALAR.md` instalação completa, passo a passo.
- `docs/CONEXOES.md` o que cada conexão faz hoje, o que custa (sem inventar preço) e o que ainda não existe.
- `docs/CONECTAR-INSTAGRAM.md` como criar o app da Meta e gerar o token (a tela Conexões mostra os mesmos passos).
- `docs/CONECTAR-YOUTUBE.md` como criar o projeto do Google e autorizar o canal (a tela Conexões faz o login com o Google por você).
- `docs/PAINEL.md` como subir o painel com HTTPS.
- `docs/GPU-SSH.md` como ligar um computador com placa NVIDIA.
- `estudio.exemplo.toml` todas as opções de configuração, comentadas.

## Como a fila protege você

- Só sai peça aprovada.
- Só publica de verdade com o modo ao vivo ligado. Quem liga é você, com `python3 -m estudio fila modo ao-vivo`.
- Cada passo roda uma única vez. Se algo falhar, o Estúdio avisa e não tenta de novo sozinho, para nunca duplicar um post.
- `python3 -m estudio fila modo parar` trava tudo na hora.

## Segurança

- Chaves e tokens ficam num arquivo só seu, fora do repositório, com permissão restrita. O arquivo de configuração guarda apenas os nomes das variáveis.
- Não exponha o painel à internet sem HTTPS.
- Achou uma falha de segurança? Abra um aviso privado pela aba Security do repositório em vez de uma issue pública.

## Licença

MIT. Veja o arquivo `LICENSE`.
