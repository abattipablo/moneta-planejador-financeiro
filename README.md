# Moneta

Aplicação web de planejamento financeiro pessoal feita para estudo e portfólio.

O projeto permite registrar receitas, despesas e investimentos, acompanhar o resumo financeiro e visualizar os dados por período, categoria e tipo de lançamento.

## Tecnologias

- React
- JavaScript
- Vite
- CSS puro
- Supabase (banco, autenticação e funções)

## Funcionalidades atuais

- Gastos do banco e dos cartões importados pelo Open Finance ([como ativar](OPEN_FINANCE.md)).
- Página Hoje, ao lado da Visão Geral, com os gastos do dia, o que resta dos orçamentos, variação da carteira, proventos e notícias dos seus ativos.
- Resumos no celular pela manhã, à noite e no domingo.
- Widget para Android com gastos, carteira e notícias do dia.
- Visão Geral com patrimônio, comparação com o mês anterior e próximos vencimentos.
- Previsão de quanto deve sobrar no fim do mês, com recorrências, receitas, proventos e as faturas já abertas, mesmo as que vencem no mês seguinte.
- Avisos no celular de preço-alvo, proventos, faturas e orçamentos, mesmo com o app fechado.
- Lançamentos com busca, filtros por mês, tipo, categoria e conta, e exportação em CSV.
- Exportação em CSV de receitas, despesas, compras, vendas, renda fixa e proventos, com filtros por período, tipo, conta, categoria e ativo.
- Recorrências encontradas automaticamente, com aviso quando uma cobrança sobe de preço.
- Resumo de receitas, despesas, saldo e taxa de economia.
- Gráfico mensal de receitas e despesas e despesas por categoria.
- Cadastro, edição e exclusão de lançamentos.
- Cadastro de contas e vínculo dos lançamentos com uma conta.
- Orçamento geral por categoria, que vale para todos os meses, com limites sugeridos pelos seus gastos, revisão dos que estão errados há meses, comparação com a renda e com o investimento planejado, que sobe todo ano, previsão de fechamento e alerta a partir de 80%.
- Metas ligadas a uma ou mais contas e investimentos, sem repetir o mesmo dinheiro, com simulação de quando você chega lá.
- Plano de aposentadoria com a renda por mês em dinheiro de hoje, já descontada a inflação.
- Ferramentas: fluxo de caixa descontado de ações, preço justo de FII (modelo de Gordon), preço teto, juros compostos, metas mensais, renda passiva, CDB ou LCI, conversão de taxas, reserva de emergência, à vista ou parcelado e financiamento.
- Carteira de investimentos calculada a partir do histórico de compras e vendas.
- Cadastro e gestão de Tesouro Direto e outros títulos de renda fixa, com valor atual informado manualmente.
- Alocação por classe e resultado das posições abertas separado do resultado em vendas.
- Consulta manual de cotações pela brapi para economizar requisições.
- Cálculo de preço médio, posição atual e resultado realizado nas vendas.
- Indicadores de Selic e CDI consultados no Banco Central e IPCA consultado no IBGE.
- Histórico de dividendos estimados conforme a posição em cada data.
- Registro de proventos anunciados e recebidos, separado das estimativas importadas.
- Histórico de saldos e fluxos externos da carteira, com evolução baseada nas datas registradas.
- Rentabilidade encadeada e comparação mensal com CDI, IPCA, Ibovespa e IFIX, quando há dados para o mesmo período.
- Várias metas de patrimônio e de média mensal de proventos (12 meses), com histórico das concluídas, alocação ideal e simulador de aportes sem gravar operações.
- Carteira por setor e segmento e análise de diversificação, risco, proventos, rentabilidade e qualidade das ações.
- Data no formato brasileiro (`dd/mm/aaaa`).
- Tipos de lançamento: receita, despesa e investimento.
- Login e dados separados por usuário com Supabase.

## Como rodar o projeto

Crie um arquivo `.env.local` a partir do `.env.example` e informe a URL e a chave pública do seu projeto Supabase.

