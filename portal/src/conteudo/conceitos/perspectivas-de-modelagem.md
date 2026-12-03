---
resumo: >-
  Um mesmo dado pode ser descrito em três níveis: o conceitual (o que o negócio entende), o lógico
  (entidades, atributos e relacionamentos) e o físico (tabelas, tipos, índices e onde ficam).
exemplos:
  - tipo: pagina
    ref: "estrutura/modelagem/"
    nota: os três níveis do modelo transacional, com um diagrama por nível
  - tipo: pagina
    ref: "estrutura/"
    nota: a página que separa essas perspectivas
  - tipo: arquivo
    ref: docs/glossario_de_negocio/receita_liquida.md
    nota: perspectiva conceitual
  - tipo: relacao
    ref: analytics.fact_sales_order_item
    nota: perspectiva física, com materialização e tipos
fontes: []
revisado_em: "2026-12-03"
---

## Qual problema resolve

Misturar os níveis gera mal-entendido: discutir "receita" como se fosse uma coluna, ou mudar uma
tabela achando que se mudou um conceito. Separar os níveis deixa claro o que muda em cada decisão.

## Como funciona

- **Conceitual:** os conceitos e as perguntas do negócio, no glossário de negócio.
- **Lógico:** as [entidades e relacionamentos](../entidade-e-relacionamento/), as [chaves](../chave/) e
  os [grãos](../grao/).
- **Físico:** as relações do banco, com [materialização](../materializacao/), tipos e
  [camada](../camada/).

## Como aparece neste projeto

A página [Modelagem: conceitual, lógica e física](../../estrutura/modelagem/) desenha os três níveis do
modelo transacional, domínio por domínio: os conceitos e as ligações entre eles, as entidades com
atributos e chaves, e as tabelas do PostgreSQL com tipos exatos. A página de estrutura e ambientes
organiza as demais perspectivas, e cada relação do catálogo mostra o que é declarado no nível físico.
