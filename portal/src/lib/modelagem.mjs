// Modelagem em três níveis (PLANO §3; docs/layout.md, rodada 12): conceitual, lógico e físico do
// modelo transacional da origem (schema `oltp`, 40 tabelas em 9 domínios).
//
// De onde vem cada coisa:
//   - tabelas, colunas, tipos, obrigatoriedade, PK/FK/UK e classificação: Dicionário de Dados §2 da
//     origem, trecho gerado dos modelos SQLAlchemy (`src/mvp_ed1/models/export.py` de lá);
//   - a tabela referenciada por cada chave estrangeira e se ela é obrigatória: Modelo de Dados §2.11,
//     trecho gerado dos mesmos modelos (`||--o{` obrigatória, `||..o{` opcional);
//   - o agrupamento das tabelas em conceitos e os verbos das ligações: camada editorial do portal
//     (src/conteudo/modelo_conceitual.yml), conferida aqui contra as duas fontes acima.
// Nada é deduzido do nome das colunas: a ligação só existe se a origem a declara.
// Funções puras, usadas no build e nos testes.

const INICIO = "<!-- gerado a partir dos modelos; não editar à mão -->";
const FIM = "<!-- fim do trecho gerado -->";

/** Trechos gerados de um documento da origem, na ordem em que aparecem. */
export function trechosGerados(texto) {
  const trechos = [];
  let i = texto.indexOf(INICIO);
  while (i !== -1) {
    const j = texto.indexOf(FIM, i);
    if (j === -1) break;
    trechos.push(texto.slice(i + INICIO.length, j));
    i = texto.indexOf(INICIO, j);
  }
  return trechos;
}

const celula = (s) => s.trim().replace(/^`|`$/g, "");

/**
 * Lê as tabelas do Dicionário de Dados §2 (trecho gerado que tem "### Domínio").
 * @returns {{dominios: string[], tabelas: Map<string, {nome, dominio, descricao, colunas}>, declarado: {tabelas: number|null, campos: number|null}}}
 */
