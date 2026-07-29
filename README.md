# Gabi Archive - Portfólio Digital

Este é o repositório oficial do portfólio digital da Gabi. Uma interface altamente imersiva construída com Astro, GSAP e SCSS, projetada para destacar projetos de design, branding e experimentos visuais.

## 🚀 Arquitetura e Stack Tecnológica

O projeto é construído em cima da arquitetura de **Ilhas (Islands Architecture)** utilizando as seguintes tecnologias:

*   **Astro:** Framework estático focado em conteúdo (SSG) provendo altíssima velocidade e transições de página nativas (View Transitions API).
*   **GSAP (GreenSock):** Motor principal de animação para scroll locking, observers e interações complexas baseadas no cursor/gestos.
*   **Sass/SCSS:** Estilização com escopo e organização componentizada sem poluição visual do HTML.

Consulte a pasta `doc/architecture` para ler os *Architecture Decision Records (ADRs)* detalhados do projeto.

## 🧠 Linguagem Ubíqua

Para navegação no código e entendimento do projeto, adota-se a seguinte taxonomia:

*   **Case / Project**: Cada trabalho de design (representado no componente `ProjectCard`).
*   **Showcase**: A tela imersiva de detalhamento de um Case (scroll vertical).
*   **Archive**: A galeria de experimentos com scroll horizontal (`ArchiveGallery` e `ArchiveItem`).
*   **NavMenu & NavDrawer**: Menu global flutuante esquerdo.
*   **ReturnButton**: Botão global flutuante direito.
*   **DynamicTitle**: Componente tipográfico híbrido (pixelado + fonte base).
*   **GlobalBackgroundVideo & VideoHoverTrigger**: Mecânica de eventos para exibir os vídeos no fundo de forma otimizada, evitando *Race Conditions*.

## 🧞 Comandos Locais

Para rodar este projeto na sua máquina local:

| Comando | Ação |
| :--- | :--- |
| `npm install` | Instala as dependências |
| `npm run dev` | Inicia o servidor local em `localhost:4321` |
| `npm run build` | Compila o build de produção na pasta `./dist/` |
| `npm run preview` | Testa localmente a versão final gerada no build |

## 📁 Estrutura de Diretórios
```text
/
├── doc/
│   └── architecture/          # Registros de Decisões de Arquitetura (ADRs)
│   └── specs/                 # Tech Specs detalhadas por Milestone
├── public/                    # Assets estáticos globais
├── src/
│   ├── components/            # Componentes reutilizáveis (NavMenu, GlobalBackgroundVideo, etc)
│   ├── layouts/               # Layout base com viewport travado (Layout.astro)
│   ├── pages/                 # Rotas (index, about, contato, archive, trabalhos)
│   └── styles/                # SCSS globais e tipografia
└── package.json
```
