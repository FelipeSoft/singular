# Singular — Sistema de Gestão Acadêmica

Sistema web de gestão acadêmica presencial desenvolvido para o **Colégio Sanquim** (Mogi Mirim – SP). A aplicação centraliza o catálogo de cursos e turmas, matrículas com controle de vagas, planejamento e execução de aulas presenciais, controle de frequência, fluxo de justificativas de ausência com atestados e geração de relatórios pedagógicos (CSV/PDF).

## Estrutura do Repositório

Este repositório está organizado em dois diretórios principais:

```text
singular/
├── core/                         # Backend API (Node.js + TypeScript + Fastify + PostgreSQL + Amazon S3)
│   ├── src/
│   │   ├── bootstrap.ts          # Composição manual de dependências e registro de rotas
│   │   ├── shared/               # Utilitários globais (CorrelationId, RBAC middlewares, DB/S3 clients, Erros)
│   │   └── modules/              # Domínios isolados (MVC Adaptado + DDD)
│   │       ├── academic-catalog/
│   │       ├── attendance-tracking/
│   │       ├── enrollments/
│   │       ├── identity-access-management/
│   │       ├── lessons/
│   │       ├── people-management/
│   │       └── reports/
│   ├── drizzle/                  # Migrations SQL geradas pelo drizzle-kit
│   └── scripts/                  # Utilitários CLI (ex.: debug-logs.ts para inspeção de logs no S3)
│
└── web/                          # Frontend SPA (React.js + TypeScript)
    └── src/                      # Interfaces responsivas e fluxos por perfil de acesso (RBAC)
```

## Stack Tecnológica

* **Backend (`/core`):** Node.js, TypeScript, **Fastify**, **Drizzle ORM**, **Argon2id** (hash de senhas) e **Pino** (logs estruturados).
* **Frontend (`/web`):** React.js + TypeScript.
* **Banco de Dados:** **PostgreSQL** (chaves primárias em **UUIDv7** geradas na aplicação).
* **Storage de Arquivos:** **Amazon S3** (ou emulador compatível como LocalStack/MinIO em desenvolvimento) para materiais de aula, atestados médicos e relatórios exportados.

## Primeiros Passos (Setup Local)

### 1. Pré-requisitos

* **Node.js** (`v20+` LTS) e `npm` (ou `pnpm`)
* **Docker** e **Docker Compose** (para subir PostgreSQL e S3 local rapidamente)
* **Git**

### 2. Clonar e Subir Serviços de Apoio

```bash
git clone <url-do-repositorio>
cd singular

# Sobe o banco PostgreSQL e o emulador S3 local (se configurado no docker-compose)
docker compose up -d
```

> **Nota sobre o S3 local:** Certifique-se de que os buckets configurados no `.env` (`S3_BUCKET_FILES` e `S3_BUCKET_LOGS`) existam no seu ambiente local (MinIO/LocalStack) ou conta AWS de desenvolvimento antes de testar uploads e relatórios.

### 3. Configurar e Rodar o Backend (`/core`)

```bash
cd core

# 1. Instalar dependências
npm install

# 2. Configurar variáveis de ambiente
cp .env.example .env

# 3. Rodar migrations do PostgreSQL
npm run db:migrate

# 4. (Opcional) Popular dados iniciais para desenvolvimento
npm run db:seed

# 5. Iniciar API em modo watch
npm run dev
```

A API estará rodando em `http://localhost:3333`. Você pode validar a conexão com o banco e o S3 acessando `GET http://localhost:3333/health`.

### 4. Configurar e Rodar o Frontend (`/web`)

Em outro terminal, a partir da raiz do projeto:

```bash
cd web

# 1. Instalar dependências
npm install

# 2. Configurar variáveis de ambiente
cp .env.example .env

# 3. Iniciar o servidor de desenvolvimento
npm run dev
```

A aplicação web estará disponível em `http://localhost:5173`.

## Variáveis de Ambiente

### `/core/.env`

```env
NODE_ENV=development
PORT=3333

# PostgreSQL
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/singular_dev

# Autenticação (JWT)
JWT_SECRET=sua_chave_secreta_de_desenvolvimento
JWT_EXPIRES_IN=8h

# Object Storage (Amazon S3 / LocalStack / MinIO)
AWS_REGION=sa-east-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
S3_BUCKET_FILES=singular-files-dev
S3_BUCKET_LOGS=singular-logs-dev
S3_ENDPOINT=http://localhost:4566 # Omitir em produção na AWS
```

### `/web/.env`

```env
VITE_API_BASE_URL=http://localhost:3333/api/v1
```

## Guia Prático de Arquitetura e Convenções (DevEx)

Para manter a consistência do código e evitar problemas comuns ao desenvolver novas *features* ou corrigir *bugs*, siga estas convenções adotadas no projeto:

### 1. Como os Módulos do `/core` se Comunicam

