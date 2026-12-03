// Confere a página de modelagem (rodada 12) contra os documentos copiados da origem e o pacote, sem
// o código do portal: cada coluna do Dicionário de Dados §2 aparece uma vez com o tipo e a
// obrigatoriedade, cada chave estrangeira do Modelo de Dados §2.11 aponta para a tabela certa e a
// cópia em raw/raw_legacy aparece só quando o pacote declara a relação.

const textoDe = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();

function linhasDaSecao(page, inicio, fim) {
  const i = page.indexOf(inicio);
  const j = fim ? page.indexOf(fim, i) : page.length;
  if (i === -1) return [];
  return [...page.slice(i, j).matchAll(/<tr data-dominios="([^"]+)">([\s\S]*?)<\/tr>/g)].map((m) => ({
    dominios: m[1].split(" "),
    celulas: [...m[2].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => c[1]),
  }));
}

export function checkModeling(page, dictionaryText, modelText, pkg) {
  const errors = [];
  // Dicionário: o próprio formato da tabela gerada pela origem.
  const expected = new Map();
  let table = null, domain = null;
  for (const line of dictionaryText.split("\n")) {
    let m;
    if ((m = line.match(/^### Domínio `([^`]+)`/))) domain = m[1];
    else if ((m = line.match(/^#### `([^`]+)`/))) table = m[1];
    else if (table && (m = line.match(/^\| `([^`]+)` \| `([^`]+)` \| (sim|não) \|/))) expected.set(`${table}.${m[1]}`, { domain, type: m[2], required: m[3] });
  }
  const fks = new Map();
  for (const m of modelText.matchAll(/^\s+(\w+) \|\|(?:--|\.\.)o\{ (\w+) : "(\w+)"\s*$/gm)) fks.set(`${m[2]}.${m[3]}`, m[1]);

  const columnRows = linhasDaSecao(page, '<h2 id="colunas"', '<h2 id="dimensional"');
  const seen = new Set();
  for (const { dominios, celulas } of columnRows) {
    const [t, c, , physical, required, , target] = celulas.map(textoDe);
    const key = `${t}.${c}`;
    const e = expected.get(key);
    if (!e) { errors.push(`coluna fora do dicionário: ${key}`); continue; }
    if (seen.has(key)) errors.push(`coluna repetida: ${key}`);
    seen.add(key);
    if (e.type !== physical || e.required !== required || dominios[0] !== e.domain) errors.push(`coluna divergente: ${key}`);
    const fk = fks.get(key) ?? "—";
    if (fk !== target) errors.push(`referência divergente: ${key} → ${target} (esperado ${fk})`);
  }
  for (const key of expected.keys()) if (!seen.has(key)) errors.push(`coluna ausente: ${key}`);

  const placeRows = linhasDaSecao(page, "<h3>Onde cada tabela existe</h3>", '<h2 id="colunas"');
  const tables = new Set([...expected.keys()].map((k) => k.split(".")[0]));
  for (const { celulas } of placeRows) {
    const t = textoDe(celulas[0]);
    tables.delete(t);
    for (const [i, schema] of [[3, "raw"], [4, "raw_legacy"]]) {
      const declared = Boolean(pkg.relations[`${schema}.${t}`]);
      const linked = celulas[i].includes(`/governanca/relacao/${schema}.${t}/`);
      if (declared !== linked) errors.push(`${schema}.${t}: ${declared ? "declarada sem link" : "link sem relação no pacote"}`);
    }
  }
  for (const t of tables) errors.push(`tabela sem linha em "onde existe": ${t}`);

  // Toda FK que liga conceitos diferentes aparece na tabela de ligações, uma vez.
  const cited = [...page.matchAll(/<span class="fk"><code>([\w.]+)<\/code> → <code>(\w+)<\/code>/g)].map((m) => [m[1], m[2]]);
  for (const [col, parent] of cited) if (fks.get(col) !== parent) errors.push(`ligação citada sem FK na origem: ${col} → ${parent}`);
  if (new Set(cited.map(([c]) => c)).size !== cited.length) errors.push("FK citada mais de uma vez nas ligações");

  return { errors, columns: seen.size, expected_columns: expected.size, foreign_keys: fks.size, cited_foreign_keys: cited.length };
}
