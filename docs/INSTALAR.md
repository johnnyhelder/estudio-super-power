# Instalar o Estúdio Super Power com uma sessão do Claude Code

Este guia é para a sessão de IA que vai instalar tudo a partir do repositório já clonado. Siga a ordem. Em cada passo, fale com a pessoa em português do Brasil, com "você", em frases curtas, e diga o que digitar e onde clicar.

## Regras que valem o tempo todo

1. **Nunca crie o arquivo `AO_VIVO`** e nunca rode `fila modo ao-vivo` sem a pessoa pedir isso de forma explícita, com as palavras dela. Sem esse arquivo a fila só ensaia e nada vai para as redes.
2. **Nunca instale cron ou serviço** sem a pessoa concordar. Mostre as linhas, explique o que cada uma faz e espere o sim.
3. **Nunca peça nem aceite token pelo chat.** Quem digita o token é a pessoa, no campo de senha da tela Conexões do painel, no terminal (o instalador não mostra o que ela digita) ou direto no arquivo de segredos.
4. **Criar o app da Meta e o projeto do Google é passo manual da pessoa.** Você não consegue fazer isso por ela. Veja a seção "Conectar as redes" mais abaixo.
5. **Nada que custe dinheiro** (domínio, servidor, bucket pago) sem a pessoa saber o custo antes.
6. Não escreva chaves, tokens, e-mails ou IDs da pessoa em arquivos do repositório. Eles ficam só no arquivo de segredos, fora do git.

## 1. Requisitos

**Windows não é suportado.** O Estúdio roda em Linux ou macOS (a fila usa travas de arquivo que o Windows não oferece). Se a pessoa só tem Windows, sugira uma VPS pequena com Linux, ou o WSL com Ubuntu. Um computador com Windows só entra como máquina de vídeo com placa NVIDIA (`docs/GPU-SSH.md`).

Confira um por um e instale o que faltar, perguntando antes se precisar de permissão de administrador.

| Item | Como conferir | Como instalar (Linux Debian ou Ubuntu) |
| --- | --- | --- |
| Python 3.11 ou mais novo | `python3 --version` | `sudo apt install python3 python3-pip` |
| ffmpeg e ffprobe | `ffmpeg -version` | `sudo apt install ffmpeg` (no Mac, `brew install ffmpeg`) |
| tzdata | `python3 -c "import zoneinfo; zoneinfo.ZoneInfo('America/Sao_Paulo')"` | `pip install -r motor/requisitos.txt` (dentro do ambiente virtual, veja abaixo) |
| Playwright | `python3 -c "import playwright"` | `pip install playwright` (dentro do ambiente virtual) |
| Chromium do Playwright | `python3 -m playwright install --dry-run chromium` | `python3 -m playwright install chromium` e, em servidor sem tela, `python3 -m playwright install-deps chromium` |

O Playwright e o Chromium só são necessários para gerar carrosséis. Sem eles o resto do Estúdio funciona.

Para quem vai usar o modo de mídia **oci** (máquina sem domínio), também precisa de `pip install oci`.

### Ambiente virtual

Crie um ambiente virtual **antes** de qualquer `pip install`. Assim nada é instalado no Python do sistema, e o `pip` não reclama em distribuições que protegem o Python do sistema.

```
cd pasta-do-repositorio
python3 -m venv .venv
. .venv/bin/activate
pip install -r motor/requisitos.txt
export PYTHONPATH=motor
python3 -m estudio --help
```

Toda vez que abrir um terminal novo, rode de novo `. .venv/bin/activate` e `export PYTHONPATH=motor` na pasta do repositório. O `cron` não usa o ambiente ativado: por isso as linhas de cron sugeridas pelo instalador chamam o Python do próprio ambiente virtual (`.venv/bin/python`).

## 2. Perguntas para fazer à pessoa

Faça **uma pergunta por vez**, espere a resposta e só então faça a próxima. Se a pessoa não souber, ofereça o valor sugerido. Com as respostas você monta o arquivo `respostas.json` do passo 3. As perguntas são as mesmas do instalador interativo.

