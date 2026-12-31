# Trazer os gastos do banco

O Moneta usa a mesma conexão do Moneta Pocket:

`Moneta → função bank-feed (Supabase) → API do Pocket (Render) → Pluggy → banco`

Nenhuma senha ou token fica no navegador. A função só responde ao e-mail do dono.

## Ativar (uma vez)

1. **Banco de dados.** No Supabase, abra **SQL Editor**, cole o conteúdo de `supabase/migrations/20261223120000_add_open_finance.sql` e execute. O script só acrescenta colunas, troca as listas fixas de categorias e tipos de conta por um limite de tamanho e libera a edição das próprias contas. Pode ser executado de novo sem problema.
2. **Segredos.** Em **Edge Functions → Secrets**, crie:
   - `MONETA_OWNER_EMAIL`: o e-mail que você usa para entrar no Moneta.
   - `MONETA_ACCESS_TOKEN`: o mesmo valor que está em **Environment** no serviço `moneta-pocket-api` do Render.
   - `MONETA_API_URL` (opcional): só se a API não estiver em `https://moneta-pocket-api.onrender.com`.
3. **Função.** Publique a `bank-feed`:

   ```powershell
   npx supabase login
   npx supabase functions deploy bank-feed --use-api --project-ref SEU_PROJETO
   ```

   `SEU_PROJETO` é o começo do endereço em `VITE_SUPABASE_URL`, antes de `.supabase.co`.
4. **Render.** A API precisa estar com o último commit publicado e com as variáveis `PLUGGY_*` preenchidas, como no Pocket.
5. No Moneta, abra **Open Finance → Buscar minhas contas**, escolha o destino de cada conta e importe.

## Como os lançamentos entram

- São lidos os últimos 90 dias. Depois de conectado, o app atualiza sozinho ao abrir, se a última consulta tem mais de 6 horas (1 hora, se abrir direto na página Hoje).
- Uma movimentação nunca entra duas vezes. Se você já tinha digitado o mesmo valor, no mesmo dia e na mesma conta, o app reconhece e mantém o seu texto.
- O saldo inicial da conta é ajustado para o saldo fechar com o do banco.
- Transferências entre contas próprias, resgates e pagamentos de fatura mexem no saldo, mas não contam como receita ou gasto.
- Compras no cartão contam no dia da compra. No Pocket, contam no mês da fatura, então os totais mensais dos dois podem ser diferentes.
- Compras do cartão que o banco ainda não confirmou aparecem como **Pendente no banco** e já contam nos orçamentos. Elas não são gravadas: a cada atualização a lista é trocada, e a compra confirmada entra no lugar.
- As compras parceladas da fatura aberta aparecem em **Recorrências**, com o número da parcela. O total é o valor da parcela vezes a quantidade.
- Estornos do cartão não vêm na API do Pocket e precisam ser lançados à mão.
- Lançamentos do banco não são excluídos, porque voltariam na próxima importação. Use **Desconsiderar** para tirar do orçamento.

## Categorias

- A categoria sai do texto do extrato: rendimento da conta vira **Rendimentos**, rendimento com código de ativo vira **Proventos**, estorno e cashback viram **Reembolsos**, resgate não conta como receita. Se o texto não ajuda, vale a categoria informada pelo banco.
- A sua correção vence a regra automática e vale para os próximos do mesmo lugar.
- Em **Lançamentos → Organizar categorias**, você revisa de uma vez o que ficou em "Outros".

## Investimentos

**Trazer do banco** (em Investimentos) lê corretoras e caixinhas ligadas no Meu Pluggy. Para funcionar:

1. A API do Render precisa estar com a rota `/v1/bank-investments` publicada.
2. A função `bank-feed` precisa ser publicada de novo no Supabase.
3. O ID da conexão de cada instituição precisa estar em `PLUGGY_ITEM_IDS`, no Render.

Como entra:

- Você confere tudo antes de salvar. Buscar de novo não duplica.
- Ações, FIIs e ETFs entram com as compras e vendas do histórico do banco. Para cotas sem compra no histórico, o app pede o preço médio da posição inteira e calcula o das cotas que faltam. Taxas de compra e venda são sempre ignoradas.
- Renda fixa entra com valor aplicado e valor líquido de hoje. Fundos, previdência e COE ficam na classe **Outros**.
- Depois da primeira importação, o valor dos títulos se atualiza junto com os gastos. Compras, vendas e títulos novos esperam a sua conferência.
- Título resgatado não some sozinho: ele aparece na lista do que não veio do banco.

**Importar da B3** aceita os arquivos `.xlsx` de Negociação, Movimentação e Posição da [Área do Investidor](https://www.investidor.b3.com.br). Eles são lidos só no navegador. Desdobramentos, bonificações e grupamentos são avisados, mas precisam de ajuste manual.
