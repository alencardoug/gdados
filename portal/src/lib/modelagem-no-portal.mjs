// Modelo transacional em três níveis, carregado uma vez no build (rodada 12): a página de modelagem,
// as páginas de relação e a busca usam a mesma leitura. As regras ficam em modelagem.mjs.
import { getCollection } from "astro:content";
import { lerArquivo, pacote, rota } from "./portal.mjs";
import { lerDicionario, lerLigacoes, lerTitulosDosDominios, modeloTransacional, modeloConceitual, relacoesDimensionais } from "./modelagem.mjs";

export const DICIONARIO = "docs/dicionario_de_dados.md";
export const MODELO = "docs/modelo_de_dados.md";

const textoDoModelo = lerArquivo(MODELO);
const dicionario = lerDicionario(lerArquivo(DICIONARIO));
export const transacional = modeloTransacional(dicionario, lerLigacoes(textoDoModelo));
const lidos = lerTitulosDosDominios(textoDoModelo, dicionario);
export const titulos = lidos.titulos;
export const conceitos = (await getCollection("modeloConceitual")).map((c) => ({ id: c.id, ...c.data }));
export const modelo = modeloConceitual(conceitos, transacional);
const erros = [...transacional.erros, ...lidos.erros, ...modelo.erros];
if (erros.length) throw new Error(`modelagem inválida:\n  ${erros.join("\n  ")}`);

export const tituloDoDominio = (d) => titulos.get(d) ?? d;

/** Endereço da página de modelagem num domínio, opcionalmente numa âncora. */
export const rotaDaModelagem = (dominio = null, ancora = "conceitual") =>
  rota(`estrutura/modelagem/${dominio ? `?dominio=${encodeURIComponent(dominio)}` : ""}${ancora ? `#${ancora}` : ""}`);

/** Conceito de uma tabela de `oltp`, ou null. */
export const conceitoDaTabela = (tabela) => {
  const id = modelo.conceitoDaTabela.get(tabela);
  return id == null ? null : modelo.porId.get(id);
};

/** Conceito de uma relação `raw.<t>` ou `raw_legacy.<t>` cuja tabela é de `oltp`, ou null. */
export function conceitoDaCopia(id) {
  const [schema, tabela] = id.split(".");
  if (schema !== "raw" && schema !== "raw_legacy") return null;
  const c = conceitoDaTabela(tabela);
  return c ? { conceito: c, tabela } : null;
}

// Inverso da ponte ao dimensional: para cada relação de analytics, os conceitos que lhe dão colunas.
const conceitosPorRelacao = new Map();
for (const c of conceitos) {
  for (const { id, colunas } of relacoesDimensionais(pacote, c.tabelas)) {
    if (!conceitosPorRelacao.has(id)) conceitosPorRelacao.set(id, []);
    conceitosPorRelacao.get(id).push({ conceito: c, colunas });
  }
}
for (const xs of conceitosPorRelacao.values()) xs.sort((a, b) => b.colunas - a.colunas || a.conceito.nome.localeCompare(b.conceito.nome));
export const conceitosDaRelacao = (id) => conceitosPorRelacao.get(id) ?? [];