| Chave no `respostas.json` | Pergunta | Sugestão |
| --- | --- | --- |
| `nome` | Qual é o nome do seu projeto ou marca? | Minha Marca |
| `perfil` | Qual é o @ do seu perfil nas redes? | @minhamarca |
| `idioma` | Idioma dos textos? | pt-BR |
| `fuso` | Fuso horário? | America/Sao_Paulo |
| `onde` | Vai rodar em um servidor ou VPS com domínio (`servidor`) ou na sua própria máquina sem domínio (`maquina`)? | servidor |
| `dominio` | Se for servidor, qual domínio aponta para ele? | sem sugestão |
| `oci_bucket` e `oci_perfil` | Se for máquina própria, qual o nome do seu bucket do Oracle Object Storage e o perfil no `~/.oci/config`? | perfil DEFAULT |
| `pasta_dados` | Em qual pasta o Estúdio guarda os dados? | `~/estudio-dados` (dentro da pasta da pessoa, sem precisar de administrador) |
| `instagram_ativo` | Vai publicar no Instagram? | sim |
| `instagram_user_id` | ID numérico da conta (só se ela já tiver) | vazio |
| `instagram_token` | **Não pergunte.** Diga para a pessoa colar depois na tela Conexões do painel, ou digitar no instalador interativo | vazio |
| `youtube_ativo` | Vai publicar no YouTube? | não |
| `youtube_cliente` | Caminho do arquivo do cliente OAuth do Google | `segredos/youtube-cliente.json` na pasta de dados |
| `telegram_ativo` | Quer receber avisos no Telegram? | não |
| `telegram_chat` | ID do chat que recebe os avisos | vazio |
| `vagas` | Quantas publicações por dia (1, 2 ou 3, ou montar a sua)? Para cada vaga, o nome, a hora e os dias. Veja o exemplo abaixo | duas por dia, 09:00 Alcance e 18:30 O que vendo, todos os dias |
| `horarios` | Forma antiga e ainda aceita. Só as horas, separadas por vírgula. Cada uma vira uma vaga de todos os dias. Vale `vagas` se as duas vierem | vazio |
| `frase` | Frase curta da marca para o rodapé do carrossel | vazia |
| `cor_fundo`, `cor_texto`, `cor_destaque` | Cores do carrossel, no formato #RRGGBB | #0A0A0C, #F5F1E8, #F59E0B |
| `fonte_titulo`, `fonte_texto` | Fontes do carrossel, pelo nome no Google Fonts | Anton e Inter |
| `senha_painel` | Senha do painel. Se a pessoa deixar vazia o instalador gera uma forte | vazia |
| `login` | Como a pessoa quer entrar no painel? `email` (código de 6 dígitos que chega no e-mail, recomendado para quem tem conta no Resend com um domínio verificado) ou `senha` | senha |
| `email_admin` | Só no login por e-mail. O e-mail do administrador (texto, ou uma lista de até 10). Sempre informado aqui, nunca escolhido numa página | vazio |
| `remetente` | Só no login por e-mail. O remetente dos códigos, por exemplo `Estúdio <acesso@seudominio.com>`, com um endereço do domínio verificado no Resend | vazio |
| `resend_chave` | **Não pergunte.** A chave do Resend nunca passa pelo chat. A pessoa a digita no instalador interativo (o terminal não mostra o que ela digita) ou coloca na variável `RESEND_API_KEY` do arquivo de segredos, antes ou depois | vazio |
| `gpu_ativo` | Tem outro computador com placa NVIDIA para editar vídeo? | não |
| `gpu_host`, `gpu_sistema`, `gpu_pasta` | Como entrar por ssh nele, o sistema (`windows`, `linux`) e a pasta de trabalho | só se a resposta anterior for sim |

Explique ao perguntar sobre `onde`. O Instagram só consegue pegar vídeos e imagens por um link público na internet. Por isso o Estúdio coloca o arquivo em um endereço público por alguns minutos e depois apaga. Com domínio, ele serve a pasta pelo seu próprio servidor. Sem domínio, usa um bucket da Oracle.

Os campos de token ficam de fora do JSON. Se a pessoa quiser mesmo colocá-los ali, o instalador aceita, mas lembre de apagar o arquivo `respostas.json` logo depois.

Exemplo de `respostas.json`.

```json
{
  "nome": "Loja Azul",
  "perfil": "@lojaazul",
  "idioma": "pt-BR",
  "fuso": "America/Sao_Paulo",
  "onde": "servidor",
  "dominio": "estudio.lojaazul.test",
  "pasta_dados": "~/estudio-dados",
  "instagram_ativo": true,
  "instagram_user_id": "",
  "youtube_ativo": false,
  "telegram_ativo": false,
  "vagas": [
    { "hora": "09:00", "rotulo": "Alcance", "dias": [1, 2, 3, 4, 5] },
    { "hora": "18:30", "rotulo": "O que vendo", "dias": [1, 2, 3, 4, 5, 6, 7] }
  ],
  "frase": "Tempo de volta",
  "gpu_ativo": false
}
```

