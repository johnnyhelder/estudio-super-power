# Computador com placa NVIDIA: criar a chave ssh

Esta parte é opcional. Se você tem outro computador com placa de vídeo NVIDIA (por exemplo um PC em casa), o Estúdio pode se conectar a ele por ssh. Nesta versão o Estúdio só **testa** a conexão e guarda os dados. A edição pesada de vídeo ainda não usa essa máquina.

A conexão usa uma chave, e não uma senha, para funcionar sozinha sem alguém digitar. O teste fica assim.

```
python3 -m estudio gpu testar
```

Ele entra no outro computador, pergunta o nome da placa e a memória (`nvidia-smi`) e confere se o `ffmpeg` de lá tem o codificador NVENC.

## No computador onde o Estúdio roda

### 1. Criar a chave

```
ssh-keygen -t ed25519 -f ~/.ssh/estudio_gpu -C "estudio"
```

Quando pedir uma frase secreta (passphrase), aperte Enter duas vezes para deixar em branco. Assim o teste roda sem perguntar nada. Isso cria dois arquivos. O que termina em `.pub` é o público e pode ser copiado. O outro é privado e nunca sai desta máquina.

### 2. Dizer ao ssh qual chave usar

Abra (ou crie) o arquivo `~/.ssh/config` e acrescente, trocando os valores.

```
Host pc-gpu
    HostName 192.168.0.20
    User seu_usuario
    IdentityFile ~/.ssh/estudio_gpu
```

Depois, no `estudio.toml`, use o nome que você escolheu em `host_ssh`.

```
[gpu]
ativo = true
host_ssh = "pc-gpu"
sistema = "windows"
pasta = "C:/estudio-trabalho"
```

## No computador com a placa

### Se ele for Linux

Do computador do Estúdio, rode.

```
ssh-copy-id -i ~/.ssh/estudio_gpu.pub seu_usuario@192.168.0.20
```

Ele pede a senha uma única vez. Depois disso a chave basta.

### Se ele for Windows

1. Abra **Configurações**, **Aplicativos**, **Recursos opcionais** e clique em **Adicionar um recurso**. Escolha **Servidor OpenSSH** e instale.
2. Abra o **PowerShell como administrador** (clique com o botão direito no menu Iniciar e escolha **Terminal (Administrador)**) e rode.

```
Start-Service sshd
Set-Service -Name sshd -StartupType Automatic
```

3. Copie o conteúdo do arquivo `estudio_gpu.pub` (uma linha só). Se a sua conta do Windows é administradora, cole essa linha no arquivo `C:\ProgramData\ssh\administrators_authorized_keys`. Se não é, cole em `C:\Users\seu_usuario\.ssh\authorized_keys`.
4. Para a conta administradora, ajuste as permissões do arquivo. No mesmo PowerShell.

```
icacls.exe "C:\ProgramData\ssh\administrators_authorized_keys" /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
```

5. Instale o `ffmpeg` completo (com NVENC) e deixe-o no PATH do sistema.

### Se ele for Mac

Mac não tem placa NVIDIA moderna, então este recurso não se aplica.

## Testar

No computador do Estúdio, primeiro teste a chave sozinha.

```
ssh pc-gpu nvidia-smi
```

Se mostrou a tabela da placa sem pedir senha, está certo. Depois rode `python3 -m estudio gpu testar`.

| O que apareceu | O que fazer |
| --- | --- |
| `ERRO` não consegui entrar por ssh | Confira o endereço, se o outro computador está ligado, se o serviço ssh está ativo e se a chave foi copiada |
| `ERRO` o nvidia-smi não respondeu | Instale ou atualize o driver da NVIDIA no outro computador |
| `FALTA` não achei o ffmpeg | Instale o ffmpeg lá e deixe no PATH |
| `ERRO` o ffmpeg não tem NVENC | Instale uma versão completa do ffmpeg |
