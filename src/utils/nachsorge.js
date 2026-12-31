// Aftercare advice ticked off in the Behandlungsdokumentation and in "Abschluss" of a Behandlung.
// treatmentDoc.nachsorge holds the keys; the labels are shown in the record and printed on the
// Behandlungsdokumentation.
export const NACHSORGE = [
  ["sport", "24 Stunden kein Sport, keine Sauna, kein Alkohol"],
  ["massage", "Behandelte Areale nicht massieren oder reiben"],
  ["warnzeichen", "Warnzeichen und Kontaktweg besprochen"],
  ["blatt", "Nachsorgeblatt mitgegeben"],
];

// No longer offered, because the advice is out of date (2026-12-31). A record that has one
// ticked keeps naming it: what was told to the patient stays in the file.
const RETIRED = [
  ["aufrecht", "4 Stunden aufrecht bleiben, nicht hinlegen"],
];

const ticked = (td) => (td && Array.isArray(td.nachsorge) ? td.nachsorge : []);

/** The boxes to show for a record: the current list, plus a retired entry where it is ticked. */
export const nachsorgeOptions = (td) => {
  const on = ticked(td);
  return [...RETIRED.filter(([k]) => on.includes(k)), ...NACHSORGE];
};

/** Labels of the ticked entries, in list order. */
export const nachsorgeLabels = (td) => {
  const on = ticked(td);
  return [...RETIRED, ...NACHSORGE].filter(([k]) => on.includes(k)).map(([, label]) => label);
};

/** "2/4": ticked boxes out of those shown for this record */
export const nachsorgeProgress = (td) => {
  const options = nachsorgeOptions(td);
  const on = ticked(td);
  return `${options.filter(([k]) => on.includes(k)).length}/${options.length}`;
};