Em `vagas`, `dias` usa 1 para segunda até 7 para domingo. O nome tem de 1 a 40 caracteres, a hora vai de 00:00 a 23:59, são no máximo 12 vagas e duas vagas não podem ter a mesma hora em um mesmo dia. Nomes que costumam funcionar são Alcance (assunto do momento, para gente nova chegar), Quem sou, O que faço, O que vendo e Dica rápida. Horas neutras para começar são 09:00, 12:30, 18:30 e 21:00.

Campos que você não preencher usam o valor sugerido. No instalador interativo, a pessoa escolhe quantas publicações por dia quer, vê uma sugestão para cada vaga e aperta Enter para aceitar. Depois ela pode mudar tudo na tela Grade do painel, sem mexer no arquivo.

## 3. Rodar o instalador

Primeiro, só veja o resultado, sem gravar nada.

```
python3 -m estudio instalar --respostas respostas.json --so-mostrar
```

Mostre um resumo para a pessoa e pergunte se está certo. Depois grave.

```
python3 -m estudio instalar --respostas respostas.json
```

A senha do painel precisa ter pelo menos 12 caracteres (o instalador recusa menos que isso). Os valores de senha e de tokens não podem ter quebra de linha nem espaço no começo ou no fim.

Isso cria o `estudio.toml` na pasta de onde você rodou (ou no caminho da variável `ESTUDIO_CONFIG`) e o arquivo de segredos dentro da pasta de dados, com permissão 600. Se a pasta de dados exige administrador, o instalador diz o comando exato para criá-la.

Se a senha do painel foi gerada, ela aparece **uma única vez** na tela. Peça para a pessoa anotar agora.

No login por e-mail a senha também é gerada e guardada no arquivo de segredos, como reserva, mas não é mostrada na tela. A saída diz que ela existe e que `python3 -m estudio painel modo senha` volta a usá-la. Se a chave do Resend já está no arquivo de segredos, o instalador liga o acesso por e-mail no fim, com o mesmo comando da seção 4 (manda um e-mail de teste de verdade). Se ainda não está, ele imprime o comando exato para rodar depois de a pessoa colocar a chave. O painel só pede código depois que esse comando dá certo, então até lá a senha reserva vale.

O instalador nunca troca arquivos que já existem. Para refazer, rode com `--substituir`. As chaves do arquivo de segredos que não mudam são preservadas.

Depois apague o `respostas.json`, se ele guardava algum segredo.

## 4. Subir o painel

As redes se conectam pela tela Conexões do painel, então o painel vem antes. Siga `docs/PAINEL.md` até ele abrir no navegador e a pessoa conseguir entrar com a senha. A fila também funciona só pelo terminal, com `python3 -m estudio fila --help`, mas sem o painel a pessoa só consegue conectar as redes pelo terminal.

Na primeira entrada, o painel mostra uma tela de **Primeiros passos** com tudo o que dá para ligar. A pessoa escolhe Conectar agora, Depois ou Não vou usar para cada item, e nada é obrigatório. Além das redes, a tela Conexões tem cartões para Pexels, Pixabay e Unsplash (a tela Imagens usa) e para Firecrawl, ElevenLabs, HeyGen e uma máquina com GPU. **Estes quatro últimos só guardam a chave ou testam a conexão, as funções chegam em versões seguintes. Não prometa pesquisa, voz, avatar nem edição por placa.** TikTok e anúncios também ainda não existem. O resumo está em `docs/CONEXOES.md`. Não pergunte preço de serviço por conta própria, diga para a pessoa conferir no site de cada um.

A tela Conexões só recebe tokens por uma conexão protegida. Isso quer dizer o painel publicado com HTTPS e o endereço `https` em `[painel].url`, ou aberto por `localhost` ou `127.0.0.1`. Se o painel está em um servidor e ainda sem HTTPS, ou a pessoa abre um túnel (`ssh -L 3400:127.0.0.1:3400 usuario@servidor` e depois `http://localhost:3400`) ou configura o HTTPS antes.

Se a pessoa escolheu o login por e-mail na entrevista, **ligue o acesso por e-mail pelo terminal**, sem usar a senha. Quem instala já é o dono da máquina, então não há tela aberta para escolher o administrador. O e-mail do administrador vem sempre da entrevista (`email_admin`). Antes, a pessoa precisa de uma conta no Resend (o plano gratuito basta) com um domínio dela verificado e de uma chave de API, e **ela mesma** coloca a chave no arquivo de segredos, na variável `RESEND_API_KEY`, ou a digita no instalador interativo. Nunca peça nem aceite a chave pelo chat. Com a chave no lugar, rode:

```
python3 -m estudio painel acesso-email --email voce@exemplo.com --remetente "Estúdio <acesso@seudominio.com>"
```

