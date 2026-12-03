// Modelagem em três níveis: leitura dos trechos gerados da origem, regras do agrupamento conceitual,
// cardinalidade derivada e definições Mermaid. Inclui a conferência contra os documentos copiados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  lerDicionario, lerLigacoes, lerTitulosDosDominios, modeloTransacional, modeloConceitual, definicaoConceitual,
  definicaoTabelas, recorteConceitual, relacoesDimensionais, tipoLogico,
} from "../src/lib/modelagem.mjs";
import { PASTA_DA_ORIGEM } from "../src/lib/origem.mjs";

const G = "<!-- gerado a partir dos modelos; não editar à mão -->";
const F = "<!-- fim do trecho gerado -->";
const linha = (c, tipo, obrig, chave = "—") => `| \`${c}\` | \`${tipo}\` | ${obrig} | ${chave} | \`internal\` | Descrição de ${c}. |`;
const DIC = `# Dicionário\n${G}\n
| Métrica | Valor |
|---|---:|
| Tabelas no schema \`oltp\` | 4 |
| Campos classificados | 12 |

### Domínio \`clientes\` — 1 tabelas

#### \`customers\`

Cadastro do cliente.

| Campo | Tipo | Obrigatório | Chave | Classificação | Descrição |
|---|---|:---:|:---:|---|---|
${linha("id", "bigint", "sim", "PK")}
${linha("name", "varchar(80)", "sim")}
${linha("created_at", "timestampwithtimezone", "sim")}

### Domínio \`vendas\` — 3 tabelas

#### \`orders\`

Pedido.

| Campo | Tipo | Obrigatório | Chave | Classificação | Descrição |
|---|---|:---:|:---:|---|---|
${linha("id", "bigint", "sim", "PK")}
${linha("customer_id", "bigint", "sim", "FK")}
${linha("total_amount", "numeric(14,2)", "sim")}

#### \`order_items\`

Item.

| Campo | Tipo | Obrigatório | Chave | Classificação | Descrição |
|---|---|:---:|:---:|---|---|
${linha("id", "bigint", "sim", "PK")}
${linha("order_id", "bigint", "sim", "FK")}
${linha("product_id", "bigint", "não", "FK")}

#### \`products\`

Produto.

| Campo | Tipo | Obrigatório | Chave | Classificação | Descrição |
|---|---|:---:|:---:|---|---|
${linha("id", "bigint", "sim", "PK")}
${linha("sku", "varchar(32)", "sim", "UK")}
${linha("deleted_at", "timestampwithtimezone", "não")}
${F}\n`;
const MOD = `### 2.1 Clientes — 1 tabelas\n\n### 2.2 Vendas e catálogo — 3 tabelas\n\n${G}\n\`\`\`mermaid
erDiagram
    customers ||--o{ orders : "customer_id"
    orders ||--o{ order_items : "order_id"
    products ||..o{ order_items : "product_id"
\`\`\`
${F}\n`;

const dic = lerDicionario(DIC);
const tr = modeloTransacional(dic, lerLigacoes(MOD));
const conceitos = [
  { id: "cliente", nome: "Cliente", dominio: "clientes", descricao: "", tabelas: ["customers"] },
  { id: "pedido", nome: "Pedido", dominio: "vendas", descricao: "", tabelas: ["orders", "order_items"], verbos: { cliente: "faz", produto: "é vendido em" } },
  { id: "produto", nome: "Produto", dominio: "vendas", descricao: "", tabelas: ["products"] },
];

test("lê o dicionário e as ligações e confere um contra o outro", () => {
  assert.deepEqual(dic.dominios, ["clientes", "vendas"]);
  assert.equal(tr.tabelas.get("orders").colunas[2].tipo, "numeric(14,2)");
  assert.deepEqual(tr.erros, []);
  assert.deepEqual(lerTitulosDosDominios(MOD, dic).titulos.get("vendas"), "Vendas e catálogo");
  const semLigacao = modeloTransacional(dic, lerLigacoes(MOD).slice(1));
  assert.match(semLigacao.erros.join(), /orders\.customer_id: FK sem ligação/);
  const obrigatoriedade = modeloTransacional(dic, lerLigacoes(MOD.replace("products ||..o{", "products ||--o{")));
  assert.match(obrigatoriedade.erros.join(), /obrigatoriedade diverge/);
});