* Cada pasta dentro de `core/src/modules/` representa um domínio isolado com sua própria estrutura (`models/domain`, `models/services`, `models/repositories`, `views`, `controllers` e `facades`).
* **Não faça JOINs ou imports diretos entre tabelas de módulos diferentes.** Se o módulo `enrollments` precisa reservar uma vaga em `academic-catalog`, ele deve chamar o método exposto em `AcademicCatalogFacade` em memória.
* Toda a injeção de dependência é feita manualmente em `core/src/bootstrap.ts`. Ao criar um novo *Repository*, *Service* ou *Controller*, lembre-se de conectá-lo lá.

### 2. Padrões de Requisição HTTP (Frontend e Backend)

* **Idempotência obrigatória:** Todas as rotas de escrita (`POST`, `PUT`, `PATCH`, `DELETE`) exigem o cabeçalho `X-Idempotency-Key` contendo um `UUIDv4`. No `/web`, gere uma nova chave (`crypto.randomUUID()`) a cada envio de formulário para proteger contra cliques duplos e retentativas de rede.
* **Rastreabilidade (`X-Correlation-Id`):** Toda resposta de erro da API retorna um `correlationId`. Ao reportar ou investigar um bug, guarde esse ID para filtrar os logs da requisição exata.
* **Formato de Erro:** A API segue um padrão estruturado (baseado na RFC 7807) retornando `title`, `details`, `correlationId` e, em erros `400`, o array `validation` indicando exatamente qual campo falhou.

### 3. Regras de Negócio que Impactam a Interface e Testes

* **Chaves Primárias (`UUIDv7`):** Os IDs são gerados na camada de domínio (`Entity.create()`), não pelo banco. Não espere IDs numéricos sequenciais.
* **Concorrência nas Vagas (`409 Conflict`):** A reserva de vagas em turmas usa Lock Otimista (`version`). Se dois usuários tentarem ocupar a última vaga ao mesmo tempo, um deles receberá `409 Conflict` — a UI deve orientar o usuário a tentar novamente.
* **Relatórios Síncronos vs. Assíncronos:** Relatórios com menos de **1.000 linhas** retornam `200 OK` imediatamente. Relatórios maiores retornam `202 Accepted` e são processados em segundo plano (em lotes de 250 registros); o `/web` deve acompanhar o progresso via `GET /api/v1/reports/:reportId` e baixar o arquivo via URL pré-assinada do S3 em `/download`.
* **Janela de Horário das Aulas:** O sistema valida o horário presencial da escola: **Segunda a Sexta (07h00 às 17h00)** e **Sábados (07h00 às 14h00)**. Agendamentos fora desse horário ou aos domingos serão rejeitados com `422 Unprocessable Entity`.

## Perfis de Acesso (RBAC)

A autenticação via `POST /api/v1/auth/login` retorna um token JWT contendo `userId`, `memberId` e `role`. As permissões são aplicadas tanto nas rotas quanto no escopo dos dados retornados:

| Perfil (`role`) | O que pode fazer no sistema |
| :--- | :--- |
| **`COORDINATOR`** | Gerencia cursos, matriz curricular/pré-requisitos, turmas, alocação de professores, cancelamento de matrículas e acesso irrestrito aos relatórios. |
| **`ADMINISTRATIVE_STAFF`** | Cadastra membros/usuários, realiza e ativa matrículas, apoia chamadas e aprova/indefere justificativas de falta. |
| **`TEACHER`** | Gerencia planos de aula e anexos (S3) das suas turmas, marca aulas como ministradas e lança/retifica frequências. |
| **`STUDENT`** | Visualiza exclusivamente suas próprias matrículas, materiais de aula, percentual de frequência e envia justificativas de falta com atestado. |

## Comandos Úteis de Desenvolvimento

### No `/core`

```bash
# Rodar testes unitários (regras de domínio e máquinas de estado)
npm run test:unit

# Rodar testes de integração (requer PostgreSQL rodando)
npm run test:integration

# Rodar testes E2E e de concorrência
npm run test:e2e

# Gerar nova migration após alterar schemas do Drizzle
npm run db:generate

# Aplicar migrations pendentes
npm run db:migrate

# Abrir Drizzle Studio (interface visual para inspecionar o banco local)
npm run db:studio
```

### No `/web`

```bash
# Rodar servidor de desenvolvimento
npm run dev

# Verificar tipagem TypeScript e lint
npm run lint
npm run typecheck

# Gerar build de produção
npm run build
```

## Depurando Logs Arquivados no S3

Os logs da aplicação são emitidos em JSON estruturado pelo **Pino** (com dados sensíveis como `cpf`, senhas e tokens mascarados automaticamente). Para inspecionar logs históricos enviados ao bucket S3 de uma data específica usando o `correlationId`:

```bash
cd core
npx tsx scripts/debug-logs.ts --date=YYYY-MM-DD --correlationId=<uuid-da-requisicao>
```