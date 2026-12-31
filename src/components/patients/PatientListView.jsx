import React, { useState } from "react";
import { fmtDate } from "../../utils/helpers";
import { nextTermine } from "../../utils/nextTermin";
import { nameInitial, initialsInOrder } from "../../utils/patientLetters";
import { ListCard, ListTitle, PrimaryButton, ListSearch, DeleteIconButton, ListEmpty, thCls, theadRowCls, rowCls, tdCls } from "../ui/ListCard";

// ═══════════════════ Patient List View ═══════════════════

export default function PatientListView({ patients, invoices, behandlungen, kleinunternehmer, onSelectPatient, onDeletePatient, onBack, onAddPatient }) {
  const [search, setSearch] = React.useState("");
  const [sortKey, setSortKey] = React.useState("nachname");
  const [sortDir, setSortDir] = React.useState("asc");

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sortIndicator = (key) => {
    if (sortKey !== key) return " ↕";
    return sortDir === "asc" ? " ↑" : " ↓";
  };

  // Build patient list from patients table, enriched with invoice counts
  // Safely handle both decrypted (object) and still-encrypted (string) patient data
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const termine = nextTermine(patients, behandlungen, todayIso);
  const patientList = patients.map((p) => {
    const d = (typeof p.data === "object" && p.data !== null) ? p.data : {};
    const email = (d.email || "").toLowerCase();
    const dbId = p.id;
    const matchingInvoices = invoices.filter((inv) => {
      if (inv._standalone) return false;
      if (inv._patientDbId && dbId) return inv._patientDbId === dbId;
      const invEmail = ((inv.patient || {}).email || "").toLowerCase();
      return email && invEmail && invEmail === email;
    });
    const hvCount = matchingInvoices.filter((inv) => inv.hasHV != null ? inv.hasHV : (inv.lineItems || []).some((it) => it.steigerung != null && it.steigerung > 3.5)).length;
    const currentYear = new Date().getFullYear();
    const thisYearInvoices = matchingInvoices.filter((inv) => {
      const d2 = inv.invoiceMeta?.datum || inv.savedAt || "";
      return d2.startsWith(String(currentYear));
    });
    const invoiceGesamt = (inv) => {
      const netto = (inv.lineItems || []).reduce((s, it) => s + (it.betrag || 0), 0);
      const invIsMedical = !!(inv.invoiceMeta && inv.invoiceMeta.diagnose) || inv.indicationType === "medical";
      const invKlein = inv._kleinunternehmer != null ? inv._kleinunternehmer : kleinunternehmer;
      const noMwst = invKlein || invIsMedical;
      const mwst = noMwst ? 0 : Math.round(netto * 0.19 * 100) / 100;
      return Math.round((netto + mwst) * 100) / 100;
    };
    const outstandingInvs = thisYearInvoices.filter((inv) => inv.paymentStatus !== "bezahlt" && !inv._hvOnly && !inv._standalone);
    const paidInvs = thisYearInvoices.filter((inv) => inv.paymentStatus === "bezahlt" && !inv._hvOnly && !inv._standalone);
    const offen = outstandingInvs.reduce((s, inv) => s + invoiceGesamt(inv), 0);
    const paidThisYear = paidInvs.reduce((s, inv) => s + invoiceGesamt(inv), 0);
    return {
      email,
      vorname: d.vorname || "",
      nachname: d.nachname || "",
      termin: termine.get(dbId) || null,
      invoiceCount: matchingInvoices.filter((inv) => !inv._hvOnly && !inv._consentForm).length,
      hvCount,
      offen: Math.round(offen * 100) / 100,
      paidThisYear: Math.round(paidThisYear * 100) / 100,
      lastInvoiceDate: matchingInvoices.length > 0 ? matchingInvoices.sort((a, b) => (b.invoiceMeta.datum || "").localeCompare(a.invoiceMeta.datum || ""))[0].invoiceMeta.datum : null,
      _raw: p,
    };
  });

  const filtered = search.trim()
    ? patientList.filter((p) => {
        const s = search.toLowerCase();
        return p.vorname.toLowerCase().includes(s) || p.nachname.toLowerCase().includes(s) || (p.termin?.titel || "").toLowerCase().includes(s) || p.email.toLowerCase().includes(s) || String(p.invoiceCount).includes(s) || (p.lastInvoiceDate ? fmtDate(p.lastInvoiceDate).toLowerCase().includes(s) : false);
      })
    : patientList;

  const getters = {
    vorname: (p) => p.vorname || null,
    nachname: (p) => p.nachname || null,
    email: (p) => p.email || null,
    invoiceCount: (p) => p.invoiceCount,
    offen: (p) => p.offen,
    paidThisYear: (p) => p.paidThisYear,
    lastDate: (p) => p.lastInvoiceDate || "",
    // Next appointment from today on; patients without one always sort to the end.
    termin: (p) => (p.termin ? `${p.termin.datum} ${p.termin.zeit}` : null),
  };
  // Always there: "–" simply means nothing is scheduled.
  const showTermin = true;

  const sorted = (() => {
    if (!sortKey || !getters[sortKey] || (sortKey === "termin" && !showTermin)) return filtered;
    const getter = getters[sortKey];
    return [...filtered].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      let cmp = typeof va === "number" ? va - vb : String(va).localeCompare(String(vb), "de", { sensitivity: "base" });
      if (cmp === 0 && sortKey !== "nachname") cmp = a.nachname.localeCompare(b.nachname, "de", { sensitivity: "base" });
      if (cmp === 0 && sortKey !== "vorname") cmp = a.vorname.localeCompare(b.vorname, "de", { sensitivity: "base" });
      return sortDir === "asc" ? cmp : -cmp;
    });
  })();

  // Sorted by name, the list is divided by initial letter and gets a bar to jump to one.
  const letterKey = sortKey === "nachname" || sortKey === "vorname" ? sortKey : null;
  const letters = letterKey ? initialsInOrder(sorted.map((p) => p[letterKey])) : [];
  const showLetters = letters.length > 1;
  const tableRef = React.useRef(null);
  const jumpTo = (letter) => {
    const row = tableRef.current?.querySelector(`[data-letter="${letter}"]`);
    if (row) row.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const header = (children) => (
    <ListCard
      left={<ListTitle>Patient:innen</ListTitle>}
      actions={<>
        {onAddPatient && <PrimaryButton onClick={onAddPatient}>Patient:in</PrimaryButton>}
        {patients.length > 0 && <ListSearch value={search} onChange={setSearch} />}
      </>}
    >
      {children}
    </ListCard>
  );

  if (patients.length === 0) {
    return header(
      <ListEmpty title="Noch keine Patient:innen vorhanden." hint="Patient:innen werden automatisch beim Erstellen einer Rechnung angelegt.">
        <button className="px-4 py-2 text-sm rounded-lg border border-[#DFE3EB] text-gray-600 hover:bg-gray-50" onClick={onBack}>
          ← Neue Rechnung erstellen
        </button>
      </ListEmpty>
    );
  }

  return header(
    sorted.length === 0 ? (
      <ListEmpty title="Keine Treffer." />
    ) : (
      <>
      {showLetters && (
        <div className="flex flex-wrap gap-1 px-3 sm:px-5 py-2.5 border-b border-gray-100" aria-label="Zu einem Buchstaben springen">
          {letters.map((l) => (
            <button key={l} type="button" onClick={() => jumpTo(l)} title={`Zu ${l} springen`}
              className="min-w-[1.75rem] h-7 px-1.5 text-xs font-medium rounded text-gray-600 bg-gray-100 hover:bg-gray-200 transition">
              {l}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-x-auto" ref={tableRef}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr className={theadRowCls}>
            <th className={thCls} onClick={() => handleSort("vorname")}>Vorname{sortIndicator("vorname")}</th>
            <th className={thCls} onClick={() => handleSort("nachname")}>Nachname{sortIndicator("nachname")}</th>
            {showTermin && <th className={thCls} onClick={() => handleSort("termin")}>Termin{sortIndicator("termin")}</th>}
            <th className={thCls} onClick={() => handleSort("email")}>E-Mail{sortIndicator("email")}</th>
            <th className={thCls + " hidden sm:table-cell"} onClick={() => handleSort("invoiceCount")}>Rechnungen{sortIndicator("invoiceCount")}</th>
            <th className={thCls + " hidden md:table-cell"} onClick={() => handleSort("offen")}>Offen{sortIndicator("offen")}</th>
            <th className={thCls + " hidden md:table-cell"} onClick={() => handleSort("paidThisYear")}>Bezahlt {new Date().getFullYear()}{sortIndicator("paidThisYear")}</th>
            <th className={thCls + " hidden lg:table-cell"} onClick={() => handleSort("lastDate")}>Letzte Rechnung{sortIndicator("lastDate")}</th>
            <th className="text-right px-5 py-2 text-xs font-medium text-gray-400 uppercase tracking-wide">Aktionen</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p, i) => {
            const letter = showLetters ? nameInitial(p[letterKey]) : null;
            const newGroup = showLetters && (i === 0 || nameInitial(sorted[i - 1][letterKey]) !== letter);
            return (
            <React.Fragment key={p._raw.id || p.email}>
            {newGroup && (
              <tr data-letter={letter} className="bg-gray-50/60 border-b border-gray-100" style={{ scrollMarginTop: "5rem" }}>
                <td colSpan={9} className="px-3 py-1.5 text-xs font-semibold text-gray-500">{letter}</td>
              </tr>
            )}
            <tr className={rowCls} onClick={() => onSelectPatient(p)}>
              <td className={tdCls}><span className="text-sm text-gray-700">{p.vorname}</span></td>
              <td className={tdCls}>
                <span className="text-sm font-medium text-gray-700">{p.nachname}</span>
              </td>
              {showTermin && (
                <td className={tdCls}>
                  {p.termin ? (
                    <>
                      <span className={`block text-sm whitespace-nowrap ${p.termin.datum === todayIso ? "font-medium text-gray-800" : "text-gray-500"}`}>
                        {p.termin.datum === todayIso ? "Heute" : fmtDate(p.termin.datum)}{p.termin.zeit ? `, ${p.termin.zeit}` : ""}
                      </span>
                      {p.termin.titel && <span className="block text-xs text-gray-400 truncate max-w-[220px]" title={[p.termin.titel, p.termin.ort].filter(Boolean).join(", ")}>{p.termin.titel}</span>}
                    </>
                  ) : (
                    <span className="text-sm text-gray-400">–</span>
                  )}
                </td>
              )}
              <td className={tdCls}><span className="text-sm text-gray-500 break-all">{p.email}</span></td>
              <td className={tdCls + " hidden sm:table-cell"}><span className="text-sm text-gray-500">{p.invoiceCount}</span></td>
              <td className={tdCls + " hidden md:table-cell"}><span className={`text-sm ${p.offen > 0 ? "text-amber-600 font-medium" : "text-gray-400"}`}>{p.offen > 0 ? p.offen.toFixed(2).replace(".", ",") + " €" : "–"}</span></td>
              <td className={tdCls + " hidden md:table-cell"}><span className={`text-sm ${p.paidThisYear > 0 ? "text-green-600" : "text-gray-400"}`}>{p.paidThisYear > 0 ? p.paidThisYear.toFixed(2).replace(".", ",") + " €" : "–"}</span></td>
              <td className={tdCls + " hidden lg:table-cell"}><span className="text-sm text-gray-500">{p.lastInvoiceDate ? fmtDate(p.lastInvoiceDate) : "–"}</span></td>
              <td className="px-5 py-3 text-right align-middle" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-end gap-1">
                  <DeleteIconButton onClick={() => onDeletePatient(p._raw)} />
                </div>
              </td>
            </tr>
            </React.Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      </>
    )
  );
}
