# Cifras

Biblioteca pessoal de cifras, sem anúncios e offline. As músicas ficam só no navegador do seu computador; este repositório tem apenas o código.

## Instalar no Mac

**App**
1. Abra https://pireswes.github.io/cifras/ no Chrome.
2. Na barra de endereço, clique em **Instalar** (ou menu ⋮ → Transmitir, salvar e compartilhar → Instalar página como app).

Instale antes de cadastrar músicas. Cada navegador guarda a própria biblioteca.

**Extensão (importar por link)**
1. Baixe este repositório: **Code → Download ZIP**, e descompacte em um lugar definitivo.
2. No Chrome, abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta `extension`.
4. Recarregue o app.

## Usar

- **Por link:** cole o link da cifra e clique em **Importar**. Confira a prévia e salve.
- **Pelo ícone:** na página da cifra, clique no ícone da extensão → **Salvar no Cifras**.
- **Por texto:** clique em **Colar o texto da cifra**. Não precisa da extensão.

A extensão lê uma cifra de texto por vez. Ela não contorna login nem verificação e não lê conteúdo Pro/Official. Confira se os termos do site permitem o seu uso.

| Tecla | Ação |
|---|---|
| Espaço | Inicia ou pausa a rolagem |
| ← → | Muda a velocidade |

A biblioteca é agrupada por artista; clique no nome para recolher. Ao lado da cifra ficam os acordes, já no tom e capo atuais, e o ritmo. Clique em um acorde para ver outras posições.

**Tom** muda o tom que soa. **Capo** muda as formas dos acordes e mantém o tom.

## Backup

**Exportar backup** salva tudo em um arquivo JSON. **Importar backup** junta as músicas sem apagar nada; na mesma música, fica a versão alterada por último. Limpar os dados do navegador apaga a biblioteca, então exporte de vez em quando.

## Se a importação parar

O site provavelmente mudou. Abra a cifra, clique no ícone da extensão → **Diagnóstico** e copie o resultado, que não inclui letra nem acordes. O ajuste fica em `extension/ug-extractor.js`. As músicas salvas e o colar texto continuam funcionando.

## Desenvolver

Sem dependências nem etapa de build.

```bash
npm start      # abre em http://localhost:8765
npm test       # testes do núcleo
npm run e2e    # fluxo completo; precisa do Playwright com Chromium
```

O endereço do app usado pela extensão fica em `extension/manifest.json` (`host_permissions` e `content_scripts`).

Os diagramas vêm do [chords-db](https://github.com/tombatossals/chords-db) (MIT, licença em `data/LICENSE-chords-db.txt`), sem as posições cujas notas não formam o acorde.
