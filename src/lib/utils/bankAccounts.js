const RANK_NAMES = [
  "Primary",
  "Secondary",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Tenth",
];

export function bankRankLabel(rank) {
  return RANK_NAMES[rank - 1] || `Account ${rank}`;
}

export function bankRank(label) {
  const value = String(label || "").trim().toLowerCase();
  if (!value) return 0;
  const named = RANK_NAMES.findIndex((name) => name.toLowerCase() === value);
  if (named >= 0) return named + 1;
  const numbered = value.match(/^account\s+(\d+)$/);
  return numbered ? Number(numbered[1]) : 0;
}

export function bankLabelOptions(accounts, currentLabel) {
  const count = Math.max(accounts?.length || 1, bankRank(currentLabel), 2);
  const options = Array.from({ length: count }, (_, i) => bankRankLabel(i + 1));
  const current = String(currentLabel || "").trim();
  if (current && !bankRank(current) && !options.includes(current)) options.push(current);
  return options;
}

export function nextBankLabel(accounts) {
  const used = new Set((accounts || []).map((account) => bankRank(account?.label)).filter(Boolean));
  let rank = 1;
  while (used.has(rank)) rank += 1;
  return bankRankLabel(rank);
}

export function sortBankAccounts(accounts) {
  return [...(accounts || [])]
    .map((account, index) => ({ account, index, rank: bankRank(account?.label) }))
    .sort((a, b) => {
      if (a.rank && b.rank) return a.rank - b.rank || a.index - b.index;
      if (a.rank) return -1;
      if (b.rank) return 1;
      return a.index - b.index;
    })
    .map(({ account }) => account);
}

export function emptyBankAccount(label = "Primary") {
  return {
    label,
    bankName: "",
    accountHolderName: "",
    accountNumber: "",
    ifscCode: "",
    swiftCode: "",
    branchAddress: "",
  };
}

/** Give blank labels the next free rank. Existing typed labels stay as they are. */
export function prepareBankAccounts(accounts) {
  const list = (accounts || []).map((account) => ({ ...account }));
  const used = new Set();
  for (const account of list) {
    const rank = bankRank(account.label);
    if (rank && !used.has(rank)) {
      account.label = bankRankLabel(rank);
      used.add(rank);
    } else if (rank) {
      account.label = "";
    }
  }
  for (const account of list) {
    if (bankRank(account.label) || String(account.label || "").trim()) continue;
    let next = 1;
    while (used.has(next)) next += 1;
    account.label = bankRankLabel(next);
    used.add(next);
  }
  return list;
}

/** Keep one account on each rank. The account that lost the rank takes the previous label. */
export function changeBankLabel(accounts, index, label) {
  const next = accounts.map((account) => ({ ...account }));
  const previous = next[index]?.label || "";
  const rank = bankRank(label);
  if (rank) {
    const other = next.findIndex((account, i) => i !== index && bankRank(account.label) === rank);
    if (other >= 0) next[other].label = previous || nextBankLabel(next.filter((_, i) => i !== other));
  }
  next[index].label = rank ? bankRankLabel(rank) : label;
  return next;
}
