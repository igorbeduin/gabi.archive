# Referência de design

**Fonte oficial (#53, decisão do dono em 11/11/2026):** o arquivo **"Portfólio"** da Gabi no Figma, onde ela monta o site e escreve os textos dos cases.

- Link: https://www.figma.com/design/j8UdjC9hkTbXQyZVb9lAnX/Portf%C3%B3lio?node-id=64-50
- Precisa de login no Figma com acesso dado pela Gabi. Agentes leem pelo MCP do Figma (`get_metadata`, `get_screenshot`). Não fica no git e não existe na nuvem do agente.
- O arquivo está em andamento: as telas mudam. Antes de usar uma tela, leia o estado atual. Divergência entre o Figma e o site vira issue; o Figma não é ordem de mudar o site sozinho.

## Telas → rotas

Todas as telas estão na página `portfolio_base` do arquivo, em 1920 × 1080. As páginas `selected works/branding` e `arquive` estão vazias.

| Tela no Figma (nó) | Rota do site | Observação |
| --- | --- | --- |
| `TELA INICIAL` (`1:5`) | `/` | Home |
| `SOBREMIM` (`1:176`) | `/about` | `sobremim_menublur` (`1:360`) = a mesma tela com o menu aberto |
| `archive` (`1:523`, `55:173`, `30:2`) | `/archive` | grade, grade com menu aberto e peça ampliada |
| `selected works` (`30:81`) | `/trabalhos` | lista Fylhas do Dragão, A Leste e Djs Gostosas |
| `branding` (`55:306`) | `/branding` | lista Langart, Leticila Piercer e S2 Studio |
| `fylhas` (`30:157`) | `/showcase/fylhas-do-dragao` | |
| `aleste` (`49:127`) | `/showcase/a-leste` | três blocos de texto entre as imagens |
| `djsgostosas` (`50:143`) | `/showcase/djs-gostosas` | |
| `langart` (`55:344`) | `/showcase/langart` | |
| `leticila` (`64:50`) | `/showcase/leticia-piercer` | |
| `s2studio` (`106:68`) | sem rota ainda | case novo (#344) |
| `ICONES MENU` (`1:114`, oculta) | menu da flor | variantes do ícone |

Sem tela no Figma: `/contato`, `/colagens` e os cases Catarine Camargo e Aflora.

## Referências antigas

As pranchas que as specs do M6 citam ("prancha 14", "prancha 15"…) são do PDF `portfoliodigital 2.pdf` (112 MB, só na máquina do dono, fora do projeto) e dos recortes em `~/Projects/gabi.archive/elementos página colagem/`. Elas ficam só como histórico: valem para `/contato` e `/colagens`, que ainda não têm tela no Figma. Para o resto, vale o Figma.
