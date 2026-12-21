// Aftercare advice ticked off in "Abschluss" of a Behandlung. treatmentDoc.nachsorge holds the
// keys; the labels are shown in the record and printed on the Behandlungsdokumentation.
export const NACHSORGE = [
  ["aufrecht", "4 Stunden aufrecht bleiben, nicht hinlegen"],
  ["sport", "24 Stunden kein Sport, keine Sauna, kein Alkohol"],
  ["massage", "Behandelte Areale nicht massieren oder reiben"],
  ["warnzeichen", "Warnzeichen und Kontaktweg besprochen"],
  ["blatt", "Nachsorgeblatt mitgegeben"],
];

/** Labels of the ticked entries, in list order. */
export const nachsorgeLabels = (td) => {
  const on = (td && td.nachsorge) || [];
  return NACHSORGE.filter(([k]) => on.includes(k)).map(([, label]) => label);
};
