# Gestão da Melhoria Contínua

**Demonstração:** Frontend de portfólio; requer configuração própria do serviço de dados para as funções integradas.

**Validações:** [GitHub Actions](https://github.com/pedrodenadai29/continuous-improvement-management/actions)

## Visão geral

Aplicação web para consolidar iniciativas de melhoria contínua, acompanhar indicadores e apoiar a gestão de ações e resultados por unidade, setor, classe e responsável.

## Funcionalidades

- Dashboard gerencial com indicadores e filtros.
- Importação de planilhas e consulta de iniciativas.
- Indicadores de economia, pontos gerados e status.
- Visões por centro fabril, setor, classe e responsável.
- Ranking e relatórios exportáveis.
- Upload e visualização de imagens de apoio.
- Perfis de analista, gerente e gerente de auditoria.
- Controle de sessão e encerramento por inatividade.

## Tecnologias e arquitetura

HTML5, CSS3 e JavaScript; Supabase JS e PostgreSQL; SheetJS/XLSX; localStorage/sessionStorage para preferências e estado de interface; bibliotecas de gráficos e exportação carregadas pelo HTML.

## Requisitos e execução

Requer navegador moderno e acesso ao projeto Supabase autorizado. Em Windows, execute `iniciar-servidor-facchini-multissistemas.bat` a partir da pasta do sistema.

## Configuração

Copie `config.example.js` para `config.js` e configure `SUPABASE_URL` e a chave pública/publishable autorizada. Configure RLS e permissões no Supabase. Nunca utilize chave `service_role` no navegador ou no repositório. `config.js` é configuração local e não deve ser versionado.

## Dados, segurança e privacidade

A planilha `GERENCIAL GERAL.xlsm` contém registros operacionais e identificação de autores; permanece fora do Git. Utilize somente cópias autorizadas e minimizadas. Os perfis e controles do frontend não substituem políticas RLS e autorização efetiva no banco.

## Testes e documentação

Consulte `PROJECT_CONTEXT.md` e `CHANGELOG.md` para arquitetura, decisões e histórico. Valide as políticas do Supabase e os fluxos de cada perfil no ambiente autorizado antes de uso operacional.

## Estrutura principal

- `index.html`: interface, navegação, painéis e modais.
- `script.js`: estado, perfis, sessão, importações, indicadores e exportações.
- `style.css`: apresentação e responsividade.
- `config.example.js`: modelo de configuração sem credenciais.