export function lerDicionario(texto) {
  const trecho = trechosGerados(texto).find((t) => /^### Domínio `/m.test(t));
  if (trecho == null) throw new Error("dicionário: trecho gerado com os domínios não encontrado");
  const declarado = {
    tabelas: Number(trecho.match(/^\| Tabelas no schema `oltp` \| (\d+) \|/m)?.[1] ?? NaN) || null,
    campos: Number(trecho.match(/^\| Campos classificados \| (\d+) \|/m)?.[1] ?? NaN) || null,
  };
  const dominios = [];
  const tabelas = new Map();
  let dominio = null;
  let tabela = null;
  for (const linha of trecho.split("\n")) {
    let m;
    if ((m = linha.match(/^### Domínio `([^`]+)`/))) {
      dominio = m[1];
      dominios.push(dominio);
      tabela = null;
    } else if ((m = linha.match(/^#### `([^`]+)`/))) {
      if (dominio == null) throw new Error(`dicionário: tabela ${m[1]} fora de domínio`);
      tabela = { nome: m[1], dominio, descricao: null, colunas: [] };
      tabelas.set(tabela.nome, tabela);
    } else if (tabela && (m = linha.match(/^\| `([^`]+)` \| `([^`]+)` \| (sim|não) \| ([^|]+) \| `([^`]+)` \| (.*) \|\s*$/))) {
      const chaves = m[4].trim() === "—" ? [] : m[4].trim().split(/\s+/);
      tabela.colunas.push({ nome: m[1], tipo: m[2], obrigatoria: m[3] === "sim", chaves, classificacao: m[5], descricao: m[6].trim() });
    } else if (tabela && tabela.descricao == null && linha.trim() && !linha.startsWith("|")) {
      tabela.descricao = linha.trim();
    }
  }
  return { dominios, tabelas, declarado };
}

/** Lê as chaves estrangeiras dos diagramas do Modelo de Dados §2.11 (trecho gerado com erDiagram). */
export function lerLigacoes(texto) {
  const trecho = trechosGerados(texto).find((t) => t.includes("erDiagram"));
  if (trecho == null) throw new Error("modelo de dados: trecho gerado com os diagramas não encontrado");
  const ligacoes = [];
  for (const m of trecho.matchAll(/^\s+(\w+) \|\|(--|\.\.)o\{ (\w+) : "(\w+)"\s*$/gm)) {
    ligacoes.push({ pai: m[1], filha: m[3], coluna: m[4], obrigatoria: m[2] === "--" });
  }
  return ligacoes;
}

/**
 * Títulos dos domínios no Modelo de Dados §2 ("### 2.4 Vendas — 6 tabelas"). O gerador da origem
 * numera os domínios na mesma ordem do dicionário; a contagem de tabelas de cada título é conferida.
 * @returns {{titulos: Map<string, string>, erros: string[]}}
 */
export function lerTitulosDosDominios(texto, dicionario) {
  const erros = [];
  const titulos = new Map();
  const achados = [...texto.matchAll(/^### 2\.(\d+) (.+?) — (\d+) tabelas\s*$/gm)];
  dicionario.dominios.forEach((dominio, i) => {
    const m = achados.find((a) => Number(a[1]) === i + 1);
    const n = [...dicionario.tabelas.values()].filter((t) => t.dominio === dominio).length;
    if (!m) erros.push(`modelo de dados: sem o título 2.${i + 1} do domínio ${dominio}`);
    else if (Number(m[3]) !== n) erros.push(`modelo de dados: 2.${i + 1} declara ${m[3]} tabelas, o dicionário lista ${n} em ${dominio}`);
    else titulos.set(dominio, m[2]);
  });
  return { titulos, erros };
}

/**
 * Junta as duas leituras e confere uma contra a outra: toda coluna marcada FK tem exatamente uma
 * ligação, toda ligação sai de uma coluna FK, a obrigatoriedade bate e as tabelas existem.
 */
export function modeloTransacional(dicionario, ligacoes) {
  const erros = [];
  const { tabelas } = dicionario;
  const chave = (t, c) => `${t}.${c}`;
  const porColuna = new Map();
  for (const l of ligacoes) {
    if (!tabelas.has(l.pai)) erros.push(`ligação para tabela desconhecida: ${l.pai}`);
    if (!tabelas.has(l.filha)) erros.push(`ligação de tabela desconhecida: ${l.filha}`);
    if (porColuna.has(chave(l.filha, l.coluna))) erros.push(`ligação repetida: ${chave(l.filha, l.coluna)}`);
    porColuna.set(chave(l.filha, l.coluna), l);
  }
  for (const t of tabelas.values()) {
    if (!t.colunas.some((c) => c.chaves.includes("PK"))) erros.push(`${t.nome}: sem chave primária`);
    for (const c of t.colunas) {
      const l = porColuna.get(chave(t.nome, c.nome));
      if (c.chaves.includes("FK") && !l) erros.push(`${t.nome}.${c.nome}: FK sem ligação no diagrama`);
      if (!c.chaves.includes("FK") && l) erros.push(`${t.nome}.${c.nome}: ligação sem FK no dicionário`);
      if (l && l.obrigatoria !== c.obrigatoria) erros.push(`${t.nome}.${c.nome}: obrigatoriedade diverge entre os documentos`);
    }
  }
  const { declarado } = dicionario;
  const campos = [...tabelas.values()].reduce((n, t) => n + t.colunas.length, 0);
  if (declarado.tabelas != null && declarado.tabelas !== tabelas.size) erros.push(`o dicionário declara ${declarado.tabelas} tabelas e lista ${tabelas.size}`);
  if (declarado.campos != null && declarado.campos !== campos) erros.push(`o dicionário declara ${declarado.campos} campos e lista ${campos}`);
  return { dominios: dicionario.dominios, tabelas, ligacoes, erros };
}

// ---------------------------------------------------------------------------------------------
// Nível conceitual

/**
 * Monta o modelo conceitual: confere o agrupamento declarado e deriva as ligações entre conceitos
 * das chaves estrangeiras entre tabelas de conceitos diferentes (ou do mesmo conceito, na
 * autorreferência da tabela principal).
 *
 * Cardinalidade (a origem não a declara além da FK e da obrigatoriedade):
 *   - se a FK sai da tabela principal do conceito, cada ocorrência dele aponta para uma do outro:
 *     "exatamente um" com FK obrigatória, "zero ou um" com FK opcional; do outro lado, "zero ou mais";
 *   - se só sai de tabelas dependentes (itens), a ocorrência se liga a várias do outro pelos itens:
 *     "zero ou mais" dos dois lados (muitos para muitos). O mínimo não é declarado.
 */
export function modeloConceitual(conceitos, transacional) {
  const erros = [];
  const { tabelas, ligacoes } = transacional;
  const conceitoDaTabela = new Map();
  const porId = new Map(conceitos.map((c) => [c.id, c]));
  for (const c of conceitos) {
    if (!c.tabelas.length) erros.push(`${c.id}: sem tabela`);
    for (const t of c.tabelas) {
      const tabela = tabelas.get(t);
      if (!tabela) { erros.push(`${c.id}: tabela desconhecida ${t}`); continue; }
      if (conceitoDaTabela.has(t)) erros.push(`${t}: em ${conceitoDaTabela.get(t)} e em ${c.id}`);
      conceitoDaTabela.set(t, c.id);
      if (tabela.dominio !== c.dominio) erros.push(`${c.id}: ${t} é do domínio ${tabela.dominio}, não ${c.dominio}`);
    }
  }
  for (const t of tabelas.keys()) if (!conceitoDaTabela.has(t)) erros.push(`${t}: fora de qualquer conceito`);

  // Dependência: as tabelas não principais alcançam a principal por FK obrigatória dentro do conceito.
  for (const c of conceitos) {
    const [principal, ...demais] = c.tabelas;
    const alcancadas = new Set([principal]);
    let mudou = true;
    while (mudou) {
      mudou = false;
      for (const l of ligacoes) {
        if (l.obrigatoria && c.tabelas.includes(l.filha) && alcancadas.has(l.pai) && !alcancadas.has(l.filha)) {
          alcancadas.add(l.filha);
          mudou = true;
        }
      }
    }
    for (const t of demais) if (!alcancadas.has(t)) erros.push(`${c.id}: ${t} não depende de ${principal} por chave obrigatória`);
  }

  // Ligações entre conceitos, uma por par (pai, filho).
  const pares = new Map();
  for (const l of ligacoes) {
    const pai = conceitoDaTabela.get(l.pai), filho = conceitoDaTabela.get(l.filha);
    if (pai == null || filho == null) continue;
    const principalDoFilho = porId.get(filho).tabelas[0];
    const autorreferencia = pai === filho && l.pai === l.filha;
    if (pai === filho && !autorreferencia) continue; // ligação interna do conceito (itens, histórico)
    const k = `${pai}→${filho}`;
    if (!pares.has(k)) pares.set(k, { pai, filho, ligacoes: [] });
    pares.get(k).ligacoes.push({ ...l, pelaPrincipal: l.filha === principalDoFilho });
  }
  const relacoes = [];
  for (const p of pares.values()) {
    const principais = p.ligacoes.filter((l) => l.pelaPrincipal);
    if (principais.length > 1) erros.push(`${p.filho} aponta para ${p.pai} por mais de uma chave da tabela principal: a cardinalidade fica ambígua`);
    const l = principais[0];
    const ladoPai = l == null ? "zero-ou-mais" : l.obrigatoria ? "um" : "zero-ou-um";
    const verbo = porId.get(p.filho).verbos?.[p.pai];
    if (verbo == null) erros.push(`${p.filho}: falta o verbo da ligação com ${p.pai}`);
    relacoes.push({ ...p, verbo: verbo ?? null, ladoPai, ladoFilho: "zero-ou-mais", muitosParaMuitos: l == null });
  }
  for (const c of conceitos) {
    for (const pai of Object.keys(c.verbos ?? {})) {
      if (!pares.has(`${pai}→${c.id}`)) erros.push(`${c.id}: verbo para ${pai}, mas nenhuma chave liga os dois`);
    }
  }
  relacoes.sort((a, b) => a.pai.localeCompare(b.pai) || a.filho.localeCompare(b.filho));
  return { conceitos, porId, conceitoDaTabela, relacoes, erros };
}

export const CARDINALIDADE = { "um": "exatamente um", "zero-ou-um": "zero ou um", "zero-ou-mais": "zero ou mais" };
const MARCA_ESQUERDA = { "um": "||", "zero-ou-um": "|o", "zero-ou-mais": "}o" };
const MARCA_DIREITA = { "um": "||", "zero-ou-um": "o|", "zero-ou-mais": "o{" };

const textoSeguro = (s) => String(s).replace(/["\r\n;#{}<>]/g, " ").trim();
const idSeguro = (s) => String(s).replace(/[^A-Za-z0-9_.]/g, "_");

/** Conceitos do recorte de um domínio: os dele e os ligados a eles. `null` = modelo inteiro. */
export function recorteConceitual(modelo, dominio) {
  if (dominio == null) return { dentro: modelo.conceitos.map((c) => c.id), vizinhos: [] };
  const dentro = modelo.conceitos.filter((c) => c.dominio === dominio).map((c) => c.id);
  const d = new Set(dentro);
  const vizinhos = new Set();
  for (const r of modelo.relacoes) {
    if (d.has(r.pai) && !d.has(r.filho)) vizinhos.add(r.filho);
    if (d.has(r.filho) && !d.has(r.pai)) vizinhos.add(r.pai);
  }
  return { dentro, vizinhos: modelo.conceitos.map((c) => c.id).filter((id) => vizinhos.has(id)) };
}

/** Definição Mermaid (erDiagram) do nível conceitual: só os nomes e as ligações, sem atributos. */
export function definicaoConceitual(modelo, dominio = null, titulos = new Map()) {
  const { dentro, vizinhos } = recorteConceitual(modelo, dominio);
  const ids = [...dentro, ...vizinhos];
  const no = new Set(ids);
  const apelido = new Map(ids.map((id, i) => [id, `c${i}`]));
  const linhas = [
    "erDiagram",
    `  accTitle: Modelo conceitual${dominio ? ` do domínio ${textoSeguro(titulos.get(dominio) ?? dominio)}` : ""}`,
    "  accDescr: Conceitos de negócio e as ligações entre eles, derivadas das chaves estrangeiras do schema oltp",
  ];
  for (const id of ids) {
    const c = modelo.porId.get(id);
    const rotulo = vizinhos.includes(id) ? `${c.nome} (${titulos.get(c.dominio) ?? c.dominio})` : c.nome;
    linhas.push(`  ${apelido.get(id)}["${textoSeguro(rotulo)}"] {`, "  }");
  }
  const d = new Set(dentro);
  for (const r of modelo.relacoes) {
    if (!no.has(r.pai) || !no.has(r.filho)) continue;
    if (dominio != null && !d.has(r.pai) && !d.has(r.filho)) continue; // entre dois vizinhos
    linhas.push(`  ${apelido.get(r.pai)} ${MARCA_ESQUERDA[r.ladoPai]}--${MARCA_DIREITA[r.ladoFilho]} ${apelido.get(r.filho)} : "${textoSeguro(r.verbo ?? "")}"`);
  }
  if (vizinhos.length) {
    linhas.push("  classDef vizinho stroke-dasharray:5 4");
    linhas.push(`  class ${vizinhos.map((id) => apelido.get(id)).join(",")} vizinho`);
  }
  return linhas.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Níveis lógico e físico

/**
 * Colunas de controle do registro: existem para a carga e a auditoria, não para o negócio
 * (ADR-0015 da origem: cursor da carga incremental e exclusão lógica). O nível lógico as omite; o
 * físico as mostra. Convenção do portal, declarada aqui e na página.
 */
export const COLUNAS_DE_CONTROLE = ["created_at", "updated_at", "deleted_at"];

/** Tipo lógico (independente do banco) de um tipo do PostgreSQL. Tipo desconhecido interrompe o build. */
export const TIPOS_LOGICOS = {
  bigint: "inteiro", integer: "inteiro", smallint: "inteiro",
  numeric: "decimal",
  varchar: "texto", text: "texto",
  boolean: "booleano",
  date: "data",
  timestampwithtimezone: "data_e_hora",
  uuid: "identificador",
  jsonb: "documento",
};

export function tipoLogico(tipoFisico) {
  const base = String(tipoFisico).replace(/\(.*$/, "");
  const t = TIPOS_LOGICOS[base];
  if (t == null) throw new Error(`tipo físico sem tipo lógico correspondente: ${tipoFisico}`);
  return t;
}

/** Tipo físico como token aceito pelo erDiagram (sem parênteses nem vírgulas), como faz a origem. */
const tipoMermaid = (t) => String(t).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

/** Tabelas do recorte: as do domínio e as de outros domínios que elas referenciam. */
export function recorteDeTabelas(transacional, dominio) {
  const dentro = [...transacional.tabelas.values()].filter((t) => t.dominio === dominio).map((t) => t.nome);
  const d = new Set(dentro);
  const externas = [...new Set(transacional.ligacoes.filter((l) => d.has(l.filha) && !d.has(l.pai)).map((l) => l.pai))].sort();
  return { dentro, externas };
}

const marcasMermaid = (chaves) => chaves.join(", ");

/**
 * Definição Mermaid do nível lógico (`nivel = "logico"`) ou físico (`"fisico"`) de um domínio.
 * Lógico: atributos de negócio com tipo lógico, chaves e "opcional"; sem colunas de controle.
 * Físico: todas as colunas, com o tipo do PostgreSQL e NOT NULL, e o nome qualificado pelo schema.
 * As tabelas referenciadas de outros domínios aparecem só com a chave primária e borda tracejada.
 */
export function definicaoTabelas(transacional, dominio, nivel, titulos = new Map()) {
  const { dentro, externas } = recorteDeTabelas(transacional, dominio);
  const ids = [...dentro, ...externas];
  const apelido = new Map(ids.map((id, i) => [id, `t${i}`]));
  const fisico = nivel === "fisico";
  const linhas = [
    "erDiagram",
    `  accTitle: Modelo ${fisico ? "físico" : "lógico"} do domínio ${textoSeguro(titulos.get(dominio) ?? dominio)}`,
    `  accDescr: ${fisico ? "Tabelas do schema oltp com os tipos do PostgreSQL" : "Entidades com atributos de negócio, tipos lógicos e chaves"}`,
  ];
  for (const nome of ids) {
    const t = transacional.tabelas.get(nome);
    const externa = externas.includes(nome);
    const rotulo = `${fisico ? "oltp." : ""}${nome}${externa ? ` (${titulos.get(t.dominio) ?? t.dominio})` : ""}`;
    linhas.push(`  ${apelido.get(nome)}["${textoSeguro(rotulo)}"] {`);
    const colunas = t.colunas.filter((c) => (externa ? c.chaves.includes("PK") : fisico || !COLUNAS_DE_CONTROLE.includes(c.nome)));
    for (const c of colunas) {
      const tipo = fisico ? tipoMermaid(c.tipo) : tipoLogico(c.tipo);
      const marcas = marcasMermaid(c.chaves);
      const nota = fisico ? (c.obrigatoria ? "NOT NULL" : "") : c.obrigatoria ? "" : "opcional";
      linhas.push(`    ${tipo} ${idSeguro(c.nome)}${marcas ? ` ${marcas}` : ""}${nota ? ` "${nota}"` : ""}`);
    }
    linhas.push("  }");
  }
  const d = new Set(dentro);
  for (const l of transacional.ligacoes) {
    if (!d.has(l.filha)) continue;
    linhas.push(`  ${apelido.get(l.pai)} ${l.obrigatoria ? "||" : "|o"}--o{ ${apelido.get(l.filha)} : "${idSeguro(l.coluna)}"`);
  }
  if (externas.length) {
    linhas.push("  classDef externa stroke-dasharray:5 4");
    linhas.push(`  class ${externas.map((n) => apelido.get(n)).join(",")} externa`);
  }
  return linhas.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Do transacional ao dimensional

/**
 * Relações de `analytics` que recebem colunas das tabelas de um conceito, pela linhagem por coluna
 * do pacote: conta as colunas cuja origem declarada (`origins`) é `raw.<tabela>.<coluna>`. Só `raw`,
 * para não contar duas vezes a mesma coluna vinda também de `raw_legacy`.
 */
export function relacoesDimensionais(pacote, tabelas) {
  const alvo = new Set(tabelas);
  const resultado = [];
  for (const [id, l] of Object.entries(pacote.lineage?.relations ?? {})) {
    if (pacote.relations[id]?.schema !== "analytics") continue;
    let colunas = 0;
    for (const c of Object.values(l.columns ?? {})) {
      const [schema, tabela] = (c.origins ?? []).map((o) => o.column.split(".")).find(([s, t]) => s === "raw" && alvo.has(t)) ?? [];
      if (schema) colunas += 1;
    }
    if (colunas) resultado.push({ id, colunas });
  }
  return resultado.sort((a, b) => b.colunas - a.colunas || a.id.localeCompare(b.id));
}