test("cardinalidade: FK da tabela principal dá um ou zero-ou-um; só pelos itens, muitos para muitos", () => {
  const m = modeloConceitual(conceitos, tr);
  assert.deepEqual(m.erros, []);
  const porPar = new Map(m.relacoes.map((r) => [`${r.pai}→${r.filho}`, r]));
  assert.equal(porPar.get("cliente→pedido").ladoPai, "um");
  assert.equal(porPar.get("cliente→pedido").muitosParaMuitos, false);
  assert.equal(porPar.get("produto→pedido").ladoPai, "zero-ou-mais");
  assert.equal(porPar.get("produto→pedido").muitosParaMuitos, true);
  assert.equal(m.relacoes.length, 2); // orders → order_items é interna ao Pedido
});

test("o build recusa agrupamento incoerente, ligação sem verbo e verbo sem ligação", () => {
  const erros = (cs) => modeloConceitual(cs, tr).erros.join("\n");
  assert.match(erros(conceitos.map((c) => (c.id === "pedido" ? { ...c, verbos: { cliente: "faz" } } : c))), /falta o verbo da ligação com produto/);
  assert.match(erros(conceitos.map((c) => (c.id === "cliente" ? { ...c, verbos: { produto: "x" } } : c))), /verbo para produto, mas nenhuma chave/);
  assert.match(erros(conceitos.map((c) => (c.id === "produto" ? { ...c, dominio: "clientes" } : c))), /products é do domínio vendas/);
  assert.match(erros(conceitos.filter((c) => c.id !== "produto")), /products: fora de qualquer conceito/);
  // order_items depende de orders por FK obrigatória; products não depende de orders.
  assert.match(erros([conceitos[0], { ...conceitos[1], tabelas: ["orders", "order_items", "products"] }]), /products não depende de orders/);
});

test("definições Mermaid: conceitual sem atributos; lógico sem colunas de controle; físico com tipos e NOT NULL", () => {
  const m = modeloConceitual(conceitos, tr);
  const titulos = lerTitulosDosDominios(MOD, dic).titulos;
  const conc = definicaoConceitual(m, "clientes", titulos);
  assert.match(conc, /c0\["Cliente"\] \{\n {2}\}/);
  assert.match(conc, /c1\["Pedido \(Vendas e catálogo\)"\]/);
  assert.match(conc, /c0 \|\|--o\{ c1 : "faz"/);
  assert.match(conc, /class c1 vizinho/);
  assert.deepEqual(recorteConceitual(m, null).vizinhos, []);
  const logico = definicaoTabelas(tr, "vendas", "logico", titulos);
  assert.doesNotMatch(logico, /created_at|deleted_at/);
  assert.match(logico, /inteiro product_id FK "opcional"/);
  assert.match(logico, /t3\["customers \(Clientes\)"\] \{\n {4}inteiro id PK\n {2}\}/);
  const fisico = definicaoTabelas(tr, "vendas", "fisico", titulos);
  assert.match(fisico, /numeric_14_2 total_amount "NOT NULL"/);
  assert.match(fisico, /timestampwithtimezone deleted_at\n/);
  assert.match(fisico, /t2 \|o--o\{ t1 : "product_id"/);
  assert.throws(() => tipoLogico("money"), /sem tipo lógico/);
});

test("ponte ao dimensional conta só origens em raw das tabelas do conceito", () => {
  const pacote = {
    relations: { "analytics.fact_x": { schema: "analytics" }, "trusted.y": { schema: "trusted" } },
    lineage: { relations: {
      "analytics.fact_x": { columns: {
        a: { origins: [{ column: "raw.orders.id" }, { column: "raw_legacy.orders.id" }] },
        b: { origins: [{ column: "raw_legacy.orders.total_amount" }] },
        c: { origins: [{ column: "raw.customers.id" }] },
      } },
      "trusted.y": { columns: { a: { origins: [{ column: "raw.orders.id" }] } } },
    } },
  };
  assert.deepEqual(relacoesDimensionais(pacote, ["orders", "order_items"]), [{ id: "analytics.fact_x", colunas: 1 }]);
});

test("documentos copiados da origem: 40 tabelas, 56 chaves, 418 campos e modelo conceitual coerente", () => {
  const ler = (c) => readFileSync(join(PASTA_DA_ORIGEM, "arquivos", c), "utf8");
  const d = lerDicionario(ler("docs/dicionario_de_dados.md"));
  const t = modeloTransacional(d, lerLigacoes(ler("docs/modelo_de_dados.md")));
  assert.deepEqual(t.erros, []);
  assert.equal(t.tabelas.size, 40);
  assert.equal(t.ligacoes.length, 56);
  assert.equal([...t.tabelas.values()].reduce((n, x) => n + x.colunas.length, 0), 418);
  assert.deepEqual(lerTitulosDosDominios(ler("docs/modelo_de_dados.md"), d).erros, []);
  for (const x of t.tabelas.values()) for (const c of x.colunas) tipoLogico(c.tipo);
});