```bash
npm install
npm run dev
```

Para conferir lint, testes e build de uma vez, use `npm run check` (Node.js 24).

As funções que consultam cotações, indicadores e dividendos estão em `supabase/functions`. O token da brapi deve ser salvo apenas como segredo `BRAPI_TOKEN` no Supabase e nunca no código do navegador.

### Investimentos: preços, proventos e rentabilidade

1. Execute `supabase/migrations/20261223210000_allow_any_asset.sql` no SQL Editor (libera criptomoedas e o percentual do CDI).
2. Publique a função: `npx supabase functions deploy market-data --use-api --project-ref SEU_PROJETO`.

3. Execute `supabase/migrations/20261224120000_create_asset_snapshots.sql` (guarda as buscas das Ferramentas; sem ela, a cópia fica só no navegador).

Nas Ferramentas, a busca salva é reaproveitada por até 1 dia se o preço não mudou mais de 5%. A brapi tem cota mensal: ela só é consultada uma vez por dia, pelas datas de pagamento da carteira, e quando o Yahoo não conhece um código.

O app consulta o mercado ao abrir, no máximo a cada seis horas. Fontes: Yahoo Finance (preços e proventos), Fundamentus (datas dos proventos a pagar), brapi (data de pagamento, se o plano liberar), Binance (cripto), Tesouro Transparente e Banco Central. Os proventos usam a quantidade na data-com e são calculados na tela, sem gravar nada; os confirmados pelo banco substituem o cálculo. A rentabilidade usa Dietz modificado por mês, encadeado.

### Avisos no celular

1. Execute `supabase/migrations/20261224180000_create_notifications.sql` (tabelas, permissões e agendamento com `pg_cron` e `pg_net`).
2. Publique a função: `npx supabase functions deploy notify --use-api --no-verify-jwt --project-ref SEU_PROJETO`. Ela mesma confere o login ou o segredo do agendador.
3. No app, abra **Avisos** e ligue em cada aparelho. No iPhone, o app precisa estar na tela de início.

As chaves de envio e o segredo do agendador são criados no próprio banco de dados e nenhum usuário consegue lê-los. A função roda de hora em hora, das 8h às 20h, e também traz os gastos do banco quando a última atualização tem mais de 12 horas (ou antes dos resumos da noite e de domingo).

### Página Hoje e resumos

Precisa dos avisos acima já instalados.

1. Execute `supabase/migrations/20261231120000_create_digests.sql` no SQL Editor (cópia das notícias, leitura da renda fixa e agendador até as 22h07). Pode ser executado mais de uma vez.
2. Publique a função de novo: `npx supabase functions deploy notify --use-api --no-verify-jwt --project-ref SEU_PROJETO`.
3. Publique o app, depois de juntar a `main` mais nova na branch (`git fetch origin` e `git merge origin/main`). A página abre em `/?pagina=Hoje` e aparece ao segurar o ícone do Moneta no Android.

| Resumo | Horário de Brasília | Tenta de novo até | Busca no banco antes |
| --- | --- | --- | --- |
| Manhã | todo dia, 8h07 | 11h07 | não |
| Noite | todo dia, 20h07 | 22h07 | sim, se a última busca tem mais de 30 minutos |
| Domingo | 9h07 | 12h07 | sim, se tem mais de 3 horas |

- Cada resumo é reservado em `notification_log` antes do envio, então sai no máximo uma vez. Se não chegar em nenhum aparelho, a reserva é desfeita. Todos vêm ligados e são desligados em **Avisos**.
- Se a API do Render não responder, o resumo sai mesmo assim e diz de quando são os dados. Compras feitas depois do envio, ou que o banco ainda não informou, ficam de fora.
- O domingo compara os sete dias completos até sábado com os sete anteriores.
- As notícias vêm da busca em RSS do Google Notícias, feita na função `notify`. Só entra manchete que cita o código do ativo (ou o nome da criptomoeda), dos últimos três dias. A cópia em `news_cache` vale por duas horas, porque o Google recusa consultas seguidas (HTTP 429); na falha, valem as já guardadas, e o agendador completa de hora em hora, até as 20h07, começando pelos ativos há mais tempo sem busca.
- Os gastos seguem as regras do resto do app (`prepareTransactions`, em `src/lib/ownership.js`): o que é de outra pessoa não entra, e o que ela devolveu sem compra identificada é descontado.
- As contas do resumo ficam em `src/lib/daySummary.js` e os textos e horários em `src/lib/digests.js`, sem depender de tela. O widget usa as mesmas contas.

