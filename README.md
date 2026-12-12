# Gestão da Melhoria Contínua

Aplicação web para consolidar iniciativas de melhoria contínua, acompanhar indicadores e apoiar a gestão das ações e resultados por unidade, setor e responsável.

## Funcionalidades identificadas

- Dashboard gerencial com indicadores e filtros.
- Importação de planilhas de dados.
- Consulta e análise de iniciativas de melhoria.
- Indicadores de economia, pontos gerados e status.
- Visões por centro fabril, setor, classe e responsável.
- Ranking e relatórios exportáveis.
- Upload e visualização de imagens de apoio.
- Perfis de acesso para analista, gerente e gerente de auditoria.
- Controle de sessão e encerramento por inatividade.
- Integração com Supabase para persistência e consulta dos dados.

## Tecnologias

- HTML5, CSS3 e JavaScript.
- Supabase JS e PostgreSQL.
- SheetJS/XLSX para leitura de planilhas.
- localStorage/sessionStorage para preferências e controle de sessão.
- Bibliotecas de gráficos e exportação carregadas pelo HTML.

## Configuração

O arquivo `config.js` contém a configuração local do Supabase e não deve ser versionado.

1. Copie `config.example.js` para `config.js`.
2. Preencha `SUPABASE_URL` e `SUPABASE_KEY` com os dados do projeto autorizado.
3. Configure RLS e permissões no Supabase para os perfis utilizados.
4. Em Windows, execute `iniciar-servidor-facchini-multissistemas.bat` a partir da pasta do sistema.

A chave utilizada no frontend deve ser pública/publishable. Nunca inclua uma chave `service_role` no navegador ou no repositório.

## Dados de entrada

A planilha `GERENCIAL GERAL.xlsm` é utilizada como fonte de dados operacionais, mas não foi incluída no GitHub porque contém registros com identificação de autores. Utilize uma cópia autorizada e minimizada fora do repositório.

## Segurança e operação

O frontend implementa perfis e controles de sessão, mas a autorização efetiva deve ser garantida também no Supabase, por RLS e permissões de servidor. O controle de interface não substitui políticas do banco.

Consulte [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) e [CHANGELOG.md](CHANGELOG.md).
