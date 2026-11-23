import { readFileSync } from "node:fs";

/**
 * Lê um arquivo de exportação do Supabase (`INSERT INTO public.x (cols) VALUES (...), (...);`)
 * e devolve as linhas como objetos. Entende strings com '' escapado, null,
 * true/false e números; valores numéricos entre aspas continuam texto.
 */
export function parseInsertFile(path) {
  return parseInsert(readFileSync(path, "utf8"));
}

export function parseInsert(sql) {
  const header = sql.match(/INSERT INTO\s+([\w."]+)\s*\(([^)]*)\)\s*VALUES\s*/i);
  if (!header) throw new Error("Arquivo não parece um INSERT INTO ... VALUES");
  const table = header[1].replace(/"/g, "").replace(/^public\./, "");
  const columns = header[2].split(",").map((c) => c.trim().replace(/"/g, ""));

  const rows = [];
  let i = header.index + header[0].length;
  while (i < sql.length) {
    while (i < sql.length && /[\s,;]/.test(sql[i])) i++;
    if (i >= sql.length) break;
    if (sql[i] !== "(") throw new Error(`Esperava "(" na posição ${i}`);
    i++;

    const values = [];
    for (;;) {
      while (/\s/.test(sql[i])) i++;
      if (sql[i] === "'") {
        let value = "";
        i++;
        for (;;) {
          if (i >= sql.length) throw new Error("String sem fechamento");
          if (sql[i] === "'") {
            if (sql[i + 1] === "'") {
              value += "'";
              i += 2;
              continue;
            }
            i++;
            break;
          }
          value += sql[i++];
        }
        values.push(value);
      } else {
        let token = "";
        while (i < sql.length && !/[,)]/.test(sql[i])) token += sql[i++];
        token = token.trim();
        if (/^null$/i.test(token)) values.push(null);
        else if (/^true$/i.test(token)) values.push(true);
        else if (/^false$/i.test(token)) values.push(false);
        else if (/^-?\d+(\.\d+)?$/.test(token)) values.push(Number(token));
        else throw new Error(`Valor não reconhecido: ${token}`);
      }
      while (/\s/.test(sql[i])) i++;
      if (sql[i] === ",") {
        i++;
        continue;
      }
      if (sql[i] === ")") {
        i++;
        break;
      }
      throw new Error(`Esperava "," ou ")" na posição ${i}`);
    }

    if (values.length !== columns.length) {
      throw new Error(`Linha ${rows.length + 1} tem ${values.length} valores para ${columns.length} colunas`);
    }
    rows.push(Object.fromEntries(columns.map((c, idx) => [c, values[idx]])));
  }

  return { table, columns, rows };
}
