# Singular — Sistema de Gestão Acadêmica

Sistema web de gestão acadêmica presencial do **Colégio Sanquim** (Mogi Mirim – SP). Ele centraliza o catálogo de cursos e turmas, as matrículas com controle de vagas e pedidos de trancamento, o planejamento e o cronograma de aulas, os materiais de aula, a chamada e a frequência, e as justificativas de falta com comprovante. Pedidos que dependem de aprovação chegam na Caixa de Entrada.

Este guia leva uma máquina zerada até o sistema rodando localmente, com backend, frontend, banco e armazenamento de arquivos.

---

## Sumário

1. [Estrutura do repositório](#1-estrutura-do-repositório)
2. [O que precisa estar instalado](#2-o-que-precisa-estar-instalado)
3. [Passo a passo para rodar localmente](#3-passo-a-passo-para-rodar-localmente)
4. [Conferindo se está tudo funcionando](#4-conferindo-se-está-tudo-funcionando)
5. [Rotina do dia a dia](#5-rotina-do-dia-a-dia)
6. [Variáveis de ambiente](#6-variáveis-de-ambiente)
7. [Testes e verificações](#7-testes-e-verificações)
8. [Problemas comuns](#8-problemas-comuns)
9. [Arquitetura e convenções](#9-arquitetura-e-convenções)
10. [Perfis de acesso](#10-perfis-de-acesso)

---

## 1. Estrutura do repositório

```text
singular/
├── docker-compose.yaml   # PostgreSQL 17 e MinIO (S3 local) para desenvolvimento
├── package.json          # Atalhos que chamam os scripts de core/ e web/
├── core/                 # Backend: Node.js + TypeScript + Fastify + Drizzle ORM + PostgreSQL + S3
│   ├── .env.example      # Modelo das variáveis do backend
│   ├── drizzle/          # Migrations SQL (aplicadas com db:migrate)
│   └── src/
│       ├── server.ts     # Ponto de entrada da API
│       ├── bootstrap.ts  # Composição manual de dependências e registro de rotas
│       ├── scripts/      # seed-coordinator.ts (cria o primeiro coordenador)
│       ├── shared/       # HTTP, erros, configuração, storage (upload de arquivos)
│       └── modules/      # Um módulo por domínio
│           ├── academic-catalog/      # Cursos, disciplinas, turmas e ofertas
│           ├── attendance-tracking/   # Chamada, frequência e justificativas
│           ├── enrollments/           # Matrículas e pedidos de trancamento
│           ├── identity-access-management/  # Contas, login e sessão
│           ├── lessons/               # Aulas e materiais
│           └── people-management/     # Cadastro de pessoas
└── web/                  # Frontend: React 19 + Vite + TypeScript + Tailwind
    ├── .env.example      # Modelo das variáveis do frontend
    └── src/
```

---

## 2. O que precisa estar instalado

| Ferramenta | Versão | Para quê | Como conferir |
| :--- | :--- | :--- | :--- |
| **Node.js** | 22 LTS (mínimo 20.19) | Rodar o backend e o frontend | `node -v` |
| **pnpm** | 10 | Instalar as dependências (os lockfiles são do pnpm) | `pnpm -v` |
| **Docker Desktop** (ou Docker Engine + Compose v2) | Recente | Subir PostgreSQL e MinIO sem instalar nada no sistema | `docker compose version` |
| **Git** | Qualquer recente | Clonar o repositório | `git --version` |

Como instalar:

* **Node.js:** baixe o instalador LTS em <https://nodejs.org> ou use um gerenciador de versões (`nvm`, `fnm` ou `nvm-windows`).
* **pnpm:** já vem com o Node via Corepack. Ative uma vez com:

  ```bash
  corepack enable
  corepack prepare pnpm@10 --activate
  ```

  Se o Corepack não estiver disponível, use `npm install -g pnpm@10`.
* **Docker:** no Windows e no macOS, instale o **Docker Desktop** e deixe-o aberto. No Windows, o Docker Desktop usa o WSL 2, e o próprio instalador oferece a configuração.

Portas usadas localmente (todas precisam estar livres):

| Porta | Serviço |
| :--- | :--- |
| `5432` | PostgreSQL |
| `9000` | MinIO (API S3, recebe os uploads) |
| `9001` | MinIO (console web) |
| `3333` | API (`core`) |
| `5173` | Frontend (`web`) |

> Não é preciso instalar PostgreSQL nem MinIO na máquina. O Docker sobe os dois.

---

## 3. Passo a passo para rodar localmente

Os comandos abaixo funcionam no PowerShell, no Prompt de Comando, no Git Bash e em terminais Linux/macOS. Onde o comando muda no Windows, o guia mostra as duas formas.

### 3.1 Clonar o repositório

```bash
git clone <url-do-repositorio> singular
cd singular
```

### 3.2 Subir o banco e o armazenamento de arquivos

Na raiz do repositório:

```bash
docker compose up -d
```

Isso sobe dois containers:

* `singular-postgres`: PostgreSQL 17, com usuário `singular`, senha `singular` e banco `singular`.
* `singular-minio`: MinIO, um S3 local. As credenciais são `singularminio` / `singularminio123`, e o console fica em <http://localhost:9001>.

Confira se os dois aparecem como `healthy`:

```bash
docker compose ps
```

> Não precisa criar o bucket à mão: na primeira subida da API em desenvolvimento, ela cria o bucket `singular-files` sozinha.

### 3.3 Configurar o backend (`core`)

```bash
cd core
pnpm install
```

Crie o `.env` a partir do modelo:

```bash
# Linux, macOS ou Git Bash
cp .env.example .env

# PowerShell
Copy-Item .env.example .env
```

Abra o `core/.env` e preencha o **`JWT_SECRET`**. Ele é a única variável obrigatória que vem vazia, e a API não sobe sem ela. Use um valor aleatório de pelo menos 32 caracteres. Para gerar um:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

O resto do `.env.example` já aponta para os containers do passo 3.2. A seção [6](#6-variáveis-de-ambiente) explica cada variável.

### 3.4 Criar as tabelas (migrations)

Ainda em `core/`:

```bash
pnpm run db:migrate
```

A saída termina com `migrations applied successfully!`. Esse comando aplica todos os arquivos de `core/drizzle/` em ordem. Rode-o de novo sempre que baixar código com migrations novas: os arquivos já aplicados são ignorados.

### 3.5 Criar o primeiro coordenador

O sistema não tem cadastro aberto: todas as contas são criadas por um coordenador. Por isso o primeiro coordenador é criado por um script. Escolha o e-mail e a senha:

```bash
# Linux, macOS ou Git Bash
SEED_COORDINATOR_EMAIL=coordenacao@singular.local SEED_COORDINATOR_PASSWORD='TroqueEstaSenha123' pnpm run seed:coordinator

# PowerShell
$env:SEED_COORDINATOR_EMAIL="coordenacao@singular.local"; $env:SEED_COORDINATOR_PASSWORD="TroqueEstaSenha123"; pnpm run seed:coordinator
```

A saída esperada é `Coordinator account created: coordenacao@singular.local (...)`. O script não faz nada se o e-mail já existir, então pode ser rodado de novo sem problema.

> Outra opção é colocar `SEED_COORDINATOR_EMAIL` e `SEED_COORDINATOR_PASSWORD` no `core/.env` e rodar só `pnpm run seed:coordinator`.

### 3.6 Iniciar a API

```bash
pnpm run dev
```

A API sobe em <http://localhost:3333> e reinicia sozinha quando o código muda. Deixe esse terminal aberto.

### 3.7 Configurar e iniciar o frontend (`web`)

Em **outro terminal**, a partir da raiz do repositório:

```bash
cd web
pnpm install

# Linux, macOS ou Git Bash
cp .env.example .env
# PowerShell
Copy-Item .env.example .env

pnpm run dev
```

O frontend sobe em <http://localhost:5173>. Em desenvolvimento, o Vite repassa tudo que começa com `/api` para a API em `localhost:3333`. Assim o navegador fala com uma origem só e o cookie de sessão funciona sem configurar CORS.

### 3.8 Entrar no sistema

Abra <http://localhost:5173> e entre com o e-mail e a senha do passo 3.5. Como coordenador, você pode:

1. Criar as contas e as pessoas da escola em **Usuários** e **Pessoas**.
2. Montar cursos, disciplinas, turmas e ofertas em **Estrutura Acadêmica**.
3. Matricular alunos, agendar aulas e fazer a chamada.

---

## 4. Conferindo se está tudo funcionando

Com a API e o frontend rodando, estas checagens confirmam cada parte:

| O que conferir | Como | Resultado esperado |
| :--- | :--- | :--- |
| A API está no ar e fala com o banco | Abra <http://localhost:3333/health> | `{"status":"ok"}` |
| O proxy do frontend chega na API | Abra <http://localhost:5173/api/v1/auth/me> sem estar logado | Erro `401` em JSON. Isso é o certo: a API respondeu |
| O login funciona | Entre pela tela de login | Página inicial com o menu do coordenador (Aulas, Matrículas, Pessoas, Usuários, Caixa de Entrada) |
| O MinIO está no ar | Abra <http://localhost:9001> e entre com `singularminio` / `singularminio123` | O bucket `singular-files` aparece depois da primeira subida da API |
| Upload de arquivos | Em **Aulas › Cronograma**, abra uma aula e anexe um PDF em Materiais | O material aparece na lista e abre ao clicar |

O mesmo teste pelo terminal (Linux, macOS ou Git Bash), simulando o que o navegador faz:

```bash
# 1. Saúde da API
curl http://localhost:3333/health

# 2. Login pelo proxy do frontend (guarda o cookie em cookies.txt)
curl -c cookies.txt -H "Content-Type: application/json" \
  -H "X-Idempotency-Key: $(node -e "console.log(crypto.randomUUID())")" \
  -d '{"email":"coordenacao@singular.local","password":"TroqueEstaSenha123"}' \
  http://localhost:5173/api/v1/auth/login

# 3. Sessão atual com o cookie
curl -b cookies.txt http://localhost:5173/api/v1/auth/me

# 4. Reserva de upload (deve responder 201 com fileId e o formulário do MinIO)
curl -b cookies.txt -H "Content-Type: application/json" \
  -H "X-Idempotency-Key: $(node -e "console.log(crypto.randomUUID())")" \
  -d '{"purpose":"LESSON_MATERIAL","fileName":"teste.pdf","contentType":"application/pdf","sizeBytes":1024}' \
  http://localhost:5173/api/v1/files/upload-requests
```

---

## 5. Rotina do dia a dia

Depois da primeira configuração, o dia a dia se resume a:

```bash
# Na raiz: sobe banco e MinIO (se não estiverem rodando)
docker compose up -d

# Terminal 1
cd core
pnpm run db:migrate   # só faz algo se vierem migrations novas
pnpm run dev

# Terminal 2
cd web
pnpm run dev
```

Atalhos que existem no `package.json` da raiz:

| Comando (na raiz) | O que faz |
| :--- | :--- |
| `npm run infra:up` | `docker compose up -d` |
| `npm run infra:down` | Para os containers e mantém os dados |
| `npm run infra:reset` | Para os containers e **apaga** banco e arquivos (volumes) |
| `npm run dev:core` / `npm run dev:web` | Inicia a API / o frontend |
| `npm run db:migrate` / `npm run db:generate` / `npm run db:studio` | Migrations e Drizzle Studio do `core` |
| `npm run typecheck:core` / `npm run typecheck:web` | Checagem de tipos |

Para **recomeçar do zero**: rode `npm run infra:reset`, depois `docker compose up -d` e repita os passos 3.4 e 3.5.

Depois de baixar código novo, rode `pnpm install` em `core/` e `web/` se o `package.json` mudou, e `pnpm run db:migrate` em `core/`.

---

## 6. Variáveis de ambiente

### `core/.env`

| Variável | Valor local | Observação |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Em `development` a API cria o bucket do MinIO sozinha |
| `HOST` / `PORT` | `0.0.0.0` / `3333` | Endereço da API |
| `LOG_LEVEL` | `info` | `debug` mostra cada requisição recebida |
| `DATABASE_URL` | `postgresql://singular:singular@localhost:5432/singular` | Banco do `docker compose` |
| `TEST_DATABASE_URL` | Igual ao `DATABASE_URL` | Os testes de integração criam um banco temporário por arquivo |
| `JWT_SECRET` | **Preencher** | Pelo menos 32 caracteres aleatórios. Obrigatória |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `singular-api` / `singular-web` | |
| `JWT_EXPIRES_IN_SECONDS` | `28800` | Sessão de 8 horas |
| `AUTH_COOKIE_NAME` | `singular_session` | Cookie `HttpOnly` da sessão |
| `COOKIE_SECURE` | `false` | Precisa ser `false` em `http://localhost` |
| `CORS_ORIGINS` | `http://localhost:5173` | Origem do frontend |
| `S3_ENDPOINT` | `http://localhost:9000` | MinIO. Fica vazio no Amazon S3 de produção |
| `S3_REGION` | `us-east-1` | |
| `S3_BUCKET` | `singular-files` | **Sem ela o upload responde `503`** |
| `S3_TEST_BUCKET` | `singular-files-test` | Usado pelos testes de upload |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | `singularminio` / `singularminio123` | Mesmas credenciais do MinIO no `docker-compose.yaml` |
| `S3_FORCE_PATH_STYLE` | `true` | Obrigatório no MinIO |
| `SEED_COORDINATOR_EMAIL` / `SEED_COORDINATOR_PASSWORD` | Opcional | Só para o `seed:coordinator` |

### `web/.env`

| Variável | Valor local | Observação |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `/api/v1` | Relativa, para passar pelo proxy do Vite |
| `VITE_API_PROXY_TARGET` | `http://localhost:3333` | Para onde o Vite manda as chamadas `/api` |

### Variáveis do `docker-compose.yaml`

Todas têm valor padrão e só precisam ser mudadas se alguma porta já estiver em uso: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_API_PORT`, `MINIO_CONSOLE_PORT` e `MINIO_API_CORS_ALLOW_ORIGIN`. Para trocar, crie um arquivo `.env` na raiz do repositório, ao lado do `docker-compose.yaml`. Por exemplo, `POSTGRES_PORT=5433`. Nesse caso, ajuste também o `DATABASE_URL` do `core/.env`.

> Nunca versione os arquivos `.env`. Credenciais reais de produção não entram no repositório.

---

## 7. Testes e verificações

No `core/`:

```bash
pnpm run typecheck          # tipos
pnpm run test:unit          # testes unitários (não precisam de banco)
pnpm run test:integration   # testes de integração (precisam do PostgreSQL no ar)
pnpm test                   # todos
```

* Os testes de integração usam o `TEST_DATABASE_URL` e criam um banco temporário por arquivo de teste. O usuário precisa ter permissão de `CREATE DATABASE`, e o usuário `singular` do Docker tem.
* Os testes de upload rodam só quando `S3_ENDPOINT` e `S3_TEST_BUCKET` estão definidos. Com o MinIO no ar, eles criam o bucket de teste sozinhos.

No `web/`:

```bash
pnpm run typecheck   # tipos
pnpm run lint        # ESLint
pnpm run build       # build de produção em web/dist
```

---

## 8. Problemas comuns

| Sintoma | Causa provável | Como resolver |
| :--- | :--- | :--- |
| A API não sobe e reclama de `JWT_SECRET` | Variável vazia no `core/.env` | Preencha com um valor aleatório de 32 caracteres ou mais (passo 3.3) |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL fora do ar | `docker compose up -d` e confira com `docker compose ps` |
| `port is already allocated` no Docker | Já existe um PostgreSQL ou outro serviço na porta | Pare o serviço local ou mude a porta no `.env` da raiz (seção 6) |
| `relation "..." does not exist` | Migrations não aplicadas | `pnpm run db:migrate` em `core/` |
| Tela "Não foi possível falar com o servidor" | API parada ou proxy apontando para outro lugar | Confira se `pnpm run dev` do `core` está rodando e o `VITE_API_PROXY_TARGET` |
| Upload responde `503` | `S3_BUCKET` ausente no `core/.env` ou MinIO fora do ar | Copie as variáveis `S3_*` do `.env.example` e rode `docker compose up -d` |
| O navegador bloqueia o envio ao MinIO (erro de CORS) | Frontend aberto em outra origem | Use `http://localhost:5173` ou ajuste `MINIO_API_CORS_ALLOW_ORIGIN` |
| Login funciona, mas a sessão some ao recarregar | `COOKIE_SECURE=true` em `http` | Use `COOKIE_SECURE=false` localmente |
| `pnpm install` avisa sobre scripts de build ignorados | pnpm 10 bloqueia scripts por padrão | O `core/pnpm-workspace.yaml` já libera `argon2` e `esbuild`. Rode o `pnpm install` dentro de `core/` |

---

## 9. Arquitetura e convenções

### Como os módulos do `core` se comunicam

* Cada pasta em `core/src/modules/` é um domínio isolado, com `models/domain`, `models/services`, `models/repositories`, `views`, `controllers` e `facades`.
* **Não faça JOINs nem imports diretos entre tabelas de módulos diferentes.** Quando um módulo precisa de outro, ele chama a *Facade* pública do outro módulo. Por exemplo, `enrollments` reserva vaga pela `AcademicCatalogFacade`.
* A injeção de dependências é manual, em `core/src/bootstrap.ts`. Repository, Service ou Controller novo precisa ser conectado lá.
* Arquivos **nunca passam pelo backend**. A API reserva o upload (`POST /api/v1/files/upload-requests`), o navegador envia o arquivo direto ao S3/MinIO com um formulário assinado, e a rota de negócio confere e vincula o arquivo.

### Padrões das requisições

* **Idempotência:** toda rota de escrita (`POST`, `PUT`, `PATCH`, `DELETE`) exige o cabeçalho `X-Idempotency-Key` com um UUIDv4. No `web`, o hook `useIdempotencyKey` gera e reaproveita a chave entre tentativas do mesmo envio.
* **Rastreabilidade:** toda resposta traz `X-Correlation-Id`, e os erros trazem `correlationId`. Use esse valor para achar a requisição nos logs da API.
* **Formato de erro:** RFC 7807 adaptado, com `title`, `details`, `code`, `status`, `correlationId` e, quando cabe, `validation` com o campo que falhou.

### Regras de negócio que aparecem na interface

* **IDs são UUIDv7** gerados no domínio, não pelo banco.
* **Vagas usam lock otimista** (`version`): duas pessoas disputando a última vaga resultam em `409 Conflict` para uma delas.
* **Horário das aulas:** segunda a sexta das 07h às 17h e sábado das 07h às 14h. Fora disso, a API responde `422`.
* **Pré-requisitos:** a disciplina só aceita o aluno que já concluiu o pré-requisito em uma matrícula `COMPLETED`.
* **Upload:** material de aula aceita PDF, DOCX, PPTX, XLSX, JPG e PNG até 25 MB. Comprovante de falta aceita PDF, JPG e PNG até 10 MB.

---

## 10. Perfis de acesso

O login (`POST /api/v1/auth/login`) grava a sessão num cookie `HttpOnly`. As permissões valem tanto para as rotas quanto para os dados devolvidos.

| Perfil (`role`) | O que pode fazer |
| :--- | :--- |
| **`COORDINATOR`** | Gerencia contas, cursos, disciplinas e pré-requisitos, turmas e ofertas. Decide trancamentos e justificativas na Caixa de Entrada |
| **`ADMINISTRATIVE_STAFF`** | Cadastra pessoas, faz e ativa matrículas, apoia a chamada e decide trancamentos e justificativas na Caixa de Entrada |
| **`TEACHER`** | Planeja e agenda as próprias aulas, anexa materiais, marca aulas como ministradas e faz a chamada |
| **`STUDENT`** | Vê as próprias matrículas, aulas, materiais e frequência. Pede trancamento e envia justificativas de falta com comprovante |