### Widget no celular Android

O navegador do Android não permite que um site crie widgets. Por isso existe um app pequeno, o **Moneta Widget** (pasta `android/`, Android 12 ou mais novo), que mostra três páginas na tela inicial: gastos, carteira e notícias. Ele só recebe o resumo; os dados e o login continuam no Moneta do navegador.

1. Execute `supabase/migrations/20261231190000_create_widget_access.sql` no **SQL Editor** do Supabase.
2. Publique a função de novo: `npx supabase functions deploy notify --use-api --no-verify-jwt --project-ref SEU_PROJETO`.
3. Publique o site, instale o APK no celular e, nesse mesmo celular, abra **Avisos → Conectar widget** no Moneta.

- O link leva um código que vale dez minutos e uma vez. O app troca o código por uma chave que só lê o resumo do dia; o banco guarda apenas o SHA-256 dos dois, e o celular guarda a chave e o último resumo cifrados. **Desconectar todos**, em Avisos, invalida as chaves na hora.
- O widget se atualiza cerca de uma vez por hora e no botão de atualizar. Se o banco foi consultado há mais de três horas, a função responde com o que há e busca os gastos em seguida: eles aparecem na próxima atualização.
- Os textos das páginas ficam em `src/lib/widget.js`. O app só desenha, então mudar um texto não pede APK novo.

Para gerar o APK, com JDK 21 e Android SDK 37 (`JAVA_HOME` e `ANDROID_HOME`), rode em `android/`: `.\gradlew.bat :app:testDebugUnitTest :app:assembleRelease`. O teste também desenha o widget em `android/app/build/widget`. A chave de assinatura fica em `android/.signing`, fora do git: guarde uma cópia, porque sem ela uma versão nova só instala depois de remover a antiga. A cada versão, aumente `versionCode`.

Para habilitar os registros de Proventos e Patrimônio, aplique a migração `supabase/migrations/20261113024112_create_portfolio_history.sql` ao projeto Supabase do app. As tabelas do histórico são separadas das estimativas importadas e usam políticas de acesso por usuário.

Em Patrimônio, informe saldos totais de fim do dia (incluindo o caixa) e registre apenas aportes e retiradas externas. A diferença após os fluxos usa o primeiro saldo como base e considera somente os fluxos registrados depois dessa data. Não é um percentual de rentabilidade.

Em Rentabilidade, o retorno encadeado assume fluxos no fechamento: para cada intervalo, divide-se o saldo final menos o fluxo líquido daquele dia pelo saldo inicial. Os fatores são multiplicados. Se faltar saldo na data de algum fluxo ou nos limites do período, o retorno daquele período fica indisponível. Proventos mantidos no caixa já estão no saldo; não os registre como aporte.

Setor e segmento vêm do Fundamentus pela ação `profiles` da Edge Function `market-data`; depois de atualizar o código, publique essa função de novo para eles aparecerem.

O comparativo mensal consulta a Edge Function `benchmark-data` quando a aba Rentabilidade abre; publique-a no mesmo projeto Supabase do app. As metas da carteira (`user_metadata.portfolio_goals`) e os preços-alvo (`user_metadata.price_targets`) ficam no perfil do usuário no Supabase e aparecem em qualquer aparelho.

## Próximos passos

- Ampliar o cadastro de metadados por ativo para exposição por setor e país e indicadores que exigem dados adicionais.
- Adicionar moedas e criptomoedas.
