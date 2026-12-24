/**
 * Nome para mostrar na tela. O nome salvo continua o do banco, porque é ele que
 * reconhece o título na próxima atualização.
 */
export function getBondName({ category, maturityDate, name }) {
  const year = Number(maturityDate?.slice(0, 4));
  if (category === "Tesouro Direto" && year) {
    if (/^ntn-?b\s*1\b/i.test(name)) {
      // O nome comercial usa o ano em que a renda começa: 20 anos de parcelas no Renda+ e 5 no Educa+.
      return year >= 2049 ? `Tesouro Renda+ ${year - 19}` : `Tesouro Educa+ ${year - 4}`;
    }
    if (/^ntn-?b\s*princ/i.test(name)) return `Tesouro IPCA+ ${year}`;
    if (/^ntn-?b\b/i.test(name)) return `Tesouro IPCA+ com juros ${year}`;
    if (/^ltn\b/i.test(name)) return `Tesouro Prefixado ${year}`;
    if (/^ntn-?f\b/i.test(name)) return `Tesouro Prefixado com juros ${year}`;
    if (/^lft\b/i.test(name)) return `Tesouro Selic ${year}`;
    return name;
  }
  const match = /^(CDB|RDB|LCI|LCA|LC) - (.+)$/.exec(name);
  if (!match) return name;
  const issuer = match[2]
    .replace(/\s*-?\s*(?:SOCIEDADE DE )?CR[EÉ]DITO,.*$/i, "")
    .replace(/\s+S\.?\/?A\.?$/i, "")
    .trim();
  return `${match[1]} ${issuer || match[2]}`;
}