O comando valida os e-mails (de 1 a 10, repita `--email` para mais de um) e o remetente, manda um e-mail de teste de verdade para o primeiro e-mail, e só se o Resend aceitar liga o modo e-mail e encerra as sessões abertas. Se o Resend recusar, ele explica o motivo (chave inválida, domínio não verificado, limite ou falta de internet), não liga nada e o painel continua entrando com a senha. A opção `--sem-enviar` liga sem o e-mail de teste, e nesse caso nada foi testado: se o código não chegar, entre com `python3 -m estudio painel codigo`. Se a pessoa preferir a senha, não faça nada. O cartão **Acesso por e-mail** da tela Conexões continua valendo para quem prefere ligar por lá.

## 5. Conectar as redes (passo manual da pessoa)

Criar o app da Meta (Instagram) e o projeto do Google (YouTube) **é feito pela pessoa, no navegador dela, com o login dela**. Não tente fazer por ela. Mande a pessoa abrir a tela **Conexões** do painel. Ela mostra um cartão por conexão, com o estado de cada uma, e guia cada passo na própria tela, um por vez.

- Instagram. A pessoa segue o passo a passo, gera o token na Meta e cola no campo da tela. O painel confere o token na hora, descobre o @ e o número da conta e grava tudo sozinho.
- YouTube. A pessoa cria um cliente OAuth do tipo **Aplicativo da Web**, cola o JSON na tela e toca em **Conectar com o Google**. A tela mostra a URI de retorno pronta para copiar.
- Avisos no Telegram. A pessoa cria o bot com o @BotFather, cola o token, manda um oi para o bot e toca em **Detectar meu chat**.

Acompanhe um passo por vez e peça para a pessoa avisar quando cada cartão ficar com **Conectado**. Você não vê o que ela cola, e não deve pedir.

O terminal continua como alternativa para quem prefere.

- Instagram, em `docs/CONECTAR-INSTAGRAM.md`
- YouTube, em `docs/CONECTAR-YOUTUBE.md`
- Computador com placa NVIDIA (opcional), em `docs/GPU-SSH.md`

## 6. Conferir

```
python3 -m estudio conferir
```

Cada linha começa com `OK`, `FALTA` ou `ERRO` e diz o que fazer. `FALTA` quer dizer que a pessoa ainda precisa fornecer algo. `ERRO` quer dizer que o teste falhou. Resolva um item por vez, rode de novo e continue até não haver `ERRO`. Quando a linha é de uma rede, ela manda a pessoa de volta à tela Conexões do painel. Os `FALTA` de redes que a pessoa ainda não conectou podem ficar para depois, desde que ela saiba disso.

Para testar o Telegram de verdade, a pessoa precisa concordar, porque isso envia uma mensagem.

```
python3 -m estudio conferir --enviar-aviso
```

Para conferir o carrossel, gere o exemplo.

```
python3 -m estudio carrossel gerar motor/estudio/carrossel/exemplo-roteiro.json /tmp/carrossel-teste
```

E, se a pessoa tem o computador com placa NVIDIA, `python3 -m estudio gpu testar`.

## 7. Agendar (só com o sim da pessoa)

O instalador imprime três linhas de cron sugeridas. Elas usam o Python do ambiente virtual e gravam os registros em `registros/`, dentro da pasta de dados. Elas fazem o seguinte.

- A primeira roda a fila a cada 5 minutos. Sem o arquivo `AO_VIVO` ela só ensaia.
- A segunda (`fila acoes`) aplica a cada minuto o que a pessoa pediu no painel (aprovar, reprovar, adiar). A fila também aplica essas ações no começo de cada rodada.
- A terceira renova o token do Instagram toda segunda de manhã.

Para o instalador imprimir o Python certo, rode o instalador de dentro do ambiente virtual ativado. Mostre as linhas, explique, e **só depois do sim** peça para a pessoa abrir `crontab -e` e colar, ou cole você mesmo se ela mandar. O painel já está no ar desde o passo 4.

## 8. Publicar de verdade

Fica por conta da pessoa. Explique que, enquanto não existir o arquivo `AO_VIVO` na pasta `fila` da pasta de dados, o Estúdio ensaia e nada sai. Só crie esse arquivo (com `python3 -m estudio fila modo ao-vivo`) se ela pedir de forma explícita, e diga a ela como desligar (`fila modo ensaio`) e como travar tudo (`fila modo parar`).

## Quando algo der errado

- Rode `python3 -m estudio conferir` primeiro. Ele quase sempre aponta a causa.
- Não invente valores para tapar um `FALTA`. Volte à pessoa e pergunte.
- Não apague arquivos da pasta de dados para "limpar". Eles são a fila e o histórico dela.
