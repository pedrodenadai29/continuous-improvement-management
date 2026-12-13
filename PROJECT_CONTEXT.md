# PROJECT_CONTEXT — Gestão da Melhoria Contínua

## Baseline

- Fonte: pasta `facchini-melhoria-continua` do Google Drive.
- Repositório: `pedrodenadai29/melhoria-continua`.
- Aplicação web HTML/CSS/JavaScript integrada ao Supabase.

## Finalidade

Apoiar a gestão de iniciativas de melhoria contínua e a análise de resultados por centro fabril, setor, classe e responsável.

## Arquitetura

- `index.html`: interface, navegação, upload, painéis, modais e carregamento de bibliotecas.
- `script.js`: estado, regras de perfil, sessão, upload e processamento de planilhas, dashboards, indicadores e exportações.
- `style.css`: apresentação visual e responsividade.
- `config.js`: configuração local do Supabase; não versionar.
- `config.example.js`: modelo sem credenciais.
- `.vscode/launch.json`: configuração de execução no VS Code.
- `iniciar-servidor-facchini-multissistemas.bat`: inicializador Windows.

## Funcionalidades e dados

O frontend importa planilhas, consolida indicadores e apresenta visões gerenciais. Os dados centrais e permissões devem ser mantidos no Supabase. O código também utiliza localStorage/sessionStorage para preferências e estado de sessão.

## Perfis identificados

- Analista.
- Gerente.
- Gerente de Auditoria.

O código restringe determinadas operações conforme o perfil. A autorização definitiva deve ser aplicada no banco, não apenas na interface.

## Configuração e segurança

- Configurar Supabase por arquivo local ignorado pelo Git.
- Não versionar chaves, tokens ou credenciais.
- Configurar RLS e permissões compatíveis com os perfis.
- A planilha de entrada original contém identificação de autores e foi mantida fora do repositório; utilizar dados minimizados para testes.

## Revisão pública de 2026-12-13

A versão atual usa exemplos sintéticos e configuração local nos pontos alterados; relatórios operacionais removidos quando indicado em PUBLICATION_REVIEW.md. SECURITY.md descreve o canal de relato. Os commits antigos não foram reescritos.
