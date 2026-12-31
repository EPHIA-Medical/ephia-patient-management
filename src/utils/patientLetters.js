// Initial letter of a name for the patient list: its groups ("B") and the jump bar.
// Follows the list's own order (localeCompare "de", base sensitivity): Ä sorts with A,
// accents are ignored, lower case counts like upper case. Anything that is not a letter,
// and a missing name, goes under "#".
export function nameInitial(name) {
  // toUpperCase() before taking the first character: "ß" becomes "SS"
  const first = String(name || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().charAt(0);
  return /^[A-Z]$/.test(first) ? first : "#";
}

/** Initials in the order they occur in an already sorted list, each once. */
export function initialsInOrder(names) {
  const out = [];
  for (const n of names) {
    const l = nameInitial(n);
    if (out[out.length - 1] !== l && !out.includes(l)) out.push(l);
  }
  return out;
}
